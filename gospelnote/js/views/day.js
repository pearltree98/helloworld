// 하루 기록: 나감·복귀 시각과 장소 고치기, 만남 하나씩 고치기·지우기, 그날 지도
import { h, icon, section, toast, confirmSheet, fmtDay, hhmm, empty } from '../ui.js';
import { allEvents, allShifts, putShift, deleteShift, uid } from '../db.js';
import { state } from '../state.js';
import { encounterLabel } from '../catalog.js';
import { findPersonalInfo } from '../privacy.js';
import { dayKey, fmtDuration, shiftMinutes } from '../stats.js';
import { eventMap, mapLegend, EVENT_COLORS, eventColorKey } from './dashboard.js';
import { openEncounterEditor } from './encounter.js';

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

  const refuse = events.filter((e) => e.kind === 'refuse').length;
  const listen = events.filter((e) => e.kind === 'listen').length;
  const workMin = shifts.reduce((a, s) => a + shiftMinutes(s), 0);

  // ── 나감·복귀 시각 ──
  const shiftRows = shifts.map((s) => {
    const start = h('input.input.time', { type: 'time', value: hhmm(s.start), 'aria-label': '나간 시각' });
    const end = h('input.input.time', { type: 'time', value: s.end ? hhmm(s.end) : '', 'aria-label': '복귀 시각' });
    const place = h('input.input', { type: 'text', maxLength: 30, value: s.place ?? '', placeholder: '장소 예: 구로역 2번 출구 광장', 'aria-label': '전도 장소' });
    place.addEventListener('change', async () => {
      if (findPersonalInfo(place.value).length) {
        toast('장소에는 사람 이름·연락처를 적지 마세요', 'bad');
        place.value = s.place ?? '';
        return;
      }
      await putShift({ ...s, place: place.value.trim() || null });
      toast('장소를 저장했습니다');
    });
    const save = async () => {
      if (!start.value) return;
      // 복귀 칸을 비워도 이미 복귀한 기록을 '전도 중'으로 되돌리지는 않는다
      const next = { ...s, start: at(date, start.value), end: end.value ? at(date, end.value) : s.end ?? null, autoClosed: false };
      if (next.end && next.end <= next.start) {
        toast('복귀 시각이 나간 시각보다 늦어야 합니다', 'bad');
        start.value = hhmm(s.start);
        end.value = s.end ? hhmm(s.end) : '';
        return;
      }
      await putShift(next);
      toast('시각을 고쳤습니다');
      rerender();
    };
    start.addEventListener('change', save);
    end.addEventListener('change', save);
    return h(
      'div.shift-edit',
      h('label', h('span', '나감'), start),
      h('span.tilde', '~'),
      h('label', h('span', '복귀'), end),
      h(
        'button.icon-btn',
        {
          type: 'button',
          'aria-label': '이 전도 기록 삭제',
          onclick: async () => {
            if (!(await confirmSheet({ title: '이 나감·복귀 기록을 지울까요?', body: '만남 기록은 남습니다.', ok: '삭제', danger: true }))) return;
            await deleteShift(s.id);
            rerender();
          },
        },
        icon('trash', 18),
      ),
      h('div', { style: { gridColumn: '1 / -1' } }, place),
      s.autoClosed ? h('p.hint', { style: { gridColumn: '1 / -1' } }, '복귀를 누르지 않아 그날 마지막 기록 시각으로 복귀 처리했습니다. 맞지 않으면 고쳐 주세요.') : null,
    );
  });

  const addShift = h(
    'button.btn.btn-ghost.btn-sm',
    {
      type: 'button',
      onclick: async () => {
        const times = events.map((e) => e.at).sort();
        const start = times[0] ?? at(date, '14:00');
        const end = times[times.length - 1] ?? at(date, '16:00');
        await putShift({ id: uid('s'), start, end: end > start ? end : at(date, '16:00') });
        toast('나감·복귀 기록을 추가했습니다. 시각을 확인해 주세요');
        rerender();
      },
    },
    icon('plus', 16),
    '나감·복귀 추가',
  );

  const editEvent = (e) => openEncounterEditor(e, rerender);

  const mapEl = h('div.map');
  const node = h(
    'div.page.page-narrow',
    section(
      '요약',
      h(
        'div.kpis',
        h('div.kpi', h('div.kpi-label', '거절'), h('div.kpi-value', refuse, h('small', '명'))),
        h('div.kpi', h('div.kpi-label', '들어 줌'), h('div.kpi-value', listen, h('small', '명'))),
        h('div.kpi', h('div.kpi-label', '전도 시간'), h('div.kpi-value.kpi-text', workMin ? fmtDuration(workMin) : '—')),
      ),
    ),
    section('나감 · 복귀', { action: addShift }, shiftRows.length ? shiftRows : h('p.small.muted', '이날은 나감·복귀 기록이 없습니다.')),
    section(
      `만난 사람 ${events.length}명`,
      { desc: '누르면 결과·이유·마음의 걸림을 고치고 메모를 남기거나 지울 수 있습니다.' },
      events.length
        ? h(
            'ul.list',
            events.map((e) =>
              h(
                'li.row',
                { onclick: () => editEvent(e), role: 'button', tabindex: '0', onkeydown: (ev) => ev.key === 'Enter' && editEvent(e) },
                h('span.dot', { style: { background: EVENT_COLORS[eventColorKey(e)] } }),
                h('div.row-time', hhmm(e.at)),
                h(
                  'div.row-main',
                  h('div.row-title', encounterLabel(c, e)),
                  h('div.row-sub', [e.followup ? '후속 연락' : null, e.area ?? (e.lat != null ? '위치 기록됨' : '위치 없음')].filter(Boolean).join(' · ')),
                  e.memo ? h('div.row-memo', e.memo) : null,
                ),
                h('span.edit-chip', icon('edit', 14), '수정'),
              ),
            ),
          )
        : empty('이날은 만남 기록이 없습니다.'),
    ),
    events.some((e) => e.lat != null) ? section('이날 전한 곳', h('div.map-wrap.map-sm', mapEl, mapLegend())) : null,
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
