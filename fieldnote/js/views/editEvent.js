// 기록 하나 고치기: 결과·업종·메모, 삭제. 하루 기록 목록과 카운터의 '방금 기록'에서 함께 쓴다.
import { h, chips, toast, openSheet, hhmm, fmtDay } from '../ui.js';
import { getEvent, putEvent, deleteEvent } from '../db.js';
import { state } from '../state.js';
import { dayKey } from '../stats.js';
import { memoField } from '../memo.js';

/** onDone(updatedEvent | null) — null이면 지워진 것 */
export async function openEventEditor(event, onDone) {
  const e = (await getEvent(event.id)) ?? event; // 위치가 그사이 붙었을 수 있으니 최신 값으로
  const c = state.catalog;
  let kindReason = e.kind === 'apply' ? '__apply' : e.reason ?? 'just_no';
  let industry = e.industry ?? null;
  const memo = memoField({ value: e.memo ?? '', placeholder: '예: 사장님 부재, 오후에 다시 / 이미 같은 카드사 카드 사용 중' });

  const where = e.area ?? (e.lat != null ? `위치 ${e.lat.toFixed(5)}, ${e.lng.toFixed(5)}` : '위치 없음');
  const close = openSheet(
    `${hhmm(e.at)} 기록 수정`,
    h('p.hint', { style: { marginTop: 0 } }, `${fmtDay(dayKey(e.at))} · ${where}`),
    h(
      'div.field',
      h('div.field-label', '결과'),
      chips([...c.reason.filter((r) => !r.hidden || r.key === kindReason), { key: '__apply', label: '신청 성공' }], {
        value: kindReason,
        name: '결과',
        onChange: (k) => (kindReason = k ?? kindReason),
      }),
    ),
    h(
      'div.field',
      h('div.field-label', '업종'),
      chips(c.industry.filter((x) => !x.hidden || x.key === industry), { value: industry, name: '업종', onChange: (k) => (industry = k) }),
    ),
    h('div.field', h('div.field-label', '메모', h('span.opt', '선택')), memo.el),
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
            toast('기록을 지웠습니다');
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
            const kind = kindReason === '__apply' ? 'apply' : 'reject';
            const cur = (await getEvent(e.id)) ?? e;
            const next = { ...cur, kind, reason: kind === 'reject' ? kindReason : null, industry, memo: memo.value() || null };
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
