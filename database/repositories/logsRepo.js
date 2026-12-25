'use strict';
/* MongoDB repository for audit_logs, mail_logs, job_state, notifications,
   announcements, and backup_metadata. */

module.exports = function createLogsRepo(conn) {
  const sOpt = () => { const s = conn.getActiveSession(); return s ? { session: s } : {}; };
  const col = name => conn.collection(name);

  async function addAudit(entry) {
    const opts = sOpt();
    await col('audit_logs').insertOne({
      at: entry.at || Date.now(),
      by_uid: entry.by || '',
      action: entry.action || '',
      detail: String(entry.detail || '').slice(0, 300)
    }, opts);
  }
  async function pruneAuditBefore(cutoffAt) {
    return (await col('audit_logs').deleteMany({ at: { $lt: cutoffAt } }, sOpt())).deletedCount;
  }
  async function replaceAllAudit(list) {
    const opts = sOpt();
    await col('audit_logs').deleteMany({}, opts);
    const docs = (list || []).slice(-20000).filter(Boolean).map(a => ({
      at: a.at || Date.now(), by_uid: a.by || '', action: a.action || '', detail: String(a.detail || '').slice(0, 300)
    }));
    if (docs.length) await col('audit_logs').insertMany(docs, opts);
  }
  async function loadAudit(limit = 20000) {
    const rows = await col('audit_logs').find({}, sOpt()).sort({ at: -1, _id: -1 }).limit(limit).toArray();
    return rows.reverse().map(r => ({ at: r.at, by: r.by_uid || '', action: r.action, detail: r.detail || '' }));
  }

  async function addMailLog(entry) {
    await col('mail_logs').insertOne({
      at: entry.at || Date.now(),
      to_addr: entry.to || '',
      subject: entry.subject || '',
      kind: entry.kind || '',
      status: entry.status || '',
      err: entry.err || ''
    }, sOpt());
  }
  async function pruneMailBefore(cutoffAt) {
    return (await col('mail_logs').deleteMany({ at: { $lt: cutoffAt } }, sOpt())).deletedCount;
  }
  async function replaceAllMailLog(list) {
    const opts = sOpt();
    await col('mail_logs').deleteMany({}, opts);
    const docs = (list || []).slice(-2000).filter(Boolean).map(m => ({
      at: m.at || Date.now(), to_addr: m.to || '', subject: m.subject || '', kind: m.kind || '', status: m.status || '', err: m.err || ''
    }));
    if (docs.length) await col('mail_logs').insertMany(docs, opts);
  }
  async function loadMailLog(limit = 2000) {
    const rows = await col('mail_logs').find({}, sOpt()).sort({ at: -1, _id: -1 }).limit(limit).toArray();
    return rows.reverse().map(r => ({ at: r.at, to: r.to_addr || '', subject: r.subject || '', kind: r.kind || '', status: r.status || '', err: r.err || '' }));
  }

  async function setJobState(key, at) {
    await col('job_state').updateOne({ job_key: key }, { $set: { job_key: key, ran_at: +at } }, { upsert: true, ...sOpt() });
  }
  async function pruneJobStateBefore(cutoffAt) {
    return (await col('job_state').deleteMany({ ran_at: { $lt: cutoffAt } }, sOpt())).deletedCount;
  }
  async function replaceAllJobState(map) {
    const opts = sOpt();
    await col('job_state').deleteMany({}, opts);
    const docs = Object.entries(map || {}).filter(([, v]) => v != null).map(([k, v]) => ({ job_key: k, ran_at: +v }));
    if (docs.length) await col('job_state').insertMany(docs, opts);
  }
  async function loadJobState() {
    const out = {};
    for (const r of await col('job_state').find({}, sOpt()).toArray()) out[r.job_key] = r.ran_at;
    return out;
  }

  async function addNotification(uid, n) {
    const opts = sOpt();
    await col('notifications').updateOne(
      { uid, id: n.id },
      { $set: { id: n.id, uid, at: n.at || Date.now(), kind: n.kind || '', title: n.title || '', body: n.body || '', read: !!n.read, ref: n.ref || '', archived: !!n.archived } },
      { upsert: true, ...opts }
    );
    const extra = await col('notifications').find({ uid }, { projection: { _id: 1 }, ...opts }).sort({ at: -1, id: -1 }).skip(200).toArray();
    if (extra.length) await col('notifications').deleteMany({ _id: { $in: extra.map(x => x._id) } }, opts);
  }
  async function syncUserNotifications(uid, list) {
    const opts = sOpt();
    await col('notifications').deleteMany({ uid }, opts);
    const docs = (list || []).slice(-200).filter(n => n && n.id).map(n => ({
      id: n.id, uid, at: n.at || Date.now(), kind: n.kind || '', title: n.title || '', body: n.body || '', read: !!n.read, ref: n.ref || '', archived: !!n.archived
    }));
    if (docs.length) await col('notifications').insertMany(docs, opts);
  }
  async function deleteUserNotifications(uid) {
    await col('notifications').deleteMany({ uid }, sOpt());
  }
  async function replaceAllNotifications(map, validUserIds) {
    const opts = sOpt();
    await col('notifications').deleteMany({}, opts);
    const docs = [];
    for (const [uid, list] of Object.entries(map || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const n of (list || []).slice(-200)) {
        if (n && n.id) docs.push({ id: n.id, uid, at: n.at || Date.now(), kind: n.kind || '', title: n.title || '', body: n.body || '', read: !!n.read, ref: n.ref || '', archived: !!n.archived });
      }
    }
    if (docs.length) await col('notifications').insertMany(docs, opts);
  }
  async function loadNotifications() {
    const out = {};
    for (const r of await col('notifications').find({}, sOpt()).sort({ uid: 1, at: 1, id: 1 }).toArray()) {
      const n = { id: r.id, at: r.at, kind: r.kind || '', title: r.title || '', body: r.body || '', read: !!r.read, ref: r.ref || '' };
      if (r.archived) n.archived = true;
      (out[r.uid] = out[r.uid] || []).push(n);
    }
    return out;
  }

  async function upsertAnnouncement(a) {
    await col('announcements').updateOne(
      { id: a.id },
      { $set: { id: a.id, title: a.title, body: a.body, until: a.until || '', audience: a.audience || {}, by_uid: a.by || '', created: a.created || Date.now() } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteAnnouncement(id) {
    await col('announcements').deleteOne({ id }, sOpt());
  }
  async function pruneAnnouncementsBefore(cutoffDate) {
    return (await col('announcements').deleteMany({ until: { $ne: '', $lt: cutoffDate } }, sOpt())).deletedCount;
  }
  async function replaceAllAnnouncements(map) {
    const opts = sOpt();
    await col('announcements').deleteMany({}, opts);
    const docs = Object.values(map || {}).filter(a => a && a.id).map(a => ({
      id: a.id, title: a.title, body: a.body, until: a.until || '', audience: a.audience || {}, by_uid: a.by || '', created: a.created || Date.now()
    }));
    if (docs.length) await col('announcements').insertMany(docs, opts);
  }
  async function loadAnnouncements() {
    const out = {};
    for (const r of await col('announcements').find({}, sOpt()).toArray()) {
      out[r.id] = { id: r.id, title: r.title, body: r.body, until: r.until || '', audience: r.audience || {}, by: r.by_uid || '', created: r.created };
    }
    return out;
  }

  async function recordBackup(meta) {
    await col('backup_metadata').updateOne(
      { filename: meta.filename },
      { $set: { filename: meta.filename, kind: meta.kind || 'nightly', created_at: meta.createdAt || Date.now(), size_bytes: +meta.sizeBytes || 0, encrypted: !!meta.encrypted, record_counts: meta.recordCounts || {}, note: meta.note || '' } },
      { upsert: true, ...sOpt() }
    );
  }
  async function listBackups(limit = 30) {
    return (await col('backup_metadata').find({}, sOpt()).sort({ created_at: -1 }).limit(limit).toArray()).map(r => ({
      filename: r.filename, kind: r.kind, createdAt: r.created_at, sizeBytes: r.size_bytes, encrypted: !!r.encrypted, recordCounts: r.record_counts || {}, note: r.note || ''
    }));
  }
  async function deleteBackupMeta(filename) {
    await col('backup_metadata').deleteOne({ filename }, sOpt());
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
