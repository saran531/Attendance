/* pages/home.js — dashboard. */
'use strict';

const App = window.App;
const API = window.API;
const i18n = window.i18n;
const UI = window.UI;
const U = window.AttUtil || window.util;
const T = (k, p) => i18n.T(k, p);
// App.C is rebuilt after every state refresh, so look it up on each use instead of once at load.
const C = new Proxy({}, { get: (_, k) => App.C[k] });

function monthDays(mk) {
  const first = mk + '-01';
  const end = U.monthEnd(mk);
  const startDow = U.dow(first);
  const days = [];
  for (let i = 0; i < startDow; i++) days.push(null);
  let d = first;
  while (d <= end) { days.push(d); d = U.kAdd(d, 1); }
  return days;
}

function el(id) { return document.getElementById(id); }

function renderCalendar(D) {
  const uid = D.me;
  const mk = calMonth || C.todayOf(uid).slice(0, 7);
  const container = el('homeCal');
  if (!container) return;
  const today = C.todayOf(uid);
  const dates = monthDays(mk);
  const dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  let html = '<div class="cal">';
  dow.forEach(dn => { html += '<div class="h">' + esc(dn) + '</div>'; });
  dates.forEach(date => {
    if (!date) { html += '<div class="cell"></div>'; return; }
    const st = C.dayStatus(uid, date);
    const cls = 'cell ' + ('c-' + st);
    const rec = D.days[uid] && D.days[uid][date];
    let detail = '', plain = '';
    if (rec && rec.in) {
      plain = C.hmOf(rec.in, uid) + (rec.out ? ' to ' + C.hmOf(rec.out, uid) : '');
      detail = esc(C.hmOf(rec.in, uid)) + (rec.out ? ' \u2013 ' + esc(C.hmOf(rec.out, uid)) : '');
    }
    const statusTxt = st === 'present' ? T('status.onTime') : (T('status.' + st) || st);
    const aria = U.dlong(date) + ', ' + statusTxt + (plain ? ', ' + plain : '');
    html += '<div class="' + cls + '" data-date="' + esc(date) + '" data-act="pickDay" data-arg="' + esc(date) + '" role="button" tabindex="0" aria-label="' + esc(aria) + '"' + (date === today ? ' aria-current="date"' : '') + '>' + esc(date.slice(8, 10)) + (detail ? '<div style="font-size:9px;opacity:.8;margin-top:2px">' + detail + '</div>' : '') + '</div>';
  });
  html += '</div>';
  container.innerHTML = html;
  const ml = el('homeCalMonth');
  if (ml) ml.textContent = T('home.calendar.title') + ' ' + mk;
}

function esc(s) { return i18n.esc(s); }

let calMonth = null;

function renderHome(D) {
  const uid = D.me;
  const me = D.users[uid];
  const now = Date.now() + (D.now - (D._fetchAt || 0));
  const tz = C.tzOf(uid);
  const today = C.todayOf(uid);
  const hh = U.parts(now, tz).hour;
  let gtime = 'morning';
  if (hh >= 12) gtime = 'afternoon';
  if (hh >= 18) gtime = 'evening';

  el('homeGreet').textContent = T('home.greeting', { time: gtime, name: esc(me.name) });

  const sh = C.shiftFor(uid, today);
  const state = C.todayState(uid);
  const open = C.openRec(uid);
  const rec = (D.days[uid] && D.days[uid][today]) || open;
  const brkOpen = !!(open && open.breaks && open.breaks.some(b => !b.e));
  const shiftLab = sh.off ? T('home.shiftNone') : (sh.name + (sh.start ? ' ' + sh.start + (sh.end ? '\u2013' + sh.end : '') : ''));
  el('homeShift').textContent = T('home.shiftToday') + ': ' + esc(shiftLab);
  const metaEl = el('homeMeta');
  if (metaEl) {
    const mgrName = me.manager ? (UI.person(D, me.manager).name || '') : '';
    const bits = [U.dlong(today)];
    if (me.empId) bits.push('ID: ' + me.empId);
    if (me.dept) bits.push(me.dept);
    if (me.title) bits.push(me.title);
    if (mgrName) bits.push('Manager: ' + mgrName);
    metaEl.textContent = bits.join(' \u00b7 ');
  }

  const stateTxt = el('homeStateTxt');
  const stateMap = {
    none: T('clock.stateNone'),
    in: T('clock.stateIn', { time: C.hmOf((rec && rec.in) || 0, uid) }),
    out: T('clock.stateOut'),
    leave: T('clock.stateLeave'),
    holiday: T('clock.stateHoliday'),
    off: T('clock.stateOff'),
  };
  let statusLine = stateMap[state] || T('clock.stateNone');
  if (brkOpen) statusLine += ' \u00b7 On Break';
  else if (rec && rec.in && !rec.out) statusLine += ' \u00b7 Working';
  stateTxt.textContent = statusLine;
  const dot = el('homeState').querySelector('.dot');
  if (dot) dot.className = 'dot ' + (brkOpen ? 'brk' : state === 'in' ? 'in' : state === 'out' ? 'out' : state === 'leave' ? 'leave' : 'out');

  const lcBox = el('homeLiveClock');
  if (lcBox && UI.liveClock) {
    lcBox.innerHTML = UI.liveClock.html(D, C);
    UI.liveClock.start();
  }

  const btn = el('homeClockBtn');
  const modeSel = el('homeClockMode');
  const noteInp = el('homeClockNote');
  if (modeSel) { modeSel.value = (rec && rec.mode) || 'Office'; modeSel.disabled = state === 'out' || !!(D.mustChange || D.need2fa); }
  if (noteInp) { noteInp.value = (rec && rec.note) || ''; noteInp.disabled = state === 'out' || !!(D.mustChange || D.need2fa); }
  if (btn) {
    const isIn = state === 'in';
    const isDone = state === 'out' && !(D.settings && D.settings.multiPunch);
    btn.textContent = isIn ? T('home.clockOut') : (isDone ? T('clock.stateOut') : T('home.clockIn'));
    btn.className = isIn ? 'big outb' : 'pri big';
    btn.disabled = isDone || !!(D.mustChange || D.need2fa);
    btn.onclick = async () => {
      const s = D.settings || {};
      if (!isIn && (s.selfie === 'require' || s.geo === 'require')) {
        App.go ? App.go('clock') : App.showRoute('clock');
        return;
      }
      const mode = modeSel ? modeSel.value : 'Office';
      const note = noteInp ? noteInp.value : '';
      const res = await App.doAct('punch', { mode, note }, { button: btn, msgId: 'homeClockMsg' });
      if (res && res.ok) render(App.D);
    };
  }
  const brkBtn = el('homeBreakBtn');
  if (brkBtn) {
    const isIn = state === 'in';
    brkBtn.hidden = !isIn;
    if (isIn) {
      brkBtn.textContent = brkOpen ? T('clock.btnEndBreak') : T('clock.btnStartBreak');
      brkBtn.onclick = async () => {
        const res = await App.doAct('break', {}, { button: brkBtn, msgId: 'homeClockMsg' });
        if (res && res.ok) render(App.D);
      };
    }
  }

  // KPI tiles - current month
  const mk = today.slice(0, 7);
  const pr = C.personRange(uid, mk + '-01', U.monthEnd(mk));
  const lateLimit = D.settings.lateLimit || 0;
  const streak = onTimeStreak(uid);
  const attPct = pr.rate == null ? '\u2013' : Math.round(pr.rate * 100) + '%';
  const onTimePct = pr.present ? Math.round((pr.present - pr.late) / pr.present * 100) + '%' : '\u2013';
  const tiles = [
    { label: 'Attendance', value: attPct, cls: pr.rate != null && D.settings.alertRate && pr.rate * 100 < D.settings.alertRate ? 'bad' : '' },
    { label: 'On-time', value: onTimePct, cls: '' },
    { label: 'Hours this month', value: UI.fmtHours(pr.hours), cls: '' },
    { label: 'On-time streak', value: streak + (streak === 1 ? ' day' : ' days'), cls: '' },
    { label: T('home.kpis.present'), value: pr.present + pr.late, cls: '' },
    { label: T('home.kpis.late'), value: pr.late + ' / ' + lateLimit, cls: pr.late >= lateLimit && lateLimit > 0 ? 'bad' : '' },
    { label: T('home.kpis.absent'), value: pr.absent, cls: pr.absent ? 'bad' : '' },
    { label: T('home.kpis.avgHours'), value: UI.fmtHours(pr.avg), cls: '' },
    { label: T('home.kpis.overtime'), value: UI.fmtHours(pr.ot), cls: '' },
    { label: T('home.kpis.leave'), value: UI.fmtDays(pr.leave), cls: '' },
  ];
  const tgrid = el('homeKpis');
  if (tgrid) {
    tgrid.innerHTML = tiles.map(t => `<div class="stat tile ${t.cls}"><b>${esc(t.value)}</b><span>${esc(t.label)}</span></div>`).join('');
  }

  // alert strip
  const alerts = [];
  if (state === 'none' && sh && sh.start && !sh.off) {
    const startMin = U.toMin(sh.start);
    const nowMin = U.parts(now, tz).min;
    if (nowMin > startMin) alerts.push(T('alert.stripLate'));
  }
  if (open) alerts.push(T('alert.stripOpenOut', { date: today }));
  const swapsPending = Object.values(D.swaps || {}).some(s => s.to === uid && s.status === 'asked');
  if (swapsPending) alerts.push(T('alert.stripSwap'));
  const astrip = el('homeAlerts');
  if (astrip) {
    if (alerts.length) { astrip.hidden = false; astrip.innerHTML = alerts.map(a => '<div class="banner banner-tmp" style="margin:0"><strong>\u26A0</strong> ' + esc(a) + '</div>').join(''); }
    else astrip.hidden = true;
  }

  renderWeek(D);
  renderCalendar(D);
  renderLeaveCard(D);
  renderHoliday(D);
  renderUpLeave(D);
  renderRecent(D);
}

function renderWeek(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const start = U.kAdd(today, -((U.dow(today) + 6) % 7));
  const cont = el('homeWeek'); if (!cont) return;
  const dowNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  let html = '<div class="week">';
  for (let i = 0; i < 7; i++) {
    const d = U.kAdd(start, i);
    const st = C.dayStatus(uid, d);
    const rec = D.days[uid] && D.days[uid][d];
    let hours = 0;
    if (rec && rec.in) hours = C.hoursOf(rec, uid);
    let pct = 0;
    const sh = C.shiftFor(uid, d);
    if (sh && !sh.off && sh.hours) pct = Math.min(100, Math.max(0, (hours / sh.hours) * 100));
    const isToday = d === today;
    html += `<div class="day"><div class="bar ${isToday ? 'today' : ''} ${st === 'leave' ? 'lv' : st === 'none' ? 'none' : ''}" style="height:${pct}%"></div><div>${dowNames[U.dow(d)]}</div><div>${d.slice(8,10)}</div><div style="font-size:11px;color:var(--mute)">${UI.fmtHours(hours)}</div></div>`;
  }
  html += '</div>';
  cont.innerHTML = html;
}

function renderLeaveCard(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const y = today.slice(0, 4);
  const cont = el('homeLeave'); if (!cont) return;
  let html = '';
  (D.settings.leaveTypes || []).forEach(t => {
    const b = C.balance(uid, t, y, true);
    const left = b.unlimited ? T('common.unlimited') : UI.fmtDays(Math.max(0, b.left));
    html += `<div class="tile"><b>${esc(t.name)}</b><span>${T('common.remaining')}: ${esc(left)}</span><small>${T('common.used')}: ${UI.fmtDays(b.used)} ${b.carry ? '\u00b7 carry: ' + UI.fmtDays(b.carry) : ''}</small></div>`;
  });
  if (!html) html = '<div class="empty">' + T('empty.leave') + '</div>';
  cont.innerHTML = '<h3>' + T('home.leaveCard') + '</h3>' + html;
}

function renderHoliday(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const region = (D.users[uid] || {}).region;
  const cont = el('homeHoliday'); if (!cont) return;
  const upcoming = Object.values(D.holidays || {}).filter(h => h.region === region && h.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 1);
  if (upcoming.length) {
    cont.innerHTML = '<h3>' + T('home.holiday.next') + '</h3><div class="tile"><b>' + esc(upcoming[0].name) + '</b><span>' + esc(upcoming[0].date) + '</span></div>';
  } else {
    cont.innerHTML = '<h3>' + T('home.holiday.next') + '</h3><div class="empty">' + T('home.holiday.none') + '</div>';
  }
}

/* Consecutive worked days arriving on time, counting back from today. Days off, holidays, leave and a day not yet started do not break it. */
function onTimeStreak(uid) {
  let n = 0, k = C.todayOf(uid);
  for (let i = 0; i < 180; i++, k = U.kAdd(k, -1)) {
    const st = C.dayStatus(uid, k);
    if (st === 'present') n++;
    else if (st === 'late' || st === 'absent' || st === 'before' || st === 'after') break;
  }
  return n;
}

function renderUpLeave(D) {
  const uid = D.me, today = C.todayOf(uid), cont = el('homeUpLeave'); if (!cont) return;
  const list = C.leavesOf(uid).filter(l => l.to >= today && C.lvStatus(uid, l) === 'approved').sort((a, b) => a.from.localeCompare(b.from)).slice(0, 4);
  cont.innerHTML = list.length ? list.map(l => {
    const n = C.leaveDays(uid, l, l.from, l.to);
    const when = l.to !== l.from ? U.dshort(l.from) + ' \u2013 ' + U.dlong(l.to) : U.dlong(l.from);
    return `<div class="tile"><b>${esc(l.kind)}</b><span>${esc(when)}${l.part && l.part !== 'full' ? ' (half day)' : ''}</span><small>${UI.fmtDays(n)} day${n === 1 ? '' : 's'}</small></div>`;
  }).join('') : '<div class="empty">No approved leave coming up.</div>';
}

function renderRecent(D) {
  const uid = D.me, cont = el('homeRecent'); if (!cont) return;
  const recs = Object.values(D.days[uid] || {}).filter(r => r.in).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7);
  if (!recs.length) { cont.innerHTML = '<div class="empty">No attendance yet.</div>'; return; }
  cont.innerHTML = '<table class="stack"><thead><tr><th>Date</th><th>Status</th><th class="n">In</th><th class="n">Out</th><th class="n">Hours</th></tr></thead><tbody>' + recs.map(r => {
    const st = C.dayStatus(uid, r.date);
    return `<tr><td data-l="Date">${esc(U.dshort(r.date))}</td><td data-l="Status"><span class="tag c-${esc(st)}">${esc(UI.statusLabel(st, T))}</span></td><td class="n" data-l="In">${esc(C.hmOf(r.in, uid))}</td><td class="n" data-l="Out">${r.out ? esc(C.hmOf(r.out, uid)) : '\u2013'}</td><td class="n" data-l="Hours">${UI.fmtHours(C.hoursOf(r, uid))}</td></tr>`;
  }).join('') + '</tbody></table><p class="note" style="margin:8px 0 0"><button type="button" class="link sm" data-act="goAtt">Full attendance history</button></p>';
}

function pickDay(date) {
  const uid = App.D.me;
  const rec = App.D.days[uid] && App.D.days[uid][date];
  const st = C.dayStatus(uid, date);
  let detail = '<strong>' + T('home.dayDetail') + '</strong>: ' + date + ' \u2013 ' + esc(UI.statusLabel(st, T)) + '<br>';
  if (rec) {
    detail += T('common.hours') + ': ' + UI.fmtHours(C.hoursOf(rec, uid)) + '<br>';
    detail += T('common.overtime') + ': ' + UI.fmtHours(C.otCounted(rec, uid)) + '<br>';
    if (rec.in) detail += 'In ' + esc(C.hmOf(rec.in, uid)) + '<br>';
    if (rec.out) detail += 'Out ' + esc(C.hmOf(rec.out, uid)) + '<br>';
    const bt = UI.fmtBreaks(rec, uid, C);
    if (bt) detail += 'Breaks: ' + esc(bt) + '<br>';
    if (rec.note) detail += 'Note: ' + esc(rec.note) + '<br>';
    if (rec.photo) detail += '<img src="' + API.photoUrl(uid, date) + '" class="thumb" style="margin-top:6px">';
  } else {
    detail += 'No record.';
  }
  UI.confirm(T('home.dayDetail'), detail, T('btn.close'), T('btn.cancel')).then(() => {});
}

function render(D, S) {
  const uid = D && D.me ? D.me : null;
  if (!uid) return;
  const pane = document.getElementById('p-home');
  if (!pane) return;
  UI.actions(pane, { pickDay, goAtt: () => App.go('attendance') });
  if (!pane.innerHTML) {
    pane.innerHTML = `
<div class="card">
  <div class="hello"><div><h2 id="homeGreet"></h2><p id="homeShift"></p><p id="homeMeta" class="note" style="margin:4px 0 0"></p></div><div id="homeState" class="state"><span class="dot"></span><span id="homeStateTxt"></span></div></div>
  <div id="homeLiveClock"></div>
  <div class="row clock-meta-row" style="margin-top:10px;align-items:center">
    <div class="f clock-mode-col"><label for="homeClockMode">Work mode</label><select id="homeClockMode"><option value="Office">Office</option><option value="Work from home">Work from home</option><option value="Client site">Client site</option></select></div>
    <div class="f"><label for="homeClockNote">Note (optional)</label><input id="homeClockNote" maxlength="120" placeholder="Optional note"></div>
  </div>
  <div class="clock-actions" style="margin-top:10px"><button type="button" id="homeClockBtn" class="big"></button><button type="button" id="homeBreakBtn" class="sec" style="min-height:54px;white-space:nowrap" hidden></button></div>
  <div id="homeClockMsg" class="msg" hidden></div>
  <div id="homeAlerts" class="banner banner-tmp" style="margin-top:12px;display:none"></div>
  <div id="homeKpis" class="stats"></div>
</div>
<div class="grid">
  <div class="card"><h3>${T('home.calendar.title')}</h3><div id="homeCalMonth"></div><div id="homeCal"></div></div>
  <div class="card"><h3>${T('home.thisWeek')}</h3><div id="homeWeek"></div></div>
</div>
<div class="grid">
  <div class="card" id="homeLeaveWrap"><h3>${T('home.leaveCard')}</h3><div id="homeLeave"></div></div>
  <div class="card" id="homeHolidayWrap"><h3>${T('home.holiday.next')}</h3><div id="homeHoliday"></div></div>
</div>
<div class="grid">
  <div class="card"><h3>Upcoming approved leave</h3><div id="homeUpLeave"></div></div>
  <div class="card"><h3>Recent attendance</h3><div id="homeRecent"></div></div>
</div>
<div style="margin-top:10px"><button type="button" id="homePrint" class="sec sm">${T('home.print')}</button></div>`;
    el('homePrint').onclick = () => { window.print(); };
  }
  renderHome(D);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render, pickDay };
else { window.Pages = window.Pages || {}; window.Pages.home = { render, pickDay }; App.registerRoute('home', { render, pickDay }); }
