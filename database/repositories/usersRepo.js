'use strict';
/* MongoDB repository for users, permissions, teams, documents, delegations,
   onboarding tasks, password resets, API keys, and devices. */

module.exports = function createUsersRepo(conn) {
  const sOpt = () => { const s = conn.getActiveSession(); return s ? { session: s } : {}; };
  const col = name => conn.collection(name);

  function toUserDoc(u) {
    const empId = String(u.empId || '').trim();
    const doc = {
      id: u.id,
      username: u.username,
      usernameLower: String(u.username || '').trim().toLowerCase(),
      name: u.name,
      empId,
      empIdLower: empId.toLowerCase(),
      dept: u.dept || '',
      title: u.title || '',
      region: u.region || '',
      shift: u.shift || '',
      role: u.role || 'staff',
      roleId: u.roleId || '',
      manager: u.manager || '',
      email: u.email || '',
      emailLower: String(u.email || '').trim().toLowerCase(),
      phone: u.phone || '',
      emergency: u.emergency || '',
      notes: u.notes || '',
      lang: u.lang || 'en',
      active: u.active !== false,
      created: u.created || Date.now(),
      joinDate: u.joinDate || '',
      exitDate: u.exitDate || '',
      mustChange: !!u.mustChange,
      mustTfa: !!u.mustTfa,
      otEligible: u.otEligible === false ? false : null,
      erased: u.erased || null,
      salt: u.salt || '',
      algo: u.algo || '',
      hash: u.hash || '',
      pwAt: u.pwAt != null ? +u.pwAt : null,
      tfa: u.tfa || null,
      tfaPending: u.tfaPending || null,
      onboardDone: u.onboard ? !!u.onboard.done : null,
      onboardAt: u.onboard && u.onboard.at != null ? +u.onboard.at : null,
      onboardTemplateId: u.onboard && u.onboard.templateId ? u.onboard.templateId : null,
      offboard: u.offboard || null,
      prefs: u.prefs || null,
      employmentType: u.employmentType || '',
      hasCustomPerms: !!u.hasCustomPerms
    };
    return doc;
  }

  async function upsertUser(u) {
    const opts = sOpt();
    const doc = toUserDoc(u);
    await col('users').updateOne({ id: u.id }, { $set: doc }, { upsert: true, ...opts });

    // Sync normalized child collections (documents, onboarding tasks, custom permissions, delegation)
    await col('user_documents').deleteMany({ uid: u.id }, opts);
    if (Array.isArray(u.docs) && u.docs.length) {
      await col('user_documents').insertMany(u.docs.map((d, i) => ({
        uid: u.id, name: d.name || '', url: d.url || '', file_path: d.filePath || '',
        by_uid: d.by || '', at: d.at != null ? +d.at : null, sort_order: i
      })), opts);
    }

    await col('user_onboarding_tasks').deleteMany({ uid: u.id }, opts);
    if (u.onboard && Array.isArray(u.onboard.tasks) && u.onboard.tasks.length) {
      await col('user_onboarding_tasks').insertMany(u.onboard.tasks.map((t, i) => ({
        id: t.id, uid: u.id, label: t.label || '', done: !!t.done,
        at: t.at != null ? +t.at : null, by_uid: t.by || '', sort_order: i
      })), opts);
    }

    await col('user_role_permissions').deleteMany({ uid: u.id }, opts);
    if (u.hasCustomPerms && Array.isArray(u.customPerms) && u.customPerms.length) {
      const grantedBy = u.customPermsBy || '', at = u.customPermsAt || Date.now();
      await col('user_role_permissions').insertMany(
        [...new Set(u.customPerms.filter(Boolean))].map(perm => ({ uid: u.id, perm, granted_by: grantedBy, created_at: at })),
        opts
      );
    }

    if (u.delegate && u.delegate.to && u.delegate.from && u.delegate.until) {
      await col('delegations').updateOne(
        { uid: u.id },
        { $set: { uid: u.id, to_uid: u.delegate.to, date_from: u.delegate.from, date_until: u.delegate.until } },
        { upsert: true, ...opts }
      );
    } else {
      await col('delegations').deleteOne({ uid: u.id }, opts);
    }
  }

  async function replaceAllUsers(usersMap) {
    const opts = sOpt();
    await Promise.all([
      col('delegations').deleteMany({}, opts),
      col('user_onboarding_tasks').deleteMany({}, opts),
      col('user_documents').deleteMany({}, opts),
      col('user_role_permissions').deleteMany({}, opts),
      col('users').deleteMany({}, opts)
    ]);
    const list = Object.values(usersMap || {}).filter(Boolean);
    for (const u of list) {
      await upsertUser(u);
    }
  }

  async function loadUsers() {
    const opts = sOpt();
    const [rows, docsRows, taskRows, permRows, delRows] = await Promise.all([
      col('users').find({}, opts).toArray(),
      col('user_documents').find({}, opts).sort({ uid: 1, sort_order: 1 }).toArray(),
      col('user_onboarding_tasks').find({}, opts).sort({ uid: 1, sort_order: 1 }).toArray(),
      col('user_role_permissions').find({}, opts).toArray(),
      col('delegations').find({}, opts).toArray()
    ]);

    const docsBy = {}, tasksBy = {}, permsBy = {}, delBy = {};
    for (const d of docsRows) {
      const o = { name: d.name, url: d.url };
      if (d.file_path) o.filePath = d.file_path;
      if (d.by_uid) o.by = d.by_uid;
      if (d.at != null) o.at = d.at;
      (docsBy[d.uid] = docsBy[d.uid] || []).push(o);
    }
    for (const t of taskRows) {
      const o = { id: t.id, label: t.label, done: !!t.done };
      if (t.at != null) o.at = t.at;
      if (t.by_uid) o.by = t.by_uid;
      (tasksBy[t.uid] = tasksBy[t.uid] || []).push(o);
    }
    for (const p of permRows) {
      (permsBy[p.uid] = permsBy[p.uid] || { perms: [], by: p.granted_by || '', at: p.created_at || 0 }).perms.push(p.perm);
    }
    for (const dl of delRows) {
      delBy[dl.uid] = { to: dl.to_uid, from: dl.date_from, until: dl.date_until };
    }

    const out = {};
    for (const r of rows) {
      const u = {
        id: r.id, username: r.username, name: r.name, empId: r.empId || '',
        dept: r.dept || '', title: r.title || '', region: r.region || '', shift: r.shift || '',
        role: r.role || 'staff', manager: r.manager || '', email: r.email || '',
        phone: r.phone || '', emergency: r.emergency || '', notes: r.notes || '',
        lang: r.lang || 'en', active: r.active !== false, created: r.created,
        joinDate: r.joinDate || '', salt: r.salt || '', algo: r.algo || '', hash: r.hash || ''
      };
      if (r.roleId) u.roleId = r.roleId;
      if (r.exitDate) u.exitDate = r.exitDate;
      if (r.mustChange) u.mustChange = true;
      if (r.mustTfa) u.mustTfa = true;
      if (r.otEligible === false) u.otEligible = false;
      if (r.erased) u.erased = r.erased;
      if (r.pwAt != null) u.pwAt = r.pwAt;
      if (r.tfa) u.tfa = r.tfa;
      if (r.tfaPending) u.tfaPending = r.tfaPending;
      if (r.onboardDone !== null && r.onboardDone !== undefined || (tasksBy[r.id] && tasksBy[r.id].length)) {
        u.onboard = { done: !!r.onboardDone, at: r.onboardAt || r.created };
        if (r.onboardTemplateId) u.onboard.templateId = r.onboardTemplateId;
        if (tasksBy[r.id]) u.onboard.tasks = tasksBy[r.id];
      }
      if (r.offboard) u.offboard = r.offboard;
      if (r.prefs) u.prefs = r.prefs;
      if (r.employmentType) u.employmentType = r.employmentType;
      if (r.hasCustomPerms) {
        const pm = permsBy[r.id];
        u.hasCustomPerms = true;
        u.customPerms = pm ? pm.perms : [];
        if (pm && pm.by) u.customPermsBy = pm.by;
        if (pm && pm.at) u.customPermsAt = pm.at;
      }
      if (docsBy[r.id]) u.docs = docsBy[r.id];
      if (delBy[r.id]) u.delegate = delBy[r.id];
      out[r.id] = u;
    }
    return out;
  }

  async function countUsers() {
    return col('users').countDocuments({}, sOpt());
  }

  async function upsertTeam(t) {
    const opts = sOpt();
    await col('manager_teams').deleteMany({ manager_uid: t.managerUid, id: { $ne: t.id } }, opts);
    await col('manager_teams').updateOne(
      { id: t.id },
      { $set: { id: t.id, manager_uid: t.managerUid, name: t.name || '', dept: t.dept || '', created_by: t.createdBy || '', created_at: t.createdAt || Date.now(), updated_at: t.updatedAt || Date.now() } },
      { upsert: true, ...opts }
    );
    await col('manager_team_members').deleteMany({ team_id: t.id }, opts);
    const members = [...new Set((t.members || []).filter(Boolean))];
    if (members.length) {
      const now = Date.now();
      await col('manager_team_members').insertMany(members.map(eid => ({ team_id: t.id, employee_uid: eid, added_at: now })), opts);
    }
  }

  async function deleteTeam(teamId) {
    const opts = sOpt();
    await col('manager_team_members').deleteMany({ team_id: teamId }, opts);
    await col('manager_teams').deleteOne({ id: teamId }, opts);
  }

  async function deleteTeamByManager(managerUid) {
    const opts = sOpt();
    const existing = await col('manager_teams').find({ manager_uid: managerUid }, opts).toArray();
    for (const t of existing) {
      await col('manager_team_members').deleteMany({ team_id: t.id }, opts);
    }
    await col('manager_teams').deleteMany({ manager_uid: managerUid }, opts);
  }

  async function removeMemberFromTeams(employeeUid) {
    await col('manager_team_members').deleteMany({ employee_uid: employeeUid }, sOpt());
  }

  async function replaceAllTeams(teamsMap, validUserIds) {
    const opts = sOpt();
    await col('manager_team_members').deleteMany({}, opts);
    await col('manager_teams').deleteMany({}, opts);
    for (const t of Object.values(teamsMap || {})) {
      if (!t || !t.id || !t.managerUid) continue;
      if (validUserIds && !validUserIds.has(t.managerUid)) continue;
      const members = (t.members || []).filter(id => !validUserIds || validUserIds.has(id));
      await upsertTeam({ ...t, members });
    }
  }

  async function loadTeams() {
    const opts = sOpt();
    const [teams, mems] = await Promise.all([
      col('manager_teams').find({}, opts).toArray(),
      col('manager_team_members').find({}, opts).toArray()
    ]);
    const out = {};
    for (const t of teams) {
      out[t.id] = { id: t.id, managerUid: t.manager_uid, name: t.name || '', dept: t.dept || '', members: [], createdBy: t.created_by || '', createdAt: t.created_at || 0, updatedAt: t.updated_at || 0 };
    }
    for (const m of mems) {
      if (out[m.team_id]) out[m.team_id].members.push(m.employee_uid);
    }
    return out;
  }

  async function upsertReset(tokenHash, r) {
    const exp = +r.exp || (Date.now() + 2 * 3600e3);
    await col('password_resets').updateOne(
      { token_hash: tokenHash },
      { $set: { token_hash: tokenHash, uid: r.uid, kind: r.kind || 'reset', exp, expiresAt: new Date(exp) } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteReset(tokenHash) {
    await col('password_resets').deleteOne({ token_hash: tokenHash }, sOpt());
  }
  async function deleteResetsByUser(uid) {
    await col('password_resets').deleteMany({ uid }, sOpt());
  }
  async function pruneResets(now) {
    await col('password_resets').deleteMany({ exp: { $lt: now } }, sOpt());
  }
  async function replaceAllResets(resetsMap, validUserIds) {
    const opts = sOpt();
    await col('password_resets').deleteMany({}, opts);
    const docs = Object.entries(resetsMap || {})
      .filter(([, r]) => r && r.uid && (!validUserIds || validUserIds.has(r.uid)))
      .map(([k, r]) => ({ token_hash: k, uid: r.uid, kind: r.kind || 'reset', exp: +r.exp, expiresAt: new Date(+r.exp) }));
    if (docs.length) await col('password_resets').insertMany(docs, opts);
  }
  async function loadResets() {
    const out = {};
    for (const r of await col('password_resets').find({}, sOpt()).toArray()) {
      out[r.token_hash] = { uid: r.uid, kind: r.kind || 'reset', exp: r.exp };
    }
    return out;
  }

  async function upsertApiKey(k) {
    await col('api_keys').updateOne(
      { id: k.id },
      { $set: { id: k.id, name: k.name, hash: k.hash, prefix: k.prefix, created: k.created || Date.now(), by_uid: k.by || '', last_used: +k.last || 0 } },
      { upsert: true, ...sOpt() }
    );
  }
  async function touchApiKey(id, last) {
    await col('api_keys').updateOne({ id }, { $set: { last_used: last } }, sOpt());
  }
  async function deleteApiKey(id) {
    await col('api_keys').deleteOne({ id }, sOpt());
  }
  async function replaceAllApiKeys(keysMap) {
    const opts = sOpt();
    await col('api_keys').deleteMany({}, opts);
    const docs = Object.values(keysMap || {}).filter(Boolean).map(k => ({
      id: k.id, name: k.name, hash: k.hash, prefix: k.prefix, created: k.created || Date.now(), by_uid: k.by || '', last_used: +k.last || 0
    }));
    if (docs.length) await col('api_keys').insertMany(docs, opts);
  }
  async function loadApiKeys() {
    const out = {};
    for (const r of await col('api_keys').find({}, sOpt()).toArray()) {
      out[r.id] = { id: r.id, name: r.name, hash: r.hash, prefix: r.prefix, created: r.created, by: r.by_uid || '', last: r.last_used || 0 };
    }
    return out;
  }

  async function upsertDevice(d) {
    await col('devices').updateOne(
      { id: d.id },
      { $set: { id: d.id, dev: d.dev || '', uid: d.uid || null, kind: d.kind, label: d.label || '', hash: d.hash || '', first_seen: d.first || Date.now(), last_seen: d.last || Date.now(), ip: d.ip || '', status: d.status || 'approved' } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteDevice(id) {
    await col('devices').deleteOne({ id }, sOpt());
  }
  async function deleteUserDevices(uid) {
    await col('devices').deleteMany({ uid }, sOpt());
  }
  async function replaceAllDevices(devicesMap, validUserIds) {
    const opts = sOpt();
    await col('devices').deleteMany({}, opts);
    const docs = Object.values(devicesMap || {})
      .filter(d => d && d.id && (!d.uid || !validUserIds || validUserIds.has(d.uid)))
      .map(d => ({ id: d.id, dev: d.dev || '', uid: d.uid || null, kind: d.kind, label: d.label || '', hash: d.hash || '', first_seen: d.first || Date.now(), last_seen: d.last || Date.now(), ip: d.ip || '', status: d.status || 'approved' }));
    if (docs.length) await col('devices').insertMany(docs, opts);
  }
  async function loadDevices() {
    const out = {};
    for (const r of await col('devices').find({}, sOpt()).toArray()) {
      const d = { id: r.id, kind: r.kind, label: r.label || '', first: r.first_seen, last: r.last_seen, status: r.status || 'approved' };
      if (r.dev) d.dev = r.dev;
      if (r.uid) d.uid = r.uid;
      if (r.hash) d.hash = r.hash;
      if (r.ip) d.ip = r.ip;
      out[r.id] = d;
    }
    return out;
  }

  return {
    upsertUser,
    replaceAllUsers,
    loadUsers,
    countUsers,
    upsertTeam,
    deleteTeam,
    deleteTeamByManager,
    removeMemberFromTeams,
    replaceAllTeams,
    loadTeams,
    upsertReset,
    deleteReset,
    deleteResetsByUser,
    pruneResets,
    replaceAllResets,
    loadResets,
    upsertApiKey,
    touchApiKey,
    deleteApiKey,
    replaceAllApiKeys,
    loadApiKeys,
    upsertDevice,
    deleteDevice,
    deleteUserDevices,
    replaceAllDevices,
    loadDevices
  };
};
