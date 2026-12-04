// 출근·퇴근, 한 번 누르면 기록, 위치 붙이기
import { allEvents, allShifts, allVisits, putEvent, putShift, getEvent, deleteEvent, bulkPut, getKV, setKV, uid, putContact, getContact, deleteContactRow } from './db.js';
import { openShift, staleShiftClose, migrateVisit, addMonths } from './stats.js';
import { getPosition, reverseGeocode, distance } from './geo.js';
import { state } from './state.js';
import { tapFeedback } from './native.js';

/** 1.0의 방문 기록을 한 번만 새 형식으로 옮긴다(원본은 남겨 둔다) */
export async function migrateIfNeeded() {
  if (await getKV('migrated2')) return 0;
  const visits = (await allVisits()).filter((v) => !v.demo);
  if (visits.length) await bulkPut({ events: visits.map(migrateVisit) });
  await setKV('migrated2', true);
  return visits.length;
}

/** 날짜가 바뀌었는데 퇴근을 안 눌렀다면 그날 마지막 기록 시각으로 퇴근 처리 */
export async function closeStaleShift() {
  const [shifts, events] = await Promise.all([allShifts(), allEvents()]);
  const closed = staleShiftClose(shifts, events);
  if (closed) await putShift(closed);
  return closed;
}

export async function currentShift() {
  return openShift(await allShifts());
}

export async function clockIn(at = new Date()) {
  const open = await currentShift();
  if (open) return open;
  const shift = { id: uid('s'), start: at.toISOString(), end: null };
  await putShift(shift);
  tapFeedback(true);
  warmUpLocation();
  return shift;
}

export async function clockOut(at = new Date()) {
  const open = await currentShift();
  if (!open) return null;
  const shift = { ...open, end: at.toISOString() };
  await putShift(shift);
  tapFeedback(true);
  return shift;
}

// ── 위치 ──
let lastFix = null; // { lat, lng, at }
let lastGeo = null; // { lat, lng, area, address }
let locationError = null;

export const getLocationError = () => locationError;

/** 출근할 때 권한을 미리 받아 두고 GPS를 깨워, 첫 기록부터 위치가 빨리 붙게 한다 */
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
  // 같은 골목(60m 안)이면 주소를 다시 묻지 않는다(조회 서비스 부담·속도)
  if (lastGeo && distance(lastGeo, pos) < 60) return lastGeo;
  const r = await reverseGeocode(pos);
  if (r) lastGeo = { lat: pos.lat, lng: pos.lng, area: r.area, address: r.address };
  return r;
}

/**
 * 한 번 누르면 바로 저장하고, 위치·주소는 잡히는 대로 채운다.
 * onUpdate(event)는 위치가 붙을 때마다 불린다.
 */
export async function record({ kind = 'reject', reason = 'just_no', industry = null, callback = null, memo = null, role = null, gender = null, age = null }, onUpdate) {
  const now = new Date();
  let autoClockIn = false;
  let shift = await currentShift();
  if (!shift) {
    shift = { id: uid('s'), start: now.toISOString(), end: null };
    await putShift(shift);
    autoClockIn = true;
  }
  const fresh = lastFix && Date.now() - lastFix.at < 20000 ? lastFix : null;
  const event = {
    id: uid('e'),
    at: now.toISOString(),
    kind,
    reason: kind === 'reject' ? reason : null,
    industry,
    role: role || null,
    gender: gender || null,
    age: age || null,
    memo: memo || null,
    shiftId: shift.id,
    lat: fresh?.lat ?? null,
    lng: fresh?.lng ?? null,
    accuracy: fresh?.accuracy ?? null,
    address: null,
    area: null,
  };
  let contact = null;
  if (kind !== 'apply' && callback) {
    // 후속 고객(재연락 가능 거절·상담): 본인 동의를 받은 사례를 따로 저장하고 만남 기록에는 연결만 남긴다
    contact = await createContact({ ...callback, industry, role, gender, age, lat: event.lat, lng: event.lng }, event, now);
    Object.assign(event, { callback: true, likelihood: callback.likelihood ?? 'mid', contactId: contact.id });
  }
  await putEvent(event);
  tapFeedback(kind === 'apply' || Boolean(contact));

  // 위치 붙이기(저장은 이미 끝났다)
  (async () => {
    try {
      let pos = fresh;
      if (!pos) {
        pos = await getPosition({ maximumAge: 20000, timeout: 10000 });
        lastFix = { ...pos, at: Date.now() };
      }
      locationError = null;
      Object.assign(event, await patchEvent(event.id, { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy }));
      if (contact) await patchContact(contact.id, { lat: pos.lat, lng: pos.lng });
      onUpdate?.(event);
      const geo = await areaFor(pos);
      if (geo) {
        Object.assign(event, await patchEvent(event.id, { area: geo.area ?? null, address: geo.address ?? null }));
        if (contact) await patchContact(contact.id, { area: geo.area ?? null, address: geo.address ?? null });
        onUpdate?.(event);
      }
    } catch (err) {
      locationError = err.message;
      onUpdate?.(event);
    }
  })();

  return { event, contact, autoClockIn, shift };
}

export const CONSENT_TEXT =
  '다음에 더 맞는 카드 정보를 알려 드리려고 성함·연락처와 오늘 나눈 이야기(쓰시는 카드, 대략의 사용 금액 등)를 이 휴대폰에만 기록합니다. 안내 목적 외에는 쓰지 않고, 원하시면 언제든 지워 드립니다.';

export async function createContact(
  { name, phone, shop, likelihood, callbackDate, note, industry, cards, cardName, spend, todo, nextMethod, placeDesc, lat, lng, role, gender, age },
  event,
  now = new Date(),
) {
  const c = {
    id: uid('c'),
    createdAt: now.toISOString(),
    name: name.trim(),
    phone: phone || null,
    shop: shop?.trim() || null,
    industry: industry ?? null,
    role: role ?? null,
    gender: gender ?? null,
    age: age ?? null,
    likelihood: likelihood ?? 'mid',
    callbackDate: callbackDate || null, // 다음에 연락·방문할 날
    nextMethod: nextMethod ?? 'visit', // 방문·전화·문자
    todo: todo?.trim() || null, // 내가 해 드릴 것(후속 서비스)
    note: note?.trim() || null, // 상황·대화
    cards: Array.isArray(cards) ? cards : [], // 지금 쓰는 카드사
    cardName: cardName?.trim() || null,
    spend: spend ?? null, // 한 달 사용액 구간
    placeDesc: placeDesc?.trim() || null, // 자세한 위치 설명
    lat: lat ?? null,
    lng: lng ?? null,
    area: null,
    address: null,
    status: 'todo',
    consentAt: now.toISOString(),
    consentText: CONSENT_TEXT,
    retainUntil: addMonths(now.toISOString(), state.settings.retentionMonths ?? 12),
    eventId: event?.id ?? null,
    followups: [],
  };
  await putContact(c);
  return c;
}

export async function patchContact(id, patch) {
  const cur = await getContact(id);
  if (!cur) return null;
  const next = { ...cur, ...patch };
  await putContact(next);
  return next;
}

/** 본인 요청 등으로 연락처를 지운다. 거절 기록(통계)은 남기고 연결만 끊는다 */
export async function deleteContact(id) {
  const c = await getContact(id);
  await deleteContactRow(id);
  if (c?.eventId && (await getEvent(c.eventId))) await patchEvent(c.eventId, { contactId: null });
}

/** 저장된 기록에 일부 값만 덧씌운다(그사이 업종을 고쳤어도 지워지지 않게). 지워진 기록이면 무시 */
export async function patchEvent(id, patch) {
  const cur = await getEvent(id);
  if (!cur) return patch;
  const next = { ...cur, ...patch };
  await putEvent(next);
  return next;
}

export async function undo(id) {
  await deleteEvent(id);
  tapFeedback();
}
