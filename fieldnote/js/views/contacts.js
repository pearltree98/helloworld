// 재연락: 재연락 가능 거절에서 동의를 받고 남긴 고객 연락처. 목록·상세(전화·문자, 상태, 연락 기록, 보관 기간, 삭제)
import { h, icon, section, chips, toast, confirmSheet, openSheet, empty, fmtDate, fmtDay, hhmm } from '../ui.js';
import { allContacts, getContact, putContact } from '../db.js';
import { state } from '../state.js';
import { STATUSES, FOLLOWUP_KINDS, LIKELIHOOD, labelOf } from '../catalog.js';
import { retentionCheck, daysLeft, formatPhone, normalizePhone, addMonths, dayKey, dueContacts } from '../stats.js';
import { deleteContact, CONSENT_TEXT } from '../actions.js';
import { sensitiveInNote } from './callback.js';

let filter = null;
const L = (dim, key) => labelOf(state.catalog, dim, key);
const statusBadge = (s) => h(`span.badge.st-${s ?? 'todo'}`, L('status', s ?? 'todo'));
const likelihoodTag = (k) => h(`span.tag.lk-${k ?? 'mid'}`, `가능성 ${L('likelihood', k ?? 'mid')}`);

function contactRow(c) {
  const sub = [c.shop, c.industry ? L('industry', c.industry) : null, c.callbackDate ? `${fmtDay(c.callbackDate)} 연락` : `${fmtDay(dayKey(c.createdAt))} 방문`].filter(Boolean).join(' · ');
  return h(
    'li.row',
    { onclick: () => (location.hash = `#/contact/${c.id}`), role: 'link', tabindex: '0', onkeydown: (e) => e.key === 'Enter' && (location.hash = `#/contact/${c.id}`) },
    h('div.row-main', h('div.row-title', c.name, ' ', likelihoodTag(c.likelihood)), h('div.row-sub', sub)),
    statusBadge(c.status),
    icon('chevron', 18),
  );
}

export async function contactsList() {
  const list = await allContacts();
  const { expired, soon } = retentionCheck(list);
  const due = dueContacts(list);
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const mount = h('div');

  const draw = () => {
    const rows = filter ? list.filter((c) => (c.status ?? 'todo') === filter) : list;
    mount.replaceChildren(
      rows.length
        ? h('section.section', { style: { padding: '4px 20px' } }, h('ul.list', rows.map(contactRow)))
        : h('section.section', empty(list.length ? '이 상태의 연락처가 없습니다.' : '‘재연락 가능’으로 기록한 고객이 여기에 모입니다. 연락처는 고객이 동의한 경우에만 저장됩니다.')),
    );
  };
  draw();

  const counts = Object.fromEntries(STATUSES.map((s) => [s.key, list.filter((c) => (c.status ?? 'todo') === s.key).length]));
  const node = h(
    'div.page.page-narrow',
    expired.length
      ? h(
          'div.notice.bad',
          icon('alert', 18),
          h('div.grow', h('strong', `보관 기간이 지난 연락처 ${expired.length}건`), ' — 약속한 기간이 지났으니 지우거나, 다시 동의를 받아 연장해 주세요.'),
          h(
            'button.btn.btn-ghost.btn-sm',
            {
              type: 'button',
              onclick: async () => {
                if (!(await confirmSheet({ title: `${expired.length}건을 지울까요?`, body: expired.map((c) => c.name).join(', '), ok: '지우기', danger: true }))) return;
                for (const c of expired) await deleteContact(c.id);
                toast('지웠습니다');
                rerender();
              },
            },
            '지우기',
          ),
        )
      : null,
    soon.length ? h('div.notice', icon('clock', 18), h('div.grow', `한 달 안에 보관 기간이 끝나는 연락처가 ${soon.length}건 있습니다.`)) : null,
    due.length ? section(`오늘 연락할 고객 ${due.length}명`, { desc: '고객이 말한 ‘다시 연락할 날’이 오늘이거나 지났습니다.' }, h('ul.list', due.map(contactRow))) : null,
    h(
      'div',
      { style: { marginTop: '10px' } },
      chips(STATUSES.map((s) => ({ key: s.key, label: `${s.label} ${counts[s.key]}` })), { value: filter, name: '상태로 거르기', onChange: (k) => { filter = k; draw(); } }),
    ),
    mount,
  );
  return { title: `재연락 ${list.length}명`, node };
}

export async function contactDetail(id) {
  const c = await getContact(id);
  if (!c) return { title: '연락처 없음', back: '#/contacts', node: h('div.page', h('div.notice', '이 연락처는 지워졌거나 없습니다.')) };
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const save = async (patch, msg) => {
    Object.assign(c, patch);
    await putContact(c);
    if (msg) toast(msg);
    rerender();
  };
  const left = daysLeft(c);

  let kind = 'call';
  const logMemo = h('input.input', { type: 'text', maxLength: 100, placeholder: '예: 통화함, 다음 달 초에 다시', 'aria-label': '연락 메모' });
  const addLog = h(
    'div',
    chips(FOLLOWUP_KINDS, { value: kind, name: '연락 방법', onChange: (k) => (kind = k ?? kind) }),
    h('div', { style: { marginTop: '8px' } }, logMemo),
    h(
      'button.btn.btn-primary.btn-sm',
      {
        type: 'button',
        style: { marginTop: '10px' },
        onclick: () => {
          if (sensitiveInNote(logMemo.value).length) return toast('주민번호·카드번호 같은 내용은 적을 수 없습니다', 'bad');
          save(
            {
              followups: [...(c.followups ?? []), { at: new Date().toISOString(), kind, memo: logMemo.value.trim() || null }],
              status: (c.status ?? 'todo') === 'todo' ? 'contacted' : c.status,
            },
            '연락 기록을 남겼습니다',
          );
        },
      },
      '오늘 연락함으로 기록',
    ),
  );

  const when = h('input.input', { type: 'date', value: c.callbackDate ?? '', 'aria-label': '다시 연락할 날', style: { maxWidth: '200px' } });
  when.addEventListener('change', () => save({ callbackDate: when.value || null }, when.value ? `${fmtDay(when.value)}에 연락하기로 했습니다` : '연락할 날을 지웠습니다'));
  const noteInput = h('textarea.textarea', { maxLength: 200, rows: 2, value: c.note ?? '', 'aria-label': '메모' });

  const node = h(
    'div.page.page-narrow',
    section(
      c.name,
      { action: statusBadge(c.status) },
      h('div.contact-line', h('span.contact-phone', formatPhone(c.phone)), c.shop ? h('span.muted', c.shop) : null, c.industry ? h('span.muted', L('industry', c.industry)) : null),
      h('div.btn-row', h('a.btn.btn-primary', { href: `tel:${c.phone}`, style: { flex: 1 } }, '전화'), h('a.btn.btn-ghost', { href: `sms:${c.phone}`, style: { flex: 1 } }, '문자')),
    ),
    section(
      '재연락',
      h('div.field', h('div.field-label', '진행 상태'), chips(STATUSES, { value: c.status ?? 'todo', name: '진행 상태', onChange: (k) => k && save({ status: k }, `‘${L('status', k)}’(으)로 바꿨습니다`) })),
      h('div.field', h('div.field-label', '다시 연락해 볼 가능성'), chips(LIKELIHOOD, { value: c.likelihood ?? 'mid', name: '가능성', onChange: (k) => k && save({ likelihood: k }) })),
      h('div.field', h('div.field-label', '다시 연락할 날'), when),
      h('div.field', h('div.field-label', '메모'), noteInput, h('button.btn.btn-ghost.btn-sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => (sensitiveInNote(noteInput.value).length ? toast('주민번호·카드번호 같은 내용은 적을 수 없습니다', 'bad') : save({ note: noteInput.value.trim() || null }, '메모를 저장했습니다')) }, '메모 저장')),
    ),
    section(
      '연락 기록',
      c.followups?.length
        ? h(
            'ul.timeline',
            [...c.followups].reverse().map((f) => h('li', h('span.tl-dot', { style: { background: 'var(--brand)' } }), h('div.tl-head', h('span.tl-date', `${fmtDay(dayKey(f.at))} ${hhmm(f.at)}`), h('span.tag', L('followup', f.kind))), f.memo ? h('div.tl-body', f.memo) : null)),
          )
        : h('p.small.muted', '아직 다시 연락한 기록이 없습니다.'),
      addLog,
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
              save({ consentAt: now, retainUntil: addMonths(now, months) }, '보관 기간을 연장했습니다');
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
              const p = h('input.input', { type: 'tel', value: formatPhone(c.phone), maxLength: 16, 'aria-label': '전화번호' });
              const s = h('input.input', { type: 'text', value: c.shop ?? '', maxLength: 30, 'aria-label': '상호' });
              const err = h('p.hint.bad');
              const close = openSheet(
                '연락처 고치기',
                h('div.field', h('div.field-label', '성함(호칭)'), n),
                h('div.field', h('div.field-label', '전화번호'), p),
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
                        const ph = normalizePhone(p.value);
                        if (!n.value.trim()) return void (err.textContent = '성함이나 호칭을 적어 주세요.');
                        if (!ph) return void (err.textContent = '전화번호 형식이 맞지 않습니다.');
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
          '연락처 고치기',
        ),
      ),
    ),
    h(
      'button.btn.btn-ghost.btn-block',
      {
        type: 'button',
        style: { marginTop: '12px', color: 'var(--bad-text)' },
        onclick: async () => {
          if (!(await confirmSheet({ title: `${c.name} 연락처를 지울까요?`, body: '고객이 원하시면 바로 지워야 합니다. 거절 1회 기록(통계)은 남습니다.', ok: '지우기', danger: true }))) return;
          await deleteContact(c.id);
          toast('연락처를 지웠습니다');
          location.hash = '#/contacts';
        },
      },
      icon('trash', 18),
      '연락처 삭제(고객 요청 시)',
    ),
  );
  return { title: '재연락', back: '#/contacts', node };
}
