'use strict';

module.exports = function createLogsRepo(db) {
  const stmtInsertAudit = db.prepare('INSERT INTO audit_logs (at, by_uid, action, detail) VALUES (?, ?, ?, ?)');
  const stmtPruneAuditBefore = db.prepare('DELETE FROM audit_logs WHERE at < ?');
  const stmtTrimAudit = db.prepare(
    'DELETE FROM audit_logs WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY id DESC LIMIT ?)'
  );
  const stmtClearAudit = db.prepare('DELETE FROM audit_logs');
  const stmtGetAudit = db.prepare('SELECT at, by_uid, action, detail FROM audit_logs ORDER BY id DESC LIMIT ?');

  const stmtInsertMail = db.prepare(
    'INSERT INTO mail_logs (at, to_addr, subject, kind, status, err) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const stmtPruneMailBefore = db.prepare('DELETE FROM mail_logs WHERE at < ?');
  const stmtTrimMail = db.prepare(
    'DELETE FROM mail_logs WHERE id NOT IN (SELECT id FROM mail_logs ORDER BY id DESC LIMIT ?)'
  );
  const stmtClearMail = db.prepare('DELETE FROM mail_logs');
  const stmtGetMail = db.prepare('SELECT at, to_addr, subject, kind, status, err FROM mail_logs ORDER BY id DESC LIMIT ?');

  const stmtUpsertJobState = db.prepare(
    'INSERT INTO job_state (job_key, ran_at) VALUES (?, ?) ON CONFLICT(job_key) DO UPDATE SET ran_at = excluded.ran_at'
  );
  const stmtPruneJobStateBefore = db.prepare('DELETE FROM job_state WHERE ran_at < ?');
  const stmtClearJobState = db.prepare('DELETE FROM job_state');
  const stmtGetJobState = db.prepare('SELECT job_key, ran_at FROM job_state');

  const stmtUpsertNote = db.prepare(`
    INSERT INTO notifications (id, uid, at, kind, title, body, read, ref, archived)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, id) DO UPDATE SET
      at = excluded.at, kind = excluded.kind, title = excluded.title,
      body = excluded.body, read = excluded.read, ref = excluded.ref, archived = excluded.archived
  `);
  const stmtTrimUserNotes = db.prepare(
    'DELETE FROM notifications WHERE uid = ? AND id NOT IN (SELECT id FROM notifications WHERE uid = ? ORDER BY at DESC, id DESC LIMIT ?)'
  );
  const stmtDeleteUserNotes = db.prepare('DELETE FROM notifications WHERE uid = ?');
  const stmtClearNotes = db.prepare('DELETE FROM notifications');
  const stmtGetNotes = db.prepare('SELECT * FROM notifications ORDER BY uid, at, id');

  const stmtUpsertAnnounce = db.prepare(`
    INSERT INTO announcements (id, title, body, until, audience_json, by_uid, created)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title, body = excluded.body, until = excluded.until,
      audience_json = excluded.audience_json, by_uid = excluded.by_uid, created = excluded.created
  `);
  const stmtDeleteAnnounce = db.prepare('DELETE FROM announcements WHERE id = ?');
  const stmtPruneAnnounceBefore = db.prepare("DELETE FROM announcements WHERE until != '' AND until < ?");
  const stmtClearAnnounce = db.prepare('DELETE FROM announcements');
  const stmtGetAnnounce = db.prepare('SELECT * FROM announcements');

  const stmtUpsertBackupMeta = db.prepare(`
    INSERT INTO backup_metadata (filename, kind, created_at, size_bytes, encrypted, record_counts_json, note)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(filename) DO UPDATE SET
      kind = excluded.kind, created_at = excluded.created_at, size_bytes = excluded.size_bytes,
      encrypted = excluded.encrypted, record_counts_json = excluded.record_counts_json, note = excluded.note
  `);
  const stmtGetBackupMeta = db.prepare('SELECT * FROM backup_metadata ORDER BY created_at DESC LIMIT ?');
  const stmtDeleteBackupMeta = db.prepare('DELETE FROM backup_metadata WHERE filename = ?');

  function addAudit(entry) {
    stmtInsertAudit.run(entry.at || Date.now(), entry.by || '', entry.action || '', entry.detail || '');
    stmtTrimAudit.run(20000);
  }
  function pruneAuditBefore(cutoffAt) {
    return stmtPruneAuditBefore.run(cutoffAt).changes;
  }
  function replaceAllAudit(list) {
    stmtClearAudit.run();
    (list || []).slice(-20000).forEach(a => {
      if (a) stmtInsertAudit.run(a.at || Date.now(), a.by || '', a.action || '', String(a.detail || '').slice(0, 300));
    });
  }
  function loadAudit(limit = 20000) {
    return stmtGetAudit.all(limit).reverse().map(r => ({ at: r.at, by: r.by_uid, action: r.action, detail: r.detail }));
  }

  function addMailLog(entry) {
    stmtInsertMail.run(entry.at || Date.now(), entry.to || '', entry.subject || '', entry.kind || '', entry.status || '', entry.err || '');
    stmtTrimMail.run(2000);
  }
  function pruneMailBefore(cutoffAt) {
    return stmtPruneMailBefore.run(cutoffAt).changes;
  }
  function replaceAllMailLog(list) {
    stmtClearMail.run();
    (list || []).slice(-2000).forEach(m => {
      if (m) stmtInsertMail.run(m.at || Date.now(), m.to || '', m.subject || '', m.kind || '', m.status || '', m.err || '');
    });
  }
  function loadMailLog(limit = 2000) {
    return stmtGetMail.all(limit).reverse().map(r => ({ at: r.at, to: r.to_addr, subject: r.subject, kind: r.kind, status: r.status, err: r.err }));
  }

  function setJobState(key, at) {
    stmtUpsertJobState.run(key, at);
  }
  function pruneJobStateBefore(cutoffAt) {
    return stmtPruneJobStateBefore.run(cutoffAt).changes;
  }
  function replaceAllJobState(map) {
    stmtClearJobState.run();
    Object.entries(map || {}).forEach(([k, v]) => { if (v != null) stmtUpsertJobState.run(k, +v); });
  }
  function loadJobState() {
    const out = {};
    for (const r of stmtGetJobState.all()) out[r.job_key] = r.ran_at;
    return out;
  }

  function addNotification(uid, n) {
    stmtUpsertNote.run(
      n.id, uid, n.at || Date.now(), n.kind || '', n.title || '', n.body || '',
      n.read ? 1 : 0, n.ref || '', n.archived ? 1 : 0
    );
    stmtTrimUserNotes.run(uid, uid, 200);
  }
  function syncUserNotifications(uid, list) {
    const run = db.transaction(() => {
      stmtDeleteUserNotes.run(uid);
      (list || []).slice(-200).forEach(n => {
        if (!n || !n.id) return;
        stmtUpsertNote.run(
          n.id, uid, n.at || Date.now(), n.kind || '', n.title || '', n.body || '',
          n.read ? 1 : 0, n.ref || '', n.archived ? 1 : 0
        );
      });
    });
    run();
  }
  function deleteUserNotifications(uid) {
    stmtDeleteUserNotes.run(uid);
  }
  function replaceAllNotifications(map, validUserIds) {
    stmtClearNotes.run();
    Object.entries(map || {}).forEach(([uid, list]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      (list || []).forEach(n => {
        if (!n || !n.id) return;
        stmtUpsertNote.run(
          n.id, uid, n.at || Date.now(), n.kind || '', n.title || '', n.body || '',
          n.read ? 1 : 0, n.ref || '', n.archived ? 1 : 0
        );
      });
      stmtTrimUserNotes.run(uid, uid, 200);
    });
  }
  function loadNotifications() {
    const out = {};
    for (const r of stmtGetNotes.all()) {
      const n = { id: r.id, at: r.at, kind: r.kind, title: r.title, body: r.body, read: !!r.read, ref: r.ref };
      if (r.archived) n.archived = true;
      (out[r.uid] = out[r.uid] || []).push(n);
    }
    return out;
  }

  function upsertAnnouncement(a) {
    stmtUpsertAnnounce.run(
      a.id, a.title, a.body, a.until || '', JSON.stringify(a.audience || {}), a.by || '', a.created || Date.now()
    );
  }
  function deleteAnnouncement(id) {
    stmtDeleteAnnounce.run(id);
  }
  function pruneAnnouncementsBefore(cutoffDate) {
    return stmtPruneAnnounceBefore.run(cutoffDate).changes;
  }
  function replaceAllAnnouncements(map) {
    stmtClearAnnounce.run();
    Object.values(map || {}).forEach(a => { if (a && a.id) upsertAnnouncement(a); });
  }
  function loadAnnouncements() {
    const out = {};
    for (const r of stmtGetAnnounce.all()) {
      out[r.id] = {
        id: r.id, title: r.title, body: r.body, until: r.until,
        audience: JSON.parse(r.audience_json || '{}'), by: r.by_uid, created: r.created
      };
    }
    return out;
  }

  function recordBackup(meta) {
    stmtUpsertBackupMeta.run(
      meta.filename,
      meta.kind || 'nightly',
      meta.createdAt || Date.now(),
      +meta.sizeBytes || 0,
      meta.encrypted ? 1 : 0,
      JSON.stringify(meta.recordCounts || {}),
      meta.note || ''
    );
  }
  function listBackups(limit = 30) {
    return stmtGetBackupMeta.all(limit).map(r => ({
      filename: r.filename,
      kind: r.kind,
      createdAt: r.created_at,
      sizeBytes: r.size_bytes,
      encrypted: !!r.encrypted,
      recordCounts: JSON.parse(r.record_counts_json || '{}'),
      note: r.note
    }));
  }
  function deleteBackupMeta(filename) {
    stmtDeleteBackupMeta.run(filename);
  }

  return {
    addAudit,
    pruneAuditBefore,
    replaceAllAudit,
    loadAudit,
    addMailLog,
    pruneMailBefore,
    replaceAllMailLog,
    loadMailLog,
    setJobState,
    pruneJobStateBefore,
    replaceAllJobState,
    loadJobState,
    addNotification,
    syncUserNotifications,
    deleteUserNotifications,
    replaceAllNotifications,
    loadNotifications,
    upsertAnnouncement,
    deleteAnnouncement,
    pruneAnnouncementsBefore,
    replaceAllAnnouncements,
    loadAnnouncements,
    recordBackup,
    listBackups,
    deleteBackupMeta
  };
};
