/* pages/approvals.js — one inbox for every request waiting on the signed-in approver, with review, bulk decisions and history. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const U = window.AttUtil;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
const TABS = [['all', 'All'], ['lv', 'Leave'], ['cr', 'Corrections'], ['ot', 'Overtime'], ['co', 'Comp-off'], ['wfh', 'Work from home'], ['onduty', 'On duty'], ['permission', 'Short leave'], ['swap', 'Shift swaps']];
let tab = 'all';
const sel = new Set();

const subKind = it => (it.kind === 'rq' ? it.ref.kind : it.kind);
const needsFinal = it => !!(it.dec && it.dec.status === 'pending2');
const canFinal = () => Kit.has('approve.final');
const keyOf = it => it.uid + '|' + it.key;
const swapItems = () => (Kit.has('roster.manage') ? (D().swaps || []).filter(s => s.status === 'accepted').map(s => ({
  kind: 'swap', uid: s.from, key: 'sw_' + s.id, name: Kit.nameOf(s.from), label: 'Shift swap',
  detail: `${Kit.dlong(s.date)} \u00b7 with ${Kit.nameOf(s.to)}`, reason: s.note || '', at: s.created, ref: s
})) : []);
const allApprovalItems = () => Kit.pendingItems().concat(swapItems());
const visibleItems = all => all.filter(it => tab === 'all' || subKind(it) === tab);

function render(d) {
  const pane = document.getElementById('p-approvals');
  const all = allApprovalItems(), items = visibleItems(all);
  [...sel].forEach(k => { if (!all.some(it => keyOf(it) === k)) sel.delete(k); });
  const count = k => all.filter(it => k === 'all' || subKind(it) === k).length;
  const selectable = items.filter(it => it.kind !== 'swap');
  const allChecked = selectable.length && selectable.every(it => sel.has(keyOf(it)));
  pane.innerHTML = `
    <div class="card"><div class="toolbar"><div><h2 style="margin:0">Approvals</h2><p style="margin:2px 0 0">${all.length ? `${all.length} request${all.length === 1 ? '' : 's'} waiting for you.` : 'Nothing is waiting for you.'}</p></div>
      <div class="btnrow" ${sel.size ? '' : 'hidden'}><b>${sel.size} selected</b><button type="button" class="pri sm" data-act="bulkYes">Approve selected</button><button type="button" class="no sm" data-act="bulkNo">Reject selected</button></div></div>
      ${Kit.subtabs(TABS.map(t => [t[0], t[1], count(t[0])]), tab, 'tab')}
      ${Kit.table([
        { h: `<input type="checkbox" data-act="selAll" aria-label="Select all" ${allChecked ? 'checked' : ''}>`, cls: 'chk-col', l: 'Select', v: it => (it.kind === 'swap' ? '' : `<input type="checkbox" data-k="${esc(keyOf(it))}" aria-label="Select" ${sel.has(keyOf(it)) ? 'checked' : ''}>`) },
        { h: 'Person', v: it => Kit.personLink(it.uid) },
        { h: 'Request', v: it => `<span class="strong">${esc(it.label)}</span><div>${esc(it.detail)}</div>${it.reason ? `<div class="mute" style="font-size:12px">${esc(it.reason)}</div>` : ''}` },
        { h: 'Sent', v: it => esc(it.at ? Kit.when(it.at) : '\u2013') },
        { h: 'Step', v: it => (needsFinal(it) ? Kit.tag('Final approval', 't-warn') : Kit.tag('Awaiting you', 't-late')) },
        { h: '', v: it => `<button type="button" class="pri sm" data-act="review" data-arg="${esc(keyOf(it))}">Review</button>` },
      ], items, { empty: tab === 'all' ? 'You are all caught up.' : 'Nothing in this group.' })}
    </div>`;
  bind(pane);
}

const findItem = k => allApprovalItems().find(it => keyOf(it) === k);

/* ---------- the review dialog */
function extras(it, u, year) {
  const c = C(); let out = '';
  if (it.kind === 'lv') {
    const l = it.ref, t = c.ltOf(l.kind), b = c.balance(u.id, t, year, true), days = c.leaveDays(u.id, l, l.from, l.to);
    out += Kit.kv([['Working days', Kit.fmtD(days)], ['Balance after this request', b.unlimited ? 'Unlimited' : Kit.fmtD(b.left) + ' of ' + Kit.fmtD(b.ent + (b.carry || 0)) + ' left']]);
    if (!b.unlimited && b.left < 0) out += Kit.banner('Not enough balance for this request.', 'bad');
    if (l.cert) out += `<p><a href="/api/cert?u=${encodeURIComponent(u.id)}&id=${encodeURIComponent(l.id)}" target="_blank" rel="noopener">Open attachment: ${esc(l.cert.name)}</a></p>`;
    const clash = Kit.scopeUsers().filter(x => x.id !== u.id && (x.dept === u.dept || (x.manager && x.manager === u.manager)) && c.leavesOf(x.id).some(y => y.from <= l.to && y.to >= l.from && ['approved', 'pending'].includes(c.lvStatus(x.id, y))));
    out += clash.length ? Kit.banner(`<b>Team clash:</b> ${clash.map(x => esc(x.name)).join(', ')} ${clash.length === 1 ? 'is' : 'are'} also away on some of these dates.`) : '<p class="note">No one else in the team is away on these dates.</p>';
  }
  if (it.kind === 'cr') {
    const r = (c.recs(u.id) || {})[it.ref.date];
    const kindLbl = { missed_in: 'Missed clock-in', missed_out: 'Missed clock-out', status: 'Attendance status', time: 'Incorrect time' }[it.ref.kind || 'time'] || 'Incorrect time';
    out += Kit.kv([['Correction type', kindLbl], ['Recorded now', r && r.in ? c.hmOf(r.in, u.id) + ' \u2013 ' + (r.out ? c.hmOf(r.out, u.id) : 'no clock-out') : 'No record'], ['Requested', it.ref.in + ' \u2013 ' + (it.ref.out || 'no clock-out')]]) + '<p class="note">The original record is kept in its history when you approve.</p>';
    if (it.ref.cert) out += `<p><a href="/api/cert?u=${encodeURIComponent(u.id)}&id=${encodeURIComponent(it.ref.id)}" target="_blank" rel="noopener">Open attachment: ${esc(it.ref.cert.name)}</a></p>`;
  }
  if (it.kind === 'ot' || it.kind === 'co') out += Kit.kv([['Clocked', c.hmOf(it.ref.in, u.id) + ' \u2013 ' + (it.ref.out ? c.hmOf(it.ref.out, u.id) : '')], ['Worked', Kit.fmtH(c.hoursOf(it.ref, u.id)) + ' h']]);
  return out;
}
function reviewHtml(it) {
  const c = C(), u = D().users[it.uid], year = (it.ref.from || it.ref.date || Kit.today()).slice(0, 4), parts = [];
  parts.push(`<div class="grid2"><div><h3>Employee</h3>${Kit.kv([['Name', u.name], ['Employee ID', u.empId || ''], ['Department', u.dept || ''], ['Title', u.title || ''], ['Manager', u.manager ? Kit.nameOf(u.manager) : ''], ['Location', u.region || ''], ['Shift', c.shiftLabel(u.id, Kit.today())]])}</div>
    <div><h3>Request</h3>${Kit.kv([['Type', it.label], ['Details', it.detail], ['Reason', it.reason || ''], ['Sent', it.at ? Kit.when(it.at) : '']])}${extras(it, u, year)}</div></div>`);
  if (it.dec && it.dec.chain && it.dec.chain.length) parts.push(`<h3>Approval history</h3>${Kit.table([{ h: 'When', v: x => esc(Kit.when(x.at)) }, { h: 'By', v: x => esc(Kit.nameOf(x.by)) }, { h: 'Decision', v: x => Kit.statusTag(x.status) }, { h: 'Comment', v: x => esc(x.comment || '') }], it.dec.chain)}`);
  const m = c.personRange(u.id, U.kAdd(Kit.today(), -30), Kit.today());
  parts.push(`<h3>Attendance, last 30 days</h3><div class="stats"><div class="tile"><b>${m.present}</b><span>Present</span></div><div class="tile"><b>${m.late}</b><span>Late</span></div><div class="tile"><b>${m.absent}</b><span>Absent</span></div><div class="tile"><b>${Kit.fmtD(m.leave)}</b><span>Leave days</span></div><div class="tile"><b>${m.missed}</b><span>Missed clock-outs</span></div></div>${m.flags.length ? `<p class="note">${esc(m.flags.join(', '))}</p>` : ''}`);
  const past = c.leavesOf(u.id).filter(l => ['approved', 'rejected', 'withdrawn'].includes(c.lvStatus(u.id, l))).sort((a, b) => b.from.localeCompare(a.from)).slice(0, 5);
  if (past.length) parts.push(`<h3>Recent leave decisions</h3>${Kit.table([{ h: 'Leave', v: l => esc(l.kind) }, { h: 'Dates', v: l => esc(l.from === l.to ? Kit.dlong(l.from) : Kit.dshort(l.from) + ' \u2013 ' + Kit.dlong(l.to)) }, { h: 'Result', v: l => Kit.statusTag(c.lvStatus(u.id, l)) }, { h: 'By', v: l => { const dd = c.decOf(u.id, 'lv_' + l.id); return esc(dd && dd.by ? Kit.nameOf(dd.by) : ''); } }], past)}`);
  return parts.join('');
}
function openReview(k) {
  const it = findItem(k); if (!it) { Kit.toast('That request was already handled.', 'err'); return; }
  const blocked = needsFinal(it) && !canFinal(), reason = (D().settings || {}).rejectReason;
  Kit.modal(`${it.label} \u00b7 ${it.name}`, `${reviewHtml(it)}${blocked ? Kit.banner('This needs a final approval from someone with that right.') : ''}${Kit.textarea('comment', 'Comment' + (reason ? ' (required to reject)' : ' (optional)'), '')}
    <div class="btnrow"><button type="button" class="pri" id="rvYes" ${blocked ? 'disabled' : ''}>Approve</button><button type="button" class="no" id="rvNo">Reject</button></div>`,
  { wide: true, cancel: 'Close',
    onOpen: (dlg, form) => {
      const go = async status => {
        const comment = form.querySelector('[name=comment]').value.trim();
        const res = it.kind === 'swap'
          ? await Kit.act('swapDecide', { id: it.ref.id, status }, { msgId: 'kitMsg' })
          : await Kit.act('decide', { uid: it.uid, key: it.key, status, comment }, { msgId: 'kitMsg' });
        if (Kit.ok(res)) dlg.close();
      };
      form.querySelector('#rvYes').onclick = () => go('approved'); form.querySelector('#rvNo').onclick = () => go('rejected');
    } });
}

/* ---------- bulk decisions */
async function bulk(status) {
  const items = [...sel].map(k => { const [uid, key] = k.split('|'); return { uid, key }; }); if (!items.length) return;
  let comment = ''; const need = !!(D().settings || {}).rejectReason, n = items.length + ' request' + (items.length === 1 ? '' : 's');
  if (status === 'rejected') { comment = await Kit.ask('Reject ' + n, 'Reason' + (need ? '' : ' (optional)'), { required: need, submit: 'Reject' }); if (comment === null) return; }
  else if (!(await Kit.confirm('Approve ' + n, 'Approve all the selected requests?', 'Approve'))) return;
  const res = await Kit.act('decideBulk', { items, status, comment });
  if (Kit.ok(res) && res.data && res.data.failed && res.data.failed.length) UI.info('Some requests were not decided', `<ul>${res.data.failed.map(f => `<li>${esc(Kit.nameOf(f.uid))}: ${esc(f.error)}</li>`).join('')}</ul>`);
  sel.clear(); render(D());
}

function bind(pane) {
  if (pane.__b) return; pane.__b = true;
  pane.addEventListener('change', e => { const k = e.target.getAttribute && e.target.getAttribute('data-k'); if (k) { if (e.target.checked) sel.add(k); else sel.delete(k); render(D()); } });
  UI.actions(pane, {
    tab: t => { tab = t; render(D()); },
    review: openReview,
    selAll: () => { const items = visibleItems(allApprovalItems()).filter(it => it.kind !== 'swap'), every = items.every(it => sel.has(keyOf(it))); items.forEach(it => { if (every) sel.delete(keyOf(it)); else sel.add(keyOf(it)); }); render(D()); },
    bulkYes: () => bulk('approved'), bulkNo: () => bulk('rejected'),
  });
}

window.Pages = window.Pages || {};
window.Pages.openApprovalReview = openReview;
App.registerRoute('approvals', { render: d => d && d.auth && render(d) });
