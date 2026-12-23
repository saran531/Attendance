'use strict';
/* Single sign-on with any OpenID Connect provider (Microsoft Entra, Google, Okta, Keycloak...).
   Set it up in Admin → Integrations → Single sign-on, or with OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and APP_URL in .env.
   Settings saved in the app win; the .env values are the fallback. People must already have an account with the same email address. */
const crypto = require('crypto');
const { sha } = require('./util');

module.exports = function (X) {
  const E = X.ENV, states = new Map();
  /* The address people open the app on. .env wins; otherwise the one saved in the app. */
  const appBase = () => (X.APP_URL || String((X.D.settings || {}).appUrl || '')).replace(/\/$/, '');
  /* The provider settings in use: what an admin saved, else the .env values. */
  function cfg() {
    const s = (X.D.settings || {}).sso || {};
    if (s.issuer) return { source: 'settings', on: s.enabled !== false, issuer: s.issuer, clientId: s.clientId || '', clientSecret: s.clientSecret || '', name: s.name || 'Company login', scope: s.scope || 'openid email profile' };
    if (E.OIDC_ISSUER) return { source: 'env', on: true, issuer: E.OIDC_ISSUER, clientId: E.OIDC_CLIENT_ID || '', clientSecret: E.OIDC_CLIENT_SECRET || '', name: E.OIDC_NAME || 'single sign-on', scope: E.OIDC_SCOPE || 'openid email profile' };
    return { source: 'none', on: false, issuer: '', clientId: '', clientSecret: '', name: 'single sign-on', scope: 'openid email profile' };
  }
  const enabled = () => { const c = cfg(); return !!(c.on && c.issuer && c.clientId && c.clientSecret && appBase()); };
  const redirectUri = () => appBase() + '/api/sso/callback';
  let conf = null, confAt = 0, confFor = '', jwks = null, jwksAt = 0;
  const okUrl = u => /^https:\/\//.test(u) || (E.OIDC_ALLOW_HTTP === '1' && /^http:\/\//.test(u));
  const need = (c, m) => { if (!c) throw new Error(m); };
  async function getJson(url, opt) { need(okUrl(url), 'SSO endpoints must use https.'); const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000); try { const r = await fetch(url, { ...opt, signal: ac.signal, redirect: 'error' }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error_description || j.error || 'HTTP ' + r.status); return j; } finally { clearTimeout(t); } }
  async function discover(fresh) {
    const iss = cfg().issuer; if (iss !== confFor) { conf = null; jwks = null; confFor = iss; }
    if (!fresh && conf && Date.now() - confAt < 3600e3) return conf;
    conf = await getJson(iss.replace(/\/$/, '') + '/.well-known/openid-configuration'); confAt = Date.now(); return conf;
  }
  async function keys() { if (jwks && Date.now() - jwksAt < 3600e3) return jwks; jwks = (await getJson((await discover()).jwks_uri)).keys || []; jwksAt = Date.now(); return jwks; }
  const b64u = s => Buffer.from(s, 'base64url');
  async function verifyIdToken(tok, nonce) {
    const [h, p, s] = String(tok).split('.'); need(h && p && s, 'Bad token.'); const head = JSON.parse(b64u(h).toString()), body = JSON.parse(b64u(p).toString()); need(head.alg === 'RS256', 'Unsupported token signature.');
    let k = (await keys()).find(x => x.kid === head.kid); if (!k) { jwks = null; k = (await keys()).find(x => x.kid === head.kid); } need(k, 'Unknown signing key.');
    need(crypto.verify('RSA-SHA256', Buffer.from(h + '.' + p), crypto.createPublicKey({ key: k, format: 'jwk' }), b64u(s)), 'Token signature is wrong.');
    const c = await discover(); need(body.iss === c.issuer || (c.issuer || '').includes('{tenantid}'), 'Token is from a different issuer.'); need([].concat(body.aud).includes(cfg().clientId), 'Token is for a different app.'); need(body.exp * 1000 > Date.now(), 'Token expired.'); need(!nonce || body.nonce === nonce, 'Nonce mismatch.');
    return body;
  }
  async function start() {
    const c = await discover(), K = cfg(), state = crypto.randomBytes(16).toString('hex'), nonce = crypto.randomBytes(16).toString('hex'), ver = crypto.randomBytes(32).toString('base64url');
    states.set(state, { nonce, ver, exp: Date.now() + 10 * 6e4 }); for (const [k, v] of states) if (v.exp < Date.now()) states.delete(k);
    const q = new URLSearchParams({ response_type: 'code', client_id: K.clientId, redirect_uri: redirectUri(), scope: K.scope, state, nonce, code_challenge: crypto.createHash('sha256').update(ver).digest('base64url'), code_challenge_method: 'S256' });
    return c.authorization_endpoint + (c.authorization_endpoint.includes('?') ? '&' : '?') + q;
  }
  /* Returns the matching active user, or throws with a short reason. */
  async function finish(code, state) {
    const st = states.get(state); states.delete(state); need(st && st.exp > Date.now(), 'The sign-in took too long. Try again.'); const c = await discover(), K = cfg();
    const tok = await getJson(c.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), client_id: K.clientId, client_secret: K.clientSecret, code_verifier: st.ver }).toString() });
    const claims = await verifyIdToken(tok.id_token, st.nonce), email = String(claims.email || claims.preferred_username || '').toLowerCase(); need(email && claims.email_verified !== false, 'Your account has no verified email.');
    const u = X.auth.findByEmail(email); need(u, 'No attendance account uses ' + email + '. Ask your admin.'); return u;
  }
  /* Connects to the provider and reads its discovery document and signing keys, without signing anyone in. Used by the admin "Test" button. */
  async function test(over) {
    const K = over || cfg(); need(K.issuer, 'Enter the provider address (issuer) first.'); need(okUrl(K.issuer), 'The provider address must start with https://.');
    const c = await getJson(K.issuer.replace(/\/$/, '') + '/.well-known/openid-configuration'); need(c.authorization_endpoint && c.token_endpoint && c.jwks_uri, 'That address did not return an OpenID Connect configuration.');
    const k = await getJson(c.jwks_uri); return { issuer: c.issuer || K.issuer, authorization: c.authorization_endpoint, token: c.token_endpoint, keys: (k.keys || []).length };
  }
  X.sso = { enabled, start, finish, test, cfg, redirectUri, appBase, name: () => cfg().name, sha };
};
