// 전도: 나가기·복귀, 거절 +1(한 번 누르면 기록), 들어줌(반응·마음의 걸림·후속 연락)
import { h, icon, chips, toast, confirmSheet, hhmm } from '../ui.js';
import { allEvents, getKV, getContact } from '../db.js';
import { state } from '../state.js';
import { encounterLabel } from '../catalog.js';
import { dayKey, fmtDuration, shiftMinutes } from '../stats.js';
import { currentShift, goOut, comeBack, record, undo, deleteContact, getLocationError } from '../actions.js';
import { openListenSheet, openEncounterEditor } from './encounter.js';

const WD = ['일', '월', '화', '수', '목', '금', '토'];

export default async function counter() {
  const c = state.catalog;
  let events = (await allEvents()).filter((e) => dayKey(e.at) === dayKey(new Date()));
  let shift = await currentShift();
  let reason = null;
  let timer;

  const shiftBox = h('section.section.shift');
  const countBox = h('div.count');
  const reasonBox = h('div');
  const btnBox = h('div.big-btns');
  const lastBox = h('div');
  const noticeBox = h('div');
  const n = (pred) => events.filter(pred).length;

  function renderShift() {
    if (shift) {
      shiftBox.replaceChildren(
        h(
          'div.shift-row',
          h('div', h('div.shift-state.on', h('i.live'), '전도 중'), h('div.shift-time', `${hhmm(shift.start)}부터 · ${fmtDuration(shiftMinutes(shift))}`)),
          h('button.btn.btn-ghost', { type: 'button', onclick: onBack }, '복귀'),
        ),
      );
    } else {
      shiftBox.replaceChildren(
        h(
          'div.shift-row',
          h('div', h('div.shift-state', '나가기 전'), h('div.shift-time', '나가기를 누르면 전도한 시간과 장소가 기록됩니다')),
          h('button.btn.btn-primary', { type: 'button', onclick: onOut }, '나가기'),
        ),
      );
    }
  }

  function renderCount() {
    countBox.replaceChildren(
      h('div.count-label', '오늘 만난 사람'),
      h('div.count-value', { 'aria-live': 'polite' }, events.length, h('small', '명')),
      h('div.count-sub', `거절 ${n((e) => e.kind === 'refuse')} · 들어줌 ${n((e) => e.kind === 'listen')} · 후속 ${n((e) => e.followup)}`),
    );
  }

  function renderReasons() {
    reasonBox.replaceChildren(
      h('div.field-label', '거절 이유', h('span.opt', '안 고르면 ‘그냥 지나감’')),
      chips(c.refuse.filter((x) => !x.hidden), { value: reason, name: '거절 이유', onChange: (k) => (reason = k) }),
    );
  }

  const nRefuse = h('span.big-n');
  const nListen = h('span.big-n');
  function updateButtonCounts() {
    nRefuse.textContent = `오늘 ${n((e) => e.kind === 'refuse')}`;
    nListen.textContent = `오늘 ${n((e) => e.kind === 'listen')}`;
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
            h('div.last-title', `${hhmm(last.at)} · ${encounterLabel(c, last)}`),
            h('div.last-sub', [last.followup ? '후속 연락처 기록' : null, where].filter(Boolean).join(' · ')),
            last.memo ? h('div.row-memo', last.memo) : null,
          ),
          h(
            'button.btn.btn-ghost.btn-sm',
            {
              type: 'button',
              onclick: () =>
                openEncounterEditor(last, (next) => {
                  events = next ? events.map((e) => (e.id === last.id ? Object.assign(e, next) : e)) : events.filter((e) => e.id !== last.id);
                  refresh();
                }),
            },
            '수정',
          ),
          h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => onUndo(last) }, '취소'),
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

  async function onOut() {
    shift = await goOut();
    toast(`${hhmm(shift.start)} 전도 시작`);
    refresh();
  }

  async function onBack() {
    const ok = await confirmSheet({
      title: '복귀할까요?',
      body: `${hhmm(shift.start)} ~ 지금 (${fmtDuration(shiftMinutes(shift))}) · 만난 사람 ${events.filter((e) => e.at >= shift.start).length}명`,
      ok: '복귀',
    });
    if (!ok) return;
    const done = await comeBack();
    shift = null;
    toast(`${hhmm(done.end)} 복귀 · 수고하셨습니다`);
    refresh();
  }

  async function onUndo(last) {
    let removeContact = false;
    if (last.followup) {
      removeContact = await confirmSheet({
        title: '연락처도 함께 지울까요?',
        body: '이 만남 기록은 취소됩니다. 함께 저장한 후속 연락처는 어떻게 할까요?',
        ok: '연락처도 지우기',
        cancel: '연락처는 남기기',
        danger: true,
      });
    }
    await undo(last.id);
    if (removeContact) {
      const contactId = last.contactId ?? (await findContactFor(last));
      if (contactId) await deleteContact(contactId);
    }
    events = events.filter((e) => e.id !== last.id);
    toast(`${hhmm(last.at)} 기록을 취소했습니다`);
    refresh();
  }

  // 별도 동의가 없어 만남과 연락처가 이어져 있지 않으면, 같은 순간에 만든 연락처를 찾는다(방금 기록 취소용)
  async function findContactFor(e) {
    const id = lastContactId;
    if (!id) return null;
    const ct = await getContact(id);
    return ct && ct.createdAt === e.at ? id : null;
  }
  let lastContactId = null;

  let chain = Promise.resolve();
  function pop(btn) {
    btn.classList.remove('pop');
    void btn.offsetWidth;
    btn.classList.add('pop');
  }
  const onUpdate = () => {
    if (!lastBox.isConnected) return;
    renderLast();
    renderNotice();
  };
  function afterSave({ event, contact, autoStart, shift: s }) {
    events = [event, ...events];
    if (contact) lastContactId = contact.id;
    if (autoStart) {
      shift = s;
      toast(`나가기 전이라 ${hhmm(s.start)}을 시작 시각으로 기록했습니다`);
    } else if (contact) toast(`후속 연락처를 저장했습니다 (${contact.name})`);
    refresh();
  }

  function onRefuse(btn) {
    pop(btn);
    const r = reason ?? 'pass';
    reason = null;
    renderReasons();
    chain = chain.then(async () => afterSave(await record({ kind: 'refuse', reason: r }, null, onUpdate))).catch((err) => toast(`저장하지 못했습니다: ${err.message}`, 'bad'));
  }

  function onListen(btn) {
    pop(btn);
    openListenSheet({ suggestRegion: events.find((e) => e.area)?.area, onSaved: { update: onUpdate, saved: afterSave } });
  }

  btnBox.replaceChildren(
    h(
      'div.big-row',
      { style: { gridTemplateColumns: '1fr 1fr' } },
      h('button.big-btn.refuse', { type: 'button', onclick: (ev) => onRefuse(ev.currentTarget), 'aria-label': '거절 1회 기록' }, h('span.big-label', '거절'), h('span.big-plus', '+1'), nRefuse),
      h('button.big-btn.listen', { type: 'button', onclick: (ev) => onListen(ev.currentTarget) }, h('span.big-label', '들어줌'), h('span.big-plus', icon('plus', 30)), nListen),
    ),
  );

  renderReasons();
  refresh();

  const now = new Date();
  const lastBackupAt = await getKV('lastBackupAt');
  const total = (await allEvents()).filter((e) => !e.demo).length;
  const needsBackup = total >= 30 && (!lastBackupAt || now - new Date(lastBackupAt) > 14 * 86400000);

  const node = h(
    'div.page.page-narrow',
    h('p.hello-date', { style: { padding: '4px 4px 0' } }, `${now.getMonth() + 1}월 ${now.getDate()}일 ${WD[now.getDay()]}요일`),
    h('p.verse', '눈물을 흘리며 씨를 뿌리는 자는 기쁨으로 거두리로다', h('cite', '시편 126:5')),
    shiftBox,
    noticeBox,
    h('section.section', countBox, reasonBox, btnBox),
    lastBox,
    needsBackup
      ? h('div.notice', icon('alert', 18), h('div.grow', h('strong', '백업한 지 2주가 넘었습니다. '), '기록은 이 휴대폰에만 있습니다.'), h('a.btn.btn-ghost.btn-sm', { href: '#/settings' }, '백업'))
      : null,
  );

  return {
    title: '전도노트',
    node,
    onMount() {
      timer = setInterval(() => shift && (renderShift(), renderCount()), 30000);
    },
    onLeave() {
      clearInterval(timer);
    },
  };
}
