/* pages/security.js — administrator security posture: sign-in, attendance checks, offices and retention. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
const S = () => D().settings || {};
let tab = 'access';

const MODE = {
  twoFactor: { off: 'Off', admins: 'Administrators only', all: 'Everyone' },
  ipMode: { off: 'Not checked', record: 'Record only', require: 'Required' },
  kioskRestrict: { off: 'Any signed-in device', ip: 'Office network only', device: 'Enrolled kiosk only' },
  deviceMode: { off: 'Not checked', record: 'Record only', require: 'Approval required' },
  geo: { off: 'Not checked', record: 'Record only', require: 'Required' },
  selfie: { off: 'Off', ask: 'Optional', require: 'Required' }
};
const label = (k, v) => (MODE[k] || {})[v] || v || '\u2013';

function accessCard() {
  const s = S();
  return `<form class="card" id="secForm" novalidate><div class="sec-head"><h2>Sign-in and sessions</h2><span class="note">Applies to everyone in this workspace.</span></div>
    <div class="form-grid">
      ${Kit.select('twoFactor', 'Two-step sign-in', [['off', 'Off'], ['admins', 'Administrators only'], ['all', 'Everyone']], s.twoFactor || 'off')}
      ${Kit.input('pwMin', 'Minimum password length', s.pwMin || 8, 'type="number" min="6" max="64"')}
      ${Kit.input('lockAfter', 'Lock after failed attempts', s.lockAfter || 5, 'type="number" min="3" max="20"')}
      ${Kit.input('lockMinutes', 'Lock duration (minutes)', s.lockMinutes || 5, 'type="number" min="1" max="120"')}
      ${Kit.input('idle', 'Sign out after inactivity (minutes, 0 = never)', s.idle == null ? 30 : s.idle, 'type="number" min="0" max="480"')}
      ${Kit.input('maxSession', 'Longest sign-in (hours)', s.maxSession || 12, 'type="number" min="1" max="168"')}
    </div>
    <p class="note" style="margin:0">Idle sign-out ends a session that has been inactive for that long. The longest sign-in ends a session even when it is active, so a stolen browser token cannot live forever.</p>
    <label class="ck" style="margin-top:8px"><input type="checkbox" name="pwComplex"${s.pwComplex ? ' checked' : ''}> Require letters and numbers in passwords</label>
    <h3 style="margin-top:18px">Attendance checks at clock-in</h3>
    <div class="form-grid">
      ${Kit.select('deviceMode', 'Known device', [['off', 'Not checked'], ['record', 'Record only'], ['require', 'Approval required']], s.deviceMode || 'off')}
      ${Kit.select('ipMode', 'Office network', [['off', 'Not checked'], ['record', 'Record only'], ['require', 'Required']], s.ipMode || 'off')}
      ${Kit.select('geo', 'Location', [['off', 'Not checked'], ['record', 'Record only'], ['require', 'Required']], s.geo || 'off')}
      ${Kit.select('selfie', 'Selfie', [['off', 'Off'], ['ask', 'Optional'], ['require', 'Required']], s.selfie || 'off')}
      ${Kit.select('kioskRestrict', 'Kiosk access', [['off', 'Any signed-in device'], ['ip', 'Office network only'], ['device', 'Enrolled kiosk only']], s.kioskRestrict || 'off')}
      ${Kit.input('photoDays', 'Keep selfie photos (days)', s.photoDays || 30, 'type="number" min="1" max="365"')}
    </div>
    ${Kit.textarea('ipAllow', 'Office IP addresses or ranges', (s.ipAllow || []).join('\n'), 'rows="3" placeholder="203.0.113.7 or 203.0.113.0/24"')}
    <p class="note" style="margin:0">One address or range per line. Required when the office network or kiosk restriction is enforced.</p>
    <div class="btnrow" style="margin-top:14px"><button type="submit" class="pri">Save security settings</button><button type="button" class="sec" data-act="go" data-arg="audit">Open audit trail</button></div>
    <p class="note" style="margin:8px 0 0">Two-step sign-in uses an authenticator app. People set it up under My account.</p></form>`;
}

function officesCard() {
  const offices = S().offices || [];
  return `<div class="card"><div class="sec-head"><h2>Office locations</h2><button type="button" class="pri sm" data-act="officeAdd">Add office</button></div>
    <p class="note" style="margin:0 0 8px">Required when location is enforced. Each office has a radius in metres; phones outside it are marked or refused according to the policy above.</p>
    ${Kit.table([
      { h: 'Office', v: o => `<span class="strong">${esc(o.name)}</span>` },
      { h: 'Coordinates', v: o => esc(`${o.lat}, ${o.lng}`) },
      { h: 'Radius', cls: 'n', v: o => esc(`${o.radius} m`) },
      { h: '', v: o => `<button type="button" class="link sm" data-act="officeDel" data-arg="${esc(o.id)}">Remove</button>` }
    ], offices, { empty: 'No office locations yet. Add one before enforcing location.' })}</div>`;
}

function retentionCard() {
  const r = S().retention || {};
  return `<form class="card" id="retForm" novalidate><h2>Retention</h2>
    <p class="note" style="margin:0 0 10px">Old logs are cleaned up by the nightly maintenance job. Attendance records are never deleted by these settings unless a number of years is set.</p>
    <div class="form-grid">
      ${Kit.input('auditDays', 'Keep audit events (days, 0 = forever)', r.auditDays || 0, 'type="number" min="0" max="3650"')}
      ${Kit.input('mailDays', 'Keep email log (days, 0 = forever)', r.mailDays || 0, 'type="number" min="0" max="3650"')}
      ${Kit.input('attendanceYears', 'Keep attendance (years, 0 = forever)', r.attendanceYears || 0, 'type="number" min="0" max="30"')}
    </div>
    <div class="btnrow" style="margin-top:12px"><button type="submit" class="pri">Save retention</button><button type="button" class="sec" data-act="go" data-arg="data">Backups and erasure</button></div></form>
    <div class="card" style="margin-top:16px"><h2>Current posture</h2><div class="kv">
      <dt>Two-step sign-in</dt><dd>${esc(label('twoFactor', S().twoFactor))}</dd>
      <dt>Failed sign-ins</dt><dd>${esc(`Lock after ${S().lockAfter || 5}; unlock after ${S().lockMinutes || 5} minutes`)}</dd>
      <dt>Session timeout</dt><dd>${esc(`Idle ${S().idle ? S().idle + ' minutes' : 'off'}; longest sign-in ${S().maxSession || 12} hours`)}</dd>
      <dt>Device</dt><dd>${esc(label('deviceMode', S().deviceMode))}</dd>
      <dt>Office network</dt><dd>${esc(label('ipMode', S().ipMode))}</dd>
      <dt>Location</dt><dd>${esc(label('geo', S().geo))}</dd>
      <dt>Selfie</dt><dd>${esc(label('selfie', S().selfie))}</dd>
      <dt>Kiosk</dt><dd>${esc(label('kioskRestrict', S().kioskRestrict))}</dd>
      <dt>Offices</dt><dd>${esc(String((S().offices || []).length))}</dd>
    </div></div>`;
}

function render(d) {
  const pane = document.getElementById('p-security');
  if (!pane) return;
  const tabs = [['access', 'Access & checks'], ['offices', 'Offices'], ['retention', 'Retention']];
  if (!tabs.some(t => t[0] === tab)) tab = 'access';
  const body = tab === 'offices' ? officesCard() : tab === 'retention' ? retentionCard() : accessCard();
  pane.innerHTML = `<div class="card" style="padding-bottom:6px"><div class="sec-head"><h2>Security</h2><span class="note">Only full administrators can change these settings.</span></div>${Kit.subtabs(tabs, tab, 'tab')}</div>${body}`;
  bind(pane);
}

function officeDialog() {
  Kit.modal('Add office', `<div class="form-grid">
      ${Kit.input('name', 'Office name', '', 'required maxlength="40"')}
      ${Kit.input('lat', 'Latitude', '', 'required type="number" step="any" min="-90" max="90"')}
      ${Kit.input('lng', 'Longitude', '', 'required type="number" step="any" min="-180" max="180"')}
      ${Kit.input('radius', 'Radius (metres)', 200, 'type="number" min="20" max="5000"')}
    </div><p class="note" style="margin:0">Choose the centre of the office. A radius of 150–300 m works for most buildings.</p>`,
  { onSubmit: v => Kit.send('officeAdd', { name: v.name, lat: v.lat, lng: v.lng, radius: v.radius }) });
}

function bind(pane) {
  if (pane.__b) return;
  pane.__b = true;
  pane.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id === 'secForm') {
      const v = Kit.read(e.target);
      await Kit.act('settings', { patch: {
        twoFactor: v.twoFactor, pwMin: +v.pwMin, pwComplex: !!v.pwComplex, lockAfter: +v.lockAfter, lockMinutes: +v.lockMinutes, idle: +v.idle || 0, maxSession: +v.maxSession || 12,
        deviceMode: v.deviceMode, ipMode: v.ipMode, geo: v.geo, selfie: v.selfie, kioskRestrict: v.kioskRestrict, photoDays: +v.photoDays,
        ipAllow: String(v.ipAllow || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean)
      } });
    }
    if (e.target.id === 'retForm') {
      const v = Kit.read(e.target);
      await Kit.act('settings', { patch: { retention: { auditDays: +v.auditDays, mailDays: +v.mailDays, attendanceYears: +v.attendanceYears } } });
    }
  });
  UI.actions(pane, {
    tab: t => { tab = t; render(D()); },
    go: r => App.go(r),
    officeAdd: () => officeDialog(),
    officeDel: async id => {
      const o = (S().offices || []).find(x => x.id === id); if (!o) return;
      if (await Kit.confirm('Remove office', `Remove ${o.name}? Location checks may stop working for people who work there.`, 'Remove')) Kit.act('officeDel', { id });
    }
  });
}

App.registerRoute('security', { render: d => d && d.auth && render(d) });
