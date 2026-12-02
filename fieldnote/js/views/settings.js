import { h, icon, section, toast, confirmSheet, download, fmtDate, isoLocalDate, hhmm } from '../ui.js';
import { allEvents, allShifts, bulkPut, deleteWhere, clearAll, setKV, getKV, uid } from '../db.js';
import { state, saveCustomCatalog, saveSettings, loadState } from '../state.js';
import { DEFAULT_CATALOG, DIMENSION_TITLES, labelOf } from '../catalog.js';
import { BLOCKED_FIELDS, findPersonalInfo, maskPersonalInfo } from '../privacy.js';
import { dayKey, shiftMinutes, migrateVisit } from '../stats.js';
import { generateDemo } from '../demo.js';
import { isNative } from '../native.js';
import { setPeriod } from './dashboard.js';

const EDITABLE = ['industry', 'reason'];
let editDim = 'industry';

const csvCell = (x) => {
  const s = x == null ? '' : String(x);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCSV = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

function eventsCSV(events) {
  const c = state.catalog;
  const head = ['날짜', '시각', '결과', '거절 사유', '업종', '메모', '지역', '주소', '위도', '경도'];
  const rows = [...events]
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map((e) => [
      dayKey(e.at),
      hhmm(e.at),
      e.kind === 'apply' ? '신청' : '거절',
      e.kind === 'reject' ? labelOf(c, 'reason', e.reason ?? 'just_no') : '',
      e.industry ? labelOf(c, 'industry', e.industry) : '',
      e.memo ?? '',
      e.area ?? '',
      e.address ?? '',
      e.lat?.toFixed(6) ?? '',
      e.lng?.toFixed(6) ?? '',
    ]);
  return toCSV([head, ...rows]);
}

function shiftsCSV(shifts, events) {
  const head = ['날짜', '출근', '퇴근', '근무(분)', '거절', '신청'];
  const rows = [...shifts]
    .sort((a, b) => (a.start < b.start ? -1 : 1))
    .map((s) => {
      const inShift = events.filter((e) => e.at >= s.start && (!s.end || e.at <= s.end));
      return [
        dayKey(s.start),
        hhmm(s.start),
        s.end ? hhmm(s.end) : '근무 중',
        shiftMinutes(s),
        inShift.filter((e) => e.kind === 'reject').length,
        inShift.filter((e) => e.kind === 'apply').length,
      ];
    });
  return toCSV([head, ...rows]);
}

/** 복원 파일 검사: 형식이 맞는 것만 받는다. 1.0 백업(방문 기록)도 새 형식으로 바꿔 받는다 */
function sanitizeImport(json) {
  if (!json || json.app !== 'fieldnote') throw new Error('현장노트 백업 파일이 아닙니다.');
  const str = (x) => (typeof x === 'string' ? x : null);
  const okDate = (x) => typeof x === 'string' && !Number.isNaN(new Date(x).getTime());
  const num = (x) => (Number.isFinite(x) ? x : null);
  const clean = (x, max) => (typeof x === 'string' ? maskPersonalInfo(x).slice(0, max) : null);
  let rawEvents = Array.isArray(json.events) ? json.events : [];
  if (Array.isArray(json.visits)) rawEvents = rawEvents.concat(json.visits.filter((v) => v && okDate(v.createdAt) && typeof v.id === 'string').map(migrateVisit));
  const events = rawEvents
    .filter((e) => e && typeof e.id === 'string' && okDate(e.at))
    .map((e) => ({
      id: e.id,
      at: new Date(e.at).toISOString(),
      kind: e.kind === 'apply' ? 'apply' : 'reject',
      reason: e.kind === 'apply' ? null : str(e.reason) ?? 'just_no',
      industry: str(e.industry),
      shiftId: str(e.shiftId),
      lat: num(e.lat),
      lng: num(e.lng),
      accuracy: num(e.accuracy),
      area: clean(e.area, 60),
      address: clean(e.address, 120),
      memo: clean(e.memo, 300) || null,
      ...(e.demo ? { demo: true } : {}),
      ...(e.migrated ? { migrated: true } : {}),
    }));
  const shifts = (Array.isArray(json.shifts) ? json.shifts : [])
    .filter((s) => s && typeof s.id === 'string' && okDate(s.start) && (s.end == null || okDate(s.end)))
    .map((s) => ({ id: s.id, start: new Date(s.start).toISOString(), end: s.end ? new Date(s.end).toISOString() : null, ...(s.autoClosed ? { autoClosed: true } : {}), ...(s.demo ? { demo: true } : {}) }));
  // 근무 중인 기록은 하나만 남긴다(가장 최근 것)
  const open = shifts.filter((s) => !s.end).sort((a, b) => (a.start < b.start ? 1 : -1));
  for (const s of open.slice(1)) s.end = s.start;
  return { events, shifts, catalog: json.catalog && typeof json.catalog === 'object' ? json.catalog : null };
}

export default async function settings() {
  const [events, shifts, lastBackupAt] = await Promise.all([allEvents(), allShifts(), getKV('lastBackupAt')]);
  const demoCount = events.filter((e) => e.demo).length;
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

  const privacy = section(
    '개인정보를 저장하지 않습니다',
    h('div.notice.info', { style: { marginTop: '12px' } }, icon('shield', 18), h('div.grow', '이 앱은 고객이 아니라 ', h('strong', '내가 언제·어디서 몇 번 거절당했는지'), '만 기록합니다. 고객에 관한 입력란은 아예 없습니다.')),
    h('div.privacy-list', BLOCKED_FIELDS.map((f) => h('span', f))),
    h('p.small.muted', '저장되는 것: 누른 시각, 결과(거절 사유·신청), 업종, 내 위치, 내가 남긴 메모. 메모와 새 업종·사유 이름은 저장하기 전에 전화번호, 주민·외국인등록번호, 이메일, 카드·계좌번호, 집 주소(동·호수), 생년월일, 이름+호칭을 자동으로 검사해 막습니다.'),
  );

  const netSwitch = h('input', { type: 'checkbox', checked: state.settings.networkLookup, 'aria-label': '동네 이름 자동 조회' });
  netSwitch.addEventListener('change', async () => {
    await saveSettings({ networkLookup: netSwitch.checked });
    toast(netSwitch.checked ? '동네 이름을 자동으로 찾습니다' : '동네 이름 자동 조회를 껐습니다');
  });
  const auto = section(
    '위치',
    h(
      'div.setting-row',
      h('div', h('div.setting-title', '동네 이름 자동 조회'), h('div.setting-desc', '내 위치 좌표를 OpenStreetMap에 보내 ‘금천구 가산동’ 같은 이름을 붙입니다. 끄면 좌표만 저장합니다.')),
      h('label.switch', netSwitch, h('span')),
    ),
  );

  // 항목 관리
  const itemsMount = h('div');
  const drawItems = () => {
    const custom = structuredClone(state.customCatalog ?? {});
    const cur = (custom[editDim] ??= { hidden: [], added: [] });
    cur.hidden ??= [];
    cur.added ??= [];
    const list = state.catalog[editDim];
    const input = h('input.input', { type: 'text', maxLength: 12, placeholder: editDim === 'industry' ? '예: 미용실' : '예: 연회비 부담', 'aria-label': '새 항목 이름' });
    const err = h('p.hint');
    const add = async () => {
      const label = input.value.trim();
      if (!label) return;
      if (findPersonalInfo(label).length) {
        err.className = 'hint bad';
        err.textContent = '개인정보로 보이는 내용은 항목 이름으로 쓸 수 없습니다.';
        return;
      }
      if (list.some((it) => it.label === label)) {
        err.className = 'hint bad';
        err.textContent = '이미 있는 항목입니다.';
        return;
      }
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
            h(
              'button.btn.btn-ghost.btn-sm',
              {
                type: 'button',
                onclick: async () => {
                  cur.hidden = it.hidden ? cur.hidden.filter((k) => k !== it.key) : [...cur.hidden, it.key];
                  await saveCustomCatalog(custom);
                  drawItems();
                },
              },
              it.hidden ? '다시 보이기' : '숨기기',
            ),
          ),
        ),
      ),
      h('div.add-row', input, h('button.btn.btn-primary', { type: 'button', onclick: add }, '추가')),
      err,
    );
  };
  drawItems();
  const items = section('업종 · 거절 사유', { desc: '카운터 화면의 버튼을 바꿉니다. 지난 기록의 통계를 지키기 위해 기본 항목은 지우지 않고 숨깁니다.' }, itemsMount);

  // 백업
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const data = sanitizeImport(JSON.parse(await f.text()));
      const ok = await confirmSheet({ title: '백업을 불러올까요?', body: `기록 ${data.events.length}건, 근무 ${data.shifts.length}일. 같은 기록은 덮어쓰고 나머지는 지금 기록에 더합니다.`, ok: '불러오기' });
      if (!ok) return;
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
    { desc: lastBackupAt ? `마지막 백업: ${fmtDate(lastBackupAt, { withYear: true })}` : '아직 백업한 적이 없습니다. 기록은 이 휴대폰에만 있으니 주기적으로 백업해 주세요.' },
    h(
      'div.btn-row',
      h(
        'button.btn.btn-primary',
        {
          type: 'button',
          onclick: async () => {
            const [es, ss] = await Promise.all([allEvents(), allShifts()]);
            const payload = { app: 'fieldnote', version: 2, exportedAt: new Date().toISOString(), events: es, shifts: ss, catalog: state.customCatalog };
            await download(`현장노트-백업-${isoLocalDate()}.json`, JSON.stringify(payload), 'application/json');
            await setKV('lastBackupAt', new Date().toISOString());
            toast(isNative() ? '백업 파일을 만들었습니다. 드라이브 등에 보관해 두세요' : '백업 파일을 저장했습니다');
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
      h('button.btn.btn-ghost', { type: 'button', onclick: async () => { await download(`현장노트-기록-${isoLocalDate()}.csv`, eventsCSV(await allEvents()), 'text/csv;charset=utf-8'); } }, '엑셀: 거절·신청 기록'),
      h('button.btn.btn-ghost', { type: 'button', onclick: async () => { await download(`현장노트-근무-${isoLocalDate()}.csv`, shiftsCSV(await allShifts(), await allEvents()), 'text/csv;charset=utf-8'); } }, '엑셀: 출퇴근 기록'),
    ),
  );

  const demo = section(
    '데모 데이터',
    { desc: '가상의 2주치 기록으로 ‘한눈에 보기’가 어떻게 보이는지 미리 봅니다. 데모 기록만 골라 지울 수 있습니다.' },
    h(
      'div.btn-row',
      h(
        'button.btn.btn-ghost',
        {
          type: 'button',
          disabled: demoCount > 0,
          onclick: async () => {
            await bulkPut(generateDemo());
            toast('데모 데이터를 넣었습니다');
            setPeriod('all');
            location.hash = '#/stats';
          },
        },
        demoCount ? `데모 ${demoCount}건 들어 있음` : '데모 데이터 넣기',
      ),
      demoCount
        ? h('button.btn.btn-ghost', { type: 'button', onclick: async () => { await deleteWhere((x) => x.demo); toast('데모 데이터를 지웠습니다'); rerender(); } }, '데모만 지우기')
        : null,
    ),
  );

  const danger = section(
    '전체 삭제',
    { desc: `이 휴대폰에 저장된 기록 ${events.length}건, 근무 ${shifts.length}회와 설정을 모두 지웁니다. 되돌릴 수 없습니다.` },
    h(
      'button.btn.btn-ghost',
      {
        type: 'button',
        style: { color: 'var(--bad-text)' },
        onclick: async () => {
          const ok = await confirmSheet({ title: '모든 기록을 지울까요?', body: '백업 파일이 없다면 복구할 수 없습니다.', ok: '모두 삭제', danger: true });
          if (!ok) return;
          await clearAll();
          await setKV('migrated2', true); // 지운 뒤에 예전 기록을 다시 옮겨 오지 않게
          await loadState();
          toast('모두 지웠습니다');
          rerender();
        },
      },
      icon('trash', 18),
      '모든 기록 삭제',
    ),
  );

  const about = isNative()
    ? section(
        '앱 정보',
        h('p.small.muted', '현장노트 1.2 (Android) · 기록은 이 휴대폰 안에만 저장됩니다. 앱을 지우면 기록도 지워지니, 지우기 전에 꼭 백업해 주세요.'),
        h('p.small.muted', '‘백업 파일 저장’을 누르면 공유 창이 열립니다. Google 드라이브나 카카오톡 ‘나와의 채팅’에 보관하면 새 휴대폰에서 ‘백업 불러오기’로 옮길 수 있습니다.'),
      )
    : section(
        '홈 화면에 추가',
        h('p.small.muted', '아이폰: Safari 공유 버튼 → ‘홈 화면에 추가’. 안드로이드: Chrome 메뉴 → ‘홈 화면에 추가’. 추가하면 앱처럼 열리고 인터넷이 없어도 기록할 수 있습니다.'),
        h('p.small.muted', '현장노트 1.2 · 데이터는 이 기기의 브라우저 저장소(IndexedDB)에만 있습니다.'),
      );

  const node = h('div.page.page-narrow', items, backup, auto, privacy, demo, danger, about);
  return { title: '설정', node };
}
