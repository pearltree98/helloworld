import { h, icon, section, chips, toast, confirmSheet, download, fmtDate, isoLocalDate, hhmm } from '../ui.js';
import { allEvents, allShifts, allContacts, bulkPut, deleteWhere, clearAll, setKV, getKV, uid } from '../db.js';
import { state, saveCustomCatalog, saveSettings, loadState } from '../state.js';
import { DEFAULT_CATALOG, DIMENSION_TITLES, labelOf } from '../catalog.js';
import { findPersonalInfo, maskPersonalInfo } from '../privacy.js';
import { dayKey, shiftMinutes, normalizePhone, formatPhone, addMonths } from '../stats.js';
import { CONSENT_TEXT, NOTE_CONSENT_TEXT } from '../actions.js';
import { generateDemo } from '../demo.js';
import { isNative } from '../native.js';
import { setPeriod } from './dashboard.js';

const EDITABLE = ['refuse', 'barrier'];
let editDim = 'barrier';

const csvCell = (x) => {
  const s = x == null ? '' : String(x);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCSV = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

/** 익명 만남 기록. 연락처(이름·전화)는 들어가지 않는다 */
function eventsCSV(events, shifts) {
  const c = state.catalog;
  const place = new Map(shifts.map((s) => [s.id, s.place ?? '']));
  const head = ['날짜', '시각', '결과', '거절 이유', '반응', '마음의 걸림', '후속 연락', '메모', '전도 장소', '지역', '위도', '경도'];
  const rows = [...events]
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map((e) => [
      dayKey(e.at),
      hhmm(e.at),
      e.kind === 'listen' ? '들어줌' : '거절',
      e.kind === 'refuse' ? labelOf(c, 'refuse', e.reason ?? 'pass') : '',
      e.kind === 'listen' ? labelOf(c, 'response', e.response ?? 'listened') : '',
      (e.barriers ?? []).map((b) => labelOf(c, 'barrier', b)).join('; '),
      e.followup ? '예' : '',
      e.memo ?? '',
      place.get(e.shiftId) ?? '',
      e.area ?? '',
      e.lat?.toFixed(6) ?? '',
      e.lng?.toFixed(6) ?? '',
    ]);
  return toCSV([head, ...rows]);
}

function shiftsCSV(shifts, events) {
  const head = ['날짜', '나감', '복귀', '전도(분)', '장소', '만난 사람', '들어 줌', '후속 연락'];
  const rows = [...shifts]
    .sort((a, b) => (a.start < b.start ? -1 : 1))
    .map((s) => {
      const inS = events.filter((e) => e.at >= s.start && (!s.end || e.at <= s.end));
      return [dayKey(s.start), hhmm(s.start), s.end ? hhmm(s.end) : '전도 중', shiftMinutes(s), s.place ?? '', inS.length, inS.filter((e) => e.kind === 'listen').length, inS.filter((e) => e.followup).length];
    });
  return toCSV([head, ...rows]);
}

/** 연락처 CSV — 동의한 목적(후속 연락) 안에서만 쓰도록 경고 후 내보낸다 */
function contactsCSV(contacts) {
  const c = state.catalog;
  const head = ['성함', '전화번호', '사시는 지역', '진행 상태', '만난 날', '연락 횟수', '동의한 때', '보관 기한', '대화 메모 동의', '메모'];
  const rows = contacts.map((x) => [
    x.name, formatPhone(x.phone), x.region ?? '', labelOf(c, 'status', x.status ?? 'todo'), dayKey(x.createdAt), x.followups?.length ?? 0,
    fmtDate(x.consentAt, { withYear: true }), dayKey(x.retainUntil), x.noteConsent ? '예' : '아니요', x.noteConsent ? x.note ?? '' : '',
  ]);
  return toCSV([head, ...rows]);
}

function sanitizeImport(json) {
  if (!json || json.app !== 'gospelnote') throw new Error('전도노트 백업 파일이 아닙니다.');
  const str = (x) => (typeof x === 'string' ? x : null);
  const okDate = (x) => typeof x === 'string' && !Number.isNaN(new Date(x).getTime());
  const num = (x) => (Number.isFinite(x) ? x : null);
  const clean = (x, max) => (typeof x === 'string' ? maskPersonalInfo(x).slice(0, max) : null);
  const events = (Array.isArray(json.events) ? json.events : [])
    .filter((e) => e && typeof e.id === 'string' && okDate(e.at))
    .map((e) => ({
      id: e.id,
      at: new Date(e.at).toISOString(),
      kind: e.kind === 'listen' ? 'listen' : 'refuse',
      reason: e.kind === 'listen' ? null : str(e.reason) ?? 'pass',
      response: e.kind === 'listen' ? str(e.response) ?? 'listened' : null,
      barriers: e.kind === 'listen' && Array.isArray(e.barriers) ? e.barriers.filter((b) => typeof b === 'string') : [],
      memo: clean(e.memo, 300) || null, // 익명 기록의 메모에는 개인정보가 섞이지 않게 가린다
      followup: Boolean(e.followup),
      contactId: str(e.contactId),
      shiftId: str(e.shiftId),
      lat: num(e.lat),
      lng: num(e.lng),
      accuracy: num(e.accuracy),
      area: clean(e.area, 60),
      address: clean(e.address, 120),
      ...(e.demo ? { demo: true } : {}),
    }));
  const shifts = (Array.isArray(json.shifts) ? json.shifts : [])
    .filter((s) => s && typeof s.id === 'string' && okDate(s.start) && (s.end == null || okDate(s.end)))
    .map((s) => ({ id: s.id, start: new Date(s.start).toISOString(), end: s.end ? new Date(s.end).toISOString() : null, place: clean(s.place, 30), ...(s.autoClosed ? { autoClosed: true } : {}), ...(s.demo ? { demo: true } : {}) }));
  const open = shifts.filter((s) => !s.end).sort((a, b) => (a.start < b.start ? 1 : -1));
  for (const s of open.slice(1)) s.end = s.start;
  // 연락처는 동의 기록이 있는 것만 받는다
  const contacts = (Array.isArray(json.contacts) ? json.contacts : [])
    .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && okDate(c.createdAt) && okDate(c.consentAt) && normalizePhone(c.phone))
    .map((c) => ({
      id: c.id,
      createdAt: new Date(c.createdAt).toISOString(),
      name: c.name.slice(0, 20),
      phone: normalizePhone(c.phone),
      region: str(c.region)?.slice(0, 30) ?? null,
      status: ['todo', 'contacted', 'connected', 'stopped'].includes(c.status) ? c.status : 'todo',
      consentAt: new Date(c.consentAt).toISOString(),
      consentText: str(c.consentText),
      noteConsent: Boolean(c.noteConsent),
      noteConsentText: c.noteConsent ? str(c.noteConsentText) : null,
      note: c.noteConsent ? str(c.note)?.slice(0, 300) ?? null : null,
      talk: c.noteConsent && c.talk ? { response: str(c.talk.response), barriers: Array.isArray(c.talk.barriers) ? c.talk.barriers.filter((b) => typeof b === 'string') : [] } : null,
      eventId: c.noteConsent ? str(c.eventId) : null,
      retainUntil: okDate(c.retainUntil) ? new Date(c.retainUntil).toISOString() : addMonths(c.consentAt, 12),
      followups: Array.isArray(c.followups) ? c.followups.filter((f) => f && okDate(f.at)).map((f) => ({ at: f.at, kind: str(f.kind) ?? 'call', memo: c.noteConsent ? str(f.memo)?.slice(0, 100) ?? null : null })) : [],
      ...(c.demo ? { demo: true } : {}),
    }));
  return { events, shifts, contacts, catalog: json.catalog && typeof json.catalog === 'object' ? json.catalog : null };
}

export default async function settings() {
  const [events, shifts, contacts, lastBackupAt] = await Promise.all([allEvents(), allShifts(), allContacts(), getKV('lastBackupAt')]);
  const demoCount = events.filter((e) => e.demo).length;
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

  // 개인정보 원칙
  const privacy = section(
    '개인정보 원칙',
    h('div.notice.info', { style: { marginTop: '12px' } }, icon('shield', 18), h('div.grow', '만남 기록은 ', h('strong', '이름 없이'), ' 쌓입니다. 성함·전화번호·사시는 지역은 ', h('strong', '본인이 후속 연락을 원하고 동의한 경우에만'), ' 따로 저장합니다.')),
    h(
      'ul.plain-list',
      h('li', '‘어떤 생각과 마음이 복음을 막는지’는 사상·신념에 관한 정보라 법이 특히 보호합니다(민감정보). 그래서 이름과 묶지 않고 익명 통계로만 쌓습니다.'),
      h('li', '그 이야기를 연락처와 함께 남기려면 별도로 한 번 더 동의를 받아야 합니다(‘나눈 이야기’ 동의).'),
      h('li', `연락처는 약속한 기간(${state.settings.retentionMonths ?? 12}개월)이 지나면 지우거나 다시 동의를 받아 연장합니다. 본인이 원하시면 바로 지웁니다.`),
      h('li', '이름 없는 메모와 전도 장소에는 전화번호·이름 같은 표현을 적을 수 없게 막습니다.'),
      h('li', '모든 기록은 이 휴대폰 안에만 있습니다. 휴대폰 화면 잠금을 꼭 켜 두세요.'),
    ),
    h('p.small.muted', '안내 문구: “', CONSENT_TEXT, '”'),
    h('p.small.muted', '대화 메모 동의 문구: “', NOTE_CONSENT_TEXT, '”'),
  );

  const retention = section(
    '연락처 보관 기간',
    { desc: '새로 받는 동의에 적용됩니다. 이미 받은 연락처의 기한은 바뀌지 않습니다.' },
    chips([6, 12, 24].map((m) => ({ key: String(m), label: `${m}개월` })), {
      value: String(state.settings.retentionMonths ?? 12),
      name: '보관 기간',
      onChange: async (k) => {
        if (!k) return;
        await saveSettings({ retentionMonths: Number(k) });
        toast(`보관 기간을 ${k}개월로 정했습니다`);
      },
    }),
  );

  const netSwitch = h('input', { type: 'checkbox', checked: state.settings.networkLookup, 'aria-label': '동네 이름 자동 조회' });
  netSwitch.addEventListener('change', async () => {
    await saveSettings({ networkLookup: netSwitch.checked });
    toast(netSwitch.checked ? '동네 이름을 자동으로 찾습니다' : '동네 이름 자동 조회를 껐습니다');
  });
  const auto = section(
    '위치',
    h('div.setting-row', h('div', h('div.setting-title', '동네 이름 자동 조회'), h('div.setting-desc', '내 위치 좌표를 OpenStreetMap에 보내 ‘구로구 구로동’ 같은 이름을 붙입니다. 끄면 좌표만 저장합니다.')), h('label.switch', netSwitch, h('span'))),
  );

  // 항목 관리
  const itemsMount = h('div');
  const drawItems = () => {
    const custom = structuredClone(state.customCatalog ?? {});
    const cur = (custom[editDim] ??= { hidden: [], added: [] });
    cur.hidden ??= [];
    cur.added ??= [];
    const list = state.catalog[editDim];
    const input = h('input.input', { type: 'text', maxLength: 16, placeholder: editDim === 'barrier' ? '예: 제사 문제' : '예: 전단지만 받음', 'aria-label': '새 항목 이름' });
    const err = h('p.hint');
    const add = async () => {
      const label = input.value.trim();
      if (!label) return;
      if (findPersonalInfo(label).length) return void ((err.className = 'hint bad'), (err.textContent = '개인정보로 보이는 내용은 항목 이름으로 쓸 수 없습니다.'));
      if (list.some((it) => it.label === label)) return void ((err.className = 'hint bad'), (err.textContent = '이미 있는 항목입니다.'));
      cur.added.push({ key: uid('c'), label });
      await saveCustomCatalog(custom);
      toast(`‘${label}’을(를) 추가했습니다`);
      drawItems();
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && add());
    itemsMount.replaceChildren(
      h('div.tabs-inline', EDITABLE.map((d) => h('button.chip', { type: 'button', class: d === editDim ? 'on' : '', onclick: () => { editDim = d; drawItems(); } }, DIMENSION_TITLES[d]))),
      h(
        'ul.item-list',
        list.map((it) =>
          h(
            'li',
            { class: it.hidden ? 'hidden-item' : '' },
            h('span.item-name', it.label, DEFAULT_CATALOG[editDim].some((d) => d.key === it.key) ? null : h('span.tag', { style: { marginLeft: '6px' } }, '추가함')),
            h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: async () => { cur.hidden = it.hidden ? cur.hidden.filter((k) => k !== it.key) : [...cur.hidden, it.key]; await saveCustomCatalog(custom); drawItems(); } }, it.hidden ? '다시 보이기' : '숨기기'),
          ),
        ),
      ),
      h('div.add-row', input, h('button.btn.btn-primary', { type: 'button', onclick: add }, '추가')),
      err,
    );
  };
  drawItems();
  const items = section('거절 이유 · 마음의 걸림', { desc: '버튼과 선택 항목을 바꿉니다. 지난 기록의 통계를 지키기 위해 기본 항목은 지우지 않고 숨깁니다.' }, itemsMount);

  // 백업
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const data = sanitizeImport(JSON.parse(await f.text()));
      if (!(await confirmSheet({ title: '백업을 불러올까요?', body: `만남 ${data.events.length}건, 나감 ${data.shifts.length}회, 연락처 ${data.contacts.length}명. 같은 기록은 덮어쓰고 나머지는 더합니다.`, ok: '불러오기' }))) return;
      await bulkPut(data);
      if (data.catalog) await saveCustomCatalog(data.catalog);
      await loadState();
      toast('백업을 불러왔습니다');
      rerender();
    } catch (err) {
      toast(err instanceof SyntaxError ? '파일을 읽을 수 없습니다' : err.message, 'bad');
    } finally {
      fileInput.value = '';
    }
  });

  const backup = section(
    '백업과 내보내기',
    { desc: lastBackupAt ? `마지막 백업: ${fmtDate(lastBackupAt, { withYear: true })}` : '아직 백업한 적이 없습니다. 기록은 이 휴대폰에만 있습니다.' },
    contacts.length ? h('div.notice', icon('alert', 18), h('div.grow', `백업 파일에는 연락처 ${contacts.length}명의 성함·전화번호가 들어 있습니다. 본인만 볼 수 있는 곳(내 드라이브 등)에 보관하고, 단체방 등에 올리지 마세요.`)) : null,
    h(
      'div.btn-row',
      h(
        'button.btn.btn-primary',
        {
          type: 'button',
          onclick: async () => {
            const [es, ss, cs] = await Promise.all([allEvents(), allShifts(), allContacts()]);
            await download(`전도노트-백업-${isoLocalDate()}.json`, JSON.stringify({ app: 'gospelnote', version: 1, exportedAt: new Date().toISOString(), events: es, shifts: ss, contacts: cs, catalog: state.customCatalog }), 'application/json');
            await setKV('lastBackupAt', new Date().toISOString());
            toast(isNative() ? '백업 파일을 만들었습니다. 나만 보는 곳에 보관하세요' : '백업 파일을 저장했습니다');
          },
        },
        icon('download', 18),
        '백업 파일 저장',
      ),
      h('button.btn.btn-ghost', { type: 'button', onclick: () => fileInput.click() }, icon('upload', 18), '백업 불러오기'),
      fileInput,
    ),
    h(
      'div.btn-row',
      h('button.btn.btn-ghost', { type: 'button', onclick: async () => download(`전도노트-만남-${isoLocalDate()}.csv`, eventsCSV(await allEvents(), await allShifts()), 'text/csv;charset=utf-8') }, '엑셀: 만남 기록(이름 없음)'),
      h('button.btn.btn-ghost', { type: 'button', onclick: async () => download(`전도노트-나감-${isoLocalDate()}.csv`, shiftsCSV(await allShifts(), await allEvents()), 'text/csv;charset=utf-8') }, '엑셀: 나감·복귀'),
      h(
        'button.btn.btn-ghost',
        {
          type: 'button',
          disabled: !contacts.length,
          onclick: async () => {
            if (!(await confirmSheet({ title: '연락처를 내보낼까요?', body: '성함과 전화번호가 담긴 파일입니다. 동의받은 목적(후속 연락) 안에서만 쓰고, 다른 사람에게 넘기기 전에는 본인 동의가 다시 필요합니다.', ok: '내보내기' }))) return;
            await download(`전도노트-연락처-${isoLocalDate()}.csv`, contactsCSV(await allContacts()), 'text/csv;charset=utf-8');
          },
        },
        '엑셀: 연락처',
      ),
    ),
  );

  const demo = section(
    '데모 데이터',
    { desc: '가상의 6주치 기록으로 ‘한눈에 보기’를 미리 봅니다. 연락처는 ‘예시 1’, ‘010-0000-0001’처럼 가짜 값입니다.' },
    h(
      'div.btn-row',
      h('button.btn.btn-ghost', { type: 'button', disabled: demoCount > 0, onclick: async () => { await bulkPut(generateDemo()); toast('데모 데이터를 넣었습니다'); setPeriod('all'); location.hash = '#/stats'; } }, demoCount ? `데모 ${demoCount}건 들어 있음` : '데모 데이터 넣기'),
      demoCount ? h('button.btn.btn-ghost', { type: 'button', onclick: async () => { await deleteWhere((x) => x.demo); toast('데모 데이터를 지웠습니다'); rerender(); } }, '데모만 지우기') : null,
    ),
  );

  const danger = section(
    '전체 삭제',
    { desc: `만남 ${events.length}건, 나감 ${shifts.length}회, 연락처 ${contacts.length}명과 설정을 모두 지웁니다. 되돌릴 수 없습니다.` },
    h(
      'button.btn.btn-ghost',
      {
        type: 'button',
        style: { color: 'var(--bad-text)' },
        onclick: async () => {
          if (!(await confirmSheet({ title: '모든 기록을 지울까요?', body: '백업 파일이 없다면 복구할 수 없습니다.', ok: '모두 삭제', danger: true }))) return;
          await clearAll();
          await loadState();
          toast('모두 지웠습니다');
          rerender();
        },
      },
      icon('trash', 18),
      '모든 기록 삭제',
    ),
  );

  const about = section(
    isNative() ? '앱 정보' : '홈 화면에 추가',
    isNative()
      ? h('p.small.muted', '전도노트 1.0 (Android) · 기록은 이 휴대폰 안에만 저장됩니다. 앱을 지우면 기록도 지워지니, 지우기 전에 꼭 백업해 주세요.')
      : h('p.small.muted', '아이폰: Safari 공유 버튼 → ‘홈 화면에 추가’. 안드로이드: Chrome 메뉴 → ‘홈 화면에 추가’. 추가하면 앱처럼 열리고 인터넷이 없어도 기록할 수 있습니다.'),
  );

  const node = h('div.page.page-narrow', privacy, retention, items, backup, auto, demo, danger, about);
  return { title: '설정', node };
}
