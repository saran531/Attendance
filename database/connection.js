'use strict';
/* Centralized MongoDB Atlas connection manager using the official mongodb Node.js driver.
   - Enforces a single reusable MongoClient per process with connection pooling.
   - Requires MONGODB_URI explicitly (never falls back to SQLite, JSON, or in-memory storage).
   - Redacts credentials from every logged or thrown error message.
   - Provides AsyncLocalStorage-scoped sessions for multi-document ACID transactions. */
const { AsyncLocalStorage } = require('async_hooks');
const dns = require('dns');
const net = require('net');
const { MongoClient } = require('mongodb');

const DEFAULT_DB_NAME = 'twin_nova_people';
const sessionStore = new AsyncLocalStorage();

function parseDnsServers(rawValue) {
  const raw = String(rawValue || '').trim();
  if (!raw) return [];
  const servers = raw.split(',').map(s => s.trim()).filter(Boolean);
  for (const addr of servers) {
    if (!net.isIP(addr)) {
      throw new Error(`Invalid DNS_SERVERS entry "${addr}". Use comma-separated IPv4 or IPv6 addresses (for example: 8.8.8.8,8.8.4.4).`);
    }
  }
  return servers;
}

function applyDnsServers(env = process.env) {
  const servers = parseDnsServers(env && env.DNS_SERVERS);
  if (!servers.length) return { applied: false, servers: [] };
  dns.setServers(servers);
  return { applied: true, servers };
}

function redactMongoUri(text) {
  return String(text || '')
    .replace(/(mongodb(?:\+srv)?:\/\/)([^/@\s]+@)/gi, '$1***:***@')
    .replace(/(password|pwd|pass)=([^&\s]+)/gi, '$1=***');
}

function isLocalhostUri(uri) {
  try {
    const m = String(uri).match(/^mongodb:\/\/([^/]+)/i);
    if (!m) return false;
    const hostPart = m[1].includes('@') ? m[1].split('@').pop() : m[1];
    return hostPart.split(',').every(h => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(h.trim()));
  } catch (e) {
    return false;
  }
}

function validateMongoUri(rawUri, env = process.env) {
  const uri = String(rawUri || '').trim();
  if (!uri) {
    throw new Error(
      'MONGODB_URI is not configured. Set MONGODB_URI (and optionally MONGODB_DB_NAME) in your .env file before starting Twin Nova People. ' +
      'No local SQLite, JSON, or in-memory database fallback is permitted.'
    );
  }
  if (!/^mongodb(\+srv)?:\/\//i.test(uri)) {
    throw new Error('MONGODB_URI must start with mongodb:// or mongodb+srv://.');
  }
  // Require secure Atlas SRV/TLS connections for non-local hosts.
  const isSrv = /^mongodb\+srv:\/\//i.test(uri);
  const isLocal = isLocalhostUri(uri);
  const allowInsecureLocal = env.MONGODB_ALLOW_INSECURE_LOCAL === '1';
  if (!isSrv && !isLocal && !/[?&](tls|ssl)=true/i.test(uri) && !allowInsecureLocal) {
    throw new Error('Non-local MongoDB connections must use mongodb+srv:// (Atlas) or enable TLS (tls=true).');
  }
  return uri;
}

function resolveDbName(env = process.env, rawUri = '') {
  const explicit = String(env.MONGODB_DB_NAME || '').trim();
  if (explicit) return explicit;
  try {
    const m = String(rawUri || '').match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i);
    if (m && m[1]) return decodeURIComponent(m[1]);
  } catch (e) { }
  return DEFAULT_DB_NAME;
}

function getActiveSession() {
  return sessionStore.getStore() || null;
}

function createMongoConnection(env = process.env, opts = {}) {
  applyDnsServers(env);
  const uri = validateMongoUri(opts.uri !== undefined ? opts.uri : env.MONGODB_URI, env);
  const dbName = String(opts.dbName || resolveDbName(env, uri)).trim() || DEFAULT_DB_NAME;
  const isLocal = isLocalhostUri(uri);
  const isSrv = /^mongodb\+srv:\/\//i.test(uri);

  let client = null;
  let db = null;
  let connectPromise = null;
  let connected = false;
  let closing = false;
  let lastError = '';
  let supportsTx = null;

  const clientOpts = {
    maxPoolSize: Math.max(5, +env.MONGODB_MAX_POOL_SIZE || 20),
    minPoolSize: Math.max(0, +env.MONGODB_MIN_POOL_SIZE || 1),
    serverSelectionTimeoutMS: Math.max(2000, +opts.serverSelectionTimeoutMS || +env.MONGODB_SERVER_SELECTION_TIMEOUT_MS || 10000),
    connectTimeoutMS: Math.max(2000, +opts.connectTimeoutMS || +env.MONGODB_CONNECT_TIMEOUT_MS || 10000),
    socketTimeoutMS: Math.max(5000, +opts.socketTimeoutMS || +env.MONGODB_SOCKET_TIMEOUT_MS || 30000),
    retryWrites: true,
    retryReads: true,
    appName: 'twin-nova-people'
  };
  if (isSrv || (!isLocal && env.MONGODB_ALLOW_INSECURE_LOCAL !== '1')) {
    clientOpts.tls = true;
  }

  async function connect() {
    if (connected && client && db) return db;
    if (connectPromise) return connectPromise;
    closing = false;

    connectPromise = (async () => {
      try {
        const c = new MongoClient(uri, clientOpts);
        c.on('error', err => {
          lastError = redactMongoUri(err && err.message ? err.message : err);
          connected = false;
          console.error('[mongodb] Client error:', lastError);
        });
        c.on('close', () => {
          if (!closing) {
            connected = false;
            console.warn('[mongodb] Connection closed.');
          }
        });
        c.on('serverHeartbeatFailed', ev => {
          lastError = redactMongoUri(ev && ev.failure ? ev.failure.message : 'heartbeat failed');
          if (!closing) console.warn('[mongodb] Heartbeat failed:', lastError);
        });
        c.on('serverHeartbeatSucceeded', () => {
          connected = true;
          lastError = '';
        });

        await c.connect();
        const targetDb = c.db(dbName);
        await targetDb.command({ ping: 1 });

        // Detect replica set / Atlas transaction support once.
        try {
          const hello = await targetDb.command({ hello: 1 });
          supportsTx = !!(hello && (hello.setName || hello.msg === 'isdbgrid'));
        } catch (e) {
          supportsTx = false;
        }

        client = c;
        db = targetDb;
        connected = true;
        lastError = '';
        return db;
      } catch (err) {
        connected = false;
        lastError = redactMongoUri(err && err.message ? err.message : err);
        throw new Error(`Failed to connect to MongoDB database "${dbName}": ${lastError}`);
      } finally {
        connectPromise = null;
      }
    })();

    return connectPromise;
  }

  function getDb() {
    if (!db) throw new Error('MongoDB is not initialized. Call connect() before running queries.');
    return db;
  }

  function getClient() {
    if (!client) throw new Error('MongoDB client is not initialized.');
    return client;
  }

  function collection(name) {
    return getDb().collection(name);
  }

  async function ping() {
    try {
      if (!db) await connect();
      await db.command({ ping: 1 });
      connected = true;
      lastError = '';
      return true;
    } catch (err) {
      connected = false;
      lastError = redactMongoUri(err && err.message ? err.message : err);
      return false;
    }
  }

  async function dbSizeBytes() {
    try {
      const stats = await getDb().stats();
      return Math.max(0, +(stats.dataSize || 0) + +(stats.indexSize || 0));
    } catch (e) {
      return 0;
    }
  }

  async function withTransaction(fn) {
    const existing = getActiveSession();
    if (existing) return fn(existing);
    if (!client) await connect();

    if (!supportsTx) {
      // Standalone mongod does not support multi-document transactions; execute sequentially.
      return fn(null);
    }

    const session = client.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await sessionStore.run(session, () => fn(session));
      }, {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' }
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async function close() {
    closing = true;
    connected = false;
    const c = client;
    client = null;
    db = null;
    if (c) {
      try { await c.close(); } catch (e) { }
    }
  }

  function safeHostLabel() {
    try {
      const m = uri.match(/^(mongodb(?:\+srv)?:\/\/)(?:[^/@\s]+@)?([^/?]+)/i);
      return m ? `${m[1]}${m[2]}/${dbName}` : dbName;
    } catch (e) {
      return dbName;
    }
  }

  return {
    dbName,
    connect,
    getDb,
    getClient,
    collection,
    ping,
    dbSizeBytes,
    withTransaction,
    getActiveSession,
    close,
    isConnected: () => connected,
    supportsTransactions: () => !!supportsTx,
    lastError: () => lastError,
    safeHostLabel,
    redactMongoUri
  };
}

module.exports = {
  DEFAULT_DB_NAME,
  parseDnsServers,
  applyDnsServers,
  redactMongoUri,
  validateMongoUri,
  resolveDbName,
  getActiveSession,
  createMongoConnection
};
