'use strict';
/* Email, in-app notifications and outgoing webhooks. */
const crypto = require('crypto');
const { esc } = require('../public/core.js').util;
const { isEmail, uidNew, publicHttps, str } = require('./util');
let nodemailer = null; try { nodemailer = require('nodemailer'); } catch (e) { /* email disabled */ }

module.exports = function (X) {
  const { ENV } = X;
  /* Outgoing mail settings: what an admin saved in the app (Admin → Integrations → Email) wins; the SMTP_* values in .env are the fallback. */
  function mailCfg() {
    const s = (X.D && X.D.settings && X.D.settings.smtp) || {};
    if (s.host) { const port = +s.port || 587; return { source: 'settings', host: s.host, port, secure: s.secure === true || port === 465, user: s.user || '', pass: s.pass || '', from: s.from || s.user || '' }; }
    if (ENV.SMTP_HOST) { const port = +ENV.SMTP_PORT || 587; return { source: 'env', host: ENV.SMTP_HOST, port, secure: ENV.SMTP_SECURE === '1' || port === 465, user: ENV.SMTP_USER || '', pass: ENV.SMTP_PASS || '', from: ENV.MAIL_FROM || ENV.SMTP_USER || '' }; }
    return { source: 'none', host: '', port: 587, secure: false, user: '', pass: '', from: '' };
  }
  const makeTransport = c => nodemailer && c.host ? nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: c.user ? { user: c.user, pass: c.pass || '' } : undefined, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 }) : null;
  let transport = null, tsig = '';
  function getTransport() {
    const c = mailCfg(), sig = JSON.stringify([c.host, c.port, c.secure, c.user, c.pass]);
    if (!c.host || !nodemailer) { transport = null; tsig = ''; return null; }
    if (sig !== tsig) { transport = makeTransport(c); tsig = sig; }
    return transport;
  }
  const mailReady = () => !!(getTransport() && mailCfg().from);
  /* Checks the saved (or given) settings by connecting and logging in, without sending anything. */
  async function mailVerify(over) {
    need2(nodemailer, 'The email library is not installed on the server.');
    const c = over || mailCfg(); need2(c.host, 'Enter the mail server address first.');
    const t = makeTransport(c); try { await t.verify(); } finally { try { t.close(); } catch (e) { } }
    return true;
  }
  const need2 = (c, m) => { if (!c) throw new X.U.UserErr(m); };
  const emailOf = uid => { const u = X.D.users[uid]; return u && u.active !== false && isEmail(u.email) ? u.email : ''; };
  const adminEmails = () => Object.values(X.D.users).filter(u => u.role === 'admin' && u.active !== false).map(u => emailOf(u.id)).filter(Boolean);
  const approverEmails = (uid, perm) => { const m = X.approverIds(uid, perm).map(emailOf).filter(Boolean); return m.length ? m : adminEmails().filter(e => e !== emailOf(uid)); };
  const splitMails = s => String(s || '').split(/[,;\s]+/).map(x => x.trim()).filter(isEmail);
  const link = hash => (X.APP_URL || '') + (hash ? '/#' + hash : '');
  const sanitizeHeader = v => String(v || '').replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const orgName = () => sanitizeHeader((X.D && X.D.settings && X.D.settings.org) || '') || 'Attendance System';
  const formatFrom = (rawFrom, displayName) => {
    const raw = sanitizeHeader(rawFrom);
    const m = raw.match(/<([^<>]+)>/);
    const address = (m ? m[1] : raw).trim();
    const name = sanitizeHeader(displayName);
    if (!address) return raw;
    return name ? { name, address } : address;
  };
  function wrap(title, body, opts = {}) {
    const org = orgName(), orgEsc = esc(org);
    const cta = opts.noButton ? '' : (opts.cta && opts.cta.url
      ? `<p style="margin:24px 0"><a href="${esc(opts.cta.url)}" style="display:inline-block;background:#4F46E5;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;font-size:15px">${esc(opts.cta.label || 'Open')}</a></p>`
      : (X.APP_URL ? `<p style="margin:20px 0 0"><a href="${esc(X.APP_URL)}" style="background:#2563EB;color:#fff;padding:10px 16px;border-radius:4px;text-decoration:none;font-weight:bold">Open attendance</a></p>` : ''));
    const foot = esc(opts.footer || `Automatic message from ${org}.`);
    return `<div style="font-family:Arial,sans-serif;color:#111827;font-size:14px;line-height:1.55;max-width:640px"><p style="margin:0 0 12px;color:#5b6472;font-size:12px;font-weight:bold">${orgEsc}</p><h2 style="margin:0 0 14px;font-size:20px">${esc(title)}</h2>${body}${cta}${opts.afterCta || ''}<p style="margin:24px 0 0;color:#6b7280;font-size:12px">${foot}</p></div>`;
  }
  function welcomeEmail(u, url, hours = 72) {
    const org = orgName(), orgEsc = esc(org);
    const firstRaw = (u.name || u.username || '').split(' ')[0] || 'there';
    const first = esc(firstRaw);
    const subject = `Welcome to ${org}`;
    const html = `<p>Hello ${first},</p>`
      + `<p>Your employee account has been successfully created.</p>`
      + `<p style="background:#f3f4f6;padding:10px 14px;border-radius:6px;margin:14px 0"><b>Username:</b> ${esc(u.username)}</p>`
      + `<p>Please click the button below to create your password and activate your account.</p>`;
    const afterCta = `<p style="margin:12px 0 0;font-size:13px;color:#4b5563">If the button does not work, copy and paste this link into your browser:<br><a href="${esc(url)}" style="word-break:break-all;color:#4F46E5">${esc(url)}</a></p>`
      + `<p style="margin:14px 0 0">This secure link is valid for ${hours} hours.</p>`
      + `<p style="margin:12px 0 0">If you did not expect this invitation, please contact your HR department.</p>`
      + `<p style="margin:18px 0 0">Regards,<br><b>${orgEsc}</b></p>`;
    const text = `Welcome to ${org}\n\nHello ${firstRaw},\n\nYour employee account has been successfully created.\n\nUsername: ${u.username}\n\nPlease use the link below to create your password and activate your account:\n${url}\n\nThis secure link is valid for ${hours} hours.\n\nIf you did not expect this invitation, please contact your HR department.\n\nRegards,\n${org}`;
    return {
      subject,
      html,
      opts: { kind: 'Welcome', title: `Welcome to ${org}`, cta: { label: 'Set Your Password', url }, afterCta, text, footer: `Automatic invitation from ${org}.` }
    };
  }
  const htmlToText = h => h.replace(/<br\s*\/?>/g, '\n').replace(/<\/(p|li|tr|h2|h3|div)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
  async function sendMail(to, subject, html, opts = {}) {
    to = [...new Set((Array.isArray(to) ? to : [to]).filter(Boolean))]; if (!to.length) return { ok: false, err: 'No recipient email' };
    const cleanSubject = sanitizeHeader(subject);
    const org = orgName();
    const entry = { at: Date.now(), to: to.join(', '), subject: cleanSubject, kind: opts.kind || '', status: 'sent', err: '' };
    if (!mailReady()) { entry.status = 'not sent'; entry.err = 'Email is not set up on the server (Admin → Integrations → Email, or the SMTP settings in .env)'; }
    else { try { await getTransport().sendMail({ from: formatFrom(mailCfg().from, org), to: to.join(', '), subject: cleanSubject, html: opts.raw ? html : wrap(opts.title || cleanSubject, html, opts), text: opts.text || htmlToText(html), attachments: opts.attachments }); } catch (e) { entry.status = 'failed'; entry.err = String(e.message || e).slice(0, 200); } }
    X.D.mailLog.push(entry); if (X.D.mailLog.length > 2000) X.D.mailLog.splice(0, X.D.mailLog.length - 2000); await X.repos.logs.addMailLog(entry);
    if (entry.status !== 'sent') console.warn('[mail]', entry.status, cleanSubject, entry.err);
    return { ok: entry.status === 'sent', err: entry.err };
  }
  const on = k => !!(X.D.settings.mail || {})[k];

  /* In-app notifications: shown in the notification centre, kept 200 per person. */
  async function notify(uid, n) {
    if (!X.D.users[uid]) return; const a = (X.D.notes[uid] = X.D.notes[uid] || []);
    const note = { id: uidNew('N'), at: Date.now(), kind: str(n.kind, 20), title: str(n.title, 120), body: str(n.body, 300), read: false, ref: n.ref || '' };
    a.push(note); if (a.length > 200) a.splice(0, a.length - 200);
    await X.repos.logs.addNotification(uid, note);
  }
  const notifyMany = async (ids, n) => { for (const i of [...new Set(ids)]) await notify(i, n); };

  /* Webhooks: each active hook receives a JSON POST signed with its secret in X-Attendance-Signature (HMAC-SHA256 of the body). */
  const hookLog = [];
  async function deliver(h, event, data) {
    const body = JSON.stringify({ event, at: new Date().toISOString(), data }), sig = crypto.createHmac('sha256', h.secret || '').update(body).digest('hex'), ent = { at: Date.now(), id: h.id, event, status: 0, err: '' };
    try { const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000); const r = await fetch(h.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Attendance-Event': event, 'X-Attendance-Signature': sig }, body, signal: ac.signal, redirect: 'error' }); clearTimeout(t); ent.status = r.status; if (!r.ok) ent.err = 'HTTP ' + r.status; }
    catch (e) { ent.err = String(e.message || e).slice(0, 120); }
    hookLog.push(ent); if (hookLog.length > 100) hookLog.shift(); return ent;
  }
  function emit(event, data) {
    (X.D.settings.webhooks || []).forEach(h => { if (h.active !== false && h.url && (!h.events || !h.events.length || h.events.includes('*') || h.events.includes(event)) && (publicHttps(h.url) || ENV.WEBHOOK_ALLOW_PRIVATE === '1')) deliver(h, event, data).catch(() => { }); });
  }
  Object.assign(X, { mailReady, mailCfg, mailVerify, orgName, formatFrom, emailOf, adminEmails, approverEmails, splitMails, link, wrap, welcomeEmail, sendMail, on, notify, notifyMany, emit, deliverHook: deliver, hookLog });
};
