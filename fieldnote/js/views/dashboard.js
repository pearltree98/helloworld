// 한눈에 보기: 거절 횟수, 근무 시간, 업종·사유·시간대별, 날짜별 근무, 지도
import { h, icon, section, empty, fmtDay, hhmm } from '../ui.js';
import { allEvents, allShifts } from '../db.js';
import { state } from '../state.js';
import { labelOf, eventLabel, segmentLabel } from '../catalog.js';
import { summarize, fmtDuration } from '../stats.js';
import { loadLeaflet, baseMap } from '../maplib.js';

let period = 'today';
/** 다른 화면에서 기간을 정해 들어올 때(예: 데모 데이터를 넣은 뒤 전체 기간) */
export const setPeriod = (p) => {
  period = p;
};

export const EVENT_COLORS = { has_card: 'var(--c-card)', just_no: 'var(--c-no)', apply: 'var(--c-apply)', consult: 'var(--c-consult)', other: 'var(--c-other)' };
export const eventColorKey = (e) => (e.kind === 'apply' ? 'apply' : e.kind === 'consult' ? 'consult' : e.reason === 'has_card' ? 'has_card' : e.reason === 'just_no' || !e.reason ? 'just_no' : 'other');

export function dayRow(d) {
  const times = d.shifts.length
    ? d.shifts.map((s) => `${hhmm(s.start)}–${s.end ? hhmm(s.end) : '근무 중'}`).join(', ')
    : '근무 기록 없음';
  return h(
    'li.row',
    { onclick: () => (location.hash = `#/day/${d.date}`), role: 'link', tabindex: '0', onkeydown: (e) => e.key === 'Enter' && (location.hash = `#/day/${d.date}`) },
    h('div.row-main', h('div.row-title', fmtDay(d.date)), h('div.row-sub', `${times}${d.workMin ? ` · ${fmtDuration(d.workMin)}` : ''}`)),
    h('div.row-nums', h('b', d.reject), h('span', '거절'), d.consult ? [h('b', d.consult), h('span', '상담')] : null, d.apply ? [h('b', d.apply), h('span', '신청')] : null),
    icon('chevron', 18),
  );
}

/** 지도에 기록 점 찍기(작은 지도·큰 지도 공용) */
export async function eventMap(el, events, { height } = {}) {
  const pts = events.filter((e) => e.lat != null);
  if (!pts.length) {
    el.replaceChildren(h('div.map-fallback', '위치가 기록된 방문이 없습니다.'));
    return null;
  }
  try {
    const L = await loadLeaflet();
    if (!el.isConnected) return null;
    if (height) el.style.height = height;
    const map = baseMap(L, el, { zoom: 15 });
    for (const e of pts) {
      L.circleMarker([e.lat, e.lng], {
        radius: 6,
        weight: 2,
        color: '#ffffff',
        fillColor: getComputedStyle(document.documentElement).getPropertyValue(EVENT_COLORS[eventColorKey(e)].slice(4, -1)).trim(),
        fillOpacity: 0.95,
      })
        .bindTooltip(`${hhmm(e.at)} ${eventLabel(state.catalog, e)} · ${labelOf(state.catalog, 'industry', e.industry)}${e.memo ? ` · ${e.memo.slice(0, 40)}` : ''}`.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch]))
        .addTo(map);
    }
    map.fitBounds(pts.map((e) => [e.lat, e.lng]), { padding: [24, 24], maxZoom: 17 });
    return map;
  } catch {
    el.replaceChildren(h('div.map-fallback', '지도를 불러오지 못했습니다.'));
    return null;
  }
}

export function mapLegend() {
  const c = state.catalog;
  return h(
    'div.map-legend',
    h('span', h('i.dot', { style: { background: EVENT_COLORS.has_card } }), labelOf(c, 'reason', 'has_card')),
    h('span', h('i.dot', { style: { background: EVENT_COLORS.just_no } }), labelOf(c, 'reason', 'just_no')),
    c.reason.some((r) => !['has_card', 'just_no'].includes(r.key)) ? h('span', h('i.dot', { style: { background: EVENT_COLORS.other } }), '기타 사유') : null,
    h('span', h('i.dot', { style: { background: EVENT_COLORS.consult } }), '상담'),
    h('span', h('i.dot', { style: { background: EVENT_COLORS.apply } }), '신청'),
  );
}

export default async function dashboard() {
  const [events, shifts] = await Promise.all([allEvents(), allShifts()]);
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
      ...[
        ['today', '오늘'],
        ['week', '이번 주'],
        ['month', '이번 달'],
        ['all', '전체'],
      ].map(([k, label]) =>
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
      mount.replaceChildren(
        h(
          'section.section',
          empty(
            `${period === 'today' ? '오늘은 아직' : '이 기간에는'} 기록이 없습니다.${hasAny ? ' 위에서 다른 기간을 골라 보세요.' : ''}`,
            hasAny ? null : h('a.btn.btn-primary.btn-sm', { href: '#/' }, '카운터로'),
          ),
        ),
      );
      return;
    }

    const kpis = h(
      'section.section',
      h(
        'div.kpi-grid',
        h('div.kpi', h('div.kpi-label', '거절'), h('div.kpi-value', s.reject, h('small', '회')), h('div.kpi-sub', `상담 ${s.consult}건 · 후속 고객 ${s.callback}명`)),
        h('div.kpi', h('div.kpi-label', '신청'), h('div.kpi-value', s.apply, h('small', '건')), h('div.kpi-sub', s.applyRate == null ? '—' : `방문 ${s.total}곳 중 ${(s.applyRate * 100).toFixed(1)}%`)),
        h('div.kpi', h('div.kpi-label', '근무 시간'), h('div.kpi-value.kpi-text', fmtDuration(s.workMin)), h('div.kpi-sub', `${s.workDays}일 근무`)),
        h('div.kpi', h('div.kpi-label', '시간당 방문'), h('div.kpi-value', s.perHour == null ? '—' : s.perHour.toFixed(1), s.perHour == null ? null : h('small', '곳')), h('div.kpi-sub', '거절+신청 ÷ 근무 시간')),
      ),
    );

    // 거절 사유: 한 막대를 나눠 비율을 보여 준다
    const reasonRows = s.reasons.filter((r) => r.n > 0 || ['has_card', 'just_no'].includes(r.key));
    const reasonSection = section(
      '거절 사유',
      { desc: s.reject ? `거절 ${s.reject}회의 이유` : '거절 기록이 없습니다.' },
      s.reject
        ? h(
            'div.seg-bar',
            { role: 'img', 'aria-label': reasonRows.map((r) => `${labelOf(c, 'reason', r.key)} ${r.n}회`).join(', ') },
            reasonRows.filter((r) => r.n).map((r) =>
              h('div.seg-part', {
                style: { flexGrow: r.n, background: EVENT_COLORS[eventColorKey({ kind: 'reject', reason: r.key })] },
                title: `${labelOf(c, 'reason', r.key)} ${r.n}회 (${Math.round(r.share * 100)}%)`,
              }),
            ),
          )
        : null,
      h(
        'ul.legend-list',
        reasonRows.map((r) =>
          h(
            'li',
            h('i.dot', { style: { background: EVENT_COLORS[eventColorKey({ kind: 'reject', reason: r.key })] } }),
            h('span.legend-name', labelOf(c, 'reason', r.key)),
            h('b', `${r.n}회`),
            h('span.muted', r.share == null ? '' : `${Math.round(r.share * 100)}%`),
          ),
        ),
      ),
    );

    // 업종
    const maxInd = Math.max(1, ...s.industries.map((x) => x.total));
    const industrySection = section(
      '업종별',
      { desc: '방문(거절+신청) 수. 오른쪽은 거절 중 ‘카드 있음’ 비율' },
      s.industries.length
        ? h(
            'div.ind-table',
            s.industries.map((x) =>
              h(
                'div.ind-row',
                { class: x.key === null ? 'none' : '' },
                h('div.ind-name', labelOf(c, 'industry', x.key)),
                h('div.bar', { title: `${x.total}곳` }, h('div.bar-fill', { style: { width: `${(x.total / maxInd) * 100}%` } })),
                h('div.ind-n', h('b', x.total), '곳'),
                h('div.ind-detail', `거절 ${x.reject}${x.apply ? ` · 신청 ${x.apply}` : ''}${x.consult ? ` · 상담 ${x.consult}` : ''}${x.callback ? ` · 후속 ${x.callback}` : ''}${x.hasCardShare == null ? '' : ` · 카드 있음 ${Math.round(x.hasCardShare * 100)}%`}`),
              ),
            ),
          )
        : h('p.small.muted', '기록이 없습니다.'),
    );

    // 시간대
    const maxH = Math.max(1, ...s.hours.map((x) => x.n));
    const peak = s.hours.reduce((a, b) => (b.n > a.n ? b : a), s.hours[0]);
    const hourSection = section(
      '시간대별 방문',
      { desc: peak?.n ? `가장 많이 다닌 시간: ${peak.h}시대 ${peak.n}곳` : '' },
      h(
        'div.hour-chart',
        { role: 'img', 'aria-label': s.hours.map((x) => `${x.h}시 ${x.n}곳`).join(', ') },
        s.hours.map((x) =>
          h(
            'div.hour-col',
            { title: `${x.h}시대 ${x.n}곳` },
            h('div.hour-val', x === peak && x.n ? x.n : ''),
            h('div.hour-bar', { style: { height: `${(x.n / maxH) * 100}%` }, class: x.n ? '' : 'zero' }),
            h('div.hour-lbl', x.h % 2 === 0 || s.hours.length <= 12 ? x.h : ''),
          ),
        ),
      ),
    );

    const daysSection = section(
      '날짜별 근무',
      { desc: '누르면 그날의 기록과 출퇴근 시각을 보고 고칠 수 있습니다.' },
      h('ul.list', s.days.map(dayRow)),
    );

    const mapEl = h('div.map');
    const mapSection = section('어디서 다녔나', h('div.map-wrap.map-sm', mapEl, mapLegend()));

    // 고객층별: 어떤 사람에게서 대화가 이어졌나
    const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
    const segRows = (rows, dim) => {
      const max = Math.max(1, ...rows.map((x) => x.total));
      return h(
        'div.ind-table.seg-table',
        rows.map((x) =>
          h(
            'div.ind-row',
            h('div.ind-name', dim ? labelOf(c, dim, x.key) : segmentLabel(x)),
            h('div.bar', { title: `${x.total}곳` }, h('div.bar-fill', { style: { width: `${(x.total / max) * 100}%` } })),
            h('div.ind-n', h('b', x.total), '명'),
            h('div.ind-detail', `관심 ${pct(x.interestRate)} · 신청 ${x.apply}${x.hasCardShare == null ? '' : ` · 카드 있음 ${pct(x.hasCardShare)}`}`),
          ),
        ),
      );
    };
    const segmentSection = s.segmentedCount
      ? section(
          '고객층별',
          { desc: `고객층을 고른 ${s.segmentedCount}명 기준. 관심 = 상담·후속 고객·신청으로 대화가 이어진 비율, 카드 있음 = 거절 중 ‘카드 있음’ 비율.` },
          s.segmentCombos.length ? [h('h3.subhead', '자주 만난 고객층'), segRows(s.segmentCombos.slice(0, 6))] : null,
          s.segments.role.length ? [h('h3.subhead', '직위'), segRows(s.segments.role, 'role')] : null,
          s.segments.age.length ? [h('h3.subhead', '연령대'), segRows(s.segments.age, 'age')] : null,
          s.segments.gender.length ? [h('h3.subhead', '성별'), segRows(s.segments.gender, 'gender')] : null,
        )
      : section('고객층별', { desc: '카운터에서 직위·성별·연령대를 고르고 기록하면, 어떤 고객층과 대화가 잘 이어지는지 여기에 나옵니다.' });

    mount.replaceChildren(kpis, h('div.grid-2', h('div', reasonSection, hourSection), h('div', industrySection, segmentSection)), mapSection, daysSection);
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
