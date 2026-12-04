// 업종 칩 + '직접 입력'. 새로 적은 업종은 설정의 업종 목록에도 더해져 다음부터 바로 고를 수 있다.
import { h, chips, toast, openSheet } from '../ui.js';
import { uid } from '../db.js';
import { state, saveCustomCatalog } from '../state.js';
import { badItemName } from '../privacy.js';

const ADD = '__add';

/** 업종 이름을 받아 목록에 더하고 key를 돌려준다(이미 있으면 그 key) */
export function askNewIndustry() {
  return new Promise((resolve) => {
    const input = h('input.input', { type: 'text', maxLength: 12, placeholder: '예: 꽃집, 정육점, 인테리어', 'aria-label': '업종 이름', autocomplete: 'off' });
    const err = h('p.hint.bad');
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const save = async () => {
      const label = input.value.trim().replace(/\s+/g, ' ');
      if (!label) return void (err.textContent = '업종 이름을 적어 주세요.');
      const bad = badItemName(label);
      if (bad) return void (err.textContent = bad);
      const existing = state.catalog.industry.find((it) => it.label === label);
      const custom = structuredClone(state.customCatalog ?? {});
      const cur = (custom.industry ??= { hidden: [], added: [] });
      cur.hidden ??= [];
      cur.added ??= [];
      let key;
      if (existing) {
        key = existing.key;
        cur.hidden = cur.hidden.filter((k) => k !== key); // 숨겨 둔 항목이면 다시 보이게
      } else {
        key = uid('c');
        cur.added.push({ key, label });
      }
      await saveCustomCatalog(custom);
      close();
      toast(existing ? `‘${label}’을(를) 골랐습니다` : `업종 ‘${label}’을(를) 추가했습니다`);
      finish(key);
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && save());
    const close = openSheet(
      '업종 직접 입력',
      h('div.field', input, err),
      h('p.hint', '한 번 적으면 다음부터 버튼으로 나옵니다. 설정에서 숨길 수 있습니다.'),
      h('div.sheet-actions', h('button.btn.btn-ghost', { type: 'button', onclick: () => { close(); finish(null); } }, '취소'), h('button.btn.btn-primary', { type: 'button', onclick: save }, '추가')),
    );
    // 시트 바깥을 눌러 닫은 경우
    const backdrop = [...document.querySelectorAll('.sheet-backdrop')].at(-1);
    new MutationObserver((_, obs) => {
      if (!backdrop.isConnected) {
        obs.disconnect();
        finish(null);
      }
    }).observe(document.body, { childList: true });
    setTimeout(() => input.focus(), 50);
  });
}

/** 업종 칩 묶음. value가 바뀌면 onChange(key) */
export function industryPicker({ value = null, onChange, name = '업종', scroll = false } = {}) {
  const wrap = h('div', { class: scroll ? 'chips-scroll' : '' });
  let current = value;
  const render = () => {
    const items = state.catalog.industry.filter((x) => !x.hidden || x.key === current);
    wrap.replaceChildren(
      chips([...items, { key: ADD, label: '+ 직접 입력' }], {
        value: current,
        name,
        onChange: async (k) => {
          if (k === ADD) {
            const key = await askNewIndustry();
            if (key) {
              current = key;
              onChange?.(key);
            }
            render();
            return;
          }
          current = k;
          onChange?.(k);
        },
      }),
    );
    wrap.querySelector('.chip:last-child')?.classList.add('chip-add');
  };
  render();
  return {
    el: wrap,
    set(v) {
      current = v;
      render();
    },
  };
}
