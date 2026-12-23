'use strict';
/* Built-in assistant ("how many leaves do I have?", "apply for leave tomorrow", "clock me in").
   It runs on this server with the same permission checks as the screens: no outside AI service is called. Actions need a YES. */
const { util: CU } = require('../public/core.js');
const { kAdd, dow, dshort, dlong, fmtD, fmtH, pct, DOW } = CU;
const { str } = require('./util');

const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
const DAYS = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
const p2 = n => String(n).padStart(2, '0');

module.exports = function (X) {
  const C = X.C, pending = new Map();
  function parseDates(text, today) {
    const t = text.toLowerCase(), found = [], y = +today.slice(0, 4); let m;
    const push = (idx, k) => found.push({ idx, k });
    const rx = [
      [/\b(\d{4})-(\d{2})-(\d{2})\b/g, a => a[0]],
      [/\bday after tomorrow\b/g, () => kAdd(today, 2)], [/\btomorrow\b/g, () => kAdd(today, 1)], [/\btoday\b/g, () => today],
      [/\b(?:next|this|coming)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thur?s?|fri|sat)\b/g, a => { let d = DAYS[a[1]], k = kAdd(today, 1); while (dow(k) !== d) k = kAdd(k, 1); if (/next/.test(a[0]) && k <= kAdd(today, 6) && dow(today) !== d) k = kAdd(k, 7); return k; }],
      [/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\b(?!\d)/g, a => { const yy = a[3] ? (+a[3] < 100 ? 2000 + +a[3] : +a[3]) : y; const k = `${yy}-${p2(a[2])}-${p2(a[1])}`; return !a[3] && k < today ? `${yy + 1}-${p2(a[2])}-${p2(a[1])}` : k; }],
      [/\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b/g, a => { const mo = MONTHS[a[2]], k = `${y}-${p2(mo)}-${p2(a[1])}`; return k < today ? `${y + 1}-${p2(mo)}-${p2(a[1])}` : k; }],
      [/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\s+(\d{1,2})(?:st|nd|rd|th)?\b/g, a => { const mo = MONTHS[a[1]], k = `${y}-${p2(mo)}-${p2(a[2])}`; return k < today ? `${y + 1}-${p2(mo)}-${p2(a[2])}` : k; }]
    ];
    const taken = [];
    rx.forEach(([re, fn]) => { while ((m = re.exec(t))) { if (taken.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue; const k = fn(m); if (k && !isNaN(Date.parse(k))) { taken.push([m.index, m.index + m[0].length]); push(m.index, k); } } });
    found.sort((a, b) => a.idx - b.idx); if (!found.length) return null; const n = t.match(/\bfor\s+(\d{1,2})\s+days?\b/); let from = found[0].k, to = found.length > 1 ? found[1].k : from; if (n && found.length === 1) to = kAdd(from, Math.max(0, +n[1] - 1)); if (to < from) [from, to] = [to, from]; return { from, to };
  }
  function pickType(text) {
    const t = text.toLowerCase(), types = C.ltypes().filter(x => !x.toil); if (!types.length) return { none: true };
    const syn = { sick: /sick|ill|unwell|fever|medical/, medical: /sick|medical|doctor|hospital/, casual: /casual/, annual: /annual|vacation|holiday|trip/, privilege: /privilege|earned/, unpaid: /unpaid|without pay/ };
    const hit = types.filter(x => { const n = x.name.toLowerCase(); if (t.includes(n)) return true; return Object.keys(syn).some(k => n.includes(k) && syn[k].test(t)); });
    if (hit.length === 1) return { type: hit[0] }; if (types.length === 1) return { type: types[0] }; return { ask: types };
  }
  const myLeaveText = uid => {
    const y = C.todayOf(uid).slice(0, 4), rows = C.ltypes().map(t => { const b = C.balance(uid, t, y, true); return b.unlimited ? `${t.name}: no limit (${fmtD(b.used)} used)` : `${t.name}: ${fmtD(Math.max(0, b.left))} left of ${fmtD(b.ent + b.carry)}`; });
    return rows.length ? `Your leave balance for ${y} (including pending requests):\n` + rows.join('\n') : 'No leave types are set up yet. Ask your admin to add them.';
  };
  async function exec(uid, pend, ip) {
    const me = X.D.users[uid], h = X.actions[pend.type]; if (!h) return 'Sorry, I cannot do that.'; try { const r = await h.fn({ uid, me, p: pend.p, ip: ip || '', req: null, sess: null }); return (r && r.msg) || 'Done.'; } catch (e) { if (e instanceof X.U.UserErr) return 'I could not do that: ' + e.message; throw e; }
  }
  async function ask(uid, text, ip) {
    text = str(text, 300); const t = text.toLowerCase().trim(), me = X.D.users[uid], today = C.todayOf(uid), pend = pending.get(uid);
    if (pend && pend.exp > Date.now()) {
      if (/^(yes|y|yeah|yep|confirm|confirmed|ok|okay|sure|do it|go ahead|please do)\b/.test(t)) { pending.delete(uid); return { reply: await exec(uid, pend, ip) }; }
      if (/^(no|n|nope|cancel|stop|never ?mind)\b/.test(t)) { pending.delete(uid); return { reply: 'Okay, I cancelled that.' }; }
    } else pending.delete(uid);
    if (!t) return { reply: 'Ask me about your leave balance, attendance, holidays or approvals, or say "apply for leave tomorrow".' };
    if (/\bclock(?:ed)?[\s-]*(in|out)\b|\bpunch\s*(in|out)\b|\bcheck[\s-]*(in|out)\b/.test(t) && !/\b(am i|have i|did i|what|when)\b/.test(t)) {
      const open = C.openRec(uid), s = X.D.settings; if (!open && /out/.test(t)) return { reply: 'You are not clocked in right now.' };
      if (s.geo === 'require' || s.selfie === 'require') return { reply: 'Clocking in needs your location or a photo here, so please use the Clock in / out screen.' };
      pending.set(uid, { type: 'punch', p: { mode: 'Office' }, exp: Date.now() + 5 * 6e4 }); return { reply: `Clock ${open ? 'out' : 'in'} now? Reply YES to confirm.`, confirm: true };
    }
    if (/(balance|how many|leaves?\s+(left|remaining|do i have)|remaining leave|leave left|days (left|remaining)|how much leave)/.test(t)) return { reply: myLeaveText(uid) };
    if (/\b(apply|take|need|want|book|request|taking|going)\b.*\b(leave|off|holiday|vacation|sick|day off)\b|\b(leave|off)\b.*\b(tomorrow|today|on|from|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\bsick today\b/.test(t)) {
      const d = parseDates(text, today) || (/\bsick today\b/.test(t) ? { from: today, to: today } : null); if (!d) return { reply: 'Which date? For example: "apply for leave tomorrow" or "leave from 12 Jan to 14 Jan".' };
      const ty = pickType(text); if (ty.none) return { reply: 'No leave types are set up yet. Ask your admin to add them.' }; if (ty.ask) return { reply: 'Which type of leave? ' + ty.ask.map(x => x.name).join(', ') + '. Say for example: "casual leave ' + (d.from === d.to ? dshort(d.from) : dshort(d.from) + ' to ' + dshort(d.to)) + '".' };
      const part = d.from === d.to ? (/\b(morning|am|first half)\b/.test(t) ? 'am' : /\b(afternoon|pm|second half)\b/.test(t) ? 'pm' : 'full') : 'full', p = { kind: ty.type.name, from: d.from, to: d.to, part, reason: 'Requested through the assistant' }, l = { id: 'x', from: d.from, to: d.to, part }, n = C.leaveDays(uid, l, d.from, d.to);
      if (n <= 0) return { reply: `${d.from === d.to ? dlong(d.from) : dshort(d.from) + ' to ' + dlong(d.to)} has no working days for you, so there is nothing to apply for.` };
      const b = C.balance(uid, ty.type, d.from.slice(0, 4), true); pending.set(uid, { type: 'leaveReq', p, exp: Date.now() + 5 * 6e4 });
      return { reply: `Apply for ${ty.type.name.toLowerCase()} ${d.from === d.to ? 'on ' + dlong(d.from) : 'from ' + dlong(d.from) + ' to ' + dlong(d.to)}${part !== 'full' ? ' (' + (part === 'am' ? 'morning' : 'afternoon') + ')' : ''}: ${fmtD(n)} working day${n === 1 ? '' : 's'}${b.unlimited ? '' : `, you have ${fmtD(Math.max(0, b.left))} left`}. Reply YES to send it for approval.`, confirm: true };
    }
    if (/(am i|have i|did i).*(clocked|checked)|clock(ed)? status|my status|am i in\b/.test(t)) { const o = C.openRec(uid), r = C.recs(uid)[today]; return { reply: o ? `You clocked in at ${C.hmOf(o.in, uid)} and have not clocked out yet.` : r && r.in ? `You clocked in at ${C.hmOf(r.in, uid)} and out at ${C.hmOf(r.out, uid)} today (${fmtH(C.hoursOf(r, uid))} h).` : 'You have not clocked in today.' }; }
    if (/(attendance|hours|late|overtime|present|absent)/.test(t) && !/(team|everyone|who)/.test(t)) {
      const wk = /week/.test(t), from = wk ? kAdd(today, -((dow(today) + 6) % 7)) : today.slice(0, 7) + '-01', p = C.personRange(uid, from, today);
      return { reply: `${wk ? 'This week' : 'This month'} so far: ${p.present} day${p.present === 1 ? '' : 's'} present, ${p.late} late, ${fmtD(p.leave)} leave day${p.leave === 1 ? '' : 's'}, ${p.absent} absent, ${fmtH(p.hours)} hours worked, ${fmtH(p.ot)} overtime hours. Attendance rate ${pct(p.rate)}.` };
    }
    if (/holiday/.test(t)) { const hs = Object.values(X.D.holidays).filter(h => h.region === me.region && h.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4); return { reply: hs.length ? 'Upcoming holidays:\n' + hs.map(h => `${dlong(h.date)} (${DOW[dow(h.date)]}): ${h.name}`).join('\n') : 'There are no upcoming holidays listed for your location.' }; }
    if (/(who|anyone|anybody).*(leave|off|out|absent|away)/.test(t)) {
      const ids = X.visibleIds(uid).filter(i => i !== uid && X.D.users[i].active !== false), d = parseDates(text, today) || { from: today, to: today }, out = ids.filter(i => C.onLeave(i, d.from)); return { reply: out.length ? `On leave ${d.from === today ? 'today' : 'on ' + dlong(d.from)}: ${out.map(C.nm).join(', ')}.` : `Nobody you can see is on leave ${d.from === today ? 'today' : 'on ' + dlong(d.from)}.` };
    }
    if (/(pending|waiting|open|outstanding).*(approval|request)|approvals?\b/.test(t)) {
      if (!X.has(uid, 'approve')) return { reply: 'You do not approve requests.' }; const ids = X.scopeList(uid); let n = 0; ids.forEach(i => { C.leavesOf(i).forEach(l => { if (C.lvStatus(i, l) === 'pending') n++; }); Object.values(X.D.corr[i] || {}).forEach(c => { if (!C.decOf(i, 'cr_' + c.id)) n++; }); C.reqsOf(i).forEach(q => { if (C.rqStatus(i, q) === 'pending') n++; }); });
      return { reply: n ? `You have ${n} request${n === 1 ? '' : 's'} waiting. Open Team → Approvals to decide.` : 'Nothing is waiting for your approval.' };
    }
    return { reply: 'I can help with: "leave balance", "apply for leave tomorrow", "clock me in", "my attendance this month", "next holiday", "who is on leave today" and "pending approvals".' };
  }
  /* Chat channels (for example WhatsApp through your provider) post {from, text} to /api/channel with a shared secret. */
  async function byPhone(phone, text, ip) {
    const d = String(phone || '').replace(/\D/g, ''); if (d.length < 7) return { reply: 'Unknown number.' }; const u = Object.values(X.D.users).find(x => x.active !== false && String(x.phone || '').replace(/\D/g, '').endsWith(d.slice(-10)) && String(x.phone || '').replace(/\D/g, '').length >= 7);
    if (!u) return { reply: 'This number is not linked to an account. Ask your admin to add your phone number to your profile.' }; return ask(u.id, text, ip);
  }
  X.reg('assistant', null, async c => { const r = await ask(c.uid, c.p.text, c.ip); return { data: r }; });
  X.reg('assistantReset', null, async c => { pending.delete(c.uid); return {}; });
  X.assistant = { ask, byPhone, parseDates };
};
