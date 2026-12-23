/* pages/team.js — manager workspace: team overview, exceptions, roster (with open shifts and swaps) and delegation. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const U = window.AttUtil;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
const st = { board: 'all', calMonth: '', exTab: 'missed', exDays: 14, rosterStart: '', rosterView: 'week' };
const MODES = ['Office', 'Work from home', 'Client site'];

/* ====================================================================== Team overview */
const BOARD_TABS = [['all', 'Everyone'], ['in', 'Working'], ['late', 'Late'], ['break', 'On Break'], ['notin', 'Not clocked in'], ['absent', 'Absent'], ['leave', 'On leave']];
const KEY_TAG = { in: ['Working', 't-ok'], late: ['Late', 't-late'], break: ['On Break', 't-lv'], out: ['Clocked out', 't-mute'], leave: ['On leave', 't-lv'], off: ['Day off', 't-mute'], absent: ['Absent', 't-no'], notin: ['Not clocked in', 't-warn'] };

function dayCounts(date) {
  const c = C(); let p = 0, l = 0, a = 0;
  Kit.scopeUsers().forEach(u => { const s = c.dayStatus(u.id, date); if (s === 'present') p++; else if (s === 'late') { p++; l++; } else if (s === 'absent') a++; });
  return { p, l, a, rate: p + a ? Math.round(p / (p + a) * 100) : null };
}
function missedList(days) {
  const c = C(), tdy = Kit.today(), from = U.kAdd(tdy, -days), out = [];
  Kit.scopeUsers().forEach(u => Object.values(c.recs(u.id)).forEach(r => { if (r.in && !r.out && r.date >= from && r.date < U.kAdd(tdy, -1)) out.push({ u, r }); }));
  return out.sort((a, b) => b.r.date.localeCompare(a.r.date));
}

function leaveCalendar() {
  const mk = st.calMonth || Kit.today().slice(0, 7), c = C(), last = U.monthEnd(mk), n = +last.slice(8), people = Kit.scopeUsers();
  const head = Array.from({ length: n }, (_, i) => `<th class="cd" title="${esc(Kit.dlong(mk + '-' + U.pad(i + 1)))}">${i + 1}</th>`).join('');
  const rows = people.map(u => {
    const lv = c.leavesOf(u.id).filter(l => l.from <= last && l.to >= mk + '-01' && l.status !== 'x' && ['approved', 'pending'].includes(c.lvStatus(u.id, l)));
    const cells = Array.from({ length: n }, (_, i) => {
      const k = mk + '-' + U.pad(i + 1), l = lv.find(x => x.from <= k && x.to >= k);
      if (l) { const ap = c.lvStatus(u.id, l) === 'approved'; return `<td class="cd ${ap ? 'lv' : 'pl'}" title="${esc(l.kind + (ap ? '' : ' (pending)'))}">${ap ? 'L' : '?'}</td>`; }
      if (c.holOn(k, c.regOf(u.id))) return '<td class="cd hol" title="Holiday">H</td>';
      if (!c.isWorkday(u.id, k)) return '<td class="cd off"></td>';
      return '<td class="cd"></td>';
    }).join('');
    return `<tr><td class="nowrap">${esc(u.name)}</td>${cells}</tr>`;
  }).join('');
  const clashes = Array.from({ length: n }, (_, i) => { const k = mk + '-' + U.pad(i + 1); return { k, n: people.filter(u => c.onLeave(u.id, k)).length }; }).filter(x => x.n >= 2);
  return `<div class="sec-head"><h2>Team leave calendar</h2><div class="btnrow"><button type="button" class="sec sm" data-act="calPrev">\u2190</button><b>${esc(Kit.monthName(mk))}</b><button type="button" class="sec sm" data-act="calNext">\u2192</button></div></div>
    ${people.length ? `<div class="mini-cal"><table><thead><tr><th>Person</th>${head}</tr></thead><tbody>${rows}</tbody></table></div><div class="legend"><span><i style="background:color-mix(in srgb,var(--amber) 30%,transparent)"></i>L approved leave</span><span><i style="background:color-mix(in srgb,var(--blue) 18%,transparent)"></i>? pending</span><span><i style="background:color-mix(in srgb,var(--green) 25%,transparent)"></i>H holiday</span></div>${clashes.length ? `<p class="note">Two or more people are away on: ${clashes.map(x => esc(Kit.dshort(x.k)) + ' (' + x.n + ')').join(', ')}.</p>` : ''}` : Kit.empty('No team members yet.')}`;
}

function renderTeam(d) {
  const pane = document.getElementById('p-team'), board = Kit.todayBoard(), tdy = Kit.today(), c = C();
  const cnt = k => board.filter(x => x.key === k).length, working = cnt('in') + cnt('late') + cnt('break') + cnt('out');
  const expected = working + cnt('absent') + cnt('notin'), attRate = expected ? Math.round(working / expected * 100) + '%' : '\u2013', pending = Kit.pendingItems().length, missed = missedList(14);
  const shown = board.filter(x => st.board === 'all' || x.key === st.board || (st.board === 'in' && x.key === 'out'));
  const days = Array.from({ length: 14 }, (_, i) => U.kAdd(tdy, i - 13)).filter(k => k < tdy).map(k => ({ k, ...dayCounts(k) })), tail = days.filter(x => x.rate != null);
  const recentActivity = board.filter(x => (x.r || x.open) && (x.r || x.open).in).sort((a, b) => ((b.r || b.open).out || (b.r || b.open).in || 0) - ((a.r || a.open).out || (a.r || a.open).in || 0)).slice(0, 6);
  pane.innerHTML = `
    ${UI.myClockHtml(d, c)}
    <div class="stats">
      <div class="tile"><b>${board.length}</b><span>Team members</span></div>
      <div class="tile"><b>${attRate}</b><span>Team attendance</span><small>${working} of ${expected} expected</small></div>
      <div class="tile"><b>${cnt('in')}</b><span>Working</span></div>
      <div class="tile"><b>${cnt('out')}</b><span>Clocked out</span></div>
      <div class="tile"><b>${cnt('late')}</b><span>Late</span></div>
      <div class="tile"><b>${cnt('absent')}</b><span>Absent</span></div>
      <div class="tile"><b>${cnt('leave')}</b><span>On leave</span></div>
      <div class="tile"><b>${cnt('break')}</b><span>On Break</span></div>
      <div class="tile"><b>${cnt('notin')}</b><span>Not clocked in</span></div>
      <div class="tile link-tile" data-act="goApprovals"><b>${pending}</b><span>Pending approvals</span><small>Open the inbox</small></div>
      <div class="tile"><b>${missed.length}</b><span>Missed clock-outs</span><small>last 14 days</small></div>
    </div>
    <div class="card"><div class="sec-head"><h2>Today, ${esc(Kit.dlong(tdy))}</h2></div>
      ${Kit.subtabs(BOARD_TABS.map(t => [t[0], t[1], t[0] === 'all' ? board.length : t[0] === 'in' ? cnt('in') + cnt('out') : cnt(t[0])]), st.board, 'board')}
      ${Kit.table([
        { h: 'Person', v: x => Kit.personLink(x.u.id) + `<div class="mute" style="font-size:12px">${esc(x.u.dept || '')}</div>` },
        { h: 'Status', v: x => Kit.tag(KEY_TAG[x.key][0], KEY_TAG[x.key][1]) },
        { h: 'In', v: x => { const rec = x.r || x.open; return rec && rec.in ? esc(c.hmOf(rec.in, x.u.id)) : '\u2013'; } },
        { h: 'Out', v: x => { const rec = x.r || x.open; return rec && rec.out ? esc(c.hmOf(rec.out, x.u.id)) : '\u2013'; } },
        { h: 'Breaks', v: x => { const rec = x.r || x.open; const bt = UI.fmtBreaks(rec, x.u.id, c); return bt ? esc(bt) : '\u2013'; } },
        { h: 'Hours', cls: 'n', v: x => { const rec = x.r || x.open; return rec && rec.in ? Kit.fmtH(c.hoursOf(rec, x.u.id)) : '\u2013'; } },
        { h: 'Where', v: x => { const rec = x.r || x.open; return esc((rec && rec.mode) || '\u2013'); } },
        { h: 'Shift', v: x => esc(c.shiftLabel(x.u.id, tdy)) },
      ], shown, { empty: board.length ? 'Nobody in this group.' : 'You have no team members yet.' })}</div>
    <div class="grid">
      <div class="card"><h2>Attendance rate, last ${tail.length} days</h2><canvas id="tmSpark1" class="spark"></canvas><p class="note" style="margin:0">${tail.length ? 'Latest: ' + tail[tail.length - 1].rate + '%' : 'Not enough days yet.'}</p></div>
      <div class="card"><h2>Late arrivals per day</h2><canvas id="tmSpark2" class="spark"></canvas><p class="note" style="margin:0">${days.reduce((a, x) => a + x.l, 0)} late arrivals in the last ${days.length} days.</p></div>
    </div>
    <div class="card">${leaveCalendar()}</div>
    <div class="grid">
      <div class="card"><h2>Recent team activity</h2>${recentActivity.length ? Kit.table([{ h: 'Person', v: x => Kit.personLink(x.u.id) }, { h: 'Status', v: x => Kit.tag(KEY_TAG[x.key][0], KEY_TAG[x.key][1]) }, { h: 'Time', v: x => { const rec = x.r || x.open; return esc(rec.out ? 'Out ' + c.hmOf(rec.out, x.u.id) : 'In ' + c.hmOf(rec.in, x.u.id)); } }], recentActivity) : Kit.empty('No clock-ins yet today.')}</div>
      <div class="card"><h2>Missed clock-outs</h2>${Kit.table([{ h: 'Person', v: x => Kit.personLink(x.u.id) }, { h: 'Date', v: x => esc(Kit.dlong(x.r.date)) }, { h: 'Clocked in', v: x => esc(c.hmOf(x.r.in, x.u.id)) },
        { h: '', v: x => (Kit.has('attendance.edit') ? `<button type="button" class="sec sm" data-act="fixOut" data-arg="${esc(x.u.id + '|' + x.r.date)}">Fix clock-out</button>` : '') }], missed.slice(0, 12), { empty: 'No missed clock-outs. Nice.' })}</div>
    </div>`;
  const s1 = document.getElementById('tmSpark1'), s2 = document.getElementById('tmSpark2');
  if (s1 && tail.length) UI.sparkline(s1, tail.map(x => x.rate), { width: 520, height: 70, min: 0 });
  if (s2 && days.length) UI.sparkline(s2, days.map(x => x.l), { width: 520, height: 70, min: 0, stroke: '#b45309' });
  if (UI.liveClock) UI.liveClock.start();
  bindTeam(pane);
}
function fixOutDialog(uid, date) {
  const u = D().users[uid]; if (!u) return;
  Kit.modal('Fix clock-out', `<p style="margin:0">${esc(u.name)} clocked in on ${esc(Kit.dlong(date))} but never clocked out. Enter the time they finished.</p>${Kit.input('time', 'Clock-out time', '', 'type="time" required')}`, { submit: 'Save', onSubmit: v => Kit.send('fixOut', { uid, date, time: v.time }) });
}
function bindTeam(pane) {
  if (pane.__b) return; pane.__b = true;
  UI.bindMyClock(pane, () => renderTeam(D()));
  UI.actions(pane, {
    board: t => { st.board = t; renderTeam(D()); },
    calPrev: () => { st.calMonth = U.kAdd((st.calMonth || Kit.today().slice(0, 7)) + '-01', -1).slice(0, 7); renderTeam(D()); },
    calNext: () => { st.calMonth = U.kAdd((st.calMonth || Kit.today().slice(0, 7)) + '-01', 32).slice(0, 7); renderTeam(D()); },
    goApprovals: () => App.go('approvals'),
    fixOut: v => { const [uid, date] = v.split('|'); fixOutDialog(uid, date); },
  });
}

/* ====================================================================== Exceptions */
function exceptionRows() {
  const c = C(), tdy = Kit.today(), from = U.kAdd(tdy, -st.exDays), people = Kit.scopeUsers(), out = [];
  people.forEach(u => {
    const recs = c.recs(u.id);
    for (let k = from; k <= tdy; k = U.kAdd(k, 1)) {
      const r = recs[k];
      if (st.exTab === 'missed' && r && r.in && !r.out && k < U.kAdd(tdy, -1)) out.push({ u, k, r });
      else if (st.exTab === 'absent' && k < tdy && c.dayStatus(u.id, k) === 'absent') out.push({ u, k });
      else if (st.exTab === 'late' && r && r.in && c.isLate(r, u.id)) out.push({ u, k, r });
      else if (st.exTab === 'offday' && r && r.in && !c.isWorkday(u.id, k)) out.push({ u, k, r });
      else if (st.exTab === 'breaks' && r && r.breakOver) out.push({ u, k, r });
    }
  });
  return out.sort((a, b) => b.k.localeCompare(a.k) || a.u.name.localeCompare(b.u.name));
}
function exceptionCounts() { const keep = st.exTab, o = {}; ['missed', 'absent', 'late', 'offday', 'breaks'].forEach(t => { st.exTab = t; o[t] = exceptionRows().length; }); st.exTab = keep; return o; }
let exHost = null;
function renderExceptions(d, hostPane) {
  const pane = hostPane || document.getElementById('p-exceptions');
  if (!pane) return;
  if (pane.id !== 'p-exceptions' && document.getElementById('p-exceptions')) document.getElementById('p-exceptions').innerHTML = '';
  exHost = pane;
  const c = C(), rows = exceptionRows(), cn = exceptionCounts();
  const tabs = [['missed', 'Missed clock-out', cn.missed], ['absent', 'No attendance or leave', cn.absent], ['late', 'Late arrivals', cn.late], ['offday', 'Work on days off', cn.offday], ['breaks', 'Long breaks', cn.breaks]];
  const cols = [{ h: 'Person', v: x => Kit.personLink(x.u.id) }, { h: 'Date', v: x => esc(Kit.dlong(x.k)) }];
  if (st.exTab === 'missed') cols.push({ h: 'Clocked in', v: x => esc(c.hmOf(x.r.in, x.u.id)) }, { h: '', v: x => `<button type="button" class="pri sm" data-act="fixOut" data-arg="${esc(x.u.id + '|' + x.k)}">Fix clock-out</button>` });
  if (st.exTab === 'absent') cols.push({ h: '', v: x => `<span class="stack-btn"><button type="button" class="pri sm" data-act="addEntry" data-arg="${esc(x.u.id + '|' + x.k)}">Add attendance</button><button type="button" class="sec sm" data-act="addLeave" data-arg="${esc(x.u.id + '|' + x.k)}">Record leave</button></span>` });
  if (st.exTab === 'late') cols.push({ h: 'Arrived', v: x => esc(c.hmOf(x.r.in, x.u.id)) }, { h: 'Minutes late', cls: 'n', v: x => c.lateMin(x.r, x.u.id) }, { h: 'Shift', v: x => esc(c.shiftLabel(x.u.id, x.k)) });
  if (st.exTab === 'offday') cols.push({ h: 'Hours', cls: 'n', v: x => Kit.fmtH(c.hoursOf(x.r, x.u.id)) }, { h: 'Why off', v: x => (c.holOn(x.k, c.regOf(x.u.id)) ? Kit.tag('Holiday', 't-hol') : Kit.tag('Weekly off', 't-mute')) }, { h: 'Comp-off', cls: 'n', v: x => Kit.fmtD(c.toilRaw(x.r, x.u.id)) });
  if (st.exTab === 'breaks') cols.push({ h: 'Over the limit by', cls: 'n', v: x => x.r.breakOver + ' min' });
  const help = { missed: 'Clocked in but never clocked out. Fixing the time lets payroll count the day.', absent: 'Working days with no clock-in, no approved leave and no approved work-from-home. They count as absent (loss of pay) unless you add attendance or leave.', late: 'Arrivals after the shift start plus the grace period.', offday: 'Attendance on a holiday or weekly off. Overtime or comp-off may apply under your policy.', breaks: `Breaks longer than the limit set in Policies (${(D().settings || {}).maxBreak || 0} min).` }[st.exTab];
  pane.innerHTML = `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Attendance exceptions</h2><p style="margin:2px 0 0">${esc(help)}</p></div>
    <div><label>Look back</label><select data-f="days">${Kit.opts([[7, 'Last 7 days'], [14, 'Last 14 days'], [31, 'Last 31 days']], st.exDays)}</select></div></div>
    ${Kit.subtabs(tabs, st.exTab, 'exTab')}${Kit.table(cols, rows, { empty: 'No exceptions in this period.' })}</div>`;
  if (!pane.__b) {
    pane.__b = true;
    pane.addEventListener('change', e => { if (e.target.getAttribute('data-f') === 'days') { st.exDays = +e.target.value; renderExceptions(D(), exHost); } });
    UI.actions(pane, {
      exTab: t => { st.exTab = t; renderExceptions(D(), exHost); },
      fixOut: v => { const [uid, date] = v.split('|'); fixOutDialog(uid, date); },
      addEntry: v => { const [uid, date] = v.split('|'), u = D().users[uid];
        Kit.modal('Add attendance for ' + u.name, `<p style="margin:0">${esc(Kit.dlong(date))}. This is saved as a manual entry and the person is told.</p><div class="form-grid">${Kit.input('in', 'In', '', 'type="time" required')}${Kit.input('out', 'Out', '', 'type="time"')}${Kit.select('mode', 'Where', MODES, 'Office')}${Kit.input('brk', 'Break (minutes, optional)', '', 'type="number" min="0" max="240"')}${Kit.input('note', 'Note', '', '', 'span2')}</div>`,
          { onSubmit: v2 => Kit.send('manualEntry', { uid, date, in: v2.in, out: v2.out, mode: v2.mode, brk: v2.brk, note: v2.note }) }); },
      addLeave: v => { const [uid, date] = v.split('|'), u = D().users[uid];
        Kit.modal('Record leave for ' + u.name, `<p style="margin:0">${esc(Kit.dlong(date))}. The leave is approved straight away and taken from their balance.</p>${Kit.select('kind', 'Leave type', C().ltypes().map(t => t.name), '')}${Kit.input('reason', 'Reason', '', 'required')}`, { submit: 'Record leave', onSubmit: v2 => Kit.send('leaveFor', { uid, kind: v2.kind, from: date, to: date, reason: v2.reason }) }); },
    });
  }
}

/* ====================================================================== Roster */
const monday = k => { const dw = U.dow(k); return U.kAdd(k, dw === 0 ? -6 : 1 - dw); };
function cellLabel(uid, k) {
  const c = C(), s = c.shiftFor(uid, k), over = (D().roster[uid] || {})[k], hol = c.holOn(k, c.regOf(uid));
  const label = s.off ? 'Off' : (s.name || 'Default'); const lv = c.onLeave(uid, k);
  return `<button type="button" class="sec sm" data-act="cell" data-arg="${esc(uid + '|' + k)}" style="${over ? 'font-weight:800;border-color:var(--blue)' : ''}" title="${esc(c.shiftLabel(uid, k))}">${esc(label)}${lv ? ' \u00b7 L' : hol ? ' \u00b7 H' : ''}</button>`;
}
let roHost = null;
function renderRoster(d, hostPane) {
  const pane = hostPane || document.getElementById('p-roster');
  if (!pane) return;
  if (pane.id !== 'p-roster' && document.getElementById('p-roster')) document.getElementById('p-roster').innerHTML = '';
  roHost = pane;
  const c = C(), tdy = Kit.today();
  if (!st.rosterStart) st.rosterStart = monday(tdy);
  const month = st.rosterView === 'month', start = month ? st.rosterStart.slice(0, 7) + '-01' : st.rosterStart, n = month ? +U.monthEnd(start.slice(0, 7)).slice(8) : 7;
  const dates = Array.from({ length: n }, (_, i) => U.kAdd(start, i)), people = Kit.scopeUsers();
  const head = dates.map(k => `<th title="${esc(Kit.dlong(k))}">${esc(U.DOW[U.dow(k)].slice(0, 3))}<br>${+k.slice(8)}</th>`).join('');
  const rows = people.map(u => `<tr><td class="nowrap">${esc(u.name)}</td>${dates.map(k => `<td>${cellLabel(u.id, k)}</td>`).join('')}</tr>`).join('');
  const open = (d.openShifts || []).filter(o => o.status === 'open').sort((a, b) => a.date.localeCompare(b.date));
  const swaps = (d.swaps || []).filter(s => s.status === 'accepted');
  pane.innerHTML = `
    <div class="card"><div class="toolbar"><div><h2 style="margin:0">Roster</h2><p style="margin:2px 0 0">Click a cell to change someone's shift or day off. Bold cells differ from their usual shift.</p></div>
      <div class="btnrow"><button type="button" class="sec sm" data-act="prev">\u2190</button><b>${esc(month ? Kit.monthName(start.slice(0, 7)) : Kit.dshort(start) + ' \u2013 ' + Kit.dlong(U.kAdd(start, 6)))}</b><button type="button" class="sec sm" data-act="next">\u2192</button><button type="button" class="sec sm" data-act="today">Today</button>
      <select data-f="view" aria-label="View">${Kit.opts([['week', 'Week'], ['month', 'Month']], st.rosterView)}</select>${!month ? '<button type="button" class="sec sm" data-act="copyWeek">Copy last week</button>' : ''}</div></div>
      ${people.length ? `<div class="roster-grid"><table><thead><tr><th>Person</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>` : Kit.empty('You have no team members to roster.')}
      <div class="legend"><span>L on approved leave</span><span>H public holiday</span></div></div>
    <div class="card"><div class="sec-head"><h2>Shift swaps to approve</h2></div>${Kit.table([
      { h: 'Date', v: s => esc(Kit.dlong(s.date)) }, { h: 'Between', v: s => esc(Kit.nameOf(s.from) + ' \u2194 ' + Kit.nameOf(s.to)) },
      { h: 'Note', v: s => esc(s.note || '') },
      { h: '', v: s => `<span class="stack-btn"><button type="button" class="pri sm" data-act="swapYes" data-arg="${esc(s.id)}">Approve</button><button type="button" class="no sm" data-act="swapNo" data-arg="${esc(s.id)}">Reject</button></span>` }], swaps, { empty: 'No swaps are waiting for you.' })}</div>
    <div class="card"><div class="sec-head"><h2>Open shifts</h2><button type="button" class="sec sm" data-act="postOpen">Post an open shift</button></div>${Kit.table([
      { h: 'Date', v: o => esc(Kit.dlong(o.date)) }, { h: 'Shift', v: o => esc((c.shiftById(o.shift) || {}).name || '') }, { h: 'Location', v: o => esc(o.region) },
      { h: 'Filled', cls: 'n', v: o => o.assigned.length + ' / ' + o.slots },
      { h: 'Asked for it', v: o => (o.claims.length ? o.claims.map(cl => `<button type="button" class="link sm" data-act="assign" data-arg="${esc(o.id + '|' + cl.uid)}">${esc(Kit.nameOf(cl.uid))}</button>`).join(' ') : '<span class="mute">Nobody yet</span>') },
      { h: '', v: o => `<button type="button" class="link sm" data-act="closeOpen" data-arg="${esc(o.id)}">Close</button>` }], open, { empty: 'No open shifts.' })}
      <p class="note">Click a name to give them the shift.</p></div>`;
  bindRoster(pane);
}
function cellDialog(uid, k) {
  const u = D().users[uid], over = (D().roster[uid] || {})[k] || '';
  Kit.modal(`${u.name} \u00b7 ${Kit.dlong(k)}`, `${Kit.select('value', 'Shift', [['', 'Usual shift' + (Kit.shiftName(u.shift) ? ' (' + Kit.shiftName(u.shift) + ')' : '')], ['off', 'Day off']].concat(Kit.shifts().map(s => [s.id, s.name + ' ' + s.start + '\u2013' + s.end])), over)}
    ${Kit.input('repeat', 'Apply to this many days in a row', 1, 'type="number" min="1" max="31"')}`,
  { onSubmit: async v => { let ok = true; for (let i = 0; i < Math.min(31, Math.max(1, +v.repeat || 1)) && ok; i++) ok = await Kit.send('roster', { uid, date: U.kAdd(k, i), value: v.value }); return ok; } });
}
function bindRoster(pane) {
  if (pane.__b) return; pane.__b = true;
  pane.addEventListener('change', e => { if (e.target.getAttribute('data-f') === 'view') { st.rosterView = e.target.value; renderRoster(D(), roHost); } });
  const step = dir => { if (st.rosterView === 'month') st.rosterStart = U.kAdd(st.rosterStart.slice(0, 7) + '-01', dir > 0 ? 32 : -1).slice(0, 7) + '-01'; else st.rosterStart = U.kAdd(st.rosterStart, 7 * dir); renderRoster(D(), roHost); };
  UI.actions(pane, {
    prev: () => step(-1), next: () => step(1), today: () => { st.rosterStart = monday(Kit.today()); renderRoster(D(), roHost); },
    cell: v => { const [uid, k] = v.split('|'); cellDialog(uid, k); },
    copyWeek: async () => {
      const prev = U.kAdd(st.rosterStart, -7), items = [];
      Kit.scopeUsers().forEach(u => { for (let i = 0; i < 7; i++) { const v = (D().roster[u.id] || {})[U.kAdd(prev, i)]; if (v) items.push({ uid: u.id, date: U.kAdd(st.rosterStart, i), value: v }); } });
      if (!items.length) { Kit.toast('Last week has no changes to copy.', 'err'); return; }
      if (!(await Kit.confirm('Copy last week', `Copy ${items.length} shift change${items.length === 1 ? '' : 's'} from last week to this week?`, 'Copy'))) return;
      for (const it of items.slice(0, 200)) { if (!Kit.ok(await Kit.act('roster', it))) break; }
    },
    swapYes: id => Kit.act('swapDecide', { id, status: 'approved' }), swapNo: id => Kit.act('swapDecide', { id, status: 'rejected' }),
    assign: v => { const [id, uid] = v.split('|'); Kit.act('openAssign', { id, uid }); }, closeOpen: id => Kit.act('openClose', { id }),
    postOpen: () => Kit.modal('Post an open shift', `<div class="form-grid">${Kit.input('date', 'Date', Kit.today(), 'type="date" required')}${Kit.select('shift', 'Shift', Kit.shifts().map(s => [s.id, s.name + ' ' + s.start + '\u2013' + s.end]), '')}${Kit.select('region', 'Location', Kit.locs(), (D().users[D().me] || {}).region)}${Kit.input('slots', 'People needed', 1, 'type="number" min="1" max="20"')}${Kit.input('note', 'Note', '', '', 'span2')}</div><p class="note" style="margin:0">Everyone at that location is told. People who want it ask, and you choose.</p>`, { submit: 'Post', onSubmit: v => Kit.send('openPost', { date: v.date, shift: v.shift, region: v.region, slots: v.slots, note: v.note }) }),
  });
}

/* ====================================================================== Delegation */
function renderDelegation(d) {
  const pane = document.getElementById('p-delegation'), me = d.users[d.me], cur = me && me.delegate, tdy = Kit.today();
  const toMe = Object.values(d.users).filter(u => u.delegate && u.delegate.to === d.me);
  const others = Kit.allUsers().filter(u => u.id !== d.me && (u.role !== 'staff'));
  const pool = others.length ? others : Kit.allUsers().filter(u => u.id !== d.me);
  pane.innerHTML = `
    <div class="card" style="max-width:760px"><h2>Backup approver</h2><p>When you are away, choose a colleague who can approve your team's requests. They only see and decide requests while the dates below apply.</p>
      ${cur ? `<div class="banner-inline ${cur.until >= tdy ? 'good' : ''}" style="margin-bottom:12px">Your approvals go to <b>${esc(Kit.nameOf(cur.to))}</b> from ${esc(Kit.dlong(cur.from))} to ${esc(Kit.dlong(cur.until))}.${cur.until < tdy ? ' (This has ended.)' : ''}</div>` : ''}
      <form id="dgForm" novalidate><div class="form-grid">${Kit.select('to', 'Colleague', Kit.peopleOpts(pool, 'Choose a colleague'), cur ? cur.to : '')}${Kit.input('from', 'From', cur ? cur.from : tdy, 'type="date"')}${Kit.input('until', 'Until', cur ? cur.until : U.kAdd(tdy, 7), 'type="date"')}</div>
      <div class="btnrow" style="margin-top:12px"><button type="submit" class="pri">Save</button>${cur ? '<button type="button" class="no" data-act="clear">Remove delegation</button>' : ''}</div><div id="dgMsg" class="msg" hidden></div></form></div>
    <div class="card" style="max-width:760px"><h2>Delegated to you</h2>${Kit.table([{ h: 'From', v: u => esc(u.name) }, { h: 'Dates', v: u => esc(Kit.dshort(u.delegate.from) + ' \u2013 ' + Kit.dlong(u.delegate.until)) }, { h: 'Status', v: u => (u.delegate.from <= tdy && u.delegate.until >= tdy ? Kit.tag('Active now', 't-ok') : u.delegate.until < tdy ? Kit.tag('Ended', 't-mute') : Kit.tag('Upcoming', 't-blue')) }], toMe, { empty: 'Nobody has delegated approvals to you.' })}</div>`;
  if (!pane.__b) {
    pane.__b = true;
    pane.addEventListener('submit', e => { e.preventDefault(); const v = Kit.read(e.target); Kit.act('delegate', { to: v.to, from: v.from, until: v.until }, { msgId: 'dgMsg' }); });
    UI.actions(pane, { clear: () => Kit.act('delegate', { to: '' }) });
  }
}

window.Pages = window.Pages || {};
window.Pages.renderTeamExceptions = renderExceptions;
window.Pages.renderRoster = renderRoster;

App.registerRoute('team', { render: d => d && d.auth && renderTeam(d) });
App.registerRoute('exceptions', { render: d => d && d.auth && renderExceptions(d) });
App.registerRoute('roster', { render: d => d && d.auth && renderRoster(d) });
App.registerRoute('delegation', { render: d => d && d.auth && renderDelegation(d) });
