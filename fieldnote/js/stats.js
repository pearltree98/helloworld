// 한눈에 보기 계산. DOM에 의존하지 않는 순수 함수만 둔다(node:test로 검증).
// event: { id, at, kind: 'reject'|'apply', reason, industry, lat, lng }
// shift: { id, start, end }   end가 null이면 근무 중

const pad = (n) => String(n).padStart(2, '0');

/** 로컬 날짜 키 YYYY-MM-DD */
export function dayKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** 기간 범위. today / week(월요일 시작) / month / all */
export function periodRange(period, now = new Date()) {
  const today = startOfDay(now);
  if (period === 'today') return { start: today, label: '오늘' };
  if (period === 'week') {
    const start = new Date(today);
    start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    return { start, label: '이번 주' };
  }
  if (period === 'month') return { start: new Date(today.getFullYear(), today.getMonth(), 1), label: '이번 달' };
  return { start: null, label: '전체 기간' };
}

export function inPeriod(items, period, now = new Date(), field = 'at') {
  const { start } = periodRange(period, now);
  if (!start) return items;
  const t = start.getTime();
  return items.filter((x) => new Date(x[field]).getTime() >= t);
}

/** 근무 시간(분). 근무 중이면 지금까지 */
export function shiftMinutes(shift, now = new Date()) {
  const s = new Date(shift.start).getTime();
  const e = shift.end ? new Date(shift.end).getTime() : now.getTime();
  return Math.max(0, Math.round((e - s) / 60000));
}

export function fmtDuration(min) {
  if (min == null) return '—';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

export const openShift = (shifts) => shifts.find((s) => !s.end) ?? null;

/**
 * 날짜가 지난 근무 중 기록(퇴근을 안 누른 경우)을 찾아 닫을 값을 돌려준다.
 * 그 근무의 마지막 기록 시각에 퇴근한 것으로 본다. 기록이 없으면 출근 시각.
 */
export function staleShiftClose(shifts, events, now = new Date()) {
  const open = openShift(shifts);
  if (!open || dayKey(open.start) === dayKey(now)) return null;
  const startT = new Date(open.start).getTime();
  const endOfThatDay = startOfDay(open.start).getTime() + 86400000;
  const last = events
    .map((e) => new Date(e.at).getTime())
    .filter((t) => t >= startT && t < endOfThatDay)
    .reduce((a, b) => Math.max(a, b), startT);
  return { ...open, end: new Date(last).toISOString(), autoClosed: true };
}

const count = (list, pred) => list.reduce((a, x) => a + (pred(x) ? 1 : 0), 0);

/** 한눈에 보기 화면의 모든 숫자 */
export function summarize(allEvents, allShifts, { period = 'all', now = new Date(), catalog } = {}) {
  const events = inPeriod(allEvents, period, now);
  const shifts = inPeriod(allShifts, period, now, 'start');
  const reject = count(events, (e) => e.kind === 'reject');
  const apply = count(events, (e) => e.kind === 'apply');
  const consult = count(events, (e) => e.kind === 'consult');
  // 후속 고객: 동의를 받고 사례를 남긴 만남(재연락 가능 거절 + 상담)
  const callback = count(events, (e) => e.callback);
  const total = reject + apply + consult;
  const workMin = shifts.reduce((a, s) => a + shiftMinutes(s, now), 0);

  // 거절 사유: 기본 항목은 0건이어도 보여 준다
  const reasonKeys = new Set((catalog?.reason ?? []).filter((r) => !r.hidden).map((r) => r.key));
  for (const e of events) if (e.kind === 'reject') reasonKeys.add(e.reason ?? 'just_no');
  const reasons = [...reasonKeys].map((key) => {
    const n = count(events, (e) => e.kind === 'reject' && (e.reason ?? 'just_no') === key);
    return { key, n, share: reject ? n / reject : null };
  });

  // 업종
  const byInd = new Map();
  for (const e of events) {
    const key = e.industry ?? null;
    const cur = byInd.get(key) ?? { key, total: 0, reject: 0, apply: 0, consult: 0, hasCard: 0, callback: 0 };
    if (e.callback) cur.callback += 1;
    if (e.kind === 'consult') cur.consult += 1;
    cur.total += 1;
    if (e.kind === 'reject') cur.reject += 1;
    if (e.kind === 'apply') cur.apply += 1;
    if (e.kind === 'reject' && e.reason === 'has_card') cur.hasCard += 1;
    byInd.set(key, cur);
  }
  const industries = [...byInd.values()]
    .map((x) => ({ ...x, share: total ? x.total / total : 0, hasCardShare: x.reject ? x.hasCard / x.reject : null }))
    .sort((a, b) => (a.key === null) - (b.key === null) || b.total - a.total);

  // 고객층: 직위·성별·연령대별로 어떤 반응이었나(고르지 않은 기록은 빠진다)
  const segRow = (key) => ({ key, total: 0, reject: 0, apply: 0, consult: 0, callback: 0, interest: 0, hasCard: 0 });
  const addTo = (row, e) => {
    row.total += 1;
    if (e.kind === 'reject') row.reject += 1;
    if (e.kind === 'apply') row.apply += 1;
    if (e.kind === 'consult') row.consult += 1;
    if (e.callback) row.callback += 1;
    // 관심: 신청·상담·후속 고객처럼 대화가 이어진 만남
    if (e.kind === 'apply' || e.kind === 'consult' || e.callback) row.interest += 1;
    if (e.kind === 'reject' && e.reason === 'has_card') row.hasCard += 1;
  };
  const finish = (row) => ({
    ...row,
    applyRate: row.total ? row.apply / row.total : null,
    interestRate: row.total ? row.interest / row.total : null,
    hasCardShare: row.reject ? row.hasCard / row.reject : null,
  });
  const segments = {};
  for (const dim of ['role', 'gender', 'age']) {
    const m = new Map();
    for (const e of events) {
      if (!e[dim]) continue;
      if (!m.has(e[dim])) m.set(e[dim], segRow(e[dim]));
      addTo(m.get(e[dim]), e);
    }
    segments[dim] = [...m.values()].map(finish).sort((a, b) => b.total - a.total);
  }
  const comboMap = new Map();
  for (const e of events) {
    if (!e.role && !e.gender && !e.age) continue;
    const key = [e.age ?? '', e.gender ?? '', e.role ?? ''].join('|');
    if (!comboMap.has(key)) comboMap.set(key, { ...segRow(key), age: e.age ?? null, gender: e.gender ?? null, role: e.role ?? null });
    addTo(comboMap.get(key), e);
  }
  const segmentCombos = [...comboMap.values()].map(finish).sort((a, b) => b.total - a.total);
  const segmentedCount = count(events, (e) => e.role || e.gender || e.age);

  // 시간대(정시 단위). 기본 9–19시, 기록이 그 밖에 있으면 넓힌다
  const hourCounts = new Map();
  for (const e of events) {
    const h = new Date(e.at).getHours();
    hourCounts.set(h, (hourCounts.get(h) ?? 0) + 1);
  }
  const hs = [...hourCounts.keys()];
  const hFrom = Math.min(9, ...hs);
  const hTo = Math.max(19, ...hs);
  const hours = [];
  for (let h = hFrom; h <= hTo; h++) hours.push({ h, n: hourCounts.get(h) ?? 0 });

  // 날짜별
  const days = new Map();
  const day = (k) => {
    if (!days.has(k)) days.set(k, { date: k, shifts: [], workMin: 0, reject: 0, apply: 0, consult: 0, callback: 0 });
    return days.get(k);
  };
  for (const s of shifts) {
    const d = day(dayKey(s.start));
    d.shifts.push(s);
    d.workMin += shiftMinutes(s, now);
  }
  for (const e of events) {
    const d = day(dayKey(e.at));
    if (e.kind === 'reject') d.reject += 1;
    if (e.kind === 'apply') d.apply += 1;
    if (e.kind === 'consult') d.consult += 1;
    if (e.callback) d.callback += 1;
  }
  const dayList = [...days.values()]
    .map((d) => ({ ...d, shifts: d.shifts.sort((a, b) => (a.start < b.start ? -1 : 1)) }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  return {
    events,
    shifts,
    reject,
    apply,
    consult,
    callback,
    total,
    applyRate: total ? apply / total : null,
    workMin,
    workDays: new Set(shifts.map((s) => dayKey(s.start))).size,
    perHour: workMin >= 15 ? total / (workMin / 60) : null,
    reasons,
    industries,
    segments,
    segmentCombos,
    segmentedCount,
    hours,
    days: dayList,
  };
}

// ── 예전(1.0) 방문 기록을 새 형식으로 ──

const OLD_INDUSTRY = { restaurant: 'restaurant' };

export function migrateVisit(v) {
  const kind = v.outcome === 'applied' ? 'apply' : 'reject';
  const hasCard = (v.objections ?? []).some((o) => o.type === 'many_cards');
  return {
    id: `m_${v.id}`,
    at: v.createdAt,
    kind,
    reason: kind === 'reject' ? (hasCard ? 'has_card' : 'just_no') : null,
    industry: OLD_INDUSTRY[v.industry] ?? null,
    lat: v.lat ?? null,
    lng: v.lng ?? null,
    accuracy: v.accuracy ?? null,
    address: v.address ?? null,
    migrated: true,
  };
}

// ── 재연락 연락처 ──

/** 숫자만 남긴 휴대전화·일반전화가 맞는 형식인지 */
export function normalizePhone(raw) {
  const d = String(raw ?? '').replace(/\D/g, '').replace(/^82(?=1)/, '0');
  if (/^01[016789]\d{7,8}$/.test(d)) return d;
  if (/^0(2|[3-6][1-5]|70)\d{7,8}$/.test(d)) return d;
  return null;
}

export function formatPhone(d) {
  if (!d) return '';
  if (d.startsWith('02')) return d.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3');
  return d.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
}

export function addMonths(iso, months) {
  const d = new Date(iso);
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < day) d.setDate(0);
  return d.toISOString();
}

/** 보관 기간이 지났거나 한 달 안에 끝나는 연락처 */
export function retentionCheck(contacts, now = new Date(), warnDays = 30) {
  const t = now.getTime();
  const expired = [];
  const soon = [];
  for (const c of contacts) {
    const end = new Date(c.retainUntil).getTime();
    if (end <= t) expired.push(c);
    else if (end - t <= warnDays * 86400000) soon.push(c);
  }
  return { expired, soon };
}

export const daysLeft = (contact, now = new Date()) => Math.ceil((new Date(contact.retainUntil).getTime() - now.getTime()) / 86400000);

/** 다시 연락할 날이 오늘이거나 지난 연락처(연락 전·연락함 상태만) */
const OPEN = (c) => ['todo', 'contacted'].includes(c.status ?? 'todo');

/** 후속 탭 묶음: 할 날이 지났거나 오늘 / 7일 안 / 그 뒤 / 날짜 없음 / 끝남(신청함·중단) */
export function followupGroups(contacts, now = new Date()) {
  const today = dayKey(now);
  const week = new Date(now);
  week.setDate(week.getDate() + 7);
  const weekKey = dayKey(week);
  const g = { due: [], week: [], later: [], none: [], done: [] };
  for (const c of contacts) {
    if (!OPEN(c)) g.done.push(c);
    else if (!c.callbackDate) g.none.push(c);
    else if (c.callbackDate <= today) g.due.push(c);
    else if (c.callbackDate <= weekKey) g.week.push(c);
    else g.later.push(c);
  }
  const byDate = (a, b) => (a.callbackDate < b.callbackDate ? -1 : a.callbackDate > b.callbackDate ? 1 : 0);
  g.due.sort(byDate);
  g.week.sort(byDate);
  g.later.sort(byDate);
  return g;
}

/** 오늘부터 n일 뒤 날짜 키 */
export function daysFromNow(n, now = new Date()) {
  const d = new Date(now);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

export function dueContacts(contacts, now = new Date()) {
  const today = dayKey(now);
  return contacts
    .filter((c) => c.callbackDate && c.callbackDate <= today && ['todo', 'contacted'].includes(c.status ?? 'todo'))
    .sort((a, b) => (a.callbackDate < b.callbackDate ? -1 : 1));
}
