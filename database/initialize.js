'use strict';
/* MongoDB initialization: connects, verifies ping, creates collections/validators/indexes,
   and records the schema migration marker. NEVER inserts demo accounts or sample business data. */
const { ensureCollectionsAndIndexes } = require('./indexes');

const SCHEMA_VERSION = 1;
const SCHEMA_NAME = 'mongodb_atlas_baseline';

async function initializeDatabase(conn) {
  const db = await conn.connect();
  await ensureCollectionsAndIndexes(db);

  const migCol = db.collection('schema_migrations');
  const existing = await migCol.findOne({ version: SCHEMA_VERSION });
  if (!existing) {
    try {
      await migCol.insertOne({
        version: SCHEMA_VERSION,
        name: SCHEMA_NAME,
        applied_at: Date.now()
      });
    } catch (e) {
      if (!e || e.code !== 11000) throw e;
    }
  }

  return db;
}

module.exports = { SCHEMA_VERSION, SCHEMA_NAME, initializeDatabase };
