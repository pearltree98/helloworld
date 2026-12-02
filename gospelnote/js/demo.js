// 데모 데이터: 6주치 가상 전도 기록. 모두 demo: true. 연락처도 누가 봐도 가짜인 값만 쓴다.
import { addMonths } from './stats.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AREAS = [
  ['구로구 구로동', 37.5031, 126.8822],
  ['영등포구 영등포동', 37.5159, 126.9076],
  ['금천구 독산동', 37.4714, 126.8941],
  ['구로구 개봉동', 37.4946, 126.8584],
];
const REFUSE = [['pass', 9], ['busy', 5], ['no_interest', 5], ['other_religion', 2], ['church_aversion', 3], ['believer', 2]];
const BARRIER = [['not_now', 5], ['no_need', 4], ['church_hurt', 4], ['self_righteous', 3], ['atheism', 3], ['other_religion', 3], ['pluralism', 2], ['suffering', 2], ['family', 1], ['cult_wary', 2]];

export function generateDemo(now = new Date(), weeks = 6) {
  const r = rng(126);
  const weighted = (pairs) => {
    const total = pairs.reduce((a, [, w]) => a + w, 0);
    let x = r() * total;
    for (const [k, w] of pairs) if ((x -= w) <= 0) return k;
    return pairs[pairs.length - 1][0];
  };
  const events = [];
  const shifts = [];
  const contacts = [];
  for (let d = weeks * 7; d >= 1; d--) {
    const day = new Date(now);
    day.setDate(now.getDate() - d);
    const dow = day.getDay();
    const go = dow === 6 ? r() < 0.9 : dow === 3 ? r() < 0.4 : false; // 토요일 오후, 가끔 수요일 저녁
    if (!go) continue;
    const start = new Date(day);
    if (dow === 6) start.setHours(13 + Math.floor(r() * 2), Math.floor(r() * 60), 0, 0);
    else start.setHours(18, 30 + Math.floor(r() * 20), 0, 0);
    const end = new Date(start.getTime() + (dow === 6 ? 120 + r() * 60 : 70 + r() * 30) * 60000);
    const shift = { id: `demo_s${d}`, start: start.toISOString(), end: end.toISOString(), demo: true };
    shifts.push(shift);
    const [area, lat0, lng0] = AREAS[Math.floor(r() * AREAS.length)];
    let t = start.getTime() + 5 * 60000;
    let i = 0;
    for (;;) {
      t += (2 + r() * 6) * 60000;
      if (t > end.getTime() - 60000) break;
      const listen = r() < 0.33;
      const e = {
        id: `demo_e${d}_${i++}`,
        at: new Date(t).toISOString(),
        kind: listen ? 'listen' : 'refuse',
        reason: listen ? null : weighted(REFUSE),
        response: listen ? weighted([['listened', 6], ['interested', 3], ['prayed', 1]]) : null,
        barriers: [],
        memo: null,
        followup: false,
        contactId: null,
        shiftId: shift.id,
        lat: lat0 + (r() - 0.5) * 0.002,
        lng: lng0 + (r() - 0.5) * 0.002,
        accuracy: 10,
        area,
        address: null,
        demo: true,
      };
      if (listen) {
        const nb = e.response === 'prayed' ? Math.floor(r() * 2) : 1 + Math.floor(r() * 2);
        for (let k = 0; k < nb; k++) {
          const b = weighted(BARRIER);
          if (!e.barriers.includes(b)) e.barriers.push(b);
        }
        if (e.response !== 'listened' && r() < 0.5) {
          e.followup = true;
          const n = contacts.length + 1;
          contacts.push({
            id: `demo_c${n}`,
            createdAt: e.at,
            name: `예시 ${n}`,
            phone: `0100000${String(n).padStart(4, '0')}`,
            region: area,
            status: ['todo', 'contacted', 'connected', 'stopped'][Math.floor(r() * 4)],
            consentAt: e.at,
            consentText: '(데모)',
            noteConsent: false,
            noteConsentText: null,
            note: null,
            talk: null,
            eventId: null,
            retainUntil: addMonths(e.at, 12),
            followups: [],
            demo: true,
          });
        }
      }
      events.push(e);
    }
  }
  return { events, shifts, contacts };
}
