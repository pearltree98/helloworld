// 후속: 동의를 받고 남긴 고객 사례. 할 일(해 드릴 것)과 날짜로 묶어 보고, 한 사람씩 자세히 본다.
import { h, icon, section, chips, toast, confirmSheet, openSheet, empty, fmtDate, fmtDay, hhmm } from '../ui.js';
import { allContacts, getContact, putContact } from '../db.js';
import { state } from '../state.js';
import { STATUSES, FOLLOWUP_KINDS, LIKELIHOOD, CARD_COMPANIES, SPEND_RANGES, labelOf, segmentLabel } from '../catalog.js';
import { retentionCheck, daysLeft, formatPhone, normalizePhone, addMonths, dayKey, followupGroups } from '../stats.js';
import { deleteContact, CONSENT_TEXT } from '../actions.js';
import { sensitiveInNote, nextDatePicker } from './callback.js';
import { loadLeaflet, baseMap } from '../maplib.js';

const L = (dim, key) => labelOf(state.catalog, dim, key);
const statusBadge = (s) => h(`span.badge.st-${s ?? 'todo'}`, L('status', s ?? 'todo'));
const likelihoodTag = (k) => h(`span.tag.lk-${k ?? 'mid'}`, `가능성 ${L('likelihood', k ?? 'mid')}`);

function relDay(key) {
  const today = dayKey(new Date());
  if (key === today) return '오늘';
  const diff = Math.round((new Date(`${key}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
  if (diff === 1) return '내일';
  if (diff < 0) return `${-diff}일 지남`;
  if (diff < 7) return `${diff}일 후`;
  return fmtDay(key);
}

function contactRow(c) {
  const when = c.callbackDate ? `${relDay(c.callbackDate)} ${L('followup', c.nextMethod ?? 'visit')}` : null;
  const where = [segmentLabel(c), c.shop, c.industry ? L('industry', c.industry) : null, c.area].filter(Boolean).join(' · ');
  return h(
    'li.row',
    { onclick: () => (location.hash = `#/contact/${c.id}`), role: 'link', tabindex: '0', onkeydown: (e) => e.key === 'Enter' && (location.hash = `#/contact/${c.id}`) },
    h(
      'div.row-main',
      h('div.row-title', c.name, ' ', likelihoodTag(c.likelihood)),
      c.todo ? h('div.row-todo', c.todo) : null,
      h('div.row-sub', [when, where].filter(Boolean).join(' · ') || `${fmtDay(dayKey(c.createdAt))} 만남`),
    ),
    statusBadge(c.status),
    icon('chevron', 18),
  );
}

export async function contactsList() {
  const list = await allContacts();
  const { expired, soon } = retentionCheck(list);
  const g = followupGroups(list);
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const group = (title, rows, desc) => (rows.length ? section(`${title} ${rows.length}`, desc ? { desc } : {}, h('ul.list', rows.map(contactRow))) : null);

  const node = h(
    'div.page.page-narrow',
    expired.length
      ? h(
          'div.notice.bad',
          icon('alert', 18),
          h('div.grow', h('strong', `보관 기간이 지난 고객 ${expired.length}명`), ' — 약속한 기간이 지났으니 지우거나, 다시 동의를 받아 연장해 주세요.'),
          h(
            'button.btn.btn-ghost.btn-sm',
            {
              type: 'button',
              onclick: async () => {
                if (!(await confirmSheet({ title: `${expired.length}명을 지울까요?`, body: expired.map((c) => c.name).join(', '), ok: '지우기', danger: true }))) return;
                for (const c of expired) await deleteContact(c.id);
                toast('지웠습니다');
                rerender();
              },
            },
            '지우기',
          ),
        )
      : null,
    soon.length ? h('div.notice', icon('clock', 18), h('div.grow', `한 달 안에 보관 기간이 끝나는 고객이 ${soon.length}명 있습니다.`)) : null,
    list.length
      ? [
          group('오늘 할 일', g.due, '날짜가 오늘이거나 지났습니다.'),
          group('이번 주', g.week),
          group('그 뒤', g.later),
          group('날짜 미정', g.none),
          group('끝난 고객(신청함·중단)', g.done),
        ]
      : h('section.section', empty('상담했거나 재연락할 고객을 ‘후속 고객’ 버튼으로 기록하면 여기에 할 일과 날짜별로 모입니다. 고객 정보는 고객이 동의한 경우에만 저장됩니다.')),
  );
  return { title: `후속 고객 ${list.length}명`, node };
}

/** 할 일을 마쳤을 때: 무엇을 했는지 기록하고 다음 할 일·날짜를 정한다 */
function openDoneSheet(c, save) {
  let kind = c.nextMethod ?? 'visit';
  let status = (c.status ?? 'todo') === 'todo' ? 'contacted' : c.status;
  let next = '';
  const memo = h('input.input', { type: 'text', maxLength: 120, placeholder: '예: 비교표 드림. 다음 달 만기 때 바꾸겠다고 하심', 'aria-label': '한 일' });
  const todo = h('input.input', { type: 'text', maxLength: 80, value: '', placeholder: '다음에 해 드릴 것(없으면 비움)', 'aria-label': '다음 할 일' });
  const close = openSheet(
    '후속 완료 기록',
    c.todo ? h('p.hint', { style: { marginTop: 0 } }, `할 일: ${c.todo}`) : null,
    h('div.field', h('div.field-label', '어떻게'), chips(FOLLOWUP_KINDS, { value: kind, name: '방법', onChange: (k) => (kind = k ?? kind) })),
    h('div.field', h('div.field-label', '한 일·고객 반응'), memo),
    h('div.field', h('div.field-label', '진행 상태'), chips(STATUSES, { value: status, name: '진행 상태', onChange: (k) => (status = k ?? status) })),
    h('div.field', h('div.field-label', '다음 할 일'), todo),
    h('div.field', h('div.field-label', '다음 날짜', h('span.opt', '선택')), nextDatePicker({ onChange: (v) => (next = v) })),
    h(
      'div.sheet-actions',
      h('button.btn.btn-ghost', { type: 'button', onclick: () => close() }, '취소'),
      h(
        'button.btn.btn-primary',
        {
          type: 'button',
          onclick: () => {
            if (sensitiveInNote(`${memo.value} ${todo.value}`).length) return toast('주민번호·카드번호 같은 내용은 적을 수 없습니다', 'bad');
            close();
            save(
              {
                followups: [...(c.followups ?? []), { at: new Date().toISOString(), kind, memo: memo.value.trim() || null, todo: c.todo ?? null }],
                status,
                todo: todo.value.trim() || null,
                callbackDate: next || null,
                nextMethod: kind,
              },
              '후속 기록을 남겼습니다',
            );
          },
        },
        '저장',
      ),
    ),
  );
}

export async function contactDetail(id) {
  const c = await getContact(id);
  if (!c) return { title: '고객 없음', back: '#/contacts', node: h('div.page', h('div.notice', '이 고객 기록은 지워졌거나 없습니다.')) };
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const save = async (patch, msg) => {
    Object.assign(c, patch);
    await putContact(c);
    if (msg) toast(msg);
    rerender();
  };
  const guardSave = (patch, msg, text) => (sensitiveInNote(text).length ? toast('주민번호·카드번호 같은 내용은 적을 수 없습니다', 'bad') : save(patch, msg));
  const left = daysLeft(c);
  let map;

  // 다음 할 일
  const todoInput = h('input.input', { type: 'text', maxLength: 80, value: c.todo ?? '', placeholder: '예: 제로카드와 혜택 비교해서 알려드리기', 'aria-label': '해 드릴 것' });
  const nextBox = section(
    '다음 할 일',
    { action: statusBadge(c.status) },
    h('div.next-card', h('div.next-when', c.callbackDate ? [...new Set([relDay(c.callbackDate), fmtDay(c.callbackDate)])].concat(L('followup', c.nextMethod ?? 'visit')).join(' · ') : '날짜 미정'), h('div.next-todo', c.todo ?? '해 드릴 것을 적어 두세요')),
    h('button.btn.btn-primary.btn-block', { type: 'button', onclick: () => openDoneSheet(c, save) }, '했어요 · 결과 기록'),
    h('div.field', h('div.field-label', '해 드릴 것 고치기'), todoInput, h('button.btn.btn-ghost.btn-sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => guardSave({ todo: todoInput.value.trim() || null }, '할 일을 고쳤습니다', todoInput.value) }, '저장')),
    h('div.field', h('div.field-label', '날짜 바꾸기'), chips(FOLLOWUP_KINDS, { value: c.nextMethod ?? 'visit', name: '방법', onChange: (k) => k && save({ nextMethod: k }) }), h('div', { style: { marginTop: '8px' } }, nextDatePicker({ value: c.callbackDate ?? '', onChange: (v) => save({ callbackDate: v || null }, v ? `${fmtDay(v)}로 정했습니다` : '날짜를 지웠습니다') }))),
  );

  // 상황과 카드
  const noteInput = h('textarea.textarea', { maxLength: 400, rows: 4, value: c.note ?? '', 'aria-label': '상황·대화' });
  const cardName = h('input.input', { type: 'text', maxLength: 30, value: c.cardName ?? '', placeholder: '예: 현대카드 ZERO', 'aria-label': '카드 이름' });
  const caseBox = section(
    '상황과 지금 쓰는 카드',
    h('div.field', h('div.field-label', '상황·대화'), noteInput, h('button.btn.btn-ghost.btn-sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => guardSave({ note: noteInput.value.trim() || null }, '저장했습니다', noteInput.value) }, '저장')),
    h('div.field', h('div.field-label', '카드사'), chips(CARD_COMPANIES, { value: c.cards ?? [], multiple: true, name: '카드사', onChange: (keys) => save({ cards: keys }) })),
    h('div.field', h('div.field-label', '카드 이름'), cardName, h('button.btn.btn-ghost.btn-sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => guardSave({ cardName: cardName.value.trim() || null }, '저장했습니다', cardName.value) }, '저장')),
    h('div.field', h('div.field-label', '한 달 사용액(대략)'), chips(SPEND_RANGES, { value: c.spend ?? null, name: '사용액', onChange: (k) => save({ spend: k }) })),
    h('div.field', h('div.field-label', '다시 연락해 볼 가능성'), chips(LIKELIHOOD, { value: c.likelihood ?? 'mid', name: '가능성', onChange: (k) => k && save({ likelihood: k }) })),
    h('div.field', h('div.field-label', '진행 상태'), chips(STATUSES, { value: c.status ?? 'todo', name: '진행 상태', onChange: (k) => k && save({ status: k }, `‘${L('status', k)}’(으)로 바꿨습니다`) })),
  );

  // 위치
  const placeInput = h('input.input', { type: 'text', maxLength: 40, value: c.placeDesc ?? '', placeholder: '예: 2층 안쪽, 엘리베이터 옆', 'aria-label': '자세한 위치' });
  const mapEl = h('div.map');
  const dest = encodeURIComponent(c.shop || c.name);
  const placeBox = section(
    '위치',
    h('p.small', [c.area, c.address && c.address !== c.area ? c.address : null].filter(Boolean).join(' · ') || (c.lat != null ? '좌표만 있음' : '위치 기록 없음')),
    c.lat != null ? h('div.map-wrap.map-sm', { style: { height: '200px' } }, mapEl) : null,
    c.lat != null
      ? h(
          'div.btn-row',
          h('a.btn.btn-ghost.btn-sm', { href: `https://map.kakao.com/link/to/${dest},${c.lat},${c.lng}`, target: '_blank', rel: 'noopener' }, '카카오맵 길찾기'),
          h('a.btn.btn-ghost.btn-sm', { href: `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`, target: '_blank', rel: 'noopener' }, '구글 지도'),
        )
      : null,
    h('div.field', h('div.field-label', '자세한 위치'), placeInput, h('button.btn.btn-ghost.btn-sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => guardSave({ placeDesc: placeInput.value.trim() || null }, '저장했습니다', placeInput.value) }, '저장')),
  );

  const node = h(
    'div.page.page-narrow',
    section(
      c.name,
      { action: likelihoodTag(c.likelihood) },
      h('div.contact-line', c.phone ? h('span.contact-phone', formatPhone(c.phone)) : h('span.muted', '전화번호 없음(방문 고객)'), c.shop ? h('span.muted', c.shop) : null, c.industry ? h('span.muted', L('industry', c.industry)) : null, segmentLabel(c) ? h('span.muted', segmentLabel(c)) : null),
      c.phone ? h('div.btn-row', h('a.btn.btn-primary', { href: `tel:${c.phone}`, style: { flex: 1 } }, '전화'), h('a.btn.btn-ghost', { href: `sms:${c.phone}`, style: { flex: 1 } }, '문자')) : null,
    ),
    nextBox,
    caseBox,
    placeBox,
    section(
      '지난 기록',
      h(
        'ul.timeline',
        [...(c.followups ?? [])].reverse().map((f) =>
          h('li', h('span.tl-dot', { style: { background: 'var(--brand)' } }), h('div.tl-head', h('span.tl-date', `${fmtDay(dayKey(f.at))} ${hhmm(f.at)}`), h('span.tag', L('followup', f.kind))), f.todo ? h('div.tl-body.muted', `할 일: ${f.todo}`) : null, f.memo ? h('div.tl-body', f.memo) : null),
        ),
        h('li', h('span.tl-dot', { style: { background: 'var(--ink-3)' } }), h('div.tl-head', h('span.tl-date', `${fmtDay(dayKey(c.createdAt))} ${hhmm(c.createdAt)}`), h('span.tag', '처음 만남'))),
      ),
    ),
    section(
      '동의와 보관',
      h(
        'dl.kv',
        h('dt', '동의한 때'), h('dd', fmtDate(c.consentAt, { withYear: true })),
        h('dt', '보관 기한'), h('dd', `${fmtDate(c.retainUntil, { withYear: true, withTime: false })} (${left > 0 ? `${left}일 남음` : '기간 지남'})`),
      ),
      h('p.small.muted', `안내한 문구: “${c.consentText ?? CONSENT_TEXT}”`),
      h(
        'div.btn-row',
        h(
          'button.btn.btn-ghost.btn-sm',
          {
            type: 'button',
            onclick: async () => {
              const months = state.settings.retentionMonths ?? 12;
              if (!(await confirmSheet({ title: '다시 동의를 받으셨나요?', body: `오늘부터 ${months}개월 더 보관합니다. 고객에게 다시 안내하고 동의를 받은 경우에만 연장하세요.`, ok: '동의 받음 · 연장' }))) return;
              const now = new Date().toISOString();
              save({ consentAt: now, retainUntil: addMonths(now, months), consentText: CONSENT_TEXT }, '보관 기간을 연장했습니다');
            },
          },
          '다시 동의받고 연장',
        ),
        h(
          'button.btn.btn-ghost.btn-sm',
          {
            type: 'button',
            onclick: () => {
              const n = h('input.input', { type: 'text', value: c.name, maxLength: 20, 'aria-label': '성함' });
              const p = h('input.input', { type: 'tel', value: c.phone ? formatPhone(c.phone) : '', maxLength: 16, placeholder: '선택', 'aria-label': '전화번호' });
              const s = h('input.input', { type: 'text', value: c.shop ?? '', maxLength: 30, 'aria-label': '상호' });
              const err = h('p.hint.bad');
              const close = openSheet(
                '고객 정보 고치기',
                h('div.field', h('div.field-label', '성함(호칭)'), n),
                h('div.field', h('div.field-label', '전화번호', h('span.opt', '선택')), p),
                h('div.field', h('div.field-label', '상호'), s),
                err,
                h(
                  'div.sheet-actions',
                  h('button.btn.btn-ghost', { type: 'button', onclick: () => close() }, '취소'),
                  h(
                    'button.btn.btn-primary',
                    {
                      type: 'button',
                      onclick: () => {
                        if (!n.value.trim()) return void (err.textContent = '성함이나 호칭을 적어 주세요.');
                        let ph = null;
                        if (p.value.trim()) {
                          ph = normalizePhone(p.value);
                          if (!ph) return void (err.textContent = '전화번호 형식이 맞지 않습니다.');
                        }
                        close();
                        save({ name: n.value.trim(), phone: ph, shop: s.value.trim() || null }, '고쳤습니다');
                      },
                    },
                    '저장',
                  ),
                ),
              );
            },
          },
          '고객 정보 고치기',
        ),
      ),
    ),
    h(
      'button.btn.btn-ghost.btn-block',
      {
        type: 'button',
        style: { marginTop: '12px', color: 'var(--bad-text)' },
        onclick: async () => {
          if (!(await confirmSheet({ title: `${c.name} 기록을 지울까요?`, body: '고객이 원하시면 바로 지워야 합니다. 이름 없는 만남 통계는 남습니다.', ok: '지우기', danger: true }))) return;
          await deleteContact(c.id);
          toast('고객 기록을 지웠습니다');
          location.hash = '#/contacts';
        },
      },
      icon('trash', 18),
      '고객 기록 삭제(고객 요청 시)',
    ),
  );

  return {
    title: '후속 고객',
    back: '#/contacts',
    node,
    async onMount() {
      if (c.lat == null) return;
      try {
        const Lf = await loadLeaflet();
        if (!mapEl.isConnected) return;
        map = baseMap(Lf, mapEl, { center: [c.lat, c.lng], zoom: 17 });
        Lf.circleMarker([c.lat, c.lng], { radius: 8, weight: 3, color: '#ffffff', fillColor: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(), fillOpacity: 1 }).addTo(map);
      } catch {
        mapEl.replaceChildren(h('div.map-fallback', '지도를 불러오지 못했습니다.'));
      }
    },
    onLeave() {
      map?.remove();
    },
  };
}
