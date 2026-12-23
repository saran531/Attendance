/* pages/reports.js — report builder with preview, CSV / Excel / PDF downloads, saved reports and schedules (reports and team reports). */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
const PERIOD_LABEL = { custom: 'Custom dates', yesterday: 'Yesterday', last7: 'Last 7 days', last30: 'Last 30 days', thisMonth: 'This month', lastMonth: 'Last month', ytd: 'Year to date', thisYear: 'This year', lastYear: 'Last year' };
const PRESETS = [
  ['Daily team attendance', { source: 'daily', period: 'yesterday' }], ['Weekly attendance', { source: 'summary', period: 'last7' }], ['Monthly attendance', { source: 'summary', period: 'thisMonth' }],
  ['Late arrivals', { source: 'late', period: 'last30' }], ['Absence and leave', { source: 'leave', period: 'thisMonth' }], ['Overtime', { source: 'overtime', period: 'lastMonth' }], ['Attendance trend (year)', { source: 'yearly', period: 'thisYear' }],
];
const st = { source: 'summary', period: 'thisMonth', from: '', to: '', dept: '', region: '', status: '', cols: null };
let result = null;

const sources = () => D().reportSources || {};
const spec = () => ({ source: st.source, period: st.period, from: st.period === 'custom' ? st.from : undefined, to: st.period === 'custom' ? st.to : undefined, filters: { dept: st.dept, region: st.region, status: st.status }, columns: st.cols && st.cols.length ? st.cols : [] });
const params = (fmt) => ({ source: st.source, period: st.period, from: st.period === 'custom' ? st.from : '', to: st.period === 'custom' ? st.to : '', dept: st.dept, region: st.region, status: st.status, cols: (st.cols || []).join(','), fmt });
const statusFilter = () => ['leave', 'overtime'].includes(st.source);

function render(d) {
  const route = App.S && App.S.route; void route;
  const pane = document.getElementById(document.getElementById('p-reports').hidden ? 'p-team-reports' : 'p-reports');
  const src = sources()[st.source] || Object.values(sources())[0]; if (!sources()[st.source]) st.source = Object.keys(sources())[0];
  const cols = (src && src.columns) || [], chosen = st.cols || cols.map(c => c.key);
  const saved = d.reports || [];
  pane.innerHTML = `
    <div class="card"><div class="sec-head"><h2>Reports</h2></div>
      <div class="btnrow" style="margin-bottom:12px">${PRESETS.filter(p => sources()[p[1].source]).map((p, i) => `<button type="button" class="sec sm" data-act="preset" data-arg="${i}">${esc(p[0])}</button>`).join('')}</div>
      <div class="form-grid">
        <div><label>Report</label><select data-f="source">${Kit.opts(Object.entries(sources()).map(([k, v]) => [k, v.title]), st.source)}</select></div>
        <div><label>Period</label><select data-f="period">${Kit.opts(Object.entries(PERIOD_LABEL).filter(([k]) => (d.reportPeriods || Object.keys(PERIOD_LABEL)).includes(k)), st.period)}</select></div>
        ${st.period === 'custom' ? `<div><label>From</label><input data-f="from" type="date" value="${esc(st.from)}"></div><div><label>To</label><input data-f="to" type="date" value="${esc(st.to)}"></div>` : ''}
        <div><label>Department</label><select data-f="dept">${Kit.opts([['', 'All']].concat(Kit.depts()), st.dept)}</select></div>
        <div><label>Location</label><select data-f="region">${Kit.opts([['', 'All']].concat(Kit.locs()), st.region)}</select></div>
        ${statusFilter() ? `<div><label>Status</label><select data-f="status">${Kit.opts([['', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']], st.status)}</select></div>` : ''}
      </div>
      <details style="margin-top:10px"><summary>Columns (${chosen.length} of ${cols.length})</summary><div class="btnrow" style="margin-top:8px">${cols.map(c => `<label class="ck"><input type="checkbox" data-col="${esc(c.key)}" ${chosen.includes(c.key) ? 'checked' : ''}> ${esc(c.label)}</label>`).join('')}</div></details>
      <div class="btnrow" style="margin-top:12px"><button type="button" class="pri" data-act="run">Run report</button><button type="button" class="sec" data-act="dl" data-arg="csv">CSV</button><button type="button" class="sec" data-act="dl" data-arg="xlsx">Excel</button><button type="button" class="sec" data-act="dl" data-arg="pdf">PDF</button><button type="button" class="sec" data-act="save">Save or schedule</button>
      ${Kit.has('reports.view') && d.mailReady ? '<button type="button" class="link" data-act="weekly">Email weekly summary</button>' : ''}</div></div>
    ${result ? `<div class="card"><h2>${esc(result.title)}</h2><p class="note" style="margin:0 0 8px">${esc(result.subtitle)} \u00b7 ${result.total} row${result.total === 1 ? '' : 's'}${result.total > 200 ? ' (first 200 shown, download for all)' : ''}</p>${Kit.table(result.columns.map(c => ({ h: esc(c.label), l: c.label, v: r => esc(r[c.key] == null ? '' : r[c.key]) })), result.rows.slice(0, 200), { empty: 'No rows for this selection.' })}</div>` : ''}
    <div class="card"><h2>Saved reports</h2>${Kit.table([{ h: 'Name', v: r => `<span class="strong">${esc(r.name)}</span>` }, { h: 'Report', v: r => esc((sources()[r.spec.source] || {}).title || r.spec.source) }, { h: 'Period', v: r => esc(PERIOD_LABEL[r.spec.period] || r.spec.period) },
      { h: 'Schedule', v: r => (r.schedule && r.schedule.on ? Kit.tag(`${r.schedule.freq} \u00b7 ${r.schedule.fmt}`, 't-blue') + `<div class="mute" style="font-size:12px">to ${esc(r.schedule.to)}</div>` : '<span class="mute">Not scheduled</span>') },
      { h: '', v: r => `<span class="stack-btn"><button type="button" class="link sm" data-act="runSaved" data-arg="${esc(r.id)}">Run</button><button type="button" class="link sm" data-act="dlSaved" data-arg="${esc(r.id)}">Download</button><button type="button" class="link sm" data-act="editSaved" data-arg="${esc(r.id)}">Schedule</button><button type="button" class="link sm" data-act="delSaved" data-arg="${esc(r.id)}">Delete</button></span>` }], saved, { empty: 'Nothing saved yet. Save a report to rerun it or email it on a schedule.' })}</div>`;
  bind(pane);
}

function saveDialog(rep) {
  const s = (rep && rep.schedule) || {}, name = rep ? rep.name : '';
  Kit.modal(rep ? 'Edit saved report' : 'Save report', `${Kit.input('name', 'Name', name, 'required')}
    <label class="ck"><input type="checkbox" name="on" ${s.on ? 'checked' : ''}> Email this report on a schedule</label>
    <div class="form-grid">${Kit.select('freq', 'How often', [['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']], s.freq || 'weekly')}${Kit.input('at', 'At', s.at || '08:00', 'type="time"')}${Kit.select('dow', 'Day of week (weekly)', [[1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday'], [0, 'Sunday']], s.dow == null ? 1 : s.dow)}${Kit.input('dom', 'Day of month (monthly)', s.dom || 1, 'type="number" min="1" max="28"')}
      ${Kit.input('to', 'Send to (emails, comma separated)', s.to || '', '', 'span2')}${Kit.select('fmt', 'File type', [['xlsx', 'Excel'], ['csv', 'CSV'], ['pdf', 'PDF']], s.fmt || 'xlsx')}</div>
    ${D().mailReady ? '' : '<p class="note" style="margin:0">Email is not set up on the server, so scheduled reports cannot be sent yet.</p>'}`,
  { onSubmit: v => Kit.send('reportSave', { id: rep ? rep.id : undefined, name: v.name, spec: rep ? rep.spec : spec(), schedule: { on: v.on, freq: v.freq, at: v.at, dow: v.dow, dom: v.dom, to: v.to, fmt: v.fmt } }) });
}

function bind(pane) {
  if (pane.__b) return; pane.__b = true;
  pane.addEventListener('change', e => {
    const t = e.target, k = t.getAttribute && t.getAttribute('data-f'), col = t.getAttribute && t.getAttribute('data-col');
    if (k) { st[k] = t.value; if (k === 'source') { st.cols = null; st.status = ''; result = null; } if (k === 'period' || k === 'source') render(D()); }
    if (col) { const all = ((sources()[st.source] || {}).columns || []).map(c => c.key); const cur = new Set(st.cols || all); if (t.checked) cur.add(col); else cur.delete(col); st.cols = all.filter(x => cur.has(x)); }
  });
  UI.actions(pane, {
    preset: i => { const p = PRESETS.filter(x => sources()[x[1].source])[+i]; Object.assign(st, { dept: '', region: '', status: '', cols: null }, p[1]); result = null; render(D()); },
    run: async () => { const res = await Kit.act('reportRun', { spec: spec() }); if (Kit.ok(res)) { result = res.data; render(D()); } },
    dl: fmt => { location.href = Kit.exportUrl(params(fmt)); },
    save: () => saveDialog(null),
    runSaved: async id => { const res = await Kit.act('reportRun', { id }); if (Kit.ok(res)) { result = res.data; render(D()); } },
    dlSaved: id => { location.href = Kit.exportUrl({ id }); },
    editSaved: id => saveDialog((D().reports || []).find(r => r.id === id)),
    delSaved: async id => { if (await Kit.confirm('Delete saved report', 'Delete this saved report and its schedule?', 'Delete')) Kit.act('reportDel', { id }); },
    weekly: () => { const to = window.AttUtil.kAdd(Kit.today(), -1), from = window.AttUtil.kAdd(to, -6); Kit.modal('Email weekly summary', `<p style="margin:0">Sends the team summary for ${esc(Kit.dshort(from))} \u2013 ${esc(Kit.dlong(to))}.</p>${Kit.input('recipients', 'Send to (emails, comma separated)', '', 'required')}`, { submit: 'Send', onSubmit: v => Kit.send('weeklySend', { from, to, recipients: v.recipients }) }); },
  });
}

/* Both menu entries share one builder; each has its own pane, so render into whichever is open. */
const draw = d => { if (!(d && d.auth)) return; const open = !document.getElementById('p-reports').hidden || !document.getElementById('p-team-reports').hidden; if (open) render(d); };
App.registerRoute('reports', { render: draw });
App.registerRoute('team-reports', { render: draw });
