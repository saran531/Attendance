/* pages/policies.js — attendance rules, shifts, group policies, leave types, holidays, blackout dates and approval workflow. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const U = window.AttUtil;
const esc = Kit.esc;

const D = () => App.D;
const S = () => D().settings || {};
/* The main Policies page has every tab. HR Shifts, HR Holidays and Approval workflows are the same screens opened on one tab. */
const CTX = {};
const ONLY = { 'p-hr-shifts': 'shifts', 'p-hr-holidays': 'holidays', 'p-adm-workflows': 'approvals' };
const ctxOf = id => (CTX[id] = CTX[id] || { tab: 'attendance' });
let holYear = '', holRegion = '';
const DAYS = U.DOW;

const can = () => Kit.has('settings.manage') || Kit.has('policy.manage');
const tabsFor = () => [['attendance', 'Attendance rules'], ['shifts', 'Shifts'], ['groups', 'Group policies'], ['leave', 'Leave types'], ['blackout', 'Blackout dates']]
  .concat(Kit.has('holidays.manage') ? [['holidays', 'Holidays']] : []).concat([['approvals', 'Approval workflow']]);
const num = v => (v === '' || v == null ? '' : v);

/* ---------- attendance rules */
function attendanceTab() {
  const s = S(), w = s.workdays || [1, 2, 3, 4, 5], dis = can() ? '' : 'disabled';
  const n = (name, label, val, extra) => Kit.input(name, label, num(val), `type="number" step="any" min="0" ${dis} ${extra || ''}`);
  return `<form class="card" id="attForm" novalidate><h2>Working time</h2>
    <div class="form-grid">${Kit.input('start', 'Default start time', s.start, `type="time" ${dis}`)}${n('grace', 'Grace period (minutes)', s.grace)}${n('hours', 'Standard hours per day', s.hours)}
      ${n('halfDayHours', 'Half day if under (hours, 0 = off)', s.halfDayHours)}${n('minHours', 'Absent if under (hours, 0 = off)', s.minHours)}${n('lateMarks', 'Late arrivals that cost half a day (0 = off)', s.lateMarks)}</div>
    <h3 style="margin-top:16px">Working days and weekly offs</h3><div class="btnrow">${DAYS.map((d, i) => `<label class="ck"><input type="checkbox" name="workdays[]" value="${i}" ${w.includes(i) ? 'checked' : ''} ${dis}> ${d}</label>`).join('')}</div>
    <p class="note">Days that are not ticked are weekly offs. Rosters and shifts can override a single day. A shift that ends after midnight is treated as overnight automatically.</p>
    <h3 style="margin-top:16px">Breaks</h3><div class="form-grid">${n('defBreak', 'Default break deducted (minutes)', s.defBreak)}${n('minBreak', 'Minimum break always deducted (minutes)', s.minBreak)}${n('maxBreak', 'Warn managers when a break is longer than (minutes, 0 = off)', s.maxBreak)}</div>
    <h3 style="margin-top:16px">Overtime and comp-off</h3><div class="form-grid">${n('otMin', 'Overtime starts after (minutes past shift)', s.otMin)}${n('otRate', 'Overtime rate (x)', s.otRate)}${n('offDayRate', 'Off-day rate (x)', s.offDayRate)}${n('toilExpiry', 'Comp-off valid for (days, 0 = never expires)', s.toilExpiry)}</div>
    <div class="btnrow" style="margin-top:10px">${Kit.check('otApproval', 'Overtime needs manager approval', s.otApproval).replace('<input', `<input ${dis}`)}${Kit.check('toil', 'Working a day off earns comp-off', s.toil).replace('<input', `<input ${dis}`)}${Kit.check('toilApproval', 'Comp-off needs manager approval', s.toilApproval).replace('<input', `<input ${dis}`)}</div>
    <h3 style="margin-top:16px">Clocking and alerts</h3><div class="form-grid">${n('corrLimit', 'Corrections per person per month (0 = no limit)', s.corrLimit)}${n('alertRate', 'Flag attendance below (%)', s.alertRate)}${n('lateLimit', 'Flag this many late arrivals a month', s.lateLimit)}</div>
    <div class="btnrow" style="margin-top:10px">${Kit.check('multiPunch', 'Allow several clock-ins a day', s.multiPunch).replace('<input', `<input ${dis}`)}${Kit.check('reqCountsPresent', 'Approved work-from-home and on-duty count as present', s.reqCountsPresent !== false).replace('<input', `<input ${dis}`)}</div>
    ${can() ? '<div class="btnrow" style="margin-top:14px"><button type="submit" class="pri">Save rules</button></div>' : ''}<div id="attMsg" class="msg" hidden></div></form>`;
}

/* ---------- shifts */
function shiftsTab() {
  const list = S().shifts || [], users = Kit.allUsers();
  return `<div class="card"><div class="sec-head"><h2>Shifts</h2>${can() ? '<button type="button" class="pri sm" data-act="shiftAdd">Add shift</button>' : ''}</div>
    <p class="note" style="margin:0 0 8px">Assign a shift to a person on their profile. Managers can change single days in the roster.</p>
    ${Kit.table([{ h: 'Shift', v: s => `<span class="strong">${esc(s.name)}</span>` }, { h: 'Time', v: s => esc(s.start + ' \u2013 ' + s.end) + (U.toMin(s.end) <= U.toMin(s.start) ? ' ' + Kit.tag('Overnight', 't-blue') : '') },
      { h: 'Grace', cls: 'n', v: s => esc(s.grace) + ' min' }, { h: 'Hours', cls: 'n', v: s => esc(s.hours) }, { h: 'People', cls: 'n', v: s => users.filter(u => u.shift === s.id).length },
      { h: '', v: s => (can() ? `<span class="stack-btn"><button type="button" class="link sm" data-act="shiftEdit" data-arg="${esc(s.id)}">Edit</button><button type="button" class="link sm" data-act="shiftDel" data-arg="${esc(s.id)}">Delete</button></span>` : '') }], list, { empty: 'No shifts yet. Everyone follows the default working hours.' })}</div>`;
}
function shiftDialog(id) {
  const s = id ? S().shifts.find(x => x.id === id) : { name: '', start: '09:00', end: '18:00', grace: 10, hours: 8 };
  Kit.modal(id ? 'Edit shift' : 'Add shift', `<div class="form-grid">${Kit.input('name', 'Name', s.name, 'required')}${Kit.input('start', 'Starts', s.start, 'type="time" required')}${Kit.input('end', 'Ends', s.end, 'type="time" required')}${Kit.input('grace', 'Grace (minutes)', s.grace, 'type="number" min="0"')}${Kit.input('hours', 'Paid hours', s.hours, 'type="number" step="any" min="1" max="14"')}</div><p class="note" style="margin:0">If it ends before it starts (for example 22:00 to 06:00) it runs overnight.</p>`,
    { onSubmit: v => Kit.send(id ? 'shiftSave' : 'shiftAdd', { id, name: v.name, start: v.start, end: v.end, grace: v.grace, hours: v.hours }) });
}

/* ---------- group policies */
const POL_FIELDS = [['start', 'Start time', 'time'], ['grace', 'Grace (min)', 'number'], ['hours', 'Hours per day', 'number'], ['defBreak', 'Default break (min)', 'number'], ['otMin', 'Overtime after (min)', 'number'], ['otRate', 'Overtime rate (x)', 'number'], ['halfDayHours', 'Half day if under (h)', 'number'], ['minHours', 'Absent if under (h)', 'number'], ['lateMarks', 'Late marks per half day', 'number']];
function groupsTab() {
  const list = S().policies || [];
  const who = m => [m.dept && 'Department ' + m.dept, m.region && 'Location ' + m.region, m.role && 'Role ' + (Kit.ROLE[m.role] || m.role), m.uid && Kit.nameOf(m.uid)].filter(Boolean).join(', ');
  const what = s => POL_FIELDS.filter(f => s[f[0]] !== undefined).map(f => f[1] + ' ' + s[f[0]]).concat(s.workdays ? ['Days ' + s.workdays.map(d => DAYS[d]).join(' ')] : []).join(' \u00b7 ');
  return `<div class="card"><div class="sec-head"><h2>Group policies</h2>${can() ? '<button type="button" class="pri sm" data-act="polAdd">Add policy</button>' : ''}</div>
    <p class="note" style="margin:0 0 8px">Change the rules for one department, location, role or person. The most specific match wins (person, then role, department, location).</p>
    ${Kit.table([{ h: 'Policy', v: p => `<span class="strong">${esc(p.name)}</span>` }, { h: 'Applies to', v: p => esc(who(p.match)) }, { h: 'Rules changed', v: p => esc(what(p.set)) },
      { h: '', v: p => (can() ? `<span class="stack-btn"><button type="button" class="link sm" data-act="polEdit" data-arg="${esc(p.id)}">Edit</button><button type="button" class="link sm" data-act="polDel" data-arg="${esc(p.id)}">Delete</button></span>` : '') }], list, { empty: 'No group policies. Everyone follows the organisation rules.' })}</div>`;
}
function policyDialog(id) {
  const list = S().policies || [], cur = id ? list.find(p => p.id === id) : { name: '', match: {}, set: {} }, m = cur.match, st = cur.set;
  const wd = st.workdays || [1, 2, 3, 4, 5];
  Kit.modal(id ? 'Edit policy' : 'Add policy', `${Kit.input('name', 'Name', cur.name, 'required')}
    <h3>Applies to (choose at least one)</h3><div class="form-grid">${Kit.select('dept', 'Department', [['', 'Any']].concat(Kit.depts()), m.dept)}${Kit.select('region', 'Location', [['', 'Any']].concat(Kit.locs()), m.region)}${Kit.select('role', 'Role', [['', 'Any'], ['staff', 'Employee'], ['manager', 'Manager'], ['hr', 'HR'], ['admin', 'Administrator']], m.role)}${Kit.select('uid', 'Person', Kit.peopleOpts(Kit.allUsers(), 'Anyone'), m.uid)}</div>
    <h3>Rules that change (leave empty to keep the organisation rule)</h3><div class="form-grid">${POL_FIELDS.map(f => Kit.input(f[0], f[1], st[f[0]] === undefined ? '' : st[f[0]], `type="${f[2]}" ${f[2] === 'number' ? 'step="any" min="0"' : ''}`)).join('')}</div>
    <label class="ck"><input type="checkbox" name="wdOn" ${st.workdays ? 'checked' : ''}> Change working days</label><div class="btnrow">${DAYS.map((d, i) => `<label class="ck"><input type="checkbox" name="wd[]" value="${i}" ${wd.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div>`,
  { wide: true, onSubmit: v => {
    const set = {}; POL_FIELDS.forEach(f => { if (v[f[0]] !== '' && v[f[0]] != null) set[f[0]] = v[f[0]]; }); if (v.wdOn) set.workdays = (v.wd || []).map(Number);
    const match = {}; ['dept', 'region', 'role', 'uid'].forEach(k => { if (v[k]) match[k] = v[k]; });
    const entry = { id: id || undefined, name: v.name, match, set }, next = id ? list.map(p => (p.id === id ? entry : p)) : list.concat([entry]);
    return Kit.send('policySave', { list: next });
  } });
}

/* ---------- leave types */
function leaveTab() {
  const list = App.C.ltypes();
  return `<div class="card"><div class="sec-head"><h2>Leave types</h2><div class="btnrow">${Kit.has('data.manage') ? '<button type="button" class="sec sm" data-act="leaveTpl">Start from a template</button>' : ''}${can() ? '<button type="button" class="pri sm" data-act="ltAdd">Add leave type</button>' : ''}</div></div>
    <p class="note" style="margin:0 0 8px">Casual, sick, earned, unpaid, comp-off and any other type you need. Half-day leave works for every type.</p>
    ${Kit.table([{ h: 'Name', v: t => `<span class="strong">${esc(t.name)}</span>` + (t.toil ? ' ' + Kit.tag('Comp-off', 't-blue') : '') },
      { h: 'Days a year', cls: 'n', v: t => (t.toil ? 'Earned' : t.days == null ? '\u221e' : esc(t.days)) + (t.accrue ? ' (monthly)' : '') },
      { h: 'Carry forward', cls: 'n', v: t => esc(t.carry || 0) }, { h: 'Paid', v: t => (t.paid === false ? Kit.tag('Unpaid', 't-mute') : Kit.tag('Paid', 't-ok')) },
      { h: 'Notice (days)', cls: 'n', v: t => esc(t.notice || 0) }, { h: 'Max in a row', cls: 'n', v: t => esc(t.maxRun || '\u2013') }, { h: 'Document after', cls: 'n', v: t => (t.certDays ? esc(t.certDays) + ' days' : '\u2013') },
      { h: '', v: (t, i) => (can() ? `<span class="stack-btn"><button type="button" class="link sm" data-act="ltEdit" data-arg="${i}">Edit</button><button type="button" class="link sm" data-act="ltDel" data-arg="${i}">Delete</button></span>` : '') }], list, { empty: 'No leave types yet.' })}</div>`;
}
function leaveDialog(i) {
  const list = App.C.ltypes(), t = i != null ? list[i] : { name: '', days: 12, carry: 0, accrue: false, paid: true, toil: false, notice: 0, maxRun: 0, certDays: 0 };
  Kit.modal(i != null ? 'Edit leave type' : 'Add leave type', `<div class="form-grid">${Kit.input('name', 'Name', t.name, 'required')}${Kit.input('days', 'Days per year (empty = unlimited)', t.days == null ? '' : t.days, 'type="number" step="any" min="0"')}
    ${Kit.input('carry', 'Carry forward up to (days)', t.carry || 0, 'type="number" step="any" min="0"')}${Kit.input('notice', 'Notice needed (days)', t.notice || 0, 'type="number" min="0"')}${Kit.input('maxRun', 'Most working days in a row (0 = no limit)', t.maxRun || 0, 'type="number" min="0"')}${Kit.input('certDays', 'Needs a document after (days, 0 = never)', t.certDays || 0, 'type="number" min="0"')}</div>
    <div class="btnrow">${Kit.check('paid', 'Paid leave', t.paid !== false)}${Kit.check('accrue', 'Earned monthly through the year', t.accrue)}${Kit.check('toil', 'This is the comp-off (replacement leave) type', t.toil)}</div>`,
  { onSubmit: v => { const row = { name: v.name, days: v.days, carry: v.carry, accrue: v.accrue, paid: v.paid, toil: v.toil, notice: v.notice, maxRun: v.maxRun, certDays: v.certDays }, base = list.map(x => ({ ...x, was: x.name })); if (i != null) base[i] = { ...row, was: list[i].name }; else base.push(row); return Kit.send('leaveTypes', { list: base }); } });
}
async function templateDialog() {
  const res = await Kit.act('seedList', {}); if (!Kit.ok(res)) return; const files = res.data || [];
  if (!files.length) { Kit.toast('No templates are installed on the server.', 'err'); return; }
  Kit.modal('Start from a template', `${Kit.select('name', 'Template', files.map(f => [f.name, f.title + (f.note ? ' \u2013 ' + f.note : '')]), files[0].name)}<label class="ck"><input type="checkbox" name="replace"> Replace my current leave types</label><p class="note" style="margin:0">Review the numbers afterwards so they match your own policy.</p>`,
    { submit: 'Load', onSubmit: v => Kit.send('seedApply', { name: v.name, replace: v.replace }) });
}

/* ---------- holidays */
function holidaysTab() {
  const all = Object.values(D().holidays || {}), years = [...new Set(all.map(h => h.date.slice(0, 4)).concat([Kit.today().slice(0, 4)]))].sort();
  if (!holYear) holYear = Kit.today().slice(0, 4);
  const rows = all.filter(h => h.date.startsWith(holYear) && (!holRegion || h.region === holRegion)).sort((a, b) => a.date.localeCompare(b.date));
  return `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Holidays</h2></div><div class="btnrow">${Kit.has('data.manage') ? '<button type="button" class="sec sm" data-act="holTpl">Start from a template</button>' : ''}<button type="button" class="sec sm" data-act="holImport">Import CSV</button><button type="button" class="pri sm" data-act="holAdd">Add holiday</button></div></div>
    <div class="filters" style="margin:10px 0"><div><label>Year</label><select data-f="holYear">${Kit.opts(years, holYear)}</select></div><div><label>Location</label><select data-f="holRegion">${Kit.opts([['', 'All']].concat(Kit.locs()), holRegion)}</select></div></div>
    ${Kit.table([{ h: 'Date', v: h => esc(Kit.dlong(h.date)) }, { h: 'Holiday', v: h => esc(h.name) }, { h: 'Location', v: h => esc(h.region) }, { h: 'Type', v: h => esc(h.type || '') }, { h: '', v: h => `<button type="button" class="link sm" data-act="holDel" data-arg="${esc(h.id)}">Remove</button>` }], rows, { empty: 'No holidays for this selection.' })}</div>`;
}
function holImportDialog() {
  let rows = [];
  Kit.modal('Import holidays', `<p class="note" style="margin:0">Columns: <b>Date (YYYY-MM-DD), Name, Location, Type</b>. Location must match one of yours.</p><input type="file" id="hiFile" accept=".csv,text/csv">${Kit.textarea('csv', 'Or paste rows', '', 'id="hiText"')}<div id="hiInfo" class="note"></div>`,
    { submit: 'Import', onOpen: d => { const pv = () => { rows = Kit.parseCsv(d.querySelector('#hiText').value); d.querySelector('#hiInfo').textContent = rows.length + ' rows read.'; }; d.querySelector('#hiText').addEventListener('input', pv); d.querySelector('#hiFile').addEventListener('change', async e => { if (e.target.files[0]) { d.querySelector('#hiText').value = await Kit.readFile(e.target.files[0]); pv(); } }); },
      onSubmit: () => (rows.length ? Kit.send('holImport', { rows }) : (UI.msg('kitMsg', 'Add some rows first.', 'err'), false)) });
}

/* ---------- blackout dates */
function blackoutTab() {
  const list = S().blackouts || [];
  return `<div class="card"><div class="sec-head"><h2>Blackout dates</h2>${can() ? '<button type="button" class="pri sm" data-act="boAdd">Add period</button>' : ''}</div><p class="note" style="margin:0 0 8px">Leave cannot be requested on these dates (for example audit week or year-end).</p>
    ${Kit.table([{ h: 'From', v: b => esc(Kit.dlong(b.from)) }, { h: 'To', v: b => esc(Kit.dlong(b.to)) }, { h: 'Reason', v: b => esc(b.reason || '') }, { h: 'Applies to', v: b => esc((b.types || []).length ? b.types.join(', ') : 'All leave types') },
      { h: '', v: (b, i) => (can() ? `<button type="button" class="link sm" data-act="boDel" data-arg="${i}">Remove</button>` : '') }], list, { empty: 'No blackout dates.' })}</div>`;
}

/* ---------- approval workflow */
function approvalsTab() {
  const s = S(), L = s.levels || {}, dis = can() ? '' : 'disabled';
  const row = (k, label) => `<tr><td data-l="Request">${esc(label)}</td><td data-l="Approval levels"><select name="lvl_${k}" ${dis}>${Kit.opts([[1, 'One approver (manager)'], [2, 'Two levels (manager, then HR or admin)']], +L[k] || 1)}</select></td></tr>`;
  return `<form class="card" id="wfForm" novalidate><h2>Approval workflow</h2>
    <p class="note" style="margin:0 0 8px">With two levels, the manager approves first. Someone with the final-approval right (HR and administrators by default) then gives the final decision.</p>
    <div class="scroll"><table class="stack"><thead><tr><th>Request</th><th>Levels</th></tr></thead><tbody>${row('lv', 'Leave')}${row('cr', 'Attendance corrections')}${row('ot', 'Overtime')}${row('rq', 'Work from home, on-duty and short leave')}${row('co', 'Comp-off')}</tbody></table></div>
    <div class="form-grid" style="margin-top:12px">${Kit.input('leaveL2Days', 'Leave of this many working days or more always needs two levels (0 = off)', s.leaveL2Days || 0, `type="number" min="0" ${dis}`)}${Kit.input('escalateHours', 'Remind and escalate a request left waiting for (hours, 0 = off)', s.escalateHours || 0, `type="number" min="0" ${dis}`)}</div>
    <div style="margin-top:10px">${Kit.check('rejectReason', 'A reason is required when rejecting a request', s.rejectReason).replace('<input', `<input ${dis}`)}</div>
    <div style="margin-top:6px">${Kit.check('mgrSignoff', 'Managers must sign off their team at month-end before HR can verify the month', s.mgrSignoff).replace('<input', `<input ${dis}`)}<p class="note" style="margin:2px 0 0">Managers sign off from Month-end payroll once their team has no open items.</p></div>
    ${can() ? '<div class="btnrow" style="margin-top:14px"><button type="submit" class="pri">Save workflow</button></div>' : ''}<div id="wfMsg" class="msg" hidden></div></form>`;
}

function render(d, id) {
  id = id || 'p-policies';
  const pane = document.getElementById(id), tabs = tabsFor(), cx = ctxOf(id), only = ONLY[id];
  if (!pane) return;
  if (id === 'p-hr-shifts' && Kit.has('roster.manage')) {
    const shiftTabs = [['shifts', 'Shifts'], ['roster', 'Team roster & swaps']];
    if (!shiftTabs.some(t => t[0] === cx.tab)) cx.tab = 'shifts';
    const isRos = cx.tab === 'roster';
    pane.innerHTML = `<div class="card" style="padding-bottom:6px"><h2 style="margin-bottom:4px">Shift management</h2>${Kit.subtabs(shiftTabs, cx.tab, 'tab')}</div>`
      + (isRos ? '<div id="hrShiftRosHost"></div>' : shiftsTab());
    ['p-policies'].concat(Object.keys(ONLY)).forEach(o => { if (o !== id) { const p = document.getElementById(o); if (p) p.innerHTML = ''; } });
    bind(pane);
    if (isRos && window.Pages && window.Pages.renderRoster) window.Pages.renderRoster(d, document.getElementById('hrShiftRosHost'));
    return;
  }
  if (only) cx.tab = only;
  if (!tabs.some(t => t[0] === cx.tab)) cx.tab = 'attendance';
  const tab = cx.tab;
  const body = { attendance: attendanceTab, shifts: shiftsTab, groups: groupsTab, leave: leaveTab, holidays: holidaysTab, blackout: blackoutTab, approvals: approvalsTab }[tab]();
  const heading = only ? `<div class="card" style="padding-bottom:6px"><h2 style="margin-bottom:4px">${esc((tabs.find(t => t[0] === tab) || [0, 'Policy'])[1])}</h2></div>`
    : `<div class="card" style="padding-bottom:6px"><h2 style="margin-bottom:4px">Attendance and leave policy</h2>${Kit.subtabs(tabs, tab, 'tab')}</div>`;
  pane.innerHTML = heading + body;
  ['p-policies'].concat(Object.keys(ONLY)).forEach(o => { if (o !== id) { const p = document.getElementById(o); if (p) p.innerHTML = ''; } });
  bind(pane);
}

function bind(pane) {
  if (pane.__b) return; pane.__b = true;
  pane.addEventListener('submit', async e => {
    e.preventDefault(); const v = Kit.read(e.target);
    if (e.target.id === 'attForm') {
      const patch = {}; ['start', 'grace', 'hours', 'halfDayHours', 'minHours', 'lateMarks', 'defBreak', 'otMin', 'otRate', 'offDayRate', 'toilExpiry', 'corrLimit', 'alertRate', 'lateLimit'].forEach(k => { if (v[k] !== '' && v[k] != null) patch[k] = v[k]; });
      patch.workdays = (v.workdays || []).map(Number); ['otApproval', 'toil', 'multiPunch', 'reqCountsPresent'].forEach(k => { patch[k] = !!v[k]; });
      if (!Kit.ok(await Kit.act('settings', { patch }, { msgId: 'attMsg' }))) return;
      await Kit.act('settingsMore', { patch: { minBreak: v.minBreak || 0, maxBreak: v.maxBreak || 0, toilApproval: !!v.toilApproval } }, { msgId: 'attMsg' });
    }
    if (e.target.id === 'wfForm') {
      const levels = {}; ['lv', 'cr', 'ot', 'rq', 'co'].forEach(k => { levels[k] = +v['lvl_' + k] || 1; });
      if (!Kit.ok(await Kit.act('settings', { patch: { leaveL2Days: v.leaveL2Days || 0, escalateHours: v.escalateHours || 0 } }, { msgId: 'wfMsg' }))) return;
      await Kit.act('settingsMore', { patch: { levels, rejectReason: !!v.rejectReason, mgrSignoff: !!v.mgrSignoff } }, { msgId: 'wfMsg' });
    }
  });
  pane.addEventListener('change', e => { if (e.target.closest && e.target.closest('#hrShiftRosHost')) return; const f = e.target.getAttribute && e.target.getAttribute('data-f'); if (!f) return; if (f === 'holYear') holYear = e.target.value; else holRegion = e.target.value; render(D(), pane.id); });
  UI.actions(pane, {
    tab: t => { ctxOf(pane.id).tab = t; render(D(), pane.id); },
    shiftAdd: () => shiftDialog(''), shiftEdit: id => shiftDialog(id),
    shiftDel: async id => { if (await Kit.confirm('Delete shift', 'Delete this shift? It is removed from every person and roster that uses it.', 'Delete')) Kit.act('shiftDel', { id }); },
    polAdd: () => policyDialog(''), polEdit: id => policyDialog(id),
    polDel: async id => { if (await Kit.confirm('Delete policy', 'Delete this group policy?', 'Delete')) Kit.act('policySave', { list: (S().policies || []).filter(p => p.id !== id) }); },
    ltAdd: () => leaveDialog(null), ltEdit: i => leaveDialog(+i), leaveTpl: templateDialog,
    ltDel: async i => { const list = App.C.ltypes(); if (await Kit.confirm('Delete leave type', `Delete ${list[+i].name}? Existing requests of this type stay in the history.`, 'Delete')) Kit.act('leaveTypes', { list: list.filter((_, k) => k !== +i).map(x => ({ ...x, was: x.name })) }); },
    holAdd: () => Kit.modal('Add holiday', `<div class="form-grid">${Kit.input('date', 'Date', Kit.today(), 'type="date" required')}${Kit.input('name', 'Name', '', 'required')}${Kit.select('region', 'Location', Kit.locs(), Kit.locs()[0])}${Kit.input('type', 'Type', 'Public')}</div>`, { onSubmit: v => Kit.send('holAdd', { date: v.date, name: v.name, region: v.region, type: v.type }) }),
    holDel: async id => { if (await Kit.confirm('Remove holiday', 'Remove this holiday?', 'Remove')) Kit.act('holDel', { id }); },
    holImport: holImportDialog,
    holTpl: async () => { const res = await Kit.act('seedList', {}); if (!Kit.ok(res)) return; const f = (res.data || []).filter(x => x.type === 'holidays'); if (!f.length) { Kit.toast('No holiday templates are installed.', 'err'); return; } Kit.modal('Holiday template', Kit.select('name', 'Template', f.map(x => [x.name, x.title]), f[0].name) + '<p class="note" style="margin:0">Only locations you already created are filled. Check the dates against official notices.</p>', { submit: 'Load', onSubmit: v => Kit.send('seedApply', { name: v.name }) }); },
    boAdd: () => Kit.modal('Add blackout period', `<div class="form-grid">${Kit.input('from', 'From', Kit.today(), 'type="date" required')}${Kit.input('to', 'To', Kit.today(), 'type="date" required')}${Kit.input('reason', 'Reason', '', '', 'span2')}</div><h3>Leave types affected (none ticked = all)</h3><div class="btnrow">${App.C.ltypes().map(t => `<label class="ck"><input type="checkbox" name="types[]" value="${esc(t.name)}"> ${esc(t.name)}</label>`).join('')}</div>`, { onSubmit: v => Kit.send('blackoutSave', { list: (S().blackouts || []).concat([{ from: v.from, to: v.to, reason: v.reason, types: v.types || [] }]) }) }),
    boDel: async i => { if (await Kit.confirm('Remove blackout period', 'Remove this period?', 'Remove')) Kit.act('blackoutSave', { list: (S().blackouts || []).filter((_, k) => k !== +i) }); },
  });
}

App.registerRoute('policies', { render: d => d && d.auth && render(d, 'p-policies') });
App.registerRoute('hr-shifts', { render: d => d && d.auth && render(d, 'p-hr-shifts') });
App.registerRoute('hr-holidays', { render: d => d && d.auth && render(d, 'p-hr-holidays') });
App.registerRoute('adm-workflows', { render: d => d && d.auth && render(d, 'p-adm-workflows') });
