/* kit.js — shared helpers for the manager, HR and administrator pages: tables, form fields, dialogs, downloads and lookups.
   Pages call these through window.Kit. Every user-supplied string must go through esc() before it is put into HTML. */
'use strict';

(function () {
  const UI = window.UI;
  const U = window.AttUtil;
  const esc = s => UI.esc(s);
  const $ = id => document.getElementById(id);
  const App = () => window.App;
  const D = () => window.App.D;
  const C = () => window.App.C;
  const has = p => (UI.hasPerm ? UI.hasPerm(D(), p) : ((D().perms || []).includes('*') || (D().perms || []).includes(p)));
  const hasAny = list => list.some(has);
  const ROLE = { staff: 'Employee', manager: 'Manager', hr: 'HR', admin: 'Administrator' };
  const roleLabel = u => { if (!u) return ''; const r = u.roleId && (D().roles || {})[u.roleId]; return r ? r.name : ROLE[u.role] || u.role || ''; };
  const nameOf = id => (UI.person(D(), id).name) || '\u2013';
  const today = () => C().todayOf();
  const dlong = d => (d ? U.dlong(d) : '\u2013');
  const dshort = d => (d ? U.dshort(d) : '\u2013');
  const fmtH = h => U.fmtH(h || 0);
  const fmtD = n => U.fmtD(n || 0);
  const when = ms => { if (!ms) return '\u2013'; const d = new Date(ms); return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  const locs = () => Object.keys((D().settings || {}).locs || {});
  const depts = () => (D().settings || {}).depts || [];
  const shifts = () => (D().settings || {}).shifts || [];
  const shiftName = id => { const s = shifts().find(x => x.id === id); return s ? s.name : ''; };
  /* People the signed-in user can see, without themselves (managers see their team, HR their company, admins everyone). */
  const scopeUsers = (inactive) => Object.values(D().users || {}).filter(u => u.id !== D().me && !u.erased && (inactive || u.active !== false)).sort((a, b) => a.name.localeCompare(b.name));
  const allUsers = (inactive) => Object.values(D().users || {}).filter(u => !u.erased && (inactive || u.active !== false)).sort((a, b) => a.name.localeCompare(b.name));

  /* ---------- small html builders */
  const tag = (text, cls) => `<span class="tag ${cls || 't-mute'}">${esc(text)}</span>`;
  const statusTag = st => ({ approved: tag('Approved', 't-ok'), rejected: tag('Rejected', 't-no'), withdrawn: tag('Withdrawn', 't-mute'), pending: tag('Pending', 't-late'), pending2: tag('Final approval pending', 't-warn') }[st] || tag(st || 'Pending', 't-late'));
  const opts = (list, val) => list.map(o => { const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return `<option value="${esc(v)}"${String(v) === String(val ?? '') ? ' selected' : ''}>${esc(l)}</option>`; }).join('');
  let fieldSeq = 0;
  /* Associate the visible label with the field's first control without changing layout. */
  const field = (label, inner, cls) => {
    let id = '';
    const m = /<(input|select|textarea)\b([^>]*)>/i.exec(inner || '');
    if (m) {
      const idm = /\bid="([^"]+)"/i.exec(m[2]);
      if (idm) id = idm[1];
      else {
        id = 'kf-' + (++fieldSeq);
        inner = inner.slice(0, m.index) + '<' + m[1] + ' id="' + id + '"' + m[2] + '>' + inner.slice(m.index + m[0].length);
      }
    }
    return `<div${cls ? ` class="${cls}"` : ''}>${id ? `<label for="${esc(id)}">${esc(label)}</label>` : `<label>${esc(label)}</label>`}${inner}</div>`;
  };
  const input = (name, label, val, attrs, cls) => field(label, `<input name="${esc(name)}" value="${esc(val ?? '')}" ${attrs || ''}>`, cls);
  const select = (name, label, list, val, attrs, cls) => field(label, `<select name="${esc(name)}" ${attrs || ''}>${opts(list, val)}</select>`, cls);
  const textarea = (name, label, val, attrs, cls) => field(label, `<textarea name="${esc(name)}" rows="3" ${attrs || ''}>${esc(val ?? '')}</textarea>`, cls);
  const check = (name, label, on) => `<label class="ck"><input type="checkbox" name="${esc(name)}"${on ? ' checked' : ''}> ${esc(label)}</label>`;
  const peopleOpts = (list, blank) => (blank == null ? [] : [['', blank]]).concat(list.map(u => [u.id, u.name + (u.empId ? ' (' + u.empId + ')' : '')]));
  const empty = text => `<div class="empty">${esc(text)}</div>`;
  const banner = (html, kind) => `<div class="banner-inline ${kind || ''}">${html}</div>`;
  const personLink = id => (UI.person(D(), id).name ? `<button type="button" class="link" data-act="kitPerson" data-arg="${esc(id)}">${esc(nameOf(id))}</button>` : esc(nameOf(id)));

  /* cols: [{h:'Heading', v: row => html, cls:'n', l:'mobile label'}] — v returns trusted html (escape inside). */
  function table(cols, rows, o) {
    o = o || {}; if (!rows.length) return empty(o.empty || 'Nothing to show.');
    const head = cols.map(c => `<th${c.cls ? ` class="${c.cls}"` : ''}>${c.h}</th>`).join('');
    const body = rows.map((r, i) => `<tr${o.rowAttr ? ' ' + o.rowAttr(r, i) : ''}>${cols.map(c => `<td${c.cls ? ` class="${c.cls}"` : ''} data-l="${esc(c.l || c.h.replace(/<[^>]*>/g, ''))}">${c.v(r, i)}</td>`).join('')}</tr>`).join('');
    return `<div class="scroll"><table class="stack"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  const subtabs = (tabs, cur, act) => `<div class="subtabs" role="tablist">${tabs.map(t => `<button type="button" role="tab" data-act="${act}" data-arg="${esc(t[0])}" aria-selected="${t[0] === cur}">${esc(t[1])}${t[2] != null ? `<span class="count">${esc(t[2])}</span>` : ''}</button>`).join('')}</div>`;
  const kv = pairs => `<dl class="kv">${pairs.filter(p => p && p[1] !== undefined && p[1] !== '').map(p => `<dt>${esc(p[0])}</dt><dd>${p[2] ? p[1] : esc(p[1])}</dd>`).join('')}</dl>`;
  const bars = rows => { const max = Math.max(1, ...rows.map(r => r.v)); return `<div class="bars">${rows.map(r => `<div class="brow"><span>${esc(r.l)}</span><div class="btrack"><div class="bfill" style="width:${Math.round(r.v / max * 100)}%"></div></div><b>${esc(r.t != null ? r.t : r.v)}</b></div>`).join('')}</div>`; };

  /* ---------- reading forms */
  function read(form) {
    const o = {};
    Array.from(form.elements).forEach(el => {
      if (!el.name) return;
      if (el.type === 'checkbox') { if (el.name.endsWith('[]')) { const k = el.name.slice(0, -2); (o[k] = o[k] || []); if (el.checked) o[k].push(el.value); } else o[el.name] = el.checked; }
      else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
      else if (el.tagName === 'SELECT' && el.multiple) o[el.name] = Array.from(el.selectedOptions).map(x => x.value);
      else o[el.name] = el.value;
    });
    return o;
  }

  /* ---------- actions */
  const act = (type, p, o) => App().doAct(type, p || {}, o || {});
  const ok = r => !!r && r.ok !== false && !r.error;
  /* For dialogs: send and report success as true/false so the dialog stays open on an error.
     On success the dialog closes, so also show the server message as a page toast. */
  const send = async (type, p, msgId) => {
    const r = await act(type, p, { msgId: msgId || 'kitMsg' });
    if (ok(r)) { if (r.msg) toast(r.msg, 'ok'); return true; }
    return false;
  };
  const toast = (text, kind) => UI.msg('pageMsg', text, kind || 'ok');

  /* ---------- dialogs */
  let dlgSeq = 0;
  function modal(title, body, o) {
    o = o || {};
    const dlg = document.createElement('dialog'); dlg.className = 'kit' + (o.wide ? ' wide' : '');
    const headId = 'kd-' + (++dlgSeq);
    dlg.setAttribute('aria-labelledby', headId);
    dlg.innerHTML = `<form class="kit-form" novalidate><div class="kit-head"><h3 id="${headId}">${esc(title)}</h3><button type="button" class="iconbtn quiet" data-close aria-label="Close">${window.Icons ? window.Icons.svg('x', 18) : '\u00d7'}</button></div><div class="kit-body">${body}</div><div id="kitMsg" class="msg" hidden></div><div class="kit-foot">${o.hideCancel ? '' : '<button type="button" class="sec" data-close>' + esc(o.cancel || 'Cancel') + '</button>'}${o.onSubmit ? `<button type="submit" class="${o.danger ? 'no' : 'pri'}">${esc(o.submit || 'Save')}</button>` : ''}</div></form>`;
    document.body.appendChild(dlg);
    UI.a11y(dlg);
    const form = dlg.querySelector('form'), close = () => { try { dlg.close(); } catch (e) { } };
    dlg.addEventListener('close', () => dlg.remove());
    dlg.querySelectorAll('[data-close]').forEach(b => { b.onclick = close; });
    form.addEventListener('submit', async e => {
      e.preventDefault(); if (!o.onSubmit) return; const btn = form.querySelector('[type=submit]'); UI.busy(btn, true);
      try { const r = await o.onSubmit(read(form), form); if (r !== false) close(); }
      catch (err) { UI.msg('kitMsg', err.error || err.message || 'Something went wrong.', 'err'); }
      finally { UI.busy(btn, false); }
    });
    if (o.onOpen) o.onOpen(dlg, form);
    dlg.showModal();
    const first = form.querySelector('input:not([type=hidden]),select,textarea') || dlg.querySelector('[data-close]'); if (first) first.focus();
    return dlg;
  }
  const confirm = (title, text, label) => UI.confirm(title, text, label || 'Yes', 'Cancel');
  /* A dialog that asks for a short reason, resolving to the text or null. */
  const ask = (title, label, o) => new Promise(resolve => {
    o = o || {}; let done = false; const fin = v => { if (!done) { done = true; resolve(v); } };
    const dlg = modal(title, textarea('reason', label, '', o.required ? 'required' : ''), { submit: o.submit || 'Continue', onSubmit: async v => { if (o.required && !String(v.reason || '').trim()) { UI.msg('kitMsg', 'Please enter a reason.', 'err'); return false; } fin(String(v.reason || '').trim()); return true; } });
    dlg.addEventListener('close', () => fin(null));
  });

  /* ---------- files */
  function download(name, text, type) {
    const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const csvq = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toCsv = rows => '\ufeff' + rows.map(r => r.map(csvq).join(',')).join('\n');
  /* Minimal CSV reader for pasted or uploaded text (quotes, commas, new lines). */
  function parseCsv(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; } else cur += c;
    }
    row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row); return rows.map(r => r.map(x => x.trim()));
  }
  const readFile = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('Could not read the file.')); r.readAsText(file); });
  const exportUrl = (p) => '/api/export?' + Object.entries(p).filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  const months = (n) => { const out = []; let m = today().slice(0, 7); for (let i = 0; i < (n || 12); i++) { out.push(m); m = U.kAdd(m + '-01', -1).slice(0, 7); } return out; };
  const monthName = mk => { const [y, m] = mk.split('-'); return U.MON[+m - 1] + ' ' + y; };

  /* A pane that is built once: later renders only refresh the parts that carry data. */
  const build = (id, html) => { const p = $(id); if (p && !p.__built) { p.innerHTML = html; p.__built = true; } return p; };

  /* ---------- team snapshot (used by the manager dashboard, exceptions and the approvals inbox) */
  const decOf = (uid, k) => C().decOf(uid, k);
  const isPending = d => !d || d.status === 'pending2';

  /* Every request waiting for a decision from the signed-in person, across the people in scope. */
  function pendingItems() {
    const c = C(), st = D().settings || {}, items = [], tdy = today(), since = U.kAdd(tdy, -62);
    const people = scopeUsers().concat(has('*') && D().users[D().me] && !scopeUsers().length ? [D().users[D().me]] : []);
    people.forEach(u => {
      const id = u.id, add = (kind, key, label, detail, extra) => items.push(Object.assign({ uid: id, name: u.name, kind, key, label, detail, dec: decOf(id, key) }, extra || {}));
      c.leavesOf(id).forEach(l => { if (c.lvStatus(id, l) === 'pending') add('lv', 'lv_' + l.id, 'Leave', `${l.kind} · ${l.from === l.to ? dlong(l.from) : dshort(l.from) + ' \u2013 ' + dlong(l.to)}${l.part && l.part !== 'full' ? ' (' + l.part + ' half)' : ''}`, { at: l.created, ref: l, reason: l.reason }); });
      Object.values((D().corr || {})[id] || {}).forEach(r => { if (isPending(decOf(id, 'cr_' + r.id))) add('cr', 'cr_' + r.id, 'Correction', `${dlong(r.date)} · ${r.in}\u2013${r.out || '?'}`, { at: r.created, ref: r, reason: r.reason }); });
      c.reqsOf(id).forEach(q => { const s = c.rqStatus(id, q); if (s === 'pending' || s === 'pending2') add('rq', 'rq_' + q.id, { wfh: 'Work from home', onduty: 'On duty', permission: 'Short leave' }[q.kind], q.kind === 'permission' ? `${dlong(q.date)} ${q.from}\u2013${q.to}` : `${dshort(q.from)}${q.to !== q.from ? ' \u2013 ' + dlong(q.to) : ''}`, { at: q.created, ref: q, reason: q.reason }); });
      Object.values(c.recs(id)).forEach(r => {
        if (r.date < since || !r.out) return;
        if (st.otApproval && c.otRaw(r, id) > 0 && isPending(decOf(id, 'ot_' + r.date))) add('ot', 'ot_' + r.date, 'Overtime', `${dlong(r.date)} · ${fmtH(c.otRaw(r, id))} h`, { at: r.otReq || r.out, ref: r });
        if (st.toil && st.toilApproval && c.toilRaw(r, id) > 0 && isPending(decOf(id, 'co_' + r.date))) add('co', 'co_' + r.date, 'Comp-off', `${dlong(r.date)} · ${fmtD(c.toilRaw(r, id))} day`, { at: r.coReq || r.out, ref: r });
      });
    });
    return items.sort((a, b) => (a.at || 0) - (b.at || 0));
  }

  /* Status of everyone in scope today: present, late, on leave, absent, on break, not clocked in. */
  function todayBoard() {
    const c = C(), tdy = today();
    return scopeUsers().map(u => {
      const st = c.dayStatus(u.id, tdy), r = c.recs(u.id)[tdy], open = c.openRec(u.id), brk = open && (open.breaks || []).some(b => !b.e);
      let key = 'notin';
      if (st === 'leave') key = 'leave'; else if (st === 'holiday' || st === 'off') key = 'off'; else if (open) key = brk ? 'break' : (st === 'late' ? 'late' : 'in'); else if (r && r.in) key = st === 'late' ? 'late' : 'out';
      else if (st === 'absent') key = 'absent';
      return { u, key, r, open, st };
    });
  }

  UI.actions(document.body, { kitPerson: id => { if (has('people.view') || has('people.manage')) App().go('person', { id }); } });

  window.Kit = { esc, $, D, C, has, hasAny, ROLE, roleLabel, nameOf, today, dlong, dshort, fmtH, fmtD, when, locs, depts, shifts, shiftName, scopeUsers, allUsers,
    tag, statusTag, opts, field, input, select, textarea, check, peopleOpts, empty, banner, personLink, table, subtabs, kv, bars, read, act, ok, send, toast,
    modal, confirm, ask, download, csvq, toCsv, parseCsv, readFile, exportUrl, months, monthName, build, decOf, isPending, pendingItems, todayBoard };
})();
