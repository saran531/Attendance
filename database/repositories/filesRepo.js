'use strict';

module.exports = function createFilesRepo(db) {
  const stmtUpsert = db.prepare(`
    INSERT INTO files (id, uid, kind, ref_id, date, rel_path, orig_name, mime_type, size_bytes, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      uid = excluded.uid, kind = excluded.kind, ref_id = excluded.ref_id,
      date = excluded.date, rel_path = excluded.rel_path, orig_name = excluded.orig_name,
      mime_type = excluded.mime_type, size_bytes = excluded.size_bytes, created = excluded.created
  `);
  const stmtDeleteById = db.prepare('DELETE FROM files WHERE id = ?');
  const stmtDeleteByRef = db.prepare('DELETE FROM files WHERE kind = ? AND ref_id = ?');
  const stmtDeletePhoto = db.prepare("DELETE FROM files WHERE kind = 'photo' AND uid = ? AND date = ?");
  const stmtDeletePhotosBefore = db.prepare("DELETE FROM files WHERE kind = 'photo' AND date < ?");
  const stmtDeleteUserFiles = db.prepare('DELETE FROM files WHERE uid = ?');
  const stmtGetByUser = db.prepare('SELECT * FROM files WHERE uid = ? ORDER BY created DESC');
  const stmtGetAll = db.prepare('SELECT * FROM files ORDER BY created DESC');
  const stmtCount = db.prepare('SELECT COUNT(*) AS cnt FROM files');

  function upsert(f) {
    stmtUpsert.run(
      f.id,
      f.uid,
      f.kind,
      f.refId || '',
      f.date || '',
      f.relPath,
      f.origName || '',
      f.mimeType || '',
      +f.sizeBytes || 0,
      f.created || Date.now()
    );
  }

  function removeById(id) {
    stmtDeleteById.run(id);
  }

  function removeByRef(kind, refId) {
    stmtDeleteByRef.run(kind, refId);
  }

  function removePhoto(uid, date) {
    stmtDeletePhoto.run(uid, date);
  }

  function removePhotosBefore(cutoffDate) {
    return stmtDeletePhotosBefore.run(cutoffDate).changes;
  }

  function removeByUser(uid) {
    stmtDeleteUserFiles.run(uid);
  }

  function listByUser(uid) {
    return stmtGetByUser.all(uid);
  }

  function listAll() {
    return stmtGetAll.all();
  }

  function count() {
    return stmtCount.get().cnt;
  }

  return {
    upsert,
    removeById,
    removeByRef,
    removePhoto,
    removePhotosBefore,
    removeByUser,
    listByUser,
    listAll,
    count
  };
};
