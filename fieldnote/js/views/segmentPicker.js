// 고객층 빠른 선택: 직위 · 성별 · 연령대. 내가 보고 고르는 대략적인 구분이며 모두 선택 사항이다.
import { h, chips } from '../ui.js';
import { ROLES, GENDERS, AGES } from '../catalog.js';

export const emptySegment = () => ({ role: null, gender: null, age: null });

export function segmentPicker({ value = emptySegment(), onChange } = {}) {
  const v = { ...emptySegment(), ...value };
  const el = h('div.segment');
  const render = () => {
    const row = (dim, items) => chips(items, { value: v[dim], name: { role: '직위', gender: '성별', age: '연령대' }[dim], onChange: (k) => { v[dim] = k; onChange?.({ ...v }); } });
    el.replaceChildren(h('div.segment-row', row('role', ROLES), h('span.seg-gap'), row('gender', GENDERS)), h('div.segment-row', row('age', AGES)));
  };
  render();
  return {
    el,
    set(next) {
      Object.assign(v, emptySegment(), next);
      render();
    },
  };
}
