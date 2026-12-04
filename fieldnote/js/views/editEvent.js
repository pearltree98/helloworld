// 기록 하나 고치기: 결과·업종·메모, 삭제. 하루 기록 목록과 카운터의 '방금 기록'에서 함께 쓴다.
import { h, chips, toast, openSheet, confirmSheet, hhmm, fmtDay } from '../ui.js';
import { getEvent, putEvent, deleteEvent } from '../db.js';
import { state } from '../state.js';
import { dayKey } from '../stats.js';
import { memoField } from '../memo.js';
import { industryPicker } from './industryPicker.js';
import { segmentPicker } from './segmentPicker.js';
import { deleteContact } from '../actions.js';

/** onDone(updatedEvent | null) — null이면 지워진 것 */
export async function openEventEditor(event, onDone) {
  const e = (await getEvent(event.id)) ?? event; // 위치가 그사이 붙었을 수 있으니 최신 값으로
  const c = state.catalog;
  let kindReason = e.kind === 'apply' ? '__apply' : e.kind === 'consult' ? '__consult' : e.reason ?? 'just_no';
  let industry = e.industry ?? null;
  let seg = { role: e.role ?? null, gender: e.gender ?? null, age: e.age ?? null };
  const memo = memoField({ value: e.memo ?? '', placeholder: '예: 사장님 부재, 오후에 다시 / 이미 같은 카드사 카드 사용 중' });

  const where = e.area ?? (e.lat != null ? `위치 ${e.lat.toFixed(5)}, ${e.lng.toFixed(5)}` : '위치 없음');
  const cbNote = e.callback ? ` · 재연락 가능${e.contactId ? '(연락처 있음)' : ''}` : '';
  const close = openSheet(
    `${hhmm(e.at)} 기록 수정`,
    h('p.hint', { style: { marginTop: 0 } }, `${fmtDay(dayKey(e.at))} · ${where}${cbNote}`),
    h(
      'div.field',
      h('div.field-label', '결과'),
      chips([...c.reason.filter((r) => !r.hidden || r.key === kindReason), { key: '__consult', label: '상담·관심' }, { key: '__apply', label: '신청 성공' }], {
        value: kindReason,
        name: '결과',
        onChange: (k) => (kindReason = k ?? kindReason),
      }),
    ),
    h(
      'div.field',
      h('div.field-label', '업종'),
      industryPicker({ value: industry, onChange: (k) => (industry = k) }).el,
    ),
    h('div.field', h('div.field-label', '고객층', h('span.opt', '선택')), segmentPicker({ value: seg, onChange: (v) => (seg = v) }).el),
    h('div.field', h('div.field-label', '메모', h('span.opt', '선택')), memo.el),
    h(
      'div.sheet-actions',
      h(
        'button.btn.btn-ghost',
        {
          type: 'button',
          style: { color: 'var(--bad-text)' },
          onclick: async () => {
            let removeContact = false;
            if (e.contactId) {
              removeContact = await confirmSheet({
                title: '고객 연락처도 지울까요?',
                body: '이 거절 기록은 지워집니다. 함께 저장한 재연락 연락처는 어떻게 할까요?',
                ok: '연락처도 지우기',
                cancel: '연락처는 남기기',
                danger: true,
              });
            }
            await deleteEvent(e.id);
            if (removeContact) await deleteContact(e.contactId);
            close();
            toast(removeContact ? '기록과 연락처를 지웠습니다' : '기록을 지웠습니다');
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
              toast('개인정보로 보이는 내용을 지우거나 가려 주세요', 'bad');
              memo.input.focus();
              return;
            }
            const kind = kindReason === '__apply' ? 'apply' : kindReason === '__consult' ? 'consult' : 'reject';
            const cur = (await getEvent(e.id)) ?? e;
            const next = { ...cur, kind, reason: kind === 'reject' ? kindReason : null, industry, ...seg, memo: memo.value() || null };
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
