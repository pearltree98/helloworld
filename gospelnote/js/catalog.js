// 전도노트 선택 항목. key는 저장·통계에 쓰이므로 바꾸지 않는다. 이름은 설정에서 고칠 수 있다.
// 만남 기록은 익명이다. 사람을 알아볼 수 있는 정보는 '후속 연락처'에만, 본인 동의를 받아 따로 둔다.

export const DEFAULT_CATALOG = {
  // 듣지 않고 거절한 이유
  refuse: [
    { key: 'pass', label: '그냥 지나감' },
    { key: 'busy', label: '바쁨' },
    { key: 'no_interest', label: '관심 없음' },
    { key: 'other_religion', label: '다른 종교 있음' },
    { key: 'church_aversion', label: '교회에 거부감' },
    { key: 'believer', label: '이미 교회 다님' },
  ],
  // 들어 주었지만 복음을 받아들이지 못하게 막는 생각과 마음(여러 개 선택)
  barrier: [
    { key: 'other_religion', label: '다른 종교(불교 등)' },
    { key: 'atheism', label: '신은 없다·과학이면 충분' },
    { key: 'pluralism', label: '모든 종교는 같다' },
    { key: 'church_hurt', label: '교회·교인에 대한 상처' },
    { key: 'suffering', label: '고난·악의 문제' },
    { key: 'self_righteous', label: '착하게 살면 된다' },
    { key: 'no_need', label: '필요를 못 느낌' },
    { key: 'not_now', label: '나중에, 지금은 아님' },
    { key: 'family', label: '가족·주변의 반대' },
    { key: 'cult_wary', label: '이단일까 경계' },
  ],
};

// 들어 준 뒤의 반응(하나)
export const RESPONSES = [
  { key: 'listened', label: '듣기만 함' },
  { key: 'interested', label: '관심 보임' },
  { key: 'prayed', label: '영접 기도함' },
];

// 후속 연락 진행 상태
export const STATUSES = [
  { key: 'todo', label: '연락 전' },
  { key: 'contacted', label: '연락함' },
  { key: 'connected', label: '교회 연결' },
  { key: 'stopped', label: '중단' },
];

export const FOLLOWUP_KINDS = [
  { key: 'call', label: '전화' },
  { key: 'sms', label: '문자' },
  { key: 'meet', label: '만남' },
  { key: 'church', label: '교회 방문' },
];

export const DIMENSION_TITLES = { refuse: '거절 이유', barrier: '마음의 걸림' };

export function mergeCatalog(custom = {}) {
  const out = {};
  for (const [dim, items] of Object.entries(DEFAULT_CATALOG)) {
    const c = custom[dim] ?? {};
    const base = items.map((it) => ({ ...it, label: c.labels?.[it.key] ?? it.label, hidden: Boolean(c.hidden?.includes(it.key)) }));
    const added = (c.added ?? []).map((it) => ({ ...it, hidden: Boolean(c.hidden?.includes(it.key)) }));
    out[dim] = [...base, ...added];
  }
  return out;
}

const FIXED = { response: RESPONSES, status: STATUSES, followup: FOLLOWUP_KINDS };

export function labelOf(catalog, dim, key) {
  if (key == null || key === '') return '—';
  const list = FIXED[dim] ?? catalog[dim];
  return list?.find((it) => it.key === String(key))?.label ?? String(key);
}

/** 만남 한 건을 짧은 말로: "거절 · 바쁨", "들어줌 · 관심 보임" */
export function encounterLabel(catalog, e) {
  if (e.kind === 'refuse') return `거절 · ${labelOf(catalog, 'refuse', e.reason ?? 'pass')}`;
  return `들어줌 · ${labelOf(catalog, 'response', e.response ?? 'listened')}`;
}
