// 데모 데이터: 2주치 가상 출퇴근과 거절·신청 기록. 모두 demo: true라 설정에서 데모만 지울 수 있다.
// 재연락 고객 연락처도 ‘예시 1’, ‘010-0000-0001’처럼 누가 봐도 가짜인 값만 쓴다.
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

// 하루에 도는 동네(가상의 상가 거리 중심점)
const AREAS = [
  ['금천구 가산동', 37.4786, 126.8826],
  ['구로구 구로동', 37.4893, 126.8862],
  ['금천구 독산동', 37.4714, 126.8941],
  ['영등포구 문래동', 37.5178, 126.8946],
  ['구로구 개봉동', 37.4946, 126.8584],
];
const IND_WEIGHT = [['restaurant', 6], ['cafe', 4], ['convenience', 3], ['bar', 2], ['hardware', 2], ['realty', 3], ['laundry', 2], ['pharmacy', 2], ['salon', 2], [null, 2]];
// 업종별 '카드 있음' 비율과 신청 확률(가상)
const HAS_CARD = { restaurant: 0.55, cafe: 0.45, convenience: 0.6, bar: 0.6, hardware: 0.35, realty: 0.7, laundry: 0.3, pharmacy: 0.65, salon: 0.4, null: 0.5 };
const APPLY = { restaurant: 0.025, cafe: 0.04, convenience: 0.02, bar: 0.015, hardware: 0.06, realty: 0.02, laundry: 0.07, pharmacy: 0.02, salon: 0.05, null: 0.03 };

export function generateDemo(now = new Date(), days = 14) {
  const r = rng(20261202);
  const weighted = (pairs) => {
    const total = pairs.reduce((a, [, w]) => a + w, 0);
    let x = r() * total;
    for (const [k, w] of pairs) if ((x -= w) <= 0) return k;
    return pairs[pairs.length - 1][0];
  };
  const events = [];
  const shifts = [];
  const contacts = [];
  for (let d = days; d >= 1; d--) {
    const day = new Date(now);
    day.setDate(now.getDate() - d);
    if (day.getDay() === 0 || (day.getDay() === 6 && r() < 0.7)) continue;
    const start = new Date(day);
    start.setHours(9 + Math.floor(r() * 2), Math.floor(r() * 60), 0, 0);
    const end = new Date(day);
    end.setHours(17 + Math.floor(r() * 2), Math.floor(r() * 60), 0, 0);
    const shift = { id: `demo_s${d}`, start: start.toISOString(), end: end.toISOString(), demo: true };
    shifts.push(shift);

    const [area, lat0, lng0] = AREAS[Math.floor(r() * AREAS.length)];
    let lat = lat0;
    let lng = lng0;
    let t = start.getTime() + 10 * 60000;
    let i = 0;
    for (;;) {
      const lunch = new Date(t).getHours() === 12; // 점심엔 식당이 바빠 덜 다닌다
      t += (lunch ? 18 : 9 + r() * 14) * 60000;
      if (t > end.getTime() - 3 * 60000) break;
      lat += (r() - 0.5) * 0.0012;
      lng += (r() - 0.5) * 0.0012;
      const industry = weighted(IND_WEIGHT);
      const apply = r() < APPLY[industry];
      const id = `demo_e${d}_${i++}`;
      // 고객층(대략): 약 70%만 고른 것으로
      const seg = r() < 0.7
        ? {
            role: weighted([['owner', 5], ['staff', 4], ['manager', 1.5]]),
            gender: weighted([['m', 5], ['f', 5]]),
            age: weighted([['20', 2], ['30', 3], ['40', 4], ['50', 4], ['60', 2]]),
          }
        : { role: null, gender: null, age: null };
      const consult = !apply && r() < 0.05;
      const callback = !apply && (consult ? r() < 0.7 : r() < 0.05);
      const likelihood = callback ? ['high', 'mid', 'mid', 'low'][Math.floor(r() * 4)] : null;
      if (callback) {
        const n = contacts.length + 1;
        const at = new Date(t).toISOString();
        const cb = new Date(t + (3 + Math.floor(r() * 20)) * 86400000);
        const SITUATIONS = [
          ['지금 쓰는 카드 혜택을 잘 모르고 쓰신다고 함. 비교해서 알려드리기로 함', '쓰시는 카드와 혜택 비교표 드리기'],
          ['연회비가 아깝다고 하심. 사용액 들어 보니 적립으로 충분히 상쇄됨', '연회비 상쇄 계산해서 보여드리기'],
          ['다음 달 카드 만기라 그때 다시 오라고 하심', '만기 즈음 방문'],
          ['포인트 쓰기 어렵지 않냐고 물어보심. 포인트샵 설명드림', '포인트샵 사용법 화면으로 보여드리기'],
        ];
        const [situation, todo] = SITUATIONS[Math.floor(r() * SITUATIONS.length)];
        contacts.push({
          id: `demo_c${n}`,
          createdAt: at,
          name: `예시 ${n}`,
          phone: r() < 0.7 ? `0100000${String(n).padStart(4, '0')}` : null,
          shop: null,
          industry,
          ...seg,
          likelihood,
          note: situation,
          todo,
          nextMethod: ['visit', 'visit', 'call'][Math.floor(r() * 3)],
          cards: [['hyundai'], ['samsung', 'shinhan'], ['kb'], ['hyundai', 'lotte']][Math.floor(r() * 4)],
          cardName: null,
          spend: ['100_300', '300_500', '500_1000', 'o1000'][Math.floor(r() * 4)],
          placeDesc: null,
          lat,
          lng,
          area,
          callbackDate: r() < 0.6 ? `${cb.getFullYear()}-${String(cb.getMonth() + 1).padStart(2, '0')}-${String(cb.getDate()).padStart(2, '0')}` : null,
          status: ['todo', 'todo', 'contacted', 'applied', 'stopped'][Math.floor(r() * 5)],
          consentAt: at,
          consentText: '(데모)',
          retainUntil: addMonths(at, 12),
          eventId: id,
          followups: [],
          demo: true,
        });
      }
      events.push({
        id,
        ...(callback ? { callback: true, likelihood, contactId: `demo_c${contacts.length}` } : {}),
        at: new Date(t).toISOString(),
        kind: apply ? 'apply' : 'reject',
        reason: apply ? null : r() < HAS_CARD[industry] ? 'has_card' : 'just_no',
        industry,
        shiftId: shift.id,
        lat,
        lng,
        accuracy: 8 + Math.floor(r() * 20),
        area,
        address: null,
        ...seg,
        demo: true,
        ...(consult ? { kind: 'consult', reason: null } : {}),
      });
    }
  }
  return { events, shifts, contacts };
}
