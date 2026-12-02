// 개인정보 검사가 붙은 메모 입력란. 전화번호·이름+호칭 같은 표현이 있으면 저장을 막는다.
import { h } from './ui.js';
import { findPersonalInfo, maskPersonalInfo } from './privacy.js';

export const MEMO_MAX = 300;

export function memoField({ value = '', placeholder = '', onInput } = {}) {
  const input = h('textarea.textarea', { maxLength: MEMO_MAX, placeholder, value, 'aria-label': '메모', rows: 3 });
  const msg = h('div');
  const count = h('span.memo-count');

  const check = () => {
    count.textContent = `${input.value.length}/${MEMO_MAX}`;
    const hits = findPersonalInfo(input.value);
    input.classList.toggle('invalid', hits.length > 0);
    if (!hits.length) {
      msg.replaceChildren();
      return hits;
    }
    const preview = h('div.pii-preview');
    let pos = 0;
    for (const x of hits) {
      preview.append(input.value.slice(pos, x.start), h('mark', x.text));
      pos = x.end;
    }
    preview.append(input.value.slice(pos));
    msg.replaceChildren(
      h('p.hint.bad', `이름·연락처 같은 개인정보로 보이는 내용(${[...new Set(hits.map((x) => x.label))].join(', ')})이 있어 저장할 수 없습니다.`),
      preview,
      h(
        'button.btn.btn-ghost.btn-sm',
        {
          type: 'button',
          style: { marginTop: '8px' },
          onclick: () => {
            input.value = maskPersonalInfo(input.value);
            onInput?.(input.value);
            check();
          },
        },
        '해당 부분 가리기',
      ),
    );
    return hits;
  };

  input.addEventListener('input', () => {
    onInput?.(input.value);
    check();
  });
  check();

  const el = h(
    'div',
    input,
    h('div.memo-foot', h('span.hint', { style: { margin: 0 } }, '이 메모는 이름 없이 쌓입니다. 이름·연락처는 적지 마세요.'), count),
    msg,
  );
  return { el, input, check, value: () => input.value.trim() };
}
