/* app.js — employee front end: shell, routing, state refresh, page registry.
   Depends on core.js (business rules), i18n.js, ui.js, api.js and the page modules. */
'use strict';

/* ---------- globals ---------- */
let D = null;              // full signed-in state from server
let S = {};                // UI state: {tab, sub, focusGuard, clockTimer}
let C = null;              // core rules (browser instance)
let refreshing = false;
let routePages = {};       // route -> {init, render}
let currentRoute = null;

/* ---------- core bridge ---------- */
// Browser core: same rules as server, with server clock drift correction.
function makeBrowserCore() {
  const env = {
    getD: () => D || {},
    now: () => Date.now() + (D ? (D.now - D._fetchAt || 0) : 0),
  };
  return makeCore(env);
}

/* ---------- DOM refs ---------- */
const els = {};

/* ---------- rendering ---------- */
function esc(s) { return i18n.esc(s); }
function T(k, p) { return i18n.T(k, p); }

function setTitle() {
  const meta = window.Nav ? window.Nav.meta(currentRoute, D) : null;
  const label = meta && meta.label ? meta.label : (currentRoute ? T('nav.' + currentRoute) : '');
  document.title = T('app.name') + ' \u2014 ' + label;
}

function renderPageHeading() {
  const meta = (window.Nav && currentRoute) ? window.Nav.meta(currentRoute, D) : { label: '', group: '' };
  const title = el('pageTitle');
  const eyebrow = el('pageEyebrow');
  if (title) title.textContent = meta.label || '';
  if (eyebrow) eyebrow.textContent = meta.group || '';
}

function showRoute(route) {
  currentRoute = route;
  setTitle();
  UI.$$('.pane[data-route]').forEach(el => UI.hide(el));
  const pane = document.getElementById('p-' + route);
  if (pane) UI.show(pane);
  document.body.setAttribute('data-route', route);
  // nav active states
  UI.$$('.side-link').forEach(b => {
    const on = b.getAttribute('data-route') === route;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  UI.$$('.bt-btn').forEach(b => b.setAttribute('aria-selected', b.getAttribute('data-route') === route ? 'true' : 'false'));
  renderPageHeading();
  if (routePages[route] && routePages[route].render) routePages[route].render(D, S);
  applyI18n();
  closeSidebar();
  window.scrollTo(0, 0);
}

/* ---------- i18n binding ---------- */
function applyI18n() { i18n.applyI18n(document); UI.a11y(document); }

/* ---------- shell ---------- */
const ROLE_LABEL = { staff: 'Employee', manager: 'Manager', hr: 'HR', admin: 'Administrator' };

function renderShell() {
  const me = D && D.users ? D.users[D.me] : null;
  const unread = D && D.unread != null ? D.unread : 0;
  const org = D && D.settings ? D.settings.org : T('app.name');
  const signedIn = !!(D && D.auth);

  document.body.classList.toggle('auth-mode', !signedIn);
  document.body.classList.toggle('signed-in', signedIn);

  const hdrActions = document.getElementById('hdrActions');
  if (hdrActions) hdrActions.hidden = !signedIn;

  const h = document.getElementById('hdrBrand');
  if (h) {
    h.innerHTML = '';
    if (D && D.settings && D.settings.logo) {
      const img = document.createElement('img');
      img.src = D.settings.logo;
      img.alt = '';
      img.className = 'logo';
      h.appendChild(img);
    }
    const text = document.createElement('span');
    text.className = 'brand-text';
    const orgName = document.createElement('span');
    orgName.className = 'org';
    orgName.textContent = org || 'People';
    const sub = document.createElement('span');
    sub.className = 'brand-sub';
    sub.textContent = 'People';
    text.appendChild(orgName);
    if (org && org !== 'People') text.appendChild(sub);
    h.appendChild(text);
  }

  const unreadEl = document.getElementById('hdrUnread');
  if (unreadEl) {
    unreadEl.textContent = unread > 99 ? '99+' : (unread > 0 ? String(unread) : '');
    unreadEl.hidden = unread <= 0;
    unreadEl.setAttribute('aria-label', unread > 0 ? T('header.unreadN', { n: unread }) : T('header.noUnread'));
  }

  const roleChip = document.getElementById('hdrRole');
  if (roleChip && me) {
    roleChip.textContent = ROLE_LABEL[me.role] || me.role || 'Employee';
    roleChip.className = 'role ' + (me.role === 'admin' ? 'admin' : me.role === 'manager' ? 'manager' : me.role === 'hr' ? 'hr' : '');
    roleChip.hidden = false;
  }
  const avatar = document.getElementById('hdrAvatar');
  if (avatar && me) avatar.textContent = (me.name || '?').slice(0, 1).toUpperCase();
  const meName = document.getElementById('hdrMe');
  if (meName && me) meName.textContent = me.name || '';
  if (meName && me) meName.setAttribute('title', me.name || '');

  const signout = document.getElementById('hdrSignout');
  if (signout && !signout.innerHTML) signout.innerHTML = window.Icons ? window.Icons.svg('logout', 18) : 'Sign out';
  const menu = document.getElementById('menuBtn');
  if (menu && !menu.innerHTML) menu.innerHTML = window.Icons ? window.Icons.svg('menu', 20) : 'Menu';
  const collapse = document.getElementById('sideCollapse');
  if (collapse && !collapse.innerHTML) collapse.innerHTML = window.Icons ? window.Icons.svg('chevron', 18) : '';
  const bellIcon = document.querySelector('#hdrBell .bell');
  if (bellIcon && window.Icons) bellIcon.innerHTML = window.Icons.svg('bell', 20);

  // sidebar footer card
  const foot = document.getElementById('sideFoot');
  if (foot) {
    if (me && signedIn) {
      foot.innerHTML = '<div class="side-user"><div class="av">' + UI.esc((me.name || '?').slice(0, 1).toUpperCase()) + '</div><div class="side-user-info"><b>' + UI.esc(me.name || '') + '</b><span>' + UI.esc(ROLE_LABEL[me.role] || me.role || '') + '</span></div></div>';
    } else foot.innerHTML = '';
  }

  // banners
  renderBanners();
  renderNav();
  renderPageHeading();

  // theme + language selects reflect current values
  const themeSel = document.getElementById('hdrThemeIcon');
  if (themeSel) {
    const mode = UI.theme.load();
    themeSel.innerHTML = window.Icons ? window.Icons.svg(mode === 'dark' ? 'moon' : mode === 'light' ? 'sun' : 'monitor', 18) : ({ auto: '\u25D0', light: '\u2600\uFE0F', dark: '\u263E' })[mode] || '\u25D0';
  }
  const langSel = document.getElementById('hdrLang');
  if (langSel) langSel.value = i18n.lang();
}

function renderBanners() {
  const box = document.getElementById('banners');
  if (!box) return;
  box.innerHTML = '';
  const add = (kind, title, body, action, actionLabel, dismissible) => {
    const div = document.createElement('div');
    div.className = 'banner banner-' + kind;
    div.setAttribute('role', 'status');
    div.setAttribute('aria-live', 'polite');
    const t = document.createElement('strong'); t.textContent = title; div.appendChild(t);
    if (body) { const b = document.createElement('span'); b.textContent = body; div.appendChild(b); }
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'sm link'; btn.textContent = actionLabel || T('btn.close');
      btn.onclick = e => { e.stopPropagation(); action(); if (dismissible) UI.hide(div); };
      div.appendChild(btn);
    }
    if (dismissible) {
      const db = document.createElement('button');
      db.type = 'button'; db.className = 'sm link'; db.textContent = T('btn.close');
      db.onclick = e => { e.stopPropagation(); UI.hide(div); };
      div.appendChild(db);
    }
    box.appendChild(div);
  };

  if (D && D.mustChange) {
    add('tmp', T('banner.tmpPw.title'), T('banner.tmpPw.body'), () => go('account', { tab: 'password' }), T('account.password'), false);
  }
  if (D && D.need2fa) {
    add('tfa', T('banner.need2fa.title'), T('banner.need2fa.body'), () => go('account', { tab: 'tfa' }), T('account.tfaSetup'), false);
  }
  if (D && D.announce && D.announce.length) {
    D.announce.slice(0, 3).forEach(a => {
      add('ann', a.title, a.body, undefined, undefined, true);
    });
  }
  if (S.offline) {
    add('offline', T('banner.offline.title'), T('banner.offline.body'), undefined, undefined, true);
  }
  if (S.sessionExpired) {
    add('sess', T('banner.sessionExpired.title'), T('banner.sessionExpired.body'), () => location.reload(), T('btn.signOut'), true);
  }
}

/* ---------- navigation ---------- */
function hasRoute(route) { return !!(route && routePages[route]); }

function renderNav() {
  const side = el('sideNav');
  const bottom = el('bottomTabs');
  if (!side || !bottom) return;
  side.innerHTML = '';
  bottom.innerHTML = '';
  if (!D || !D.auth || !window.Nav) return;

  const groups = window.Nav.forUser(D)
    .map(g => ({ ...g, items: g.items.filter(i => hasRoute(i.route)) }))
    .filter(g => g.items.length);
  groups.forEach(group => {
    const wrap = document.createElement('div');
    wrap.className = 'side-group';
    const label = document.createElement('div');
    label.className = 'side-label';
    label.textContent = group.label;
    wrap.appendChild(label);
    group.items.forEach(item => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'side-link';
      b.setAttribute('data-route', item.route);
      b.title = item.label;
      b.innerHTML = '<span class="side-ic">' + (item.icon && window.Icons ? window.Icons.svg(item.icon, 19) : '') + '</span><span class="side-text">' + UI.esc(item.label) + '</span>';
      b.onclick = () => go(item.route);
      wrap.appendChild(b);
    });
    side.appendChild(wrap);
  });

  const BOTTOM_SHORT = { 'Leave Management': 'Leave' };
  window.Nav.bottomFor(D, hasRoute).forEach(item => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bt-btn';
    b.setAttribute('data-route', item.route);
    b.setAttribute('aria-label', item.label);
    const shortLabel = BOTTOM_SHORT[item.label] || item.label;
    b.innerHTML = '<span class="bt-ic">' + (item.icon && window.Icons ? window.Icons.svg(item.icon, 21) : '') + '</span><span class="bt-label">' + UI.esc(shortLabel) + '</span>';
    b.onclick = () => go(item.route);
    bottom.appendChild(b);
  });

  if (currentRoute) {
    UI.$$('.side-link').forEach(b => {
      const on = b.getAttribute('data-route') === currentRoute;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    UI.$$('.bt-btn').forEach(b => b.setAttribute('aria-selected', b.getAttribute('data-route') === currentRoute ? 'true' : 'false'));
  }
}

/* ---------- sidebar drawer ---------- */
function openSidebar() {
  document.body.classList.add('side-open');
  const scrim = el('sidebarScrim');
  if (scrim) scrim.hidden = false;
}
function closeSidebar() {
  document.body.classList.remove('side-open');
  const scrim = el('sidebarScrim');
  if (scrim) scrim.hidden = true;
}
function toggleSidebar() {
  if (window.matchMedia('(max-width: 900px)').matches) {
    if (document.body.classList.contains('side-open')) closeSidebar(); else openSidebar();
  } else {
    const next = !document.body.classList.contains('side-collapsed');
    document.body.classList.toggle('side-collapsed', next);
    try { localStorage.setItem('att.sideCollapsed', next ? '1' : '0'); } catch (e) { }
  }
}

function el(id) { return document.getElementById(id); }

/* ---------- state fetch & refresh ---------- */
async function fetchState() {
  if (refreshing) return;
  refreshing = true;
  try {
    const s = await API.getState();
    S.offline = false; S.sessionExpired = false;
    D = s;
    D._fetchAt = Date.now();
    C = makeBrowserCore();
    renderShell();
    if (currentRoute && routePages[currentRoute] && routePages[currentRoute].render) {
      routePages[currentRoute].render(D, S);
    }
    applyI18n();
    return s;
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      S.sessionExpired = true;
      renderShell();
      applyI18n();
    } else {
      S.offline = true;
      renderBanners();
    }
    throw e;
  } finally {
    refreshing = false;
  }
}

function focusGuardActive() {
  return document.activeElement && (document.activeElement.tagName === 'INPUT' ||
    document.activeElement.tagName === 'TEXTAREA' || document.activeElement.tagName === 'SELECT' ||
    document.activeElement.isContentEditable);
}

let refreshTimer = null;
function scheduleRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    if (!focusGuardActive()) { try { await fetchState(); } catch (e) {} }
    scheduleRefresh();
  }, 60000);
}

function startRefreshLoop() {
  scheduleRefresh();
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && !focusGuardActive()) {
      try { await fetchState(); } catch (e) {}
    }
  });
}

/* ---------- action wrapper: act + refresh + re-render ---------- */
async function doAct(type, p, opts = {}) {
  const btn = opts.button;
  UI.busy(btn, true);
  try {
    const res = await API.act(type, p);
    if (!res.ok && res.error) { UI.msg(opts.msgId || 'pageMsg', res.error, 'err'); return res; }
    if (res.msg) { UI.msg(opts.msgId || 'pageMsg', res.msg, 'ok'); }
    D = res.state || D;
    if (D) D._fetchAt = Date.now();
    C = makeBrowserCore();
    renderShell();
    if (currentRoute && routePages[currentRoute] && routePages[currentRoute].render) {
      routePages[currentRoute].render(D, S);
    }
    applyI18n();
    return res;
  } catch (e) {
    UI.msg(opts.msgId || 'pageMsg', e.error || e.message || T('common.error'), 'err');
    return { ok: false, error: e.error || e.message };
  } finally {
    UI.busy(btn, false);
  }
}

/* ---------- registration ---------- */
function registerRoute(route, mod) { routePages[route] = mod; }

/* Navigate with the address bar in step: pages can pass parameters (for example a person id) in S.params. */
function go(route, params) {
  S.params = params || {};
  if (location.hash === '#' + route) showRoute(route); else location.hash = '#' + route;
}

/* ---------- auth gate helpers ---------- */
function gateBlocked() {
  return D && (D.mustChange || D.need2fa);
}

const App = {
  get D() { return D; },
  get C() { return C; },
  get S() { return S; },
  showRoute, renderShell, renderBanners, renderPageHeading, fetchState, startRefreshLoop, doAct,
  registerRoute, hasRoute, gateBlocked, esc, T, applyI18n, makeBrowserCore, go,
  openSidebar, closeSidebar, toggleSidebar,
};
if (typeof module !== 'undefined' && module.exports) module.exports = App;
else window.App = App;
