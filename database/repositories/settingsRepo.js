'use strict';

const SCALAR_KEYS = [
  'org', 'logo', 'tz', 'start', 'grace', 'hours', 'defBreak', 'workdays',
  'alertRate', 'lateLimit', 'idle', 'otMin', 'otApproval', 'otRate', 'offDayRate',
  'toil', 'toilExpiry', 'multiPunch', 'halfDayHours', 'minHours', 'lateMarks',
  'corrLimit', 'reqCountsPresent', 'geo', 'selfie', 'photoDays',
  'ipAllow', 'ipMode', 'kioskRestrict', 'deviceMode',
  'leaveL2Days', 'escalateHours', 'maxSession', 'mgrSignoff', 'appUrl',
  'levels', 'rejectReason', 'minBreak', 'maxBreak', 'toilApproval',
  'twoFactor', 'pwMin', 'pwComplex', 'lockMinutes', 'lockAfter',
  'retention', 'smtp', 'sso', 'mail'
];

module.exports = function createSettingsRepo(db) {
  const stmtGetAllApp = db.prepare('SELECT key, value FROM app_settings');
  const stmtHasInit = db.prepare("SELECT 1 FROM app_settings WHERE key = 'initialized' LIMIT 1");
  const stmtUpsertApp = db.prepare(
    'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  );

  const stmtClearCompanies = db.prepare('DELETE FROM companies');
  const stmtInsertCompany = db.prepare('INSERT INTO companies (id, name, sort_order) VALUES (?, ?, ?)');
  const stmtGetCompanies = db.prepare('SELECT id, name FROM companies ORDER BY sort_order, id');

  const stmtClearBranches = db.prepare('DELETE FROM branches');
  const stmtInsertBranch = db.prepare('INSERT INTO branches (id, name, company_id, sort_order) VALUES (?, ?, ?, ?)');
  const stmtGetBranches = db.prepare('SELECT id, name, company_id FROM branches ORDER BY sort_order, id');

  const stmtClearLocations = db.prepare('DELETE FROM locations');
  const stmtInsertLocation = db.prepare(
    'INSERT INTO locations (name, start_time, grace, tz, company_id, branch_id) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const stmtGetLocations = db.prepare('SELECT name, start_time, grace, tz, company_id, branch_id FROM locations ORDER BY name');

  const stmtClearDepts = db.prepare('DELETE FROM departments');
  const stmtInsertDept = db.prepare(
    'INSERT INTO departments (name, head_uid, parent_name, sort_order) VALUES (?, ?, ?, ?)'
  );
  const stmtGetDepts = db.prepare('SELECT name, head_uid, parent_name FROM departments ORDER BY sort_order, name');

  const stmtClearShifts = db.prepare('DELETE FROM shifts');
  const stmtInsertShift = db.prepare(
    'INSERT INTO shifts (id, name, start_time, end_time, grace, hours, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const stmtGetShifts = db.prepare('SELECT id, name, start_time, end_time, grace, hours FROM shifts ORDER BY sort_order, id');

  const stmtClearLeaveTypes = db.prepare('DELETE FROM leave_types');
  const stmtInsertLeaveType = db.prepare(
    'INSERT INTO leave_types (name, days, carry, accrue, paid, toil, notice, max_run, cert_days, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const stmtGetLeaveTypes = db.prepare(
    'SELECT name, days, carry, accrue, paid, toil, notice, max_run, cert_days FROM leave_types ORDER BY sort_order, id'
  );

  const stmtClearOffices = db.prepare('DELETE FROM offices');
  const stmtInsertOffice = db.prepare(
    'INSERT INTO offices (id, name, lat, lng, radius, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const stmtGetOffices = db.prepare('SELECT id, name, lat, lng, radius FROM offices ORDER BY sort_order, id');

  const stmtClearPolicies = db.prepare('DELETE FROM policies');
  const stmtInsertPolicy = db.prepare(
    'INSERT INTO policies (id, name, match_json, set_json, sort_order) VALUES (?, ?, ?, ?, ?)'
  );
  const stmtGetPolicies = db.prepare('SELECT id, name, match_json, set_json FROM policies ORDER BY sort_order, id');

  const stmtClearBlackouts = db.prepare('DELETE FROM blackouts');
  const stmtInsertBlackout = db.prepare(
    'INSERT INTO blackouts (date_from, date_to, reason, types_json, sort_order) VALUES (?, ?, ?, ?, ?)'
  );
  const stmtGetBlackouts = db.prepare('SELECT date_from, date_to, reason, types_json FROM blackouts ORDER BY sort_order, id');

  const stmtClearWebhooks = db.prepare('DELETE FROM webhooks');
  const stmtInsertWebhook = db.prepare(
    'INSERT INTO webhooks (id, url, secret, events_json, active, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const stmtGetWebhooks = db.prepare('SELECT id, url, secret, events_json, active FROM webhooks ORDER BY sort_order, id');

  const stmtClearPayConnectors = db.prepare('DELETE FROM pay_connectors');
  const stmtInsertPayConnector = db.prepare(
    'INSERT INTO pay_connectors (id, name, url, secret, active, note, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const stmtGetPayConnectors = db.prepare(
    'SELECT id, name, url, secret, active, note FROM pay_connectors ORDER BY sort_order, id'
  );

  const stmtClearOnboardTpls = db.prepare('DELETE FROM onboarding_templates');
  const stmtInsertOnboardTpl = db.prepare(
    'INSERT INTO onboarding_templates (id, name, tasks_json, sort_order) VALUES (?, ?, ?, ?)'
  );
  const stmtGetOnboardTpls = db.prepare('SELECT id, name, tasks_json FROM onboarding_templates ORDER BY sort_order, id');

  const stmtGetRoles = db.prepare('SELECT id, name, base, scope, perms_json FROM roles');
  const stmtUpsertRole = db.prepare(
    'INSERT INTO roles (id, name, base, scope, perms_json) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, base = excluded.base, scope = excluded.scope, perms_json = excluded.perms_json'
  );
  const stmtDeleteRole = db.prepare('DELETE FROM roles WHERE id = ?');
  const stmtClearRoles = db.prepare('DELETE FROM roles');

  const stmtGetHolidays = db.prepare('SELECT id, date, name, region, type FROM holidays');
  const stmtUpsertHoliday = db.prepare(
    'INSERT INTO holidays (id, date, name, region, type) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET date = excluded.date, name = excluded.name, region = excluded.region, type = excluded.type'
  );
  const stmtDeleteHoliday = db.prepare('DELETE FROM holidays WHERE id = ?');
  const stmtClearHolidays = db.prepare('DELETE FROM holidays');

  function isInitialized() {
    return !!stmtHasInit.get();
  }

  function saveScalarSettings(settings, version = 4) {
    const now = Date.now();
    stmtUpsertApp.run('initialized', '1', now);
    stmtUpsertApp.run('schema_v', JSON.stringify(version), now);
    for (const k of SCALAR_KEYS) {
      if (k in settings) {
        stmtUpsertApp.run(k, JSON.stringify(settings[k]), now);
      }
    }
  }

  function saveCompanies(list) {
    stmtClearCompanies.run();
    (list || []).forEach((c, i) => stmtInsertCompany.run(c.id, c.name || '', i));
  }

  function saveBranches(list) {
    stmtClearBranches.run();
    (list || []).forEach((b, i) => stmtInsertBranch.run(b.id, b.name || '', b.company || '', i));
  }

  function saveLocations(locs) {
    stmtClearLocations.run();
    Object.entries(locs || {}).forEach(([name, l]) => {
      stmtInsertLocation.run(name, l.start || '', l.grace == null ? null : +l.grace, l.tz || 'UTC', l.company || '', l.branch || '');
    });
  }

  function saveDepartments(depts, deptInfo) {
    stmtClearDepts.run();
    const info = deptInfo || {};
    const seen = new Set();
    (depts || []).forEach((name, i) => {
      if (!name || seen.has(name)) return;
      seen.add(name);
      const d = info[name] || {};
      stmtInsertDept.run(name, d.head || '', d.parent || '', i);
    });
  }

  function saveShifts(list) {
    stmtClearShifts.run();
    (list || []).forEach((s, i) => {
      stmtInsertShift.run(s.id, s.name || '', s.start || '', s.end || '', +s.grace || 0, +s.hours || 8, i);
    });
  }

  function saveLeaveTypes(list) {
    stmtClearLeaveTypes.run();
    (list || []).forEach((t, i) => {
      stmtInsertLeaveType.run(
        t.name,
        t.days === '' || t.days == null ? null : +t.days,
        +t.carry || 0,
        t.accrue ? 1 : 0,
        t.paid === false ? 0 : 1,
        t.toil ? 1 : 0,
        +t.notice || 0,
        +t.maxRun || 0,
        +t.certDays || 0,
        i
      );
    });
  }

  function saveOffices(list) {
    stmtClearOffices.run();
    (list || []).forEach((o, i) => {
      stmtInsertOffice.run(o.id, o.name || '', +o.lat, +o.lng, +o.radius || 200, i);
    });
  }

  function savePolicies(list) {
    stmtClearPolicies.run();
    (list || []).forEach((p, i) => {
      stmtInsertPolicy.run(p.id, p.name || '', JSON.stringify(p.match || {}), JSON.stringify(p.set || {}), i);
    });
  }

  function saveBlackouts(list) {
    stmtClearBlackouts.run();
    (list || []).forEach((b, i) => {
      stmtInsertBlackout.run(b.from, b.to, b.reason || '', JSON.stringify(b.types || []), i);
    });
  }

  function saveWebhooks(list) {
    stmtClearWebhooks.run();
    (list || []).forEach((h, i) => {
      stmtInsertWebhook.run(h.id, h.url || '', h.secret || '', JSON.stringify(h.events || []), h.active === false ? 0 : 1, i);
    });
  }

  function savePayConnectors(list) {
    stmtClearPayConnectors.run();
    (list || []).forEach((c, i) => {
      stmtInsertPayConnector.run(c.id, c.name || '', c.url || '', c.secret || '', c.active === false ? 0 : 1, c.note || '', i);
    });
  }

  function saveOnboardingTemplates(list) {
    stmtClearOnboardTpls.run();
    (list || []).forEach((t, i) => {
      stmtInsertOnboardTpl.run(t.id, t.name || '', JSON.stringify(t.tasks || []), i);
    });
  }

  function saveAllSettings(settings, version = 4) {
    const run = db.transaction(() => {
      saveScalarSettings(settings, version);
      saveCompanies(settings.companies);
      saveBranches(settings.branches);
      saveLocations(settings.locs);
      saveDepartments(settings.depts, settings.deptInfo);
      saveShifts(settings.shifts);
      saveLeaveTypes(settings.leaveTypes);
      saveOffices(settings.offices);
      savePolicies(settings.policies);
      saveBlackouts(settings.blackouts);
      saveWebhooks(settings.webhooks);
      savePayConnectors(settings.payConnectors);
      saveOnboardingTemplates(settings.onboardingTemplates);
    });
    run();
  }

  function loadSettings() {
    const settings = {};
    let v = 4;
    for (const row of stmtGetAllApp.all()) {
      if (row.key === 'initialized') continue;
      if (row.key === 'schema_v') {
        try { v = JSON.parse(row.value); } catch (e) { }
        continue;
      }
      try { settings[row.key] = JSON.parse(row.value); } catch (e) { }
    }
    settings.companies = stmtGetCompanies.all().map(r => ({ id: r.id, name: r.name }));
    settings.branches = stmtGetBranches.all().map(r => ({ id: r.id, name: r.name, company: r.company_id }));
    settings.locs = {};
    for (const r of stmtGetLocations.all()) {
      settings.locs[r.name] = { start: r.start_time, grace: r.grace, tz: r.tz, company: r.company_id, branch: r.branch_id };
    }
    const deptRows = stmtGetDepts.all();
    settings.depts = deptRows.map(r => r.name);
    settings.deptInfo = {};
    for (const r of deptRows) {
      if (r.head_uid || r.parent_name) settings.deptInfo[r.name] = { head: r.head_uid, parent: r.parent_name };
    }
    settings.shifts = stmtGetShifts.all().map(r => ({ id: r.id, name: r.name, start: r.start_time, end: r.end_time, grace: r.grace, hours: r.hours }));
    settings.leaveTypes = stmtGetLeaveTypes.all().map(r => {
      const o = { name: r.name, days: r.days, carry: r.carry, accrue: !!r.accrue, paid: !!r.paid };
      if (r.toil) o.toil = true;
      if (r.notice) o.notice = r.notice;
      if (r.max_run) o.maxRun = r.max_run;
      if (r.cert_days) o.certDays = r.cert_days;
      return o;
    });
    settings.offices = stmtGetOffices.all().map(r => ({ id: r.id, name: r.name, lat: r.lat, lng: r.lng, radius: r.radius }));
    settings.policies = stmtGetPolicies.all().map(r => ({ id: r.id, name: r.name, match: JSON.parse(r.match_json), set: JSON.parse(r.set_json) }));
    settings.blackouts = stmtGetBlackouts.all().map(r => ({ from: r.date_from, to: r.date_to, reason: r.reason, types: JSON.parse(r.types_json) }));
    settings.webhooks = stmtGetWebhooks.all().map(r => ({ id: r.id, url: r.url, secret: r.secret, events: JSON.parse(r.events_json), active: !!r.active }));
    settings.payConnectors = stmtGetPayConnectors.all().map(r => ({ id: r.id, name: r.name, url: r.url, secret: r.secret, active: !!r.active, note: r.note }));
    settings.onboardingTemplates = stmtGetOnboardTpls.all().map(r => ({ id: r.id, name: r.name, tasks: JSON.parse(r.tasks_json) }));
    return { v, settings };
  }

  function upsertRole(r) {
    stmtUpsertRole.run(r.id, r.name, r.base, r.scope, JSON.stringify(r.perms || []));
  }
  function deleteRole(id) {
    stmtDeleteRole.run(id);
  }
  function replaceAllRoles(rolesMap) {
    stmtClearRoles.run();
    Object.values(rolesMap || {}).forEach(upsertRole);
  }
  function loadRoles() {
    const out = {};
    for (const r of stmtGetRoles.all()) {
      out[r.id] = { id: r.id, name: r.name, base: r.base, scope: r.scope, perms: JSON.parse(r.perms_json) };
    }
    return out;
  }

  function upsertHoliday(h) {
    stmtUpsertHoliday.run(h.id, h.date, h.name, h.region, h.type || 'Company');
  }
  function deleteHoliday(id) {
    stmtDeleteHoliday.run(id);
  }
  function replaceAllHolidays(holMap) {
    stmtClearHolidays.run();
    Object.values(holMap || {}).forEach(upsertHoliday);
  }
  function loadHolidays() {
    const out = {};
    for (const h of stmtGetHolidays.all()) {
      out[h.id] = { id: h.id, date: h.date, name: h.name, region: h.region, type: h.type };
    }
    return out;
  }

  return {
    isInitialized,
    saveScalarSettings,
    saveCompanies,
    saveBranches,
    saveLocations,
    saveDepartments,
    saveShifts,
    saveLeaveTypes,
    saveOffices,
    savePolicies,
    saveBlackouts,
    saveWebhooks,
    savePayConnectors,
    saveOnboardingTemplates,
    saveAllSettings,
    loadSettings,
    upsertRole,
    deleteRole,
    replaceAllRoles,
    loadRoles,
    upsertHoliday,
    deleteHoliday,
    replaceAllHolidays,
    loadHolidays
  };
};
