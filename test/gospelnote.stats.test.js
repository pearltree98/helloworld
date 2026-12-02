import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  summarize, staleShiftClose, normalizePhone, formatPhone, addMonths, retentionCheck, daysLeft, contactStatusCounts,
} from '../gospelnote/js/stats.js';
import { mergeCatalog, encounterLabel, labelOf } from '../gospelnote/js/catalog.js';
import { generateDemo } from '../gospelnote/js/demo.js';

const catalog = mergeCatalog();
let seq = 0;
const refuse = (at, reason = 'pass') => ({ id: `e${++seq}`, at, kind: 'refuse', reason, barriers: [] });
const listen = (at, o = {}) => ({ id: `e${++seq}`, at, kind: 'listen', response: 'listened', barriers: [], followup: false, ...o });

test('labels read naturally', () => {
  assert.equal(encounterLabel(catalog, refuse('2026-12-05T14:00:00', 'busy')), '거절 · 바쁨');
  assert.equal(encounterLabel(catalog, listen('2026-12-05T14:00:00', { response: 'prayed' })), '들어줌 · 영접 기도함');
  assert.equal(labelOf(catalog, 'barrier', 'church_hurt'), '교회·교인에 대한 상처');
  assert.equal(labelOf(catalog, 'status', 'connected'), '교회 연결');
});

test('summarize: funnel, refusal reasons and heart barriers', () => {
  const now = new Date('2026-12-05T18:00:00');
  const events = [
    refuse('2026-12-05T14:01:00'),
    refuse('2026-12-05T14:05:00', 'busy'),
    refuse('2026-12-05T14:09:00', 'busy'),
    listen('2026-12-05T14:15:00', { barriers: ['not_now', 'church_hurt'] }),
    listen('2026-12-05T14:30:00', { response: 'interested', barriers: ['church_hurt'], followup: true }),
    listen('2026-12-05T15:10:00', { response: 'prayed', followup: true }),
    refuse('2026-11-28T14:00:00'),
  ];
  const shifts = [{ id: 's', start: '2026-12-05T14:00:00', end: '2026-12-05T16:00:00' }];
  const s = summarize(events, shifts, { period: 'today', now, catalog });
  assert.deepEqual([s.total, s.refuse, s.listen, s.interested, s.prayed, s.followup], [6, 3, 3, 1, 1, 2]);
  assert.equal(s.listenRate, 0.5);
  assert.deepEqual(s.funnel.map((f) => f.n), [6, 3, 2, 2]);
  assert.equal(s.refuseReasons[0].key, 'busy');
  assert.equal(s.refuseReasons[0].n, 2);
  const hurt = s.barriers.find((b) => b.key === 'church_hurt');
  assert.equal(hurt.n, 2);
  assert.ok(Math.abs(hurt.share - 2 / 3) < 1e-9, 'share of listeners');
  assert.equal(s.barriers[0].key, 'church_hurt', 'most common first');
  assert.equal(s.listenNoBarrier, 1);
  assert.equal(s.workMin, 120);
  assert.equal(s.outings, 1);
  assert.equal(s.perHour, 3);
  assert.equal(s.days[0].followup, 2);

  const all = summarize(events, shifts, { period: 'all', now, catalog });
  assert.equal(all.total, 7);
  assert.equal(all.days.length, 2);
});

test('an outing left open closes at the last record of that day', () => {
  const shifts = [{ id: 's', start: '2026-12-05T14:00:00', end: null }];
  const closed = staleShiftClose(shifts, [refuse('2026-12-05T15:40:00')], new Date('2026-12-06T09:00:00'));
  assert.equal(new Date(closed.end).getTime(), new Date('2026-12-05T15:40:00').getTime());
});

test('phone numbers: accepts Korean mobile and landline, rejects others', () => {
  assert.equal(normalizePhone('010-1234-5678'), '01012345678');
  assert.equal(normalizePhone('+82 10 1234 5678'), '01012345678');
  assert.equal(normalizePhone('02-123-4567'), '021234567');
  assert.equal(normalizePhone('031 765 4321'), '0317654321');
  assert.equal(normalizePhone('1234'), null);
  assert.equal(normalizePhone('010-12'), null);
  assert.equal(formatPhone('01012345678'), '010-1234-5678');
  assert.equal(formatPhone('021234567'), '02-123-4567');
});

test('retention: expired and expiring soon', () => {
  assert.equal(new Date(addMonths('2026-01-31T10:00:00', 1)).getDate(), 28);
  const now = new Date('2026-12-05T12:00:00');
  const contacts = [
    { id: 'a', retainUntil: '2026-12-01T00:00:00' },
    { id: 'b', retainUntil: '2026-12-20T00:00:00' },
    { id: 'c', retainUntil: '2027-06-01T00:00:00' },
  ];
  const r = retentionCheck(contacts, now);
  assert.deepEqual(r.expired.map((c) => c.id), ['a']);
  assert.deepEqual(r.soon.map((c) => c.id), ['b']);
  assert.equal(daysLeft(contacts[1], now), 15);
  assert.deepEqual(contactStatusCounts([{ status: 'todo' }, { status: 'connected' }, {}]), { todo: 2, contacted: 0, connected: 1, stopped: 0 });
});

test('demo: records sit inside their outing and demo contacts are obviously fake', () => {
  const { events, shifts, contacts } = generateDemo(new Date('2026-12-05T12:00:00'));
  assert.ok(shifts.length >= 5 && events.length > 100 && contacts.length > 0);
  const byId = new Map(shifts.map((s) => [s.id, s]));
  for (const e of events) {
    const s = byId.get(e.shiftId);
    assert.ok(e.at >= s.start && e.at <= s.end);
  }
  for (const c of contacts) {
    assert.match(c.name, /^예시 \d+$/);
    assert.match(c.phone, /^0100000\d{4}$/);
    assert.equal(c.eventId, null, 'no faith talk linked without separate consent');
  }
});
