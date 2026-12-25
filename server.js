'use strict';
/* Attendance server: Node.js 18+, MongoDB Atlas primary store (official mongodb driver) + nodemailer for email. */
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const { makeCore, util: CU } = require('./public/core.js');
const { kAdd } = CU;
const U = require('./lib/util.js'), { UserErr, need, isDate, str, safeEq, cleanIp, ipAllowed } = U;
const { applyDnsServers } = require('./database/connection.js');

// ---------- config
try { fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n').forEach(l => { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch (e) { }
const ENV = process.env, PORT = +ENV.PORT || 3000, HOST = ENV.HOST || '0.0.0.0', DATA = path.resolve(ENV.DATA_DIR || (ENV.VERCEL ? '/tmp/data' : path.join(__dirname, 'data')));
const X = {
  ENV, PORT, HOST, DATA, U, VERSION: '2.0.0',
  APP_URL: (ENV.APP_URL || '').replace(/\/$/, ''),
  TRUST_PROXY: ENV.TRUST_PROXY === '1',
  SEED_DIR: path.join(__dirname, 'seed'),
  DIRS: { photos: path.join(DATA, 'photos'), backups: path.join(DATA, 'backups'), certs: path.join(DATA, 'certs') },
  actions: {}
};
X.reg = (name, perm, fn) => { X.actions[name] = { perm, fn }; };
Object.values(X.DIRS).concat([DATA]).forEach(d => fs.mkdirSync(d, { recursive: true }));

require('./lib/store.js')(X);
X.C = makeCore({ getD: () => X.D, now: () => Date.now(), scopeIds: uid => X.scopeList(uid) });
// Explicit static imports so serverless bundlers (e.g. Vercel NFT/ncc) trace every module and its dependencies.
require('./lib/perms.js')(X);
require('./lib/auth.js')(X);
require('./lib/mail.js')(X);
require('./lib/work.js')(X);
require('./lib/account.js')(X);
require('./lib/admin.js')(X);
require('./lib/reports.js')(X);
require('./lib/assistant.js')(X);
require('./lib/jobs.js')(X);
require('./lib/sso.js')(X);
require('./lib/perf.js')(X);
require('./lib/ops.js')(X);
const C = X.C, D = () => X.D, A = X.auth;

// ---------- state sent to the browser
async function stateFor(uid, sessKey) {
  const me = D().users[uid], rawIds = X.visibleIds(uid), S = D().settings, since = kAdd(C.todayOf(uid).slice(0, 7) + '-01', -400), has = p => X.has(uid, p), today = C.todayOf(uid);
  const canPeople = has('people.view') || has('team.view') || has('people.add') || has('people.edit') || has('attendance.view') || has('leave.view') || has('approve') || has('roster.manage') || has('reports.view') || has('performance.manage');
  const ids = new Set(canPeople ? rawIds : [uid]);
  const pick = (obj, filt, allowAll) => {
    const scope = allowAll === false ? new Set([uid]) : ids;
    const o = {};
    scope.forEach(i => { if (obj[i]) o[i] = filt ? filt(obj[i]) : obj[i]; });
    return o;
  };
  const canDays = has('attendance.view') || has('attendance.edit') || has('roster.manage') || has('payroll.view');
  const canLeaves = has('leave.view') || has('approve') || has('approve.final') || has('payroll.view');
  const canCorr = has('attendance.view') || has('attendance.edit') || has('approve');
  const canReqs = has('leave.view') || has('attendance.view') || has('approve');
  const canDec = canLeaves || canCorr || canReqs;
  const users = {}, seeNotes = has('people.manage') || has('people.edit'), allUsers = Object.values(D().users);
  allUsers.forEach(x => {
    if (!ids.has(x.id)) return;
    const { hash, salt, algo, tfa, tfaPending, ...rest } = x;
    if (!seeNotes) delete rest.notes;
    if (x.id === uid || seeNotes) rest.tfaOn = !!(tfa && tfa.on);
    users[x.id] = rest;
  });
  const colleagues = allUsers
    .filter(x => x.id !== uid && x.active !== false && x.region && x.region === me.region)
    .map(x => ({ id: x.id, name: x.name, role: x.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const referenced = new Set(), ref = id => { if (id && id !== uid && !users[id] && D().users[id]) referenced.add(id); };
  Object.values(D().leaves[uid] || {}).forEach(x => ref(x.by));
  Object.values(D().corr[uid] || {}).forEach(x => ref(x.by));
  Object.values(D().reqs[uid] || {}).forEach(x => ref(x.by));
  Object.values(D().dec[uid] || {}).forEach(x => ref(x.by));
  Object.values(D().swaps).forEach(s => { if (s.from === uid || s.to === uid) { ref(s.from); ref(s.to); } });
  if (me.manager) ref(me.manager);
  if (me.delegate && me.delegate.to) ref(me.delegate.to);
  const people = {};
  referenced.forEach(id => { const u = D().users[id]; if (u) people[id] = { id: u.id, name: u.name, role: u.role, active: u.active }; });
  const settings = { ...S }; if (!has('integrations.manage')) settings.webhooks = []; else settings.webhooks = S.webhooks.map(h => ({ ...h, secret: h.secret ? '••••' + h.secret.slice(-4) : '' })); if (!has('settings.manage')) settings.ipAllow = [];
  const mask = v => v ? '••••' + String(v).slice(-4) : '';
  settings.smtp = { ...(S.smtp || {}), pass: has('mail.manage') ? mask((S.smtp || {}).pass) : '' };
  settings.sso = { ...(S.sso || {}), clientSecret: has('integrations.manage') ? mask((S.sso || {}).clientSecret) : '' };
  settings.payConnectors = (S.payConnectors || []).map(x => ({ ...x, secret: has('integrations.manage') ? mask(x.secret) : '' }));
  const days = pick(D().days, m => { const o = {}; Object.keys(m).forEach(k => { if (k >= since) { const { ip, ...r } = m[k]; o[k] = r; } }); return o; }, canDays);
  const canRoles = has('roles.manage') || has('people.manage') || has('people.add') || has('people.edit');
  const teams = {};
  Object.values(D().teams || {}).forEach(t => {
    if (!t) return;
    if (has('*') || has('roles.manage') || has('people.view') || has('people.add') || has('people.edit') || t.managerUid === uid) teams[t.id] = { ...t };
  });
  const swaps = Object.values(D().swaps).filter(s => s.status !== 'cancelled' && ((canDays ? ids.has(s.from) || ids.has(s.to) : s.from === uid || s.to === uid)) && s.date >= kAdd(today, -30)), openShifts = Object.values(D().openShifts).filter(o => o.date >= kAdd(today, -7) && (has('roster.manage') || o.region === me.region));
  const ann = Object.values(D().announce).filter(a => has('announce.manage') || ((!a.until || a.until >= today) && (!(a.audience || {}).dept || a.audience.dept === me.dept) && (!(a.audience || {}).region || a.audience.region === me.region))).sort((a, b) => b.created - a.created).slice(0, 30);
  const notes = (D().notes[uid] || []).slice(-300), reports = Object.values(D().reports).filter(r => r.owner === uid || has('*'));
  const src = {}; Object.entries(X.reportSources).forEach(([k, v]) => { if (!v.perm || has(v.perm)) src[k] = { title: v.title, max: v.max || 0, columns: v.cols }; });
  const sessions = await A.sessionsOf(uid, sessKey);
  const out = { me: uid, now: Date.now(), mailReady: X.mailReady(), settings, users, teams, colleagues, people, days, leaves: pick(D().leaves, null, canLeaves), corr: pick(D().corr, null, canCorr), reqs: pick(D().reqs, null, canReqs), dec: pick(D().dec, null, canDec), roster: pick(D().roster, null, canDays), holidays: D().holidays,
    perms: [...X.permsOf(uid)], scope: X.scopeOf(uid), roles: canRoles ? D().roles : (me.roleId && D().roles[me.roleId] ? { [me.roleId]: D().roles[me.roleId] } : {}), allPerms: canRoles ? X.PERMS : undefined, builtinRoles: canRoles ? X.BUILTIN : undefined,
    hrPerms: has('*') || has('people.add') || has('people.edit') ? X.HR_PERMS : undefined,
    managerPerms: has('*') || has('people.add') || has('people.edit') ? X.MANAGER_PERMS : undefined,
    notes, unread: notes.filter(n => !n.read).length, announce: ann, swaps, openShifts, sessions, tfa: { on: !!(me.tfa && me.tfa.on), pending: !!me.tfaPending }, need2fa: A.needTfaSetup(me),
    reports, reportSources: src, reportPeriods: X.reportPeriods, assistant: true,
    audit: has('audit.view') ? D().audit.slice(-3000) : [], mailLog: has('audit.view') || has('mail.manage') ? D().mailLog.slice(-300) : [] };
  if (has('integrations.manage')) out.apiKeys = Object.values(D().apiKeys).map(({ hash, ...k }) => k);
  const perf = { goals: {}, reviews: {} };
  ids.forEach(i => { if (i === uid || has('performance.manage')) { if ((D().perf.goals || {})[i]) perf.goals[i] = D().perf.goals[i]; if ((D().perf.reviews || {})[i]) perf.reviews[i] = D().perf.reviews[i]; } });
  out.perf = perf;
  if (has('people.manage') || has('people.edit')) out.devices = Object.values(D().devices).map(({ hash, ...d }) => d);
  else out.devices = Object.values(D().devices).filter(d => d.uid === uid && d.kind === 'user').map(({ hash, ...d }) => d);
  const payAll = has('payroll.prepare') || has('payroll.lock') || has('payroll.unlock');
  out.payroll = payAll || has('payroll.view') ? Object.fromEntries(Object.entries(D().payroll).map(([k, v]) => { const { snapshot, ...rest } = v; return [k, payAll ? v : rest]; })) : {};
  out.needOnboard = !!(me.onboard && me.onboard.done === false);
  out.ssoOn = X.sso.enabled();
  out.mustChange = !!me.mustChange; return out;
}

// ---------- actions
const GATE_OK = new Set(['pw', 'me', 'tfaSetup', 'tfaEnable', 'sessionRevokeOthers', 'myData']);
async function act(c) {
  const h = X.actions[c.type]; need(h, 'Unknown action.');
  if (c.me.mustChange && !GATE_OK.has(c.type)) throw new UserErr('Change your temporary password first (My account → Password).');
  if (A.needTfaSetup(c.me) && !GATE_OK.has(c.type)) throw new UserErr('Your organisation requires two-step sign-in. Set it up first (My account → Two-step sign-in).');
  if (h.perm) need(X.has(c.uid, h.perm), 'Not allowed.');
  return (await h.fn(c)) || {};
}

// ---------- HTTP
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const PUB = path.join(__dirname, 'public');
const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self' mailto:" };
function send(req, res, code, body, type, extra) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const h = { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC, ...(extra || {}) };
  if (buf.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && /json|text|javascript|svg|csv/.test(h['Content-Type'])) { buf = zlib.gzipSync(buf); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  h['Content-Length'] = buf.length; res.writeHead(code, h); res.end(buf);
}
function body(req, limit) {
  return new Promise((resolve, reject) => { let n = 0; const chunks = []; req.on('data', c => { n += c.length; if (n > limit) { reject(new UserErr('Request too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(new UserErr('Bad request.')); } }); req.on('error', reject); });
}
const ipOf = req => cleanIp((X.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || (req.socket && req.socket.remoteAddress) || '');
const isHttps = req => Boolean(req.socket && req.socket.encrypted) || (X.TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https');
const ck = (req, name, v, age) => `${name}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${isHttps(req) || ENV.COOKIE_SECURE === '1' ? '; Secure' : ''}`;
const sessCookie = async (req, uid) => ck(req, 'att_sid', await A.newSession(uid, { ip: ipOf(req), ua: req.headers['user-agent'] }), Math.round(A.maxSessionMs() / 1000));
const publicInfo = () => ({ auth: false, setup: !Object.keys(D().users).length, setupTokenRequired: !!String(ENV.SETUP_TOKEN || '').trim(), org: D().settings.org, logo: D().settings.logo, now: Date.now(), selfie: D().settings.selfie, geo: D().settings.geo, sso: X.sso.enabled() ? X.sso.name() : '', canReset: X.mailReady() && X.on('reset') });
const pwFail = async () => { await A.scrypt('x', 'dummy-salt-for-timing'); };
async function loginCookies(req, u) {
  const c = [await sessCookie(req, u.id)];
  if (D().settings.deviceMode !== 'off') { const t = await A.deviceTouch(req, u.id, ipOf(req)); if (t.fresh) c.push(ck(req, 'att_dev', t.id, 3 * 365 * 86400)); }
  return c;
}
const dayRange = (q, today) => { const from = isDate(q.get('from')) ? q.get('from') : kAdd(today, -30), to = isDate(q.get('to')) ? q.get('to') : today; need(to >= from && (Date.parse(to) - Date.parse(from)) / 864e5 <= 93, 'Use a range of up to 93 days.'); return [from, to]; };

function resolveRequestUrl(req) {
  const u = new URL(req.url || '/', 'http://x');
  if (u.pathname === '/server.js' || u.pathname === '/server.cjs') {
    const qp = u.searchParams.get('__vercel_path');
    if (qp != null) {
      u.searchParams.delete('__vercel_path');
      const qi = qp.indexOf('?');
      let p = qi >= 0 ? qp.slice(0, qi) : qp;
      if (qi >= 0) {
        const extra = new URLSearchParams(qp.slice(qi + 1));
        for (const [k, v] of extra.entries()) {
          if (!u.searchParams.has(k)) u.searchParams.append(k, v);
        }
      }
      if (!p.startsWith('/')) p = '/' + p;
      u.pathname = p;
    } else {
      const h = (req.headers && (req.headers['x-forwarded-uri'] || req.headers['x-original-url'] || req.headers['x-vercel-original-url'] || req.headers['x-matched-path'])) || '';
      const hv = String(Array.isArray(h) ? h[0] : h).trim();
      if (hv && hv !== '/server.js' && hv !== '/server.cjs') {
        const hu = new URL(hv, 'http://x');
        u.pathname = hu.pathname;
        for (const [k, v] of hu.searchParams.entries()) {
          if (!u.searchParams.has(k)) u.searchParams.append(k, v);
        }
      }
    }
  }
  return u;
}

async function route(req, res) {
  const url = resolveRequestUrl(req), p = url.pathname, ip = ipOf(req);
  if (req.method === 'GET' && !p.startsWith('/api/') && p !== '/healthz') {
    const rel = p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/+/, ''), f = path.resolve(PUB, rel);
    if (f.startsWith(PUB + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() && MIME[path.extname(f).toLowerCase()]) return send(req, res, 200, fs.readFileSync(f), MIME[path.extname(f).toLowerCase()], { 'Cache-Control': 'no-cache' });
    return send(req, res, 404, 'Not found', 'text/plain');
  }
  if (p === '/healthz') {
    const dbOk = X.conn ? await X.conn.ping() : false;
    return send(req, res, dbOk ? 200 : 503, { ok: dbOk, db: dbOk ? 'connected' : 'disconnected' });
  }
  if (!p.startsWith('/api/')) return send(req, res, 404, 'Not found', 'text/plain');

  // Guard API routes so a dropped DB connection is never mistaken for an empty database.
  if (X.conn && !X.conn.isConnected()) {
    const ok = await X.conn.ping();
    if (!ok) return send(req, res, 503, { error: 'Database temporarily unavailable. Please try again shortly.' });
  }

  const s = await A.getSession(req);
  if (req.method === 'GET') {
    if (p === '/api/state') return send(req, res, 200, s ? { auth: true, ...(await stateFor(s.uid, s.key)) } : publicInfo());
    if (p === '/api/photo') {
      const u = url.searchParams.get('u') || '', d = url.searchParams.get('d') || ''; if (!s || !(s.uid === u || (X.canManage(s.uid, u) && X.has(s.uid, 'attendance.view'))) || !isDate(d)) return send(req, res, 403, { error: 'Not allowed' });
      const f = X.photoPath(u, d); return fs.existsSync(f) ? send(req, res, 200, fs.readFileSync(f), 'image/jpeg', { 'Cache-Control': 'private, max-age=3600' }) : send(req, res, 404, { error: 'No photo' });
    }
    if (p === '/api/cert') {
      const u = url.searchParams.get('u') || '', id = url.searchParams.get('id') || '', rec = (D().leaves[u] || {})[id] || (D().corr[u] || {})[id];
      if (!s || !rec || !rec.cert || !(s.uid === u || (X.canManage(s.uid, u) && (X.has(s.uid, 'approve') || X.has(s.uid, 'leave.view') || X.has(s.uid, 'docs.manage') || X.has(s.uid, 'attendance.view') || X.has(s.uid, 'people.manage'))))) return send(req, res, 403, { error: 'Not allowed' });
      const f = X.certPath(rec.id, rec.cert.ext); return fs.existsSync(f) ? send(req, res, 200, fs.readFileSync(f), { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg' }[rec.cert.ext], { 'Content-Disposition': `inline; filename="${rec.cert.name.replace(/[^\w. -]/g, '_')}"`, 'Cache-Control': 'private, no-store' }) : send(req, res, 404, { error: 'No file' });
    }
    if (p === '/api/backup') {
      if (!s || !X.has(s.uid, 'data.manage')) return send(req, res, 403, { error: 'Not allowed' });
      const fmt = url.searchParams.get('format') || 'json';
      if (fmt === 'mongo') {
        const { jsonBuf } = await X.backup.createMongoArchive(X.conn);
        await X.audit(s.uid, 'MongoDB backup downloaded', '');
        return send(req, res, 200, jsonBuf, 'application/json', { 'Content-Disposition': `attachment; filename="attendance-mongo-backup-${C.todayOf()}.json"` });
      }
      await X.audit(s.uid, 'Backup downloaded', '');
      return send(req, res, 200, JSON.stringify(D()), 'application/json', { 'Content-Disposition': `attachment; filename="attendance-backup-${C.todayOf()}.json"` });
    }
    if (p === '/api/export') {
      if (!s) return send(req, res, 401, { error: 'Sign in first.' }); const q = url.searchParams;
      try {
        const saved = q.get('id') ? D().reports[q.get('id')] : null; if (q.get('id')) need(saved && (saved.owner === s.uid || X.has(s.uid, '*')), 'Report not found.');
        const spec = saved ? saved.spec : { source: q.get('source'), period: q.get('period'), from: q.get('from'), to: q.get('to'), filters: { dept: q.get('dept'), region: q.get('region'), role: q.get('role'), uid: q.get('uid'), status: q.get('status') }, columns: (q.get('cols') || '').split(',').filter(Boolean) };
        const reqPerm = spec.source === 'payroll' ? 'payroll.view' : 'reports.view';
        need(X.has(s.uid, reqPerm) || ['daily', 'summary', 'leave', 'late', 'overtime'].includes(spec.source), 'Not allowed.');
        if (!X.has(s.uid, reqPerm)) spec.filters.uid = s.uid;
        const f = X.reportFile(s.uid, spec, q.get('fmt') || (saved && saved.schedule && saved.schedule.fmt));
        await X.audit(s.uid, 'Report downloaded', `${f.rep.title} ${f.rep.from} to ${f.rep.to}`);
        return send(req, res, 200, f.buf, f.mime, { 'Content-Disposition': `attachment; filename="${f.name}"` });
      } catch (e) { if (e instanceof UserErr) return send(req, res, 400, { error: e.message }); throw e; }
    }
    if (p === '/api/kiosk/enroll') { const k = A.kioskByToken(url.searchParams.get('t')); if (!k) return send(req, res, 404, { error: 'This kiosk link is not valid.' }); k.last = Date.now(); await X.repos.users.upsertDevice(k); return send(req, res, 302, '', 'text/plain', { Location: '/#quick', 'Set-Cookie': ck(req, 'att_kiosk', url.searchParams.get('t'), 10 * 365 * 86400) }); }
    if (p === '/api/sso/start') { if (!X.sso.enabled()) return send(req, res, 404, { error: 'Single sign-on is not set up.' }); try { return send(req, res, 302, '', 'text/plain', { Location: await X.sso.start() }); } catch (e) { return send(req, res, 502, { error: 'Single sign-on is not reachable: ' + e.message }); } }
    if (p === '/api/sso/callback') {
      if (!X.sso.enabled()) return send(req, res, 404, { error: 'Single sign-on is not set up.' }); const fail = m => send(req, res, 302, '', 'text/plain', { Location: '/#sso-error=' + encodeURIComponent(m) });
      if (A.hit('sso|' + ip, 30, 600e3)) return fail('Too many attempts. Wait a few minutes.');
      try { const u = await X.sso.finish(url.searchParams.get('code') || '', url.searchParams.get('state') || ''); if (u.active === false) return fail('That account is inactive.'); await X.audit(u.id, 'Signed in (single sign-on)', ip); return send(req, res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': await loginCookies(req, u) }); }
      catch (e) { await X.audit('', 'Single sign-on failed', String(e.message).slice(0, 120)); return fail(e.message); }
    }
    if (p.startsWith('/api/v1/')) {
      const key = await A.apiKeyFrom(req); if (!key) return send(req, res, 401, { error: 'Send a valid API key as "Authorization: Bearer att_…".' }); if (A.hit('k|' + key.id, 120, 60e3)) return send(req, res, 429, { error: 'Too many requests.' });
      try {
        const q = url.searchParams, today = C.todayOf(), pub = u => ({ id: u.id, employeeId: u.empId || '', name: u.name, department: u.dept || '', title: u.title || '', location: u.region, manager: u.manager || '', active: u.active !== false, joined: u.joinDate || '', lastDay: u.exitDate || '' });
        if (p === '/api/v1/employees') return send(req, res, 200, { employees: Object.values(D().users).filter(u => !u.erased).map(pub) });
        if (p === '/api/v1/attendance') { const [from, to] = dayRange(q, today), uid = q.get('user'), rows = []; Object.keys(D().users).forEach(id => { if (uid && uid !== id) return; Object.values(C.recs(id)).forEach(r => { if (r.date >= from && r.date <= to && r.in) rows.push({ user: id, employeeId: D().users[id].empId || '', date: r.date, in: new Date(r.in).toISOString(), out: r.out ? new Date(r.out).toISOString() : null, hours: +C.hoursOf(r, id).toFixed(2), late: C.isLate(r, id), lateMinutes: C.lateMin(r, id), overtimeHours: +C.otCounted(r, id).toFixed(2), mode: r.mode || '' }); }); }); return send(req, res, 200, { from, to, attendance: rows }); }
        if (p === '/api/v1/leaves') { const [from, to] = dayRange(q, today), rows = []; Object.keys(D().users).forEach(id => C.leavesOf(id).forEach(l => { if (l.from <= to && l.to >= from) rows.push({ id: l.id, user: id, employeeId: D().users[id].empId || '', type: l.kind, from: l.from, to: l.to, part: l.part || 'full', status: C.lvStatus(id, l) }); })); return send(req, res, 200, { from, to, leaves: rows }); }
        if (p === '/api/v1/payroll') { const mk = q.get('month') || ''; need(/^\d{4}-\d{2}$/.test(mk), 'Use ?month=YYYY-MM.'); const per = D().payroll[mk]; return send(req, res, 200, { month: mk, status: per ? per.status : 'open', locked: !!(per && per.status === 'locked'), rows: X.payrollRows(mk) }); }
      } catch (e) { if (e instanceof UserErr) return send(req, res, 400, { error: e.message }); throw e; }
      return send(req, res, 404, { error: 'Not found' });
    }
    return send(req, res, 404, { error: 'Not found' });
  }
  if (req.method !== 'POST') return send(req, res, 405, { error: 'Method not allowed' });
  if (p === '/api/channel') {
    if (!ENV.CHANNEL_SECRET) return send(req, res, 404, { error: 'Not found' }); const sec = String(req.headers['x-channel-secret'] || ''); if (!safeEq(sec, ENV.CHANNEL_SECRET)) return send(req, res, 403, { error: 'Bad secret' });
    if (A.hit('ch|' + ip, 300, 60e3)) return send(req, res, 429, { error: 'Too many requests.' }); const b = await body(req, 20e3).catch(() => ({})); return send(req, res, 200, await X.assistant.byPhone(b.from, b.text, ip));
  }
  if (req.headers['x-att'] !== '1' || !/application\/json/.test(req.headers['content-type'] || '')) return send(req, res, 403, { error: 'Bad request' });
  try {
    const b = await body(req, p === '/api/act' ? 30e6 : 1e6);
    if (p === '/api/setup') {
      if (Object.keys(D().users).length) return send(req, res, 409, { error: 'Already set up.' });
      const setupTok = String(ENV.SETUP_TOKEN || '').trim();
      if (setupTok) {
        const provided = String(req.headers['x-setup-token'] || b.setupToken || '').trim();
        if (!safeEq(provided, setupTok)) return send(req, res, 403, { error: 'Valid setup token required to create the first administrator.' });
      }
      const un = str(b.username, 30); need(/^[A-Za-z0-9._-]{2,30}$/.test(un), 'Username: 2–30 letters, numbers, dot, dash or underscore.'); const e = A.pwCheck(b.password); need(!e, e); need(str(b.name, 60), 'Enter your name.');
      const region = str(b.region, 40), tz = b.tz || CU.hostTz(); need(region, 'Enter the name of your main location (for example your office or city).'); need(U.validTz(tz), 'Unknown time zone.'); need(!b.email || U.isEmail(str(b.email, 80)), 'That email address is not valid.');
      const u = { id: U.uidNew('u'), name: str(b.name, 60), username: un, empId: '', dept: '', title: '', region, shift: '', role: 'admin', manager: '', email: str(b.email, 80), active: true, created: Date.now() };
      await A.setPw(u, b.password); u.joinDate = C.todayOf(u.id);
      let conflict = false;
      try {
        conflict = await X.txImmediate(async () => {
          const existingUsers = await X.repos.users.countUsers();
          const alreadyInit = await X.repos.settings.isSystemInitialized();
          if (Object.keys(D().users).length > 0 || existingUsers > 0 || alreadyInit) return true;
          D().settings.org = str(b.org, 80); D().settings.tz = tz; D().settings.locs[region] = { start: '', grace: null, tz, company: '' };
          D().users[u.id] = u;
          await X.repos.settings.markSystemInitialized({ adminUid: u.id });
          await X.repos.settings.saveScalarSettings({ org: D().settings.org, tz: D().settings.tz }, D().v);
          await X.repos.settings.saveLocations(D().settings.locs);
          await X.repos.users.upsertUser(u);
          await X.audit(u.id, 'App set up', D().settings.org);
          return false;
        });
      } catch (err) {
        if (err && err.code === 11000) conflict = true;
        else throw err;
      }
      if (conflict) return send(req, res, 409, { error: 'Already set up.' });
      return send(req, res, 200, { ok: true }, null, { 'Set-Cookie': await sessCookie(req, u.id) });
    }
    if (p === '/api/login' || p === '/api/quick') {
      const un = String(b.username || '').toLowerCase(); if (A.limited(ip, un)) return send(req, res, 429, { error: `Too many attempts. Wait ${D().settings.lockMinutes || 5} minutes.` });
      const u = A.findUser(b.username); if (!u || u.active === false || !(await A.checkPw(u, b.password))) { if (!u) await pwFail(); A.failed(ip, un); await X.audit('', 'Sign-in failed', `${str(b.username, 30)} from ${ip}`); return send(req, res, 401, { error: 'Wrong username or password, or the account is inactive.' }); }
      A.cleared(ip, un);
      if (p === '/api/login') {
        if (u.tfa && u.tfa.on) return send(req, res, 200, { ok: true, need2fa: true, ticket: A.newTicket(u.id, ip) });
        await X.audit(u.id, 'Signed in', ip);
        return send(req, res, 200, { ok: true }, null, { 'Set-Cookie': await loginCookies(req, u) });
      }
      const S = D().settings, kiosk = A.kioskFrom(req);
      if (S.kioskRestrict === 'ip' && !ipAllowed(ip, S.ipAllow)) return send(req, res, 403, { error: 'Quick clock-in only works from the office network.' });
      if (S.kioskRestrict === 'device' && !kiosk) return send(req, res, 403, { error: 'This device is not an enrolled kiosk. Ask an admin for a kiosk link.' });
      if (u.mustChange) return send(req, res, 403, { error: 'Sign in on the main page first to change your temporary password.' });
      if (u.tfa && u.tfa.on && !(await A.tfaVerify(u, b.code))) return send(req, res, 401, { ok: false, need2fa: true, error: 'Enter the 6-digit code from your authenticator app.' });
      if (b.probe) { const o = C.openRec(u.id), t = C.recs(u.id)[C.todayOf(u.id)]; return send(req, res, 200, { ok: true, next: o ? 'out' : t && t.in ? (S.multiPunch ? 'in' : 'done') : 'in', geo: S.geo, selfie: S.selfie, needCode: !!(u.tfa && u.tfa.on) }); }
      if (kiosk) { kiosk.last = Date.now(); await X.repos.users.upsertDevice(kiosk); }
      const r = await X.punch(u.id, { mode: b.mode, geo: b.geo, photo: b.photo, quick: true, ip, kiosk: !!kiosk, req }); return send(req, res, 200, { ok: r.res !== 'blocked', ...r });
    }
    if (p === '/api/login2fa') {
      if (A.hit('2fa|' + ip, 30, 600e3)) return send(req, res, 429, { error: 'Too many attempts. Wait a few minutes.' });
      const t = A.takeTicket(String(b.ticket || '')); if (!t) return send(req, res, 401, { error: 'That sign-in expired. Enter your password again.', restart: true });
      const u = D().users[t.uid]; if (!u || u.active === false || !(await A.tfaVerify(u, b.code))) { await X.audit(t.uid, 'Two-step code wrong', ip); return send(req, res, 401, { error: 'That code is not right.' }); }
      t.drop(); await X.audit(u.id, 'Signed in (two-step)', ip); return send(req, res, 200, { ok: true }, null, { 'Set-Cookie': await loginCookies(req, u) });
    }
    if (p === '/api/forgot') {
      if (A.hit('fg|' + ip, 5, 15 * 6e4)) return send(req, res, 429, { error: 'Too many requests. Try again later.' });
      const q = String(b.username || b.email || '').trim(), u = A.findUser(q) || A.findByEmail(q);
      if (u && u.active !== false && X.emailOf(u.id) && X.mailReady() && X.on('reset')) {
        const t = await A.makeReset(u.id, 2), url2 = X.link('reset=' + t);
        await X.audit(u.id, 'Password reset requested', ip);
        await X.sendMail(X.emailOf(u.id), 'Reset your password', `<p>Someone asked to reset the password for <b>${CU.esc(u.username)}</b>. If it was you, click the button below to choose a new password (valid for 2 hours):</p>`, { kind: 'Password reset', title: 'Reset your password', cta: { label: 'Set Your Password', url: url2 }, afterCta: `<p style="margin:12px 0 0;font-size:13px;color:#4b5563">If the button does not work, copy and paste this link into your browser:<br><a href="${CU.esc(url2)}" style="word-break:break-all;color:#4F46E5">${CU.esc(url2)}</a></p><p style="margin:12px 0 0">If it was not you, ignore this email.</p><p style="margin:18px 0 0">Regards,<br><b>${CU.esc(X.orgName())}</b></p>` });
      }
      return send(req, res, 200, { ok: true, msg: 'If an account matches, we sent an email with a reset link.' });
    }
    if (p === '/api/reset/validate') {
      if (A.hit('rv|' + ip, 40, 15 * 6e4)) return send(req, res, 429, { error: 'Too many attempts. Wait a few minutes.' });
      const badMsg = 'This password setup link is invalid or has expired. Please contact your HR department or request a new link.';
      const t = A.peekReset(b.token);
      if (!t) return send(req, res, 400, { ok: false, error: badMsg });
      const u = D().users[t.uid];
      if (!u || u.active === false) return send(req, res, 400, { ok: false, error: badMsg });
      return send(req, res, 200, { ok: true, username: u.username, kind: t.kind || 'reset' });
    }
    if (p === '/api/reset') {
      if (A.hit('rs|' + ip, 20, 15 * 6e4)) return send(req, res, 429, { error: 'Too many attempts. Try again later.' });
      const badMsg = 'This password setup link is invalid or has expired. Please contact your HR department or request a new link.';
      const t = A.takeReset(b.token); need(t, badMsg);
      if (b.confirm !== undefined) need(b.password === b.confirm, 'Passwords do not match.');
      const e = A.pwCheck(b.password); need(!e, e);
      const u = D().users[t.uid]; need(u && u.active !== false, badMsg);
      await A.setPw(u, b.password); delete u.mustChange;
      await X.txImmediate(async () => {
        await t.drop();
        await A.dropResetsOf(u.id);
        await X.repos.users.upsertUser(u);
        await A.dropSessionsOf(u.id);
        await X.audit(u.id, t.kind === 'invite' ? 'First-time password set from invitation' : 'Password reset from link', ip);
      });
      return send(req, res, 200, { ok: true, username: u.username, msg: 'Your password has been set successfully. You can now sign in with your username and new password.' });
    }
    if (p === '/api/logout') { if (s) await A.endSession(s.key); return send(req, res, 200, { ok: true }, null, { 'Set-Cookie': ck(req, 'att_sid', '', 0) }); }
    if (p === '/api/act') {
      if (!s) return send(req, res, 401, { error: 'Your session ended. Sign in again.' });
      const r = await act({ uid: s.uid, me: D().users[s.uid], type: String(b.type || ''), p: b.p || {}, ip, req, sess: s }) || {};
      if (r.signout) return send(req, res, 200, { ok: true, ...r }, null, { 'Set-Cookie': ck(req, 'att_sid', '', 0) });
      return send(req, res, 200, { ok: r.res !== 'blocked', ...r, state: { auth: true, ...(await stateFor(s.uid, s.key)) } });
    }
    return send(req, res, 404, { error: 'Not found' });
  } catch (e) {
    if (e instanceof UserErr) return send(req, res, 400, { error: e.message });
    if (e && e.code === 11000) return send(req, res, 409, { error: 'A record with that unique value already exists.' });
    throw e;
  }
}

let initPromise = null;
function ensureReady() {
  if (!initPromise) {
    const dnsCfg = applyDnsServers(ENV);
    if (dnsCfg.applied) console.log(`[dns] Using configured DNS servers: ${dnsCfg.servers.join(', ')}`);
    initPromise = X.initStore().catch(err => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

async function handler(req, res) {
  try {
    await ensureReady();
    await route(req, res);
  } catch (e) {
    const msg = X.conn ? X.conn.redactMongoUri(e && e.message ? e.message : e) : String(e && e.message || e).replace(/(mongodb(?:\+srv)?:\/\/)([^/@\s]+@)/gi, '$1***:***@');
    console.error('[server]', msg);
    try { send(req, res, 500, { error: 'Server error. Check the server log.' }); } catch (x) { }
  }
}

let server = null, jobTimer = null, jobStartTimer = null, shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (jobTimer) clearInterval(jobTimer);
  if (jobStartTimer) clearTimeout(jobStartTimer);
  await new Promise(resolve => {
    if (!server) return resolve();
    try { server.close(() => resolve()); } catch (e) { resolve(); }
    setTimeout(resolve, 2000).unref();
  });
  await X.flush();
  await X.auth.flushSessions();
  await X.closeDb();
  process.exit(0);
}

async function start() {
  await ensureReady();
  server = http.createServer(handler);
  jobTimer = setInterval(X.jobs.tick, 60e3); jobTimer.unref();
  jobStartTimer = setTimeout(X.jobs.tick, 5e3); jobStartTimer.unref();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, HOST, resolve);
  });
  console.log(`Attendance ${X.VERSION} running on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT} · db MongoDB (${X.conn.safeHostLabel()}) · data in ${DATA} · email ${X.mailReady() ? 'ready' : 'NOT set up'}${X.sso.enabled() ? ' · single sign-on on' : ''}`);
}

if (require.main === module && !ENV.VERCEL) {
  process.on('SIGTERM', () => { shutdown(); });
  process.on('SIGINT', () => { shutdown(); });
  start().catch(err => {
    const safe = err && err.message ? err.message.replace(/(mongodb(?:\+srv)?:\/\/)([^/@\s]+@)/gi, '$1***:***@') : String(err);
    console.error('[startup]', safe);
    process.exit(1);
  });
}

module.exports = handler;
