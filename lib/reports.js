'use strict';
/* Report builder, exports (CSV, Excel, PDF) and saved/scheduled reports. Files are written here directly: no extra libraries. */
const zlib = require('zlib');
const { util: CU } = require('../public/core.js');
const { kAdd, monthEnd, fm, csvq, MON } = CU;
const { need, isDate, str, uidNew, isEmail, isTime } = require('./util');

const R = (key, label) => ({ key, label });
const SOURCES = {
  summary: { title: 'Attendance summary', cols: [R('emp', 'Employee ID'), R('name', 'Employee'), R('dept', 'Department'), R('region', 'Location'), R('wdays', 'Working days'), R('hol', 'Weekday holidays'), R('present', 'Days present'), R('late', 'Late arrivals'), R('lateMins', 'Late minutes'), R('leave', 'Leave days'), R('paidLv', 'Paid leave'), R('unpaidLv', 'Unpaid leave'), R('absent', 'Absent days'), R('halfDays', 'Half days'), R('shortDays', 'Short days'), R('lop', 'Loss-of-pay days'), R('payable', 'Payable days'), R('hours', 'Hours'), R('avg', 'Average hours per day'), R('ot', 'Overtime hours'), R('otW', 'Weighted overtime hours'), R('toil', 'Replacement leave earned'), R('rate', 'Attendance %')] },
  daily: { title: 'Daily attendance log', max: 93, cols: [R('date', 'Date'), R('emp', 'Employee ID'), R('name', 'Employee'), R('dept', 'Department'), R('region', 'Location'), R('status', 'Status'), R('in', 'In'), R('out', 'Out'), R('hours', 'Hours'), R('breakMin', 'Break (min)'), R('lateMin', 'Late (min)'), R('mode', 'Working from'), R('ot', 'Overtime hours'), R('note', 'Note')] },
  leave: { title: 'Leave requests', cols: [R('emp', 'Employee ID'), R('name', 'Employee'), R('dept', 'Department'), R('kind', 'Leave type'), R('from', 'From'), R('to', 'To'), R('days', 'Working days'), R('part', 'Part of day'), R('status', 'Status'), R('reason', 'Reason'), R('by', 'Decided by'), R('at', 'Decided on')] },
  overtime: { title: 'Overtime', cols: [R('date', 'Date'), R('emp', 'Employee ID'), R('name', 'Employee'), R('dept', 'Department'), R('worked', 'Hours worked'), R('ot', 'Overtime hours'), R('status', 'Approval'), R('by', 'Decided by')] },
  late: { title: 'Late arrivals', cols: [R('date', 'Date'), R('emp', 'Employee ID'), R('name', 'Employee'), R('dept', 'Department'), R('shift', 'Shift'), R('in', 'In'), R('lateMin', 'Late (min)')] },
  corrections: { title: 'Attendance corrections', cols: [R('date', 'Date'), R('emp', 'Employee ID'), R('name', 'Employee'), R('dept', 'Department'), R('kind', 'Type'), R('in', 'Requested In'), R('out', 'Requested Out'), R('reason', 'Reason'), R('status', 'Status'), R('by', 'Decided by'), R('comment', 'Comment')] },
  payroll: { title: 'Payroll attendance export', perm: 'payroll.view', cols: [R('month', 'Month'), R('emp', 'Employee ID'), R('name', 'Employee'), R('dept', 'Department'), R('region', 'Location'), R('wdays', 'Working days'), R('hol', 'Weekday holidays'), R('present', 'Days present'), R('paidLv', 'Paid leave'), R('unpaidLv', 'Unpaid leave'), R('absent', 'Absent days'), R('halfDays', 'Half days'), R('shortDays', 'Short days'), R('lateLop', 'Late-mark LOP days'), R('payable', 'Payable days'), R('late', 'Late arrivals'), R('lateMins', 'Late minutes'), R('hours', 'Total hours'), R('ot', 'Overtime hours'), R('otW', 'Weighted overtime hours'), R('offHours', 'Off-day hours'), R('toil', 'Replacement leave earned')] },
  yearly: { title: 'Year-end summary', cols: [R('emp', 'Employee ID'), R('name', 'Employee'), R('dept', 'Department'), R('region', 'Location'), ...MON.map((m, i) => R('m' + (i + 1), m + ' (days present)')), R('present', 'Days present'), R('late', 'Late arrivals'), R('leave', 'Leave days'), R('absent', 'Absent days'), R('hours', 'Hours'), R('ot', 'Overtime hours'), R('rate', 'Attendance %')] }
};
const PERIODS = ['custom', 'yesterday', 'last7', 'last30', 'thisMonth', 'lastMonth', 'ytd', 'thisYear', 'lastYear'];
const r2 = v => Math.round((+v || 0) * 100) / 100;

module.exports = function (X) {
  const C = X.C, D = () => X.D, reg = X.reg;
  function range(period, from, to, today) {
    const y = +today.slice(0, 4), m = today.slice(0, 7);
    switch (period) {
      case 'yesterday': return [kAdd(today, -1), kAdd(today, -1)]; case 'last7': return [kAdd(today, -7), kAdd(today, -1)]; case 'last30': return [kAdd(today, -30), kAdd(today, -1)];
      case 'thisMonth': return [m + '-01', today]; case 'lastMonth': { const pm = kAdd(m + '-01', -1).slice(0, 7); return [pm + '-01', monthEnd(pm)]; }
      case 'ytd': return [y + '-01-01', today]; case 'thisYear': return [y + '-01-01', y + '-12-31']; case 'lastYear': return [(y - 1) + '-01-01', (y - 1) + '-12-31'];
    }
    return [from, to];
  }
  function cleanSpec(actor, s) {
    s = s || {}; const src = SOURCES[s.source]; need(src, 'Pick a report type.'); const period = PERIODS.includes(s.period) ? s.period : 'custom', today = C.todayOf(actor), [from, to] = range(period, s.from, s.to, today);
    need(isDate(from) && isDate(to) && to >= from, 'Pick a valid date range.'); need(to <= kAdd(today, 366), 'The end date is too far ahead.'); const span = (Date.parse(to) - Date.parse(from)) / 864e5; need(span <= 400, 'Pick a range of up to about 13 months.'); need(!src.max || span <= src.max, `${src.title} covers up to ${src.max} days at a time.`);
    need(!src.perm || X.has(actor, src.perm), 'You do not have access to that report.'); const f = s.filters || {}, filters = {}; if (f.dept) filters.dept = str(f.dept, 40); if (f.region) filters.region = str(f.region, 40); if (f.role) filters.role = str(f.role, 20); if (f.uid) filters.uid = str(f.uid, 40); if (f.status) filters.status = str(f.status, 20);
    const keys = src.cols.map(c => c.key), columns = (Array.isArray(s.columns) ? s.columns : []).filter(k => keys.includes(k)); return { source: s.source, period, from: period === 'custom' ? from : undefined, to: period === 'custom' ? to : undefined, filters, columns: columns.length ? columns : keys, _from: from, _to: to };
  }
  function idsFor(actor, f, from, to) {
    return X.visibleIds(actor).filter(id => { const u = D().users[id]; if (!u || u.erased) return false; if (f.dept && u.dept !== f.dept) return false; if (f.region && u.region !== f.region) return false; if (f.role && u.role !== f.role) return false; if (f.uid && id !== f.uid) return false;
      const j = C.joined(id), ex = C.exitOf(id); if (j && j > to) return false; if (ex && ex < from) return false; return u.active !== false || !!ex || Object.keys(C.recs(id)).some(k => k >= from && k <= to); });
  }
  const hm = (ms, id) => ms ? C.hmOf(ms, id) : '';
  function build(actor, spec) {
    const sp = cleanSpec(actor, spec), src = SOURCES[sp.source], from = sp._from, to = sp._to, ids = idsFor(actor, sp.filters, from, to).sort((a, b) => C.nm(a).localeCompare(C.nm(b))); let rows = [];
    const who = id => { const u = D().users[id]; return { emp: u.empId || '', name: u.name, dept: u.dept || '', region: u.region || '' }; };
    if (sp.source === 'summary') rows = ids.map(id => { const p = C.personRange(id, from, to); return { ...who(id), wdays: p.wdays, hol: p.hol, present: p.present, late: p.late, lateMins: p.lateMins, leave: r2(p.leave), paidLv: r2(p.paidLv), unpaidLv: r2(p.unpaidLv), absent: p.absent, halfDays: p.halfDays, shortDays: p.shortDays, lop: r2(p.lop), payable: r2(p.payable), hours: r2(p.hours), avg: r2(p.avg), ot: r2(p.ot), otW: r2(p.otW), toil: r2(p.toil), rate: p.rate == null ? '' : Math.round(p.rate * 100) }; });
    else if (sp.source === 'daily') ids.forEach(id => { for (let k = from; k <= to; k = kAdd(k, 1)) { const st = C.dayStatus(id, k), r = C.recs(id)[k]; if (!r && ['future', 'before', 'after', 'off', 'holiday'].includes(st) && !(st === 'holiday' || st === 'off')) continue; if (!r && st === 'off') continue; if (sp.filters.status && st !== sp.filters.status) continue;
      rows.push({ date: k, ...who(id), status: st, in: r ? hm(r.in, id) : '', out: r && r.out ? hm(r.out, id) : '', hours: r ? r2(C.hoursOf(r, id)) : '', breakMin: r ? Math.round(C.breakMin(r, id)) : '', lateMin: r ? C.lateMin(r, id) : '', mode: r ? r.mode || '' : '', ot: r ? r2(C.otCounted(r, id)) : '', note: r ? r.note || '' : '' }); } });
    else if (sp.source === 'leave') ids.forEach(id => C.leavesOf(id).filter(l => l.from <= to && l.to >= from).forEach(l => { const st = C.lvStatus(id, l); if (sp.filters.status && st !== sp.filters.status) return; const d = C.decOf(id, 'lv_' + l.id) || {}; rows.push({ ...who(id), kind: l.kind, from: l.from, to: l.to, days: r2(C.leaveDays(id, l, l.from, l.to)), part: l.part === 'am' ? 'Morning' : l.part === 'pm' ? 'Afternoon' : 'Full day', status: st, reason: l.reason || '', by: d.by ? C.nm(d.by) : '', at: d.at ? new Date(d.at).toISOString().slice(0, 10) : '' }); }));
    else if (sp.source === 'overtime') ids.forEach(id => Object.values(C.recs(id)).filter(r => r.date >= from && r.date <= to && C.otRaw(r, id) > 0).forEach(r => { const d = C.decOf(id, 'ot_' + r.date) || {}, st = !D().settings.otApproval ? 'auto' : d.status || 'pending'; if (sp.filters.status && st !== sp.filters.status) return; rows.push({ date: r.date, ...who(id), worked: r2(C.hoursOf(r, id)), ot: r2(C.otRaw(r, id)), status: st, by: d.by ? C.nm(d.by) : '' }); }));
    else if (sp.source === 'late') ids.forEach(id => Object.values(C.recs(id)).filter(r => r.date >= from && r.date <= to && C.isLate(r, id)).forEach(r => rows.push({ date: r.date, ...who(id), shift: C.shiftLabel(id, r.date), in: hm(r.in, id), lateMin: C.lateMin(r, id) })));
    else if (sp.source === 'corrections') ids.forEach(id => Object.values((D().corr || {})[id] || {}).filter(r => r.date >= from && r.date <= to).forEach(r => { const d = C.decOf(id, 'cr_' + r.id) || {}; const st = d.status || 'pending'; if (sp.filters.status && st !== sp.filters.status) return; rows.push({ date: r.date, ...who(id), kind: r.kind || 'time', in: r.in, out: r.out || '', reason: r.reason || '', status: st, by: d.by ? C.nm(d.by) : '', comment: d.comment || '' }); }));
    else if (sp.source === 'payroll') { const allow = new Set(ids), vis = new Set(X.visibleIds(actor)); for (let mk = from.slice(0, 7); mk <= to.slice(0, 7); mk = kAdd(mk + '-01', 32).slice(0, 7)) { const per = D().payroll[mk]; if (per && per.status === 'locked' && Array.isArray(per.snapshot) && X.payrollRows) { X.payrollRows(mk).filter(row => (allow.has(row.id) || (vis.has(row.id) && !sp.filters.dept && !sp.filters.region && !sp.filters.role && !sp.filters.uid)) && (!sp.filters.dept || row.dept === sp.filters.dept) && (!sp.filters.region || row.region === sp.filters.region) && (!sp.filters.role || (D().users[row.id] && D().users[row.id].role === sp.filters.role)) && (!sp.filters.uid || row.id === sp.filters.uid)).forEach(row => rows.push(row)); } else C.payrollIds(mk).filter(i => allow.has(i) || (vis.has(i) && !sp.filters.dept && !sp.filters.region && !sp.filters.role && !sp.filters.uid)).filter(i => D().users[i] && !D().users[i].erased).sort((a, b) => C.nm(a).localeCompare(C.nm(b))).forEach(id => { if (sp.filters.dept && D().users[id].dept !== sp.filters.dept) return; if (sp.filters.region && D().users[id].region !== sp.filters.region) return; if (sp.filters.role && D().users[id].role !== sp.filters.role) return; const p = C.personMonth(id, mk); rows.push({ month: mk, ...who(id), wdays: p.wdays, hol: p.hol, present: p.present, paidLv: r2(p.paidLv), unpaidLv: r2(p.unpaidLv), absent: p.absent, halfDays: p.halfDays, shortDays: p.shortDays, lateLop: r2(p.lateLop), payable: r2(p.payable), late: p.late, lateMins: p.lateMins, hours: r2(p.hours), ot: r2(p.ot), otW: r2(p.otW), offHours: r2(p.offHours), toil: r2(p.toil) }); }); } }
    else if (sp.source === 'yearly') { const y = from.slice(0, 4); rows = ids.map(id => { const o = { ...who(id) }; for (let m = 1; m <= 12; m++) { const mk = y + '-' + String(m).padStart(2, '0'), p = C.personMonth(id, mk); o['m' + m] = mk > C.todayOf(id).slice(0, 7) ? '' : p.present; } const t = C.personRange(id, y + '-01-01', y + '-12-31'); return { ...o, present: t.present, late: t.late, leave: r2(t.leave), absent: t.absent, hours: r2(t.hours), ot: r2(t.ot), rate: t.rate == null ? '' : Math.round(t.rate * 100) }; }); }
    const cols = sp.columns.map(k => src.cols.find(c => c.key === k)); need(rows.length <= 100000, 'That report is too large. Narrow the dates or filters.');
    return { title: src.title, subtitle: `${from} to ${to}${D().settings.org ? ' · ' + D().settings.org : ''}`, columns: cols, rows, spec: sp, from, to };
  }

  // ---------- file writers
  const csvOut = rep => '\ufeff' + [rep.columns.map(c => csvq(c.label)).join(','), ...rep.rows.map(r => rep.columns.map(c => typeof r[c.key] === 'number' ? r[c.key] : csvq(r[c.key])).join(','))].join('\r\n');
  const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const out = [], cen = []; let off = 0; const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    files.forEach(([name, data]) => { const nb = Buffer.from(name), db = Buffer.isBuffer(data) ? data : Buffer.from(data), crc = crc32(db), cmp = zlib.deflateRawSync(db), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(cmp.length, 18); h.writeUInt32LE(db.length, 22); h.writeUInt16LE(nb.length, 26);
      out.push(h, nb, cmp); const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(cmp.length, 20); c.writeUInt32LE(db.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42); cen.push(c, nb); off += 30 + nb.length + cmp.length; });
    const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16); return Buffer.concat([...out, cd, e]);
  }
  const xe = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const colName = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  function xlsxOut(rep) {
    const head = rep.columns.map((c, i) => `<c r="${colName(i)}1" s="1" t="inlineStr"><is><t>${xe(c.label)}</t></is></c>`).join('');
    const body = rep.rows.map((r, ri) => `<row r="${ri + 2}">` + rep.columns.map((c, i) => { const v = r[c.key], ref = colName(i) + (ri + 2); if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`; if (v === '' || v == null) return ''; return `<c r="${ref}" t="inlineStr"><is><t>${xe(String(v).replace(/^([=+\-@])/, "'$1"))}</t></is></c>`; }).join('') + '</row>').join('');
    const widths = rep.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(40, Math.max(10, c.label.length + 2, ...rep.rows.slice(0, 200).map(r => String(r[c.key] ?? '').length + 2)))}" customWidth="1"/>`).join('');
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths}</cols><sheetData><row r="1">${head}</row>${body}</sheetData></worksheet>`;
    const name = xe(rep.title.replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31));
    return zip([['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ['xl/worksheets/sheet1.xml', sheet]]);
  }
  /* A plain table PDF (A4 landscape, built-in Helvetica). Characters outside Latin-1 are shown as "?". */
  function pdfOut(rep) {
    const W = 842, H = 595, M = 28, FS = 7, LH = 11, CW = 3.7, usable = W - 2 * M, cols = rep.columns;
    const lens = cols.map(c => Math.min(28, Math.max(c.label.length * .85, ...rep.rows.slice(0, 300).map(r => String(r[c.key] ?? '').length), 4)));
    const tot = lens.reduce((a, b) => a + b, 0), widths = lens.map(l => Math.max(26, usable * l / tot)), perPage = Math.floor((H - 2 * M - 40) / LH) - 1, lat = s => String(s ?? '').replace(/[^\x20-\x7e\xa0-\xff]/g, '?').replace(/[\\()]/g, m => '\\' + m);
    const cut = (s, w) => { s = String(s ?? ''); const n = Math.max(1, Math.floor(w / CW) - 1); return s.length > n ? s.slice(0, n - 1) + '.' : s; };
    const pages = []; for (let i = 0; i < Math.max(1, rep.rows.length); i += perPage) pages.push(rep.rows.slice(i, i + perPage)); const objs = [];
    const add = s => { objs.push(s); return objs.length; }; add('<< /Type /Catalog /Pages 2 0 R >>'); add(''); add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'); const kids = [];
    pages.forEach((rows, pi) => {
      let s = `BT /F2 12 Tf ${M} ${H - M - 8} Td (${lat(rep.title)}) Tj ET\nBT /F1 8 Tf ${M} ${H - M - 22} Td (${lat(rep.subtitle)}   ·   Page ${pi + 1} of ${pages.length}) Tj ET\n`, y = H - M - 44, x = M;
      cols.forEach((c, i) => { s += `BT /F2 ${FS} Tf ${x} ${y} Td (${lat(cut(c.label, widths[i]))}) Tj ET\n`; x += widths[i]; }); s += `${M} ${y - 3} m ${W - M} ${y - 3} l 0.6 w S\n`; y -= LH + 2;
      rows.forEach(r => { x = M; cols.forEach((c, i) => { const v = r[c.key]; s += `BT /F1 ${FS} Tf ${x} ${y} Td (${lat(cut(v, widths[i]))}) Tj ET\n`; x += widths[i]; }); y -= LH; });
      if (!rep.rows.length) s += `BT /F1 9 Tf ${M} ${y} Td (No data for this report.) Tj ET\n`; const cid = add(`<< /Length ${Buffer.byteLength(s, 'latin1')} >>\nstream\n${s}endstream`); kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`));
    });
    objs[1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`; let out = '%PDF-1.4\n'; const offs = []; objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xr = Buffer.byteLength(out, 'latin1'); out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`; return Buffer.from(out, 'latin1');
  }
  const MIME = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' };
  function file(actor, spec, fmt) {
    fmt = ['csv', 'xlsx', 'pdf'].includes(fmt) ? fmt : 'csv'; const rep = build(actor, spec), base = (rep.title + '-' + rep.from + '-to-' + rep.to).replace(/[^A-Za-z0-9._-]+/g, '-').toLowerCase();
    const buf = fmt === 'csv' ? Buffer.from(csvOut(rep)) : fmt === 'xlsx' ? xlsxOut(rep) : pdfOut(rep); return { buf, mime: MIME[fmt], name: base + '.' + fmt, rep };
  }
  /* Same as the old payroll CSV but for any month, built from the report engine (used by the monthly email job). */
  X.reportFile = file; X.reportBuild = build; X.reportSources = SOURCES; X.reportPeriods = PERIODS;

  // ---------- saved and scheduled reports
  reg('reportRun', 'reports.view', async c => { const rep = build(c.uid, c.p.spec || (D().reports[c.p.id] || {}).spec); return { data: { title: rep.title, subtitle: rep.subtitle, columns: rep.columns, rows: rep.rows.slice(0, 2000), total: rep.rows.length } }; });
  reg('reportSave', 'reports.view', async c => {
    const p = c.p, name = str(p.name, 60); need(name, 'Give the report a name.'); const spec = cleanSpec(c.uid, p.spec), old = p.id && D().reports[p.id]; need(!old || old.owner === c.uid || X.has(c.uid, '*'), 'That report belongs to someone else.');
    const sch = p.schedule || {}, schedule = { on: false }; if (sch.on) { const to = X.splitMails(sch.to); need(to.length, 'Enter at least one email address for the schedule.'); need(['daily', 'weekly', 'monthly'].includes(sch.freq), 'Pick how often to send.'); need(isTime(sch.at || '08:00'), 'Pick a valid time.'); need(['csv', 'xlsx', 'pdf'].includes(sch.fmt || 'xlsx'), 'Pick a file type.');
      need(X.has(c.uid, 'reports.export') || SOURCES[spec.source].perm == null, 'You cannot schedule that report.'); Object.assign(schedule, { on: true, freq: sch.freq, at: sch.at || '08:00', dow: Math.min(6, Math.max(0, +sch.dow || 1)), dom: Math.min(28, Math.max(1, +sch.dom || 1)), to: to.join(', '), fmt: sch.fmt || 'xlsx' }); }
    const id = old ? old.id : uidNew('RP'); delete spec._from; delete spec._to;
    const rec = { id, name, owner: old ? old.owner : c.uid, spec, schedule, created: old ? old.created : Date.now() };
    await X.tx(async () => { D().reports[id] = rec; await X.repos.payroll.upsertReport(rec); await X.audit(c.uid, 'Report saved', name); });
    return { msg: 'Saved.', data: { id } };
  });
  reg('reportDel', 'reports.view', async c => { const r = D().reports[c.p.id]; need(r && (r.owner === c.uid || X.has(c.uid, '*')), 'Not found.'); await X.tx(async () => { delete D().reports[c.p.id]; await X.repos.payroll.deleteReport(c.p.id); }); return {}; });
  void isEmail; void fm;
};
