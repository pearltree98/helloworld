import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey, periodRange, inPeriod, shiftMinutes, fmtDuration, openShift, staleShiftClose, summarize, migrateVisit,
  normalizePhone, formatPhone, retentionCheck, dueContacts, followupGroups, daysFromNow,
} from '../fieldnote/js/stats.js';
import { mergeCatalog, eventLabel, labelOf, segmentLabel } from '../fieldnote/js/catalog.js';
import { generateDemo } from '../fieldnote/js/demo.js';

const catalog = mergeCatalog();
let seq = 0;
const ev = (at, o = {}) => ({ id: `e${++seq}`, at, kind: 'reject', reason: 'just_no', industry: null, ...o });

test('catalog has the requested industries and reasons', () => {
  assert.deepEqual(catalog.industry.map((x) => x.label), ['철물점', '식당', '편의점', '부동산', '세탁', '주점', '카페', '약국', '미용실', '병원·의원', '학원', '마트·슈퍼']);
  for (const key of ['hardware', 'restaurant', 'realty', 'laundry', 'bar', 'cafe', 'pharmacy']) assert.ok(catalog.industry.some((x) => x.key === key), `1.1 key ${key} kept`);
  assert.deepEqual(catalog.reason.map((x) => x.label), ['카드 있음', '그냥 거절']);
  assert.equal(eventLabel(catalog, ev('2026-12-02T10:00:00', { reason: 'has_card' })), '카드 있음');
  assert.equal(eventLabel(catalog, ev('2026-12-02T10:00:00', { kind: 'apply', reason: null })), '신청 성공');
  assert.equal(labelOf(catalog, 'industry', null), '업종 미선택');
  assert.equal(eventLabel(catalog, ev('2026-12-02T10:00:00', { callback: true })), '그냥 거절 · 후속 고객');
  assert.equal(eventLabel(catalog, ev('2026-12-02T10:00:00', { kind: 'consult', reason: null })), '상담 · 관심');
  assert.equal(labelOf(catalog, 'card', 'hyundai'), '현대');
  assert.equal(labelOf(catalog, 'spend', 'o1000'), '1,000만 이상');
  assert.equal(labelOf(catalog, 'likelihood', 'high'), '높음');
  assert.equal(labelOf(catalog, 'status', 'applied'), '신청함');
});

test('custom catalog: hide and add', () => {
  const c = mergeCatalog({ industry: { hidden: ['bar'], added: [{ key: 'c_1', label: '미용실' }] } });
  assert.equal(c.industry.find((x) => x.key === 'bar').hidden, true);
  assert.equal(c.industry.at(-1).label, '미용실');
});

test('period ranges: today, week starts Monday, month', () => {
  const now = new Date('2026-12-02T15:00:00'); // Wednesday
  assert.equal(dayKey(periodRange('today', now).start), '2026-12-02');
  assert.equal(dayKey(periodRange('week', now).start), '2026-11-30');
  assert.equal(dayKey(periodRange('month', now).start), '2026-12-01');
  assert.equal(periodRange('all', now).start, null);
  const items = [ev('2026-12-02T09:00:00'), ev('2026-11-30T09:00:00'), ev('2026-11-29T09:00:00')];
  assert.equal(inPeriod(items, 'today', now).length, 1);
  assert.equal(inPeriod(items, 'week', now).length, 2);
  assert.equal(inPeriod(items, 'month', now).length, 1);
});

test('shift minutes and duration text', () => {
  const s = { start: '2026-12-02T09:12:00', end: '2026-12-02T18:40:00' };
  assert.equal(shiftMinutes(s), 568);
  assert.equal(fmtDuration(568), '9시간 28분');
  assert.equal(fmtDuration(45), '45분');
  assert.equal(fmtDuration(120), '2시간');
  const open = { start: '2026-12-02T09:00:00', end: null };
  assert.equal(shiftMinutes(open, new Date('2026-12-02T10:30:00')), 90);
  assert.equal(openShift([s, open]), open);
});

test('a shift left open past midnight closes at that day\'s last record', () => {
  const shifts = [{ id: 's1', start: '2026-12-01T09:00:00', end: null }];
  const events = [ev('2026-12-01T10:00:00'), ev('2026-12-01T17:45:00'), ev('2026-12-02T09:30:00')];
  const closed = staleShiftClose(shifts, events, new Date('2026-12-02T08:00:00'));
  assert.equal(new Date(closed.end).getTime(), new Date('2026-12-01T17:45:00').getTime());
  assert.equal(closed.autoClosed, true);
  // same day: nothing to close
  assert.equal(staleShiftClose(shifts, events, new Date('2026-12-01T20:00:00')), null);
  // no records: close at start
  const empty = staleShiftClose(shifts, [], new Date('2026-12-03T08:00:00'));
  assert.equal(new Date(empty.end).getTime(), new Date('2026-12-01T09:00:00').getTime());
});

test('summarize counts rejections, reasons, industries, hours and days', () => {
  const now = new Date('2026-12-02T18:00:00');
  const events = [
    ev('2026-12-02T10:05:00', { reason: 'has_card', industry: 'restaurant' }),
    ev('2026-12-02T10:20:00', { reason: 'has_card', industry: 'restaurant' }),
    ev('2026-12-02T11:00:00', { reason: 'just_no', industry: 'cafe' }),
    ev('2026-12-02T14:10:00', { kind: 'apply', reason: null, industry: 'cafe' }),
    ev('2026-12-02T15:00:00', { reason: 'just_no' }),
    ev('2026-12-01T15:00:00', { reason: 'just_no' }),
  ];
  const shifts = [
    { id: 'a', start: '2026-12-02T10:00:00', end: '2026-12-02T16:00:00' },
    { id: 'b', start: '2026-12-01T13:00:00', end: '2026-12-01T17:00:00' },
  ];
  const s = summarize(events, shifts, { period: 'today', now, catalog });
  assert.equal(s.reject, 4);
  assert.equal(s.apply, 1);
  assert.equal(s.total, 5);
  assert.equal(s.applyRate, 0.2);
  assert.equal(s.workMin, 360);
  assert.equal(s.workDays, 1);
  assert.ok(Math.abs(s.perHour - 5 / 6) < 1e-9);
  assert.deepEqual(s.reasons.map((r) => [r.key, r.n]), [['has_card', 2], ['just_no', 2]]);
  const rest = s.industries.find((x) => x.key === 'restaurant');
  assert.deepEqual([rest.total, rest.reject, rest.apply, rest.hasCardShare], [2, 2, 0, 1]);
  assert.equal(s.industries.at(-1).key, null, 'unselected industry listed last');
  assert.equal(s.hours.find((x) => x.h === 10).n, 2);
  assert.equal(s.hours[0].h, 9);
  assert.equal(s.days.length, 1);

  const all = summarize(events, shifts, { period: 'all', now, catalog });
  assert.equal(all.days.length, 2);
  assert.equal(all.days[0].date, '2026-12-02', 'newest day first');
  assert.equal(all.days[1].workMin, 240);
  assert.equal(all.workDays, 2);
});

test('per-hour rate is withheld for very short shifts', () => {
  const now = new Date('2026-12-02T10:10:00');
  const s = summarize([ev('2026-12-02T10:05:00')], [{ id: 'x', start: '2026-12-02T10:00:00', end: null }], { period: 'today', now, catalog });
  assert.equal(s.perHour, null);
});

test('1.0 visits migrate to rejections and applications', () => {
  const a = migrateVisit({ id: 'v1', createdAt: '2026-11-25T10:00:00.000Z', outcome: 'rejected', industry: 'restaurant', objections: [{ type: 'many_cards' }], lat: 37.5, lng: 127 });
  assert.deepEqual([a.kind, a.reason, a.industry, a.lat], ['reject', 'has_card', 'restaurant', 37.5]);
  const b = migrateVisit({ id: 'v2', createdAt: '2026-11-25T11:00:00.000Z', outcome: 'applied', industry: 'office', objections: [] });
  assert.deepEqual([b.kind, b.reason, b.industry], ['apply', null, null]);
  const c = migrateVisit({ id: 'v3', createdAt: '2026-11-25T12:00:00.000Z', outcome: 'revisit', objections: [{ type: 'no_time' }] });
  assert.deepEqual([c.kind, c.reason], ['reject', 'just_no']);
});

test('demo data is consistent: every record falls inside its shift', () => {
  const { events, shifts } = generateDemo(new Date('2026-12-02T12:00:00'));
  assert.ok(shifts.length >= 8 && events.length > 150);
  const byId = new Map(shifts.map((s) => [s.id, s]));
  for (const e of events) {
    const s = byId.get(e.shiftId);
    assert.ok(s && e.at >= s.start && e.at <= s.end, `${e.id} inside shift`);
    assert.equal(e.demo, true);
  }
});

test('callback rejections are counted as rejections and separately', () => {
  const now = new Date('2026-12-04T18:00:00');
  const events = [
    ev('2026-12-04T10:00:00', { industry: 'convenience' }),
    ev('2026-12-04T10:10:00', { industry: 'convenience', callback: true, likelihood: 'high' }),
    ev('2026-12-04T10:20:00', { kind: 'apply', reason: null }),
  ];
  const s = summarize(events, [], { period: 'today', now, catalog });
  assert.equal(s.reject, 2);
  assert.equal(s.callback, 1);
  assert.equal(s.days[0].callback, 1);
  assert.equal(s.industries.find((x) => x.key === 'convenience').callback, 1);
});

test('contacts: phone format, retention and who to call today', () => {
  assert.equal(normalizePhone('010-1234-5678'), '01012345678');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(formatPhone('01012345678'), '010-1234-5678');
  const now = new Date('2026-12-04T12:00:00');
  const contacts = [
    { id: 'a', callbackDate: '2026-12-03', status: 'todo', retainUntil: '2027-01-01T00:00:00' },
    { id: 'b', callbackDate: '2026-12-04', status: 'contacted', retainUntil: '2026-12-01T00:00:00' },
    { id: 'c', callbackDate: '2026-12-10', status: 'todo', retainUntil: '2027-06-01T00:00:00' },
    { id: 'd', callbackDate: '2026-12-01', status: 'applied', retainUntil: '2027-06-01T00:00:00' },
  ];
  assert.deepEqual(dueContacts(contacts, now).map((c) => c.id), ['a', 'b']);
  const r = retentionCheck(contacts, now);
  assert.deepEqual(r.expired.map((c) => c.id), ['b']);
  assert.deepEqual(r.soon.map((c) => c.id), ['a']);
});

test('demo callback contacts are obviously fake and linked to their record', () => {
  const { events, contacts } = generateDemo(new Date('2026-12-04T12:00:00'));
  assert.ok(contacts.length > 0);
  const ids = new Set(events.map((e) => e.id));
  for (const c of contacts) {
    assert.match(c.name, /^예시 \d+$/);
    if (c.phone !== null) assert.match(c.phone, /^0100000\d{4}$/);
    assert.ok(ids.has(c.eventId));
  }
  assert.equal(events.filter((e) => e.callback).length, contacts.length);
});

test('consultations count as visits and as follow-ups when a case was saved', () => {
  const now = new Date('2026-12-04T18:00:00');
  const events = [
    ev('2026-12-04T10:00:00'),
    ev('2026-12-04T10:30:00', { kind: 'consult', reason: null, callback: true, industry: 'pharmacy' }),
    ev('2026-12-04T11:00:00', { kind: 'consult', reason: null }),
    ev('2026-12-04T11:30:00', { kind: 'apply', reason: null }),
  ];
  const s = summarize(events, [{ id: 's', start: '2026-12-04T10:00:00', end: '2026-12-04T12:00:00' }], { period: 'today', now, catalog });
  assert.deepEqual([s.reject, s.consult, s.apply, s.total, s.callback], [1, 2, 1, 4, 1]);
  assert.equal(s.applyRate, 0.25);
  assert.equal(s.perHour, 2);
  assert.equal(s.days[0].consult, 2);
  assert.equal(s.industries.find((x) => x.key === 'pharmacy').consult, 1);
  assert.equal(s.reasons.reduce((a, r) => a + r.n, 0), 1, 'consultations are not refusal reasons');
});

test('follow-up groups: due, this week, later, undated, done', () => {
  const now = new Date('2026-12-04T09:00:00');
  assert.equal(daysFromNow(3, now), '2026-12-07');
  const g = followupGroups([
    { id: 'a', callbackDate: '2026-12-02', status: 'contacted' },
    { id: 'b', callbackDate: '2026-12-04', status: 'todo' },
    { id: 'c', callbackDate: '2026-12-09', status: 'todo' },
    { id: 'd', callbackDate: '2027-01-10', status: 'todo' },
    { id: 'e', status: 'todo' },
    { id: 'f', callbackDate: '2026-12-01', status: 'applied' },
  ], now);
  assert.deepEqual(g.due.map((c) => c.id), ['a', 'b']);
  assert.deepEqual(g.week.map((c) => c.id), ['c']);
  assert.deepEqual(g.later.map((c) => c.id), ['d']);
  assert.deepEqual(g.none.map((c) => c.id), ['e']);
  assert.deepEqual(g.done.map((c) => c.id), ['f']);
});

test('segments: label and per-segment interest', () => {
  assert.equal(segmentLabel({ age: '40', gender: 'm', role: 'owner' }), '40대 남성 사장님');
  assert.equal(segmentLabel({ role: 'staff' }), '직원');
  assert.equal(segmentLabel({}), null);
  const now = new Date('2026-12-04T18:00:00');
  const events = [
    ev('2026-12-04T10:00:00', { role: 'owner', age: '40', gender: 'm', reason: 'has_card' }),
    ev('2026-12-04T10:10:00', { role: 'owner', age: '40', gender: 'm', kind: 'consult', reason: null, callback: true }),
    ev('2026-12-04T10:20:00', { role: 'owner', age: '40', gender: 'm', kind: 'apply', reason: null }),
    ev('2026-12-04T10:30:00', { role: 'staff', age: '20' }),
    ev('2026-12-04T10:40:00'),
  ];
  const s = summarize(events, [], { period: 'today', now, catalog });
  assert.equal(s.segmentedCount, 4);
  const owner = s.segments.role.find((x) => x.key === 'owner');
  assert.deepEqual([owner.total, owner.apply, owner.consult, owner.callback, owner.interest], [3, 1, 1, 1, 2]);
  assert.ok(Math.abs(owner.interestRate - 2 / 3) < 1e-9, 'consult with callback counts once');
  assert.equal(owner.hasCardShare, 1);
  assert.equal(s.segmentCombos[0].total, 3);
  assert.equal(segmentLabel(s.segmentCombos[0]), '40대 남성 사장님');
  assert.equal(s.segments.age.find((x) => x.key === '20').interestRate, 0);
});
