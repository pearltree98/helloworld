// 후속 연락처: 목록, 상세(전화·문자, 진행 상태, 연락 기록, 보관 기간, 삭제), 직접 추가
import { h, icon, section, chips, toast, confirmSheet, openSheet, empty, fmtDate, fmtDay, hhmm } from '../ui.js';
import { allContacts, getContact, putContact } from '../db.js';
import { state } from '../state.js';
import { STATUSES, FOLLOWUP_KINDS, labelOf } from '../catalog.js';
import { retentionCheck, daysLeft, formatPhone, normalizePhone, addMonths, dayKey } from '../stats.js';
import { createContact, deleteContact, CONSENT_TEXT, NOTE_CONSENT_TEXT } from '../actions.js';

let filter = null;

const statusBadge = (s) => h(`span.badge.st-${s ?? 'todo'}`, labelOf(state.catalog, 'status', s ?? 'todo'));

export async function contactsList() {
  const list = await allContacts();
  const { expired, soon } = retentionCheck(list);
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const mount = h('div');

  const draw = () => {
    const rows = filter ? list.filter((c) => (c.status ?? 'todo') === filter) : list;
    mount.replaceChildren(
      rows.length
        ? h(
            'section.section',
            { style: { padding: '4px 20px' } },
            h(
              'ul.list',
              rows.map((c) =>
                h(
                  'li.row',
                  { onclick: () => (location.hash = `#/contact/${c.id}`), role: 'link', tabindex: '0', onkeydown: (e) => e.key === 'Enter' && (location.hash = `#/contact/${c.id}`) },
                  h(
                    'div.row-main',
                    h('div.row-title', c.name),
                    h('div.row-sub', [c.region, `${fmtDay(dayKey(c.createdAt))} 만남`, c.followups?.length ? `연락 ${c.followups.length}회` : null].filter(Boolean).join(' · ')),
                  ),
                  statusBadge(c.status),
                  icon('chevron', 18),
                ),
              ),
            ),
          )
        : h('section.section', empty(list.length ? '이 상태의 연락처가 없습니다.' : '후속 연락을 원하신 분이 생기면 여기에 모입니다. 연락처는 본인이 동의한 경우에만 기록됩니다.')),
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
    h(
      'div',
      { style: { marginTop: '6px' } },
      chips(
        STATUSES.map((s) => ({ key: s.key, label: `${s.label} ${counts[s.key]}` })),
        { value: filter, name: '상태로 거르기', onChange: (k) => { filter = k; draw(); } },
      ),
    ),
    mount,
    h('button.btn.btn-ghost.btn-block', { type: 'button', style: { marginTop: '12px' }, onclick: () => openAddContact(rerender) }, icon('plus', 18), '연락처 직접 추가(동의 받은 경우)'),
  );
  return { title: `후속 연락 ${list.length}명`, node };
}

/** 길에서 기록하지 못했거나 나중에 연락처를 받은 경우 */
function openAddContact(done) {
  let consent = false;
  let noteConsent = false;
  const name = h('input.input', { type: 'text', maxLength: 20, placeholder: '성함', 'aria-label': '성함' });
  const phone = h('input.input', { type: 'tel', maxLength: 16, placeholder: '010-0000-0000', 'aria-label': '전화번호' });
  const region = h('input.input', { type: 'text', maxLength: 30, placeholder: '예: 구로구 개봉동', 'aria-label': '사시는 지역' });
  const note = h('textarea.textarea', { maxLength: 300, rows: 3, 'aria-label': '연락처 메모', hidden: true });
  const err = h('p.hint.bad');
  const fields = h('div', { hidden: true }, h('div.field', h('div.field-label', '성함'), name), h('div.field', h('div.field-label', '전화번호'), phone), h('div.field', h('div.field-label', '사시는 지역'), region));
  const cb = (label, required, on) => {
    const i = h('input', { type: 'checkbox' });
    i.addEventListener('change', () => on(i.checked));
    return h('label.check', i, h('span', h(required ? 'b' : 'b.opt', required ? '(필수) ' : '(선택) '), label));
  };
  const close = openSheet(
    '연락처 직접 추가',
    h('div.consent', h('p.consent-title', '이렇게 안내하고 동의를 받으세요'), h('blockquote', `“${CONSENT_TEXT} 보관 기간은 ${state.settings.retentionMonths ?? 12}개월입니다.”`), cb('위 내용을 안내했고, 본인이 직접 동의했습니다.', true, (v) => { consent = v; fields.hidden = !v; })),
    fields,
    cb(NOTE_CONSENT_TEXT, false, (v) => { noteConsent = v; note.hidden = !v; }),
    note,
    err,
    h(
      'div.sheet-actions',
      h('button.btn.btn-ghost', { type: 'button', onclick: () => close() }, '취소'),
      h(
        'button.btn.btn-primary',
        {
          type: 'button',
          onclick: async () => {
            if (!consent) return void (err.textContent = '먼저 동의를 받고 체크해 주세요.');
            if (!name.value.trim()) return void (err.textContent = '성함을 적어 주세요.');
            const p = normalizePhone(phone.value);
            if (!p) return void (err.textContent = '전화번호 형식이 맞지 않습니다. 예: 010-1234-5678');
            const c = await createContact({ name: name.value, phone: p, region: region.value, noteConsent, note: note.value }, null);
            close();
            toast('연락처를 추가했습니다');
            location.hash = `#/contact/${c.id}`;
            done?.();
          },
        },
        '저장',
      ),
    ),
  );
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

  // 연락 기록 추가
  let kind = 'call';
  const logMemo = h('input.input', { type: 'text', maxLength: 100, placeholder: '예: 통화함, 다음 주일 예배 안내', 'aria-label': '연락 메모' });
  const addLog = h(
    'div',
    chips(FOLLOWUP_KINDS, { value: kind, name: '연락 방법', onChange: (k) => (kind = k ?? kind) }),
    c.noteConsent ? h('div', { style: { marginTop: '8px' } }, logMemo) : h('p.hint', '대화 메모 동의를 받지 않아 연락한 날짜와 방법만 남깁니다.'),
    h(
      'button.btn.btn-primary.btn-sm',
      {
        type: 'button',
        style: { marginTop: '10px' },
        onclick: () =>
          save(
            {
              followups: [...(c.followups ?? []), { at: new Date().toISOString(), kind, memo: c.noteConsent ? logMemo.value.trim() || null : null }],
              status: (c.status ?? 'todo') === 'todo' ? 'contacted' : c.status,
            },
            '연락 기록을 남겼습니다',
          ),
      },
      '오늘 연락함으로 기록',
    ),
  );

  const talk = c.talk
    ? h(
        'dl.kv',
        h('dt', '반응'), h('dd', labelOf(state.catalog, 'response', c.talk.response)),
        h('dt', '마음의 걸림'), h('dd', c.talk.barriers?.length ? c.talk.barriers.map((b) => labelOf(state.catalog, 'barrier', b)).join(', ') : '—'),
      )
    : null;

  const noteInput = h('textarea.textarea', { maxLength: 300, rows: 3, value: c.note ?? '', 'aria-label': '연락처 메모' });

  const node = h(
    'div.page.page-narrow',
    section(
      c.name,
      { action: statusBadge(c.status) },
      h('div.contact-line', h('span.contact-phone', formatPhone(c.phone)), c.region ? h('span.muted', c.region) : null),
      h(
        'div.btn-row',
        h('a.btn.btn-primary', { href: `tel:${c.phone}`, style: { flex: 1 } }, '전화'),
        h('a.btn.btn-ghost', { href: `sms:${c.phone}`, style: { flex: 1 } }, '문자'),
      ),
    ),
    section('진행 상태', chips(STATUSES, { value: c.status ?? 'todo', name: '진행 상태', onChange: (k) => k && save({ status: k }, `‘${labelOf(state.catalog, 'status', k)}’로 바꿨습니다`) })),
    section(
      '연락 기록',
      c.followups?.length
        ? h(
            'ul.timeline',
            [...c.followups].reverse().map((f) => h('li', h('span.tl-dot', { style: { background: 'var(--brand)' } }), h('div.tl-head', h('span.tl-date', `${fmtDay(dayKey(f.at))} ${hhmm(f.at)}`), h('span.tag', labelOf(state.catalog, 'followup', f.kind))), f.memo ? h('div.tl-body', f.memo) : null)),
          )
        : h('p.small.muted', '아직 연락한 기록이 없습니다.'),
      addLog,
    ),
    c.noteConsent
      ? section(
          '나눈 이야기',
          { desc: '본인이 동의해 연락처와 함께 남긴 내용입니다.' },
          talk,
          noteInput,
          h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => save({ note: noteInput.value.trim() || null }, '메모를 저장했습니다') }, '메모 저장'),
        )
      : null,
    section(
      '동의와 보관',
      h(
        'dl.kv',
        h('dt', '동의한 때'), h('dd', fmtDate(c.consentAt, { withYear: true })),
        h('dt', '보관 기한'), h('dd', `${fmtDate(c.retainUntil, { withYear: true, withTime: false })} (${left > 0 ? `${left}일 남음` : '기간 지남'})`),
        h('dt', '대화 메모'), h('dd', c.noteConsent ? '동의함' : '동의 안 함(이름과 신앙 이야기를 묶지 않음)'),
      ),
      h(
        'div.btn-row',
        h(
          'button.btn.btn-ghost.btn-sm',
          {
            type: 'button',
            onclick: async () => {
              const months = state.settings.retentionMonths ?? 12;
              if (!(await confirmSheet({ title: '다시 동의를 받으셨나요?', body: `오늘부터 ${months}개월 더 보관합니다. 본인에게 다시 안내하고 동의를 받은 경우에만 연장하세요.`, ok: '동의 받음 · 연장' }))) return;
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
              const r = h('input.input', { type: 'text', value: c.region ?? '', maxLength: 30, 'aria-label': '사시는 지역' });
              const err = h('p.hint.bad');
              const close = openSheet(
                '연락처 고치기',
                h('div.field', h('div.field-label', '성함'), n),
                h('div.field', h('div.field-label', '전화번호'), p),
                h('div.field', h('div.field-label', '사시는 지역'), r),
                err,
                h(
                  'div.sheet-actions',
                  h('button.btn.btn-ghost', { type: 'button', onclick: () => close() }, '취소'),
                  h(
                    'button.btn.btn-primary',
                    {
                      type: 'button',
                      onclick: async () => {
                        const ph = normalizePhone(p.value);
                        if (!n.value.trim()) return void (err.textContent = '성함을 적어 주세요.');
                        if (!ph) return void (err.textContent = '전화번호 형식이 맞지 않습니다.');
                        close();
                        save({ name: n.value.trim(), phone: ph, region: r.value.trim() || null }, '고쳤습니다');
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
          if (!(await confirmSheet({ title: `${c.name} 님의 연락처를 지울까요?`, body: '본인이 원하시면 바로 지워 드려야 합니다. 이름 없는 만남 통계는 남습니다.', ok: '지우기', danger: true }))) return;
          await deleteContact(c.id);
          toast('연락처를 지웠습니다');
          location.hash = '#/contacts';
        },
      },
      icon('trash', 18),
      '연락처 삭제(본인 요청 시)',
    ),
  );
  return { title: '후속 연락', back: '#/contacts', node };
}

