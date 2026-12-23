/* pages/payroll.js — month-end attendance processing: checks, prepare, verify, finalize (lock), unlock and the payroll export. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const U = window.AttUtil;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
let month = '';
let checks = null; // {month, items, total, ended, signoff}
let signInfo = null; // manager sign-off info for the picked month {month, team, items, signed, ended, status}
let loading = false, signLoading = false;

const STEPS = [['open', 'Open', 'Employees and managers finish their records'], ['prepared', 'Prepared', 'HR reviews exceptions'], ['verified', 'Verified', 'HR confirms nothing is outstanding'], ['locked', 'Finalized', 'Locked, payroll export frozen']];
const per = () => (D().payroll || {})[month] || { status: 'open', history: [] };
const stepIndex = s => Math.max(0, STEPS.findIndex(x => x[0] === s));

async function loadChecks() {
  if (!Kit.has('payroll.prepare') || loading) return; loading = true;
  try { const res = await window.API.act('payrollCheck', { month }); if (res && res.data) { checks = res.data; render(D()); App.applyI18n(); } }
  catch (e) { checks = null; } finally { loading = false; }
}
async function loadSignoff() {
  if (!Kit.has('approve') || signLoading) return; signLoading = true;
  try { const res = await window.API.act('payrollSignoffInfo', { month }); if (res && res.data) { signInfo = res.data; render(D()); } }
  catch (e) { signInfo = null; } finally { signLoading = false; }
}
function signoffCard() {
  const so = checks && checks.month === month ? checks.signoff : null;
  if (!so) return '';
  if (!so.required) return `<div class="card"><h2>Manager sign-off</h2><p class="note" style="margin:0">Manager sign-off is not required for this month-end. Turn it on under Approval workflows if managers must confirm their team before HR verifies.</p></div>`;
  const rows = so.managers.map(m => `<div class="alert-row"><div><b>${esc(m.name)}</b><div class="note">${m.team} people</div></div>${m.signed ? Kit.tag('Signed ' + Kit.when(m.signed.at), 't-ok') : Kit.tag('Waiting', 't-warn')}</div>`).join('');
  return `<div class="card"><div class="sec-head"><h2>Manager sign-off</h2>${so.waiting ? Kit.tag(so.waiting + ' waiting', 't-warn') : Kit.tag('All signed', 't-ok')}</div>${so.managers.length ? rows : '<p class="note" style="margin:0">No managers have a team this month.</p>'}${so.waiting ? '<p class="note" style="margin:8px 0 0">The month cannot be verified until every manager has signed off their team.</p>' : ''}</div>`;
}
function mySignoffCard() {
  if (!Kit.has('approve') || !signInfo || signInfo.month !== month || !(signInfo.team || []).length) return '';
  const si = signInfo, locked = si.status === 'locked';
  const head = `<div class="sec-head"><h2>Your team sign-off — ${esc(Kit.monthName(month))}</h2>${si.signed ? Kit.tag('Signed ' + Kit.when(si.signed.at), 't-ok') : Kit.tag('Not signed', 't-warn')}</div>`;
  const items = (si.items || []).length ? `<div class="banner-inline bad" style="margin-bottom:10px">${si.items.length} thing${si.items.length === 1 ? '' : 's'} for your team still need attention: ${si.items.slice(0, 5).map(i => esc(i.type)).join(', ')}${si.items.length > 5 ? '…' : ''}. Clear them in Approvals and Exceptions first.</div>` : '<div class="banner-inline good">Nothing for your team is waiting.</div>';
  const btns = locked ? '<p class="note" style="margin:0">This month is finalized.</p>'
    : si.signed ? '<div class="btnrow"><button type="button" class="sec sm" data-act="signRevoke">Withdraw sign-off</button></div>'
    : `<div class="btnrow"><button type="button" class="pri sm" data-act="signOff" ${si.ended && !si.items.length ? '' : 'disabled'}>Sign off my team</button></div>${!si.ended ? '<p class="note" style="margin:6px 0 0">You can sign off once the month has ended.</p>' : ''}`;
  return `<div class="card">${head}<p class="note" style="margin:0 0 8px">Your team this month: ${si.team.length} ${si.team.length === 1 ? 'person' : 'people'} (${si.team.slice(0, 8).map(t => esc(t.name)).join(', ')}${si.team.length > 8 ? '…' : ''}). Signing confirms their attendance, leave and corrections are complete.</p>${items}${btns}</div>`;
}
function rowsOf() {
  const p = per();
  if (p.status === 'locked' && p.snapshot) return p.snapshot;
  const c = C(); return c.payrollIds(month).filter(id => D().users[id] && !D().users[id].erased).map(id => c.personMonth(id, month)).sort((a, b) => a.name.localeCompare(b.name));
}
const COLS = [['emp', 'Employee ID'], ['name', 'Employee'], ['dept', 'Department'], ['region', 'Location'], ['wdays', 'Working days'], ['hol', 'Weekday holidays'], ['present', 'Days present'], ['paidLv', 'Paid leave'], ['unpaidLv', 'Unpaid leave'], ['absent', 'Absent'], ['halfDays', 'Half days'], ['shortDays', 'Short days'], ['lateLop', 'Late-mark LOP'], ['payable', 'Payable days'], ['hours', 'Hours'], ['ot', 'Overtime hours'], ['toil', 'Comp-off earned']];
const NUM = new Set(['wdays', 'hol', 'present', 'paidLv', 'unpaidLv', 'absent', 'halfDays', 'shortDays', 'lateLop', 'payable', 'hours', 'ot', 'toil']);
const cell = (r, k) => (NUM.has(k) ? (k === 'hours' || k === 'ot' ? Kit.fmtH(r[k]) : Kit.fmtD(r[k])) : String(r[k] == null ? '' : r[k]));

function render(d) {
  const pane = document.getElementById('p-payroll');
  if (!month) { month = Kit.months(2)[1] || Kit.today().slice(0, 7); }
  const p = per(), idx = stepIndex(p.status), rows = rowsOf(), ended = U.monthEnd(month) < Kit.today(), prep = Kit.has('payroll.prepare');
  const items = checks && checks.month === month ? checks.items : null, locked = p.status === 'locked';
  const tot = rows.reduce((a, r) => ({ pay: a.pay + (+r.payable || 0), ot: a.ot + (+r.ot || 0), lop: a.lop + (+r.absent || 0) + (+r.unpaidLv || 0) }), { pay: 0, ot: 0, lop: 0 });
  const by = {}; (items || []).forEach(i => { by[i.type] = (by[i.type] || 0) + 1; });
  const stepHtml = STEPS.map((s, i) => `<div class="step ${i < idx || (locked && i === idx) ? 'done' : i === idx ? 'now' : ''}"><b>${i < idx || (locked && i === idx) ? '\u2713 ' : ''}${esc(s[1])}</b>${esc(s[2])}</div>`).join('');
  const actions = !prep ? '' : locked
    ? (Kit.has('payroll.unlock') ? '<button type="button" class="no sm" data-act="unlock">Unlock month</button>' : '')
    : `${p.status === 'open' || p.status === 'prepared' ? `<button type="button" class="${p.status === 'open' ? 'pri' : 'sec'} sm" data-act="prepare" ${ended ? '' : 'disabled'}>${p.status === 'open' ? 'Prepare month' : 'Prepare again'}</button>` : ''}${p.status === 'prepared' ? '<button type="button" class="pri sm" data-act="verify">Verify month</button>' : ''}${p.status === 'verified' && Kit.has('payroll.lock') ? '<button type="button" class="pri sm" data-act="lock">Finalize and lock</button>' : ''}${p.status === 'verified' ? '<button type="button" class="sec sm" data-act="prepare">Prepare again</button>' : ''}`;
  pane.innerHTML = `
    <div class="card"><div class="toolbar"><div><h2 style="margin:0">Month-end payroll</h2><p style="margin:2px 0 0">Collect, check and finalize attendance, then hand payroll the export. Salary and statutory deductions are not calculated here.</p></div>
      <div><label>Month</label><select data-f="month">${Kit.opts(Kit.months(14).map(m => [m, Kit.monthName(m)]), month)}</select></div></div>
      <div class="steps" style="margin-top:12px">${stepHtml}</div>
      ${!ended ? Kit.banner('This month is not over yet. The figures below are a live preview. You can prepare it once the month has ended.') : ''}
      ${locked ? Kit.banner(`Finalized by <b>${esc(Kit.nameOf(p.lockedBy))}</b> on ${esc(Kit.when(p.lockedAt))}. Changes to this month's attendance, leave and overtime are blocked. The export below is frozen.`, 'good') : ''}
      ${p.unlockReason && !locked ? Kit.banner(`Unlocked by ${esc(Kit.nameOf(p.unlockedBy))} on ${esc(Kit.when(p.unlockedAt))}: \u201c${esc(p.unlockReason)}\u201d. Prepare and verify again before finalizing.`) : ''}
      <div class="btnrow" style="margin-top:12px">${actions}</div></div>
    ${mySignoffCard()}
    ${prep ? signoffCard() : ''}
    ${prep && !locked ? `<div class="card"><div class="sec-head"><h2>Before you finalize</h2><button type="button" class="sec sm" data-act="recheck">Check again</button></div>${items === null ? '<p class="note">Checking\u2026</p>' : items.length ? `<div class="banner-inline bad" style="margin-bottom:10px">${items.length} thing${items.length === 1 ? '' : 's'} still open: ${Object.entries(by).map(([k, n]) => esc(k) + ' (' + n + ')').join(', ')}. Managers can clear most of them from Approvals and Exceptions.</div>${Kit.table([{ h: 'Person', v: i => Kit.personLink(i.uid) }, { h: 'Issue', v: i => esc(i.type) }, { h: 'Details', v: i => esc(i.detail) }], items.slice(0, 100))}${items.length > 100 ? `<p class="note">Showing the first 100 of ${items.length}.</p>` : ''}` : '<div class="banner-inline good">Nothing is waiting. Pending approvals and missed clock-outs are all cleared.</div>'}</div>` : ''}
    <div class="card"><div class="toolbar"><div><h2 style="margin:0">${esc(Kit.monthName(month))} attendance</h2></div>
      <div class="btnrow"><button type="button" class="sec sm" data-act="csv">CSV</button>${Kit.has('reports.export') ? '<button type="button" class="sec sm" data-act="xlsx">Excel</button><button type="button" class="sec sm" data-act="pdf">PDF</button>' : ''}${prep && (D().settings.payConnectors || []).some(x => x.active !== false) ? `<select id="payConn" aria-label="Payroll connector">${(D().settings.payConnectors || []).filter(x => x.active !== false).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select><button type="button" class="sec sm" data-act="paySync">Send to payroll system</button>` : ''}</div></div>
      <div class="stats" style="margin:10px 0"><div class="tile"><b>${rows.length}</b><span>People</span></div><div class="tile"><b>${Kit.fmtD(tot.pay)}</b><span>Payable days</span></div><div class="tile"><b>${Kit.fmtD(tot.lop)}</b><span>Absent and unpaid days</span></div><div class="tile"><b>${Kit.fmtH(tot.ot)}</b><span>Overtime hours</span></div></div>
      ${Kit.table(COLS.map(([k, h]) => ({ h, cls: NUM.has(k) ? 'n' : '', v: r => (k === 'name' ? Kit.personLink(r.id) : esc(cell(r, k))) })), rows, { empty: 'No people for this month.' })}</div>
    ${(p.history || []).length ? `<div class="card"><h2>History</h2>${Kit.table([{ h: 'When', v: x => esc(Kit.when(x.at)) }, { h: 'Who', v: x => esc(Kit.nameOf(x.by)) }, { h: 'Step', v: x => esc(x.action) }, { h: 'Note', v: x => esc(x.reason || '') }], p.history.slice().reverse())}</div>` : ''}`;
  bind(pane);
  if (prep && !locked && ended && (!checks || checks.month !== month) && !loading) loadChecks();
  if (Kit.has('approve') && (!signInfo || signInfo.month !== month) && !signLoading) loadSignoff();
}
const exportUrl = fmt => Kit.exportUrl({ source: 'payroll', period: 'custom', from: month + '-01', to: U.monthEnd(month), fmt });
function bind(pane) {
  if (pane.__b) return; pane.__b = true;
  pane.addEventListener('change', e => { if (e.target.getAttribute && e.target.getAttribute('data-f') === 'month') { month = e.target.value; checks = null; signInfo = null; render(D()); } });
  const run = async (type, extra) => { const res = await Kit.act(type, Object.assign({ month }, extra || {})); checks = null; render(D()); return res; };
  UI.actions(pane, {
    recheck: () => { checks = null; render(D()); },
    prepare: () => run('payrollPrepare'),
    verify: async () => { const note = await Kit.ask('Verify ' + Kit.monthName(month), 'Note (optional)', { submit: 'Verify' }); if (note !== null) run('payrollVerify', { note }); },
    lock: async () => { if (await Kit.confirm('Finalize ' + Kit.monthName(month), 'Lock this month? Attendance, leave and overtime for it can no longer be changed, and the payroll export is frozen. An administrator or HR user with the right can unlock it later.', 'Finalize')) run('payrollLock'); },
    unlock: async () => { const reason = await Kit.ask('Unlock ' + Kit.monthName(month), 'Why does it need to be unlocked?', { required: true, submit: 'Unlock' }); if (reason !== null) run('payrollUnlock', { reason }); },
    signOff: async () => { const note = await Kit.ask('Sign off your team for ' + Kit.monthName(month), 'Note (optional)', { submit: 'Sign off' }); if (note !== null) { const res = await Kit.act('payrollSignoff', { month, note }); if (Kit.ok(res)) { signInfo = null; checks = null; render(D()); } } },
    signRevoke: async () => { if (await Kit.confirm('Withdraw sign-off', 'Withdraw your team sign-off for ' + Kit.monthName(month) + '? HR will see your team as not signed off.', 'Withdraw')) { const res = await Kit.act('payrollSignoff', { month, revoke: true }); if (Kit.ok(res)) { signInfo = null; checks = null; render(D()); } } },
    paySync: async () => { const sel = pane.querySelector('#payConn'); const id = sel && sel.value; if (!id) return; if (await Kit.confirm('Send to payroll system', `Send ${Kit.monthName(month)} payroll rows to the selected connector?`, 'Send')) Kit.act('payConnectorSync', { id, month }); },
    csv: () => { location.href = exportUrl('csv'); },
    xlsx: () => { location.href = exportUrl('xlsx'); }, pdf: () => { location.href = exportUrl('pdf'); },
  });
}

App.registerRoute('payroll', { render: d => d && d.auth && render(d) });
