'use strict';
const migrations = [
  require('./001_initial'),
  require('./002_emp_id_unique'),
  require('./003_role_based_users'),
  require('./004_correction_details')
];

function runMigrations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at INTEGER NOT NULL
  )`);

  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map(r => r.version)
  );

  const insert = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
  );

  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    const applyOne = db.transaction(() => {
      m.up(db);
      insert.run(m.version, m.name, Date.now());
    });
    applyOne();
  }
}

module.exports = { runMigrations, migrations };
