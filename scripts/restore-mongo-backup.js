#!/usr/bin/env node
'use strict';
/*
 * Validates and restores a MongoDB archive backup (.mongo.json or .mongo.enc)
 * into the configured MongoDB database (MONGODB_URI / MONGODB_DB_NAME).
 *
 * Usage:
 *   node scripts/restore-mongo-backup.js <backup.mongo.enc|backup.mongo.json> [--db twin_nova_people] [--uri mongodb+srv://...]
 */
const fs = require('fs');
const path = require('path');
const { createMongoConnection } = require('../database/connection');
const { initializeDatabase } = require('../database/initialize');
const backup = require('../database/backup');

function loadEnv() {
  const env = { ...process.env };
  try {
    fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n').forEach(l => {
      const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && env[m[1]] == null) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
  } catch (e) { }
  return env;
}

function parseArgs(argv) {
  const out = { file: '', dbName: '', uri: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--db' && argv[i + 1]) out.dbName = argv[++i];
    else if (a === '--uri' && argv[i + 1]) out.uri = argv[++i];
    else if (!out.file) out.file = a;
  }
  return out;
}

async function restoreMongoBackup(backupFile, opts = {}) {
  const env = loadEnv();
  const absFile = path.resolve(backupFile);
  if (!fs.existsSync(absFile)) throw new Error('Backup file not found: ' + absFile);

  const rawBuf = fs.readFileSync(absFile);
  let jsonBuf = rawBuf;
  if (rawBuf.subarray(0, 7).toString() === 'ATTENC1') {
    const pass = backup.requireBackupPassphrase(opts.passphrase || env);
    jsonBuf = backup.decryptBuf(rawBuf, pass);
  }
  const archive = JSON.parse(jsonBuf.toString('utf8'));
  const check = backup.validateMongoArchive(archive);

  const conn = createMongoConnection(env, {
    uri: opts.uri || env.MONGODB_URI,
    dbName: opts.dbName || env.MONGODB_DB_NAME
  });
  try {
    await initializeDatabase(conn);
    await backup.restoreMongoArchiveToConn(conn, archive);
    return { ok: true, dbName: conn.dbName, ...check };
  } finally {
    await conn.close();
  }
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.file) {
    console.error('Usage: node scripts/restore-mongo-backup.js <backup.mongo.enc|backup.mongo.json> [--db name] [--uri uri]');
    process.exit(1);
  }
  restoreMongoBackup(args.file, args)
    .then(res => console.log('MongoDB restore succeeded:', JSON.stringify(res)))
    .catch(err => {
      console.error('MongoDB restore failed:', err.message);
      process.exit(1);
    });
}

module.exports = { restoreMongoBackup };
