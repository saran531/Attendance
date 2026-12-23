'use strict';

module.exports = {
  version: 4,
  name: 'correction_details',
  up(db) {
    const cols = new Set(db.prepare('PRAGMA table_info(attendance_corrections)').all().map(c => c.name));
    if (!cols.has('kind')) {
      db.exec("ALTER TABLE attendance_corrections ADD COLUMN kind TEXT NOT NULL DEFAULT 'time'");
    }
    if (!cols.has('cert_json')) {
      db.exec('ALTER TABLE attendance_corrections ADD COLUMN cert_json TEXT');
    }
  }
};
