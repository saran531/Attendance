'use strict';
/* Single sign-on test against a local fake OpenID Connect provider.  Run: node tests/sso.js */
const { spawn } = require('child_process'), crypto = require('crypto'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), APP = 3919, IDP = 3918, BASE = 'http://127.0.0.1:' + APP, ISS = 'http://127.0.0.1:' + IDP, CID = 'client-123';
const { startTestMongo } = require('./mongo-helper');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let r; // shared result variable
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...key.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
let next = { email: 'sue@test.local', signer: key.privateKey, aud: CID, exp: 3600, verified: true }; const codes = new Map();
const idp = http.createServer((req, res) => {
  const u = new URL(req.url, ISS), json = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/.well-known/openid-configuration') return json({ issuer: ISS, authorization_endpoint: ISS + '/authorize', token_endpoint: ISS + '/token', jwks_uri: ISS + '/jwks' });
  if (u.pathname === '/jwks') return json({ keys: [jwk] });
  if (u.pathname === '/authorize') { const code = crypto.randomBytes(8).toString('hex'); codes.set(code, { nonce: u.searchParams.get('nonce'), challenge: u.searchParams.get('code_challenge') }); res.writeHead(302, { Location: u.searchParams.get('redirect_uri') + '?code=' + code + '&state=' + u.searchParams.get('state') }); return res.end(); }
  if (u.pathname === '/token') { let b = ''; req.on('data', d => b += d); req.on('end', () => { const f = new URLSearchParams(b), c = codes.get(f.get('code')); if (!c || f.get('client_secret') !== 'secret-xyz') return json({ error: 'invalid_grant' }, 400);
    if (crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('base64url') !== c.challenge) return json({ error: 'invalid_grant', error_description: 'PKCE failed' }, 400);
    const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }), body = b64({ iss: ISS, aud: next.aud, exp: Math.floor(Date.now() / 1000) + next.exp, nonce: c.nonce, email: next.email, email_verified: next.verified });
    json({ id_token: head + '.' + body + '.' + crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), next.signer).toString('base64url') }); }); return; }
  json({ error: 'nope' }, 404);
});
function client() { const jar = {}; const call = async (method, url, body) => { const h = { Cookie: Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ') }; if (body) { h['Content-Type'] = 'application/json'; h['x-att'] = '1'; } const r = await fetch(url.startsWith('http') ? url : BASE + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' }); (r.headers.getSetCookie() || []).forEach(c => { const [kv] = c.split(';'), i = kv.indexOf('='); if (/Max-Age=0/i.test(c)) delete jar[kv.slice(0, i)]; else jar[kv.slice(0, i)] = kv.slice(i + 1); }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { } return { status: r.status, loc: r.headers.get('location'), json: j }; }; return { call, jar }; }
async function sso(email, opts = {}) { next = { email, signer: key.privateKey, aud: CID, exp: 3600, verified: true, ...opts }; const c = client(); r = await c.call('GET', '/api/sso/start'); if (r.status !== 302) return { c, step: 'start', r }; r = await c.call('GET', r.loc); r = await c.call('GET', r.loc.replace(BASE, '')); return { c, r }; }

(async () => {
  const mongo = await startTestMongo('twin_nova_sso_test');
  await new Promise(r => idp.listen(IDP, '127.0.0.1', r)); const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'att-sso-'));
  const srv = spawn('node', ['server.js'], { cwd: ROOT, env: { ...process.env, ...mongo.env, PORT: APP + '', HOST: '127.0.0.1', DATA_DIR: DATA, APP_URL: BASE, OIDC_ISSUER: ISS, OIDC_CLIENT_ID: CID, OIDC_CLIENT_SECRET: 'secret-xyz', OIDC_ALLOW_HTTP: '1', OIDC_NAME: 'Company login' } }); let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch (e) { } await sleep(150); }
  try {
    const admin = client(); ok((await admin.call('GET', '/api/state')).json.sso === 'Company login', 'login page offers single sign-on'); await admin.call('POST', '/api/setup', { org: 'T', name: 'Ada', username: 'ada', password: 'Admin#1234', region: 'HQ', tz: 'UTC' });
    r = await admin.call('POST', '/api/act', { type: 'addUser', p: { name: 'Sue', username: 'sue', password: 'Sue#123456', email: 'sue@test.local', region: 'HQ' } }); ok(r.status === 200, 'user created');
    await admin.call('POST', '/api/act', { type: 'addUser', p: { name: 'Gone', username: 'gone', password: 'Gone#12345', email: 'gone@test.local', region: 'HQ' } }); const st = (await admin.call('GET', '/api/state')).json, gone = Object.values(st.users).find(u => u.username === 'gone').id;
    await admin.call('POST', '/api/act', { type: 'updUser', p: { id: gone, region: 'HQ', role: 'staff', active: false } });
    let x = await sso('sue@test.local'); ok(x.r.status === 302 && x.r.loc === '/', 'known person is signed in (' + x.r.loc + ')'); let me = (await x.c.call('GET', '/api/state')).json; ok(me.auth === true, 'session works after single sign-on'); ok(Object.values(me.users).some(u => u.username === 'sue' && !u.other), 'signed in as the matching person');
    x = await sso('SUE@Test.Local'); ok(x.r.status === 302 && x.r.loc === '/', 'email match ignores letter case');
    x = await sso('stranger@test.local'); ok(/sso-error/.test(x.r.loc), 'unknown email is refused and not auto-created'); ok(!(await x.c.call('GET', '/api/state')).json.auth, 'no session for an unknown email');
    x = await sso('gone@test.local'); ok(/sso-error/.test(x.r.loc), 'inactive account is refused');
    x = await sso('sue@test.local', { signer: other.privateKey }); ok(/sso-error/.test(x.r.loc), 'token signed with the wrong key is refused');
    x = await sso('sue@test.local', { aud: 'someone-else' }); ok(/sso-error/.test(x.r.loc), 'token for another app is refused');
    x = await sso('sue@test.local', { exp: -60 }); ok(/sso-error/.test(x.r.loc), 'expired token is refused');
    x = await sso('sue@test.local', { verified: false }); ok(/sso-error/.test(x.r.loc), 'unverified email is refused');
    const c = client(); r = await c.call('GET', '/api/sso/start'); const loc = r.loc; r = await c.call('GET', loc); const cb = r.loc.replace(BASE, ''); r = await c.call('GET', cb.replace(/state=[a-f0-9]+/, 'state=forged')); ok(/sso-error/.test(r.loc), 'forged state is refused');
    r = await c.call('GET', cb); ok(/sso-error/.test(r.loc), 'a used sign-in link cannot be replayed (state is single use)');
  } catch (e) { fail++; console.log(e.stack); }
  srv.kill(); idp.close(); await mongo.stop(); try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { } console.log(`\n${pass} passed, ${fail} failed`); if (fail) console.log(log.split('\n').filter(l => /Error/.test(l)).join('\n')); process.exit(fail ? 1 : 0);
})();
