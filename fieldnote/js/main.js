import { h, icon, toast } from './ui.js';
import { loadState } from './state.js';
import counter from './views/counter.js';
import dashboard from './views/dashboard.js';
import log from './views/log.js';
import day from './views/day.js';
import settings from './views/settings.js';
import { contactsList, contactDetail } from './views/contacts.js';
import { allContacts } from './db.js';
import { retentionCheck, dueContacts } from './stats.js';
import { isNative, setupBackButton } from './native.js';
import { migrateIfNeeded, closeStaleShift } from './actions.js';

const NAV = {
  home: { label: '카운터', icon: 'tally' },
  stats: { label: '한눈에', icon: 'report' },
  contacts: { label: '재연락', icon: 'phone' },
  log: { label: '기록', icon: 'list' },
  settings: { label: '설정', icon: 'settings' },
};

const ROUTES = [
  [/^\/?$/, counter, 'home'],
  [/^\/stats$/, dashboard, 'stats'],
  [/^\/contacts$/, contactsList, 'contacts'],
  [/^\/contact\/([\w-]+)$/, contactDetail, 'contacts'],
  [/^\/log$/, log, 'log'],
  [/^\/day\/([\w-]+)$/, day, 'log'],
  [/^\/settings$/, settings, 'settings'],
];

function buildNav() {
  for (const a of document.querySelectorAll('[data-nav]')) {
    const n = NAV[a.dataset.nav];
    if (n) a.append(icon(n.icon, 22), h('span', n.label));
  }
}

let current = null;
let renderSeq = 0;

async function route() {
  const path = location.hash.replace(/^#/, '') || '/';
  const [re, view, navKey] = ROUTES.find(([r]) => r.test(path)) ?? ROUTES[0];
  const params = path.match(re)?.slice(1) ?? [];
  const seq = ++renderSeq;

  current?.onLeave?.();
  current = null;

  for (const a of document.querySelectorAll('[data-nav]')) a.classList.toggle('on', a.dataset.nav === navKey);

  let result;
  try {
    result = await view(...params);
  } catch (err) {
    console.error(err);
    result = { title: '문제가 생겼습니다', node: h('div.page', h('div.notice.bad', String(err.message ?? err))) };
  }
  if (seq !== renderSeq) {
    result.onLeave?.();
    return;
  }
  current = result;

  const bar = document.getElementById('topbar');
  bar.replaceChildren(
    ...[
    result.back
      ? h('button.icon-btn.back', { type: 'button', 'aria-label': '뒤로', onclick: () => (history.length > 1 ? history.back() : (location.hash = result.back)) }, icon('back', 24))
      : null,
    h('h1', result.title),
    ...(result.actions ?? []),
    ].filter(Boolean),
  );
  const view$ = document.getElementById('view');
  view$.replaceChildren(result.node);
  if (!result.keepScroll) window.scrollTo(0, 0);
  document.title = `${result.title} · 현장노트`;
  result.onMount?.();
}

async function start() {
  buildNav();
  try {
    await loadState();
  } catch (err) {
    console.error(err);
    toast('저장소를 열 수 없습니다. 사생활 보호 모드에서는 저장이 안 될 수 있습니다.', 'bad');
  }
  try {
    const moved = await migrateIfNeeded();
    if (moved) toast(`예전 방문 기록 ${moved}건을 새 방식으로 옮겼습니다`);
    const closed = await closeStaleShift();
    if (closed) toast('지난 근무의 퇴근을 마지막 기록 시각으로 처리했습니다. 기록 탭에서 고칠 수 있습니다');
    const contacts = await allContacts();
    const { expired } = retentionCheck(contacts);
    const due = dueContacts(contacts);
    const later = (fn) => setTimeout(fn, moved || closed ? 2800 : 0);
    if (expired.length) later(() => toast(`보관 기간이 지난 고객 연락처가 ${expired.length}건 있습니다. 재연락 탭에서 확인해 주세요`, 'bad'));
    else if (due.length) later(() => toast(`오늘 다시 연락할 고객이 ${due.length}명 있습니다 (재연락 탭)`));
  } catch (err) {
    console.error(err);
  }
  window.addEventListener('hashchange', route);
  await route();
  if (isNative()) {
    document.documentElement.classList.add('native');
    setupBackButton();
  } else if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();
