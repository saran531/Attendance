'use strict';
/* Passwords, sessions (stored hashed in MongoDB with TTL), login throttling, two-step codes,
   reset/invite links, API keys and registered devices. */
const crypto = require('crypto');
const { need, sha, safeEq, uidNew, totpOk, b32enc, str } = require('./util');

module.exports = function (X) {
  const sessRepo = () => X.repos.sessions;
  const userRepo = () => X.repos.users;
  const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => e ? rej(e) : res(k.toString('hex'))));
  async function setPw(u, pw) { u.salt = crypto.randomBytes(16).toString('hex'); u.algo = 'scrypt'; u.hash = await scrypt(pw, u.salt); u.pwAt = Date.now(); }
  function legacyHash(pw, salt) {
    const data = Buffer.from(salt + ':' + pw, 'utf8');
    return [crypto.createHash('sha256').update(data).digest('hex'), (() => { let h1 = 0x811c9dc5, h2 = 0x1b873593; for (const b of data) { h1 = Math.imul(h1 ^ b, 16777619); h2 = Math.imul(h2 ^ b, 2246822507); } return 'f' + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16); })()];
  }
  async function checkPw(u, pw) {
    if (!u || !u.hash || typeof pw !== 'string') return false;
    if (u.algo === 'scrypt') return safeEq(await scrypt(pw, u.salt), u.hash);
    if (legacyHash(pw, u.salt).some(h => safeEq(h, u.hash))) { await setPw(u, pw); await userRepo().upsertUser(u); return true; }
    return false;
  }
  function pwCheck(pw) {
    const S = X.D.settings, min = Math.max(6, +S.pwMin || 8); if (typeof pw !== 'string' || pw.length < min) return `Password needs ${min}+ characters.`;
    if (pw.length > 200) return 'Password is too long.'; if (S.pwComplex && !(/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw))) return 'Password needs upper case, lower case and a number.'; return '';
  }
  const findUser = un => Object.values(X.D.users).find(x => x.username.toLowerCase() === String(un || '').trim().toLowerCase());
  const findByEmail = em => Object.values(X.D.users).find(x => x.active !== false && x.email && x.email.toLowerCase() === String(em || '').trim().toLowerCase());

  // ---------- sessions (the browser holds a random token; only its hash is stored in MongoDB)
  const maxSessionMs = () => Math.min(168, Math.max(1, +X.D.settings.maxSession || 12)) * 3600e3;
  const getCookie = (req, name) => { const m = (req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([A-Za-z0-9_-]+)')); return m ? m[1] : ''; };
  async function newSession(uid, meta = {}) {
    const t = crypto.randomBytes(32).toString('hex'), now = Date.now();
    await sessRepo().create(sha(t), uid, now, now, meta.ip || '', str(meta.ua, 160), maxSessionMs());
    return t;
  }
  async function getSession(req) {
    const t = getCookie(req, 'att_sid'); if (!/^[a-f0-9]{64}$/.test(t)) return null;
    const key = sha(t), s = await sessRepo().get(key); if (!s) return null;
    const idle = (+X.D.settings.idle || 0) * 6e4, u = X.D.users[s.uid];
    if (!u || u.active === false || Date.now() - s.at > maxSessionMs() || (idle && Date.now() - s.last > idle)) { await sessRepo().remove(key); return null; }
    if (Date.now() - s.last > 30e3) { await sessRepo().touch(key, Date.now()); }
    return { token: t, key, uid: s.uid };
  }
  const endSession = async key => { await sessRepo().remove(key); };
  const dropSessionsOf = async (uid, exceptKey) => { await sessRepo().removeByUser(uid, exceptKey); };
  const sessionsOf = async (uid, cur) => sessRepo().listByUser(uid, cur);
  async function revokeSession(uid, id) { need(await sessRepo().removeByPrefix(uid, id), 'Session not found.'); }
  const clearSessions = async () => { await sessRepo().clear(); };
  const pruneSessions = async () => { await sessRepo().pruneOlderThan(Date.now() - maxSessionMs()); };
  const flushSessions = async () => { };

  // ---------- sign-in throttling
  const fails = new Map();
  const win = () => Math.max(1, +X.D.settings.lockMinutes || 5) * 6e4, cap = () => Math.max(3, +X.D.settings.lockAfter || 5);
  const keysFor = (ip, un) => [['a|' + ip + '|' + un, cap()], ['i|' + ip, cap() * 8], ['u|' + un, cap() * 3]];
  const limited = (ip, un) => keysFor(ip, String(un || '').toLowerCase()).some(([k, max]) => { const f = fails.get(k); return f && f.n >= max && Date.now() - f.at < win(); });
  function failed(ip, un) { keysFor(ip, String(un || '').toLowerCase()).forEach(([k]) => { const f = fails.get(k) || { n: 0, at: 0 }; if (Date.now() - f.at > win()) f.n = 0; f.n++; f.at = Date.now(); fails.set(k, f); }); }
  const cleared = (ip, un) => fails.delete('a|' + ip + '|' + String(un || '').toLowerCase());
  const pruneFails = () => { for (const [k, f] of fails) if (Date.now() - f.at > 3600e3) fails.delete(k); };
  setInterval(pruneFails, 60e3).unref();
  const simple = new Map();
  function hit(key, max, ms) { const f = simple.get(key) || { n: 0, at: Date.now() }; if (Date.now() - f.at > ms) { f.n = 0; f.at = Date.now(); } f.n++; simple.set(key, f); return f.n > max; }
  setInterval(() => { for (const [k, f] of simple) if (Date.now() - f.at > 3600e3) simple.delete(k); }, 300e3).unref();

  // ---------- two-step sign-in
  const tickets = new Map();
  function newTicket(uid, ip) { const t = crypto.randomBytes(24).toString('hex'); tickets.set(sha(t), { uid, ip, exp: Date.now() + 5 * 6e4, tries: 0 }); return t; }
  function takeTicket(t) { const k = sha(t), v = tickets.get(k); if (!v || v.exp < Date.now()) { tickets.delete(k); return null; } v.tries++; if (v.tries > 6) { tickets.delete(k); return null; } return { uid: v.uid, drop: () => tickets.delete(k) }; }
  setInterval(() => { for (const [k, v] of tickets) if (v.exp < Date.now()) tickets.delete(k); }, 60e3).unref();
  async function tfaVerify(u, code) {
    if (!u.tfa || !u.tfa.on) return true; code = String(code || '').replace(/[\s-]/g, '');
    if (totpOk(u.tfa.secret, code)) return true;
    const h = sha(code.toLowerCase()), i = (u.tfa.rec || []).indexOf(h); if (i >= 0) { u.tfa.rec.splice(i, 1); await userRepo().upsertUser(u); return true; } return false;
  }
  const newSecret = () => b32enc(crypto.randomBytes(20));
  const recoveryCodes = () => Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex'));
  const isAdminLike = u => u.role === 'admin';
  const needTfaSetup = u => { const m = X.D.settings.twoFactor; return !(u.tfa && u.tfa.on) && (m === 'all' || (m === 'admins' && isAdminLike(u))); };

  // ---------- reset / invite links
  async function dropResetsOf(uid) {
    Object.keys(X.D.resets).forEach(k => { if (X.D.resets[k] && X.D.resets[k].uid === uid) delete X.D.resets[k]; });
    await userRepo().deleteResetsByUser(uid);
  }
  async function makeReset(uid, hours = 2, kind = 'reset') {
    const t = crypto.randomBytes(24).toString('hex'), kh = sha(t), now = Date.now(), r = { uid, kind, exp: now + hours * 3600e3 };
    await X.tx(async () => {
      await dropResetsOf(uid);
      Object.keys(X.D.resets).forEach(k => { if (X.D.resets[k].exp < now) delete X.D.resets[k]; });
      await userRepo().pruneResets(now);
      X.D.resets[kh] = r;
      await userRepo().upsertReset(kh, r);
    });
    return t;
  }
  function peekReset(t) {
    const raw = String(t || '').trim();
    if (!/^[a-f0-9]{48}$/.test(raw)) return null;
    const k = sha(raw), r = X.D.resets[k];
    if (!r || r.exp < Date.now()) return null;
    return { uid: r.uid, kind: r.kind || 'reset', exp: r.exp };
  }
  function takeReset(t) {
    const raw = String(t || '').trim();
    if (!/^[a-f0-9]{48}$/.test(raw)) return null;
    const k = sha(raw), r = X.D.resets[k]; if (!r || r.exp < Date.now()) return null;
    return { uid: r.uid, kind: r.kind || 'reset', drop: async () => { delete X.D.resets[k]; await userRepo().deleteReset(k); } };
  }

  // ---------- API keys
  async function newApiKey(name, by) {
    const key = 'att_' + crypto.randomBytes(24).toString('hex'), id = uidNew('K');
    const obj = { id, name: str(name, 60) || 'Integration', hash: sha(key), prefix: key.slice(0, 8), created: Date.now(), by, last: 0 };
    X.D.apiKeys[id] = obj;
    await userRepo().upsertApiKey(obj);
    return { id, key };
  }
  async function apiKeyFrom(req) {
    const m = String(req.headers.authorization || '').match(/^Bearer\s+(att_[a-f0-9]{48})$/); if (!m) return null;
    const h = sha(m[1]); const k = Object.values(X.D.apiKeys).find(x => safeEq(x.hash, h));
    if (k) { k.last = Date.now(); await userRepo().touchApiKey(k.id, k.last); }
    return k || null;
  }

  // ---------- registered devices and kiosks
  const devId = req => { const c = getCookie(req, 'att_dev'); return /^[a-f0-9]{24}$/.test(c) ? c : ''; };
  async function deviceTouch(req, uid, ip) {
    let id = devId(req), fresh = false; if (!id) { id = crypto.randomBytes(12).toString('hex'); fresh = true; }
    const key = uid + ':' + id; let d = X.D.devices[key];
    await X.tx(async () => {
      if (!d) {
        const hasOk = Object.values(X.D.devices).some(x => x.uid === uid && x.kind === 'user' && x.status === 'approved');
        d = { id: key, dev: id, uid, kind: 'user', label: str(req.headers['user-agent'], 80), first: Date.now(), last: Date.now(), ip, status: X.D.settings.deviceMode === 'require' && hasOk ? 'pending' : 'approved' };
        X.D.devices[key] = d;
        const mine = Object.values(X.D.devices).filter(x => x.uid === uid && x.kind === 'user').sort((a, b) => a.last - b.last);
        while (mine.length > 25) { const o = mine.shift(); if (o.status !== 'approved') { delete X.D.devices[o.id]; await userRepo().deleteDevice(o.id); } }
      }
      d.last = Date.now(); d.ip = ip;
      await userRepo().upsertDevice(d);
    });
    return { id, dev: d, fresh };
  }
  const deviceStatus = (req, uid) => { const id = devId(req); const d = id && X.D.devices[uid + ':' + id]; return d ? d.status : 'unknown'; };
  async function newKiosk(name) {
    const t = crypto.randomBytes(24).toString('hex'), id = uidNew('D');
    const obj = { id, kind: 'kiosk', label: str(name, 60) || 'Kiosk', hash: sha(t), first: Date.now(), last: 0, status: 'approved' };
    X.D.devices[id] = obj;
    await userRepo().upsertDevice(obj);
    return { id, token: t };
  }
  const kioskFrom = req => { const t = getCookie(req, 'att_kiosk'); if (!/^[a-f0-9]{48}$/.test(t)) return null; const h = sha(t); return Object.values(X.D.devices).find(d => d.kind === 'kiosk' && d.status === 'approved' && safeEq(d.hash, h)) || null; };
  const kioskByToken = t => { const h = sha(String(t || '')); return Object.values(X.D.devices).find(d => d.kind === 'kiosk' && d.status === 'approved' && safeEq(d.hash, h)) || null; };

  X.auth = { scrypt, setPw, checkPw, pwCheck, maxSessionMs, findUser, findByEmail, getCookie, newSession, getSession, endSession, dropSessionsOf, sessionsOf, revokeSession, clearSessions, pruneSessions, flushSessions,
    limited, failed, cleared, hit, newTicket, takeTicket, tfaVerify, newSecret, recoveryCodes, needTfaSetup, dropResetsOf, makeReset, peekReset, takeReset, newApiKey, apiKeyFrom, devId, deviceTouch, deviceStatus, newKiosk, kioskFrom, kioskByToken };
};
