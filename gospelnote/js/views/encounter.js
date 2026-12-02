// '들어줌' 기록 시트(새로 쓰기·고치기)와 후속 연락 동의 절차
import { h, chips, toast, openSheet, hhmm, fmtDay } from '../ui.js';
import { getEvent, putEvent, deleteEvent } from '../db.js';
import { state } from '../state.js';
import { RESPONSES } from '../catalog.js';
import { dayKey, normalizePhone, formatPhone } from '../stats.js';
import { memoField } from '../memo.js';
import { record, CONSENT_TEXT, NOTE_CONSENT_TEXT } from '../actions.js';

/** 다중 선택 칩 */
function multiChips(items, selected, name) {
  return chips(items, { value: [...selected], multiple: true, name, onChange: (keys) => { selected.clear(); keys.forEach((k) => selected.add(k)); } });
}

function checkbox(label, onChange, { required = false } = {}) {
  const input = h('input', { type: 'checkbox' });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label.check', input, h('span', required ? h('b', '(필수) ') : h('b.opt', '(선택) '), label));
}

/** 후속 연락 동의 + 연락처 입력. value()는 동의·입력이 맞으면 연락처 값을, 아니면 오류 문구를 돌려준다 */
function followupBlock({ suggestRegion } = {}) {
  let want = false;
  let consent = false;
  let noteConsent = false;
  const name = h('input.input', { type: 'text', maxLength: 20, placeholder: '성함', autocomplete: 'off', 'aria-label': '성함' });
  const phone = h('input.input', { type: 'tel', inputMode: 'tel', maxLength: 16, placeholder: '010-0000-0000', autocomplete: 'off', 'aria-label': '전화번호' });
  const region = h('input.input', { type: 'text', maxLength: 30, placeholder: suggestRegion ? `예: ${suggestRegion}` : '예: 구로구 개봉동', autocomplete: 'off', 'aria-label': '사시는 지역' });
  const note = h('textarea.textarea', { maxLength: 300, rows: 3, placeholder: '예: 교회에서 상처받은 경험이 있으심. 다음 주 토요일 통화 원하심', 'aria-label': '연락처 메모' });
  const err = h('p.hint.bad');
  for (const el of [name, phone, region]) el.addEventListener('input', () => (err.textContent = ''));
  phone.addEventListener('blur', () => {
    const n = normalizePhone(phone.value);
    if (n) phone.value = formatPhone(n);
  });

  const fields = h(
    'div.contact-fields',
    h('div.field', h('div.field-label', '성함'), name),
    h('div.field', h('div.field-label', '전화번호'), phone),
    h('div.field', h('div.field-label', '사시는 지역'), region),
    checkbox(NOTE_CONSENT_TEXT, (v) => {
      noteConsent = v;
      noteWrap.hidden = !v;
    }),
  );
  const noteWrap = h('div.field', { hidden: true }, h('div.field-label', '연락처 메모', h('span.opt', '이 사람만 보는 메모')), note);
  fields.append(noteWrap);
  fields.hidden = true;

  const consentBox = h(
    'div.consent',
    { hidden: true },
    h('p.consent-title', '먼저 이렇게 안내하고 동의를 받으세요'),
    h('blockquote', `“${CONSENT_TEXT} 보관 기간은 ${state.settings.retentionMonths ?? 12}개월입니다.”`),
    checkbox('위 내용을 안내했고, 본인이 직접 동의했습니다.', (v) => {
      consent = v;
      fields.hidden = !v;
    }, { required: true }),
  );

  const toggle = h(
    'div.seg',
    { role: 'radiogroup', 'aria-label': '후속 연락' },
  );
  const drawToggle = () =>
    toggle.replaceChildren(
      h('button', { type: 'button', class: !want ? 'on' : '', 'aria-checked': String(!want), role: 'radio', onclick: () => { want = false; consentBox.hidden = true; drawToggle(); } }, '아니요'),
      h('button', { type: 'button', class: want ? 'on yes' : '', 'aria-checked': String(want), role: 'radio', onclick: () => { want = true; consentBox.hidden = false; drawToggle(); } }, '예, 연락을 원하심'),
    );
  drawToggle();

  return {
    el: h('div.field', h('div.field-label', '후속 연락을 원하셨나요?'), toggle, consentBox, fields, err),
    value() {
      if (!want) return { contact: null };
      if (!consent) return { error: '연락처를 적으려면 먼저 동의를 받고 체크해 주세요.' };
      if (!name.value.trim()) return { error: '성함을 적어 주세요.' };
      const p = normalizePhone(phone.value);
      if (!p) return { error: '전화번호 형식이 맞지 않습니다. 예: 010-1234-5678' };
      return { contact: { name: name.value, phone: p, region: region.value, noteConsent, note: note.value } };
    },
    showError(msg) {
      err.textContent = msg;
      err.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
  };
}

/** 새 '들어줌' 기록 */
export function openListenSheet({ suggestRegion, onSaved } = {}) {
  const c = state.catalog;
  let response = 'listened';
  const barriers = new Set();
  const memo = memoField({ placeholder: '기억할 점(이름·연락처는 적지 않음). 예: 어머니가 권사님이셨다고 함' });
  const follow = followupBlock({ suggestRegion });

  const close = openSheet(
    '들어 주셨어요',
    h('div.field', h('div.field-label', '반응'), chips(RESPONSES, { value: response, name: '반응', onChange: (k) => (response = k ?? response) })),
    h(
      'div.field',
      h('div.field-label', '복음을 막고 있는 생각·마음', h('span.opt', '여러 개 · 선택')),
      multiChips(c.barrier.filter((x) => !x.hidden), barriers, '마음의 걸림'),
    ),
    h('div.field', h('div.field-label', '메모', h('span.opt', '선택 · 이름 없이')), memo.el),
    follow.el,
    h(
      'div.sheet-actions',
      h('button.btn.btn-ghost', { type: 'button', onclick: () => close() }, '취소'),
      h(
        'button.btn.btn-primary',
        {
          type: 'button',
          onclick: async () => {
            if (memo.check().length) {
              toast('메모에 이름·연락처는 적지 마세요. 연락처는 아래 후속 연락에 적습니다', 'bad');
              memo.input.focus();
              return;
            }
            const f = follow.value();
            if (f.error) {
              follow.showError(f.error);
              return;
            }
            const res = await record({ kind: 'listen', response, barriers: [...barriers], memo: memo.value() || null }, f.contact, onSaved?.update);
            close();
            onSaved?.saved(res);
          },
        },
        '저장',
      ),
    ),
  );
}

/** 저장된 만남 하나 고치기·지우기 */
export async function openEncounterEditor(event, onDone) {
  const e = (await getEvent(event.id)) ?? event;
  const c = state.catalog;
  let kind = e.kind;
  let reason = e.reason ?? 'pass';
  let response = e.response ?? 'listened';
  const barriers = new Set(e.barriers ?? []);
  const memo = memoField({ value: e.memo ?? '', placeholder: '기억할 점(이름·연락처는 적지 않음)' });

  const refuseBox = h('div.field', h('div.field-label', '거절 이유'), chips(c.refuse.filter((x) => !x.hidden || x.key === reason), { value: reason, name: '거절 이유', onChange: (k) => (reason = k ?? reason) }));
  const listenBox = h(
    'div',
    h('div.field', h('div.field-label', '반응'), chips(RESPONSES, { value: response, name: '반응', onChange: (k) => (response = k ?? response) })),
    h('div.field', h('div.field-label', '복음을 막고 있는 생각·마음', h('span.opt', '여러 개')), multiChips(c.barrier.filter((x) => !x.hidden || barriers.has(x.key)), barriers, '마음의 걸림')),
  );
  const sync = () => {
    refuseBox.hidden = kind !== 'refuse';
    listenBox.hidden = kind !== 'listen';
  };
  sync();

  const close = openSheet(
    `${hhmm(e.at)} 만남 수정`,
    h('p.hint', { style: { marginTop: 0 } }, `${fmtDay(dayKey(e.at))} · ${e.area ?? (e.lat != null ? '위치 기록됨' : '위치 없음')}${e.followup ? ' · 후속 연락처 있음' : ''}`),
    h('div.field', h('div.field-label', '결과'), chips([{ key: 'refuse', label: '거절' }, { key: 'listen', label: '들어줌' }], { value: kind, name: '결과', onChange: (k) => { kind = k ?? kind; sync(); } })),
    refuseBox,
    listenBox,
    h('div.field', h('div.field-label', '메모', h('span.opt', '선택 · 이름 없이')), memo.el),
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
            toast(e.followup ? '만남 기록을 지웠습니다. 연락처는 후속 탭에 남아 있습니다' : '기록을 지웠습니다');
            onDone?.(null);
          },
        },
        '삭제',
      ),
      h(
        'button.btn.btn-primary',
        {
          type: 'button',
          onclick: async () => {
            if (memo.check().length) {
              toast('메모에 이름·연락처는 적지 마세요', 'bad');
              memo.input.focus();
              return;
            }
            const cur = (await getEvent(e.id)) ?? e;
            const next = {
              ...cur,
              kind,
              reason: kind === 'refuse' ? reason : null,
              response: kind === 'listen' ? response : null,
              barriers: kind === 'listen' ? [...barriers] : [],
              memo: memo.value() || null,
            };
            await putEvent(next);
            close();
            toast('저장했습니다');
            onDone?.(next);
          },
        },
        '저장',
      ),
    ),
  );
}

