'use strict';
/* Admin actions: people, organisation structure, roles, policies, settings, holidays, integrations, data and health. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { util: CU } = require('../public/core.js');
const { kAdd, esc } = CU;
const { need, isDate, isTime, str, num, uidNew, validTz, isEmail, validIpEntry, publicHttps } = require('./util');

module.exports = function (X) {
  const reg = X.reg, A = X.auth, C = X.C, D = () => X.D, S = () => X.D.settings;
  const BASES = ['staff', 'manager', 'hr', 'admin'], SCOPES = ['self', 'team', 'company', 'all'], EMP_TYPES = ['', 'Full-time', 'Part-time', 'Contract'];
  const userRx = /^[A-Za-z0-9._-]{2,30}$/;
  const tempPw = () => crypto.randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 12) + 'a1';
  const locNames = () => Object.keys(S().locs);
  const isFull = uid => X.permsOf(uid).has('*');
  async function invite(u, hours = 72) {
    if (!X.on('welcome') || !X.emailOf(u.id) || !X.mailReady()) return false;
    const t = await A.makeReset(u.id, hours, 'invite'), url = X.link('reset=' + t);
    const m = X.welcomeEmail(u, url, hours);
    await X.sendMail(X.emailOf(u.id), m.subject, m.html, m.opts);
    return true;
  }

  // ---------- people
  const findByEmpId = (empId, excludeUid = '') => {
    const k = String(empId || '').trim().toLowerCase();
    if (!k) return null;
    return Object.values(D().users).find(x => x.id !== excludeUid && String(x.empId || '').trim().toLowerCase() === k) || null;
  };
  function cleanCustomPerms(p, role, rid, actor) {
    if (p.customPerms === undefined) return null;
    need(!rid, 'Permission checkboxes cannot be combined with a named custom role.');
    need(Array.isArray(p.customPerms), 'Invalid permissions list.');
    need(role !== 'hr' || isFull(actor), 'Only an administrator can configure HR permissions.');
    need(role !== 'admin' || isFull(actor), 'Only a full admin can configure admin permissions.');
    const clean = [];
    for (const raw of p.customPerms) {
      const k = typeof raw === 'string' ? raw.trim() : '';
      need(k && k !== '*' && X.PERMS[k], 'Unknown permission: ' + k);
      if (!clean.includes(k)) clean.push(k);
    }
    need(isFull(actor) || clean.every(k => X.has(actor, k)), 'You cannot grant permissions you do not hold.');
    return clean;
  }
  function cleanTeamInput(p, role, mgrUid, actor) {
    if (role !== 'manager') return null;
    if (p.teamName === undefined && p.teamDept === undefined && p.teamMembers === undefined) return null;
    const name = str(p.teamName, 80);
    const dept = str(p.teamDept, 40);
    const members = [];
    if (p.teamMembers !== undefined) {
      need(Array.isArray(p.teamMembers), 'Invalid team members list.');
      for (const rawId of p.teamMembers) {
        const id = String(rawId || '');
        if (!id || members.includes(id)) continue;
        const tu = D().users[id];
        need(tu && !tu.erased && tu.active !== false && id !== mgrUid, 'Every assigned team member must be an existing active employee.');
        need(X.scopeOf(actor) !== 'company' || X.companyOf(actor) === ((S().locs[tu.region] || {}).company || ''), 'You can only assign team members from your company.');
        members.push(id);
      }
    }
    return { name, dept, members };
  }
  function makeUser(p, actor) {
    const un = str(p.username, 30); need(userRx.test(un), 'Username: 2–30 letters, numbers, dot, dash or underscore.'); need(!A.findUser(un), 'That username is taken.'); need(str(p.name, 60), 'Enter a name.');
    const empId = str(p.empId, 20); need(!empId || !findByEmpId(empId), 'That employee ID is already in use.');
    need(!p.email || isEmail(str(p.email, 80)), 'That email address is not valid.'); need(locNames().includes(p.region), 'Pick one of your locations (Admin → Organisation).');
    const rid = p.roleId && D().roles[p.roleId] ? p.roleId : ''; let role = rid ? D().roles[rid].base : BASES.includes(p.role) ? p.role : 'staff';
    need(role !== 'admin' || isFull(actor), 'Only a full admin can create admins.'); need(!rid || isFull(actor) || D().roles[rid].perms.every(x => X.permsOf(actor).has(x)), 'You cannot assign a role with more rights than yours.');
    need(X.scopeOf(actor) !== 'company' || X.companyOf(actor) === ((S().locs[p.region] || {}).company || ''), 'You can only add people at your company\'s locations.');
    const empType = p.employmentType === undefined ? '' : str(p.employmentType, 30);
    need(EMP_TYPES.includes(empType), 'Pick a valid employment type (Full-time, Part-time, or Contract).');
    const customPerms = cleanCustomPerms(p, role, rid, actor);
    const u = { id: uidNew('u'), name: str(p.name, 60), username: un, empId, joinDate: isDate(p.joinDate) ? p.joinDate : C.todayOf(), dept: str(p.dept, 40), title: str(p.title, 60), region: p.region, shift: C.shiftById(p.shift) ? p.shift : '', role, roleId: rid,
      manager: D().users[p.manager] ? p.manager : '', email: str(p.email, 80), active: true, created: Date.now(), mustChange: true };
    if (empType) u.employmentType = empType;
    if (customPerms !== null) { u.hasCustomPerms = true; u.customPerms = customPerms; u.customPermsBy = actor; u.customPermsAt = u.created; }
    if (p.otEligible === false) u.otEligible = false;
    return u;
  }
  reg('addUser', 'people.add', async c => {
    const p = c.p, u = makeUser(p, c.uid);
    const teamSpec = cleanTeamInput(p, u.role, u.id, c.uid);
    let temp = p.password; if (temp) { const e = A.pwCheck(temp); need(!e, e); } else { need(u.email, 'Enter a temporary password, or an email address so we can send an invite.'); temp = tempPw(); }
    await A.setPw(u, temp);
    await X.tx(async () => {
      D().users[u.id] = u;
      await X.repos.users.upsertUser(u);
      if (teamSpec) {
        const now = u.created || Date.now();
        const team = { id: uidNew('tm'), managerUid: u.id, name: teamSpec.name || (u.name + ' team'), dept: teamSpec.dept || u.dept || '', members: teamSpec.members, createdBy: c.uid, createdAt: now, updatedAt: now };
        (D().teams = D().teams || {})[team.id] = team;
        await X.repos.users.upsertTeam(team);
      }
      if (u.manager) {
        const mgrTeam = X.teamByManager(u.manager);
        if (mgrTeam && !mgrTeam.members.includes(u.id)) {
          mgrTeam.members = [...mgrTeam.members, u.id];
          mgrTeam.updatedAt = Date.now();
          await X.repos.users.upsertTeam(mgrTeam);
        }
      }
      await X.audit(c.uid, 'Person added', `${u.name} (${u.role}${u.hasCustomPerms ? ', custom permissions' : ''})`);
    });
    await X.notify(u.id, { kind: 'info', title: `Welcome to ${S().org || 'Attendance'}`, body: `Your account (${u.username}) is ready. Review your schedule and contact details.` });
    const sent = await invite(u);
    X.emit('user.added', { id: u.id, name: u.name });
    return { msg: sent ? `Added ${u.name}. A welcome email with a link to set their password was sent.` : p.password ? `Added ${u.name}. They sign in as "${u.username}" with the temporary password.` : `Added ${u.name}. Email is not set up, so give them this temporary password: ${temp}`, data: sent ? undefined : temp };
  });
  reg('updUser', 'people.edit', async c => {
    const p = c.p, u = D().users[p.id]; need(u, 'Not found.'); need(X.canManage(c.uid, u.id), 'That person is outside your scope.'); need(u.role !== 'admin' || isFull(c.uid), 'Only a full admin can change an admin.');
    const rid = p.roleId !== undefined ? (p.roleId && D().roles[p.roleId] ? p.roleId : '') : u.roleId || '', role = rid ? D().roles[rid].base : BASES.includes(p.role) ? p.role : u.role;
    let active;
    if (p.active === undefined) active = u.active !== false;
    else { need(typeof p.active === 'boolean', 'Active status must be true or false.'); active = p.active; }
    need(role !== 'admin' || isFull(c.uid), 'Only a full admin can make someone an admin.'); need(!rid || isFull(c.uid) || D().roles[rid].perms.every(x => X.permsOf(c.uid).has(x)), 'You cannot assign a role with more rights than yours.');
    need(!(u.role === 'admin' && (role !== 'admin' || !active) && !Object.values(D().users).some(x => x.role === 'admin' && x.active !== false && x.id !== u.id)), 'Keep at least one active admin.'); need(p.manager !== u.id, 'Someone cannot report to themselves.');
    const region = p.region === undefined ? u.region : p.region; need(locNames().includes(region), 'Unknown location.'); const before = `${u.role}/${u.active !== false ? 'active' : 'inactive'}`;
    let exit = p.exitDate === undefined ? u.exitDate || '' : p.exitDate; need(!exit || isDate(exit), 'Pick a valid last working day.');
    let act = active; if (exit && exit < C.todayOf(u.id)) act = false; if (act && exit && exit < C.todayOf(u.id)) exit = '';
    const empType = p.employmentType === undefined ? (u.employmentType || '') : str(p.employmentType, 30);
    need(EMP_TYPES.includes(empType), 'Pick a valid employment type (Full-time, Part-time, or Contract).');
    const customPerms = p.customPerms === undefined ? null : cleanCustomPerms(p, role, rid, c.uid);
    const teamSpec = cleanTeamInput(p, role, u.id, c.uid);
    const prevMgr = u.manager || '';
    const nextMgr = p.manager === undefined ? prevMgr : (D().users[p.manager] ? p.manager : '');
    await X.tx(async () => {
      Object.assign(u, { dept: str(p.dept ?? u.dept, 40), region, shift: p.shift === undefined ? u.shift : (C.shiftById(p.shift) ? p.shift : ''), role, roleId: rid, manager: nextMgr, active: act });
      if (empType) u.employmentType = empType; else delete u.employmentType;
      if (rid || p.resetCustomPerms) { delete u.hasCustomPerms; delete u.customPerms; delete u.customPermsBy; delete u.customPermsAt; }
      else if (customPerms !== null) { u.hasCustomPerms = true; u.customPerms = customPerms; u.customPermsBy = c.uid; u.customPermsAt = Date.now(); }
      if (exit) u.exitDate = exit; else delete u.exitDate; if (!rid) delete u.roleId;
      if (p.otEligible === false) u.otEligible = false; else if (p.otEligible === true) delete u.otEligible;
      await X.repos.users.upsertUser(u);
      if (role === 'manager' && teamSpec) {
        const curT = X.teamByManager(u.id);
        const now = Date.now();
        const team = curT
          ? { ...curT, name: teamSpec.name || curT.name, dept: teamSpec.dept, members: p.teamMembers !== undefined ? teamSpec.members : curT.members, updatedAt: now }
          : { id: uidNew('tm'), managerUid: u.id, name: teamSpec.name || (u.name + ' team'), dept: teamSpec.dept || u.dept || '', members: teamSpec.members, createdBy: c.uid, createdAt: now, updatedAt: now };
        (D().teams = D().teams || {})[team.id] = team;
        await X.repos.users.upsertTeam(team);
      } else if (role !== 'manager') {
        const oldT = X.teamByManager(u.id);
        if (oldT) { delete D().teams[oldT.id]; await X.repos.users.deleteTeamByManager(u.id); }
      }
      if (prevMgr !== nextMgr) {
        if (prevMgr) {
          const oldMgrT = X.teamByManager(prevMgr);
          if (oldMgrT && oldMgrT.members.includes(u.id)) {
            oldMgrT.members = oldMgrT.members.filter(x => x !== u.id);
            oldMgrT.updatedAt = Date.now();
            await X.repos.users.upsertTeam(oldMgrT);
          }
        }
        if (nextMgr) {
          const newMgrT = X.teamByManager(nextMgr);
          if (newMgrT && !newMgrT.members.includes(u.id)) {
            newMgrT.members = [...newMgrT.members, u.id];
            newMgrT.updatedAt = Date.now();
            await X.repos.users.upsertTeam(newMgrT);
          }
        }
      }
      if (!act && (p.active === false || (exit && exit < C.todayOf(u.id)))) await A.dropSessionsOf(u.id);
      await X.audit(c.uid, 'Person updated', `${u.name}: ${before} → ${role}/${act ? 'active' : 'inactive'}${exit ? ' · last day ' + exit : ''}`);
    });
    return { msg: 'Saved.' };
  });
  reg('resetPw', 'people.edit', async c => {
    const u = D().users[c.p.id]; need(u && X.canManage(c.uid, u.id), 'Not found.'); need(u.role !== 'admin' || isFull(c.uid), 'Only a full admin can reset an admin.');
    if (c.p.email) {
      need(X.emailOf(u.id) && X.mailReady(), 'This person has no email address, or email is not set up.');
      const t = await A.makeReset(u.id, 2), url = X.link('reset=' + t);
      await X.sendMail(X.emailOf(u.id), 'Reset your password', `<p>An admin asked us to let you choose a new password: <a href="${esc(url)}">${esc(url)}</a> (valid for 2 hours).</p><p style="margin:18px 0 0">Regards,<br><b>${esc(X.orgName())}</b></p>`, { kind: 'Password reset' });
      await A.dropSessionsOf(u.id);
      await X.audit(c.uid, 'Password reset link sent', u.name);
      return { msg: 'Reset link emailed.' };
    }
    const pw = tempPw(); await A.setPw(u, pw); u.mustChange = true;
    await X.tx(async () => { await X.repos.users.upsertUser(u); await A.dropSessionsOf(u.id); await X.audit(c.uid, 'Password reset', u.name); });
    return { msg: 'New temporary password: ' + pw, data: pw };
  });
  reg('profile', 'people.edit', async c => {
    const p = c.p, u = D().users[p.id]; need(u && X.canManage(c.uid, u.id), 'Not found.'); const un = str(p.username, 30); need(userRx.test(un), 'Username: 2–30 letters, numbers, dot, dash or underscore.');
    need(!Object.values(D().users).some(x => x.id !== u.id && x.username.toLowerCase() === un.toLowerCase()), 'That username is taken.');
    const empId = str(p.empId, 20); need(!empId || !findByEmpId(empId, u.id), 'That employee ID is already in use.');
    need(!p.email || isEmail(str(p.email, 80)), 'That email address is not valid.');
    await X.tx(async () => {
      Object.assign(u, { name: str(p.name, 60) || u.name, username: un, empId, joinDate: isDate(p.joinDate) ? p.joinDate : '', title: str(p.title, 60), email: str(p.email, 80), phone: str(p.phone, 30), emergency: str(p.emergency, 80), notes: str(p.notes, 1000) });
      await X.repos.users.upsertUser(u); await X.audit(c.uid, 'Profile updated', u.name);
    });
    return { msg: 'Saved.' };
  });
  reg('docAdd', 'docs.manage', async c => { const u = D().users[c.p.id]; need(u && X.canManage(c.uid, u.id), 'Not found.'); const name = str(c.p.name, 60), url = str(c.p.url, 400); need(name, 'Give the document a name.'); need(!url || /^https:\/\//.test(url), 'Links must start with https://'); await X.tx(async () => { (u.docs = u.docs || []).push({ name, url }); await X.repos.users.upsertUser(u); await X.audit(c.uid, 'Document linked', `${u.name}: ${name}`); }); return {}; });
  reg('docDel', 'docs.manage', async c => { const u = D().users[c.p.id]; need(u && X.canManage(c.uid, u.id) && u.docs && u.docs[c.p.i], 'Not found.'); await X.tx(async () => { u.docs.splice(+c.p.i, 1); await X.repos.users.upsertUser(u); }); return {}; });
  reg('usersImport', 'people.add', async c => {
    need(Array.isArray(c.p.rows) && c.p.rows.length && c.p.rows.length <= 500, 'Send between 1 and 500 rows.'); const created = [], skipped = [], pending = [], seenUn = new Set(), seenEmp = new Set();
    for (let i = 0; i < c.p.rows.length; i++) {
      const r = (Array.isArray(c.p.rows[i]) ? c.p.rows[i] : []).map(x => str(x, 80)); if (i === 0 && /name/i.test(r[0]) && /user/i.test(r[1] || '')) continue;
      const [name, username, email, empId, dept, region, role, joinDate, mgr, title] = r;
      try {
        const u = makeUser({ name, username, email, empId, dept, region, role: BASES.includes((role || '').toLowerCase()) ? role.toLowerCase() : 'staff', joinDate, title }, c.uid);
        const unK = u.username.toLowerCase(), empK = String(u.empId || '').trim().toLowerCase();
        need(!seenUn.has(unK), 'That username is taken.');
        need(!empK || !seenEmp.has(empK), 'That employee ID is already in use.');
        seenUn.add(unK); if (empK) seenEmp.add(empK);
        const pw = tempPw(); await A.setPw(u, pw); pending.push([u, mgr]); created.push({ name: u.name, username: u.username, email: u.email, temp: pw, emailed: false });
      }
      catch (e) { if (e instanceof X.U.UserErr) skipped.push(`Row ${i + 1}${username ? ' (' + username + ')' : ''}: ${e.message}`); else throw e; }
    }
    await X.tx(async () => {
      pending.forEach(([u]) => { D().users[u.id] = u; });
      for (const [u, mgr] of pending) {
        if (mgr) { const m = A.findUser(mgr) || pending.map(x => x[0]).find(x => x.username.toLowerCase() === mgr.toLowerCase()); if (m) u.manager = m.id; }
        await X.repos.users.upsertUser(u);
      }
      await X.audit(c.uid, 'People imported', `${created.length} added, ${skipped.length} skipped`);
    });
    for (let i = 0; i < pending.length; i++) {
      if (await invite(pending[i][0])) created[i].emailed = true;
    }
    return { msg: `Added ${created.length}. ${skipped.length ? skipped.length + ' rows were skipped.' : ''}`, data: { created: created.map(x => x.emailed ? { ...x, temp: '' } : x), skipped } };
  });
  reg('erasePerson', 'data.manage', async c => {
    const u = D().users[c.p.id]; need(u, 'Not found.'); need(u.id !== c.uid && !X.soleAdmin(u.id), 'You cannot erase yourself or the last admin.'); need(c.p.confirm === u.username, 'Type their username to confirm.');
    try { fs.rmSync(path.join(X.DIRS.photos, u.id.replace(/[^A-Za-z0-9]/g, '')), { recursive: true, force: true }); } catch (e) { }
    try { if (X.DIRS.docs) fs.rmSync(path.join(X.DIRS.docs, u.id.replace(/[^A-Za-z0-9]/g, '')), { recursive: true, force: true }); } catch (e) { }
    Object.values(D().leaves[u.id] || {}).forEach(l => { if (l.cert) try { fs.unlinkSync(X.certPath(l.id, l.cert.ext)); } catch (e) { } });
    await X.tx(async () => {
      Object.assign(u, { name: 'Erased person', username: 'erased-' + u.id, email: '', phone: '', emergency: '', notes: '', docs: [], empId: '', title: '', hash: '', salt: '', active: false, erased: Date.now() }); delete u.tfa; delete u.delegate;
      const ownTeam = X.teamByManager(u.id);
      if (ownTeam) { delete D().teams[ownTeam.id]; await X.repos.users.deleteTeamByManager(u.id); }
      Object.values(D().teams || {}).forEach(tm => { if (tm && Array.isArray(tm.members)) tm.members = tm.members.filter(id => id !== u.id); });
      await X.repos.users.removeMemberFromTeams(u.id);
      await X.repos.users.upsertUser(u);
      await A.dropSessionsOf(u.id);
      delete D().notes[u.id]; await X.repos.logs.deleteUserNotifications(u.id);
      for (const r of Object.values(D().days[u.id] || {})) { r.geo = null; r.photo = false; r.ip = ''; r.note = ''; await X.repos.attendance.upsertDay(u.id, r.date, r); }
      Object.keys(D().devices).forEach(k => { if (D().devices[k].uid === u.id) delete D().devices[k]; });
      await X.repos.users.deleteUserDevices(u.id);
      await X.repos.files.removeByUser(u.id);
      await X.audit(c.uid, 'Person erased', u.id);
    });
    return { msg: 'Personal details were erased. Attendance counts are kept without a name.' };
  });

  // ---------- organisation
  reg('locSave', 'org.manage', async c => {
    const p = c.p, name = str(p.name, 40), old = str(p.oldName, 40); need(name, 'Enter a location name.'); need(validTz(p.tz), 'Pick a valid time zone.'); need(!p.start || isTime(p.start), 'Start time is not valid.');
    const company = p.company ? str(p.company, 40) : ''; need(!company || S().companies.some(x => x.id === company), 'Unknown company.'); need(!(name !== old && S().locs[name]), 'A location with that name already exists.'); need(!old || S().locs[old], 'Location not found.');
    const bid = p.branch ? str(p.branch, 40) : '', br = bid ? (S().branches || []).find(b => b.id === bid) : null; need(!bid || br, 'Unknown branch.'); need(!br || !company || !br.company || br.company === company, 'That branch belongs to another company.');
    const loc = { start: p.start || '', grace: p.grace === '' || p.grace == null ? null : num(p.grace, 0, 120, 10), tz: p.tz, company: company || (br && br.company) || '', branch: bid };
    await X.tx(async () => {
      if (old && old !== name) {
        delete S().locs[old];
        for (const u of Object.values(D().users)) if (u.region === old) { u.region = name; await X.repos.users.upsertUser(u); }
        for (const h of Object.values(D().holidays)) if (h.region === old) { h.region = name; await X.repos.settings.upsertHoliday(h); }
        for (const o of Object.values(D().openShifts)) if (o.region === old) { o.region = name; await X.repos.attendance.upsertOpenShift(o); }
      }
      S().locs[name] = loc;
      await X.repos.settings.saveLocations(S().locs);
      await X.audit(c.uid, 'Location saved', `${name} ${p.tz}`);
    });
    return { msg: 'Saved.' };
  });
  reg('locDel', 'org.manage', async c => {
    const n = str(c.p.name, 40); need(S().locs[n], 'Not found.'); need(!Object.values(D().users).some(u => u.region === n), 'People are still assigned to that location.'); need(locNames().length > 1, 'Keep at least one location.');
    await X.tx(async () => {
      for (const h of Object.values(D().holidays)) if (h.region === n) { delete D().holidays[h.id]; await X.repos.settings.deleteHoliday(h.id); }
      delete S().locs[n]; await X.repos.settings.saveLocations(S().locs); await X.audit(c.uid, 'Location removed', n);
    });
    return {};
  });
  reg('companySave', 'org.manage', async c => {
    const name = str(c.p.name, 60); need(name, 'Enter a company name.'); const L = S().companies; if (c.p.id) { const x = L.find(y => y.id === c.p.id); need(x, 'Not found.'); x.name = name; } else { need(L.length < 50, 'Too many companies.'); L.push({ id: uidNew('Y'), name }); }
    await X.tx(async () => { await X.repos.settings.saveCompanies(L); await X.audit(c.uid, 'Company saved', name); }); return { msg: 'Saved.' };
  });
  reg('companyDel', 'org.manage', async c => { need(!Object.values(S().locs).some(l => l.company === c.p.id), 'Locations still belong to that company.'); need(!(S().branches || []).some(b => b.company === c.p.id), 'Branches still belong to that company.'); await X.tx(async () => { S().companies = S().companies.filter(x => x.id !== c.p.id); await X.repos.settings.saveCompanies(S().companies); }); return {}; });
  reg('branchSave', 'org.manage', async c => {
    const p = c.p, name = str(p.name, 60); need(name, 'Enter a branch name.'); const company = p.company ? str(p.company, 40) : ''; need(!company || S().companies.some(x => x.id === company), 'Unknown company.');
    const L = S().branches || [];
    if (p.id) { const b = L.find(x => x.id === p.id); need(b, 'Branch not found.'); need(!L.some(x => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase()), 'A branch with that name exists.'); }
    else { need(L.length < 100, 'Too many branches.'); need(!L.some(x => x.name.toLowerCase() === name.toLowerCase()), 'A branch with that name exists.'); }
    await X.tx(async () => {
      const list = (S().branches = S().branches || []);
      if (p.id) Object.assign(list.find(x => x.id === p.id), { name, company });
      else list.push({ id: uidNew('B'), name, company });
      await X.repos.settings.saveBranches(list); await X.audit(c.uid, 'Branch saved', name);
    });
    return { msg: 'Saved.' };
  });
  reg('branchDel', 'org.manage', async c => { need((S().branches || []).some(b => b.id === c.p.id), 'Not found.'); need(!Object.values(S().locs).some(l => l.branch === c.p.id), 'Locations still belong to that branch. Move them first.'); await X.tx(async () => { S().branches = S().branches.filter(b => b.id !== c.p.id); await X.repos.settings.saveBranches(S().branches); await X.audit(c.uid, 'Branch removed', c.p.id); }); return {}; });
  reg('roleSave', 'roles.manage', async c => {
    const p = c.p, name = str(p.name, 40); need(name, 'Enter a role name.'); need(BASES.includes(p.base), 'Pick the screen layout (staff, manager, HR or admin).'); need(SCOPES.includes(p.scope), 'Pick a scope.');
    const perms = [...new Set((Array.isArray(p.perms) ? p.perms : []).filter(x => X.PERMS[x]))]; need(isFull(c.uid) || perms.every(x => X.permsOf(c.uid).has(x)), 'You cannot give rights you do not hold.');
    need(!Object.values(D().roles).some(r => r.id !== p.id && r.name.toLowerCase() === name.toLowerCase()), 'A role with that name exists.'); const id = p.id && D().roles[p.id] ? p.id : uidNew('role');
    await X.tx(async () => {
      D().roles[id] = { id, name, base: p.base, scope: p.scope, perms };
      await X.repos.settings.upsertRole(D().roles[id]);
      for (const u of Object.values(D().users)) if (u.roleId === id) { u.role = p.base; await X.repos.users.upsertUser(u); }
      await X.audit(c.uid, 'Role saved', `${name}: ${perms.length} rights, scope ${p.scope}`);
    });
    return { msg: 'Saved.' };
  });
  reg('roleDel', 'roles.manage', async c => { need(D().roles[c.p.id], 'Not found.'); need(!Object.values(D().users).some(u => u.roleId === c.p.id), 'People still have that role.'); await X.tx(async () => { delete D().roles[c.p.id]; await X.repos.settings.deleteRole(c.p.id); }); return {}; });
  reg('policySave', 'settings.manage', async c => {
    need(Array.isArray(c.p.list) && c.p.list.length <= 50, 'Bad list.'); const out = c.p.list.map((x, i) => {
      const m = x.match || {}, s = x.set || {}, match = {}, set = {}; if (m.dept) match.dept = str(m.dept, 40); if (m.region) { need(S().locs[m.region], 'Unknown location in a policy.'); match.region = m.region; } if (m.role) { need(BASES.includes(m.role), 'Bad role in a policy.'); match.role = m.role; } if (m.uid) { need(D().users[m.uid], 'Unknown person in a policy.'); match.uid = m.uid; }
      need(Object.keys(match).length, 'Each policy needs at least one condition (department, location, role or person).');
      if (s.start) { need(isTime(s.start), 'Policy start time is not valid.'); set.start = s.start; } if (s.grace !== undefined && s.grace !== '' && s.grace !== null) set.grace = num(s.grace, 0, 120, 10); if (s.hours) set.hours = num(s.hours, 1, 14, 8); if (s.defBreak !== undefined && s.defBreak !== '' && s.defBreak !== null) set.defBreak = num(s.defBreak, 0, 240, 60);
      if (Array.isArray(s.workdays) && s.workdays.length) set.workdays = [...new Set(s.workdays.map(Number).filter(d => d >= 0 && d <= 6))]; if (s.otMin !== undefined && s.otMin !== '' && s.otMin !== null) set.otMin = num(s.otMin, 0, 240, 30); if (s.otRate) set.otRate = num(s.otRate, 1, 5, 1); if (s.otEligible === true || s.otEligible === false) set.otEligible = s.otEligible;
      if (s.halfDayHours !== undefined && s.halfDayHours !== '' && s.halfDayHours !== null) set.halfDayHours = num(s.halfDayHours, 0, 14, 0); if (s.minHours !== undefined && s.minHours !== '' && s.minHours !== null) set.minHours = num(s.minHours, 0, 14, 0); if (s.lateMarks !== undefined && s.lateMarks !== '' && s.lateMarks !== null) set.lateMarks = num(s.lateMarks, 0, 31, 0);
      need(Object.keys(set).length, 'Each policy needs at least one rule to change.'); return { id: x.id || uidNew('P'), name: str(x.name, 60) || 'Policy ' + (i + 1), match, set };
    });
    await X.tx(async () => { S().policies = out; await X.repos.settings.savePolicies(out); await X.audit(c.uid, 'Policies saved', out.map(x => x.name).join(', ')); }); return { msg: 'Saved.' };
  });
  reg('blackoutSave', 'settings.manage', async c => {
    need(Array.isArray(c.p.list) && c.p.list.length <= 100, 'Bad list.');
    const next = c.p.list.map(b => { need(isDate(b.from) && isDate(b.to) && b.to >= b.from, 'Each blackout needs valid dates.'); return { from: b.from, to: b.to, reason: str(b.reason, 80), types: (Array.isArray(b.types) ? b.types : []).map(t => str(t, 40)).filter(t => C.ltypes().some(l => l.name === t)) }; });
    await X.tx(async () => { S().blackouts = next; await X.repos.settings.saveBlackouts(S().blackouts); await X.audit(c.uid, 'Blackout dates saved', S().blackouts.length + ' periods'); }); return { msg: 'Saved.' };
  });

  // ---------- settings
  reg('settings', 'settings.manage', async c => { const snap = structuredClone(S()); try { return await settingsApply(c); } catch (e) { Object.keys(S()).forEach(k => delete S()[k]); Object.assign(S(), snap); throw e; } });
  const settingsApply = async c => {
    const x = c.p.patch || {}, n = num, s = S(), bool = k => { if (k in x) s[k] = !!x[k]; }, opt = (k, list) => { if (k in x) { need(list.includes(x[k]), 'Bad option for ' + k + '.'); s[k] = x[k]; } };
    const SEC_KEYS = ['twoFactor', 'pwMin', 'pwComplex', 'lockMinutes', 'lockAfter', 'ipAllow', 'ipMode', 'kioskRestrict', 'deviceMode', 'geo', 'offices', 'selfie', 'photoDays', 'retention', 'idle', 'maxSession'];
    const ORG_KEYS = ['org', 'logo', 'tz', 'locs'];
    need(!SEC_KEYS.some(k => k in x) || X.has(c.uid, 'security.manage'), 'Only an administrator can change security settings.');
    need(!ORG_KEYS.some(k => k in x) || X.has(c.uid, 'org.manage'), 'Only an administrator can change organisation settings.');
    need(!('depts' in x) || X.has(c.uid, 'departments.manage') || X.has(c.uid, 'org.manage'), 'You do not manage departments.');
    if ('org' in x) s.org = str(x.org, 80);
    if ('logo' in x) { need(!x.logo || (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(x.logo) && x.logo.length < 120000), 'Logo must be a small PNG or JPEG.'); s.logo = x.logo || ''; }
    if ('depts' in x) s.depts = (Array.isArray(x.depts) ? x.depts : []).map(d => str(d, 40)).filter(Boolean).slice(0, 60);
    if ('start' in x) { need(isTime(x.start), 'Start time is not valid.'); s.start = x.start; } if ('tz' in x) { need(validTz(x.tz), 'Unknown time zone.'); s.tz = x.tz; }
    if ('grace' in x) s.grace = n(x.grace, 0, 120, 10); if ('hours' in x) s.hours = n(x.hours, 1, 14, 8); if ('defBreak' in x) s.defBreak = n(x.defBreak, 0, 240, 60);
    if ('workdays' in x) { const w = (x.workdays || []).map(Number).filter(d => d >= 0 && d <= 6); need(w.length, 'Pick at least one working day.'); s.workdays = [...new Set(w)]; }
    if ('otMin' in x) s.otMin = n(x.otMin, 0, 240, 30); bool('otApproval'); bool('toil'); bool('multiPunch'); bool('reqCountsPresent'); bool('pwComplex');
    if ('otRate' in x) s.otRate = n(x.otRate, 1, 5, 1); if ('offDayRate' in x) s.offDayRate = n(x.offDayRate, 1, 5, 1); if ('toilExpiry' in x) s.toilExpiry = n(x.toilExpiry, 0, 730, 0);
    if ('halfDayHours' in x) s.halfDayHours = n(x.halfDayHours, 0, 14, 0); if ('minHours' in x) s.minHours = n(x.minHours, 0, 14, 0); if ('lateMarks' in x) s.lateMarks = n(x.lateMarks, 0, 31, 0);
    if ('corrLimit' in x) s.corrLimit = n(x.corrLimit, 0, 31, 0); if ('leaveL2Days' in x) s.leaveL2Days = n(x.leaveL2Days, 0, 365, 0); if ('escalateHours' in x) s.escalateHours = n(x.escalateHours, 0, 720, 0);
    if ('alertRate' in x) s.alertRate = n(x.alertRate, 50, 100, 90); if ('lateLimit' in x) s.lateLimit = n(x.lateLimit, 1, 31, 3); if ('idle' in x) s.idle = n(x.idle, 0, 480, 30); if ('maxSession' in x) s.maxSession = n(x.maxSession, 1, 168, 12);
    if ('pwMin' in x) s.pwMin = n(x.pwMin, 6, 64, 8); if ('lockAfter' in x) s.lockAfter = n(x.lockAfter, 3, 20, 5); if ('lockMinutes' in x) s.lockMinutes = n(x.lockMinutes, 1, 120, 5);
    opt('twoFactor', ['off', 'admins', 'all']); opt('kioskRestrict', ['off', 'ip', 'device']); opt('deviceMode', ['off', 'record', 'require']); opt('ipMode', ['off', 'record', 'require']); opt('geo', ['off', 'record', 'require']); opt('selfie', ['off', 'ask', 'require']);
    if ('ipAllow' in x) { const l = (Array.isArray(x.ipAllow) ? x.ipAllow : String(x.ipAllow || '').split(/[,\s]+/)).map(v => String(v).trim()).filter(Boolean); need(l.length <= 50 && l.every(validIpEntry), 'IP list: use addresses like 203.0.113.7 or ranges like 203.0.113.0/24.'); s.ipAllow = l; }
    need(s.ipMode !== 'require' || s.ipAllow.length, 'Add at least one office IP address before requiring it.'); need(s.kioskRestrict !== 'ip' || s.ipAllow.length, 'Add at least one office IP address before restricting the kiosk to it.'); need(s.geo !== 'require' || (s.offices || []).length, 'Add at least one office first.');
    if ('photoDays' in x) s.photoDays = n(x.photoDays, 1, 365, 30);
    if ('retention' in x) { const r = x.retention || {}; s.retention = { auditDays: n(r.auditDays, 0, 3650, 0), mailDays: n(r.mailDays, 0, 3650, 0), attendanceYears: n(r.attendanceYears, 0, 30, 0) }; }
    if ('locs' in x) Object.keys(x.locs || {}).forEach(r => { if (!s.locs[r]) return; const l = x.locs[r] || {}; need(!l.start || isTime(l.start), 'Location start time is not valid.'); need(!l.tz || validTz(l.tz), 'Unknown time zone for ' + r + '.'); s.locs[r] = { ...s.locs[r], start: l.start || '', grace: l.grace === '' || l.grace == null ? null : n(l.grace, 0, 120, 10), tz: l.tz || s.locs[r].tz }; });
    if ('mail' in x) {
      need(X.has(c.uid, 'mail.manage'), 'You cannot change email settings.'); const m = x.mail || {}, M = s.mail;
      ['newReq', 'decisions', 'lateLimit', 'digest', 'remindStaff', 'missedOut', 'weekly', 'monthly', 'welcome', 'reset', 'escalation'].forEach(k => { if (k in m) M[k] = !!m[k]; });
      ['digestAt', 'missedOutAt', 'weeklyAt'].forEach(k => { if (k in m) { need(isTime(m[k]), 'Times must be HH:MM.'); M[k] = m[k]; } });
      if ('weeklyExtra' in m) M.weeklyExtra = X.splitMails(m.weeklyExtra).join(', '); if ('monthlyTo' in m) M.monthlyTo = X.splitMails(m.monthlyTo).join(', ');
    }
    await X.tx(async () => { await X.repos.settings.saveAllSettings(S(), D().v); await X.audit(c.uid, 'Settings saved', Object.keys(x).join(', ')); }); return { msg: 'Saved.' };
  };
  reg('shiftAdd', 'settings.manage', async c => { const p = c.p, name = str(p.name, 30); need(name && isTime(p.start) && isTime(p.end), 'Enter a name, start and end.'); await X.tx(async () => { (S().shifts = S().shifts || []).push({ id: uidNew('S'), name, start: p.start, end: p.end, grace: num(p.grace, 0, 120, 0), hours: num(p.hours, 1, 14, 8) }); await X.repos.settings.saveShifts(S().shifts); await X.audit(c.uid, 'Shift added', `${name} ${p.start}–${p.end}`); }); return { msg: 'Added.' }; });
  reg('shiftDel', 'settings.manage', async c => {
    await X.tx(async () => {
      S().shifts = (S().shifts || []).filter(s => s.id !== c.p.id);
      await X.repos.settings.saveShifts(S().shifts);
      for (const u of Object.values(D().users)) if (u.shift === c.p.id) { u.shift = ''; await X.repos.users.upsertUser(u); }
      Object.values(D().roster).forEach(m => Object.keys(m).forEach(k => { if (m[k] === c.p.id) delete m[k]; }));
      await X.repos.attendance.deleteRosterByShift(c.p.id);
      await X.audit(c.uid, 'Shift removed', c.p.id);
    });
    return {};
  });
  reg('leaveTypes', 'settings.manage', async c => {
    need(Array.isArray(c.p.list) && c.p.list.length <= 30, 'Bad list.');
    const cur = c.p.list.map((t, i) => ({ name: str(t.name, 40) || 'Leave ' + (i + 1), days: t.toil || t.days === '' || t.days == null ? null : num(t.days, 0, 365, 0), carry: num(t.carry, 0, 60, 0), accrue: !!t.accrue && !t.toil, paid: t.paid !== false, toil: !!t.toil,
      notice: num(t.notice, 0, 90, 0), maxRun: num(t.maxRun, 0, 366, 0), certDays: num(t.certDays, 0, 60, 0), was: str(t.was, 40) }));
    const names = cur.map(t => t.name.toLowerCase()); need(new Set(names).size === names.length, 'Two leave types have the same name.'); need(cur.filter(t => t.toil).length <= 1, 'Only one replacement leave type.');
    const renames = [];
    cur.forEach(t => { if (t.was && t.was !== t.name) renames.push([t.was, t.name]); delete t.was; });
    await X.tx(async () => {
      for (const [oldN, newN] of renames) {
        Object.values(D().leaves).forEach(m => Object.values(m).forEach(l => { if (l.kind === oldN) l.kind = newN; }));
        await X.repos.requests.renameLeaveKind(oldN, newN);
      }
      S().leaveTypes = cur;
      await X.repos.settings.saveLeaveTypes(cur);
      await X.audit(c.uid, 'Leave types saved', cur.map(t => t.name).join(', '));
    });
    return { msg: 'Saved.' };
  });
  reg('officeAdd', 'security.manage', async c => { const p = c.p, name = str(p.name, 40), lat = +p.lat, lng = +p.lng; need(name && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && p.lat !== '' && p.lng !== '', 'Enter a name and a valid latitude and longitude.'); await X.tx(async () => { (S().offices = S().offices || []).push({ id: uidNew('O'), name, lat, lng, radius: num(p.radius, 20, 5000, 200) }); await X.repos.settings.saveOffices(S().offices); await X.audit(c.uid, 'Office added', name); }); return { msg: 'Added.' }; });
  reg('officeDel', 'security.manage', async c => { await X.tx(async () => { S().offices = (S().offices || []).filter(o => o.id !== c.p.id); if (!S().offices.length && S().geo === 'require') S().geo = 'record'; await X.repos.settings.saveOffices(S().offices); await X.repos.settings.saveScalarSettings(S(), D().v); }); return {}; });
  reg('testEmail', 'mail.manage', async c => { const to = X.splitMails(c.p.to); need(to.length, 'Enter an email address.'); need(X.mailReady(), 'Email is not set up yet. Save the mail server details under Integrations → Email first.'); const org = X.orgName(); const r = await X.sendMail(to, `Test email from ${org}`, `<p>Email alerts are working for <b>${esc(org)}</b>.</p>`, { kind: 'Test' }); need(r.ok, 'Sending failed: ' + r.err); return { msg: 'Test email sent to ' + to.join(', ') + '.' }; });
  const mailCfgFrom = p => {
    const cur = X.mailCfg(), saved = (S().smtp || {});
    const host = p.host !== undefined ? str(p.host, 120).replace(/^smtps?:\/\//i, '') : cur.host;
    const port = p.port !== undefined && p.port !== '' ? num(p.port, 1, 65535, 587) : cur.port;
    const user = p.user !== undefined ? str(p.user, 120) : cur.user;
    const pass = p.pass ? str(p.pass, 200) : (p.clearPass ? '' : (saved.pass || cur.pass || ''));
    const from = p.from !== undefined ? str(p.from, 120) : cur.from;
    const secure = p.secure !== undefined ? !!p.secure || port === 465 : cur.secure;
    return { host, port, secure, user, pass, from };
  };
  reg('mailServerSave', 'mail.manage', async c => {
    const cfg = mailCfgFrom(c.p || {});
    need(cfg.host && !/\s/.test(cfg.host), 'Enter the mail server address (for example smtp.example.com).');
    need(!cfg.from || isEmail(cfg.from), 'The From address is not a valid email address.');
    need(!cfg.user || cfg.from, 'Enter a From address when the server needs a username.');
    S().smtp = { host: cfg.host, port: cfg.port, secure: cfg.secure, user: cfg.user, pass: cfg.pass, from: cfg.from || cfg.user };
    await X.tx(async () => { await X.repos.settings.saveScalarSettings(S(), D().v); await X.audit(c.uid, 'Mail server settings saved', `${cfg.host}:${cfg.port}`); }); return { msg: 'Mail server settings saved.' };
  });
  reg('mailServerTest', 'mail.manage', async c => {
    const cfg = mailCfgFrom(c.p || {}); need(cfg.host, 'Enter the mail server address first.');
    try { await X.mailVerify(cfg); } catch (e) { throw new X.U.UserErr('Could not connect to ' + cfg.host + ':' + cfg.port + ' — ' + e.message); }
    return { msg: `Connected to ${cfg.host}:${cfg.port} and signed in successfully.` };
  });
  const ssoCfgFrom = p => {
    const saved = (S().sso || {}), cur = X.sso.cfg();
    const secret = p.secret ? str(p.secret, 300) : (saved.clientSecret || X.ENV.OIDC_CLIENT_SECRET || '');
    return { issuer: p.issuer !== undefined ? str(p.issuer, 300).replace(/\/$/, '') : cur.issuer, clientId: p.clientId !== undefined ? str(p.clientId, 120) : cur.clientId, clientSecret: secret, name: p.name !== undefined ? (str(p.name, 60) || 'Company login') : cur.name, scope: p.scope !== undefined ? (str(p.scope, 80) || 'openid email profile') : cur.scope, enabled: p.enabled !== false };
  };
  const ssoUrlOk = u => /^https:\/\//.test(u) || (X.ENV.OIDC_ALLOW_HTTP === '1' && /^http:\/\//.test(u));
  reg('ssoSave', 'integrations.manage', async c => {
    const cfg = ssoCfgFrom(c.p || {});
    if (cfg.issuer) { need(ssoUrlOk(cfg.issuer), 'The provider address must start with https://.'); need(cfg.clientId, 'Enter the client ID from your provider.'); need(cfg.clientSecret, 'Enter the client secret from your provider.'); }
    S().sso = cfg;
    if (c.p.appUrl !== undefined) { const au = str(c.p.appUrl, 300).replace(/\/$/, ''); need(!au || /^https:\/\/[^\s/]+/.test(au) || (X.ENV.OIDC_ALLOW_HTTP === '1' && /^http:\/\/[^\s/]+/.test(au)), 'The app address must be a full https URL your people open (for example https://attendance.example.com).'); S().appUrl = au; }
    await X.tx(async () => { await X.repos.settings.saveScalarSettings(S(), D().v); await X.audit(c.uid, 'Single sign-on settings saved', cfg.issuer || '(cleared)'); }); return { msg: cfg.issuer ? 'Single sign-on settings saved. Use Test connection to check the provider.' : 'Single sign-on cleared.' };
  });
  reg('ssoTest', 'integrations.manage', async c => {
    const cfg = ssoCfgFrom(c.p || {}); need(cfg.issuer, 'Enter the provider address (issuer) first.');
    const info = await X.sso.test(cfg); return { msg: `Connected. Issuer ${info.issuer} published ${info.keys} signing key(s).` };
  });

  // ---------- holidays and seed templates
  async function holAddRow(date, name, region, type) {
    if (Object.values(D().holidays).some(h => h.date === date && h.region === region && h.name.toLowerCase() === name.toLowerCase())) return 'skip';
    const id = uidNew('H'); const h = { id, date, name, region, type: (type || 'Company').slice(0, 20) };
    D().holidays[id] = h; await X.repos.settings.upsertHoliday(h); return 'add';
  }
  reg('holAdd', 'holidays.manage', async c => { const p = c.p; need(isDate(p.date) && str(p.name, 80) && S().locs[p.region], 'Enter a date, name and location.'); const h = { id: uidNew('H'), date: p.date, name: str(p.name, 80), region: p.region, type: str(p.type, 20) || 'Company' }; await X.tx(async () => { D().holidays[h.id] = h; await X.repos.settings.upsertHoliday(h); await X.audit(c.uid, 'Holiday added', `${h.region} ${h.date} ${h.name}`); }); return { msg: 'Added.' }; });
  reg('holDel', 'holidays.manage', async c => { const h = D().holidays[c.p.id]; need(h, 'Not found.'); await X.tx(async () => { delete D().holidays[c.p.id]; await X.repos.settings.deleteHoliday(c.p.id); await X.audit(c.uid, 'Holiday removed', `${h.region} ${h.date} ${h.name}`); }); return {}; });
  reg('holImport', 'holidays.manage', async c => {
    need(Array.isArray(c.p.rows) && c.p.rows.length <= 2000, 'Too many rows.'); let add = 0, skip = 0, bad = 0;
    await X.tx(async () => {
      for (let i = 0; i < c.p.rows.length; i++) {
        const [date, name, region, type] = (Array.isArray(c.p.rows[i]) ? c.p.rows[i] : []).map(x => str(x, 80));
        if (i === 0 && /date/i.test(date)) continue;
        if (!isDate(date) || !name || !S().locs[region]) { bad++; continue; }
        if ((await holAddRow(date, name, region, type)) === 'add') add++; else skip++;
      }
      await X.audit(c.uid, 'Holidays imported', `${add} added`);
    });
    return { msg: `Added ${add}. Skipped ${skip} already listed.${bad ? ` ${bad} rows had a bad date (use YYYY-MM-DD), name or an unknown location.` : ''}` };
  });
  const seedFiles = () => { try { return fs.readdirSync(X.SEED_DIR).filter(f => f.endsWith('.json')).sort(); } catch (e) { return []; } };
  const seedRead = f => { need(/^[A-Za-z0-9._-]+\.json$/.test(f) && seedFiles().includes(f), 'Unknown template.'); return JSON.parse(fs.readFileSync(path.join(X.SEED_DIR, f), 'utf8')); };
  reg('seedList', 'data.manage', async () => ({ data: seedFiles().map(f => { try { const j = seedRead(f); return { name: f, title: j.title || f, type: j.type, note: j.note || '' }; } catch (e) { return { name: f, title: f, type: 'invalid' }; } }) }));
  reg('seedApply', 'data.manage', async c => {
    const j = seedRead(str(c.p.name, 80));
    if (j.type === 'leaveTypes') { need(!C.ltypes().length || c.p.replace, 'You already have leave types. Choose "replace" to overwrite them.'); S().leaveTypes = (j.list || []).map(t => ({ name: str(t.name, 40), days: t.days == null ? null : num(t.days, 0, 365, 0), carry: num(t.carry, 0, 60, 0), accrue: !!t.accrue, paid: t.paid !== false, toil: !!t.toil, notice: num(t.notice, 0, 90, 0), maxRun: num(t.maxRun, 0, 366, 0), certDays: num(t.certDays, 0, 60, 0) })); await X.tx(async () => { await X.repos.settings.saveLeaveTypes(S().leaveTypes); await X.audit(c.uid, 'Template applied', j.title); }); return { msg: `Loaded ${S().leaveTypes.length} leave types. Edit the numbers to match your policy.` }; }
    if (j.type === 'holidays') {
      let add = 0, skip = 0, miss = new Set();
      await X.tx(async () => {
        for (const r of (j.rows || [])) {
          const [date, name, region, type] = r;
          if (!S().locs[region]) { miss.add(region); continue; }
          if ((await holAddRow(date, name, region, type)) === 'add') add++; else skip++;
        }
        await X.audit(c.uid, 'Template applied', `${j.title}: ${add} holidays`);
      });
      return { msg: `Added ${add} holidays, ${skip} were already listed.${miss.size ? ' Skipped locations you have not created: ' + [...miss].join(', ') + '.' : ''} Check them against official notices.` };
    }
    need(false, 'That template type is not supported.');
  });

  // ---------- integrations, devices and kiosks
  reg('apiKeyNew', 'integrations.manage', async c => { const k = await X.tx(async () => { const r = await A.newApiKey(c.p.name, c.uid); await X.audit(c.uid, 'API key created', D().apiKeys[r.id].name); return r; }); return { msg: 'Copy the key now. It is shown only once.', data: k }; });
  reg('apiKeyDel', 'integrations.manage', async c => { need(D().apiKeys[c.p.id], 'Not found.'); await X.tx(async () => { delete D().apiKeys[c.p.id]; await X.repos.users.deleteApiKey(c.p.id); await X.audit(c.uid, 'API key removed', c.p.id); }); return {}; });
  reg('webhookSave', 'integrations.manage', async c => {
    need(Array.isArray(c.p.list) && c.p.list.length <= 10, 'Up to 10 webhooks.'); const old = Object.fromEntries(S().webhooks.map(h => [h.id, h]));
    const next = c.p.list.map(h => { need(publicHttps(h.url) || X.ENV.WEBHOOK_ALLOW_PRIVATE === '1', 'Webhook addresses must be public https URLs.'); const id = h.id && old[h.id] ? h.id : uidNew('Z'); return { id, url: str(h.url, 300), secret: h.secret ? str(h.secret, 80) : (old[id] ? old[id].secret : crypto.randomBytes(18).toString('hex')), events: (Array.isArray(h.events) ? h.events : []).map(e => str(e, 30)).slice(0, 20), active: h.active !== false }; });
    await X.tx(async () => { S().webhooks = next; await X.repos.settings.saveWebhooks(S().webhooks); await X.audit(c.uid, 'Webhooks saved', S().webhooks.length + ' hooks'); }); return { msg: 'Saved.' };
  });
  reg('webhookTest', 'integrations.manage', async c => { const h = S().webhooks.find(x => x.id === c.p.id); need(h, 'Not found.'); need(publicHttps(h.url) || X.ENV.WEBHOOK_ALLOW_PRIVATE === '1', 'Webhook addresses must be public https URLs.'); const r = await X.deliverHook(h, 'test', { hello: 'world' }); return { msg: r.err ? 'Failed: ' + r.err : 'Delivered (HTTP ' + r.status + ').' }; });
  reg('kioskNew', 'integrations.manage', async c => { const k = await X.tx(async () => { const r = await A.newKiosk(c.p.name); await X.audit(c.uid, 'Kiosk created', D().devices[r.id].label); return r; }); return { msg: 'Open this link once on the kiosk tablet. It is shown only once.', data: { id: k.id, path: '/api/kiosk/enroll?t=' + k.token } }; });
  reg('deviceDecide', 'people.manage', async c => { const d = D().devices[c.p.id]; need(d && d.kind === 'user' && ['approved', 'blocked'].includes(c.p.status), 'Not found.'); await X.tx(async () => { d.status = c.p.status; await X.repos.users.upsertDevice(d); await X.audit(c.uid, 'Device ' + d.status, `${C.nm(d.uid)}: ${d.label}`); }); return {}; });
  reg('deviceDel', 'people.manage', async c => { const d = D().devices[c.p.id]; need(d, 'Not found.'); await X.tx(async () => { delete D().devices[c.p.id]; await X.repos.users.deleteDevice(c.p.id); }); return {}; });

  // ---------- data (MongoDB backups, restore, erase, health)
  reg('restore', 'data.manage', async c => {
    let nd; try { nd = X.backup.validateBackupDocument(c.p.data); } catch (e) { throw new X.U.UserErr(e.message); }
    try { X.backup.requireBackupPassphrase(X.ENV); } catch (e) { throw new X.U.UserErr(e.message); }
    await X.backup.createSafetyBackup(X.conn, D(), X.DIRS.backups, 'before-restore', X.ENV);
    X.D = await X.repos.replaceFullState(nd, { initSource: 'restore' });
    await X.audit(c.uid, 'Backup restored', Object.keys(nd.users).length + ' people');
    await A.clearSessions();
    return { msg: 'Restored. Everyone has been signed out.', signout: true };
  });
  reg('wipe', 'data.manage', async c => {
    need(c.p.confirm === 'ERASE', 'Type ERASE to confirm.');
    try { X.backup.requireBackupPassphrase(X.ENV); } catch (e) { throw new X.U.UserErr(e.message); }
    await X.backup.createSafetyBackup(X.conn, D(), X.DIRS.backups, 'before-erase', X.ENV);
    X.D = await X.repos.replaceFullState(CU.blank(), { clearSystemInit: true });
    await A.clearSessions();
    return { msg: 'Erased.', signout: true };
  });
  reg('health', 'data.manage', async () => {
    const dbBytes = await X.conn.dbSizeBytes();
    const dbOk = await X.conn.ping();
    const day = Date.now() - 864e5, ml = D().mailLog.filter(m => m.at > day);
    const backups = (() => { try { return fs.readdirSync(X.DIRS.backups).filter(f => /^db-/.test(f)).sort().slice(-5).map(f => ({ name: f, size: fs.statSync(path.join(X.DIRS.backups, f)).size })); } catch (e) { return []; } })();
    return { data: { version: X.VERSION, node: process.version, dbEngine: 'MongoDB', dbName: X.conn.dbName, dbOk, dbTransactions: X.conn.supportsTransactions(), uptimeHours: +(process.uptime() / 3600).toFixed(1), memoryMB: Math.round(process.memoryUsage().rss / 1048576), dbMB: +(dbBytes / 1048576).toFixed(2), people: Object.keys(D().users).length, records: Object.values(D().days).reduce((a, m) => a + Object.keys(m).length, 0),
      mail: { ready: X.mailReady(), sent24h: ml.filter(m => m.status === 'sent').length, failed24h: ml.filter(m => m.status === 'failed').length, notSent24h: ml.filter(m => m.status === 'not sent').length }, backups, encryptedBackups: X.backup.hasPassphrase(X.ENV), lastJobs: Object.entries(D().mailState).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, t]) => ({ job: k, at: t })), webhooks: X.hookLog.slice(-10) } };
  });
  void kAdd;
};
