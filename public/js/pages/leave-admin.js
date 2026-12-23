/* pages/leave-admin.js — leave requests across the organisation or team, leave balances, recording and cancelling leave. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
const f = { tab: 'requests', year: '', status: '', dept: '', q: '' };

const yearOptions = () => { const y = +Kit.today().slice(0, 4); return [y + 1, y, y - 1, y - 2].map(String); };
function leaveRows() {
  const c = C(), year = f.year || Kit.today().slice(0, 4), q = f.q.trim().toLowerCase(), rows = [];
  Kit.allUsers(true).forEach(u => {
    if (f.dept && u.dept !== f.dept) return; if (q && !u.name.toLowerCase().includes(q) && !String(u.empId || '').toLowerCase().includes(q)) return;
    c.leavesOf(u.id).forEach(l => {
      if (!(l.from.slice(0, 4) <= year && l.to.slice(0, 4) >= year)) return; const st = c.lvStatus(u.id, l), dec = c.decOf(u.id, 'lv_' + l.id);
      if (f.status && st !== f.status && !(f.status === 'pending' && dec && dec.status === 'pending2')) return;
      rows.push({ u, l, st, dec, days: c.leaveDays(u.id, l, l.from, l.to) });
    });
  });
  return rows.sort((a, b) => b.l.from.localeCompare(a.l.from));
}
function requestsHtml() {
  const rows = leaveRows();
  return `<div class="filters" style="margin-bottom:10px"><div><label>Year</label><select data-f="year">${Kit.opts(yearOptions(), f.year || Kit.today().slice(0, 4))}</select></div>
    <div><label>Status</label><select data-f="status">${Kit.opts([['', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['withdrawn', 'Withdrawn']], f.status)}</select></div>
    <div><label>Department</label><select data-f="dept">${Kit.opts([['', 'All']].concat(Kit.depts()), f.dept)}</select></div>
    <div><label>Search</label><input data-f="q" type="search" value="${esc(f.q)}" placeholder="Name or ID"></div></div>
    <div class="note" style="margin:0 0 8px">${rows.length} request${rows.length === 1 ? '' : 's'}</div>
    ${Kit.table([
      { h: 'Person', v: r => Kit.personLink(r.u.id) },
      { h: 'Leave', v: r => esc(r.l.kind) + (r.l.part && r.l.part !== 'full' ? ` <span class="mute">(${esc(r.l.part)} half)</span>` : '') },
      { h: 'Dates', v: r => esc(r.l.from === r.l.to ? Kit.dlong(r.l.from) : Kit.dshort(r.l.from) + ' \u2013 ' + Kit.dlong(r.l.to)) },
      { h: 'Days', cls: 'n', v: r => Kit.fmtD(r.days) },
      { h: 'Status', v: r => Kit.statusTag(r.dec && r.dec.status === 'pending2' ? 'pending2' : r.st) + (r.dec && r.dec.revoked ? ' ' + Kit.tag('Cancelled by manager', 't-mute') : '') },
      { h: 'Decision', v: r => (r.dec && r.dec.by ? `${esc(Kit.nameOf(r.dec.by))}${r.dec.comment ? `<div class="mute" style="font-size:12px">\u201c${esc(r.dec.comment)}\u201d</div>` : ''}` : '<span class="mute">\u2013</span>') },
      { h: 'Document', v: r => (r.l.cert ? `<a href="/api/cert?u=${encodeURIComponent(r.u.id)}&id=${encodeURIComponent(r.l.id)}" target="_blank" rel="noopener">Open</a>` : '\u2013') },
      { h: '', v: r => (r.st === 'pending' && r.u.id !== D().me ? `<button type="button" class="pri sm" data-act="goApprovals" data-arg="${esc(r.u.id + '|lv_' + r.l.id)}">Review</button>` : (r.st === 'approved' && (Kit.has('approve') || Kit.has('approve.final')) && r.u.id !== D().me ? `<button type="button" class="link sm" data-act="revoke" data-arg="${esc(r.u.id + '|' + r.l.id)}">Cancel leave</button>` : '')) },
    ], rows, { empty: 'No leave requests match.' })}`;
}
function balancesHtml() {
  const c = C(), year = f.year || Kit.today().slice(0, 4), types = c.ltypes(), people = Kit.allUsers().filter(u => !f.dept || u.dept === f.dept);
  return `<div class="filters" style="margin-bottom:10px"><div><label>Year</label><select data-f="year">${Kit.opts(yearOptions(), year)}</select></div><div><label>Department</label><select data-f="dept">${Kit.opts([['', 'All']].concat(Kit.depts()), f.dept)}</select></div></div>
    <p class="note" style="margin:0 0 8px">Each cell shows days left (including pending requests), with days used in brackets.</p>
    ${Kit.table([{ h: 'Person', v: u => Kit.personLink(u.id) }].concat(types.map(t => ({ h: esc(t.name), cls: 'n', l: t.name, v: u => { const b = c.balance(u.id, t, year, true); return b.unlimited ? `\u221e <span class="mute">(${Kit.fmtD(b.used)})</span>` : `<span class="${b.left < 0 ? 'tag t-no' : ''}">${Kit.fmtD(b.left)}</span> <span class="mute">(${Kit.fmtD(b.used)})</span>`; } }))), people, { empty: 'Nobody to show.' })}`;
}
function render(d) {
  const pane = document.getElementById('p-leave-admin');
  const tabs = [['requests', 'Requests'], ['balances', 'Balances'], ['calendar', 'Leave calendar']];
  const isCal = f.tab === 'calendar';
  pane.innerHTML = `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Leave administration</h2><p style="margin:2px 0 0">Every request in your scope, balances, calendar, and leave recorded on someone's behalf.</p></div>
    <div class="btnrow">${!isCal ? `<button type="button" class="sec sm" data-act="exportCsv">Download ${f.tab === 'balances' ? 'balances' : 'list'}</button>` : ''}${Kit.has('approve') ? '<button type="button" class="pri sm" data-act="record">Record leave</button>' : ''}</div></div>
    ${Kit.subtabs(tabs, f.tab, 'tab')}${isCal ? '' : `<div id="laBody">${f.tab === 'balances' ? balancesHtml() : requestsHtml()}</div>`}</div>${isCal ? '<div id="laCalHost"></div>' : ''}`;
  bind(pane);
  if (isCal && window.Pages && window.Pages.renderLeaveCalendar) window.Pages.renderLeaveCalendar(d, document.getElementById('laCalHost'));
}
function recordDialog() {
  const types = C().ltypes().map(t => t.name);
  if (!types.length) { Kit.toast('Add leave types first (Policies).', 'err'); return; }
  Kit.modal('Record leave', `<div class="form-grid">${Kit.select('uid', 'Person', Kit.peopleOpts(Kit.scopeUsers(), 'Choose a person'), '')}${Kit.select('kind', 'Leave type', types, types[0])}${Kit.input('from', 'From', Kit.today(), 'type="date" required')}${Kit.input('to', 'To', Kit.today(), 'type="date" required')}
    ${Kit.select('part', 'Part of day', [['full', 'Full day'], ['am', 'Morning only'], ['pm', 'Afternoon only']], 'full')}${Kit.input('reason', 'Reason', '', 'required')}</div>
    <label class="ck"><input type="checkbox" name="auto" checked> Approve it straight away</label><p class="note" style="margin:0">Half days work for a single date. Balance, blackout dates and clashes are checked as usual.</p>`,
  { submit: 'Record', onSubmit: v => (v.uid ? Kit.send('leaveFor', { uid: v.uid, kind: v.kind, from: v.from, to: v.to, part: v.part, reason: v.reason, autoApprove: v.auto }) : (UI.msg('kitMsg', 'Choose a person.', 'err'), false)) });
}
function bind(pane) {
  if (pane.__b) return; pane.__b = true;
  const refresh = e => {
    if (e.target.closest && e.target.closest('#laCalHost')) return;
    const k = e.target.getAttribute && e.target.getAttribute('data-f'); if (!k) return;
    f[k] = e.target.value;
    const laBody = document.getElementById('laBody');
    if (laBody) laBody.innerHTML = f.tab === 'balances' ? balancesHtml() : requestsHtml();
  };
  pane.addEventListener('input', refresh); pane.addEventListener('change', refresh);
  UI.actions(pane, {
    tab: t => { f.tab = t; render(D()); },
    goApprovals: k => {
      const me = (D().users || {})[D().me];
      if (me && me.role === 'hr' && k && window.Pages && window.Pages.openApprovalReview) window.Pages.openApprovalReview(k);
      else App.go('approvals');
    },
    record: recordDialog,
    revoke: async v => { const [uid, id] = v.split('|'), reason = await Kit.ask('Cancel approved leave', 'Reason (the person is told)', { submit: 'Cancel leave' }); if (reason !== null) Kit.act('leaveRevoke', { uid, id, comment: reason }); },
    exportCsv: () => {
      const c = C();
      if (f.tab === 'balances') { const types = c.ltypes(), year = f.year || Kit.today().slice(0, 4); Kit.download('leave-balances-' + year + '.csv', Kit.toCsv([['Employee ID', 'Name', 'Department'].concat(types.map(t => t.name + ' left'), types.map(t => t.name + ' used'))].concat(Kit.allUsers().filter(u => !f.dept || u.dept === f.dept).map(u => [u.empId || '', u.name, u.dept || ''].concat(types.map(t => { const b = c.balance(u.id, t, year, true); return b.unlimited ? 'unlimited' : b.left; }), types.map(t => c.balance(u.id, t, year, true).used))))), 'text/csv;charset=utf-8'); }
      else Kit.download('leave-requests.csv', Kit.toCsv([['Employee ID', 'Name', 'Leave type', 'From', 'To', 'Days', 'Status', 'Decided by', 'Comment']].concat(leaveRows().map(r => [r.u.empId || '', r.u.name, r.l.kind, r.l.from, r.l.to, r.days, r.st, r.dec && r.dec.by ? Kit.nameOf(r.dec.by) : '', r.dec ? r.dec.comment || '' : '']))), 'text/csv;charset=utf-8');
    },
  });
}

App.registerRoute('leave-admin', { render: d => d && d.auth && render(d) });
