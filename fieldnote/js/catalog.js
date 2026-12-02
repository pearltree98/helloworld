// 선택 항목. key는 저장·통계에 쓰이므로 바꾸지 않는다. 이름은 설정에서 고칠 수 있다.
// 기록하는 것은 "나의 방문 결과"뿐이다. 고객에 관한 항목은 두지 않는다.

export const DEFAULT_CATALOG = {
  industry: [
    { key: 'hardware', label: '철물점' },
    { key: 'restaurant', label: '식당' },
    { key: 'realty', label: '부동산' },
    { key: 'laundry', label: '세탁' },
    { key: 'bar', label: '주점' },
    { key: 'cafe', label: '카페' },
    { key: 'pharmacy', label: '약국' },
  ],
  reason: [
    { key: 'has_card', label: '카드 있음' },
    { key: 'just_no', label: '그냥 거절' },
  ],
};

export const KINDS = {
  reject: '거절',
  apply: '신청',
};

export const DIMENSION_TITLES = { industry: '업종', reason: '거절 사유' };

/** 사용자가 설정에서 바꾼 항목(추가·숨김·이름 변경)을 기본값 위에 합친다. */
export function mergeCatalog(custom = {}) {
  const out = {};
  for (const [dim, items] of Object.entries(DEFAULT_CATALOG)) {
    const c = custom[dim] ?? {};
    const base = items.map((it) => ({
      ...it,
      label: c.labels?.[it.key] ?? it.label,
      hidden: Boolean(c.hidden?.includes(it.key)),
    }));
    const added = (c.added ?? []).map((it) => ({ ...it, hidden: Boolean(c.hidden?.includes(it.key)) }));
    out[dim] = [...base, ...added];
  }
  return out;
}

export function labelOf(catalog, dim, key) {
  if (key == null || key === '') return dim === 'industry' ? '업종 미선택' : '—';
  if (dim === 'kind') return KINDS[key] ?? key;
  return catalog[dim]?.find((it) => it.key === String(key))?.label ?? String(key);
}

/** 이벤트 한 건을 사람이 읽는 말로: "카드 있음", "그냥 거절", "신청" */
export function eventLabel(catalog, e) {
  if (e.kind === 'apply') return '신청 성공';
  return labelOf(catalog, 'reason', e.reason ?? 'just_no');
}
