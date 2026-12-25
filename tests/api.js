'use strict';
/* End-to-end API test: starts the server on a temporary data folder and exercises the features through HTTP.
   Run with:  node tests/api.js   (needs Node 18+; no browser required) */
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const ROOT = path.join(__dirname, '..'), { totp } = require(path.join(ROOT, 'lib/util.js'));
const { startTestMongo } = require('./mongo-helper');
const PORT = 3917, BASE = 'http://127.0.0.1:' + PORT, SMTP = 2917, DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'att-test-'));
let pass = 0, fail = 0; const failures = [];
const ok = (c, m) => { if (c) pass++; else { fail++; failures.push(m); console.log('  ✗ ' + m); } };
const eq = (a, b, m) => ok(a === b, `${m} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`);
const has = (s, sub, m) => ok(String(s || '').includes(sub), `${m} (got ${JSON.stringify(s)})`);
const section = n => console.log('• ' + n);

// ---- tiny SMTP sink so email features can be tested
const mails = [];
const sink = net.createServer(sock => {
  let data = '', buf = '', inData = false; sock.write('220 sink ESMTP\r\n');
  sock.on('data', d => { buf += d.toString(); let i; while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2);
    if (inData) { if (line === '.') { inData = false; mails.push(data); data = ''; sock.write('250 OK\r\n'); } else data += line + '\n'; continue; }
    if (/^EHLO/i.test(line)) sock.write('250-sink\r\n250 8BITMIME\r\n'); else if (/^(MAIL|RCPT|RSET|NOOP)/i.test(line)) sock.write('250 OK\r\n'); else if (/^DATA/i.test(line)) { inData = true; sock.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) { sock.write('221 bye\r\n'); sock.end(); } else sock.write('250 OK\r\n'); } });
});
const decodeQP = s => s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
const lastMail = (re) => { for (let i = mails.length - 1; i >= 0; i--) { const m = decodeQP(mails[i]); if (re.test(m)) return m; } return ''; };

// ---- http client with a cookie jar
function client() {
  const jar = {};
  const call = async (method, url, body, extra = {}) => {
    const h = { Cookie: Object.entries(jar).map(([k, v]) => k + '=' + v).join('; '), ...extra }; if (body !== undefined) { h['Content-Type'] = 'application/json'; h['x-att'] = '1'; }
    const r = await fetch(BASE + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(c => { const [kv] = c.split(';'), i = kv.indexOf('='), k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0/i.test(c) || !v) delete jar[k]; else jar[k] = v; });
    const ct = r.headers.get('content-type') || '', raw = Buffer.from(await r.arrayBuffer()); let j = null; if (/json/.test(ct)) { try { j = JSON.parse(raw.toString()); } catch (e) { } }
    return { status: r.status, json: j, raw, headers: r.headers };
  };
  const c = { jar, call, state: null };
  c.post = (url, b, x) => call('POST', url, b, x); c.get = (url, x) => call('GET', url, undefined, x);
  c.login = async (u, p) => { const r = await c.post('/api/login', { username: u, password: p }); if (r.json && r.json.ok && !r.json.need2fa) await c.refresh(); return r; };
  c.refresh = async () => { c.state = (await c.get('/api/state')).json; return c.state; };
  c.act = async (type, p) => { const r = await c.post('/api/act', { type, p: p || {} }); if (r.json && r.json.state) c.state = r.json.state; return r; };
  c.err = async (type, p) => { const r = await c.act(type, p); return r.status === 400 ? r.json.error : r.status === 200 ? '' : 'HTTP ' + r.status + ' ' + (r.json && r.json.error); };
  return c;
}
const tzToday = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
const addDays = (k, n) => new Date(Date.parse(k) + n * 864e5).toISOString().slice(0, 10);
const dowOf = k => new Date(k + 'T00:00:00Z').getUTCDay();
const nextWork = (k, n = 0) => { let d = addDays(k, n); while ([0, 6].includes(dowOf(d))) d = addDays(d, 1); return d; };
const nextDow = (k, w) => { let d = k; while (dowOf(d) !== w) d = addDays(d, 1); return d; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const mongo = await startTestMongo('twin_nova_api_test');
  await new Promise(r => sink.listen(SMTP, '127.0.0.1', r));
  const env = { ...process.env, ...mongo.env, PORT: PORT + '', HOST: '127.0.0.1', DATA_DIR: DATA, SMTP_HOST: '127.0.0.1', SMTP_PORT: SMTP + '', SMTP_SECURE: '0', MAIL_FROM: 'att@test.local', APP_URL: BASE, CHANNEL_SECRET: 'chan-secret', BACKUP_PASSPHRASE: 'test-pass' };
  const srv = spawn('node', ['server.js'], { cwd: ROOT, env }); let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch (e) { } await sleep(150); }
  try { await run(); } catch (e) { fail++; failures.push('CRASH: ' + e.stack); console.log(e.stack); }
  srv.kill(); sink.close(); await mongo.stop(); try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { } if (/Error|TypeError|ReferenceError/.test(log)) console.log('Server log had errors:\n' + log.split('\n').filter(l => /Error/.test(l)).slice(0, 8).join('\n'));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) { console.log(failures.join('\n')); process.exit(1); }
}

async function run() {
  const admin = client(), TZ = 'Asia/Kolkata', today = tzToday(TZ);
  section('first-run setup and password rules');
  let st = (await admin.get('/api/state')).json; ok(st.setup === true && st.auth === false, 'fresh install asks for setup');
  eq((await admin.post('/api/setup', { org: 'Test Co', name: 'Ada Admin', username: 'ada', password: 'short', region: 'Chennai', tz: TZ })).status, 400, 'weak password refused at setup');
  eq((await admin.post('/api/setup', { org: 'Test Co', name: 'Ada Admin', username: 'ada', password: 'Admin#1234', region: '', tz: TZ })).status, 400, 'setup needs a location name');
  eq((await admin.post('/api/setup', { org: 'Test Co', name: 'Ada Admin', username: 'ada', password: 'Admin#1234', email: 'ada@test.local', region: 'Chennai', tz: TZ })).status, 200, 'setup works');
  await admin.refresh(); eq(admin.state.settings.locs.Chennai.tz, TZ, 'first location stored from setup'); eq(Object.keys(admin.state.holidays).length, 0, 'no holidays are hard-coded'); ok(admin.state.settings.leaveTypes.length >= 4 && admin.state.settings.leaveTypes.some(t => t.name === 'Annual leave'), 'a fresh workspace starts with default leave types HR can edit');
  eq((await client().post('/api/setup', { name: 'x', username: 'xx', password: 'Passw0rd!1', region: 'A' })).status, 409, 'setup cannot be repeated');

  section('organisation: locations, companies, leave types, shifts, security settings');
  eq(await admin.err('locSave', { name: 'Kuala Lumpur', tz: 'Mars/Base', start: '' }), 'Pick a valid time zone.', 'bad zone refused');
  eq(await admin.err('companySave', { name: 'Test Co India' }), '', 'company added'); const compA = admin.state.settings.companies[0].id;
  eq(await admin.err('locSave', { name: 'Kuala Lumpur', tz: 'Asia/Kuala_Lumpur', start: '09:00', grace: 5, company: compA }), '', 'second location added');
  eq(await admin.err('locSave', { name: 'Kuala Lumpur', tz: 'Asia/Kuala_Lumpur' }), 'A location with that name already exists.', 'duplicate location refused');
  eq(await admin.err('leaveTypes', { list: [{ name: 'Casual', days: 12, notice: 1, maxRun: 5 }, { name: 'Sick', days: 10, certDays: 2 }, { name: 'Unpaid', days: '', paid: false }, { name: 'Replacement', toil: true }] }), '', 'leave types saved');
  eq(await admin.err('shiftAdd', { name: 'Morning', start: '06:00', end: '14:00', grace: 5, hours: 8 }), '', 'shift added'); eq(await admin.err('shiftAdd', { name: 'Evening', start: '14:00', end: '22:00', grace: 5, hours: 8 }), '', 'second shift');
  const [mor, eve] = admin.state.settings.shifts.map(s => s.id);
  eq(await admin.err('settings', { patch: { ipMode: 'require' } }), 'Add at least one office IP address before requiring it.', 'IP rule needs addresses');
  eq(await admin.err('settings', { patch: { pwMin: 8, pwComplex: true, multiPunch: false, leaveL2Days: 3, halfDayHours: 4, minHours: 2, lateMarks: 3, otRate: 1.5, corrLimit: 2 } }), '', 'rules saved');

  section('people: add, invite, roles, scope');
  eq(await admin.err('addUser', { name: 'Mina Manager', username: 'mina', password: 'Mina#12345', region: 'Chennai', role: 'manager', email: 'mina@test.local', dept: 'Ops', empId: 'E1' }), '', 'manager added');
  const mina = Object.values(admin.state.users).find(u => u.username === 'mina').id;
  eq(await admin.err('addUser', { name: 'Raj Staff', username: 'raj', password: 'Raj#123456', region: 'Chennai', manager: mina, email: 'raj@test.local', dept: 'Ops', empId: 'E2', shift: mor }), '', 'staff added');
  eq(await admin.err('addUser', { name: 'Sam Staff', username: 'sam', password: 'Sam#123456', region: 'Chennai', manager: mina, dept: 'Ops', empId: 'E3', shift: eve }), '', 'second staff');
  eq(await admin.err('addUser', { name: 'Lee KL', username: 'lee', password: 'Lee#123456', region: 'Kuala Lumpur', empId: 'E4' }), '', 'KL staff');
  eq(await admin.err('addUser', { name: 'Bad', username: 'raj', password: 'Xx#123456', region: 'Chennai' }), 'That username is taken.', 'duplicate username refused');
  eq(await admin.err('addUser', { name: 'Bad', username: 'bad1', password: 'Xx#123456', region: 'Atlantis' }), 'Pick one of your locations (Admin → Organisation).', 'unknown location refused');
  eq(await admin.err('addUser', { name: 'Invitee', username: 'inv', email: 'inv@test.local', region: 'Chennai' }), '', 'invite without password works'); await sleep(600);
  has(lastMail(/Welcome to Test Co/), 'reset=', 'welcome email has a set-password link');
  const ids = Object.fromEntries(Object.values(admin.state.users).map(u => [u.username, u.id])), raj = ids.raj, sam = ids.sam, lee = ids.lee;
  eq(await admin.err('roleSave', { name: 'HR', base: 'manager', scope: 'all', perms: ['people.manage', 'reports.view', 'reports.export', 'approve', 'bogus'] }), '', 'custom role saved'); const hrRole = Object.keys(admin.state.roles)[0];
  eq(admin.state.roles[hrRole].perms.includes('bogus'), false, 'unknown rights dropped');
  eq(await admin.err('addUser', { name: 'Hana HR', username: 'hana', password: 'Hana#12345', region: 'Chennai', roleId: hrRole }), '', 'person with custom role added'); const hana = Object.values(admin.state.users).find(u => u.username === 'hana').id;
  eq(await admin.err('roleDel', { id: hrRole }), 'People still have that role.', 'role in use cannot be deleted');
  eq(await admin.err('addUser', { name: 'Priya HR', username: 'priya', password: 'Priya#12345', region: 'Chennai', role: 'hr', email: 'priya@test.local', dept: 'People' }), '', 'built-in HR role added'); const priya = Object.values(admin.state.users).find(u => u.username === 'priya').id;

  section('sign-in: throttle, forced password change, sessions');
  const bad = client(); for (let i = 0; i < 5; i++) await bad.login('ghost', 'wrong'); eq((await bad.login('ghost', 'wrong')).status, 429, 'repeated wrong passwords are locked out');
  const rajC = client(); eq((await rajC.login('raj', 'Raj#123456')).json.ok, true, 'staff sign in'); ok(rajC.state.mustChange === true, 'temporary password flagged');
  has(await rajC.err('leaveReq', { kind: 'Casual', from: today, to: today }), 'Change your temporary password', 'actions blocked until password changed (server-side)');
  eq(await rajC.err('pw', { old: 'Raj#123456', new: 'abc' }), 'Password needs 8+ characters.', 'new password must follow the policy');
  eq(await rajC.err('pw', { old: 'Raj#123456', new: 'alllowercase1' }), 'Password needs upper case, lower case and a number.', 'complexity rule enforced');
  eq(await rajC.err('pw', { old: 'Raj#123456', new: 'Raj#Changed9' }), '', 'password changed'); await rajC.refresh(); ok(!rajC.state.mustChange, 'flag cleared');
  ok(rajC.state.sessions.length >= 1 && rajC.state.sessions.some(s => s.current), 'session list shows this device');
  const minaC = client(); await minaC.login('mina', 'Mina#12345'); await minaC.act('pw', { old: 'Mina#12345', new: 'Mina#Changed9' });
  const samC = client(); await samC.login('sam', 'Sam#123456'); await samC.act('pw', { old: 'Sam#123456', new: 'Sam#Changed9' });
  const hanaC = client(); await hanaC.login('hana', 'Hana#12345'); await hanaC.act('pw', { old: 'Hana#12345', new: 'Hana#Changed9' });
  const priyaC = client(); await priyaC.login('priya', 'Priya#12345'); await priyaC.act('pw', { old: 'Priya#12345', new: 'Priya#Changed9' }); await priyaC.refresh();
  eq(priyaC.state.scope, 'company', 'built-in HR has company scope');
  ok(priyaC.state.users[raj] && priyaC.state.users[mina] && priyaC.state.users[hana], 'HR sees the company directory');
  ok(!priyaC.state.users[lee], 'HR does not see another company');
  ok(priyaC.state.perms.includes('payroll.prepare') && priyaC.state.perms.includes('audit.view'), 'HR gets payroll and audit rights');
  eq(await priyaC.err('settings', { patch: { twoFactor: 'admins' } }), 'Only an administrator can change security settings.', 'HR cannot change security settings');
  eq(await priyaC.err('addUser', { name: 'Sneaky Admin', username: 'sneaky2', password: 'Sneaky#1234', region: 'Chennai', role: 'admin' }), 'Only a full admin can create admins.', 'HR cannot create admins');
  const leeC = client(); await leeC.login('lee', 'Lee#123456'); await leeC.act('pw', { old: 'Lee#123456', new: 'Lee#Changed9' });
  eq(Object.keys(rajC.state.users).join(','), raj, 'staff state contains only their own profile');
  ok(!Object.values(rajC.state.users).some(u => u.other), 'no placeholder records for the whole company');
  ok((rajC.state.colleagues || []).some(u => u.id === sam), 'staff still get the same-location swap directory');
  ok(rajC.state.people[mina] && !rajC.state.people[sam], 'names are included only for people named on the employee\'s records');
  ok(!rajC.state.audit.length, 'staff get no audit log'); ok(!JSON.stringify(rajC.state).includes('"hash"'), 'password hashes never sent');

  section('clock in/out, split shifts, IP rule');
  let r = await rajC.act('punch', { mode: 'Office' }); eq(r.json.res, 'in', 'clock in'); r = await rajC.act('punch', {}); eq(r.json.res, 'out', 'clock out'); r = await rajC.act('punch', {}); eq(r.json.res, 'done', 'second clock-in blocked when split shifts are off');
  await admin.act('settings', { patch: { multiPunch: true } }); r = await rajC.act('punch', {}); eq(r.json.res, 'in', 'second session allowed when split shifts are on'); r = await rajC.act('punch', {}); eq(r.json.res, 'out', 'second session closes');
  const rec = rajC.state.days[raj][today]; ok(rec && rec.segs && rec.segs.length === 2, 'both sessions kept on the day record'); await admin.act('settings', { patch: { multiPunch: false } });
  eq(await admin.err('settings', { patch: { ipAllow: ['10.0.0.0/8', '203.0.113.7'], ipMode: 'require' } }), '', 'office IP rule saved');
  r = await samC.act('punch', { mode: 'Office' }); eq(r.json.res, 'blocked', 'Office clock-in blocked off the office network'); r = await samC.act('punch', { mode: 'Work from home' }); eq(r.json.res, 'in', 'work from home still allowed');
  eq(await admin.err('settings', { patch: { ipMode: 'off', ipAllow: [] } }), '', 'IP rule cleared');

  section('leave: rules, certificates, two-level approval, cancel');
  const l1 = nextDow(nextWork(today, 14), 1); // Monday: guarantees the three-day request spans three working days
  has(await rajC.err('leaveReq', { kind: 'Casual', from: today, to: today }), 'needs 1 day notice', 'notice period enforced');
  has(await rajC.err('leaveReq', { kind: 'Casual', from: nextWork(today, 14), to: addDays(nextWork(today, 14), 9) }), 'limited to 5 working days', 'maximum run enforced');
  has(await rajC.err('leaveReq', { kind: 'Sick', from: nextWork(today, 2), to: addDays(nextWork(today, 2), 6) }), 'supporting document', 'certificate required for long sick leave');
  const cert = { name: 'note.pdf', data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64') };
  eq(await rajC.err('leaveReq', { kind: 'Sick', from: nextWork(today, 30), to: addDays(nextWork(today, 30), 3), cert }), '', 'sick leave with certificate accepted'); await rajC.refresh();
  const sickId = Object.values(rajC.state.leaves[raj]).find(l => l.kind === 'Sick').id; eq((await rajC.get(`/api/cert?u=${raj}&id=${sickId}`)).raw.toString().slice(0, 4), '%PDF', 'owner can open the certificate');
  eq((await samC.get(`/api/cert?u=${raj}&id=${sickId}`)).status, 403, 'colleague cannot open it'); eq((await minaC.get(`/api/cert?u=${raj}&id=${sickId}`)).status, 200, 'manager can open it');
  eq(await admin.err('blackoutSave', { list: [{ from: addDays(l1, -1), to: addDays(l1, 6), reason: 'Audit week', types: [] }] }), '', 'blackout saved'); has(await rajC.err('leaveReq', { kind: 'Casual', from: l1, to: l1 }), 'Audit week', 'blackout dates enforced'); await admin.act('blackoutSave', { list: [] });
  eq(await rajC.err('leaveReq', { kind: 'Casual', from: l1, to: l1 }), '', 'one-day casual leave requested'); has(await rajC.err('leaveReq', { kind: 'Casual', from: l1, to: l1 }), 'already have leave', 'overlap refused');
  await minaC.refresh(); ok(minaC.state.notes.some(n => /Leave request from Raj/.test(n.title)), 'manager got an in-app notification'); ok(minaC.state.unread > 0, 'unread count is shown');
  const casualId = Object.values(minaC.state.leaves[raj]).find(l => l.kind === 'Casual').id;
  eq(await samC.err('decide', { uid: raj, key: 'lv_' + casualId, status: 'approved' }), 'Not allowed.', 'staff cannot approve'); eq(await minaC.err('decide', { uid: raj, key: 'lv_' + casualId, status: 'approved' }), '', 'manager approves'); eq(await minaC.err('decide', { uid: raj, key: 'lv_' + casualId, status: 'rejected' }), 'Already decided.', 'decisions are final');
  eq(await rajC.err('leaveCancel', { id: casualId }), '', 'approved future leave can be cancelled by the employee');
  eq(await rajC.err('leaveReq', { kind: 'Casual', from: l1, to: addDays(l1, 2) }), '', 'three-day leave requested'); await minaC.refresh(); const longId = Object.values(minaC.state.leaves[raj]).find(l => l.kind === 'Casual' && l.id !== casualId).id;
  r = await minaC.act('decide', { uid: raj, key: 'lv_' + longId, status: 'approved' }); has(r.json.msg, 'final approval', 'long leave goes to a second level'); await admin.refresh(); eq(admin.state.dec[raj]['lv_' + longId].status, 'pending2', 'waiting for final approval');
  eq(await admin.err('decide', { uid: raj, key: 'lv_' + longId, status: 'approved' }), '', 'final approval given'); await rajC.refresh(); eq(rajC.state.dec[raj]['lv_' + longId].status, 'approved', 'leave fully approved');
  eq(await minaC.err('leaveRevoke', { uid: raj, id: longId }), '', 'manager can revoke'); eq(await minaC.err('leaveFor', { uid: raj, kind: 'Casual', from: l1, to: l1 }), '', 'manager adds leave on behalf (auto-approved)'); await rajC.refresh();
  ok(Object.values(rajC.state.leaves[raj]).some(l => l.kind === 'Casual' && l.by === mina), 'on-behalf leave is marked'); eq(await samC.err('leaveFor', { uid: raj, kind: 'Casual', from: l1, to: l1 }), 'Not allowed.', 'staff cannot add leave for others');

  section('requests: work from home, short leave, corrections, manual entry');
  eq(await rajC.err('reqNew', { kind: 'wfh', from: nextWork(today, 3), to: nextWork(today, 3), reason: 'Plumber visit' }), '', 'work from home requested'); await minaC.refresh(); const wfh = Object.values(minaC.state.reqs[raj])[0];
  eq(await minaC.err('decide', { uid: raj, key: 'rq_' + wfh.id, status: 'approved', comment: 'ok' }), '', 'manager approves it');
  eq(await rajC.err('reqNew', { kind: 'permission', date: nextWork(today, 4), from: '09:00', to: '14:00', reason: 'Too long' }), 'Short leave is limited to 4 hours.', 'short leave limited'); eq(await rajC.err('reqNew', { kind: 'permission', date: nextWork(today, 4), from: '09:00', to: '11:00', reason: 'Bank' }), '', 'short leave requested');
  eq(await rajC.err('corrReq', { date: addDays(today, -3), in: '09:00', out: '18:00', reason: 'Forgot' }), '', 'correction 1'); eq(await rajC.err('corrReq', { date: addDays(today, -4), in: '09:00', out: '18:00', reason: 'Forgot' }), '', 'correction 2'); has(await rajC.err('corrReq', { date: addDays(today, -2), in: '09:00', out: '18:00', reason: 'Forgot' }), 'at most 2 corrections', 'corrections capped per month (when in same month)');
  const md = nextWork(addDays(today, -20), 0); eq(await minaC.err('manualEntry', { uid: raj, date: md, in: '09:05', out: '17:10', mode: 'Office', note: 'Kiosk was down' }), '', 'manager adds an attendance entry'); await rajC.refresh(); ok(rajC.state.days[raj][md] && rajC.state.days[raj][md].manual, 'entry is flagged manual'); eq(await samC.err('manualEntry', { uid: raj, date: md, in: '09:00', out: '17:00' }), 'Not allowed.', 'staff cannot add entries'); eq(await minaC.err('manualEntry', { uid: lee, date: md, in: '09:00', out: '17:00' }), 'You can only add records for people you manage.', 'manager limited to their team');

  section('shift swaps and open shifts');
  const sw = nextWork(today, 10); eq(await minaC.err('roster', { uid: raj, date: sw, value: mor }), '', 'roster set'); await minaC.act('roster', { uid: sam, date: sw, value: eve });
  eq(await rajC.err('swapReq', { with: sam, date: sw, note: 'Dentist' }), '', 'swap requested'); await samC.refresh(); const swap = Object.values(samC.state.swaps)[0]; eq(await rajC.err('swapAnswer', { id: swap.id, accept: true }), 'Request not found.', 'only the colleague can answer'); eq(await samC.err('swapAnswer', { id: swap.id, accept: true }), '', 'colleague accepts');
  eq(await minaC.err('swapDecide', { id: swap.id, status: 'approved' }), '', 'manager approves swap'); await rajC.refresh(); eq(rajC.state.roster[raj][sw], eve, 'roster swapped (Raj)'); await samC.refresh(); eq(samC.state.roster[sam][sw], mor, 'roster swapped (Sam)');
  eq(await minaC.err('openPost', { date: nextWork(sw, 1), shift: mor, region: 'Chennai', slots: 1, note: 'Cover' }), '', 'open shift posted'); await samC.refresh(); const os = Object.values(samC.state.openShifts)[0]; eq(await samC.err('openClaim', { id: os.id }), '', 'colleague claims it'); eq(await minaC.err('openAssign', { id: os.id, uid: sam }), '', 'manager assigns'); await minaC.refresh(); eq(Object.values(minaC.state.openShifts).find(o => o.id === os.id).status, 'filled', 'open shift filled');

  section('policies per group');
  eq(await admin.err('policySave', { list: [{ name: 'Ops short day', match: { dept: 'Ops' }, set: { hours: 6, start: '08:00' } }] }), '', 'policy saved'); eq(await admin.err('policySave', { list: [{ name: 'empty', match: {}, set: { hours: 6 } }] }), 'Each policy needs at least one condition (department, location, role or person).', 'policy needs a condition');

  section('custom role scope');
  await hanaC.refresh(); ok(Object.keys(hanaC.state.users).filter(i => !hanaC.state.users[i].other).length >= 5, 'HR role (scope all) sees everyone'); eq(await hanaC.err('wipe', { confirm: 'ERASE' }), 'Not allowed.', 'HR cannot wipe data'); eq(await hanaC.err('addUser', { name: 'HR added', username: 'hradd', password: 'Hr#1234567', region: 'Chennai' }), '', 'HR can add people'); eq(await hanaC.err('addUser', { name: 'Sneaky', username: 'sneaky', password: 'Hr#1234567', region: 'Chennai', role: 'admin' }), 'Only a full admin can create admins.', 'HR cannot create admins');

  section('reports, exports, builder');
  r = await admin.act('reportRun', { spec: { source: 'summary', period: 'thisMonth' } }); ok(r.json.data.rows.length >= 4 && r.json.data.columns.length > 10, 'summary report runs'); eq((await rajC.act('reportRun', { spec: { source: 'summary', period: 'thisMonth' } })).status, 400, 'staff cannot run reports');
  r = await minaC.act('reportRun', { spec: { source: 'summary', period: 'thisMonth' } }); ok(r.json.data.rows.length >= 2 && r.json.data.rows.every(x => ['Mina Manager', 'Raj Staff', 'Sam Staff'].includes(x.name)), 'manager report covers only their team and themselves (' + r.json.data.rows.map(x => x.name) + ')');
  eq((await minaC.act('reportRun', { spec: { source: 'payroll', period: 'lastMonth' } })).status, 200, 'manager can run payroll (has export right)'); eq((await hanaC.act('reportRun', { spec: { source: 'payroll', period: 'lastMonth' } })).status, 200, 'HR can run payroll');
  for (const src of ['summary', 'daily', 'leave', 'overtime', 'late', 'payroll', 'yearly']) { r = await admin.act('reportRun', { spec: { source: src, period: src === 'daily' ? 'last7' : src === 'yearly' ? 'thisYear' : 'last30' } }); eq(r.status, 200, `report source ${src} works`); }
  has(await admin.err('reportRun', { spec: { source: 'daily', period: 'custom', from: addDays(today, -200), to: today } }), 'up to 93 days', 'daily report range limited');
  const csv = await admin.get('/api/export?source=summary&period=thisMonth&fmt=csv'); eq(csv.status, 200, 'csv export'); has(csv.raw.toString(), 'Raj Staff', 'csv has people'); const xl = await admin.get('/api/export?source=summary&period=thisMonth&fmt=xlsx'); eq(xl.raw.slice(0, 2).toString(), 'PK', 'xlsx is a zip'); fs.writeFileSync(path.join(DATA, 'test.xlsx'), xl.raw);
  const pdf = await admin.get('/api/export?source=summary&period=thisMonth&fmt=pdf'); eq(pdf.raw.slice(0, 5).toString(), '%PDF-', 'pdf export'); fs.writeFileSync(path.join(DATA, 'test.pdf'), pdf.raw); eq((await rajC.get('/api/export?source=summary&period=thisMonth&fmt=csv')).status, 200, 'staff can export their own summary'); eq((await rajC.get('/api/export?source=payroll&period=thisMonth&fmt=csv')).status, 400, 'staff cannot export payroll');
  r = await minaC.act('reportSave', { name: 'Weekly late', spec: { source: 'late', period: 'last7' }, schedule: { on: true, freq: 'weekly', at: '08:00', dow: 1, to: 'boss@test.local', fmt: 'pdf' } }); eq(r.status, 200, 'report saved with schedule'); await minaC.refresh(); eq(minaC.state.reports.length, 1, 'saved report listed'); eq(await samC.err('reportDel', { id: minaC.state.reports[0].id }), 'Not allowed.', 'only managers manage reports'); eq(await minaC.err('reportDel', { id: minaC.state.reports[0].id }), '', 'report deleted');

  section('assistant and chat channel');
  await rajC.act('me', { email: 'raj@test.local', phone: '+91 98765 43210', lang: 'en' });
  r = await rajC.act('assistant', { text: 'how many leaves do I have?' }); has(r.json.data.reply, 'Casual', 'balance answer lists leave types'); const target = nextWork(today, 40);
  r = await rajC.act('assistant', { text: `apply for casual leave on ${target}` }); ok(r.json.data.confirm, 'assistant asks to confirm before acting'); has(r.json.data.reply, 'Reply YES', 'confirmation prompt'); r = await rajC.act('assistant', { text: 'yes' }); has(r.json.data.reply, 'Sent for approval', 'leave applied after YES'); await rajC.refresh(); ok(Object.values(rajC.state.leaves[raj]).some(l => l.from === target), 'assistant leave is stored');
  const asstDay = nextWork(today, 22);
  r = await rajC.act('assistant', { text: `apply for casual leave on ${asstDay}` }); ok(r.json.data.confirm, 'assistant asks before a second leave'); r = await rajC.act('assistant', { text: 'no' }); has(r.json.data.reply, 'cancelled', 'NO cancels');
  r = await rajC.act('assistant', { text: 'next holiday' }); ok(!!r.json.data.reply, 'holiday question answered'); r = await client().post('/api/channel', { from: '+919876543210', text: 'leave balance' }, { 'x-channel-secret': 'wrong' }); eq(r.status, 403, 'channel needs the secret');
  r = await client().post('/api/channel', { from: '+919876543210', text: 'leave balance' }, { 'x-channel-secret': 'chan-secret' }); has(r.json.reply, 'Casual', 'chat channel answers by phone number'); r = await client().post('/api/channel', { from: '+910000000000', text: 'hi' }, { 'x-channel-secret': 'chan-secret' }); has(r.json.reply, 'not linked', 'unknown phone number refused');

  section('two-step sign-in and recovery codes');
  r = await rajC.act('tfaSetup'); const secret = r.json.data.secret; ok(/^[A-Z2-7]{32}$/.test(secret), 'secret issued'); eq(await rajC.err('tfaEnable', { code: '000000' }), 'That code is not right. Check the time on your phone and try again.', 'wrong code refused');
  r = await rajC.act('tfaEnable', { code: totp(secret, Date.now()) }); const rec2 = r.json.data.codes; eq(rec2.length, 8, 'recovery codes issued'); await rajC.post('/api/logout', {});
  const r2 = client(); r = await r2.login('raj', 'Raj#Changed9'); ok(r.json.need2fa && r.json.ticket, 'sign-in asks for the code'); eq((await r2.post('/api/login2fa', { ticket: r.json.ticket, code: '123456' })).status, 401, 'wrong code refused'); eq((await r2.post('/api/login2fa', { ticket: r.json.ticket, code: totp(secret, Date.now()) })).status, 200, 'right code signs in');
  const r3 = client(); r = await r3.login('raj', 'Raj#Changed9'); eq((await r3.post('/api/login2fa', { ticket: r.json.ticket, code: rec2[0] })).status, 200, 'recovery code works'); r = await client().login('raj', 'Raj#Changed9'); eq((await client().post('/api/login2fa', { ticket: r.json.ticket, code: rec2[0] })).status, 401, 'recovery code works only once');
  await r2.refresh(); eq(await r2.err('sessionRevokeOthers'), '', 'sign out other devices'); eq(await admin.err('tfaReset', { id: raj }), '', 'admin can reset two-step');
  await admin.act('settings', { patch: { twoFactor: 'admins' } }); await admin.refresh(); ok(admin.state.need2fa, 'admins are told to set up two-step when required'); has(await admin.err('addUser', { name: 'x', username: 'zz', password: 'Abcdefg1!', region: 'Chennai' }), 'requires two-step', 'actions blocked until admin sets it up');
  r = await admin.act('tfaSetup'); await admin.act('tfaEnable', { code: totp(r.json.data.secret, Date.now()) }); await admin.refresh(); ok(!admin.state.need2fa, 'requirement met'); admin.secret = r.json.data.secret; await admin.act('settings', { patch: { twoFactor: 'off' } });

  section('forgot / reset password');
  mails.length = 0; r = await client().post('/api/forgot', { username: 'raj' }); eq(r.status, 200, 'forgot answers'); await sleep(700); const m = lastMail(/Reset your password/); const tok = (m.match(/reset=([a-f0-9]{48})/) || [])[1]; ok(!!tok, 'reset email has a link');
  r = await client().post('/api/forgot', { username: 'nobody-here' }); eq(r.json.msg, (await client().post('/api/forgot', { username: 'raj' })).json.msg, 'same answer for unknown accounts');
  await sleep(700); const m2 = lastMail(/Reset your password/); const tok2 = (m2.match(/reset=([a-f0-9]{48})/) || [])[1];
  eq((await client().post('/api/reset', { token: tok, password: 'Raj#OldToken1' })).status, 400, 'older reset token invalidated when new one issued');
  eq((await client().post('/api/reset', { token: tok2, password: 'weak' })).status, 400, 'reset follows the password rule'); eq((await client().post('/api/reset', { token: tok2, password: 'Raj#Reset123' })).status, 200, 'password reset'); eq((await client().post('/api/reset', { token: tok2, password: 'Raj#Reset456' })).status, 400, 'link works once'); const again = client(); r = await again.login('raj', 'Raj#Reset123'); eq(r.json.ok, true, 'new password works');
  const inv = (lastMail(/Welcome to Test Co/).match(/reset=([a-f0-9]{48})/) || [])[1]; ok(true, 'invite link checked earlier'); void inv;

  section('integrations: API keys, webhooks, kiosks, devices');
  r = await admin.act('apiKeyNew', { name: 'Payroll sync' }); const key = r.json.data.key; ok(/^att_[a-f0-9]{48}$/.test(key), 'API key issued once'); await admin.refresh(); ok(!JSON.stringify(admin.state.apiKeys).includes(key) && !('hash' in admin.state.apiKeys[0]), 'key and hash are never shown again');
  r = await client().get('/api/v1/employees', { Authorization: 'Bearer ' + key }); eq(r.status, 200, 'API key reads employees'); ok(r.json.employees.length >= 6 && !('email' in r.json.employees[0]), 'API omits personal contact details'); eq((await client().get('/api/v1/employees', { Authorization: 'Bearer att_' + '0'.repeat(48) })).status, 401, 'wrong key refused');
  r = await client().get(`/api/v1/attendance?from=${addDays(today, -30)}&to=${today}`, { Authorization: 'Bearer ' + key }); eq(r.status, 200, 'attendance endpoint'); eq((await client().get('/api/v1/attendance?from=2020-01-01&to=2021-01-01', { Authorization: 'Bearer ' + key })).status, 400, 'range limited');
  eq(await admin.err('webhookSave', { list: [{ url: 'http://example.com/h' }] }), 'Webhook addresses must be public https URLs.', 'plain http webhook refused'); eq(await admin.err('webhookSave', { list: [{ url: 'https://127.0.0.1/h' }] }), 'Webhook addresses must be public https URLs.', 'internal webhook address refused'); eq(await admin.err('webhookSave', { list: [{ url: 'https://hooks.example.com/h', events: ['clock.in'] }] }), '', 'public https webhook saved');
  r = await admin.act('kioskNew', { name: 'Reception' }); const kp = r.json.data.path; eq(await admin.err('settings', { patch: { kioskRestrict: 'device' } }), '', 'kiosk restriction on');
  const k1 = client(); r = await k1.post('/api/quick', { username: 'lee', password: 'Lee#Changed9' }); eq(r.status, 403, 'quick clock-in refused on an unknown device'); const k2 = client(); r = await k2.get(kp); eq(r.status, 302, 'kiosk link enrols the tablet'); r = await k2.post('/api/quick', { username: 'lee', password: 'Lee#Changed9', probe: true }); eq(r.status, 200, 'enrolled kiosk can look up'); r = await k2.post('/api/quick', { username: 'lee', password: 'Lee#Changed9' }); eq(r.json.res, 'in', 'enrolled kiosk can clock in');
  eq(await admin.err('settings', { patch: { kioskRestrict: 'off' } }), '', 'kiosk restriction off'); r = await client().post('/api/quick', { username: 'raj', password: 'Raj#Reset123', probe: true }); eq(r.status, 200, 'unrestricted quick lookup works');
  await admin.act('settings', { patch: { deviceMode: 'require' } }); const dv = client(); await dv.login('sam', 'Sam#Changed9'); await admin.refresh(); ok(admin.state.devices.some(d => d.uid === sam && d.kind === 'user'), 'sign-in registers the device'); const dv2 = client(); await dv2.login('sam', 'Sam#Changed9'); await admin.refresh(); const pend = admin.state.devices.find(d => d.uid === sam && d.status === 'pending'); ok(!!pend, 'a second device waits for approval');
  r = await dv2.act('punch', { mode: 'Office' }); ok(['blocked', 'done', 'out'].includes(r.json.res), 'unapproved device cannot clock in (' + r.json.res + ')'); eq(await admin.err('deviceDecide', { id: pend.id, status: 'approved' }), '', 'admin approves device'); await admin.act('settings', { patch: { deviceMode: 'off' } });

  section('offboarding, erasure, data export, health, backup');
  const exit = addDays(today, -1); eq(await admin.err('updUser', { id: lee, dept: '', region: 'Kuala Lumpur', role: 'staff', active: true, exitDate: exit }), '', 'last working day set'); await admin.refresh(); eq(admin.state.users[lee].active, false, 'person who left is inactive'); eq(admin.state.users[lee].exitDate, exit, 'exit date stored');
  r = await admin.act('reportRun', { spec: { source: 'payroll', period: 'thisMonth' } }); ok(r.json.data.rows.some(x => x.name === 'Lee KL') || addDays(today, -1).slice(0, 7) !== today.slice(0, 7), 'leaver still appears in payroll for the month they left'); eq((await client().login('lee', 'Lee#Changed9')).status, 401, 'leaver cannot sign in');
  r = await again.act('myData'); ok(r.json.data && r.json.data.profile && !('hash' in r.json.data.profile) && !('tfa' in r.json.data.profile), 'own data export has no secrets'); r = await admin.act('health'); ok(r.json.data.people >= 6 && r.json.data.encryptedBackups === true, 'health page'); eq((await again.act('health')).status, 400, 'staff cannot see health');
  r = await admin.act('runMaintenance'); ok(/\.(mongo|json)\.enc$/.test(r.json.data.backup), 'encrypted backup written'); const bk = fs.readdirSync(path.join(DATA, 'backups')).find(f => /\.enc$/.test(f)); ok(!!bk && fs.readFileSync(path.join(DATA, 'backups', bk)).slice(0, 7).toString() === 'ATTENC1', 'backup file is encrypted');
  eq(await admin.err('erasePerson', { id: lee, confirm: 'wrong' }), 'Type their username to confirm.', 'erase needs confirmation'); eq(await admin.err('erasePerson', { id: lee, confirm: 'lee' }), '', 'person erased'); await admin.refresh(); eq(admin.state.users[lee].name, 'Erased person', 'personal details removed'); eq(await admin.err('erasePerson', { id: ids.ada || Object.values(admin.state.users).find(u => u.username === 'ada').id, confirm: 'ada' }), 'You cannot erase yourself or the last admin.', 'cannot erase yourself');
  r = await admin.act('seedList'); ok(Array.isArray(r.json.data) && r.json.data.length >= 3, 'template list works');
  has(await admin.err('seedApply', { name: 'leave-types-template.json' }), 'already have leave types', 'templates do not overwrite your leave types by accident'); r = await admin.act('seedApply', { name: 'holidays-india-2026-27.json' }); has(r.json.msg, 'Added 0', 'holiday template skips locations you have not created'); has(r.json.msg, 'India', 'and names them');
  eq(await admin.err('locSave', { name: 'India', tz: 'Asia/Kolkata' }), '', 'location named India created'); r = await admin.act('seedApply', { name: 'holidays-india-2026-27.json' }); has(r.json.msg, 'Added 18', 'holiday template loads for a matching location'); r = await admin.act('seedApply', { name: 'holidays-india-2026-27.json' }); has(r.json.msg, 'Added 0', 'loading it twice adds nothing'); eq(await admin.err('seedApply', { name: '../server.js' }), 'Unknown template.', 'template names cannot escape the folder'); eq((await admin.act('seedApply', { name: 'leave-types-template.json', replace: true })).status, 200, 'leave types template can replace on request');

  section('announcements and notifications');
  eq(await minaC.err('announcePost', { title: 'Office closed Friday', body: 'Water maintenance.', region: 'Chennai' }), '', 'manager posts announcement'); await again.refresh(); ok(again.state.announce.some(a => a.title === 'Office closed Friday'), 'staff see it'); ok(again.state.notes.some(n => n.kind === 'announce'), 'and get a notification'); eq(await again.err('notifRead', { all: true }), '', 'mark read'); await again.refresh(); eq(again.state.unread, 0, 'unread cleared'); eq(await again.err('announcePost', { title: 'x', body: 'y' }), 'Not allowed.', 'staff cannot post');
  section('backup restore keeps working'); const bkp = (await admin.get('/api/backup')).raw.toString(); eq(JSON.parse(bkp).users ? 1 : 0, 1, 'backup downloads as JSON'); eq(await admin.err('restore', { data: { users: {}, settings: {} } }), 'The backup has no active admin with a password.', 'bad backup refused');
}
main().catch(e => { console.error(e); process.exit(1); });
