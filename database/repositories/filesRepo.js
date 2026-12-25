'use strict';
/* MongoDB repository for uploaded file metadata (photos, certificates, documents). */

module.exports = function createFilesRepo(conn) {
  const sOpt = () => { const s = conn.getActiveSession(); return s ? { session: s } : {}; };
  const col = () => conn.collection('files');

  async function upsert(f) {
    await col().updateOne(
      { id: f.id },
      {
        $set: {
          id: f.id,
          uid: f.uid,
          kind: f.kind,
          ref_id: f.refId || '',
          date: f.date || '',
          rel_path: f.relPath,
          orig_name: f.origName || '',
          mime_type: f.mimeType || '',
          size_bytes: +f.sizeBytes || 0,
          created: f.created || Date.now()
        }
      },
      { upsert: true, ...sOpt() }
    );
  }

  async function removeById(id) {
    await col().deleteOne({ id }, sOpt());
  }

  async function removeByRef(kind, refId) {
    await col().deleteMany({ kind, ref_id: refId }, sOpt());
  }

  async function removePhoto(uid, date) {
    await col().deleteMany({ kind: 'photo', uid, date }, sOpt());
  }

  async function removePhotosBefore(cutoffDate) {
    return (await col().deleteMany({ kind: 'photo', date: { $lt: cutoffDate } }, sOpt())).deletedCount;
  }

  async function removeByUser(uid) {
    await col().deleteMany({ uid }, sOpt());
  }

  async function listByUser(uid) {
    return col().find({ uid }, sOpt()).sort({ created: -1 }).toArray();
  }

  async function listAll() {
    return col().find({}, sOpt()).sort({ created: -1 }).toArray();
  }

  async function count() {
    return col().countDocuments({}, sOpt());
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
