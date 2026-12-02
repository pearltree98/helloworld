// 한눈에 보기: 만남·반응 흐름, 마음의 걸림, 거절 이유, 시간대, 지도, 날짜별 전도
import { h, icon, section, empty, fmtDay, hhmm } from '../ui.js';
import { allEvents, allShifts, allContacts } from '../db.js';
import { state } from '../state.js';
import { labelOf, encounterLabel, STATUSES } from '../catalog.js';
import { summarize, fmtDuration, contactStatusCounts } from '../stats.js';
import { loadLeaflet, baseMap } from '../maplib.js';

let period = 'month';
export const setPeriod = (p) => {
  period = p;
};

export const EVENT_COLORS = { refuse: 'var(--c-no)', listen: 'var(--c-card)', followup: 'var(--c-apply)' };
export const eventColorKey = (e) => (e.followup ? 'followup' : e.kind === 'listen' ? 'listen' : 'refuse');

const pctText = (x) => (x == null ? '' : `${Math.round(x * 100)}%`);

export function dayRow(d) {
  const times = d.shifts.length ? d.shifts.map((s) => `${hhmm(s.start)}–${s.end ? hhmm(s.end) : '전도 중'}`).join(', ') : '나간 기록 없음';
  return h(
    'li.row',
    { onclick: () => (location.hash = `#/day/${d.date}`), role: 'link', tabindex: '0', onkeydown: (e) => e.key === 'Enter' && (location.hash = `#/day/${d.date}`) },
    h('div.row-main', h('div.row-title', fmtDay(d.date)), h('div.row-sub', `${times}${d.workMin ? ` · ${fmtDuration(d.workMin)}` : ''}`)),
    h('div.row-nums', h('b', d.total), h('span', '명'), d.listen ? [h('b', d.listen), h('span', '들어줌')] : null),
    icon('chevron', 18),
  );
}

export function mapLegend() {
  return h(
    'div.map-legend',
    h('span', h('i.dot', { style: { background: EVENT_COLORS.refuse } }), '거절'),
    h('span', h('i.dot', { style: { background: EVENT_COLORS.listen } }), '들어줌'),
    h('span', h('i.dot', { style: { background: EVENT_COLORS.followup } }), '후속 연락'),
  );
}

export async function eventMap(el, events) {
  const pts = events.filter((e) => e.lat != null);
  if (!pts.length) {
    el.replaceChildren(h('div.map-fallback', '위치가 기록된 만남이 없습니다.'));
    return null;
  }
  try {
    const L = await loadLeaflet();
    if (!el.isConnected) return null;
    const map = baseMap(L, el, { zoom: 15 });
    const css = getComputedStyle(document.documentElement);
    const esc = (t) => t.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch]);
    for (const e of pts) {
      L.circleMarker([e.lat, e.lng], { radius: 6, weight: 2, color: '#ffffff', fillColor: css.getPropertyValue(EVENT_COLORS[eventColorKey(e)].slice(4, -1)).trim(), fillOpacity: 0.95 })
        .bindTooltip(esc(`${hhmm(e.at)} ${encounterLabel(state.catalog, e)}`))
        .addTo(map);
    }
    map.fitBounds(pts.map((e) => [e.lat, e.lng]), { padding: [24, 24], maxZoom: 17 });
    return map;
  } catch {
    el.replaceChildren(h('div.map-fallback', '지도를 불러오지 못했습니다.'));
    return null;
  }
}

/** 이름 · 막대 · 건수 · 비율 */
function barRows(items, { max, note } = {}) {
  const top = max ?? Math.max(1, ...items.map((x) => x.n));
  return h(
    'div.ind-table',
    items.map((x) =>
      h(
        'div.ind-row',
        h('div.ind-name', x.label),
        h('div.bar', { title: `${x.label} ${x.n}` }, h('div.bar-fill', { style: { width: `${(x.n / top) * 100}%` } })),
        h('div.ind-n', h('b', x.n), x.unit ?? '명'),
        x.detail || note ? h('div.ind-detail', x.detail ?? note) : null,
      ),
    ),
  );
}

export default async function dashboard() {
  const [events, shifts, contacts] = await Promise.all([allEvents(), allShifts(), allContacts()]);
  const c = state.catalog;
  const mount = h('div');
  let map;
  let mounted = false;
  let pendingMap = null;
  const drawMap = () => {
    if (!mounted || !pendingMap) return;
    const { el, list } = pendingMap;
    pendingMap = null;
    eventMap(el, list).then((m) => (map = m));
  };

  const switcher = h('div.period', { role: 'tablist', 'aria-label': '기간' });
  const drawSwitch = () =>
    switcher.replaceChildren(
      ...[['today', '오늘'], ['week', '이번 주'], ['month', '이번 달'], ['all', '전체']].map(([k, label]) =>
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(period === k), class: period === k ? 'on' : '', onclick: () => { period = k; drawSwitch(); render(); } }, label),
      ),
    );
  drawSwitch();

  function render() {
    map?.remove();
    map = null;
    const s = summarize(events, shifts, { period, catalog: c });
    if (!s.total && !s.shifts.length) {
      const hasAny = events.length || shifts.length;
      mount.replaceChildren(h('section.section', empty(`${period === 'today' ? '오늘은 아직' : '이 기간에는'} 기록이 없습니다.${hasAny ? ' 위에서 다른 기간을 골라 보세요.' : ''}`, hasAny ? null : h('a.btn.btn-primary.btn-sm', { href: '#/' }, '전도 화면으로'))));
      return;
    }

    const kpis = h(
      'section.section',
      h(
        'div.kpi-grid',
        h('div.kpi', h('div.kpi-label', '만난 사람'), h('div.kpi-value', s.total, h('small', '명')), h('div.kpi-sub', `거절 ${s.refuse}명`)),
        h('div.kpi', h('div.kpi-label', '들어 줌'), h('div.kpi-value', s.listen, h('small', '명')), h('div.kpi-sub', s.listenRate == null ? '—' : `만난 사람의 ${pctText(s.listenRate)}`)),
        h('div.kpi', h('div.kpi-label', '관심·영접'), h('div.kpi-value', s.interested + s.prayed, h('small', '명')), h('div.kpi-sub', `영접 기도 ${s.prayed}명`)),
        h('div.kpi', h('div.kpi-label', '후속 연락'), h('div.kpi-value', s.followup, h('small', '명')), h('div.kpi-sub', '동의 받은 연락처')),
        h('div.kpi', h('div.kpi-label', '전도 시간'), h('div.kpi-value.kpi-text', fmtDuration(s.workMin)), h('div.kpi-sub', `${s.outings}번 나감`)),
        h('div.kpi', h('div.kpi-label', '시간당 만남'), h('div.kpi-value', s.perHour == null ? '—' : s.perHour.toFixed(1), s.perHour == null ? null : h('small', '명'))),
      ),
    );

    const funnel = section(
      '반응의 흐름',
      { desc: '만난 사람 중 어디까지 이어졌는지' },
      barRows(s.funnel.map((f, i) => ({ label: f.label, n: f.n, detail: i === 0 ? null : s.total ? `만난 사람의 ${pctText(f.n / s.total)}` : null })), { max: Math.max(1, s.total) }),
    );

    const barriers = section(
      '복음을 막고 있는 생각·마음',
      { desc: s.listen ? `들어 준 ${s.listen}명이 말한 것(여러 개 선택). 비율은 들어 준 사람 중 몇 %인지` : '들어 준 사람이 아직 없습니다.' },
      s.barriers.length
        ? barRows(s.barriers.map((b) => ({ label: labelOf(c, 'barrier', b.key), n: b.n, detail: `들어 준 사람의 ${pctText(b.share)}` })))
        : s.listen ? h('p.small.muted', '기록된 마음의 걸림이 없습니다.') : null,
      s.listenNoBarrier ? h('p.small.muted', `걸림을 기록하지 않은 사람 ${s.listenNoBarrier}명`) : null,
    );

    const refusals = section(
      '거절 이유',
      { desc: s.refuse ? `거절 ${s.refuse}명의 이유` : '거절 기록이 없습니다.' },
      s.refuse ? barRows(s.refuseReasons.filter((r) => r.n).map((r) => ({ label: labelOf(c, 'refuse', r.key), n: r.n, detail: pctText(r.share) }))) : null,
    );

    const maxH = Math.max(1, ...s.hours.map((x) => x.n));
    const peak = s.hours.reduce((a, b) => (b.n > a.n ? b : a), s.hours[0]);
    const hourSection = section(
      '시간대별 만남',
      { desc: peak?.n ? `가장 많이 만난 시간: ${peak.h}시대 ${peak.n}명` : '' },
      h(
        'div.hour-chart',
        { role: 'img', 'aria-label': s.hours.map((x) => `${x.h}시 ${x.n}명`).join(', ') },
        s.hours.map((x) =>
          h('div.hour-col', { title: `${x.h}시대 ${x.n}명` }, h('div.hour-val', x === peak && x.n ? x.n : ''), h('div.hour-bar', { style: { height: `${(x.n / maxH) * 100}%` }, class: x.n ? '' : 'zero' }), h('div.hour-lbl', x.h % 2 === 0 || s.hours.length <= 12 ? x.h : '')),
        ),
      ),
    );

    const sc = contactStatusCounts(contacts);
    const contactSection = section(
      '후속 연락 진행',
      { desc: '전체 기간 · 지금 보관 중인 연락처', action: h('a.link', { href: '#/contacts' }, '연락처 보기', icon('chevron', 16)) },
      h('div.kpis', STATUSES.slice(0, 3).map((st) => h('div.kpi', h('div.kpi-label', st.label), h('div.kpi-value', sc[st.key], h('small', '명'))))),
    );

    const mapEl = h('div.map');
    const mapSection = section('어디서 전했나', h('div.map-wrap.map-sm', mapEl, mapLegend()));
    const daysSection = section('날짜별 전도', { desc: '누르면 그날의 만남과 나간·복귀 시각을 보고 고칠 수 있습니다.' }, h('ul.list', s.days.map(dayRow)));

    mount.replaceChildren(kpis, h('div.grid-2', h('div', funnel, refusals, hourSection), h('div', barriers, contactSection)), mapSection, daysSection);
    pendingMap = { el: mapEl, list: s.events };
    drawMap();
  }

  render();
  const node = h('div.page', h('div', { style: { margin: '4px 0 0' } }, switcher), mount);
  return {
    title: '한눈에 보기',
    node,
    onMount() {
      mounted = true;
      drawMap();
    },
    onLeave() {
      map?.remove();
    },
  };
}
