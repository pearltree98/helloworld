// 전도노트 한눈에 보기 계산. DOM에 의존하지 않는 순수 함수만 둔다(node:test로 검증).
// event:   { id, at, kind: 'refuse'|'listen', reason, response, barriers: [], followup, lat, lng }
// shift:   { id, start, end }  end가 null이면 전도 중
// contact: { id, createdAt, name, phone, region, status, consentAt, retainUntil, ... }

const pad = (n) => String(n).padStart(2, '0');

export function dayKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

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

/** 날짜가 지났는데 '복귀'를 안 눌렀다면 그날 마지막 기록 시각에 복귀한 것으로 본다 */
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
const share = (n, d) => (d ? n / d : null);

export function summarize(allEvents, allShifts, { period = 'all', now = new Date(), catalog } = {}) {
  const events = inPeriod(allEvents, period, now);
  const shifts = inPeriod(allShifts, period, now, 'start');
  const total = events.length;
  const refuse = count(events, (e) => e.kind === 'refuse');
  const listen = count(events, (e) => e.kind === 'listen');
  const interested = count(events, (e) => e.kind === 'listen' && e.response === 'interested');
  const prayed = count(events, (e) => e.kind === 'listen' && e.response === 'prayed');
  const followup = count(events, (e) => e.followup);
  const workMin = shifts.reduce((a, s) => a + shiftMinutes(s, now), 0);

  const refuseKeys = new Set((catalog?.refuse ?? []).filter((r) => !r.hidden).map((r) => r.key));
  for (const e of events) if (e.kind === 'refuse') refuseKeys.add(e.reason ?? 'pass');
  const refuseReasons = [...refuseKeys]
    .map((key) => {
      const n = count(events, (e) => e.kind === 'refuse' && (e.reason ?? 'pass') === key);
      return { key, n, share: share(n, refuse) };
    })
    .sort((a, b) => b.n - a.n);

  // 마음의 걸림: 들어 준 사람 중 몇 %가 이 생각을 말했나(여러 개 선택이라 합이 100%를 넘을 수 있다)
  const barrierCounts = new Map();
  for (const e of events) {
    if (e.kind !== 'listen') continue;
    for (const b of e.barriers ?? []) barrierCounts.set(b, (barrierCounts.get(b) ?? 0) + 1);
  }
  const barriers = [...barrierCounts.entries()].map(([key, n]) => ({ key, n, share: share(n, listen) })).sort((a, b) => b.n - a.n);
  const listenNoBarrier = count(events, (e) => e.kind === 'listen' && !(e.barriers ?? []).length);

  const hourCounts = new Map();
  for (const e of events) {
    const h = new Date(e.at).getHours();
    hourCounts.set(h, (hourCounts.get(h) ?? 0) + 1);
  }
  const hs = [...hourCounts.keys()];
  const hFrom = Math.min(10, ...hs);
  const hTo = Math.max(18, ...hs);
  const hours = [];
  for (let h = hFrom; h <= hTo; h++) hours.push({ h, n: hourCounts.get(h) ?? 0 });

  const days = new Map();
  const day = (k) => {
    if (!days.has(k)) days.set(k, { date: k, shifts: [], workMin: 0, total: 0, refuse: 0, listen: 0, followup: 0 });
    return days.get(k);
  };
  for (const s of shifts) {
    const d = day(dayKey(s.start));
    d.shifts.push(s);
    d.workMin += shiftMinutes(s, now);
  }
  for (const e of events) {
    const d = day(dayKey(e.at));
    d.total += 1;
    if (e.kind === 'refuse') d.refuse += 1;
    if (e.kind === 'listen') d.listen += 1;
    if (e.followup) d.followup += 1;
  }
  const dayList = [...days.values()]
    .map((d) => ({ ...d, shifts: d.shifts.sort((a, b) => (a.start < b.start ? -1 : 1)) }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  return {
    events,
    shifts,
    total,
    refuse,
    listen,
    interested,
    prayed,
    followup,
    listenRate: share(listen, total),
    funnel: [
      { key: 'met', label: '만남', n: total },
      { key: 'listen', label: '들어 줌', n: listen },
      { key: 'open', label: '관심·영접', n: interested + prayed },
      { key: 'followup', label: '후속 연락', n: followup },
    ],
    refuseReasons,
    barriers,
    listenNoBarrier,
    workMin,
    outings: shifts.length,
    perHour: workMin >= 15 ? total / (workMin / 60) : null,
    hours,
    days: dayList,
  };
}

// ── 후속 연락처 ──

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
  if (d.getDate() < day) d.setDate(0); // 1월 31일 + 1개월 → 2월 말일
  return d.toISOString();
}

/** 보관 기간이 지났거나 곧 끝나는 연락처 */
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

export function daysLeft(contact, now = new Date()) {
  return Math.ceil((new Date(contact.retainUntil).getTime() - now.getTime()) / 86400000);
}

export function contactStatusCounts(contacts) {
  const out = { todo: 0, contacted: 0, connected: 0, stopped: 0 };
  for (const c of contacts) out[c.status ?? 'todo'] = (out[c.status ?? 'todo'] ?? 0) + 1;
  return out;
}
