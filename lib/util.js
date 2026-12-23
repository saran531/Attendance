'use strict';
const crypto = require('crypto');

class UserErr extends Error { }
const need = (c, m) => { if (!c) throw new UserErr(m); };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s));
const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const num = (v, lo, hi, d) => { v = +v; return isFinite(v) && v !== null ? Math.min(hi, Math.max(lo, v)) : d; };
const uidNew = p => p + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const validTz = z => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch (e) { return false; } };
const isEmail = s => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s || '');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function distM(a, b) { const R = 6371e3, t = x => x * Math.PI / 180, dl = t(b.lat - a.lat), dn = t(b.lng - a.lng), h = Math.sin(dl / 2) ** 2 + Math.cos(t(a.lat)) * Math.cos(t(b.lat)) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
const fmtDist = m => m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
const cleanIp = ip => String(ip || '').replace(/^::ffff:/, '');
function ip4(ip) { const m = String(ip).match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/); return m ? ((+m[1] << 24) >>> 0) + (+m[2] << 16) + (+m[3] << 8) + +m[4] : null; }
/* Matches an address against exact IPs and IPv4 CIDR ranges such as 203.0.113.0/24. */
function ipAllowed(ip, list) {
  ip = cleanIp(ip); if (!Array.isArray(list) || !list.length) return true;
  return list.some(e => { e = String(e).trim(); if (!e) return false; if (!e.includes('/')) return cleanIp(e) === ip; const [b, bits] = e.split('/'), n = ip4(ip), bn = ip4(b), k = +bits; if (n == null || bn == null || !(k >= 0 && k <= 32)) return false; const mask = k === 0 ? 0 : (~0 << (32 - k)) >>> 0; return ((n & mask) >>> 0) === ((bn & mask) >>> 0); });
}
const validIpEntry = e => { e = String(e).trim(); if (/^[0-9a-fA-F:.]+$/.test(e) && !e.includes('/')) return true; const m = e.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/); return !!(m && ip4(m[1]) != null && +m[2] <= 32); };
/* Blocks webhook targets that are obviously internal. */
function publicHttps(u) { try { const x = new URL(u); if (x.protocol !== 'https:') return false; const h = x.hostname.toLowerCase(); if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false; const n = ip4(h); if (n != null) { const a = n >>> 24, b = (n >>> 16) & 255; if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return false; } if (h.includes(':')) return false; return true; } catch (e) { return false; } }
const b32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32enc(buf) { let bits = '', out = ''; for (const x of buf) bits += x.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += b32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; }
function b32dec(s) { let bits = ''; for (const c of String(s).toUpperCase().replace(/=+$/, '')) { const i = b32.indexOf(c); if (i < 0) continue; bits += i.toString(2).padStart(5, '0'); } const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); }
function totp(secret, ms, step = 30, digits = 6) { const c = Math.floor(ms / 1000 / step), b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(c)); const h = crypto.createHmac('sha1', b32dec(secret)).update(b).digest(), o = h[h.length - 1] & 15, v = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]; return String(v % 10 ** digits).padStart(digits, '0'); }
function totpOk(secret, code, ms = Date.now()) { code = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(code)) return false; for (const d of [-1, 0, 1]) if (safeEq(totp(secret, ms + d * 30000), code)) return true; return false; }
module.exports = { UserErr, need, isDate, isTime, str, num, uidNew, sha, validTz, isEmail, safeEq, distM, fmtDist, cleanIp, ipAllowed, validIpEntry, publicHttps, b32enc, b32dec, totp, totpOk };
