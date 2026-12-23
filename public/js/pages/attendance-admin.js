/* pages/attendance-admin.js — daily attendance for everyone in scope, manual entries, clock-out fixes, corrections and the history of edited records. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const U = window.AttUtil;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
const f = { tab: 'daily', date: '', dept: '', status: '', q: '' };
const MODES = ['Office', 'Work from home', 'Client site'];
const ST = { present: ['Present', 't-ok'], late: ['Late', 't-late'], break: ['On Break', 't-lv'], leave: ['On leave', 't-lv'], holiday: ['Holiday', 't-hol'], absent: ['Absent', 't-no'], off: ['Day off', 't-mute'], pending: ['Not in yet', 't-warn'], future: ['Upcoming', 't-mute'], before: ['Not joined', 't-mute'], after: ['Left', 't-mute'] };
const canEdit = () => Kit.has('attendance.edit');

function dailyRows() {
  const c = C(), date = f.date || Kit.today(), tdy = Kit.today(), q = f.q.trim().toLowerCase();
  return Kit.scopeUsers().filter(u => (!f.dept || u.dept === f.dept) && (!q || u.name.toLowerCase().includes(q) || String(u.empId || '').toLowerCase().includes(q)))
    .map(u => {
      const r = c.recs(u.id)[date], rawSt = c.dayStatus(u.id, date);
      const st = date === tdy && UI.onBreak(r) ? 'break' : rawSt;
      return { u, date, st, r };
    }).filter(x => !f.status || x.st === f.status);
}
function dailyHtml() {
  const c = C(), date = f.date || Kit.today(), rows = dailyRows();
  const count = k => rows.filter(x => x.st === k).length;
  return `<div class="filters" style="margin-bottom:10px"><div><label>Date</label><input data-f="date" type="date" value="${esc(date)}" max="${esc(Kit.today())}"></div>
    <div><label>Department</label><select data-f="dept">${Kit.opts([['', 'All']].concat(Kit.depts()), f.dept)}</select></div>
    <div><label>Status</label><select data-f="status">${Kit.opts([['', 'All']].concat(Object.keys(ST).filter(k => !['future', 'before', 'after'].includes(k)).map(k => [k, ST[k][0]])), f.status)}</select></div>
    <div><label>Search</label><input data-f="q" type="search" value="${esc(f.q)}" placeholder="Name or ID"></div></div>
    <div class="stats" style="margin-bottom:10px"><div class="tile"><b>${count('present')}</b><span>On time</span></div><div class="tile"><b>${count('late')}</b><span>Late</span></div><div class="tile"><b>${count('break')}</b><span>On Break</span></div><div class="tile"><b>${count('leave')}</b><span>On leave</span></div><div class="tile"><b>${count('absent')}</b><span>Absent</span></div></div>
    ${Kit.table([
      { h: 'Person', v: x => Kit.personLink(x.u.id) },
      { h: 'Status', v: x => Kit.tag(ST[x.st][0], ST[x.st][1]) },
      { h: 'In', v: x => (x.r && x.r.in ? esc(c.hmOf(x.r.in, x.u.id)) : '\u2013') }, { h: 'Out', v: x => (x.r && x.r.out ? esc(c.hmOf(x.r.out, x.u.id)) : x.r && x.r.in ? '<span class="tag t-warn">Open</span>' : '\u2013') },
      { h: 'Breaks', v: x => { const bt = UI.fmtBreaks(x.r, x.u.id, c); return bt ? esc(bt) : '\u2013'; } },
      { h: 'Hours', cls: 'n', v: x => (x.r && x.r.in ? Kit.fmtH(c.hoursOf(x.r, x.u.id)) : '\u2013') },
      { h: 'Where', v: x => esc((x.r && x.r.mode) || '\u2013') },
      { h: 'Notes', v: x => (x.r ? [x.r.manual ? Kit.tag('Manual entry', 't-blue') : '', x.r.fixedBy && !x.r.manual ? Kit.tag('Fixed', 't-blue') : '', x.r.hist && x.r.hist.length ? Kit.tag('Original kept', 't-mute') : '', x.r.breakOver ? Kit.tag('Long break', 't-warn') : ''].join(' ') : '') },
      { h: '', v: x => `<span class="stack-btn">${canEdit() && x.r && x.r.in && !x.r.out ? `<button type="button" class="pri sm" data-act="fixOut" data-arg="${esc(x.u.id + '|' + x.date)}">Fix clock-out</button>` : ''}${canEdit() && ['present', 'late', 'break', 'absent', 'pending'].includes(x.st) ? `<button type="button" class="sec sm" data-act="entry" data-arg="${esc(x.u.id + '|' + x.date)}">${x.r && x.r.in ? 'Replace' : 'Add'} entry</button>` : ''}${x.r && x.r.hist && x.r.hist.length ? `<button type="button" class="link sm" data-act="hist" data-arg="${esc(x.u.id + '|' + x.date)}">History</button>` : ''}</span>` },
    ], rows, { empty: 'Nobody in scope.' })}`;
}
function correctionsHtml() {
  const c = C(), rows = [];
  Kit.allUsers(true).forEach(u => Object.values((D().corr || {})[u.id] || {}).forEach(r => { const d = c.decOf(u.id, 'cr_' + r.id); rows.push({ u, r, d, st: d ? d.status : 'pending' }); }));
  rows.sort((a, b) => (b.r.created || 0) - (a.r.created || 0));
  return `<p class="note" style="margin:0 0 8px">Every correction request. Approved corrections keep the original record in the day's history.</p>${Kit.table([
    { h: 'Person', v: x => Kit.personLink(x.u.id) }, { h: 'Date', v: x => esc(Kit.dlong(x.r.date)) }, { h: 'Asked for', v: x => esc(x.r.in + ' \u2013 ' + (x.r.out || '?')) }, { h: 'Reason', v: x => esc(x.r.reason) },
    { h: 'Status', v: x => Kit.statusTag(x.st) }, { h: 'Decided by', v: x => (x.d && x.d.by ? esc(Kit.nameOf(x.d.by)) + (x.d.comment ? `<div class="mute" style="font-size:12px">\u201c${esc(x.d.comment)}\u201d</div>` : '') : '\u2013') },
    { h: '', v: x => (x.st === 'pending' && x.u.id !== D().me && (Kit.has('approve') || Kit.has('approve.final')) ? `<button type="button" class="pri sm" data-act="reviewCorr" data-arg="${esc(x.u.id + '|cr_' + x.r.id)}">Review</button>` : '') },
  ], rows.slice(0, 300), { empty: 'No correction requests.' })}`;
}
function editedHtml() {
  const c = C(), since = U.kAdd(Kit.today(), -92), rows = [];
  Kit.allUsers(true).forEach(u => Object.values(c.recs(u.id)).forEach(r => { if (r.date >= since && ((r.hist && r.hist.length) || r.manual || r.fixedBy)) rows.push({ u, r }); }));
  rows.sort((a, b) => b.r.date.localeCompare(a.r.date));
  return `<p class="note" style="margin:0 0 8px">Records changed by a person other than the employee, in the last 3 months.</p>${Kit.table([
    { h: 'Person', v: x => Kit.personLink(x.u.id) }, { h: 'Date', v: x => esc(Kit.dlong(x.r.date)) }, { h: 'Now', v: x => esc(c.hmOf(x.r.in, x.u.id) + ' \u2013 ' + (x.r.out ? c.hmOf(x.r.out, x.u.id) : 'open')) },
    { h: 'Changed by', v: x => esc(x.r.fixedBy ? Kit.nameOf(x.r.fixedBy) : '\u2013') + (x.r.fixedAt ? `<div class="mute" style="font-size:12px">${esc(Kit.when(x.r.fixedAt))}</div>` : '') },
    { h: 'Kind', v: x => (x.r.manual ? Kit.tag('Manual entry', 't-blue') : Kit.tag('Corrected', 't-blue')) },
    { h: '', v: x => (x.r.hist && x.r.hist.length ? `<button type="button" class="link sm" data-act="hist" data-arg="${esc(x.u.id + '|' + x.r.date)}">Original</button>` : '') },
  ], rows.slice(0, 300), { empty: 'No edited records.' })}`;
}
function render(d) {
  const pane = document.getElementById('p-attendance-admin');
  const tabs = [['daily', 'Daily view'], ['corrections', 'Correction requests'], ['edited', 'Edited records'], ['exceptions', 'Exceptions']];
  const isEx = f.tab === 'exceptions';
  const body = f.tab === 'corrections' ? correctionsHtml() : f.tab === 'edited' ? editedHtml() : isEx ? '' : dailyHtml();
  pane.innerHTML = `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Attendance administration</h2><p style="margin:2px 0 0">See the day for everyone, fix mistakes and review every edit.</p></div>
    <div class="btnrow">${f.tab === 'daily' ? '<button type="button" class="sec sm" data-act="exportCsv">Download this day</button>' : ''}</div></div>
    ${Kit.subtabs(tabs, f.tab, 'tab')}${isEx ? '' : `<div id="aaBody">${body}</div>`}</div>${isEx ? '<div id="aaExHost"></div>' : ''}`;
  bind(pane);
  if (isEx && window.Pages && window.Pages.renderTeamExceptions) window.Pages.renderTeamExceptions(d, document.getElementById('aaExHost'));
}
function entryDialog(uid, date) {
  const u = D().users[uid], r = C().recs(uid)[date];
  Kit.modal(`${r && r.in ? 'Replace' : 'Add'} entry for ${u.name}`, `<p style="margin:0">${esc(Kit.dlong(date))}. ${r && r.in ? 'The existing times are kept in the history. ' : ''}The person is told about the change.</p>
    <div class="form-grid">${Kit.input('in', 'In', r && r.in ? C().hmOf(r.in, uid) : '', 'type="time" required')}${Kit.input('out', 'Out', r && r.out ? C().hmOf(r.out, uid) : '', 'type="time"')}${Kit.select('mode', 'Where', MODES, (r && r.mode) || 'Office')}${Kit.input('brk', 'Break (minutes, optional)', '', 'type="number" min="0" max="240"')}${Kit.input('note', 'Note', '', '', 'span2')}</div>`,
  { onSubmit: v => Kit.send('manualEntry', { uid, date, in: v.in, out: v.out, mode: v.mode, brk: v.brk, note: v.note }) });
}
function historyDialog(uid, date) {
  const c = C(), u = D().users[uid], r = c.recs(uid)[date]; if (!r) return;
  const times = x => (x.in ? c.hmOf(x.in, uid) + ' \u2013 ' + (x.out ? c.hmOf(x.out, uid) : 'no clock-out') : 'No clock-in on record');
  Kit.modal(`${u.name} \u00b7 ${Kit.dlong(date)}`, `<h3>Current record</h3><p style="margin:0">${esc(times(r))}${r.fixedBy ? ` <span class="mute">changed by ${esc(Kit.nameOf(r.fixedBy))}</span>` : ''}</p>
    <h3>Earlier versions</h3>${Kit.table([{ h: 'Replaced', v: h => esc(Kit.when(h.at)) }, { h: 'By', v: h => esc(h.by ? Kit.nameOf(h.by) : '') }, { h: 'Original times', v: h => esc(times(h)) }, { h: 'Why', v: h => esc(h.why || '') }], (r.hist || []).slice().reverse(), { empty: 'No earlier versions.' })}`, { hideCancel: false, cancel: 'Close' });
}
function bind(pane) {
  if (pane.__b) return; pane.__b = true;
  const refresh = e => {
    if (e.target.closest && e.target.closest('#aaExHost')) return;
    const k = e.target.getAttribute && e.target.getAttribute('data-f'); if (!k) return;
    f[k] = e.target.value;
    const aaBody = document.getElementById('aaBody');
    if (aaBody) aaBody.innerHTML = dailyHtml();
  };
  pane.addEventListener('input', refresh); pane.addEventListener('change', refresh);
  UI.actions(pane, {
    tab: t => { f.tab = t; render(D()); },
    reviewCorr: k => { if (window.Pages && window.Pages.openApprovalReview) window.Pages.openApprovalReview(k); },
    fixOut: v => { if (!v || f.tab === 'exceptions') return; const [uid, date] = v.split('|'), u = D().users[uid]; Kit.modal('Fix clock-out', `<p style="margin:0">${esc(u.name)} clocked in on ${esc(Kit.dlong(date))} and never clocked out.</p>${Kit.input('time', 'Clock-out time', '', 'type="time" required')}`, { onSubmit: x => Kit.send('fixOut', { uid, date, time: x.time }) }); },
    entry: v => { const [uid, date] = v.split('|'); entryDialog(uid, date); },
    hist: v => { const [uid, date] = v.split('|'); historyDialog(uid, date); },
    exportCsv: () => { const c = C(); Kit.download('attendance-' + (f.date || Kit.today()) + '.csv', Kit.toCsv([['Employee ID', 'Name', 'Department', 'Status', 'In', 'Out', 'Hours', 'Where']].concat(dailyRows().map(x => [x.u.empId || '', x.u.name, x.u.dept || '', ST[x.st][0], x.r && x.r.in ? c.hmOf(x.r.in, x.u.id) : '', x.r && x.r.out ? c.hmOf(x.r.out, x.u.id) : '', x.r && x.r.in ? Kit.fmtH(c.hoursOf(x.r, x.u.id)) : '', (x.r && x.r.mode) || '']))), 'text/csv;charset=utf-8'); },
  });
}

App.registerRoute('attendance-admin', { render: d => d && d.auth && render(d) });
