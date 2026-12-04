// 후속 고객: 상담했거나(관심) 지금은 거절했지만 다시 찾아갈 만한 고객의 사례를 자세히 남긴다.
// 이름·연락처·쓰는 카드·사용 금액은 고객이 알아볼 수 있는 정보라, 안내하고 동의를 받은 경우에만 입력란이 열린다.
import { h, chips, toast, openSheet } from '../ui.js';
import { state } from '../state.js';
import { LIKELIHOOD, CARD_COMPANIES, SPEND_RANGES, FOLLOWUP_KINDS } from '../catalog.js';
import { normalizePhone, formatPhone, dayKey, daysFromNow } from '../stats.js';
import { findPersonalInfo } from '../privacy.js';
import { record, CONSENT_TEXT } from '../actions.js';
import { industryPicker } from './industryPicker.js';
import { segmentPicker, emptySegment } from './segmentPicker.js';
import { memoField } from '../memo.js';

/** 후속 고객 기록에도 주민번호·카드번호·생년월일·집 주소(동·호수)는 적지 않는다 */
export function sensitiveInNote(text) {
  return findPersonalInfo(text).filter((x) => ['rrn', 'card', 'birth', 'address'].includes(x.type));
}

/** 다음 연락 날짜: 빠른 선택 + 날짜 직접 */
export function nextDatePicker({ value = '', onChange } = {}) {
  const input = h('input.input', { type: 'date', value, min: dayKey(new Date()), 'aria-label': '다음 연락·방문 날짜', style: { maxWidth: '200px' } });
  const quick = [
    ['1', '내일'],
    ['3', '3일 후'],
    ['7', '1주 후'],
    ['14', '2주 후'],
    ['30', '한 달 후'],
  ];
  const set = (v) => {
    input.value = v;
    onChange?.(v);
  };
  input.addEventListener('change', () => onChange?.(input.value));
  return h(
    'div',
    chips(quick.map(([k, label]) => ({ key: k, label })), { value: null, name: '빠른 날짜', onChange: (k) => k && set(daysFromNow(Number(k))) }),
    h('div', { style: { marginTop: '8px' } }, input),
  );
}

export function openFollowupSheet({ industry = null, segment = null, onUpdate, onSaved } = {}) {
  const c = state.catalog;
  let kind = 'consult';
  let reason = 'just_no';
  let ind = industry;
  let likelihood = 'mid';
  let spend = null;
  let nextMethod = 'visit';
  let callbackDate = '';
  const cards = new Set();
  let consent = false;
  let seg = { ...emptySegment(), ...(segment ?? {}) };

  const inp = (label, attrs) => h('input.input', { type: 'text', autocomplete: 'off', 'aria-label': label, ...attrs });
  const name = inp('성함', { maxLength: 20, placeholder: '예: 김OO 사장님' });
  const phone = inp('전화번호', { type: 'tel', inputMode: 'tel', maxLength: 16, placeholder: '010-0000-0000 (선택)' });
  const shop = inp('상호', { maxLength: 30, placeholder: '예: 행복약국' });
  const placeDesc = inp('위치 설명', { maxLength: 40, placeholder: '예: 2층 안쪽, 엘리베이터 옆' });
  const cardName = inp('카드 이름', { maxLength: 30, placeholder: '예: 현대카드 ZERO' });
  const note = h('textarea.textarea', { maxLength: 400, rows: 4, 'aria-label': '상황·대화', placeholder: '예: 오신 김에 지금 쓰는 카드 혜택을 물어보심. 혜택은 잘 모르고 쓰신다고 함. 포인트 쓰기 어렵지 않냐고 하셔서 포인트샵 설명드림' });
  const todo = inp('해 드릴 것', { maxLength: 80, placeholder: '예: 제로카드와 혜택 비교해서 알려드리기' });
  const err = h('p.hint.bad');
  for (const el of [name, phone, shop, placeDesc, cardName, note, todo]) el.addEventListener('input', () => (err.textContent = ''));
  phone.addEventListener('blur', () => {
    const n = normalizePhone(phone.value);
    if (n) phone.value = formatPhone(n);
  });

  const reasonBox = h('div.field', { hidden: true }, h('div.field-label', '거절 사유'), chips(c.reason.filter((r) => !r.hidden), { value: reason, name: '거절 사유', onChange: (k) => (reason = k ?? reason) }));
  const field = (label, ...kids) => h('div.field', h('div.field-label', ...[].concat(label)), ...kids);
  const opt = (t) => h('span.opt', t);

  const fields = h(
    'div.contact-fields',
    { hidden: true },
    h('h4.sheet-sub', '고객'),
    field('성함(호칭)', name),
    field(['전화번호', opt('선택 · 방문만 하실 거면 비워도 됨')], phone),
    field(['상호', opt('선택')], shop),
    field(['자세한 위치', opt('선택 · 좌표와 동네는 자동')], placeDesc),
    h('h4.sheet-sub', '지금 쓰는 카드'),
    field('카드사', chips(CARD_COMPANIES, { value: [], multiple: true, name: '카드사', onChange: (keys) => { cards.clear(); keys.forEach((k) => cards.add(k)); } })),
    field(['카드 이름', opt('선택')], cardName),
    field(['한 달 사용액', opt('대략')], chips(SPEND_RANGES, { value: spend, name: '한 달 사용액', onChange: (k) => (spend = k) })),
    h('h4.sheet-sub', '상황과 후속'),
    field(['상황·대화', opt('무엇을 물어보셨고 어떻게 답했는지')], note),
    field(['내가 해 드릴 것', opt('후속 서비스')], todo),
    field('다음에', chips(FOLLOWUP_KINDS, { value: nextMethod, name: '다음 연락 방법', onChange: (k) => (nextMethod = k ?? nextMethod) })),
    field(['날짜', opt('선택')], nextDatePicker({ onChange: (v) => (callbackDate = v) })),
    field('다시 연락해 볼 가능성', chips(LIKELIHOOD, { value: likelihood, name: '가능성', onChange: (k) => (likelihood = k ?? likelihood) })),
  );

  // 동의하지 않은 경우: 이름 없이 만남만 기록
  const anonMemo = memoField({ placeholder: '이름 없이 기억할 점(예: 현대카드 주로 사용, 혜택 비교 관심)' });
  const anonBox = h(
    'div.anon-box',
    h('p.hint', { style: { marginTop: 0 } }, '고객이 연락처·상담 내용 기록을 원하지 않으시면, 이름 없이 만남만 남길 수 있습니다.'),
    anonMemo.el,
    h(
      'button.btn.btn-ghost.btn-block',
      {
        type: 'button',
        style: { marginTop: '8px' },
        onclick: async () => {
          if (anonMemo.check().length) return toast('이름·연락처는 적지 마세요', 'bad');
          const res = await record({ kind, reason: kind === 'reject' ? reason : null, industry: ind, ...seg, memo: anonMemo.value() || null }, onUpdate);
          close();
          onSaved?.(res);
        },
      },
      '이름 없이 만남만 기록',
    ),
  );

  const check = h('input', { type: 'checkbox' });
  check.addEventListener('change', () => {
    consent = check.checked;
    fields.hidden = !consent;
    anonBox.hidden = consent;
    err.textContent = '';
    if (consent) setTimeout(() => name.focus(), 50);
  });

  const close = openSheet(
    '후속 고객 기록',
    h('p.hint', { style: { marginTop: 0 } }, '상담했거나, 지금은 거절했지만 다시 찾아갈 고객의 사례를 자세히 남깁니다. ‘후속’ 탭에서 할 일과 날짜로 관리합니다.'),
    field(
      '오늘 결과',
      chips(
        [
          { key: 'consult', label: '상담·관심' },
          { key: 'reject', label: '거절 · 재연락 가능' },
        ],
        { value: kind, name: '오늘 결과', onChange: (k) => { kind = k ?? kind; reasonBox.hidden = kind !== 'reject'; } },
      ),
    ),
    reasonBox,
    field('업종', industryPicker({ value: ind, onChange: (k) => (ind = k) }).el),
    field(['고객층', opt('선택 · 대략 보고 고름')], segmentPicker({ value: seg, onChange: (v) => (seg = v) }).el),
    h(
      'div.consent',
      h('p.consent-title', '고객 정보를 적기 전에 이렇게 안내하고 동의를 받으세요'),
      h('blockquote', `“${CONSENT_TEXT} 보관 기간은 ${state.settings.retentionMonths ?? 12}개월입니다.”`),
      h('label.check', check, h('span', h('b', '(필수) '), '위 내용을 안내했고, 고객이 직접 동의했습니다.')),
    ),
    anonBox,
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
            if (!consent) return fail('고객 정보를 저장하려면 먼저 동의를 받고 체크해 주세요. 동의하지 않으셨다면 ‘이름 없이 만남만 기록’을 누르세요.');
            if (!name.value.trim()) return fail('성함이나 호칭을 적어 주세요.');
            let p = null;
            if (phone.value.trim()) {
              p = normalizePhone(phone.value);
              if (!p) return fail('전화번호 형식이 맞지 않습니다. 예: 010-1234-5678 (비워 둬도 됩니다)');
            }
            const bad = sensitiveInNote([shop.value, placeDesc.value, cardName.value, note.value, todo.value].join(' '));
            if (bad.length) return fail(`적을 수 없는 내용이 있습니다: ${[...new Set(bad.map((x) => x.label))].join(', ')}`);
            const res = await record(
              {
                kind,
                reason: kind === 'reject' ? reason : null,
                industry: ind,
                ...seg,
                callback: {
                  name: name.value, phone: p, shop: shop.value, placeDesc: placeDesc.value, likelihood, callbackDate, nextMethod,
                  note: note.value, todo: todo.value, cards: [...cards], cardName: cardName.value, spend,
                },
              },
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

// 1.4 이름 호환
export const openCallbackSheet = openFollowupSheet;
