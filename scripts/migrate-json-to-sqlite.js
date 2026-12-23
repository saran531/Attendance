#!/usr/bin/env node
'use strict';
/**
 * Idempotent migration script: migrates existing JSON storage (data/db.json & data/sessions.json)
 * and uploaded file metadata (data/photos, data/certs) into the SQLite database.
 *
 * Original JSON files are NEVER deleted or overwritten.
 *
 * Usage:
 *   node scripts/migrate-json-to-sqlite.js
 *   node scripts/migrate-json-to-sqlite.js --source ./data/db.json --sessions ./data/sessions.json --db ./database/attendance.db
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { util: CU } = require('../public/core.js');
const { openDatabase, resolveDbPath } = require('../database/connection');
const createRepositories = require('../database/repositories');
const backupMod = require('../database/backup');

function loadEnvFile(rootDir) {
  try {
    fs.readFileSync(path.join(rootDir, '.env'), 'utf8').split('\n').forEach(l => {
      const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] == null) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    });
  } catch (e) { }
}

function parseArgs(argv, rootDir) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--source' && argv[i + 1]) args.source = argv[++i];
    else if (argv[i] === '--sessions' && argv[i + 1]) args.sessions = argv[++i];
    else if (argv[i] === '--db' && argv[i + 1]) args.db = argv[++i];
    else if (argv[i] === '--data-dir' && argv[i + 1]) args.dataDir = argv[++i];
    else if (argv[i] === '--force') args.force = true;
    else if (argv[i] === '--quiet') args.quiet = true;
  }
  const dataDir = path.resolve(args.dataDir || process.env.DATA_DIR || path.join(rootDir, 'data'));
  const sourceJson = path.resolve(args.source || path.join(dataDir, 'db.json'));
  const sessionsJson = path.resolve(args.sessions || path.join(dataDir, 'sessions.json'));
  const dbPath = path.resolve(args.db || resolveDbPath(process.env, rootDir));
  return { dataDir, sourceJson, sessionsJson, dbPath, force: !!args.force, quiet: !!args.quiet };
}

function validateSourceJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Source JSON file not found: ${filePath}`);
  }
  const rawText = fs.readFileSync(filePath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (e) {
    throw new Error(`Invalid JSON in ${filePath}: ${e.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Source JSON root must be an object in ${filePath}`);
  }
  if (!parsed.users || typeof parsed.users !== 'object') {
    throw new Error(`Source JSON missing "users" object in ${filePath}`);
  }
  if (!parsed.settings || typeof parsed.settings !== 'object') {
    throw new Error(`Source JSON missing "settings" object in ${filePath}`);
  }
  return parsed;
}

async function migrateJsonToSqlite(opts = {}) {
  const rootDir = path.join(__dirname, '..');
  if (!opts.skipEnv) loadEnvFile(rootDir);
  const cfg = {
    dataDir: opts.dataDir || path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data')),
    sourceJson: opts.sourceJson || path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'), 'db.json'),
    sessionsJson: opts.sessionsJson || path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'), 'sessions.json'),
    dbPath: opts.dbPath || resolveDbPath(process.env, rootDir),
    force: !!opts.force,
    backupsDir: opts.backupsDir || path.join(opts.dataDir || path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data')), 'backups'),
    passphrase: opts.passphrase,
    quiet: !!opts.quiet
  };

  const warnings = [];
  const errors = [];
  const duplicates = [];
  const imported = {};
  let safetyBackup = null;

  const rawJson = validateSourceJson(cfg.sourceJson);
  const nd = CU.normalise(rawJson);

  let rawSessions = {};
  if (fs.existsSync(cfg.sessionsJson)) {
    try {
      const s = JSON.parse(fs.readFileSync(cfg.sessionsJson, 'utf8'));
      if (s && typeof s === 'object' && !Array.isArray(s)) rawSessions = s;
      else warnings.push(`sessions.json is not an object; skipped sessions import.`);
    } catch (e) {
      throw new Error(`Invalid JSON in ${cfg.sessionsJson}: ${e.message}`);
    }
  }

  const conn = openDatabase(cfg.dbPath);
  const repos = createRepositories(conn);

  try {
    if (repos.settings.isInitialized()) {
      if (!cfg.force) {
        throw new Error(`SQLite database at ${cfg.dbPath} is already initialized. Pass --force to take a verified safety backup and overwrite.`);
      }
      const pass = backupMod.requireBackupPassphrase(cfg.passphrase ? { BACKUP_PASSPHRASE: cfg.passphrase } : process.env);
      const curState = repos.loadFullState();
      const sb = await backupMod.createSafetyBackup(conn, curState, cfg.backupsDir, 'before-forced-migration', pass);
      // Verify the encrypted safety backup can be decrypted and passes SQLite integrity check before overwriting
      const tmpVerify = path.join(os.tmpdir(), `att-mig-verify-${Date.now()}-${process.pid}.db`);
      try {
        const dec = backupMod.decryptBuf(fs.readFileSync(sb.dbFile), pass);
        fs.writeFileSync(tmpVerify, dec);
        const chk = backupMod.validateSqliteBackupFile(tmpVerify);
        safetyBackup = { dbFile: sb.dbFile, jsonFile: sb.jsonFile, userCount: chk.userCount };
      } finally {
        try { fs.unlinkSync(tmpVerify); } catch (e) { }
      }
    }
    const validUserIds = new Set(Object.keys(nd.users));

    // Pre-scan for duplicates and invalid references in source JSON
    const seenUsernames = new Map();
    const seenEmpIds = new Map();
    for (const [uid, u] of Object.entries(nd.users)) {
      if (!u || !u.id) {
        errors.push(`Invalid user record at key ${uid}: missing id`);
        continue;
      }
      const un = String(u.username || '').toLowerCase();
      if (seenUsernames.has(un)) {
        duplicates.push(`Duplicate username "${u.username}" for user ${uid} (already seen on ${seenUsernames.get(un)})`);
      } else {
        seenUsernames.set(un, uid);
      }
      const empK = String(u.empId || '').trim().toLowerCase();
      if (empK) {
        if (seenEmpIds.has(empK)) {
          duplicates.push(`Duplicate Employee ID "${u.empId}" for user ${uid} (already seen on ${seenEmpIds.get(empK)})`);
        } else {
          seenEmpIds.set(empK, uid);
        }
      }
      if (u.delegate && u.delegate.to && !validUserIds.has(u.delegate.to)) {
        warnings.push(`User ${uid} delegate target "${u.delegate.to}" does not exist in users; delegation skipped.`);
      }
    }

    // Deduplicate notifications by (uid, id) keeping newest
    const cleanNotes = {};
    let uniqueNotesCount = 0;
    for (const [uid, list] of Object.entries(nd.notes || {})) {
      if (!validUserIds.has(uid)) {
        warnings.push(`Notifications for unknown user "${uid}" (${(list || []).length} items) skipped.`);
        continue;
      }
      const byId = new Map();
      for (const n of (list || [])) {
        if (!n || !n.id) {
          warnings.push(`Invalid notification without id for user ${uid} skipped.`);
          continue;
        }
        if (byId.has(n.id)) {
          duplicates.push(`Duplicate notification id "${n.id}" for user ${uid} (kept latest timestamp)`);
          const prev = byId.get(n.id);
          if ((n.at || 0) >= (prev.at || 0)) byId.set(n.id, n);
        } else {
          byId.set(n.id, n);
        }
      }
      cleanNotes[uid] = [...byId.values()];
      uniqueNotesCount += cleanNotes[uid].length;
    }

    conn.txImmediate(() => {
      // 1. Settings & org structures (idempotent upsert/sync)
      repos.settings.saveAllSettings(nd.settings, nd.v || 4);
      imported.companies = (nd.settings.companies || []).length;
      imported.branches = (nd.settings.branches || []).length;
      imported.locations = Object.keys(nd.settings.locs || {}).length;
      imported.departments = (nd.settings.depts || []).length;
      imported.shifts = (nd.settings.shifts || []).length;
      imported.leave_types = (nd.settings.leaveTypes || []).length;
      imported.offices = (nd.settings.offices || []).length;
      imported.policies = (nd.settings.policies || []).length;
      imported.blackouts = (nd.settings.blackouts || []).length;
      imported.webhooks = (nd.settings.webhooks || []).length;
      imported.pay_connectors = (nd.settings.payConnectors || []).length;
      imported.onboarding_templates = (nd.settings.onboardingTemplates || []).length;

      // 2. Roles & Holidays
      Object.values(nd.roles || {}).forEach(r => { if (r && r.id) repos.settings.upsertRole(r); });
      imported.roles = Object.keys(nd.roles || {}).length;

      Object.values(nd.holidays || {}).forEach(h => { if (h && h.id) repos.settings.upsertHoliday(h); });
      imported.holidays = Object.keys(nd.holidays || {}).length;

      // 3. Users (insert all users first so delegations & FKs succeed)
      const userList = Object.values(nd.users || {});
      for (const u of userList) {
        // Temporarily omit invalid delegate target if missing
        const safeUser = (u.delegate && u.delegate.to && !validUserIds.has(u.delegate.to))
          ? { ...u, delegate: undefined }
          : u;
        repos.users.upsertUser(safeUser);
      }
      imported.users = userList.length;

      // 4. Resets, API keys, devices
      let resetsCount = 0;
      for (const [k, r] of Object.entries(nd.resets || {})) {
        if (!r || !r.uid || !validUserIds.has(r.uid)) {
          warnings.push(`Password reset "${k.slice(0, 12)}..." references unknown user "${r && r.uid}"; skipped.`);
          continue;
        }
        repos.users.upsertReset(k, r);
        resetsCount++;
      }
      imported.password_resets = resetsCount;

      let apiKeysCount = 0;
      for (const k of Object.values(nd.apiKeys || {})) {
        if (!k || !k.id) continue;
        repos.users.upsertApiKey(k);
        apiKeysCount++;
      }
      imported.api_keys = apiKeysCount;

      let devicesCount = 0;
      for (const d of Object.values(nd.devices || {})) {
        if (!d || !d.id) continue;
        if (d.uid && !validUserIds.has(d.uid)) {
          warnings.push(`Device "${d.id}" references unknown user "${d.uid}"; skipped.`);
          continue;
        }
        repos.users.upsertDevice(d);
        devicesCount++;
      }
      imported.devices = devicesCount;

      // 5. Attendance days, breaks, segments, history
      let daysCount = 0;
      for (const [uid, recs] of Object.entries(nd.days || {})) {
        if (!validUserIds.has(uid)) {
          warnings.push(`Attendance records for unknown user "${uid}" skipped.`);
          continue;
        }
        for (const [date, r] of Object.entries(recs || {})) {
          if (!r) continue;
          repos.attendance.upsertDay(uid, r.date || date, r);
          daysCount++;
        }
      }
      imported.attendance_days = daysCount;

      // 6. Leaves, corrections, requests, decisions
      let leavesCount = 0;
      for (const [uid, items] of Object.entries(nd.leaves || {})) {
        if (!validUserIds.has(uid)) {
          warnings.push(`Leaves for unknown user "${uid}" skipped.`);
          continue;
        }
        for (const l of Object.values(items || {})) {
          if (!l || !l.id) continue;
          repos.requests.upsertLeave(uid, l);
          leavesCount++;
        }
      }
      imported.leaves = leavesCount;

      let corrCount = 0;
      for (const [uid, items] of Object.entries(nd.corr || {})) {
        if (!validUserIds.has(uid)) {
          warnings.push(`Corrections for unknown user "${uid}" skipped.`);
          continue;
        }
        for (const r of Object.values(items || {})) {
          if (!r || !r.id) continue;
          repos.requests.upsertCorr(uid, r);
          corrCount++;
        }
      }
      imported.attendance_corrections = corrCount;

      let reqsCount = 0;
      for (const [uid, items] of Object.entries(nd.reqs || {})) {
        if (!validUserIds.has(uid)) {
          warnings.push(`Requests for unknown user "${uid}" skipped.`);
          continue;
        }
        for (const q of Object.values(items || {})) {
          if (!q || !q.id) continue;
          repos.requests.upsertReq(uid, q);
          reqsCount++;
        }
      }
      imported.requests = reqsCount;

      let decCount = 0;
      for (const [uid, items] of Object.entries(nd.dec || {})) {
        if (!validUserIds.has(uid)) {
          warnings.push(`Decisions for unknown user "${uid}" skipped.`);
          continue;
        }
        for (const [k, d] of Object.entries(items || {})) {
          if (!d) continue;
          repos.requests.upsertDec(uid, k, d);
          decCount++;
        }
      }
      imported.decisions = decCount;

      // 7. Roster, swaps, open shifts, absence acks
      let rosterCount = 0;
      for (const [uid, dates] of Object.entries(nd.roster || {})) {
        if (!validUserIds.has(uid)) {
          warnings.push(`Roster for unknown user "${uid}" skipped.`);
          continue;
        }
        for (const [date, val] of Object.entries(dates || {})) {
          if (!val) continue;
          repos.attendance.setRoster(uid, date, val);
          rosterCount++;
        }
      }
      imported.roster = rosterCount;

      let swapsCount = 0;
      for (const s of Object.values(nd.swaps || {})) {
        if (!s || !s.id) continue;
        if (!validUserIds.has(s.from) || !validUserIds.has(s.to)) {
          warnings.push(`Swap "${s.id}" references unknown user; skipped.`);
          continue;
        }
        repos.attendance.upsertSwap(s);
        swapsCount++;
      }
      imported.shift_swaps = swapsCount;

      let openShiftsCount = 0;
      for (const o of Object.values(nd.openShifts || {})) {
        if (!o || !o.id) continue;
        repos.attendance.upsertOpenShift(o);
        openShiftsCount++;
      }
      imported.open_shifts = openShiftsCount;

      let absAckCount = 0;
      for (const [uid, dates] of Object.entries(nd.absAck || {})) {
        if (!validUserIds.has(uid)) continue;
        for (const [date, ack] of Object.entries(dates || {})) {
          if (!ack) continue;
          repos.attendance.upsertAbsAck(uid, date, ack);
          absAckCount++;
        }
      }
      imported.absence_acks = absAckCount;

      // 8. Payroll, saved reports, performance
      let payrollCount = 0;
      for (const [mk, p] of Object.entries(nd.payroll || {})) {
        if (!p) continue;
        repos.payroll.upsertPayroll(mk, p);
        payrollCount++;
      }
      imported.payroll_periods = payrollCount;

      let reportsCount = 0;
      for (const r of Object.values(nd.reports || {})) {
        if (!r || !r.id) continue;
        if (!validUserIds.has(r.owner)) {
          warnings.push(`Saved report "${r.id}" references unknown owner "${r.owner}"; skipped.`);
          continue;
        }
        repos.payroll.upsertReport(r);
        reportsCount++;
      }
      imported.saved_reports = reportsCount;

      let goalsCount = 0;
      for (const [uid, list] of Object.entries((nd.perf && nd.perf.goals) || {})) {
        if (!validUserIds.has(uid)) continue;
        for (const g of (list || [])) {
          if (!g || !g.id) continue;
          repos.payroll.upsertGoal(uid, g);
          goalsCount++;
        }
      }
      imported.performance_goals = goalsCount;

      let reviewsCount = 0;
      for (const [uid, list] of Object.entries((nd.perf && nd.perf.reviews) || {})) {
        if (!validUserIds.has(uid)) continue;
        for (const rv of (list || [])) {
          if (!rv || !rv.id) continue;
          repos.payroll.upsertReview(uid, rv);
          reviewsCount++;
        }
      }
      imported.performance_reviews = reviewsCount;

      // 9. Notifications, announcements
      for (const [uid, list] of Object.entries(cleanNotes)) {
        repos.logs.syncUserNotifications(uid, list);
      }
      imported.notifications = uniqueNotesCount;

      let announceCount = 0;
      for (const a of Object.values(nd.announce || {})) {
        if (!a || !a.id) continue;
        repos.logs.upsertAnnouncement(a);
        announceCount++;
      }
      imported.announcements = announceCount;

      // 10. Audit logs (idempotent: check existing exact entries)
      const existingAudit = new Set(
        conn.db.prepare('SELECT at, by_uid, action, detail FROM audit_logs').all()
          .map(r => `${r.at}|${r.by_uid}|${r.action}|${r.detail}`)
      );
      let auditInserted = 0;
      for (const a of (nd.audit || [])) {
        if (!a) continue;
        const entry = {
          at: a.at || 0,
          by: a.by || '',
          action: a.action || '',
          detail: String(a.detail || '').slice(0, 300)
        };
        const sig = `${entry.at}|${entry.by}|${entry.action}|${entry.detail}`;
        if (!existingAudit.has(sig)) {
          repos.logs.addAudit(entry);
          existingAudit.add(sig);
          auditInserted++;
        }
      }
      imported.audit_logs = (nd.audit || []).length;
      imported.audit_logs_newly_inserted = auditInserted;

      // 11. Mail logs (idempotent: check existing exact entries)
      const existingMail = new Set(
        conn.db.prepare('SELECT at, to_addr, subject, kind, status FROM mail_logs').all()
          .map(r => `${r.at}|${r.to_addr}|${r.subject}|${r.kind}|${r.status}`)
      );
      let mailInserted = 0;
      for (const m of (nd.mailLog || [])) {
        if (!m) continue;
        const entry = {
          at: m.at || 0,
          to: m.to || '',
          subject: m.subject || '',
          kind: m.kind || '',
          status: m.status || '',
          err: m.err || ''
        };
        const sig = `${entry.at}|${entry.to}|${entry.subject}|${entry.kind}|${entry.status}`;
        if (!existingMail.has(sig)) {
          repos.logs.addMailLog(entry);
          existingMail.add(sig);
          mailInserted++;
        }
      }
      imported.mail_logs = (nd.mailLog || []).length;
      imported.mail_logs_newly_inserted = mailInserted;

      // 12. Job state
      let jobCount = 0;
      for (const [k, at] of Object.entries(nd.mailState || {})) {
        if (at == null) continue;
        repos.logs.setJobState(k, +at);
        jobCount++;
      }
      imported.job_state = jobCount;

      // 13. Sessions (from sessions.json)
      let sessCount = 0;
      for (const [tokenHash, s] of Object.entries(rawSessions)) {
        if (!s || !s.uid || !validUserIds.has(s.uid)) {
          warnings.push(`Session "${tokenHash.slice(0, 12)}..." references unknown user "${s && s.uid}"; skipped.`);
          continue;
        }
        repos.sessions.create(tokenHash, s.uid, s.at || Date.now(), s.last || Date.now(), s.ip || '', s.ua || '');
        sessCount++;
      }
      imported.sessions = sessCount;

      // 14. Existing photo & certificate files metadata on disk
      let filesCount = 0;
      const photosDir = path.join(cfg.dataDir, 'photos');
      if (fs.existsSync(photosDir)) {
        for (const uidDir of fs.readdirSync(photosDir)) {
          const fullUidDir = path.join(photosDir, uidDir);
          if (!fs.statSync(fullUidDir).isDirectory()) continue;
          const matchUid = validUserIds.has(uidDir) ? uidDir : [...validUserIds].find(id => id.replace(/[^A-Za-z0-9]/g, '') === uidDir);
          if (!matchUid) {
            warnings.push(`Orphan photo folder "${uidDir}" has no matching user.`);
            continue;
          }
          for (const fname of fs.readdirSync(fullUidDir)) {
            const fpath = path.join(fullUidDir, fname);
            if (!fs.statSync(fpath).isFile()) continue;
            const date = fname.replace(/\.jpg$/i, '');
            const stat = fs.statSync(fpath);
            repos.files.upsert({
              id: `ph_${matchUid}_${date}`,
              uid: matchUid,
              kind: 'photo',
              refId: date,
              date,
              relPath: path.relative(cfg.dataDir, fpath).replace(/\\/g, '/'),
              origName: fname,
              mimeType: 'image/jpeg',
              sizeBytes: stat.size,
              created: Math.round(stat.mtimeMs)
            });
            filesCount++;
          }
        }
      }
      for (const [uid, items] of Object.entries(nd.leaves || {})) {
        if (!validUserIds.has(uid)) continue;
        for (const l of Object.values(items || {})) {
          if (!l || !l.cert || !l.cert.ext) continue;
          const cpath = path.join(cfg.dataDir, 'certs', l.id.replace(/[^A-Za-z0-9]/g, '') + '.' + l.cert.ext);
          if (!fs.existsSync(cpath)) {
            warnings.push(`Leave ${l.id} certificate file missing on disk: ${cpath}`);
            continue;
          }
          const stat = fs.statSync(cpath);
          repos.files.upsert({
            id: `ct_${l.id}`,
            uid,
            kind: 'cert',
            refId: l.id,
            date: l.from || '',
            relPath: path.relative(cfg.dataDir, cpath).replace(/\\/g, '/'),
            origName: l.cert.name || ('document.' + l.cert.ext),
            mimeType: l.cert.ext === 'pdf' ? 'application/pdf' : l.cert.ext === 'png' ? 'image/png' : 'image/jpeg',
            sizeBytes: l.cert.size || stat.size,
            created: l.created || Math.round(stat.mtimeMs)
          });
          filesCount++;
        }
      }
      imported.files = filesCount;
    });

    // Verification checks
    const dbCounts = repos.getRecordCounts();
    const loaded = repos.loadFullState();
    const verification = {
      integrityOk: conn.integrityCheck(),
      countsMatch: {
        users: { source: imported.users, sqlite: dbCounts.users, ok: imported.users === dbCounts.users },
        attendance_days: { source: imported.attendance_days, sqlite: dbCounts.attendance_days, ok: imported.attendance_days === dbCounts.attendance_days },
        leaves: { source: imported.leaves, sqlite: dbCounts.leaves, ok: imported.leaves === dbCounts.leaves },
        attendance_corrections: { source: imported.attendance_corrections, sqlite: dbCounts.attendance_corrections, ok: imported.attendance_corrections === dbCounts.attendance_corrections },
        requests: { source: imported.requests, sqlite: dbCounts.requests, ok: imported.requests === dbCounts.requests },
        decisions: { source: imported.decisions, sqlite: dbCounts.decisions, ok: imported.decisions === dbCounts.decisions },
        roster: { source: imported.roster, sqlite: dbCounts.roster, ok: imported.roster === dbCounts.roster },
        holidays: { source: imported.holidays, sqlite: dbCounts.holidays, ok: imported.holidays === dbCounts.holidays },
        announcements: { source: imported.announcements, sqlite: dbCounts.announcements, ok: imported.announcements === dbCounts.announcements },
        notifications: { source: imported.notifications, sqlite: dbCounts.notifications, ok: imported.notifications === dbCounts.notifications },
        audit_logs: { source: imported.audit_logs, sqlite: dbCounts.audit_logs, ok: dbCounts.audit_logs >= imported.audit_logs },
        mail_logs: { source: imported.mail_logs, sqlite: dbCounts.mail_logs, ok: dbCounts.mail_logs >= imported.mail_logs },
        job_state: { source: imported.job_state, sqlite: dbCounts.job_state, ok: dbCounts.job_state >= imported.job_state },
        sessions: { source: imported.sessions, sqlite: dbCounts.sessions, ok: dbCounts.sessions >= imported.sessions }
      },
      hashesPreserved: Object.values(nd.users).every(u => {
        const lu = loaded.users[u.id];
        return lu && lu.hash === u.hash && lu.salt === u.salt && lu.algo === u.algo;
      }),
      relationshipsValid: (() => {
        const uSet = new Set(Object.keys(loaded.users));
        const leavesOk = Object.keys(loaded.leaves).every(id => uSet.has(id));
        const daysOk = Object.keys(loaded.days).every(id => uSet.has(id));
        const decOk = Object.keys(loaded.dec).every(id => uSet.has(id));
        return leavesOk && daysOk && decOk;
      })()
    };

    const allCountsOk = Object.values(verification.countsMatch).every(c => c.ok);
    const ok = verification.integrityOk && allCountsOk && verification.hashesPreserved && verification.relationshipsValid && errors.length === 0;

    const report = {
      ok,
      sourceJson: cfg.sourceJson,
      sessionsJson: fs.existsSync(cfg.sessionsJson) ? cfg.sessionsJson : null,
      dbPath: cfg.dbPath,
      safetyBackup,
      imported,
      dbCounts,
      duplicates,
      warnings,
      errors,
      verification
    };

    if (!cfg.quiet) {
      console.log('=== JSON to SQLite Migration Report ===');
      console.log('Source JSON :', cfg.sourceJson);
      console.log('Sessions    :', report.sessionsJson || '(none)');
      console.log('Target DB   :', cfg.dbPath);
      console.log('Status      :', ok ? 'SUCCESS' : 'FAILED');
      console.log('\nImported / Verified Counts:');
      for (const [k, v] of Object.entries(verification.countsMatch)) {
        console.log(`  - ${k.padEnd(24)} source=${String(v.source).padStart(4)}  sqlite=${String(v.sqlite).padStart(4)}  ${v.ok ? 'OK' : 'MISMATCH'}`);
      }
      console.log(`  - ${'shifts'.padEnd(24)} source=${String(imported.shifts).padStart(4)}  sqlite=${String(dbCounts.shifts).padStart(4)}`);
      console.log(`  - ${'leave_types'.padEnd(24)} source=${String(imported.leave_types).padStart(4)}  sqlite=${String(dbCounts.leave_types).padStart(4)}`);
      console.log(`  - ${'departments'.padEnd(24)} source=${String(imported.departments).padStart(4)}  sqlite=${String(dbCounts.departments).padStart(4)}`);
      console.log(`  - ${'locations'.padEnd(24)} source=${String(imported.locations).padStart(4)}  sqlite=${String(dbCounts.locations).padStart(4)}`);
      console.log(`  - ${'files'.padEnd(24)} source=${String(imported.files).padStart(4)}  sqlite=${String(dbCounts.files).padStart(4)}`);
      console.log('\nVerification:');
      console.log('  - PRAGMA integrity_check :', verification.integrityOk);
      console.log('  - Password hashes intact :', verification.hashesPreserved);
      console.log('  - Relationships valid    :', verification.relationshipsValid);
      if (duplicates.length) {
        console.log('\nDuplicates detected (' + duplicates.length + '):');
        duplicates.forEach(d => console.log('  ! ' + d));
      }
      if (warnings.length) {
        console.log('\nWarnings (' + warnings.length + '):');
        warnings.forEach(w => console.log('  * ' + w));
      }
      if (errors.length) {
        console.log('\nErrors (' + errors.length + '):');
        errors.forEach(e => console.log('  ✗ ' + e));
      }
    }
    return report;
  } finally {
    conn.close();
  }
}

if (require.main === module) {
  const rootDir = path.join(__dirname, '..');
  loadEnvFile(rootDir);
  const args = parseArgs(process.argv.slice(2), rootDir);
  migrateJsonToSqlite({ ...args, skipEnv: true })
    .then(report => process.exit(report.ok ? 0 : 1))
    .catch(err => {
      console.error('Migration failed:', err.message);
      process.exit(1);
    });
}

module.exports = { migrateJsonToSqlite, validateSourceJson };
