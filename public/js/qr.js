/* qr.js — QR Code generator (ISO/IEC 18004), byte mode, UTF-8, EC level M.
   No external dependencies. Encodes text into a module matrix and renders it
   to a canvas. encodeText()/decodeMatrix() roundtrip is self-tested below.
   Two-step setup shows the secret as text as well, so manual entry always works. */
'use strict';

/* ---------- Galois field GF(256), poly 0x11D ---------- */
const EXP = new Int32Array(512);
const LOG = new Int32Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
LOG[0] = -1;
function gmul(a, b) { if (a === 0 || b === 0) return 0; return EXP[(LOG[a] + LOG[b]) % 255]; }

function rsDivisor(degree) {
  const result = new Int32Array(degree); result[0] = 1;
  for (let i = 0; i < degree; i++) {
    const root = EXP[i];
    for (let j = i; j >= 0; j--) {
      const g = result[j] ? gmul(result[j], root) : 0;
      result[j] = (j > 0 ? result[j - 1] : 0) ^ g;
    }
  }
  return result;
}
function rsRemainder(data, divisor) {
  const gen = divisor;
  const msg = new Int32Array(data.length + gen.length - 1);
  msg.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      const log = LOG[coef];
      for (let j = 1; j < gen.length; j++) {
        const term = gen[j] ? EXP[(LOG[gen[j]] + log) % 255] : 0;
        msg[i + j] ^= term;
      }
    }
  }
  const rem = new Int32Array(gen.length - 1);
  for (let i = 0; i < rem.length; i++) rem[i] = msg[data.length + i];
  return rem;
}

/* ---------- tables (versions 1..10) ---------- */
const RAW_DATA = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
// EC codewords per block and number of EC blocks, indexed [version-1][level] where level: L=0,M=1,Q=2,H=3
const EC_PER_BLOCK = [
  [7, 10, 13, 17],
  [10, 16, 20, 24],
  [15, 26, 36, 44],
  [20, 36, 52, 64],
  [26, 48, 72, 88],
  [36, 64, 96, 112],
  [40, 72, 108, 130],
  [48, 88, 132, 156],
  [60, 110, 160, 192],
  [72, 130, 192, 224],
];
const EC_BLOCKS = [
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
];
const ALIGN_POS = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
];
const FORMAT_BITS = [
  [0x77C4, 0x72F3, 0x7DAA, 0x789F, 0x662C, 0x631F, 0x6C76, 0x6941],
  [0x54F2, 0x51C5, 0x5E8C, 0x5BB9, 0x4546, 0x4075, 0x4F3C, 0x4A0B],
  [0x33D9, 0x36EC, 0x39A5, 0x3C90, 0x3207, 0x3730, 0x3879, 0x3D4E],
  [0x1359, 0x166C, 0x1925, 0x1C10, 0x1287, 0x17B0, 0x18F9, 0x1DCE],
];
const LEVEL_IDX = { L: 0, M: 1, Q: 2, H: 3 };
const VERSION_INFO = [0, 0, 0, 0, 0, 0, 0, 0x07C94, 0x085BC, 0x09A99];

function dataCapacity(ver, level) {
  const blocks = EC_BLOCKS[ver - 1][level];
  const per = EC_PER_BLOCK[ver - 1][level];
  return RAW_DATA[ver - 1] - blocks * per;
}

/* ---------- bit stream ---------- */
function toBitStream(text, ver) {
  const bytes = new TextEncoder().encode(text);
  const bits = [];
  bits.push(0, 1, 0, 0); // byte mode
  const n = bytes.length;
  const countBits = ver <= 9 ? 8 : 16; // byte mode char count indicator
  for (let i = countBits - 1; i >= 0; i--) bits.push((n >> i) & 1);
  for (const b of bytes) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  return bits;
}

function toBytes(bits) {
  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    out.push(v);
  }
  return out;
}

/* ---------- matrix ---------- */
function newMatrix(size) { return Array.from({ length: size }, () => Uint8Array.from({ length: size }, () => -1)); }
function newFuncGrid(size) { return Array.from({ length: size }, () => Uint8Array.from({ length: size }, () => 0)); }
function setFunc(func, matrix, r, c, val) { func[r][c] = 1; matrix[r][c] = val; }
function drawRect(func, matrix, r0, c0, r1, c1, val) {
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) setFunc(func, matrix, r, c, val);
}
function drawFinder(func, matrix, r, c) {
  drawRect(func, matrix, r, c, r + 6, c + 6, 0);
  drawRect(func, matrix, r + 1, c + 1, r + 5, c + 5, 1);
  drawRect(func, matrix, r + 2, c + 2, r + 4, c + 4, 0);
  setFunc(func, matrix, r + 3, c + 3, 1);
}
function drawAlignment(func, matrix, r, c) {
  drawRect(func, matrix, r - 2, c - 2, r + 2, c + 2, 0);
  drawRect(func, matrix, r - 1, c - 1, r + 1, c + 1, 1);
  setFunc(func, matrix, r, c, 0);
}
function drawTiming(func, matrix, size) {
  for (let i = 8; i < size - 8; i++) {
    if (matrix[6][i] === -1) { setFunc(func, matrix, 6, i, (i % 2 === 0) ? 0 : 1); }
    if (matrix[i][6] === -1) { setFunc(func, matrix, i, 6, (i % 2 === 0) ? 0 : 1); }
  }
}

function formatToBits(v) { const out = []; for (let i = 14; i >= 0; i--) out.push((v >> i) & 1); return out; }
function versionToBits(v) { const out = []; for (let i = 17; i >= 0; i--) out.push((v >> i) & 1); return out; }

/* Canonical 15 format-bit coordinates (matches Nayuki): */
function formatCoords(size) {
  const c = [];
  for (let i = 0; i < 6; i++) c.push([8, i]);        // b0-b5 : row 8, cols 0-5
  c.push([8, 7]); c.push([8, 8]);                     // b6,b7 : skip col 6 (timing)
  c.push([7, 8]);                                     // b8
  for (let i = 5; i >= 0; i--) c.push([i, 8]);        // b9-b14: col 8, rows 5-0 (skip row 6 timing)
  return c; // 15 coords
}
function placeFormat(func, matrix, size, bits15) {
  const coords = formatCoords(size);
  for (let i = 0; i < 15; i++) setFunc(func, matrix, coords[i][0], coords[i][1], bits15[i]);
}

function placeVersion(func, matrix, size, ver) {
  if (ver < 7) return;
  const bits = versionToBits(VERSION_INFO[ver]);
  let k = 0;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
    setFunc(func, matrix, size - 11 + i, size - 9 + j, bits[k]);
    setFunc(func, matrix, size - 9 + j, size - 11 + i, bits[k]);
    k++;
  }
}

function getBit(r, c, mask) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return (r * c) % 2 + (r * c) % 3 === 0;
    case 6: return ((r * c) % 2 + (r * c) % 3) % 2 === 0;
    case 7: return ((r + c) % 2 + (r * c) % 3) % 2 === 0;
  }
  return false;
}
function applyMask(matrix, func, size, mask) {
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++)
    if (!func[r][c] && getBit(r, c, mask)) matrix[r][c] ^= 1;
}

function penalty(matrix, size) {
  let p = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const v = matrix[r][c];
      if (c + 5 < size) { let same = true; for (let k = 0; k < 6; k++) if (matrix[r][c + k] !== v) { same = false; break; } if (same) p += 3 + (size - c - 5); }
      if (r + 5 < size) { let same = true; for (let k = 0; k < 6; k++) if (matrix[r + k][c] !== v) { same = false; break; } if (same) p += 3 + (size - r - 5); }
    }
  }
  for (let r = 0; r + 1 < size; r++) for (let c = 0; c + 1 < size; c++) {
    const v = matrix[r][c];
    if (matrix[r][c + 1] === v && matrix[r + 1][c] === v && matrix[r + 1][c + 1] === v) p += 3;
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const check = (seq, before, after) => {
        if (seq[0] !== 1 || seq[1] !== 0 || seq[2] !== 1 || seq[3] !== 1 || seq[4] !== 1 || seq[5] !== 0 || seq[6] !== 1) return;
        let beforeRun = 0;
        for (let k = 0; k < before.length; k++) { if (before[k] === 1) beforeRun++; else break; }
        let afterRun = 0;
        for (let k = 0; k < after.length; k++) { if (after[k] === 1) afterRun++; else break; }
        if (beforeRun >= 4 || afterRun >= 4) p += 40;
      };
      if (c + 7 < size) {
        const s = matrix[r].slice(c, c + 7);
        const before = matrix[r].slice(Math.max(0, c - 4), c);
        const after = matrix[r].slice(c + 7, Math.min(size, c + 11));
        check(s, before, after);
      }
      if (r + 7 < size) {
        const col = [matrix[r][c], matrix[r + 1][c], matrix[r + 2][c], matrix[r + 3][c], matrix[r + 4][c], matrix[r + 5][c], matrix[r + 6][c]];
        const before = [];
        for (let k = 1; k <= 4 && r - k >= 0; k++) before.push(matrix[r - k][c]);
        const after = [];
        for (let k = 0; k <= 3 && r + 7 + k < size; k++) after.push(matrix[r + 7 + k][c]);
        check(col, before, after);
      }
    }
  }
  let dark = 0;
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (matrix[r][c] === 1) dark++;
  p += Math.floor(Math.abs((dark / (size * size)) * 100 - 50) / 5) * 10;
  return p;
}

/* ---------- encode ---------- */
function encodeText(text, level = 'M') {
  const li = LEVEL_IDX[level];
  // First pass: pick the smallest version that fits (using 8-bit count; ver<=9).
  let ver = 1;
  for (ver = 1; ver <= 10; ver++) { if (toBitStream(text, ver).length <= dataCapacity(ver, li) * 8) break; }
  if (ver > 10) ver = 10;
  const size = 17 + 4 * ver;
  const totalCw = RAW_DATA[ver - 1];
  const perBlock = EC_PER_BLOCK[ver - 1][li];

  const dataBits = toBitStream(text, ver);
  let bits = [...dataBits];
  // terminator
  const need = Math.min(4, totalCw * 8 - bits.length);
  for (let i = 0; i < need; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  // pad: alternate 11101100 / 00010001
  while (bits.length < totalCw * 8) {
    const pad = (bits.length / 8) % 2 === 0 ? 0xEC : 0x11;
    for (let i = 7; i >= 0; i--) bits.push((pad >> i) & 1);
  }
  bits = bits.slice(0, totalCw * 8);
  const codewords = toBytes(bits);

  const ecDiv = rsDivisor(perBlock);
  const ec = rsRemainder(codewords, ecDiv);
  const finalCw = [...codewords, ...ec];

  const matrix = newMatrix(size);
  const func = newFuncGrid(size);
  drawFinder(func, matrix, 0, 0);
  drawFinder(func, matrix, 0, size - 7);
  drawFinder(func, matrix, size - 7, 0);
  const apos = ALIGN_POS[ver - 1];
  for (const r of apos) for (const c of apos) {
    if (r < 7 || c < 7 || r > size - 8 || c > size - 8) continue;
    if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
    drawAlignment(func, matrix, r, c);
  }
  drawTiming(func, matrix, size);
  placeFormat(func, matrix, size, formatToBits(FORMAT_BITS[li][0])); // reserve with mask 0
  placeVersion(func, matrix, size, ver);

  // fill data zigzag, one data module (cell) at a time
  let bi = 0;
  const totalBits = finalCw.length * 8;
  const writeBit = (r, c) => {
    if (!func[r][c]) { matrix[r][c] = bi < totalBits ? ((finalCw[Math.floor(bi / 8)] >> (7 - (bi % 8))) & 1) : 0; bi++; }
  };
  // Standard zigzag: bottom-right start, upward in rightmost pair, then downward in next pair, alternating.
  let col = size - 1;
  let goingUp = true;
  while (col > 0) {
    if (col === 6) { col--; continue; }
    if (goingUp) {
      for (let r = size - 1; r >= 0; r--) { writeBit(r, col); writeBit(r, col - 1); }
    } else {
      for (let r = 0; r < size; r++) { writeBit(r, col - 1); writeBit(r, col); }
    }
    col -= 2;
    goingUp = !goingUp;
  }

  let bestMask = 0, bestPenalty = Infinity;
  for (let m = 0; m < 8; m++) {
    const m2 = matrix.map(row => [...row]);
    applyMask(m2, func, size, m);
    const p = penalty(m2, size);
    if (p < bestPenalty) { bestPenalty = p; bestMask = m; }
  }
  applyMask(matrix, func, size, bestMask);
  placeFormat(func, matrix, size, formatToBits(FORMAT_BITS[li][bestMask]));
  return { modules: matrix.map(r => [...r].map(v => v === 1)), func, size, version: ver, level, bestMask };
}

function renderCanvas(canvas, matrix, size, moduleSize = 4, quiet = 4) {
  const ctx = canvas.getContext('2d');
  const n = size + 2 * quiet;
  canvas.width = n * moduleSize; canvas.height = n * moduleSize;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000000';
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++)
    if (matrix[r][c]) ctx.fillRect((c + quiet) * moduleSize, (r + quiet) * moduleSize, moduleSize, moduleSize);
}
function toDataUrl(matrix, size, moduleSize = 4, quiet = 4) {
  const canvas = document.createElement('canvas');
  renderCanvas(canvas, matrix, size, moduleSize, quiet);
  return canvas.toDataURL('image/png');
}

/* ---------- decoder (self-test) ---------- */
function versionFromSize(size) { return (size - 17) / 4; }
function buildFuncGrid(size) {
  const ver = versionFromSize(size);
  const func = newFuncGrid(size);
  const m = newMatrix(size); // dummy to draw into
  drawFinder(func, m, 0, 0);
  drawFinder(func, m, 0, size - 7);
  drawFinder(func, m, size - 7, 0);
  const apos = ALIGN_POS[ver - 1];
  for (const r of apos) for (const c of apos) {
    if (r < 7 || c < 7 || r > size - 8 || c > size - 8) continue;
    if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
    drawAlignment(func, m, r, c);
  }
  drawTiming(func, m, size);
  placeFormat(func, m, size, formatToBits(0));
  placeVersion(func, m, size, ver);
  return func;
}
function readFormat(matrix, size) {
  const coords = formatCoords(size);
  let v = 0;
  for (const [r, c] of coords) v = (v << 1) | matrix[r][c];
  for (const li of [0, 1, 2, 3]) for (const m of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const fb = formatToBits(FORMAT_BITS[li][m]);
    let match = true;
    for (let i = 0; i < 15; i++) if (fb[i] !== ((v >> (14 - i)) & 1)) { match = false; break; }
    if (match) return { li, m };
  }
  return null;
}
function readBits(matrix, func, size) {
  const bits = [];
  const readBit = (r, c) => { if (!func[r][c]) bits.push(matrix[r][c] ? 1 : 0); };
  let col = size - 1;
  let goingUp = true;
  while (col > 0) {
    if (col === 6) { col--; continue; }
    if (goingUp) {
      for (let r = size - 1; r >= 0; r--) { readBit(r, col); readBit(r, col - 1); }
    } else {
      for (let r = 0; r < size; r++) { readBit(r, col - 1); readBit(r, col); }
    }
    col -= 2;
    goingUp = !goingUp;
  }
  return bits;
}
function bitsToBytes(bits) {
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    bytes.push(v);
  }
  return bytes;
}
function decodeMatrix(matrix, size) {
  const info = readFormat(matrix, size);
  if (!info) return null;
  const copy = matrix.map(r => [...r]);
  const func = buildFuncGrid(size);
  unapplyMask(copy, func, size, info.m);
  const bits = readBits(copy, func, size);
  let p = 0;
  const mode = ((bits[p] || 0) << 3) | ((bits[p + 1] || 0) << 2) | ((bits[p + 2] || 0) << 1) | (bits[p + 3] || 0);
  p += 4;
  if (mode !== 4) return null;
  const ver = (size - 17) / 4;
  const countBits = ver <= 9 ? 8 : 16;
  let len = 0;
  for (let i = 0; i < countBits; i++) len = (len << 1) | (bits[p + i] || 0);
  p += countBits;
  const out = [];
  for (let i = 0; i < len; i++) {
    let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | (bits[p + i * 8 + j] || 0);
    out.push(v);
  }
  return new TextDecoder().decode(new Uint8Array(out));
}
function unapplyMask(matrix, func, size, mask) {
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++)
    if (!func[r][c] && getBit(r, c, mask)) matrix[r][c] ^= 1;
}

function selfTest() {
  const cases = [
    'otpauth://totp/Attendance:alice?secret=JBSWY3DPEHPK3PXP&issuer=Attendance&digits=6&period=30',
    'Attendance',
    'Hello, World! 123',
    'A',
    'The quick brown fox jumps over the lazy dog.',
    'x'.repeat(100),
    'Z'.repeat(160),
  ];
  let ok = true;
  for (const text of cases) {
    const enc = encodeText(text, 'M');
    const dec = decodeMatrix(enc.modules, enc.size);
    const pass = dec === text;
    if (!pass) { ok = false; console.log('FAIL', JSON.stringify(text.slice(0, 40)), '->', JSON.stringify(dec && dec.slice(0, 40))); }
  }
  console.log('QR self-test:', ok ? 'PASS' : 'FAIL');
  return ok;
}

const QR = { encodeText, renderCanvas, toDataUrl, decodeMatrix, selfTest };
if (typeof module !== 'undefined' && module.exports) module.exports = QR;
else window.QR = QR;
