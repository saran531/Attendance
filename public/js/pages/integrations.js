/* pages/integrations.js — API keys, webhooks, kiosks and devices, email and single sign-on. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
const S = () => D().settings || {};
let tab = 'keys';

const keys = () => D().apiKeys || [];
const hooks = () => S().webhooks || [];
const devices = () => D().devices || [];
const kiosks = () => devices().filter(x => x.kind === 'kiosk');
const userDevices = () => devices().filter(x => x.kind === 'user');
const mail = () => S().mail || {};

function showOnce(title, text, note) {
  Kit.modal(title, `<p>${esc(note)}</p><div class="code">${esc(text)}</div><p class="note" style="margin:0">This value is shown only once. Keep it somewhere safe.</p>`,
    { hideCancel: true, submit: 'Done', onSubmit: async () => true });
}

function keysCard() {
  return `<div class="card"><div class="sec-head"><h2>API keys</h2><button type="button" class="pri sm" data-act="keyAdd">Create key</button></div>
    <p class="note" style="margin:0 0 8px">The read-only API lets another system read employees, attendance, leave and payroll status. Send the key as <span class="code">Authorization: Bearer …</span>. Keys are hashed on the server and can be revoked at any time.</p>
    ${Kit.table([
      { h: 'Name', v: k => `<span class="strong">${esc(k.name)}</span>` },
      { h: 'Key', v: k => `<span class="code">${esc(k.prefix)}…</span>` },
      { h: 'Created', v: k => esc(Kit.when(k.created)) },
      { h: 'Last used', v: k => esc(k.last ? Kit.when(k.last) : 'Never') },
      { h: '', v: k => `<button type="button" class="link sm" data-act="keyDel" data-arg="${esc(k.id)}">Revoke</button>` }
    ], keys(), { empty: 'No API keys yet. Create one only for a system you trust.' })}
    <p class="note" style="margin:10px 0 0">Endpoints: <span class="code">/api/v1/employees</span> · <span class="code">/api/v1/attendance</span> · <span class="code">/api/v1/leaves</span> · <span class="code">/api/v1/payroll?month=YYYY-MM</span></p></div>`;
}

function hooksCard() {
  return `<div class="card"><div class="sec-head"><h2>Webhooks</h2><button type="button" class="pri sm" data-act="hookAdd">Add webhook</button></div>
    <p class="note" style="margin:0 0 8px">When something changes, the server posts a signed JSON event to your address. Each hook has its own secret; the signature is sent in <span class="code">X-Attendance-Signature</span>.</p>
    ${Kit.table([
      { h: 'Address', v: h => `<span class="code">${esc(h.url)}</span>` },
      { h: 'Events', v: h => esc((h.events || []).join(', ') || 'All events') },
      { h: 'Secret', v: h => `<span class="code">${esc(h.secret || '••••')}</span>` },
      { h: 'Status', v: h => h.active === false ? Kit.tag('Paused', 't-mute') : Kit.tag('Active', 't-ok') },
      { h: '', v: h => `<span class="stack-btn"><button type="button" class="link sm" data-act="hookTest" data-arg="${esc(h.id)}">Send test</button><button type="button" class="link sm" data-act="hookEdit" data-arg="${esc(h.id)}">Edit</button><button type="button" class="link sm" data-act="hookDel" data-arg="${esc(h.id)}">Remove</button></span>` }
    ], hooks(), { empty: 'No webhooks yet. Add one when another system needs real-time events.' })}</div>`;
}

function devicesCard() {
  return `<div class="card"><div class="sec-head"><h2>Kiosks</h2><button type="button" class="pri sm" data-act="kioskAdd">Add kiosk</button></div>
    <p class="note" style="margin:0 0 8px">Open the enrolment link once on the shared tablet. The kiosk stays signed in and people can clock in from it.</p>
    ${Kit.table([
      { h: 'Kiosk', v: k => `<span class="strong">${esc(k.label)}</span>` },
      { h: 'Status', v: k => Kit.tag(k.status === 'approved' ? 'Enrolled' : k.status, k.status === 'approved' ? 't-ok' : 't-warn') },
      { h: 'First seen', v: k => esc(Kit.when(k.first)) },
      { h: 'Last seen', v: k => esc(k.last ? Kit.when(k.last) : 'Never') },
      { h: '', v: k => `<button type="button" class="link sm" data-act="deviceDel" data-arg="${esc(k.id)}">Remove</button>` }
    ], kiosks(), { empty: 'No kiosks enrolled.' })}</div>
    <div class="card" style="margin-top:16px"><h2>Known devices</h2>
      <p class="note" style="margin:0 0 8px">Browsers and phones used to clock in. Approve a device only when device checks are enforced.</p>
      ${Kit.table([
        { h: 'Person', v: x => x.uid && D().users[x.uid] ? `<button type="button" class="link" data-act="open" data-arg="${esc(x.uid)}">${esc(D().users[x.uid].name)}</button>` : '\u2013' },
        { h: 'Device', v: x => esc(x.label || 'Unknown') },
        { h: 'Status', v: x => Kit.tag(x.status, x.status === 'approved' ? 't-ok' : x.status === 'blocked' ? 't-no' : 't-warn') },
        { h: 'First seen', v: x => esc(Kit.when(x.first)) },
        { h: 'Last seen', v: x => esc(x.last ? Kit.when(x.last) : 'Never') },
        { h: '', v: x => `<span class="stack-btn">${x.status !== 'approved' ? `<button type="button" class="link sm" data-act="deviceOk" data-arg="${esc(x.id)}">Approve</button>` : ''}${x.status !== 'blocked' ? `<button type="button" class="link sm" data-act="deviceNo" data-arg="${esc(x.id)}">Block</button>` : ''}<button type="button" class="link sm" data-act="deviceDel" data-arg="${esc(x.id)}">Remove</button></span>` }
      ], userDevices(), { empty: 'No devices recorded yet.' })}</div>`;
}

function mailCard() {
  const m = mail(), ready = D().mailReady, smtp = S().smtp || {};
  return `<div class="card"><div class="sec-head"><h2>Email alerts</h2>${ready ? Kit.tag('SMTP ready', 't-ok') : Kit.tag('Not configured', 't-warn')}</div>
    ${ready ? '' : '<div class="banner-inline">Email is off. Fill in the mail server below and save, or set SMTP_HOST, SMTP_USER, SMTP_PASS and MAIL_FROM in the server .env file. Until then, in-app notifications still work.</div>'}
    <form id="smtpForm" novalidate><h3 style="margin-top:12px">Mail server (SMTP)</h3>
      <p class="note" style="margin:0 0 8px">${smtp.host ? `Saved in the app: <span class="code">${esc(smtp.host)}:${esc(smtp.port || 587)}</span>.` : 'Not saved in the app yet — the SMTP settings in the server .env file are used as a fallback.'} Leave the password blank to keep the saved one.</p>
      <div class="form-grid">
        ${Kit.input('host', 'Mail server host', smtp.host || '', 'placeholder="smtp.example.com" maxlength="120"')}
        ${Kit.input('port', 'Port', smtp.port || 587, 'type="number" min="1" max="65535"')}
        ${Kit.input('user', 'Username', smtp.user || '', 'autocomplete="off" maxlength="120"')}
        ${Kit.input('pass', 'Password', '', `type="password" data-no-pw-toggle="1" autocomplete="new-password" placeholder="${smtp.pass ? 'Saved — leave blank to keep' : 'Password'}"`)}
        ${Kit.input('from', 'From address', smtp.from || '', 'placeholder="attendance@example.com" maxlength="120"')}
        <div>${Kit.check('secure', 'Use a secure connection (TLS on connect, usually port 465)', smtp.secure)}</div>
      </div>
      <div class="btnrow" style="margin-top:10px"><button type="submit" class="pri">Save mail server</button><button type="button" class="sec" data-act="smtpTest">Test connection</button></div>
      <div id="smtpMsg" class="msg" hidden></div>
    </form>
    <form id="mailForm" novalidate>
      <h3 style="margin-top:12px">When to send</h3>
      <div class="check-grid">
        ${Kit.check('newReq', 'A request needs a decision', m.newReq)}
        ${Kit.check('decisions', 'A request was approved or rejected', m.decisions)}
        ${Kit.check('lateLimit', 'Someone reaches the late limit', m.lateLimit)}
        ${Kit.check('missedOut', 'Someone forgot to clock out', m.missedOut)}
        ${Kit.check('digest', 'Daily attendance digest', m.digest)}
        ${Kit.check('weekly', 'Weekly manager summary', m.weekly)}
        ${Kit.check('monthly', 'Monthly payroll reminder', m.monthly)}
        ${Kit.check('remindStaff', 'Remind people to clock in', m.remindStaff)}
        ${Kit.check('escalation', 'Escalate stale approvals', m.escalation)}
        ${Kit.check('welcome', 'Welcome and invitation emails', m.welcome)}
        ${Kit.check('reset', 'Password reset emails', m.reset)}
      </div>
      <div class="form-grid" style="margin-top:12px">
        ${Kit.input('digestAt', 'Daily digest time', m.digestAt || '10:30', 'type="time"')}
        ${Kit.input('missedOutAt', 'Missed clock-out time', m.missedOutAt || '20:00', 'type="time"')}
        ${Kit.input('weeklyAt', 'Weekly summary time', m.weeklyAt || '09:00', 'type="time"')}
        ${Kit.input('weeklyExtra', 'Weekly summary extra recipients', m.weeklyExtra || '', 'placeholder="ops@example.com, hr@example.com"')}
        ${Kit.input('monthlyTo', 'Monthly reminder recipients', m.monthlyTo || '', 'placeholder="finance@example.com"')}
      </div>
      <div class="btnrow" style="margin-top:12px"><button type="submit" class="pri">Save email settings</button><button type="button" class="sec" data-act="go" data-arg="audit">Email log</button></div>
    </form>
    <form id="testMailForm" class="toolbar" style="margin-top:14px" novalidate>
      <div class="grow">${Kit.input('to', 'Send a test email to', '', 'placeholder="you@example.com"')}</div>
      <button type="submit" class="sec">Send test</button>
    </form></div>`;
}

function ssoCard() {
  const on = !!D().ssoOn, callback = (S().appUrl || location.origin) + '/api/sso/callback', s = S().sso || {};
  return `<div class="card"><div class="sec-head"><h2>Single sign-on</h2>${on ? Kit.tag('Connected', 't-ok') : Kit.tag('Not configured', 't-warn')}</div>
    <p class="note" style="margin:0 0 8px">Single sign-on uses any OpenID Connect provider such as Microsoft Entra or Google Workspace. People must already have an account with the same email address.</p>
    ${on ? '<div class="banner-inline good">Single sign-on is active. The company login button appears on the sign-in screen.</div>' : '<div class="banner-inline">Single sign-on is off. Fill in the provider details below and save, or use the OIDC settings in the server .env file.</div>'}
    <form id="ssoForm" novalidate><h3 style="margin-top:12px">Provider settings</h3>
      <p class="note" style="margin:0 0 8px">${s.issuer ? `Saved in the app: <span class="code">${esc(s.issuer)}</span>.` : 'Not saved in the app yet — the OIDC settings in the server .env file are used as a fallback.'} Leave the client secret blank to keep the saved one${s.clientSecret ? ' (one is saved)' : ''}.</p>
      <div class="form-grid">
        ${Kit.input('issuer', 'Provider address (issuer)', s.issuer || '', 'required maxlength="300" placeholder="https://login.microsoftonline.com/…"')}
        ${Kit.input('clientId', 'Client ID', s.clientId || '', 'maxlength="120"')}
        ${Kit.input('clientSecret', 'Client secret', '', 'type="password" data-no-pw-toggle="1" autocomplete="new-password" placeholder="' + (s.clientSecret ? 'Saved — leave blank to keep' : 'Client secret') + '"')}
        ${Kit.input('name', 'Button label', s.name || 'Company login', 'maxlength="60"')}
        ${Kit.input('scope', 'Scopes', s.scope || 'openid email profile', 'maxlength="80"')}
        ${Kit.input('appUrl', 'App address (this site)', S().appUrl || '', 'placeholder="https://attendance.example.com" maxlength="300"')}
      </div>
      <div style="margin-top:8px">${Kit.check('enabled', 'Single sign-on enabled', s.issuer ? s.enabled !== false : true)}</div>
      <div class="kv" style="margin-top:10px"><dt>Callback URL to register</dt><dd><span class="code">${esc(callback)}</span></dd></div>
      <div class="btnrow" style="margin-top:10px"><button type="submit" class="pri">Save single sign-on</button><button type="button" class="sec" data-act="ssoTest">Test connection</button><button type="button" class="sec" data-act="go" data-arg="audit">Security events</button></div>
      <div id="ssoMsg" class="msg" hidden></div>
    </form></div>`;
}

function payrollCard() {
  const list = S().payConnectors || [];
  return `<div class="card"><div class="sec-head"><h2>Payroll connector</h2><button type="button" class="pri sm" data-act="payAdd">Add connector</button></div>
    <p class="note" style="margin:0 0 8px">Send a month's payroll attendance rows to your payroll system as signed JSON (HMAC <span class="code">X-Attendance-Signature</span>, event <span class="code">payroll.sync</span>). A manager signs off the team month, HR prepares and verifies, then HR sends from Month-end payroll. The receiving system verifies the signature with the connector secret.</p>
    ${Kit.table([
      { h: 'Connector', v: x => `<span class="strong">${esc(x.name)}</span>` },
      { h: 'Address', v: x => `<span class="code">${esc(x.url)}</span>` },
      { h: 'Secret', v: x => `<span class="code">${esc(x.secret || '••••')}</span>` },
      { h: 'Status', v: x => x.active === false ? Kit.tag('Paused', 't-mute') : Kit.tag('Active', 't-ok') },
      { h: '', v: x => `<span class="stack-btn"><button type="button" class="link sm" data-act="payTest" data-arg="${esc(x.id)}">Send test</button><button type="button" class="link sm" data-act="payEdit" data-arg="${esc(x.id)}">Edit</button><button type="button" class="link sm" data-act="payDel" data-arg="${esc(x.id)}">Remove</button></span>` }
    ], list, { empty: 'No payroll connector yet. CSV, Excel and PDF export from Month-end payroll also work without one.' })}</div>`;
}

function render(d) {
  const pane = document.getElementById('p-integrations');
  if (!pane) return;
  const tabs = [['keys', 'API keys'], ['webhooks', 'Webhooks'], ['devices', 'Kiosks & devices'], ['email', 'Email'], ['sso', 'Single sign-on'], ['payroll', 'Payroll connector']];
  if (!tabs.some(t => t[0] === tab)) tab = 'keys';
  const body = tab === 'webhooks' ? hooksCard() : tab === 'devices' ? devicesCard() : tab === 'email' ? mailCard() : tab === 'sso' ? ssoCard() : tab === 'payroll' ? payrollCard() : keysCard();
  pane.innerHTML = `<div class="card" style="padding-bottom:6px"><div class="sec-head"><h2>Integrations</h2><span class="note">Connect this workspace to the other systems you use.</span></div>${Kit.subtabs(tabs, tab, 'tab')}</div>${body}`;
  bind(pane);
}

function keyDialog() {
  Kit.modal('Create API key', Kit.input('name', 'What is this key for?', '', 'required maxlength="60" placeholder="Payroll sync"'),
    { submit: 'Create key', onSubmit: async v => {
      const res = await Kit.act('apiKeyNew', { name: v.name });
      if (!Kit.ok(res)) return false;
      const key = res.data && res.data.key;
      if (key) setTimeout(() => showOnce('API key created', key, 'Use this key as a Bearer token. The server stores only a hash.'), 50);
      return true;
    } });
}

function hookListFor(edit, v) {
  const list = hooks().map(h => ({ id: h.id, url: h.url, secret: '', events: h.events || [], active: h.active !== false }));
  const row = { id: edit ? edit.id : '', url: v.url, secret: '', events: String(v.events || '').split(',').map(x => x.trim()).filter(Boolean), active: !!v.active };
  if (edit) return list.map(h => h.id === edit.id ? row : h);
  return list.concat([row]);
}

function hookDialog(hook) {
  const editing = !!hook;
  Kit.modal(editing ? 'Edit webhook' : 'Add webhook', `<div class="form-grid">
      ${Kit.input('url', 'HTTPS address', editing ? hook.url : '', 'required maxlength="300" placeholder="https://example.com/hooks/attendance"')}
      ${Kit.input('events', 'Events (optional)', editing ? (hook.events || []).join(', ') : '', 'placeholder="leave.approved, attendance.updated"')}
    </div><label class="ck"><input type="checkbox" name="active"${!editing || hook.active !== false ? ' checked' : ''}> Active</label>
    <p class="note" style="margin:0">Leave events empty to receive every event. The secret is generated by the server and shown once after the hook is created.</p>`,
  { submit: editing ? 'Save webhook' : 'Add webhook', onSubmit: v => Kit.send('webhookSave', { list: hookListFor(editing ? hook : null, v) }) });
}

function kioskDialog() {
  Kit.modal('Add kiosk', Kit.input('name', 'Kiosk name', '', 'required maxlength="60" placeholder="Reception tablet"'),
    { submit: 'Create kiosk', onSubmit: async v => {
      const res = await Kit.act('kioskNew', { name: v.name });
      if (!Kit.ok(res)) return false;
      const path = res.data && res.data.path;
      if (path) setTimeout(() => showOnce('Kiosk enrolment link', location.origin + path, 'Open this link once on the kiosk tablet. It signs the tablet in.'), 50);
      return true;
    } });
}

const readForm = sel => { const f = document.querySelector(sel); return f ? Kit.read(f) : {}; };
function payDialog(conn) {
  const editing = !!conn;
  const list = (S().payConnectors || []).map(x => ({ id: x.id, name: x.name, url: x.url, secret: '', active: x.active !== false, note: x.note || '' }));
  Kit.modal(editing ? 'Edit payroll connector' : 'Add payroll connector', `<div class="form-grid">
      ${Kit.input('name', 'Connector name', editing ? conn.name : '', 'required maxlength="60" placeholder="Payroll system"')}
      ${Kit.input('url', 'HTTPS address', editing ? conn.url : '', 'required maxlength="300" placeholder="https://payroll.example.com/attendance-sync"')}
    </div><label class="ck"><input type="checkbox" name="active"${!editing || conn.active !== false ? ' checked' : ''}> Active</label>
    <p class="note" style="margin:0">The secret is generated by the server for a new connector and shown masked afterwards; give the real value to your payroll system through a secure channel.</p>`,
  { submit: editing ? 'Save connector' : 'Add connector', onSubmit: v => {
      const row = { id: editing ? conn.id : '', name: v.name, url: v.url, secret: '', active: !!v.active };
      return Kit.send('payConnectorSave', { list: editing ? list.map(x => x.id === conn.id ? row : x) : list.concat([row]) });
    } });
}

function bind(pane) {
  if (pane.__b) return;
  pane.__b = true;
  pane.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id === 'smtpForm') {
      const v = Kit.read(e.target); await Kit.act('mailServerSave', { host: v.host, port: +v.port || 587, secure: !!v.secure, user: v.user, pass: v.pass, from: v.from }, { msgId: 'smtpMsg' }); return;
    }
    if (e.target.id === 'ssoForm') {
      const v = Kit.read(e.target); await Kit.act('ssoSave', { issuer: v.issuer, clientId: v.clientId, secret: v.clientSecret, name: v.name, scope: v.scope, enabled: !!v.enabled, appUrl: v.appUrl }, { msgId: 'ssoMsg' }); return;
    }
    if (e.target.id === 'mailForm') {
      const v = Kit.read(e.target);
      await Kit.act('settings', { patch: { mail: {
        newReq: !!v.newReq, decisions: !!v.decisions, lateLimit: !!v.lateLimit, missedOut: !!v.missedOut, digest: !!v.digest,
        weekly: !!v.weekly, monthly: !!v.monthly, remindStaff: !!v.remindStaff, escalation: !!v.escalation, welcome: !!v.welcome, reset: !!v.reset,
        digestAt: v.digestAt, missedOutAt: v.missedOutAt, weeklyAt: v.weeklyAt, weeklyExtra: v.weeklyExtra, monthlyTo: v.monthlyTo
      } } });
    }
    if (e.target.id === 'testMailForm') {
      const v = Kit.read(e.target);
      await Kit.act('testEmail', { to: v.to });
    }
  });
  UI.actions(pane, {
    tab: t => { tab = t; render(D()); },
    go: r => App.go(r),
    open: id => App.go('person', { id }),
    keyAdd: () => keyDialog(),
    keyDel: async id => {
      const k = keys().find(x => x.id === id); if (!k) return;
      if (await Kit.confirm('Revoke API key', `Revoke ${k.name}? Systems using it will stop working immediately.`, 'Revoke')) Kit.act('apiKeyDel', { id });
    },
    hookAdd: () => hookDialog(null),
    hookEdit: id => { const h = hooks().find(x => x.id === id); if (h) hookDialog(h); },
    hookDel: async id => {
      const h = hooks().find(x => x.id === id); if (!h) return;
      if (await Kit.confirm('Remove webhook', 'Stop sending events to this address?', 'Remove')) Kit.act('webhookSave', { list: hooks().filter(x => x.id !== id).map(x => ({ id: x.id, url: x.url, secret: '', events: x.events || [], active: x.active !== false })) });
    },
    hookTest: id => Kit.act('webhookTest', { id }),
    smtpTest: () => { const v = readForm('#smtpForm'); Kit.act('mailServerTest', { host: v.host, port: +v.port || 587, secure: !!v.secure, user: v.user, pass: v.pass, from: v.from }, { msgId: 'smtpMsg' }); },
    ssoTest: () => { const v = readForm('#ssoForm'); Kit.act('ssoTest', { issuer: v.issuer, clientId: v.clientId, secret: v.clientSecret, name: v.name, scope: v.scope, enabled: !!v.enabled }, { msgId: 'ssoMsg' }); },
    payAdd: () => payDialog(null),
    payEdit: id => { const x = (S().payConnectors || []).find(y => y.id === id); if (x) payDialog(x); },
    payDel: async id => { const x = (S().payConnectors || []).find(y => y.id === id); if (!x) return; if (await Kit.confirm('Remove connector', `Stop sending payroll rows to ${x.name}?`, 'Remove')) Kit.act('payConnectorSave', { list: (S().payConnectors || []).filter(y => y.id !== id).map(y => ({ id: y.id, name: y.name, url: y.url, secret: '', active: y.active !== false })) }); },
    payTest: id => Kit.act('payConnectorTest', { id }),
    kioskAdd: () => kioskDialog(),
    deviceOk: id => Kit.act('deviceDecide', { id, status: 'approved' }),
    deviceNo: id => Kit.act('deviceDecide', { id, status: 'blocked' }),
    deviceDel: async id => { if (await Kit.confirm('Remove device', 'Remove this device from the list?', 'Remove')) Kit.act('deviceDel', { id }); }
  });
}

App.registerRoute('integrations', { render: d => d && d.auth && render(d) });
