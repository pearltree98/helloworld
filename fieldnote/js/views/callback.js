// 재연락 가능 거절: 지금은 거절했지만 나중에 다시 연락해 볼 만한 고객.
// 연락처는 본인에게 안내하고 동의를 받은 경우에만 입력란이 열린다.
import { h, chips, toast, openSheet } from '../ui.js';
import { state } from '../state.js';
import { LIKELIHOOD } from '../catalog.js';
import { normalizePhone, formatPhone, dayKey } from '../stats.js';
import { findPersonalInfo } from '../privacy.js';
import { record, CONSENT_TEXT } from '../actions.js';
import { industryPicker } from './industryPicker.js';

/** 연락처 메모에는 이름·전화는 있어도 되지만(동의함) 주민번호·카드번호 같은 것은 막는다 */
export function sensitiveInNote(text) {
  return findPersonalInfo(text).filter((x) => ['rrn', 'card', 'birth', 'address'].includes(x.type));
}

export function openCallbackSheet({ industry = null, onUpdate, onSaved } = {}) {
  let reason = 'just_no';
  let ind = industry;
  let likelihood = 'mid';
  let consent = false;
  const c = state.catalog;

  const name = h('input.input', { type: 'text', maxLength: 20, placeholder: '예: 김OO 사장님', autocomplete: 'off', 'aria-label': '성함' });
  const phone = h('input.input', { type: 'tel', inputMode: 'tel', maxLength: 16, placeholder: '010-0000-0000', autocomplete: 'off', 'aria-label': '전화번호' });
  const shop = h('input.input', { type: 'text', maxLength: 30, placeholder: '예: 행복약국', autocomplete: 'off', 'aria-label': '상호' });
  const when = h('input.input', { type: 'date', min: dayKey(new Date()), 'aria-label': '다시 연락할 날' });
  const note = h('textarea.textarea', { maxLength: 200, rows: 2, placeholder: '예: 다음 달 카드 만기라 그때 다시 오라고 함', 'aria-label': '연락처 메모' });
  const err = h('p.hint.bad');
  for (const el of [name, phone, shop, note]) el.addEventListener('input', () => (err.textContent = ''));
  phone.addEventListener('blur', () => {
    const n = normalizePhone(phone.value);
    if (n) phone.value = formatPhone(n);
  });

  const fields = h(
    'div.contact-fields',
    { hidden: true },
    h('div.field', h('div.field-label', '성함(호칭)'), name),
    h('div.field', h('div.field-label', '전화번호'), phone),
    h('div.field', h('div.field-label', '상호', h('span.opt', '선택')), shop),
    h('div.field', h('div.field-label', '메모', h('span.opt', '선택')), note),
  );
  const check = h('input', { type: 'checkbox' });
  check.addEventListener('change', () => {
    consent = check.checked;
    fields.hidden = !consent;
    err.textContent = '';
    if (consent) setTimeout(() => name.focus(), 50);
  });

  const close = openSheet(
    '재연락 가능 거절',
    h('p.hint', { style: { marginTop: 0 } }, '지금은 거절했지만 나중에 다시 연락해 볼 만한 고객입니다. 거절 1회로 세고, 연락처는 재연락 탭에 따로 모입니다.'),
    h('div.field', h('div.field-label', '거절 사유'), chips(c.reason.filter((r) => !r.hidden), { value: reason, name: '거절 사유', onChange: (k) => (reason = k ?? reason) })),
    h('div.field', h('div.field-label', '업종'), industryPicker({ value: ind, onChange: (k) => (ind = k) }).el),
    h('div.field', h('div.field-label', '다시 연락해 볼 가능성'), chips(LIKELIHOOD, { value: likelihood, name: '가능성', onChange: (k) => (likelihood = k ?? likelihood) })),
    h('div.field', h('div.field-label', '다시 연락할 날', h('span.opt', '선택 · 고객이 말한 때')), when),
    h(
      'div.consent',
      h('p.consent-title', '연락처를 받기 전에 이렇게 안내하고 동의를 받으세요'),
      h('blockquote', `“${CONSENT_TEXT} 보관 기간은 ${state.settings.retentionMonths ?? 12}개월입니다.”`),
      h('label.check', check, h('span', h('b', '(필수) '), '위 내용을 안내했고, 고객이 직접 동의했습니다.')),
    ),
    fields,
    err,
    h(
      'div.sheet-actions',
      h('button.btn.btn-ghost', { type: 'button', onclick: () => close() }, '취소'),
      h(
        'button.btn.btn-primary',
        {
          type: 'button',
          onclick: async () => {
            const fail = (m) => {
              err.textContent = m;
              err.scrollIntoView({ behavior: 'smooth', block: 'center' });
            };
            if (!consent) return fail('연락처를 저장하려면 먼저 동의를 받고 체크해 주세요. 동의하지 않으셨다면 ‘취소’ 후 일반 거절로 누르세요.');
            if (!name.value.trim()) return fail('성함이나 호칭을 적어 주세요.');
            const p = normalizePhone(phone.value);
            if (!p) return fail('전화번호 형식이 맞지 않습니다. 예: 010-1234-5678');
            const bad = sensitiveInNote(`${shop.value} ${note.value}`);
            if (bad.length) return fail(`상호·메모에는 적을 수 없는 내용이 있습니다: ${[...new Set(bad.map((x) => x.label))].join(', ')}`);
            const res = await record(
              { kind: 'reject', reason, industry: ind, callback: { name: name.value, phone: p, shop: shop.value, likelihood, callbackDate: when.value, note: note.value } },
              onUpdate,
            );
            close();
            onSaved?.(res);
          },
        },
        '저장',
      ),
    ),
  );
}
