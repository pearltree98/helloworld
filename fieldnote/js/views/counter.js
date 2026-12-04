// 카운터: 출근·퇴근, 한 번 누르면 거절 +1. 기본값은 거절이다.
import { h, icon, chips, toast, confirmSheet } from '../ui.js';
import { allEvents, getKV } from '../db.js';
import { state } from '../state.js';
import { labelOf, eventLabel, segmentLabel } from '../catalog.js';
import { dayKey, fmtDuration, shiftMinutes } from '../stats.js';
import { currentShift, clockIn, clockOut, record, undo, deleteContact, getLocationError } from '../actions.js';
import { openFollowupSheet } from './callback.js';
import { allContacts } from '../db.js';
import { followupGroups } from '../stats.js';
import { openEventEditor } from './editEvent.js';
import { industryPicker } from './industryPicker.js';
import { segmentPicker, emptySegment } from './segmentPicker.js';

const hhmm = (iso) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const WD = ['일', '월', '화', '수', '목', '금', '토'];

export default async function counter() {
  const c = state.catalog;
  let events = (await allEvents()).filter((e) => dayKey(e.at) === dayKey(new Date()));
  let shift = await currentShift();
  let industry = null;
  let segment = emptySegment();
  let timer;

  const shiftBox = h('section.section.shift');
  const countBox = h('div.count');
  const indBox = h('div');
  const btnBox = h('div.big-btns');
  const lastBox = h('div');
  const noticeBox = h('div');

  const todayCount = (pred) => events.filter(pred).length;

  function renderShift() {
    const todayShiftNote = (s) => `${hhmm(s.start)}부터 · ${fmtDuration(shiftMinutes(s))}`;
    if (shift) {
      shiftBox.replaceChildren(
        h(
          'div.shift-row',
          h('div', h('div.shift-state.on', h('i.live'), '근무 중'), h('div.shift-time', todayShiftNote(shift))),
          h('button.btn.btn-ghost', { type: 'button', onclick: onClockOut }, '퇴근'),
        ),
      );
    } else {
      shiftBox.replaceChildren(
        h(
          'div.shift-row',
          h('div', h('div.shift-state', '출근 전'), h('div.shift-time', '출근을 누르면 근무 시간이 기록됩니다')),
          h('button.btn.btn-primary', { type: 'button', onclick: onClockIn }, '출근'),
        ),
      );
    }
  }

  function renderCount() {
    const rejects = todayCount((e) => e.kind === 'reject');
    const applies = todayCount((e) => e.kind === 'apply');
    const follow = todayCount((e) => e.callback || e.kind === 'consult');
    const min = shift ? shiftMinutes(shift) : null;
    const perHour = min && min >= 15 ? (events.length / (min / 60)).toFixed(1) : null;
    countBox.replaceChildren(
      h('div.count-label', '오늘 거절'),
      h('div.count-value', { 'aria-live': 'polite' }, rejects, h('small', '회')),
      h('div.count-sub', `신청 ${applies}건 · 후속 ${follow}명${perHour ? ` · 시간당 ${perHour}곳` : ''}`),
    );
  }

  function renderIndustry() {
    indBox.replaceChildren(
      h('div.field-label', '업종', h('span.opt', '옆으로 밀어서 더 보기')),
      industryPicker({ value: industry, onChange: (k) => (industry = k), scroll: true }).el,
      h('div.field-label', { style: { marginTop: '12px' } }, '고객층', h('span.opt', '선택 · 대략 보고 고름')),
      segmentPicker({ value: segment, onChange: (v) => (segment = v) }).el,
    );
  }

  const nSpans = {};
  const nSpan = (key) => (nSpans[key] = h('span.big-n'));
  function updateButtonCounts() {
    for (const [key, el] of Object.entries(nSpans)) {
      const n =
        key === '__apply'
          ? todayCount((e) => e.kind === 'apply')
          : key === '__callback'
            ? todayCount((e) => e.callback || e.kind === 'consult')
            : todayCount((e) => e.kind === 'reject' && (e.reason ?? 'just_no') === key);
      el.textContent = `오늘 ${n}`;
    }
  }

  function renderButtons() {
    const reasons = c.reason.filter((r) => !r.hidden);
    btnBox.replaceChildren(
      h(
        'div.big-row',
        { style: { gridTemplateColumns: `repeat(${Math.min(reasons.length, 3)}, 1fr)` } },
        reasons.map((r) =>
          h(
            'button.big-btn',
            { type: 'button', onclick: (ev) => onRecord(ev.currentTarget, { kind: 'reject', reason: r.key }), 'aria-label': `${r.label}, 거절 1회 기록` },
            h('span.big-label', h('i.reason-dot', { class: `r-${r.key}` }), r.label),
            h('span.big-plus', '+1'),
            nSpan(r.key),
          ),
        ),
      ),
      h(
        'div.sub-row',
        h(
          'button.apply-btn.callback-btn',
          { type: 'button', onclick: (ev) => onCallback(ev.currentTarget) },
          h('span', '후속 고객', h('small', '상담·재연락 사례 기록')),
          nSpan('__callback'),
        ),
        h(
          'button.apply-btn',
          { type: 'button', onclick: (ev) => onRecord(ev.currentTarget, { kind: 'apply' }) },
          h('span', '신청 성공 +1'),
          nSpan('__apply'),
        ),
      ),
    );
    updateButtonCounts();
  }

  function renderLast() {
    const last = events[0];
    if (!last) {
      lastBox.replaceChildren();
      return;
    }
    const where = last.area ?? (last.lat != null ? '위치 기록됨' : getLocationError() ? '위치 없음' : '위치 찾는 중…');
    lastBox.replaceChildren(
      h(
        'section.section.last',
        h(
          'div.last-row',
          h(
            'div.last-main',
            h('div.last-title', `${hhmm(last.at)} · ${eventLabel(state.catalog, last)}`),
            h('div.last-sub', [labelOf(state.catalog, 'industry', last.industry), segmentLabel(last), where].filter(Boolean).join(' · ')),
            last.memo ? h('div.row-memo', last.memo) : null,
          ),
          h(
            'button.btn.btn-ghost.btn-sm',
            {
              type: 'button',
              onclick: () =>
                openEventEditor(last, (next) => {
                  events = next ? events.map((e) => (e.id === last.id ? Object.assign(e, next) : e)) : events.filter((e) => e.id !== last.id);
                  refresh();
                }),
            },
            '수정',
          ),
          h(
            'button.btn.btn-ghost.btn-sm',
            {
              type: 'button',
              onclick: async () => {
                let removeContact = false;
                if (last.contactId) {
                  removeContact = await confirmSheet({
                    title: '연락처도 함께 지울까요?',
                    body: '이 거절 기록은 취소됩니다. 함께 저장한 고객 연락처는 어떻게 할까요?',
                    ok: '연락처도 지우기',
                    cancel: '연락처는 남기기',
                    danger: true,
                  });
                }
                await undo(last.id);
                if (removeContact) await deleteContact(last.contactId);
                events = events.filter((e) => e.id !== last.id);
                toast(`${hhmm(last.at)} 기록을 취소했습니다`);
                refresh();
              },
            },
            '취소',
          ),
        ),
        h('a.link', { href: `#/day/${dayKey(new Date())}` }, `오늘 기록 ${events.length}건 보기`, icon('chevron', 16)),
      ),
    );
  }

  function renderNotice() {
    const err = getLocationError();
    noticeBox.replaceChildren(err ? h('div.notice', icon('alert', 18), h('div.grow', err)) : '');
  }

  function refresh() {
    renderShift();
    renderCount();
    updateButtonCounts();
    renderLast();
    renderNotice();
  }

  async function onClockIn() {
    shift = await clockIn();
    toast(`${hhmm(shift.start)} 출근`);
    refresh();
  }

  async function onClockOut() {
    const rejects = todayCount((e) => e.kind === 'reject');
    const applies = todayCount((e) => e.kind === 'apply');
    const ok = await confirmSheet({
      title: '퇴근할까요?',
      body: `${hhmm(shift.start)} ~ 지금 (${fmtDuration(shiftMinutes(shift))}) · 거절 ${rejects}회 · 신청 ${applies}건`,
      ok: '퇴근',
    });
    if (!ok) return;
    const done = await clockOut();
    shift = null;
    toast(`${hhmm(done.end)} 퇴근 · 수고하셨습니다`);
    refresh();
  }

  // 빠르게 연달아 눌러도 순서대로 하나씩 저장한다(출근 자동 기록이 두 번 생기지 않게)
  let chain = Promise.resolve();
  function onRecord(btn, what) {
    btn.classList.remove('pop');
    void btn.offsetWidth; // 애니메이션 다시 시작
    btn.classList.add('pop');
    const withIndustry = { ...what, industry, ...segment };
    industry = null; // 업종·고객층은 가게·사람마다 다르므로 한 번 쓰고 비운다
    segment = emptySegment();
    renderIndustry();
    chain = chain.then(() => saveRecord(withIndustry)).catch((err) => toast(`저장하지 못했습니다: ${err.message}`, 'bad'));
  }

  const onLocationUpdate = () => {
    if (!lastBox.isConnected) return;
    renderLast();
    renderNotice();
  };

  function afterSave({ event, contact, autoClockIn, shift: s }) {
    events = [event, ...events];
    if (autoClockIn) {
      shift = s;
      toast(`출근 전이라 ${hhmm(s.start)}을 출근 시각으로 기록했습니다`);
    } else if (contact) toast(`${event.kind === 'consult' ? '상담' : '거절 +1'} · ${contact.name} 사례를 후속 고객에 저장했습니다`);
    else if (event.kind === 'consult') toast('상담 1건을 이름 없이 기록했습니다');
    refresh();
  }

  async function saveRecord(what) {
    afterSave(await record(what, onLocationUpdate));
  }

  function onCallback(btn) {
    btn.classList.remove('pop');
    void btn.offsetWidth;
    btn.classList.add('pop');
    const ind = industry;
    const seg = segment;
    industry = null;
    segment = emptySegment();
    renderIndustry();
    openFollowupSheet({ industry: ind, segment: seg, onUpdate: onLocationUpdate, onSaved: afterSave });
  }

  renderIndustry();
  renderButtons();
  refresh();

  const now = new Date();
  const lastBackupAt = await getKV('lastBackupAt');
  const total = (await allEvents()).filter((e) => !e.demo).length;
  const needsBackup = total >= 30 && (!lastBackupAt || now - new Date(lastBackupAt) > 7 * 86400000);
  const due = followupGroups(await allContacts()).due;

  const node = h(
    'div.page.page-narrow',
    h('p.hello-date', { style: { padding: '4px 4px 0' } }, `${now.getMonth() + 1}월 ${now.getDate()}일 ${WD[now.getDay()]}요일`),
    h('p.verse', '눈물을 흘리며 씨를 뿌리는 자는 기쁨으로 거두리로다', h('cite', '시편 126:5')),
    shiftBox,
    due.length
      ? h(
          'a.notice.info',
          { href: '#/contacts' },
          icon('calendar', 18),
          h('div.grow', h('strong', `오늘 할 후속 ${due.length}건`), ' — ', due.slice(0, 2).map((c) => `${c.name}${c.todo ? `: ${c.todo}` : ''}`).join(' / '), due.length > 2 ? ' 외' : ''),
          icon('chevron', 18),
        )
      : null,
    noticeBox,
    h('section.section', countBox, indBox, btnBox),
    lastBox,
    needsBackup
      ? h(
          'div.notice',
          icon('alert', 18),
          h('div.grow', h('strong', '백업한 지 일주일이 넘었습니다. '), '기록은 이 휴대폰에만 있습니다.'),
          h('a.btn.btn-ghost.btn-sm', { href: '#/settings' }, '백업'),
        )
      : null,
  );

  return {
    title: '현장노트',
    node,
    onMount() {
      timer = setInterval(() => {
        if (shift) {
          renderShift();
          renderCount();
        }
      }, 30000);
    },
    onLeave() {
      clearInterval(timer);
    },
  };
}
