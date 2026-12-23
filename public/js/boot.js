/* boot.js — initialise i18n/theme, check auth state, drive hash routing. */
'use strict';

const App = window.App;
const API = window.API;
const i18n = window.i18n;
const UI = window.UI;

const ROUTES = ['home', 'clock', 'attendance', 'leave', 'shifts', 'requests', 'inbox', 'account', 'assistant',
  'team', 'approvals', 'roster', 'exceptions', 'team-reports', 'delegation', 'performance',
  'people', 'person', 'onboarding', 'onboard', 'org', 'attendance-admin', 'leave-admin', 'payroll', 'policies',
  'reports', 'announcements', 'audit', 'admin', 'security', 'integrations', 'data', 'health',
  'hr-home', 'team-attendance', 'employees', 'leave-calendar', 'hr-shifts', 'hr-holidays', 'adm-locations', 'adm-departments', 'adm-roles', 'adm-workflows',
  'signin', 'quick', 'reset', 'setup', 'invite', 'gate'];
const PUBLIC_ROUTES = ['signin', 'quick', 'reset', 'setup', 'invite'];

function resetTokenFromLocation() {
  const rawHash = location.hash.replace(/^#/, '');
  const m = rawHash.match(/^(?:reset|invite)(?:=([^&]+)|\?([^#]+))$/);
  if (m) {
    if (m[1]) { try { return decodeURIComponent(m[1]).trim(); } catch (e) { return m[1].trim(); } }
    if (m[2]) {
      const hp = new URLSearchParams(m[2]);
      return (hp.get('token') || hp.get('reset') || '').trim();
    }
  }
  const sp = new URLSearchParams(location.search);
  return (sp.get('reset') || sp.get('invite') || '').trim();
}

function routeFromHash() {
  const raw = location.hash.replace(/^#/, '');
  if (/^(?:reset|invite)(?:=|\?|$)/.test(raw)) return 'reset';
  const sp = new URLSearchParams(location.search);
  if (!raw && (sp.get('reset') || sp.get('invite'))) return 'reset';
  const h = raw.split('?')[0].split('=')[0] || 'home';
  return ROUTES.includes(h) ? h : 'home';
}

function isSignedIn() { return !!App.D && App.D.auth === true; }

function canAccess(route) {
  if (PUBLIC_ROUTES.includes(route)) return true;
  if (!App.hasRoute(route)) return false;
  const me = App.D && App.D.users && App.D.me ? App.D.users[App.D.me] : null;
  const role = (me && me.role) || 'staff';
  if (role === 'admin' && route === 'health') {
    return !!(window.UI.hasPerm && window.UI.hasPerm(App.D, 'data.manage'));
  }
  if ((role === 'hr' || role === 'manager' || role === 'admin') && route === 'person') {
    return !!(window.UI.hasPerm && (window.UI.hasPerm(App.D, 'people.view') || window.UI.hasPerm(App.D, 'people.edit') || window.UI.hasPerm(App.D, 'people.manage')));
  }
  if ((role === 'staff' || role === 'manager' || role === 'hr') && route === 'clock') return true;
  const meta = window.Nav ? window.Nav.meta(route, App.D) : null;
  return !!(meta && meta.item);
}

function defaultHomeRoute(s) {
  const me = s && s.users && s.me ? s.users[s.me] : null;
  const role = me && me.role;
  if (role === 'hr' && canAccess('hr-home')) return 'hr-home';
  if (role === 'manager' && canAccess('team')) return 'team';
  if (role === 'staff') return 'home';
  const nav = s && window.Nav ? window.Nav.forUser(s).flatMap(g => g.items) : [];
  if (role === 'hr' && nav.length) return nav[0].route;
  if (role === 'manager' && nav.length) return nav[0].route;
  return 'home';
}

function showSignedOut(s) {
  const r = routeFromHash();
  if (resetTokenFromLocation()) {
    document.body.classList.add('auth-mode');
    App.showRoute('reset');
  } else if (s && s.setup) App.showRoute('setup');
  else if (PUBLIC_ROUTES.includes(r) && r !== 'signin') App.showRoute(r);
  else {
    // Park the URL on #signin so that a later "#home" after login is a real hash change.
    if (location.hash !== '#signin') history.replaceState(null, '', '#signin');
    App.showRoute('signin');
  }
}

async function initAuth() {
  let s;
  try { s = await App.fetchState(); }
  catch (e) { s = App.D; }
  // Invitation / reset token links must always open the dedicated Set Your Password screen,
  // even if another user currently has an active session in this browser.
  if (resetTokenFromLocation()) {
    document.body.classList.add('auth-mode');
    document.body.classList.remove('signed-in');
    App.showRoute('reset');
    return;
  }
  if (!s) { App.showRoute('signin'); return; }
  if (s.auth) {
    if (App.gateBlocked()) App.showRoute('gate');
    else {
      const r = routeFromHash();
      App.showRoute(PUBLIC_ROUTES.includes(r) || !canAccess(r) ? defaultHomeRoute(s) : r);
    }
  } else {
    showSignedOut(s);
  }
}

function navigate(route) {
  location.hash = '#' + route;
}

async function handleHash() {
  if (resetTokenFromLocation()) {
    document.body.classList.add('auth-mode');
    document.body.classList.remove('signed-in');
    App.showRoute('reset');
    return;
  }
  // A sign-in just happened on the signin page, which then changed the hash: reload the state first.
  if (!isSignedIn()) { try { await App.fetchState(); } catch (e) { /* stay signed out */ } }
  const route = routeFromHash();
  if (!isSignedIn()) { showSignedOut(App.D); return; }
  if (App.gateBlocked() && route !== 'account') { App.showRoute('gate'); return; }
  document.body.classList.remove('auth-mode');
  document.body.classList.add('signed-in');
  App.showRoute(PUBLIC_ROUTES.includes(route) || !canAccess(route) ? defaultHomeRoute(App.D) : route);
}

function bindHeader() {
  const sel = document.getElementById('hdrLang');
  if (sel) {
    sel.innerHTML = '';
    i18n.LANG_KEYS.forEach(k => {
      const o = document.createElement('option');
      o.value = k; o.textContent = i18n.T('lang.' + k);
      sel.appendChild(o);
    });
    sel.value = i18n.lang();
    sel.onchange = () => {
      i18n.setLang(sel.value); UI.lang.save(sel.value);
      App.renderShell(); App.applyI18n();
      handleHash();
    };
  }

  const signoutBtn = document.getElementById('hdrSignout');
  if (signoutBtn) {
    signoutBtn.onclick = async (e) => {
      e.preventDefault();
      try { await API.logout(); } catch (err) { /* already signed out */ }
      location.hash = '#signin';
      location.reload();
    };
  }

  // theme button: cycle auto -> light -> dark
  const themeBtn = document.getElementById('hdrTheme');
  if (themeBtn) {
    themeBtn.onclick = () => {
      const modes = UI.theme.modes;
      const next = modes[(modes.indexOf(UI.theme.load()) + 1) % modes.length];
      UI.theme.save(next); UI.theme.apply(next);
      App.renderShell();
    };
  }

  // bell -> inbox
  const bell = document.getElementById('hdrBell');
  if (bell) bell.onclick = () => navigate('inbox');

  const menu = document.getElementById('menuBtn');
  if (menu) menu.onclick = () => App.toggleSidebar();
  const collapse = document.getElementById('sideCollapse');
  if (collapse) collapse.onclick = () => App.toggleSidebar();
  const scrim = document.getElementById('sidebarScrim');
  if (scrim) scrim.onclick = () => App.closeSidebar();
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') App.closeSidebar();
  });
  window.addEventListener('resize', () => {
    if (!window.matchMedia('(max-width: 900px)').matches) App.closeSidebar();
  });
  // Keep a hash link clickable from inside the drawer.
  document.getElementById('sideNav')?.addEventListener('click', e => {
    if (e.target.closest('.side-link')) App.closeSidebar();
  });
}

async function boot() {
  i18n.setLang(UI.lang.load());
  UI.theme.init();
  try { if (localStorage.getItem('att.sideCollapsed') === '1') document.body.classList.add('side-collapsed'); } catch (e) { }
  bindHeader();
  window.addEventListener('hashchange', handleHash);
  await initAuth();
  App.startRefreshLoop();
}

boot().catch(err => {
  console.error('Boot failed:', err);
  const main = document.querySelector('.site-main');
  if (main) main.innerHTML = '<div class="card" style="margin:20px"><h2>Could not start</h2><p class="note">' + UI.esc(err && err.message || err) + '</p></div>';
});
