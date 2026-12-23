/* pages/hr-dashboard.js — HR dashboard: headcount, today's attendance, approvals, exceptions, month-end readiness,
   leave balances, onboarding and leavers. Everything is computed from the state the person is already allowed to see. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const U = window.AttUtil;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
let checks = null, checksMonth = '', loading = false;
let dash = null, dashLoading = false, dashFetchAt = 0; // server aggregation from hrDashboard (lib/ops.js); client state is the fallback

const prevMonth = () => U.kAdd(Kit.today().slice(0, 7) + '-01', -1).slice(0, 7);
const STEPS = [['open', 'Open', 'Records being completed'], ['prepared', 'Prepared', 'HR reviews exceptions'], ['verified', 'Verified', 'Nothing outstanding'], ['locked', 'Finalized', 'Locked for payroll']];
const KEY_TAG = { in: ['Working', 't-ok'], late: ['Late', 't-late'], break: ['On Break', 't-lv'], out: ['Clocked out', 't-mute'], leave: ['On leave', 't-lv'], off: ['Day off', 't-mute'], absent: ['Absent', 't-no'], notin: ['Not clocked in', 't-warn'] };
const WATCH_ORDER = { absent: 0, late: 1, break: 2, in: 3, notin: 4, out: 5, leave: 6 };

const tile = (value, label, note, route) => {
  const inner = `<b>${esc(value)}</b><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}`;
  return route ? `<div class="tile link-tile" data-act="go" data-arg="${esc(route)}" role="button" tabindex="0">${inner}</div>` : `<div class="tile">${inner}</div>`;
};

function dayRate(date) {
  const c = C(); let p = 0, a = 0, l = 0;
  Kit.scopeUsers().forEach(u => { const s = c.dayStatus(u.id, date); if (s === 'present') p++; else if (s === 'late') { p++; l++; } else if (s === 'absent') a++; });
  return { p, a, l, rate: p + a ? Math.round(p / (p + a) * 100) : null };
}

function missedClockOuts(days) {
  const c = C(), tdy = Kit.today(), from = U.kAdd(tdy, -days); let n = 0;
  Kit.scopeUsers().forEach(u => Object.values(c.recs(u.id)).forEach(r => { if (r.in && !r.out && r.date >= from && r.date < U.kAdd(tdy, -1)) n++; }));
  return n;
}

function people() {
  const all = Kit.allUsers(), tdy = Kit.today(), back = U.kAdd(tdy, -30), ahead = U.kAdd(tdy, 30);
  return {
    all,
    joiners: all.filter(u => u.joinDate && u.joinDate >= back && u.joinDate <= tdy),
    leavers: all.filter(u => u.exitDate && u.exitDate >= tdy && u.exitDate <= ahead).sort((a, b) => a.exitDate.localeCompare(b.exitDate)),
    onboarding: all.filter(u => u.onboard && u.onboard.done === false)
  };
}

/* Remaining days per leave type across everyone in scope (types with a fixed yearly entitlement only). */
function leaveBalances() {
  const c = C(), y = Kit.today().slice(0, 4), list = Kit.allUsers();
  return c.ltypes().filter(t => !t.toil && t.days != null && t.days !== '').map(t => {
    let left = 0, used = 0;
    list.forEach(u => { const b = c.balance(u.id, t, y, false); if (!b.unlimited) { left += Math.max(0, b.left); used += b.used; } });
    return { name: t.name, left, used, paid: t.paid !== false };
  });
}

async function loadDashboard(d) {
  const key = (d && d._fetchAt) || 0;
  if (dashLoading || (dash && dashFetchAt === key)) return;
  dashLoading = true;
  try { const res = await window.API.act('hrDashboard', {}); if (res && res.data) { dash = res.data; dashFetchAt = key; render(D()); } } catch (e) { /* client-side figures remain */ }
  dashLoading = false;
}

async function loadChecks() {
  if (!Kit.has('payroll.prepare') || loading) return;
  const mk = prevMonth();
  if (checks && checksMonth === mk) return;
  loading = true;
  try {
    const res = await window.API.act('payrollCheck', { month: mk });
    if (res && res.data) { checks = res.data; checksMonth = mk; loading = false; render(D()); return; }
  } catch (e) { /* the card then simply shows no count */ }
  loading = false;
}

function monthEndCard() {
  const mk = prevMonth(), per = (D().payroll || {})[mk] || { status: 'open' }, can = Kit.has('payroll.prepare');
  const idx = Math.max(0, STEPS.findIndex(s => s[0] === per.status)), locked = per.status === 'locked';
  const steps = STEPS.map((s, i) => `<div class="step ${i < idx || (locked && i === idx) ? 'done' : i === idx ? 'now' : ''}"><b>${i < idx || (locked && i === idx) ? '\u2713 ' : ''}${esc(s[1])}</b>${esc(s[2])}</div>`).join('');
  const open = checks && checksMonth === mk ? checks.total : null;
  const note = locked ? 'Finalized and ready for payroll.' : open == null ? (can ? 'Checking open items\u2026' : '') : open ? `${open} item${open === 1 ? '' : 's'} still open (pending approvals, missed clock-outs, unconfirmed absences).` : 'No open items. The month can be prepared and verified.';
  return `<div class="card"><div class="sec-head"><h2>Month-end: ${esc(Kit.monthName(mk))}</h2>${can ? '<button type="button" class="pri sm" data-act="go" data-arg="payroll">Open payroll</button>' : ''}</div>
    <div class="steps">${steps}</div>${note ? `<p class="note" style="margin:10px 0 0">${esc(note)}</p>` : ''}</div>`;
}

function render(d) {
  const allInct = Kit.allUsers(true);
  const activeCnt = allInct.filter(u => u.active !== false).length;
  const inactiveCnt = allInct.length - activeCnt;
  const pane = document.getElementById('p-hr-home');
  if (!pane) return;
  const c = C(), tdy = Kit.today(), canAtt = Kit.has('attendance.view'), canLv = Kit.has('leave.view'), canPay = Kit.has('payroll.view');
  const board = canAtt ? Kit.todayBoard() : [], cnt = k => board.filter(x => x.key === k).length;
  const bd = dash && dash.today === tdy && dashFetchAt === ((d && d._fetchAt) || 0) ? dash : null, bc = bd && canAtt ? bd.counts : null;
  const hc = people(), pending = bd ? bd.pending : (canLv || canAtt ? Kit.pendingItems().length : 0), missed = bd ? bd.missedClockOuts14 : (canAtt ? missedClockOuts(14) : 0), mk = prevMonth();
  const present = bc ? bc.in + bc.late + bc.break + bc.out : cnt('in') + cnt('late') + cnt('break') + cnt('out'), expected = present + (bc ? bc.absent + bc.notin : cnt('absent') + cnt('notin'));
  const days = canAtt ? Array.from({ length: 14 }, (_, i) => U.kAdd(tdy, i - 14)).map(k => ({ k, ...dayRate(k) })).filter(x => x.rate != null) : [];
  const deptCount = {}; hc.all.forEach(u => { const k = u.dept || 'No department'; deptCount[k] = (deptCount[k] || 0) + 1; });
  const locCount = {}; hc.all.forEach(u => { const k = u.region || 'No location'; locCount[k] = (locCount[k] || 0) + 1; });
  const bars = o => Kit.bars(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([l, v]) => ({ l, v })));
  const bal = canLv ? leaveBalances() : [];
  const upcoming = Object.values(d.holidays || {}).filter(h => h.date >= tdy).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  const watch = board.filter(x => x.key !== 'off').sort((a, b) => (WATCH_ORDER[a.key] ?? 9) - (WATCH_ORDER[b.key] ?? 9) || a.u.name.localeCompare(b.u.name));
  const open = checks && checksMonth === mk ? checks.total : 0;

  const attention = [];
  if (pending && (canLv || Kit.has('approve'))) attention.push(['Pending approvals', `${pending} waiting for a decision`, 'leave-admin']);
  if (missed && canAtt) attention.push(['Missed clock-outs', `${missed} in the last 14 days`, 'attendance-admin']);
  if (canAtt && cnt('absent')) attention.push(['Absent today', `${cnt('absent')} with no clock-in, leave or work-from-home`, 'attendance-admin']);
  if (open && canPay) attention.push(['Month-end items', `${open} open for ${Kit.monthName(mk)}`, 'payroll']);
  if (Kit.has('onboarding.manage') && hc.onboarding.length) attention.push(['Onboarding in progress', `${hc.onboarding.length} new joiner${hc.onboarding.length === 1 ? '' : 's'} not finished`, 'people:onboarding']);

  pane.innerHTML = `
    <div class="stats">
      ${tile(bd ? bd.headcount : activeCnt, 'Active employees', `${inactiveCnt ? inactiveCnt + ' inactive \u00b7 ' : ''}${bd ? bd.joiners30 : hc.joiners.length} joined in 30 days`, 'people')}
      ${canAtt ? tile(present, 'Present today', expected ? Math.round(present / expected * 100) + '% of expected' : 'No one expected') : ''}
      ${canAtt ? tile(bc ? bc.out : cnt('out'), 'Clocked out') : ''}
      ${canAtt ? tile(bc ? bc.late : cnt('late'), 'Late today') : ''}
      ${canAtt ? tile(bc ? bc.break : cnt('break'), 'On Break') : ''}
      ${canAtt ? tile(bc ? bc.absent : cnt('absent'), 'Absent today') : ''}
      ${canAtt && canLv ? tile(bc ? bc.leave : cnt('leave'), 'On leave today', '', 'leave-admin') : ''}
      ${canAtt ? tile(bc ? bc.notin : cnt('notin'), 'Not clocked in yet') : ''}
      ${canLv || Kit.has('approve') ? tile(pending, 'Pending approvals', 'Review in Leave management', 'leave-admin') : ''}
      ${canAtt ? tile(missed, 'Missed clock-outs', 'last 14 days', 'attendance-admin') : ''}
      ${tile(bd ? bd.leavers30 : hc.leavers.length, 'Leaving in 30 days', '', Kit.has('onboarding.manage') ? 'people:onboarding' : '')}
    </div>
    ${UI.myClockHtml(d, c)}
    <div class="grid">
      <div class="card"><div class="sec-head"><h2>Needs attention</h2></div>
        ${attention.length ? attention.map(a => `<div class="alert-row"><div><b>${esc(a[0])}</b><div class="note">${esc(a[1])}</div></div><button type="button" class="sec sm" data-act="go" data-arg="${esc(a[2])}">Open</button></div>`).join('') : Kit.banner('Nothing needs attention right now.', 'good')}</div>
      ${canPay ? monthEndCard() : ''}
    </div>
    ${canAtt ? `<div class="card"><div class="sec-head"><h2>Today, ${esc(Kit.dlong(tdy))}</h2><button type="button" class="link sm" data-act="go" data-arg="attendance-admin">Attendance administration</button></div>
      ${Kit.table([
        { h: 'Person', v: x => Kit.personLink(x.u.id) + `<div class="mute" style="font-size:12px">${esc(x.u.dept || '')}</div>` },
        { h: 'Status', v: x => Kit.tag(KEY_TAG[x.key][0], KEY_TAG[x.key][1]) },
        { h: 'In', v: x => { const rec = x.r || x.open; return rec && rec.in ? esc(c.hmOf(rec.in, x.u.id)) : '\u2013'; } },
        { h: 'Breaks', v: x => { const rec = x.r || x.open; const bt = UI.fmtBreaks(rec, x.u.id, c); return bt ? esc(bt) : '\u2013'; } },
        { h: 'Location', v: x => esc(x.u.region || '\u2013') },
        { h: 'Shift', v: x => esc(c.shiftLabel(x.u.id, tdy)) }
      ], watch, { empty: 'No employees scheduled or clocked in today.' })}</div>
    <div class="grid">
      <div class="card"><h2>Attendance rate, last ${days.length} days</h2><canvas id="hrSpark1" class="spark"></canvas><p class="note" style="margin:0">${days.length ? 'Latest: ' + days[days.length - 1].rate + '%' : 'Not enough days yet.'}</p></div>
      <div class="card"><h2>Late arrivals per day</h2><canvas id="hrSpark2" class="spark"></canvas><p class="note" style="margin:0">${days.reduce((a, x) => a + x.l, 0)} late arrivals in the last ${days.length} days.</p></div>
    </div>` : ''}
    <div class="grid">
      <div class="card"><h2>Headcount by department</h2>${hc.all.length ? bars(deptCount) : Kit.empty('No people yet.')}</div>
      <div class="card"><h2>Headcount by location</h2>${hc.all.length ? bars(locCount) : Kit.empty('No people yet.')}</div>
    </div>
    <div class="grid">
      ${canLv ? `<div class="card"><div class="sec-head"><h2>Leave balances (${esc(tdy.slice(0, 4))})</h2><button type="button" class="link sm" data-act="go" data-arg="leave-admin">Leave management</button></div>
        ${Kit.table([{ h: 'Leave type', v: b => `<span class="strong">${esc(b.name)}</span> ${b.paid ? '' : Kit.tag('Unpaid', 't-mute')}` }, { h: 'Days used', cls: 'n', v: b => Kit.fmtD(b.used) }, { h: 'Days remaining', cls: 'n', v: b => Kit.fmtD(b.left) }], bal, { empty: 'No leave types with a fixed yearly entitlement.' })}
        <p class="note" style="margin:8px 0 0">Remaining days are the unused entitlement across everyone you manage.</p></div>` : ''}
      <div class="card"><h2>Upcoming holidays</h2>${Kit.table([{ h: 'Date', v: h => esc(Kit.dlong(h.date)) }, { h: 'Holiday', v: h => esc(h.name) }, { h: 'Location', v: h => esc(h.region) }], upcoming, { empty: 'No upcoming holidays.' })}</div>
    </div>
    <div class="grid">
      <div class="card"><div class="sec-head"><h2>New joiners</h2>${Kit.has('onboarding.manage') ? '<button type="button" class="link sm" data-act="go" data-arg="people:onboarding">Onboarding board</button>' : ''}</div>
        ${Kit.table([{ h: 'Person', v: u => Kit.personLink(u.id) }, { h: 'Joined', v: u => esc(Kit.dlong(u.joinDate)) }, { h: 'Checklist', v: u => (u.onboard && u.onboard.done === false ? Kit.tag('In progress', 't-late') : Kit.tag('Done', 't-ok')) }], hc.joiners.slice(0, 8), { empty: 'Nobody joined in the last 30 days.' })}</div>
      <div class="card"><div class="sec-head"><h2>Leaving soon</h2></div>
        ${Kit.table([{ h: 'Person', v: u => Kit.personLink(u.id) }, { h: 'Last day', v: u => esc(Kit.dlong(u.exitDate)) }, { h: 'Department', v: u => esc(u.dept || '\u2013') }], hc.leavers.slice(0, 8), { empty: 'Nobody is leaving in the next 30 days.' })}</div>
    </div>
    <div class="card"><h2>Quick actions</h2><div class="btnrow">
      ${Kit.has('people.add') ? '<button type="button" class="pri" data-act="go" data-arg="people">Add a person</button>' : '<button type="button" class="sec" data-act="go" data-arg="people">People directory</button>'}
      ${Kit.has('reports.view') ? '<button type="button" class="sec" data-act="go" data-arg="reports">Run a report</button>' : ''}
      ${Kit.has('policy.manage') || Kit.has('settings.manage') ? '<button type="button" class="sec" data-act="go" data-arg="policies">Review policies</button>' : ''}
      ${Kit.has('announce.manage') ? '<button type="button" class="sec" data-act="go" data-arg="inbox">Post an announcement</button>' : ''}
    </div></div>`;

  const s1 = document.getElementById('hrSpark1'), s2 = document.getElementById('hrSpark2');
  if (s1 && days.length) UI.sparkline(s1, days.map(x => x.rate), { width: 520, height: 70, min: 0 });
  if (s2 && days.length) UI.sparkline(s2, days.map(x => x.l), { width: 520, height: 70, min: 0, stroke: '#b45309' });
  if (UI.liveClock) UI.liveClock.start();
  bind(pane);
  loadDashboard(d);
  loadChecks();
}

function bind(pane) {
  if (pane.__b) return;
  pane.__b = true;
  UI.bindMyClock(pane, () => render(D()));
  UI.actions(pane, {
    go: r => {
      if (r && r.includes(':')) { const [route, tab] = r.split(':'); App.go(route, { tab }); }
      else App.go(r);
    }
  });
}

App.registerRoute('hr-home', { render: d => d && d.auth && render(d) });
