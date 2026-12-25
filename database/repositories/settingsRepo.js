'use strict';
/* MongoDB repository for app_settings and organisation collections. */
const SKIP_SCALAR_KEYS = new Set([
  'companies', 'branches', 'locs', 'depts', 'deptInfo', 'shifts',
  'leaveTypes', 'offices', 'policies', 'blackouts', 'webhooks',
  'payConnectors', 'onboardingTemplates'
]);

module.exports = function createSettingsRepo(conn) {
  const sOpt = () => { const s = conn.getActiveSession(); return s ? { session: s } : {}; };
  const col = name => conn.collection(name);

  async function isInitialized() {
    const doc = await col('app_settings').findOne({ key: 'initialized' }, sOpt());
    return !!(doc && doc.value === true);
  }

  async function markSystemInitialized(meta = {}) {
    // Durable unique marker preventing concurrent or repeated first-admin setup across instances.
    await col('app_settings').insertOne({
      key: 'system_initialized',
      value: { initializedAt: Date.now(), ...meta },
      updated_at: Date.now()
    }, sOpt());
  }

  async function isSystemInitialized() {
    const doc = await col('app_settings').findOne({ key: 'system_initialized' }, sOpt());
    return !!doc;
  }

  async function saveScalarSettings(settings, schemaV = 4) {
    const now = Date.now();
    const ops = [
      { updateOne: { filter: { key: 'initialized' }, update: { $set: { value: true, updated_at: now } }, upsert: true } },
      { updateOne: { filter: { key: 'schema_v' }, update: { $set: { value: schemaV, updated_at: now } }, upsert: true } }
    ];
    for (const [k, v] of Object.entries(settings || {})) {
      if (SKIP_SCALAR_KEYS.has(k) || k === 'initialized' || k === 'schema_v' || k === 'system_initialized') continue;
      if (v === undefined) continue;
      ops.push({ updateOne: { filter: { key: k }, update: { $set: { value: v, updated_at: now } }, upsert: true } });
    }
    if (ops.length) await col('app_settings').bulkWrite(ops, { ordered: false, ...sOpt() });
  }

  async function replaceList(name, docs) {
    const c = col(name);
    await c.deleteMany({}, sOpt());
    if (docs.length) await c.insertMany(docs, sOpt());
  }

  async function saveCompanies(list) {
    const docs = (list || []).filter(Boolean).map((x, i) => ({ id: x.id, name: x.name, sort_order: i }));
    await replaceList('companies', docs);
  }

  async function saveBranches(list) {
    const docs = (list || []).filter(Boolean).map((x, i) => ({ id: x.id, name: x.name, company_id: x.company || '', sort_order: i }));
    await replaceList('branches', docs);
  }

  async function saveLocations(locs) {
    const docs = Object.entries(locs || {}).filter(([, l]) => l).map(([name, l]) => ({
      name,
      start_time: l.start || '',
      grace: l.grace === undefined || l.grace === null || l.grace === '' ? null : +l.grace,
      tz: l.tz || 'UTC',
      company_id: l.company || '',
      branch_id: l.branch || ''
    }));
    await replaceList('locations', docs);
  }

  async function saveDepartments(depts, deptInfo = {}) {
    const info = deptInfo || {};
    const docs = (depts || []).filter(Boolean).map((name, i) => ({
      name,
      head_uid: (info[name] && info[name].head) || '',
      parent_name: (info[name] && info[name].parent) || '',
      sort_order: i
    }));
    await replaceList('departments', docs);
  }

  async function saveShifts(list) {
    const docs = (list || []).filter(Boolean).map((s, i) => ({
      id: s.id, name: s.name, start_time: s.start, end_time: s.end,
      grace: +s.grace || 0, hours: +s.hours || 8, sort_order: i
    }));
    await replaceList('shifts', docs);
  }

  async function saveLeaveTypes(list) {
    const docs = (list || []).filter(Boolean).map((t, i) => ({
      name: t.name,
      nameLower: String(t.name || '').trim().toLowerCase(),
      days: t.days === undefined || t.days === null || t.days === '' ? null : +t.days,
      carry: +t.carry || 0,
      accrue: !!t.accrue,
      paid: t.paid !== false,
      toil: !!t.toil,
      notice: +t.notice || 0,
      max_run: +t.maxRun || 0,
      cert_days: +t.certDays || 0,
      sort_order: i
    }));
    await replaceList('leave_types', docs);
  }

  async function saveOffices(list) {
    const docs = (list || []).filter(Boolean).map((o, i) => ({
      id: o.id, name: o.name, lat: +o.lat, lng: +o.lng, radius: +o.radius || 200, sort_order: i
    }));
    await replaceList('offices', docs);
  }

  async function savePolicies(list) {
    const docs = (list || []).filter(Boolean).map((p, i) => ({
      id: p.id, name: p.name, match: p.match || {}, set: p.set || {}, sort_order: i
    }));
    await replaceList('policies', docs);
  }

  async function saveBlackouts(list) {
    const docs = (list || []).filter(Boolean).map((b, i) => ({
      date_from: b.from, date_to: b.to, reason: b.reason || '', types: Array.isArray(b.types) ? b.types : [], sort_order: i
    }));
    await replaceList('blackouts', docs);
  }

  async function saveWebhooks(list) {
    const docs = (list || []).filter(Boolean).map((h, i) => ({
      id: h.id, url: h.url, secret: h.secret || '', events: Array.isArray(h.events) ? h.events : [], active: h.active !== false, sort_order: i
    }));
    await replaceList('webhooks', docs);
  }

  async function savePayConnectors(list) {
    const docs = (list || []).filter(Boolean).map((p, i) => ({
      id: p.id, name: p.name, url: p.url, secret: p.secret || '', active: p.active !== false, note: p.note || '', sort_order: i
    }));
    await replaceList('pay_connectors', docs);
  }

  async function saveOnboardingTemplates(list) {
    const docs = (list || []).filter(Boolean).map((t, i) => ({
      id: t.id, name: t.name, tasks: Array.isArray(t.tasks) ? t.tasks : [], sort_order: i
    }));
    await replaceList('onboarding_templates', docs);
  }

  async function saveAllSettings(settings, schemaV = 4) {
    const s = settings || {};
    await saveScalarSettings(s, schemaV);
    await saveCompanies(s.companies);
    await saveBranches(s.branches);
    await saveLocations(s.locs);
    await saveDepartments(s.depts, s.deptInfo);
    await saveShifts(s.shifts);
    await saveLeaveTypes(s.leaveTypes);
    await saveOffices(s.offices);
    await savePolicies(s.policies);
    await saveBlackouts(s.blackouts);
    await saveWebhooks(s.webhooks);
    await savePayConnectors(s.payConnectors);
    await saveOnboardingTemplates(s.onboardingTemplates);
  }

  async function loadSettings() {
    const opts = sOpt();
    const [
      appRows, companies, branches, locations, depts, shifts,
      leaveTypes, offices, policies, blackouts, webhooks, payConnectors, onboardTpls
    ] = await Promise.all([
      col('app_settings').find({}, opts).toArray(),
      col('companies').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('branches').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('locations').find({}, opts).toArray(),
      col('departments').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('shifts').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('leave_types').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('offices').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('policies').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('blackouts').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('webhooks').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('pay_connectors').find({}, opts).sort({ sort_order: 1 }).toArray(),
      col('onboarding_templates').find({}, opts).sort({ sort_order: 1 }).toArray()
    ]);

    const settings = {};
    let v = 4;
    for (const row of appRows) {
      if (row.key === 'initialized' || row.key === 'system_initialized') continue;
      if (row.key === 'schema_v') { v = +row.value || 4; continue; }
      settings[row.key] = row.value;
    }
    settings.companies = companies.map(r => ({ id: r.id, name: r.name }));
    settings.branches = branches.map(r => ({ id: r.id, name: r.name, company: r.company_id || '' }));
    settings.locs = {};
    for (const r of locations) {
      settings.locs[r.name] = { start: r.start_time || '', grace: r.grace ?? null, tz: r.tz, company: r.company_id || '', branch: r.branch_id || '' };
    }
    settings.depts = depts.map(r => r.name);
    settings.deptInfo = {};
    for (const r of depts) {
      if (r.head_uid || r.parent_name) settings.deptInfo[r.name] = { head: r.head_uid || '', parent: r.parent_name || '' };
    }
    settings.shifts = shifts.map(r => ({ id: r.id, name: r.name, start: r.start_time, end: r.end_time, grace: +r.grace || 0, hours: +r.hours || 8 }));
    settings.leaveTypes = leaveTypes.map(r => {
      const o = { name: r.name, days: r.days ?? null, carry: +r.carry || 0, accrue: !!r.accrue, paid: r.paid !== false };
      if (r.toil) o.toil = true;
      if (r.notice) o.notice = r.notice;
      if (r.max_run) o.maxRun = r.max_run;
      if (r.cert_days) o.certDays = r.cert_days;
      return o;
    });
    settings.offices = offices.map(r => ({ id: r.id, name: r.name, lat: r.lat, lng: r.lng, radius: r.radius }));
    settings.policies = policies.map(r => ({ id: r.id, name: r.name, match: r.match || {}, set: r.set || {} }));
    settings.blackouts = blackouts.map(r => ({ from: r.date_from, to: r.date_to, reason: r.reason || '', types: r.types || [] }));
    settings.webhooks = webhooks.map(r => ({ id: r.id, url: r.url, secret: r.secret || '', events: r.events || [], active: r.active !== false }));
    settings.payConnectors = payConnectors.map(r => ({ id: r.id, name: r.name, url: r.url, secret: r.secret || '', active: r.active !== false, note: r.note || '' }));
    settings.onboardingTemplates = onboardTpls.map(r => ({ id: r.id, name: r.name, tasks: r.tasks || [] }));
    return { v, settings };
  }

  async function upsertRole(r) {
    await col('roles').updateOne(
      { id: r.id },
      { $set: { id: r.id, name: r.name, nameLower: String(r.name || '').trim().toLowerCase(), base: r.base, scope: r.scope, perms: r.perms || [] } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteRole(id) {
    await col('roles').deleteOne({ id }, sOpt());
  }
  async function replaceAllRoles(rolesMap) {
    const docs = Object.values(rolesMap || {}).filter(Boolean).map(r => ({
      id: r.id, name: r.name, nameLower: String(r.name || '').trim().toLowerCase(), base: r.base, scope: r.scope, perms: r.perms || []
    }));
    await replaceList('roles', docs);
  }
  async function loadRoles() {
    const out = {};
    for (const r of await col('roles').find({}, sOpt()).toArray()) {
      out[r.id] = { id: r.id, name: r.name, base: r.base, scope: r.scope, perms: r.perms || [] };
    }
    return out;
  }

  async function upsertHoliday(h) {
    await col('holidays').updateOne(
      { id: h.id },
      { $set: { id: h.id, date: h.date, name: h.name, region: h.region, type: h.type || 'Company' } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteHoliday(id) {
    await col('holidays').deleteOne({ id }, sOpt());
  }
  async function replaceAllHolidays(holMap) {
    const docs = Object.values(holMap || {}).filter(Boolean).map(h => ({
      id: h.id, date: h.date, name: h.name, region: h.region, type: h.type || 'Company'
    }));
    await replaceList('holidays', docs);
  }
  async function loadHolidays() {
    const out = {};
    for (const h of await col('holidays').find({}, sOpt()).toArray()) {
      out[h.id] = { id: h.id, date: h.date, name: h.name, region: h.region, type: h.type };
    }
    return out;
  }

  return {
    isInitialized,
    isSystemInitialized,
    markSystemInitialized,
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
