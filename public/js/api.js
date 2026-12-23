/* api.js — thin fetch wrapper for the attendance backend.
   Every POST sends Content-Type: application/json and the X-Att: 1 CSRF header.
   Time comes from the server (state.now); this module never touches the device clock. */
'use strict';

const API = '/api';

function headers() {
  return { 'Content-Type': 'application/json', 'X-Att': '1', Accept: 'application/json' };
}

async function apiJson(path, body) {
  const res = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: headers(),
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Server error (HTTP ' + res.status + ')' }));
    const e = new Error(err.error || 'Request failed.');
    e.status = res.status;
    e.error = err.error;
    throw e;
  }
  return res.json();
}

/* GET /api/state — signed in or public info. */
async function getState() { return apiJson('/state'); }

/* Actions */
async function act(type, p) {
  const res = await apiJson('/act', { type, p });
  return res; // {ok, msg?, data?, state}
}

/* Sign in / out / setup / quick */
async function login(username, password) {
  return apiJson('/login', { username, password });
}
async function login2fa(ticket, code) {
  return apiJson('/login2fa', { ticket, code });
}
async function logout() { return apiJson('/logout', {}); }
async function setup(b) { return apiJson('/setup', b); }
async function forgot(username) { return apiJson('/forgot', { username }); }
async function validateReset(token) { return apiJson('/reset/validate', { token }); }
async function reset(token, password, confirm) {
  const payload = confirm === undefined ? { token, password } : { token, password, confirm };
  return apiJson('/reset', payload);
}

/* Quick clock-in (shared tablet). probe first, then punch. */
async function quickProbe() { return apiJson('/quick', { probe: true }); }
async function quickPunch(username, password, mode, geo, photo) {
  return apiJson('/quick', { username, password, mode, geo, photo });
}

/* SSO */
async function ssoStart() {
  const res = await fetch(API + '/sso/start', { method: 'GET', credentials: 'same-origin' });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || 'SSO unavailable.'); }
  return res.headers.get('Location') || '/';
}

/* Photo / certificate */
function photoUrl(uid, date) { return API + '/photo?u=' + encodeURIComponent(uid) + '&d=' + encodeURIComponent(date); }

const APImod = { API, getState, act, login, login2fa, logout, setup, forgot, validateReset, reset,
  quickProbe, quickPunch, ssoStart, photoUrl, apiJson };
if (typeof module !== 'undefined' && module.exports) module.exports = APImod;
else window.API = APImod;
