// 나가기·복귀, 만남 기록, 위치 붙이기, 후속 연락처(동의 기반)
import { allEvents, allShifts, putEvent, putShift, getEvent, deleteEvent, putContact, getContact, deleteContactRow, uid } from './db.js';
import { openShift, staleShiftClose, addMonths } from './stats.js';
import { getPosition, reverseGeocode, distance } from './geo.js';
import { state } from './state.js';
import { tapFeedback } from './native.js';

export const CONSENT_TEXT =
  '후속 연락을 위해 성함, 전화번호, 사시는 지역을 이 휴대폰에만 기록합니다. 연락 목적 외에는 쓰지 않고, 원하시면 언제든 지워 드립니다.';
export const NOTE_CONSENT_TEXT = '나눈 이야기(신앙에 관한 생각)를 연락처와 함께 메모해 두는 데 동의합니다.';

export async function closeStaleShift() {
  const [shifts, events] = await Promise.all([allShifts(), allEvents()]);
  const closed = staleShiftClose(shifts, events);
  if (closed) await putShift(closed);
  return closed;
}

export const currentShift = async () => openShift(await allShifts());

export async function goOut(at = new Date()) {
  const open = await currentShift();
  if (open) return open;
  const shift = { id: uid('s'), start: at.toISOString(), end: null };
  await putShift(shift);
  tapFeedback(true);
  warmUpLocation();
  return shift;
}

export async function comeBack(at = new Date()) {
  const open = await currentShift();
  if (!open) return null;
  const shift = { ...open, end: at.toISOString() };
  await putShift(shift);
  tapFeedback(true);
  return shift;
}

// ── 위치(전하는 사람의 위치만) ──
let lastFix = null;
let lastGeo = null;
let locationError = null;
export const getLocationError = () => locationError;

export function warmUpLocation() {
  getPosition({ maximumAge: 60000, timeout: 15000 })
    .then((p) => {
      lastFix = { ...p, at: Date.now() };
      locationError = null;
    })
    .catch((err) => {
      locationError = err.message;
    });
}

async function areaFor(pos) {
  if (!state.settings.networkLookup) return null;
  if (lastGeo && distance(lastGeo, pos) < 60) return lastGeo;
  const r = await reverseGeocode(pos);
  if (r) lastGeo = { lat: pos.lat, lng: pos.lng, area: r.area, address: r.address };
  return r;
}

export async function patchEvent(id, patch) {
  const cur = await getEvent(id);
  if (!cur) return patch;
  const next = { ...cur, ...patch };
  await putEvent(next);
  return next;
}

function attachLocation(event, fresh, onUpdate) {
  (async () => {
    try {
      let pos = fresh;
      if (!pos) {
        pos = await getPosition({ maximumAge: 20000, timeout: 10000 });
        lastFix = { ...pos, at: Date.now() };
      }
      locationError = null;
      Object.assign(event, await patchEvent(event.id, { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy }));
      onUpdate?.(event);
      const geo = await areaFor(pos);
      if (geo) {
        Object.assign(event, await patchEvent(event.id, { area: geo.area ?? null, address: geo.address ?? null }));
        onUpdate?.(event);
      }
    } catch (err) {
      locationError = err.message;
      onUpdate?.(event);
    }
  })();
}

/**
 * 만남 한 건 저장. 바로 저장하고 위치는 잡히는 대로 채운다.
 * data: { kind: 'refuse', reason } | { kind: 'listen', response, barriers, memo }
 * contact(선택): { name, phone, region, noteConsent, note } — 본인 동의를 받은 경우에만
 */
export async function record(data, contact, onUpdate) {
  const now = new Date();
  let autoStart = false;
  let shift = await currentShift();
  if (!shift) {
    shift = { id: uid('s'), start: now.toISOString(), end: null };
    await putShift(shift);
    autoStart = true;
  }
  const fresh = lastFix && Date.now() - lastFix.at < 20000 ? lastFix : null;
  const event = {
    id: uid('e'),
    at: now.toISOString(),
    kind: data.kind,
    reason: data.kind === 'refuse' ? data.reason ?? 'pass' : null,
    response: data.kind === 'listen' ? data.response ?? 'listened' : null,
    barriers: data.kind === 'listen' ? data.barriers ?? [] : [],
    memo: data.memo || null,
    followup: Boolean(contact),
    contactId: null,
    shiftId: shift.id,
    lat: fresh?.lat ?? null,
    lng: fresh?.lng ?? null,
    accuracy: fresh?.accuracy ?? null,
    area: null,
    address: null,
  };
  let saved = null;
  if (contact) {
    saved = await createContact(contact, event, now);
    // 신앙 이야기와 연락처를 묶는 것은 별도 동의가 있을 때만
    if (contact.noteConsent) event.contactId = saved.id;
  }
  await putEvent(event);
  tapFeedback(data.kind === 'listen');
  attachLocation(event, fresh, onUpdate);
  return { event, contact: saved, autoStart, shift };
}

export async function createContact({ name, phone, region, noteConsent, note }, event, now = new Date()) {
  const c = {
    id: uid('c'),
    createdAt: now.toISOString(),
    name: name.trim(),
    phone,
    region: region?.trim() || null,
    status: 'todo',
    consentAt: now.toISOString(),
    consentText: CONSENT_TEXT,
    noteConsent: Boolean(noteConsent),
    noteConsentText: noteConsent ? NOTE_CONSENT_TEXT : null,
    note: noteConsent ? note?.trim() || null : null,
    // 무엇을 나눴는지(반응·마음의 걸림)는 별도 동의가 있을 때만 연락처에 남긴다
    talk: noteConsent && event ? { response: event.response, barriers: event.barriers } : null,
    eventId: noteConsent && event ? event.id : null,
    retainUntil: addMonths(now.toISOString(), state.settings.retentionMonths ?? 12),
    followups: [],
  };
  await putContact(c);
  return c;
}

/** 본인 요청 등으로 연락처를 지운다. 익명 만남 기록은 남기되 연결만 끊는다 */
export async function deleteContact(id) {
  const c = await getContact(id);
  await deleteContactRow(id);
  if (c?.eventId) await patchEvent(c.eventId, { contactId: null });
}

export async function undo(id) {
  const e = await getEvent(id);
  await deleteEvent(id);
  tapFeedback();
  return e;
}
