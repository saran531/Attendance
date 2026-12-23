#!/usr/bin/env node
'use strict';
/* Decrypts an encrypted nightly backup so it can be restored from Admin → Data.
   Usage:  BACKUP_PASSPHRASE=your-passphrase node scripts/decrypt-backup.js data/backups/db-2026-12-01.json.enc [output.json] */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const [file, out] = process.argv.slice(2), pass = process.env.BACKUP_PASSPHRASE;
if (!file || !pass) { console.error('Usage: BACKUP_PASSPHRASE=... node scripts/decrypt-backup.js <file.json.enc> [output.json]'); process.exit(1); }
try {
  const buf = fs.readFileSync(file); if (buf.subarray(0, 7).toString() !== 'ATTENC1') throw new Error('This is not an encrypted backup file.');
  const key = crypto.scryptSync(pass, buf.subarray(7, 23), 32), d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(23, 35)); d.setAuthTag(buf.subarray(35, 51));
  const plain = Buffer.concat([d.update(buf.subarray(51)), d.final()]), target = out || path.join(path.dirname(file), path.basename(file).replace(/\.enc$/, ''));
  fs.writeFileSync(target, plain); console.log('Wrote ' + target);
} catch (e) { console.error('Could not decrypt: ' + (e.message.includes('auth') ? 'wrong passphrase or damaged file.' : e.message)); process.exit(1); }
