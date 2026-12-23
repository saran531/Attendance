/* pages/team-extras.js — manager workspace pages: team attendance for any date or range, the employee directory and the team leave calendar. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const U = window.AttUtil;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
const $ = id => document.getElementById(id);

const ST = { att: { tab: 'board', from: '', to: '', uid: '', dept: '', status: '' }, emp: { q: '', dept: '' }, cal: { month: '', dept: '' } };
const DAY_TAG = { present: ['On time', 't-ok'], late: ['Late', 't-late'], break: ['On Break', 't-lv'], absent: ['Absent', 't-no'], leave: ['On leave', 't-lv'], holiday: ['Holiday', 't-hol'], off: ['Day off', 't-mute'], pending: ['Not in yet', 't-warn'], future: ['Upcoming', 't-mute'], before: ['Not joined', 't-mute'], after: ['Left', 't-mute'] };
const dayTag = s => { const t = DAY_TAG[s] || [s, 't-mute']; return Kit.tag(t[0], t[1]); };
const pctText = r => (r == null ? '\u2013' : Math.round(r * 100) + '%');
const span = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

/* ====================================================================== Team attendance */
function renderAttendance(d) {
  const pane = $('p-team-attendance');
  if (!pane) return;
  const s = ST.att, tdy = Kit.today();
  if (!s.from) { s.from = tdy; s.to = tdy; }
  const canEx = Kit.has('attendance.edit') || Kit.has('team.attendance.view');
  const subTabsHtml = canEx ? `<div id="taSubBar">${Kit.subtabs([['board', 'Attendance board'], ['exceptions', 'Exceptions']], s.tab, 'taTab')}</div>` : '';
  if (canEx && s.tab === 'exceptions') {
    pane.innerHTML = `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Team attendance</h2><p style="margin:2px 0 0">Attendance board and exception resolution.</p></div></div>${subTabsHtml}</div><div id="taExHost"></div>`;
    bindAttendance(pane);
    if (window.Pages && window.Pages.renderTeamExceptions) window.Pages.renderTeamExceptions(d, $('taExHost'));
    return;
  }
  const c = C(), allPeople = Kit.scopeUsers(), depts = [...new Set(allPeople.map(u => u.dept).filter(Boolean))].sort(), single = s.from === s.to;
  const people = allPeople.filter(u => (!s.uid || u.id === s.uid) && (!s.dept || u.dept === s.dept));
  let tiles = '', table = '';
  if (single) {
    const allRows = people.map(u => {
      const r = c.recs(u.id)[s.from], rawSt = c.dayStatus(u.id, s.from);
      return { u, st: s.from === tdy && UI.onBreak(r) ? 'break' : rawSt, r };
    });
    const rows = allRows.filter(x => !s.status || x.st === s.status);
    const n = (...k) => rows.filter(x => k.includes(x.st)).length;
    tiles = `<div class="stats">
      <div class="tile"><b>${rows.length}</b><span>Team members</span></div>
      <div class="tile"><b>${n('present', 'late', 'break')}</b><span>Present</span></div>
      <div class="tile"><b>${n('late')}</b><span>Late</span></div>
      <div class="tile"><b>${n('break')}</b><span>On Break</span></div>
      <div class="tile"><b>${n('absent')}</b><span>Absent</span></div>
      <div class="tile"><b>${n('leave')}</b><span>On leave</span></div>
      <div class="tile"><b>${n('holiday', 'off')}</b><span>Day off or holiday</span></div></div>`;
    table = Kit.table([
      { h: 'ID', v: x => esc(x.u.empId || '\u2013') },
      { h: 'Person', v: x => Kit.personLink(x.u.id) },
      { h: 'Department', v: x => esc(x.u.dept || '\u2013') },
      { h: 'Shift', v: x => esc(c.shiftLabel(x.u.id, s.from)) },
      { h: 'In', v: x => (x.r && x.r.in ? esc(c.hmOf(x.r.in, x.u.id)) : '\u2013') },
      { h: 'Breaks', v: x => { const bt = UI.fmtBreaks(x.r, x.u.id, c); return bt ? esc(bt) : '\u2013'; } },
      { h: 'Out', v: x => (x.r && x.r.out ? esc(c.hmOf(x.r.out, x.u.id)) : (x.r && x.r.in ? 'Open' : '\u2013')) },
      { h: 'Hours', cls: 'n', v: x => (x.r && x.r.in ? Kit.fmtH(c.hoursOf(x.r, x.u.id)) : '\u2013') },
      { h: 'Status', v: x => dayTag(x.st) },
      { h: 'Where', v: x => esc((x.r && x.r.mode) || '\u2013') }
    ], rows, { empty: 'No matching team records.' });
  } else {
    const rows = people.map(u => ({ u, p: c.personRange(u.id, s.from, s.to) }));
    const sum = k => rows.reduce((a, x) => a + (x.p[k] || 0), 0);
    tiles = `<div class="stats">
      <div class="tile"><b>${rows.length}</b><span>Team members</span></div>
      <div class="tile"><b>${sum('present')}</b><span>Days worked</span></div>
      <div class="tile"><b>${sum('late')}</b><span>Late arrivals</span></div>
      <div class="tile"><b>${sum('absent')}</b><span>Absent days</span></div>
      <div class="tile"><b>${Kit.fmtD(sum('leave'))}</b><span>Leave days</span></div>
      <div class="tile"><b>${Kit.fmtH(sum('hours'))}</b><span>Hours worked</span></div></div>`;
    table = Kit.table([
      { h: 'ID', v: x => esc(x.u.empId || '\u2013') },
      { h: 'Person', v: x => Kit.personLink(x.u.id) },
      { h: 'Department', v: x => esc(x.u.dept || '\u2013') },
      { h: 'Days worked', cls: 'n', v: x => x.p.present },
      { h: 'Late', cls: 'n', v: x => x.p.late },
      { h: 'Absent', cls: 'n', v: x => x.p.absent },
      { h: 'Leave days', cls: 'n', v: x => Kit.fmtD(x.p.leave) },
      { h: 'Hours', cls: 'n', v: x => Kit.fmtH(x.p.hours) },
      { h: 'Overtime', cls: 'n', v: x => Kit.fmtH(x.p.ot) },
      { h: 'Attendance', cls: 'n', v: x => pctText(x.p.rate) }
    ], rows, { empty: 'No matching team records.' });
  }
  const stOpts = [['', 'All statuses']].concat(Object.entries(DAY_TAG).map(([k, v]) => [k, v[0]]));
  pane.innerHTML = `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Team attendance</h2><p style="margin:2px 0 0">${single ? esc(Kit.dlong(s.from)) : esc(Kit.dlong(s.from) + ' to ' + Kit.dlong(s.to))}. Pick one day for the daily board, or a range for totals.</p></div>
      <div class="btnrow"><button type="button" class="sec sm" data-act="exp" data-arg="csv">CSV</button><button type="button" class="sec sm" data-act="exp" data-arg="xlsx">Excel</button><button type="button" class="sec sm" data-act="exp" data-arg="pdf">PDF</button></div></div>
      ${subTabsHtml}
      <div class="filters" style="margin:10px 0">
        <div><label for="taFrom">From</label><input id="taFrom" type="date" data-f="from" value="${esc(s.from)}"></div>
        <div><label for="taTo">To</label><input id="taTo" type="date" data-f="to" value="${esc(s.to)}"></div>
        <div><label for="taUid">Employee</label><select id="taUid" data-f="uid">${Kit.opts(Kit.peopleOpts(allPeople, 'All employees'), s.uid)}</select></div>
        <div><label for="taDept">Department</label><select id="taDept" data-f="dept">${Kit.opts([['', 'All departments']].concat(depts.map(x => [x, x])), s.dept)}</select></div>
        ${single ? `<div><label for="taSt">Status</label><select id="taSt" data-f="status">${Kit.opts(stOpts, s.status)}</select></div>` : ''}
        <div class="btnrow" style="align-self:flex-end"><button type="button" class="sec sm" data-act="today">Today</button><button type="button" class="sec sm" data-act="yesterday">Yesterday</button><button type="button" class="sec sm" data-act="thisWeek">This week</button><button type="button" class="sec sm" data-act="thisMonth">This month</button></div></div></div>
    ${tiles}<div class="card">${table}</div>`;
  bindAttendance(pane);
}
function bindAttendance(pane) {
  const s = ST.att;
  if (!pane.__b) {
    pane.__b = true;
    pane.addEventListener('change', e => {
      if (e.target.closest && e.target.closest('#taExHost')) return;
      const f = e.target.getAttribute && e.target.getAttribute('data-f'); if (!f) return;
      if (f === 'from' || f === 'to') {
        if (!e.target.value) return;
        s[f] = e.target.value;
        if (s.to < s.from) { if (f === 'from') s.to = s.from; else s.from = s.to; }
        if (span(s.from, s.to) > 92) { s.to = U.kAdd(s.from, 92); Kit.toast('Ranges are limited to 93 days.', 'err'); }
      } else {
        s[f] = e.target.value;
      }
      renderAttendance(D());
    });
    UI.actions(pane, {
      taTab: t => { s.tab = t; renderAttendance(D()); },
      today: () => { s.from = s.to = Kit.today(); renderAttendance(D()); },
      yesterday: () => { s.from = s.to = U.kAdd(Kit.today(), -1); renderAttendance(D()); },
      thisWeek: () => { const t = Kit.today(), dw = U.dow(t); s.from = U.kAdd(t, dw === 0 ? -6 : 1 - dw); s.to = t; renderAttendance(D()); },
      thisMonth: () => { s.from = Kit.today().slice(0, 7) + '-01'; s.to = Kit.today(); renderAttendance(D()); },
      exp: fmt => { window.location.href = Kit.exportUrl({ source: s.from === s.to ? 'daily' : 'summary', period: 'custom', from: s.from, to: s.to, dept: s.dept, uid: s.uid, fmt }); }
    });
  }
}

/* ====================================================================== Employee directory */
const EMP_HTML = `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Employees</h2><p style="margin:2px 0 0">The people you manage, with this month's attendance.</p></div>
  <div class="btnrow"><button type="button" class="sec sm" data-act="csv">Export CSV</button></div></div>
  <div class="filters" style="margin:10px 0"><div><label for="empQ">Search</label><input id="empQ" type="search" placeholder="Name, ID or job title" autocomplete="off"></div><div><label for="empDept">Department</label><select id="empDept"></select></div></div>
  <div id="empTable"></div></div>`;

function empRows() {
  const c = C(), q = ST.emp.q.trim().toLowerCase(), dept = ST.emp.dept, mk = Kit.today().slice(0, 7), tdy = Kit.today();
  return Kit.scopeUsers().filter(u => (!dept || u.dept === dept) && (!q || [u.name, u.empId, u.title, u.username, u.dept].some(v => String(v || '').toLowerCase().includes(q))))
    .map(u => {
      const r = c.recs(u.id)[tdy];
      return { u, p: c.personMonth(u.id, mk), st: UI.onBreak(r) ? 'break' : c.dayStatus(u.id, tdy) };
    });
}

function fillEmployees() {
  const cont = $('empTable'); if (!cont) return;
  const rows = empRows();
  cont.innerHTML = Kit.table([
    { h: 'Person', v: x => Kit.personLink(x.u.id) + `<div class="mute" style="font-size:12px">${esc(x.u.title || '')}</div>` },
    { h: 'Employee ID', v: x => esc(x.u.empId || '\u2013') },
    { h: 'Department', v: x => esc(x.u.dept || '\u2013') },
    { h: 'Location', v: x => esc(x.u.region || '\u2013') },
    { h: 'Shift', v: x => esc(Kit.shiftName(x.u.shift) || 'Default') },
    { h: 'Today', v: x => dayTag(x.st) },
    { h: 'Attendance (month)', cls: 'n', v: x => pctText(x.p.rate) },
    { h: 'Late (month)', cls: 'n', v: x => x.p.late },
    { h: 'Hours (month)', cls: 'n', v: x => Kit.fmtH(x.p.hours) }
  ], rows, { empty: 'Nobody matches your search.' }) + `<p class="note" style="margin:8px 0 0">${rows.length} ${rows.length === 1 ? 'person' : 'people'}.</p>`;
}

function renderEmployees(d) {
  const pane = Kit.build('p-employees', EMP_HTML);
  if (!pane) return;
  const depts = [...new Set(Kit.scopeUsers().map(u => u.dept).filter(Boolean))].sort(), sel = $('empDept');
  sel.innerHTML = Kit.opts([['', 'All departments']].concat(depts.map(x => [x, x])), ST.emp.dept);
  fillEmployees();
  if (!pane.__bound) {
    pane.__bound = true;
    $('empQ').addEventListener('input', e => { ST.emp.q = e.target.value; fillEmployees(); });
    sel.addEventListener('change', e => { ST.emp.dept = e.target.value; fillEmployees(); });
    UI.actions(pane, {
      csv: () => {
        const rows = empRows();
        Kit.download('employees-' + Kit.today() + '.csv', Kit.toCsv([['Employee ID', 'Name', 'Job title', 'Department', 'Location', 'Shift', 'Attendance % (month)', 'Late arrivals (month)', 'Hours (month)']]
          .concat(rows.map(x => [x.u.empId || '', x.u.name, x.u.title || '', x.u.dept || '', x.u.region || '', Kit.shiftName(x.u.shift) || '', x.p.rate == null ? '' : Math.round(x.p.rate * 100), x.p.late, Kit.fmtH(x.p.hours)]))), 'text/csv;charset=utf-8');
      }
    });
  }
}

/* ====================================================================== Leave calendar */
let calHost = null;
function renderCalendar(d, hostPane) {
  const pane = hostPane || $('p-leave-calendar');
  if (!pane) return;
  if (pane.id !== 'p-leave-calendar' && $('p-leave-calendar')) $('p-leave-calendar').innerHTML = '';
  calHost = pane;
  const s = ST.cal, mk = s.month || Kit.today().slice(0, 7), c = C(), last = U.monthEnd(mk), n = +last.slice(8), tdy = Kit.today();
  const all = Kit.scopeUsers(), depts = [...new Set(all.map(u => u.dept).filter(Boolean))].sort(), people = all.filter(u => !s.dept || u.dept === s.dept);
  const head = Array.from({ length: n }, (_, i) => `<th class="cd" title="${esc(Kit.dlong(mk + '-' + U.pad(i + 1)))}">${i + 1}</th>`).join('');
  let pendingCount = 0;
  const rows = people.map(u => {
    const lv = c.leavesOf(u.id).filter(l => l.from <= last && l.to >= mk + '-01' && ['approved', 'pending'].includes(c.lvStatus(u.id, l)));
    lv.forEach(l => { if (c.lvStatus(u.id, l) === 'pending') pendingCount++; });
    const cells = Array.from({ length: n }, (_, i) => {
      const k = mk + '-' + U.pad(i + 1), l = lv.find(x => x.from <= k && x.to >= k);
      if (l) { const ap = c.lvStatus(u.id, l) === 'approved'; return `<td class="cd ${ap ? 'lv' : 'pl'}" title="${esc(l.kind + (ap ? '' : ' (pending)') + (l.part && l.part !== 'full' ? ', half day' : ''))}">${ap ? 'L' : '?'}</td>`; }
      if (c.holOn(k, c.regOf(u.id))) return '<td class="cd hol" title="Holiday">H</td>';
      if (!c.isWorkday(u.id, k)) return '<td class="cd off"></td>';
      return '<td class="cd"></td>';
    }).join('');
    return `<tr><td class="nowrap">${Kit.personLink(u.id)}</td>${cells}</tr>`;
  }).join('');
  const clashes = Array.from({ length: n }, (_, i) => { const k = mk + '-' + U.pad(i + 1); return { k, n: people.filter(u => c.onLeave(u.id, k)).length }; }).filter(x => x.n >= 2);
  const awayToday = people.filter(u => c.onLeave(u.id, tdy));
  pane.innerHTML = `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Leave calendar</h2><p style="margin:2px 0 0">Approved and pending leave for the people you manage.</p></div>
      <div class="btnrow"><button type="button" class="sec sm" data-act="calPrev" aria-label="Previous month">\u2190</button><b>${esc(Kit.monthName(mk))}</b><button type="button" class="sec sm" data-act="calNext" aria-label="Next month">\u2192</button><button type="button" class="sec sm" data-act="calToday">This month</button></div></div>
      <div class="filters" style="margin:10px 0"><div><label for="lcDept">Department</label><select id="lcDept" data-f="dept">${Kit.opts([['', 'All departments']].concat(depts.map(x => [x, x])), s.dept)}</select></div></div>
      ${people.length ? `<div class="mini-cal"><table><thead><tr><th>Person</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
      <div class="legend"><span><i style="background:color-mix(in srgb,var(--amber) 30%,transparent)"></i>L approved leave</span><span><i style="background:color-mix(in srgb,var(--blue) 18%,transparent)"></i>? pending</span><span><i style="background:color-mix(in srgb,var(--green) 25%,transparent)"></i>H holiday</span></div>` : Kit.empty('No team members to show.')}
      ${clashes.length ? `<p class="note">Two or more people are away on: ${clashes.map(x => esc(Kit.dshort(x.k)) + ' (' + x.n + ')').join(', ')}.</p>` : ''}</div>
    <div class="grid"><div class="card"><h2>Away today</h2>${awayToday.length ? `<ul style="margin:0;padding-left:18px">${awayToday.map(u => `<li>${esc(u.name)}</li>`).join('')}</ul>` : '<p class="note" style="margin:0">Nobody is on approved leave today.</p>'}</div>
      <div class="card"><h2>Waiting for a decision</h2><p style="margin:0 0 8px">${pendingCount} pending leave request${pendingCount === 1 ? '' : 's'} in ${esc(Kit.monthName(mk))}.</p>${pane.id === 'p-leave-calendar' ? '<button type="button" class="sec sm" data-act="goApprovals">Open approvals</button>' : ''}</div></div>`;
  if (!pane.__b) {
    pane.__b = true;
    pane.addEventListener('change', e => { if (e.target.getAttribute && e.target.getAttribute('data-f') === 'dept') { s.dept = e.target.value; renderCalendar(D(), calHost); } });
    const step = k => { s.month = U.kAdd((s.month || Kit.today().slice(0, 7)) + '-01', k).slice(0, 7); renderCalendar(D(), calHost); };
    UI.actions(pane, { calPrev: () => step(-1), calNext: () => step(32), calToday: () => { s.month = ''; renderCalendar(D(), calHost); }, goApprovals: () => App.go('approvals') });
  }
}

window.Pages = window.Pages || {};
window.Pages.renderLeaveCalendar = renderCalendar;

App.registerRoute('team-attendance', { render: d => d && d.auth && renderAttendance(d) });
App.registerRoute('employees', { render: d => d && d.auth && renderEmployees(d) });
App.registerRoute('leave-calendar', { render: d => d && d.auth && renderCalendar(d) });
