// 선택 항목. key는 저장·통계에 쓰이므로 바꾸지 않는다. 이름은 설정에서 고칠 수 있다.
// 기본 기록은 "나의 방문 결과"뿐이다. 고객 연락처는 재연락 가능 거절에서 본인 동의를 받은 경우에만 따로 둔다(contacts).

export const DEFAULT_CATALOG = {
  industry: [
    { key: 'hardware', label: '철물점' },
    { key: 'restaurant', label: '식당' },
    { key: 'convenience', label: '편의점' },
    { key: 'realty', label: '부동산' },
    { key: 'laundry', label: '세탁' },
    { key: 'bar', label: '주점' },
    { key: 'cafe', label: '카페' },
    { key: 'pharmacy', label: '약국' },
    { key: 'salon', label: '미용실' },
    { key: 'clinic', label: '병원·의원' },
    { key: 'academy', label: '학원' },
    { key: 'mart', label: '마트·슈퍼' },
  ],
  reason: [
    { key: 'has_card', label: '카드 있음' },
    { key: 'just_no', label: '그냥 거절' },
  ],
};

// 재연락 가능 거절: 나중에 다시 연락해 볼 만한 정도
export const LIKELIHOOD = [
  { key: 'high', label: '높음' },
  { key: 'mid', label: '보통' },
  { key: 'low', label: '낮음' },
];

// 재연락 진행 상태
export const STATUSES = [
  { key: 'todo', label: '연락 전' },
  { key: 'contacted', label: '연락함' },
  { key: 'applied', label: '신청함' },
  { key: 'stopped', label: '중단' },
];

export const FOLLOWUP_KINDS = [
  { key: 'visit', label: '방문' },
  { key: 'call', label: '전화' },
  { key: 'sms', label: '문자' },
];

// 고객층(내가 보고 고르는 대략적인 구분, 고객에게 묻지 않는다). 이름·연락처와는 동의 없이 묶지 않는다.
export const ROLES = [
  { key: 'owner', label: '사장님' },
  { key: 'staff', label: '직원' },
  { key: 'manager', label: '관리자' },
];
export const GENDERS = [
  { key: 'm', label: '남성' },
  { key: 'f', label: '여성' },
];
export const AGES = [
  { key: '20', label: '20대' },
  { key: '30', label: '30대' },
  { key: '40', label: '40대' },
  { key: '50', label: '50대' },
  { key: '60', label: '60대+' },
];

/** '40대 남성 사장님'처럼 고객층을 한 줄로. 하나도 없으면 null */
export function segmentLabel(x) {
  const parts = [AGES.find((a) => a.key === x?.age)?.label, GENDERS.find((g) => g.key === x?.gender)?.label, ROLES.find((r) => r.key === x?.role)?.label].filter(Boolean);
  return parts.length ? parts.join(' ') : null;
}

// 고객이 지금 쓰는 카드사(여러 개)
export const CARD_COMPANIES = [
  { key: 'hyundai', label: '현대' },
  { key: 'samsung', label: '삼성' },
  { key: 'shinhan', label: '신한' },
  { key: 'kb', label: 'KB국민' },
  { key: 'lotte', label: '롯데' },
  { key: 'hana', label: '하나' },
  { key: 'woori', label: '우리' },
  { key: 'bc', label: 'BC' },
  { key: 'nh', label: 'NH농협' },
  { key: 'other', label: '기타' },
];

// 한 달 카드 사용액(대략)
export const SPEND_RANGES = [
  { key: 'u50', label: '50만 원 미만' },
  { key: '50_100', label: '50~100만' },
  { key: '100_300', label: '100~300만' },
  { key: '300_500', label: '300~500만' },
  { key: '500_1000', label: '500~1,000만' },
  { key: 'o1000', label: '1,000만 이상' },
];

export const KINDS = {
  reject: '거절',
  apply: '신청',
  consult: '상담',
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
  const fixed = { likelihood: LIKELIHOOD, status: STATUSES, followup: FOLLOWUP_KINDS, card: CARD_COMPANIES, spend: SPEND_RANGES, role: ROLES, gender: GENDERS, age: AGES }[dim];
  if (fixed) return fixed.find((it) => it.key === String(key))?.label ?? String(key);
  return catalog[dim]?.find((it) => it.key === String(key))?.label ?? String(key);
}

/** 이벤트 한 건을 사람이 읽는 말로: "카드 있음", "그냥 거절", "신청" */
export function eventLabel(catalog, e) {
  if (e.kind === 'apply') return '신청 성공';
  if (e.kind === 'consult') return e.callback ? '상담 · 후속 고객' : '상담 · 관심';
  const r = labelOf(catalog, 'reason', e.reason ?? 'just_no');
  return e.callback ? `${r} · 후속 고객` : r;
}
