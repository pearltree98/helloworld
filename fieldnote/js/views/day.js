// 하루 기록: 출퇴근 시각 고치기, 기록 하나씩 고치기·지우기, 그날 지도
import { h, icon, section, chips, toast, confirmSheet, openSheet, fmtDay, hhmm, empty } from '../ui.js';
import { allEvents, allShifts, putShift, deleteShift, putEvent, deleteEvent, uid } from '../db.js';
import { state } from '../state.js';
import { labelOf, eventLabel } from '../catalog.js';
import { dayKey, fmtDuration, shiftMinutes } from '../stats.js';
import { eventMap, mapLegend, EVENT_COLORS, eventColorKey } from './dashboard.js';

/** 'YYYY-MM-DD' + 'HH:MM' → ISO */
const at = (date, time) => {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm).toISOString();
};

export default async function day(date) {
  if (date === 'today' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) date = dayKey(new Date());
  const c = state.catalog;
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const [allE, allS] = await Promise.all([allEvents(), allShifts()]);
  const events = allE.filter((e) => dayKey(e.at) === date);
  const shifts = allS.filter((s) => dayKey(s.start) === date).sort((a, b) => (a.start < b.start ? -1 : 1));
  let map;

  const reject = events.filter((e) => e.kind === 'reject').length;
  const apply = events.filter((e) => e.kind === 'apply').length;
  const workMin = shifts.reduce((a, s) => a + shiftMinutes(s), 0);

  // ── 근무 시각 ──
  const shiftRows = shifts.map((s) => {
    const start = h('input.input.time', { type: 'time', value: hhmm(s.start), 'aria-label': '출근 시각' });
    const end = h('input.input.time', { type: 'time', value: s.end ? hhmm(s.end) : '', 'aria-label': '퇴근 시각', placeholder: '근무 중' });
    const save = async () => {
      if (!start.value) return;
      // 퇴근 칸을 비워도 이미 퇴근한 기록을 '근무 중'으로 되돌리지는 않는다
      const next = { ...s, start: at(date, start.value), end: end.value ? at(date, end.value) : s.end ?? null, autoClosed: false };
      if (next.end && next.end <= next.start) {
        toast('퇴근 시각이 출근 시각보다 늦어야 합니다', 'bad');
        start.value = hhmm(s.start);
        end.value = s.end ? hhmm(s.end) : '';
        return;
      }
      await putShift(next);
      toast('근무 시각을 고쳤습니다');
      rerender();
    };
    start.addEventListener('change', save);
    end.addEventListener('change', save);
    return h(
      'div.shift-edit',
      h('label', h('span', '출근'), start),
      h('span.tilde', '~'),
      h('label', h('span', '퇴근'), end),
      h(
        'button.icon-btn',
        {
          type: 'button',
          'aria-label': '이 근무 기록 삭제',
          onclick: async () => {
            if (!(await confirmSheet({ title: '이 근무 기록을 지울까요?', body: '거절·신청 기록은 남습니다.', ok: '삭제', danger: true }))) return;
            await deleteShift(s.id);
            rerender();
          },
        },
        icon('trash', 18),
      ),
      s.autoClosed ? h('p.hint', { style: { gridColumn: '1 / -1' } }, '퇴근을 누르지 않아 그날 마지막 기록 시각으로 퇴근 처리했습니다. 맞지 않으면 고쳐 주세요.') : null,
    );
  });

  const addShift = h(
    'button.btn.btn-ghost.btn-sm',
    {
      type: 'button',
      onclick: async () => {
        const times = events.map((e) => e.at).sort();
        const start = times[0] ?? at(date, '09:00');
        const end = times[times.length - 1] ?? at(date, '18:00');
        await putShift({ id: uid('s'), start, end: end > start ? end : at(date, '18:00') });
        toast('근무 기록을 추가했습니다. 시각을 확인해 주세요');
        rerender();
      },
    },
    icon('plus', 16),
    '근무 기록 추가',
  );

  // ── 기록 고치기 ──
  function editEvent(e) {
    let kindReason = e.kind === 'apply' ? '__apply' : e.reason ?? 'just_no';
    let industry = e.industry ?? null;
    const close = openSheet(
      `${hhmm(e.at)} 기록`,
      h('div.field', h('div.field-label', '결과'), chips([...c.reason.filter((r) => !r.hidden || r.key === kindReason), { key: '__apply', label: '신청 성공' }], { value: kindReason, name: '결과', onChange: (k) => (kindReason = k ?? kindReason) })),
      h('div.field', h('div.field-label', '업종'), chips(c.industry.filter((x) => !x.hidden || x.key === industry), { value: industry, name: '업종', onChange: (k) => (industry = k) })),
      h('p.hint', e.area ?? (e.lat != null ? `위치 ${e.lat.toFixed(5)}, ${e.lng.toFixed(5)}` : '위치 없음')),
      h(
        'div.sheet-actions',
        h(
          'button.btn.btn-ghost',
          {
            type: 'button',
            style: { color: 'var(--bad-text)' },
            onclick: async () => {
              await deleteEvent(e.id);
              close();
              toast('기록을 지웠습니다');
              rerender();
            },
          },
          '삭제',
        ),
        h(
          'button.btn.btn-primary',
          {
            type: 'button',
            onclick: async () => {
              const kind = kindReason === '__apply' ? 'apply' : 'reject';
              await putEvent({ ...e, kind, reason: kind === 'reject' ? kindReason : null, industry });
              close();
              toast('고쳤습니다');
              rerender();
            },
          },
          '저장',
        ),
      ),
    );
  }

  const mapEl = h('div.map');
  const node = h(
    'div.page.page-narrow',
    section(
      '요약',
      h(
        'div.kpis',
        h('div.kpi', h('div.kpi-label', '거절'), h('div.kpi-value', reject, h('small', '회'))),
        h('div.kpi', h('div.kpi-label', '신청'), h('div.kpi-value', apply, h('small', '건'))),
        h('div.kpi', h('div.kpi-label', '근무'), h('div.kpi-value.kpi-text', workMin ? fmtDuration(workMin) : '—')),
      ),
    ),
    section('출근 · 퇴근', { action: addShift }, shiftRows.length ? shiftRows : h('p.small.muted', '이날은 출퇴근 기록이 없습니다.')),
    section(
      `기록 ${events.length}건`,
      { desc: '잘못 누른 기록은 눌러서 고치거나 지울 수 있습니다.' },
      events.length
        ? h(
            'ul.list',
            events.map((e) =>
              h(
                'li.row',
                { onclick: () => editEvent(e), role: 'button', tabindex: '0', onkeydown: (ev) => ev.key === 'Enter' && editEvent(e) },
                h('span.dot', { style: { background: EVENT_COLORS[eventColorKey(e)] } }),
                h('div.row-time', hhmm(e.at)),
                h('div.row-main', h('div.row-title', eventLabel(c, e)), h('div.row-sub', [labelOf(c, 'industry', e.industry), e.area ?? (e.lat != null ? '위치 기록됨' : '위치 없음')].join(' · '))),
                icon('edit', 16),
              ),
            ),
          )
        : empty('이날은 기록이 없습니다.'),
    ),
    events.some((e) => e.lat != null) ? section('이날 다닌 곳', h('div.map-wrap.map-sm', mapEl, mapLegend())) : null,
  );

  return {
    title: fmtDay(date),
    back: '#/log',
    node,
    onMount() {
      if (events.some((e) => e.lat != null)) eventMap(mapEl, events).then((m) => (map = m));
    },
    onLeave() {
      map?.remove();
    },
  };
}
