// 기록: 날짜별 목록(전체 기간)
import { h, section, empty } from '../ui.js';
import { allEvents, allShifts } from '../db.js';
import { state } from '../state.js';
import { summarize } from '../stats.js';
import { dayRow } from './dashboard.js';

export default async function log() {
  const [events, shifts] = await Promise.all([allEvents(), allShifts()]);
  const s = summarize(events, shifts, { period: 'all', catalog: state.catalog });

  // 달별로 묶는다
  const months = new Map();
  for (const d of s.days) {
    const k = d.date.slice(0, 7);
    if (!months.has(k)) months.set(k, []);
    months.get(k).push(d);
  }

  const node = h(
    'div.page.page-narrow',
    s.days.length
      ? [...months.entries()].map(([k, days]) => {
          const [y, m] = k.split('-').map(Number);
          const rej = days.reduce((a, d) => a + d.reject, 0);
          const app = days.reduce((a, d) => a + d.apply, 0);
          return section(`${y}년 ${m}월`, { desc: `${days.length}일 · 거절 ${rej}회 · 신청 ${app}건` }, h('ul.list', days.map(dayRow)));
        })
      : h('section.section', empty('아직 기록이 없습니다.', h('a.btn.btn-primary.btn-sm', { href: '#/' }, '카운터로'))),
  );
  return { title: '기록', node };
}
