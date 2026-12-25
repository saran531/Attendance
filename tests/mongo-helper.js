'use strict';
/* Shared disposable MongoDB replica-set helper for automated backend & browser E2E tests.
   Uses mongodb-memory-server MongoMemoryReplSet so multi-document ACID transactions,
   partial unique indexes, TTL indexes, and connection pooling are genuinely tested. */
const { MongoMemoryReplSet } = require('mongodb-memory-server');

async function startTestMongo(dbName = 'twin_nova_test') {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ dbName }]
  });
  const uri = replSet.getUri(dbName);
  return {
    uri,
    dbName,
    replSet,
    env: {
      MONGODB_URI: uri,
      MONGODB_DB_NAME: dbName,
      MONGODB_ALLOW_INSECURE_LOCAL: '1',
      // Prevent automated tests from ever inheriting real SMTP credentials from local .env.
      SMTP_HOST: '',
      SMTP_PORT: '',
      SMTP_USER: '',
      SMTP_PASS: '',
      MAIL_FROM: ''
    },
    async stop() {
      try { await replSet.stop(); } catch (e) { }
    }
  };
}

module.exports = { startTestMongo };
