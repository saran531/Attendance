/* ui.js — shared DOM helpers, messaging, theming, formatting and tiny SVG charts.
   Escaping is centralized here (esc) and must be used for every user string inserted into HTML. */
'use strict';

const UI = {};

/* ---------- escaping (centralized XSS protection) ---------- */
UI.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;" }[c]));
/* Resolve a person's display record across the scoped state collections. */
UI.person = (D, id) => {
  if (!D || !id) return {};
  if (D.users && D.users[id]) return D.users[id];
  if (D.people && D.people[id]) return D.people[id];
  return (D.colleagues || []).find(x => x.id === id) || {};
};

/* ---------- element helpers ---------- */
UI.$ = (sel, root = document) => root.querySelector(sel);
UI.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
UI.show = el => { if (el) el.hidden = false; };
UI.hide = el => { if (el) el.hidden = true; };
UI.toggle = (el, cond) => { if (el) el.hidden = !cond; };

UI.on = (el, type, sel, fn) => {
  if (!el) return;
  if (fn === undefined) { fn = sel; sel = null; }
  const handler = e => {
    if (sel) {
      let t = e.target;
      while (t && t !== el) { if (t.matches(sel)) { fn.call(t, e); return; } t = t.parentElement; }
    } else fn.call(e.currentTarget, e);
  };
  el.addEventListener(type, handler);
  return { remove: () => el.removeEventListener(type, handler) };
};

/* CSP-safe click actions: <button data-act="name" data-arg="…">, mapped to handlers.
   Keeps inline event attributes out of generated HTML (script-src 'self'). */
UI.actions = (root, map) => {
  if (!root) return;
  if (root.__actions) { Object.assign(root.__actions, map); return; }
  root.__actions = Object.assign({}, map);
  root.addEventListener('click', e => {
    const node = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!node || !root.contains(node)) return;
    const fn = root.__actions[node.getAttribute('data-act')];
    if (typeof fn === 'function') { e.preventDefault(); fn(node.getAttribute('data-arg'), node); }
  });
  /* Non-native targets (calendar cells, link tiles) get role="button" from UI.a11y;
     keyboard users need Enter and Space to trigger them like a real button. */
  root.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const node = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!node || !root.contains(node) || /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(node.tagName)) return;
    const fn = root.__actions[node.getAttribute('data-act')];
    if (typeof fn === 'function') { e.preventDefault(); fn(node.getAttribute('data-arg'), node); }
  });
};

/* ---------- accessibility helpers ---------- */
let a11ySeq = 0;
/* Associate header labels with the control that follows them, so every field has an
   accessible name and clicking the label focuses the input. */
UI.labelAssociate = root => {
  root = root || document;
  const labels = Array.from(root.querySelectorAll('label'));
  labels.forEach(lab => {
    if (lab.hasAttribute('for')) return;
    if (lab.querySelector('input:not([type=hidden]),select,textarea')) return; // already implicit
    const next = lab.nextElementSibling;
    if (!next) return;
    const ctl = /^(INPUT|SELECT|TEXTAREA)$/.test(next.tagName)
      ? (next.type === 'hidden' ? null : next)
      : next.querySelector('input:not([type=hidden]),select,textarea');
    if (!ctl) return;
    if (!ctl.id) ctl.id = 'a11y-' + (++a11ySeq);
    lab.htmlFor = ctl.id;
  });
  /* Last resort for unlabelled search boxes: use their placeholder as the name. */
  const named = new Set(labels.map(l => l.htmlFor).filter(Boolean));
  root.querySelectorAll('input,select,textarea').forEach(ctl => {
    if (ctl.type === 'hidden' || ctl.closest('label')) return;
    if (ctl.getAttribute('aria-label') || ctl.getAttribute('aria-labelledby') || ctl.getAttribute('title')) return;
    if (ctl.id && named.has(ctl.id)) return;
    const ph = (ctl.getAttribute('placeholder') || '').trim();
    if (ph) ctl.setAttribute('aria-label', ph);
  });
};

/* Make clickable non-button elements keyboard reachable; activation is handled in UI.actions. */
UI.upgradeActions = root => {
  (root || document).querySelectorAll('[data-act]').forEach(el => {
    if (/^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName)) return;
    if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
    if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
  });
};
UI.a11y = root => { UI.labelAssociate(root); UI.upgradeActions(root); };

/* ---------- messages (role="status", no colour-only meaning) ---------- */
UI.msg = (id, text, kind = 'info') => {
  const el = document.getElementById(id);
  if (!el) return;
  el.hidden = false;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.className = 'msg ' + (kind === 'err' ? 'err' : kind === 'ok' ? 'ok' : '');
  el.textContent = text;
  if (id === 'pageMsg') { clearTimeout(UI._toast); UI._toast = setTimeout(() => { el.hidden = true; }, kind === 'err' ? 7000 : 3500); }
};
UI.clearMsg = id => { const el = document.getElementById(id); if (el) { el.hidden = true; el.textContent = ''; } };

/* ---------- busy state for buttons ---------- */
UI.busy = (el, busy) => {
  if (!el) return;
  if (busy) { el.disabled = true; el.setAttribute('aria-busy', 'true'); }
  else { el.disabled = false; el.removeAttribute('aria-busy'); }
};

/* ---------- formatting (uses core.js helpers) ---------- */
UI.fmtTime = (ms, uid, C) => ms ? C.hmOf(ms, uid) : '\u2013';
UI.onBreak = rec => !!(rec && rec.in && !rec.out && Array.isArray(rec.breaks) && rec.breaks.some(b => b && !b.e));
UI.fmtBreaks = (rec, uid, C) => {
  if (!rec || !Array.isArray(rec.breaks) || !rec.breaks.length) return '';
  return rec.breaks
    .filter(b => b && b.s != null)
    .map(b => C.hmOf(b.s, uid) + '\u2013' + (b.e != null ? C.hmOf(b.e, uid) : 'ongoing'))
    .join(', ');
};
UI.fmtHours = h => (h == null || h === 0 ? '0.0' : h.toFixed(1));
UI.fmtDays = n => Number.isInteger(n) ? String(n) : n.toFixed(1);
UI.statusTag = status => {
  const map = {
    present: 't-ok', late: 't-late', leave: 't-lv', holiday: 't-hol',
    absent: 't-no', off: 't-mute', pending: 't-mute', future: 't-mute',
    before: 't-mute', after: 't-mute', none: 't-mute',
  };
  return map[status] || 't-mute';
};
UI.statusLabel = (status, T) => {
  const map = {
    present: T('status.onTime'), late: T('status.late'), leave: T('status.leave'),
    holiday: T('status.holiday'), absent: T('status.absent'), off: T('status.off'),
    pending: T('status.pending'), future: T('status.future'), before: T('status.before'),
    after: T('status.after'), none: T('status.none'),
  };
  return map[status] || status;
};

/* ---------- theme ---------- */
UI.theme = {
  key: 'att_theme',
  modes: ['auto', 'light', 'dark'],
  load() { try { return localStorage.getItem(this.key) || 'auto'; } catch (e) { return 'auto'; } },
  save(v) { try { localStorage.setItem(this.key, v); } catch (e) {} },
  apply(mode) {
    const root = document.documentElement;
    let effective = mode;
    if (mode === 'auto') effective = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    root.setAttribute('data-theme', effective);
    root.setAttribute('data-theme-mode', mode);
  },
  init() { this.apply(this.load()); },
};

/* ---------- language ---------- */
UI.lang = {
  key: 'att_lang',
  load() { try { return localStorage.getItem(this.key) || 'en'; } catch (e) { return 'en'; } },
  save(v) { try { localStorage.setItem(this.key, v); } catch (e) {} },
};

/* ---------- tiny SVG sparkline ---------- */
UI.sparkline = (canvas, values, { width = 260, height = 70, min = 0, stroke = '#2563EB', point = true } = {}) => {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = width * dpr; canvas.height = height * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);
  if (!values || !values.length) return;
  const n = values.length;
  const max = Math.max(...values);
  const range = max - min || 1;
  const step = width / Math.max(1, n - 1);
  ctx.beginPath(); ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  values.forEach((v, i) => {
    const x = i * step;
    const y = height - ((v - min) / range) * height;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  if (point) {
    ctx.fillStyle = stroke;
    values.forEach((v, i) => {
      const x = i * step;
      const y = height - ((v - min) / range) * height;
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
    });
  }
};

/* ---------- confirm dialog (keyboard-operable) ---------- */
UI.confirm = (title, text, okLabel, cancelLabel) => new Promise(resolve => {
  const dlg = document.createElement('dialog');
  dlg.className = 'confirm';
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `<div>
    <p style="margin:0 0 14px">${UI.esc(text)}</p>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="sec sm" data-cancel>${UI.esc(cancelLabel || 'Cancel')}</button>
      <button type="button" class="pri sm" data-ok>${UI.esc(okLabel || 'OK')}</button>
    </div>
  </div>`;
  document.body.appendChild(dlg);
  const cleanup = () => { try { dlg.close(); } catch (e) {} document.body.removeChild(dlg); };
  dlg.querySelector('[data-ok]').onclick = () => { cleanup(); resolve(true); };
  dlg.querySelector('[data-cancel]').onclick = () => { cleanup(); resolve(false); };
  dlg.onclick = e => { if (e.target === dlg) { cleanup(); resolve(false); } };
  dlg.showModal();
  dlg.addEventListener('cancel', () => { cleanup(); resolve(false); }, { once: true });
});

UI.alert = (title, text) => UI.confirm(title, text, 'OK', null).then(() => {});

/* Information dialog whose body is trusted HTML the caller has already escaped. */
UI.info = (title, html) => new Promise(resolve => {
  const dlg = document.createElement('dialog');
  dlg.className = 'confirm';
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `<div><h3 style="margin:0 0 8px">${UI.esc(title)}</h3><div>${html}</div><div style="display:flex;justify-content:flex-end;margin-top:14px"><button type="button" class="pri sm" data-ok>OK</button></div></div>`;
  document.body.appendChild(dlg);
  const done = () => { try { dlg.close(); } catch (e) {} dlg.remove(); resolve(); };
  dlg.querySelector('[data-ok]').onclick = done; dlg.addEventListener('cancel', done, { once: true });
  dlg.showModal();
});

/* Mirror backend permission implications (lib/perms.js) so nav and page guards stay consistent. */
UI.hasPerm = (D, p) => {
  if (!D) return false;
  const arr = D.perms || [];
  if (arr.includes('*') || arr.includes(p)) return true;
  const s = new Set(arr);
  const me = D.users && D.me ? D.users[D.me] : null;
  const custom = !!(me && me.hasCustomPerms);
  if (p === 'people.view') return s.has('people.manage') || s.has('team.view');
  if (p === 'people.add' || p === 'people.edit' || p === 'docs.manage') return s.has('people.manage');
  if (p === 'attendance.view') return s.has('attendance.edit') || s.has('team.attendance.view') || (!custom && (s.has('people.view') || s.has('reports.view')));
  if (p === 'leave.view') return s.has('team.leave.view') || s.has('approve') || s.has('approve.final') || (!custom && s.has('people.view'));
  if (p === 'reports.view') return s.has('team.reports.view');
  if (p === 'reports.export') return s.has('payroll.view') || s.has('payroll.prepare') || s.has('team.payroll.view') || (custom && (s.has('reports.view') || s.has('team.reports.view')));
  if (p === 'payroll.view') return s.has('payroll.prepare') || s.has('payroll.lock') || s.has('payroll.unlock') || s.has('team.payroll.view') || (!custom && s.has('reports.export'));
  if (p === 'payroll.lock') return custom && me && me.role === 'hr' && s.has('payroll.prepare');
  if (p === 'performance.manage') return s.has('team.performance.view');
  return false;
};

/* ---------- shared live clock, working hours counter & break timer ----------
   Source of truth is always persisted MongoDB timestamps (rec.in, rec.out, rec.segs, rec.breaks)
   paired with server-synchronized time (D.now + (Date.now() - D._fetchAt)).
   No 1-second API calls and no DB writes per second. */
UI.liveClock = (() => {
  let _timer = null;
  let _eventsBound = false;
  const _pad2 = n => String(Math.floor(Math.max(0, n))).padStart(2, '0');

  function serverNow(D) {
    if (!D || !D.now) return Date.now();
    const base = D._fetchAt || Date.now();
    return D.now + Math.max(0, Date.now() - base);
  }

  function safeTz(tz) {
    if (!tz) return 'UTC';
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch (e) { return 'UTC'; }
  }

  function fmtDur(ms) {
    const totalSec = Math.floor(Math.max(0, ms) / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${String(hrs).padStart(2, '0')}:${_pad2(mins)}:${_pad2(secs)}`;
  }

  function fmtClockTime(ms, tz) {
    const zone = safeTz(tz);
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    const o = {};
    f.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
    const h24 = (+o.hour || 0) % 24;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 || 12;
    return `${_pad2(h12)}:${_pad2(+o.minute || 0)}:${_pad2(+o.second || 0)} ${ampm}`;
  }

  function fmtClockHM(ms, tz) {
    const zone = safeTz(tz);
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const o = {};
    f.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
    const h24 = (+o.hour || 0) % 24;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 || 12;
    return `${_pad2(h12)}:${_pad2(+o.minute || 0)} ${ampm}`;
  }

  function fmtClockDate(ms, tz) {
    const zone = safeTz(tz);
    return new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ms));
  }

  /* Compute exact live or final durations from persisted timestamps without double-deducting breaks
     and without subtracting a configured break allowance before an actual break has occurred. */
  function compute(rec, nowMs) {
    if (!rec || !rec.in) {
      return { phase: 'idle', grossMs: 0, workMs: 0, breakMs: 0, activeBreakMs: 0, onBreak: false, openBreakStart: null, breakCount: 0 };
    }
    const segs = rec.segs && rec.segs.length ? rec.segs : [{ in: rec.in, out: rec.out }];
    let grossMs = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const end = s.out || (rec.out ? rec.out : nowMs);
      if (s.in != null && end != null) grossMs += Math.max(0, end - s.in);
    }

    const breaks = Array.isArray(rec.breaks) ? rec.breaks : [];
    let closedBreakMs = 0;
    let activeBreakMs = 0;
    let openBreakStart = null;
    for (let i = 0; i < breaks.length; i++) {
      const b = breaks[i];
      if (!b || b.s == null) continue;
      if (b.e != null) {
        const bEnd = rec.out ? Math.min(b.e, rec.out) : b.e;
        closedBreakMs += Math.max(0, bEnd - b.s);
      } else if (rec.out) {
        closedBreakMs += Math.max(0, rec.out - b.s);
      } else {
        openBreakStart = b.s;
        activeBreakMs += Math.max(0, nowMs - b.s);
      }
    }

    // If no actual break records exist, keep actual break at 0 during live shift;
    // on finalized manual entries with explicit brk minutes, reflect that break.
    let breakMs = closedBreakMs + activeBreakMs;
    if (!breaks.length && rec.out && rec.manual && rec.brk > 0) {
      breakMs = Math.min(grossMs, Math.round(rec.brk * 60000));
    }
    const workMs = Math.max(0, grossMs - breakMs);
    const onBreak = !rec.out && openBreakStart != null;
    const phase = rec.out ? 'out' : (onBreak ? 'break' : 'working');
    return { phase, grossMs, workMs, breakMs, activeBreakMs, onBreak, openBreakStart, breakCount: breaks.length };
  }

  function currentRec(D, C) {
    if (!D || !D.me || !C) return null;
    const uid = D.me;
    const open = C.openRec(uid);
    if (open) return open;
    const today = C.todayOf(uid);
    return (D.days && D.days[uid] && D.days[uid][today]) || null;
  }

  const CLOCK_IC = '<svg class="lc-ic" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const TIMER_IC = '<svg class="lc-ic" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2h4"/><path d="M12 14l3-3"/><circle cx="12" cy="14" r="8"/></svg>';
  const BREAK_IC = '<svg class="lc-ic" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" y1="2" x2="6" y2="4"/><line x1="10" y1="2" x2="10" y2="4"/><line x1="14" y1="2" x2="14" y2="4"/></svg>';

  function html(D, C) {
    if (!D || !D.me || !C) return '';
    const uid = D.me;
    const tz = safeTz(C.tzOf(uid));
    const nowMs = serverNow(D);
    const rec = currentRec(D, C);
    const c = compute(rec, nowMs);

    const timeTile = `<div class="lc-tile lc-time-tile">
      <div class="lc-label">${CLOCK_IC}<span>CURRENT TIME</span></div>
      <div class="lc-value lc-time" data-lc="time">${UI.esc(fmtClockTime(nowMs, tz))}</div>
      <div class="lc-sub" data-lc="date">${UI.esc(fmtClockDate(nowMs, tz))}</div>
      <div class="lc-tz">${UI.esc(tz.replace(/_/g, ' '))}</div>
    </div>`;

    let workTile = '';
    let breakTile = '';
    let meta = '';

    if (c.phase === 'working' || c.phase === 'break') {
      const workBadge = c.phase === 'break' ? ' <span class="lc-badge lc-badge-paused">Paused</span>' : '';
      workTile = `<div class="lc-tile lc-work-tile">
        <div class="lc-label">${TIMER_IC}<span>WORKING HOURS</span>${workBadge}</div>
        <div class="lc-value lc-work" data-lc="work">${UI.esc(fmtDur(c.workMs))}</div>
        <div class="lc-sub" data-lc="in-time">Clocked in at ${UI.esc(fmtClockHM(rec.in, tz))}</div>
      </div>`;
      if (c.phase === 'break') {
        breakTile = `<div class="lc-tile lc-break-tile">
          <div class="lc-label">${BREAK_IC}<span>BREAK TIME</span> <span class="lc-badge lc-badge-brk">On Break</span></div>
          <div class="lc-value lc-break" data-lc="break">${UI.esc(fmtDur(c.breakMs))}</div>
          <div class="lc-sub" data-lc="brk-since">On Break since ${UI.esc(fmtClockHM(c.openBreakStart, tz))}</div>
        </div>`;
      } else if (c.breakMs > 0) {
        meta = `<div class="lc-meta"><span>Total Break: <strong data-lc="break-total">${UI.esc(fmtDur(c.breakMs))}</strong></span></div>`;
      }
    } else if (c.phase === 'out') {
      workTile = `<div class="lc-tile lc-work-tile">
        <div class="lc-label">${TIMER_IC}<span>TOTAL WORKING HOURS</span></div>
        <div class="lc-value lc-work" data-lc="work">${UI.esc(fmtDur(c.workMs))}</div>
        <div class="lc-sub">Status: Clocked Out</div>
      </div>`;
      meta = `<div class="lc-meta">
        <span>Clock In: <strong>${UI.esc(fmtClockHM(rec.in, tz))}</strong></span>
        <span>Clock Out: <strong>${UI.esc(fmtClockHM(rec.out, tz))}</strong></span>
        <span>Total Break: <strong>${UI.esc(fmtDur(c.breakMs))}</strong></span>
        <span>Status: <strong>Clocked Out</strong></span>
      </div>`;
    }

    const colsClass = breakTile ? 'lc-cols-3' : (workTile ? 'lc-cols-2' : 'lc-cols-1');
    return `<div class="live-clock" data-liveclock data-phase="${c.phase}">
      <div class="lc-grid ${colsClass}">${timeTile}${workTile}${breakTile}</div>
      ${meta}
    </div>`;
  }

  function tick() {
    const nodes = document.querySelectorAll('[data-liveclock]');
    if (!nodes.length) { stop(); return; }
    const App = window.App;
    const D = App && App.D, C = App && App.C;
    if (!D || !D.me || !C) return;
    const uid = D.me;
    const tz = safeTz(C.tzOf(uid));
    const nowMs = serverNow(D);
    const rec = currentRec(D, C);
    const c = compute(rec, nowMs);

    nodes.forEach(node => {
      if (!node.isConnected) return;
      const tEl = node.querySelector('[data-lc="time"]');
      if (tEl) tEl.textContent = fmtClockTime(nowMs, tz);
      const dEl = node.querySelector('[data-lc="date"]');
      if (dEl) dEl.textContent = fmtClockDate(nowMs, tz);
      const wEl = node.querySelector('[data-lc="work"]');
      if (wEl) wEl.textContent = fmtDur(c.workMs);
      const bEl = node.querySelector('[data-lc="break"]');
      if (bEl) bEl.textContent = fmtDur(c.breakMs);
      const btEl = node.querySelector('[data-lc="break-total"]');
      if (btEl) btEl.textContent = fmtDur(c.breakMs);
    });
  }

  function stop() {
    if (_timer != null) { clearInterval(_timer); _timer = null; }
  }

  function start() {
    if (!_eventsBound) {
      _eventsBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          tick();
          if (window.App && window.App.fetchState) window.App.fetchState().then(tick).catch(() => {});
        }
      });
      window.addEventListener('online', () => {
        tick();
        if (window.App && window.App.fetchState) window.App.fetchState().then(tick).catch(() => {});
      });
    }
    tick();
    stop();
    if (document.querySelector('[data-liveclock]')) {
      _timer = setInterval(tick, 1000);
    }
  }

  return { serverNow, fmtDur, fmtClockTime, fmtClockHM, fmtClockDate, compute, html, tick, start, stop };
})();

UI.myClockHtml = (D, C) => {
  if (!D || !D.me || !C) return '';
  const uid = D.me, me = D.users[uid], today = C.todayOf(uid);
  const sh = C.shiftFor(uid, today), state = C.todayState(uid), open = C.openRec(uid);
  const rec = (D.days[uid] && D.days[uid][today]) || open;
  const brkOpen = !!(open && open.breaks && open.breaks.some(b => !b.e));
  const shiftLab = sh.off ? 'Weekly off' : (sh.name + (sh.start ? ' ' + sh.start + (sh.end ? '\u2013' + sh.end : '') : ''));
  const T = window.i18n ? window.i18n.T : (k => k);
  const stateMap = {
    none: T('clock.stateNone'),
    in: T('clock.stateIn', { time: C.hmOf((rec && rec.in) || 0, uid) }),
    out: T('clock.stateOut'),
    leave: T('clock.stateLeave'),
    holiday: T('clock.stateHoliday'),
    off: T('clock.stateOff')
  };
  let statusLine = stateMap[state] || T('clock.stateNone');
  if (brkOpen) statusLine += ' \u00b7 On Break';
  else if (rec && rec.in && !rec.out) statusLine += ' \u00b7 Working';
  const dotCls = brkOpen ? 'brk' : state === 'in' ? 'in' : state === 'leave' ? 'leave' : 'out';
  const isIn = state === 'in', isDone = state === 'out' && !(D.settings && D.settings.multiPunch);
  const dis = isDone || !!(D.mustChange || D.need2fa);
  const modeVal = (rec && rec.mode) || 'Office';
  const modeOpts = ['Office', 'Work from home', 'Client site'].map(m => `<option value="${UI.esc(m)}"${modeVal === m ? ' selected' : ''}>${UI.esc(m)}</option>`).join('');
  return `<div class="card" data-myclock>
    <div class="hello">
      <div><h2 style="margin:0">My attendance today</h2><p class="note" style="margin:4px 0 0">${UI.esc(me.name)} \u00b7 ${UI.esc(shiftLab)}</p></div>
      <div class="state"><span class="dot ${dotCls}"></span><span>${UI.esc(statusLine)}</span></div>
    </div>
    ${UI.liveClock.html(D, C)}
    <div class="row clock-meta-row" style="margin-top:10px;align-items:center">
      <div class="f clock-mode-col"><label>Work mode</label><select data-myclock-mode${state === 'out' || D.mustChange || D.need2fa ? ' disabled' : ''}>${modeOpts}</select></div>
      <div class="f"><label>Note (optional)</label><input data-myclock-note maxlength="120" placeholder="Optional note" value="${UI.esc((rec && rec.note) || '')}"${state === 'out' || D.mustChange || D.need2fa ? ' disabled' : ''}></div>
      <div class="btnrow clock-btn-col" style="align-self:flex-end">
        <button type="button" class="${isIn ? 'big outb' : 'pri big'}" data-myclock-punch${dis ? ' disabled' : ''}>${UI.esc(isIn ? T('home.clockOut') : (isDone ? T('clock.stateOut') : T('home.clockIn')))}</button>
        ${isIn ? `<button type="button" class="sec" style="min-height:46px;white-space:nowrap" data-myclock-break>${UI.esc(brkOpen ? T('clock.btnEndBreak') : T('clock.btnStartBreak'))}</button>` : ''}
      </div>
    </div>
    <div id="myClockMsg" class="msg" hidden></div>
  </div>`;
};

UI.bindMyClock = (pane, onDone) => {
  if (!pane || pane.__myClockBound) return;
  pane.__myClockBound = true;
  pane.addEventListener('click', async (e) => {
    const punchBtn = e.target.closest('[data-myclock-punch]');
    if (punchBtn) {
      const D = window.App && window.App.D, C = window.App && window.App.C;
      if (!D || !C) return;
      const isIn = C.todayState(D.me) === 'in', s = D.settings || {};
      if (!isIn && (s.selfie === 'require' || s.geo === 'require')) {
        window.App.go('clock');
        return;
      }
      const box = punchBtn.closest('[data-myclock]');
      const mode = box && box.querySelector('[data-myclock-mode]') ? box.querySelector('[data-myclock-mode]').value : 'Office';
      const note = box && box.querySelector('[data-myclock-note]') ? box.querySelector('[data-myclock-note]').value : '';
      const res = await window.App.doAct('punch', { mode, note }, { button: punchBtn, msgId: 'myClockMsg' });
      if (res && res.ok && onDone) onDone(window.App.D);
      return;
    }
    const brkBtn = e.target.closest('[data-myclock-break]');
    if (brkBtn) {
      const res = await window.App.doAct('break', {}, { button: brkBtn, msgId: 'myClockMsg' });
      if (res && res.ok && onDone) onDone(window.App.D);
    }
  });
};

// ---------- reusable password visibility eye toggle (static & dynamic forms)
const pwIcon = revealed => {
  if (window.Icons && typeof window.Icons.svg === 'function') {
    return window.Icons.svg(revealed ? 'eyeOff' : 'eye', 18);
  }
  return revealed
    ? '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 5.1A10.9 10.9 0 0 1 12 5c6 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2"/><path d="M6.6 6.6A18.3 18.3 0 0 0 2 12s4 7 10 7a10.4 10.4 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m2 2 20 20"/></svg>'
    : '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
};

UI.setPwToggleState = (inp, btn, revealed) => {
  if (!inp || !btn) return;
  const _t = (window.i18n && typeof window.i18n.T === 'function') ? window.i18n.T : (typeof T === 'function' ? T : null);
  const label = revealed ? (_t ? _t('signin.hidePassword') : 'Hide password') : (_t ? _t('signin.showPassword') : 'Show password');
  btn.innerHTML = pwIcon(revealed);
  btn.setAttribute('aria-label', label);
  btn.setAttribute('title', label);
  btn.setAttribute('aria-pressed', revealed ? 'true' : 'false');
};

UI.enhancePasswordFields = (root) => {
  if (typeof document === 'undefined') return;
  const scope = root || document;
  if (!scope.querySelectorAll) return;
  const inputs = [];
  if (scope.matches && scope.matches('input[type="password"]')) inputs.push(scope);
  scope.querySelectorAll('input[type="password"]').forEach(el => inputs.push(el));

  inputs.forEach(inp => {
    if (inp.dataset.pwEnhanced === '1' || inp.hasAttribute('data-no-pw-toggle')) return;
    inp.dataset.pwEnhanced = '1';

    let wrap = inp.parentElement;
    if (!wrap || !wrap.classList.contains('pw-wrap')) {
      wrap = document.createElement('div');
      wrap.className = 'pw-wrap';
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);
    }

    let btn = wrap.querySelector(':scope > button.pw-toggle');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pw-toggle';
      wrap.appendChild(btn);
    } else {
      btn.type = 'button';
    }

    const sync = () => UI.setPwToggleState(inp, btn, inp.type === 'text');
    sync();

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const start = inp.selectionStart;
      const end = inp.selectionEnd;
      const reveal = inp.type === 'password';
      inp.type = reveal ? 'text' : 'password';
      sync();
      try {
        inp.focus({ preventScroll: true });
        if (typeof start === 'number' && typeof end === 'number') inp.setSelectionRange(start, end);
      } catch (_) { }
    });

    if (inp.form && !inp.form.__pwResetBound) {
      inp.form.__pwResetBound = true;
      inp.form.addEventListener('reset', () => {
        inp.form.querySelectorAll('input[data-pw-enhanced="1"]').forEach(f => {
          f.type = 'password';
          const w = f.closest('.pw-wrap');
          const b = w && w.querySelector(':scope > button.pw-toggle');
          if (b) UI.setPwToggleState(f, b, false);
        });
      });
    }
  });
};

if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const startPwObserver = () => {
    UI.enhancePasswordFields(document);
    const mo = new MutationObserver(muts => {
      for (const m of muts) {
        m.addedNodes.forEach(n => {
          if (n.nodeType === 1) UI.enhancePasswordFields(n);
        });
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) startPwObserver();
  else document.addEventListener('DOMContentLoaded', startPwObserver);
}

if (typeof module !== 'undefined' && module.exports) module.exports = UI;
else window.UI = UI;
