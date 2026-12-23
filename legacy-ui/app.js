(() => {
'use strict';
const { pad, kAdd, dow, monthEnd, toMin, fm, fmtH, fmtD, pct, esc, csvq, DOW, dshort, parts } = window.AttUtil;
const $ = id => document.getElementById(id);
let D = null, PUB = {}, skew = 0, today = '';
const C = window.makeCore({ getD: () => D, now: () => Date.now() + skew });
const { nm, regOf, recs, leavesOf, decOf, lvStatus, holOn, ltypes, ltOf, shiftById, shiftFor, isWorkday, isWorkdayNoRoster, inMinOf, lateMin, isLate, breakMin,
  hoursOf, otRaw, otCounted, toilOf, joined, leaveDays, openRec, onLeave, dayStatus, personRange, personMonth, usedLeave, balance, todayState, shiftLabel, hmOf, tzOf } = C;
const S = { uid: null, tab: 'dash', sub: { team: 'today', admin: 'people' }, pid: null, rowMsg: null };
const uidLocal = () => Math.random().toString(36).slice(2, 8);

// ================= server calls =================
async function api(path, body) {
  const o = { method: body ? 'POST' : 'GET', headers: {}, credentials: 'same-origin' };
  if (body) { o.headers['Content-Type'] = 'application/json'; o.headers['X-Att'] = '1'; o.body = JSON.stringify(body); }
  let r; try { r = await fetch(path, o); } catch (e) { return { error: 'Cannot reach the server. Check your internet connection.' }; }
  let j; try { j = await r.json(); } catch (e) { j = { error: 'Unexpected reply from the server (' + r.status + ').' }; }
  if (r.status === 401 && path === '/api/act') { setTimeout(refresh, 50); }
  return j;
}
function applyState(st) {
  if (!st || st.error) return;
  skew = (st.now || Date.now()) - Date.now();
  if (st.auth) { D = st; S.uid = st.me; } else { D = null; S.uid = null; PUB = st; }
}
let netErr = false;
async function refresh() { const st = await api('/api/state'); if (st.error) { netErr = true; alertBar(st.error); return; } if (netErr) { netErr = false; const b = $('sysBar'); if (b) b.remove(); } applyState(st); render(); }
async function act(type, p) { const r = await api('/api/act', { type, p: p || {} }); if (r.state) applyState(r.state); if (r.signout) { await refresh(); } else render(); return r; }
function alertBar(t) { let b = $('sysBar'); if (!b) { b = document.createElement('div'); b.id = 'sysBar'; b.className = 'banner'; document.querySelector('header').after(b); } b.textContent = t; }
function say(id, t, bad) { const e = $(id); if (!e) return; e.textContent = t || ''; e.classList.toggle('err', !!bad); }
const sayR = (id, r, okMsg) => { if (r.error) say(id, r.error, true); else say(id, r.msg || okMsg || 'Done.', r.ok === false); return !r.error && r.ok !== false; };
setInterval(() => { if (S.uid && !document.hidden && !document.querySelector('dialog[open]') && !['admin', 'profile', 'acct'].includes(S.tab) && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName))) refresh(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.uid) refresh(); });

// ================= language & theme =================
const LANGS = { en: 'English', ms: 'Bahasa Melayu', hi: 'हिन्दी', ta: 'தமிழ்' };
const I18N={
 ms:{tab_dash:'Papan pemuka',tab_me:'Daftar masuk / keluar',tab_leave:'Cuti',tab_team:'Pasukan',tab_admin:'Pentadbir',tab_acct:'Akaun saya',sign_in:'Log masuk',sign_out:'Log keluar',quick:'Daftar masuk / keluar pantas',username:'Nama pengguna',password:'Kata laluan',clock_in:'Daftar masuk',clock_out:'Daftar keluar',clocked_out:'Sudah daftar keluar',start_break:'Mula rehat',end_break:'Tamat rehat',working_from:'Bekerja dari',office:'Pejabat',wfh:'Bekerja dari rumah',client:'Lokasi pelanggan',note:'Nota (pilihan)',apply_leave:'Mohon cuti',type:'Jenis',part:'Bahagian hari',full_day:'Sehari penuh',morning:'Pagi (separuh hari)',afternoon:'Petang (separuh hari)',from:'Dari',to:'Hingga',reason:'Sebab',submit:'Hantar',my_requests:'Permohonan cuti saya',request_correction:'Mohon pembetulan',date:'Tarikh',in_time:'Masa masuk',out_time:'Masa keluar',my_details:'Butiran saya',change_pw:'Tukar kata laluan',language:'Bahasa',history:'Sejarah cuti',balance:'Baki cuti saya tahun ini',print_pdf:'Cetak / PDF',good_morning:'Selamat pagi',good_afternoon:'Selamat tengah hari',good_evening:'Selamat petang',not_in:'Anda belum daftar masuk hari ini.'},
 hi:{tab_dash:'डैशबोर्ड',tab_me:'क्लॉक इन / आउट',tab_leave:'छुट्टी',tab_team:'टीम',tab_admin:'एडमिन',tab_acct:'मेरा खाता',sign_in:'साइन इन',sign_out:'साइन आउट',quick:'त्वरित क्लॉक इन / आउट',username:'यूज़रनेम',password:'पासवर्ड',clock_in:'क्लॉक इन',clock_out:'क्लॉक आउट',clocked_out:'क्लॉक आउट हो चुका',start_break:'ब्रेक शुरू करें',end_break:'ब्रेक खत्म करें',working_from:'कहाँ से काम',office:'ऑफिस',wfh:'घर से काम',client:'क्लाइंट साइट',note:'नोट (वैकल्पिक)',apply_leave:'छुट्टी के लिए आवेदन',type:'प्रकार',part:'दिन का भाग',full_day:'पूरा दिन',morning:'सुबह (आधा दिन)',afternoon:'दोपहर (आधा दिन)',from:'से',to:'तक',reason:'कारण',submit:'जमा करें',my_requests:'मेरे छुट्टी अनुरोध',request_correction:'सुधार का अनुरोध',date:'तारीख',in_time:'आने का समय',out_time:'जाने का समय',my_details:'मेरी जानकारी',change_pw:'पासवर्ड बदलें',language:'भाषा',history:'छुट्टी का इतिहास',balance:'इस साल मेरी बची छुट्टियाँ',print_pdf:'प्रिंट / PDF',good_morning:'सुप्रभात',good_afternoon:'शुभ दोपहर',good_evening:'शुभ संध्या',not_in:'आज आपने अभी तक क्लॉक इन नहीं किया है।'},
 ta:{tab_dash:'டாஷ்போர்டு',tab_me:'வருகை பதிவு',tab_leave:'விடுப்பு',tab_team:'குழு',tab_admin:'நிர்வாகம்',tab_acct:'என் கணக்கு',sign_in:'உள்நுழை',sign_out:'வெளியேறு',quick:'விரைவு வருகை பதிவு',username:'பயனர்பெயர்',password:'கடவுச்சொல்',clock_in:'வருகை பதிவு',clock_out:'வெளியேறும் பதிவு',clocked_out:'வெளியேறும் பதிவு முடிந்தது',start_break:'இடைவேளை தொடங்கு',end_break:'இடைவேளை முடி',working_from:'பணியிடம்',office:'அலுவலகம்',wfh:'வீட்டிலிருந்து பணி',client:'வாடிக்கையாளர் இடம்',note:'குறிப்பு (விருப்பம்)',apply_leave:'விடுப்பு விண்ணப்பம்',type:'வகை',part:'நாளின் பகுதி',full_day:'முழு நாள்',morning:'காலை (அரை நாள்)',afternoon:'மதியம் (அரை நாள்)',from:'முதல்',to:'வரை',reason:'காரணம்',submit:'சமர்ப்பி',my_requests:'என் விடுப்பு கோரிக்கைகள்',request_correction:'திருத்தம் கோரு',date:'தேதி',in_time:'வருகை நேரம்',out_time:'வெளியேறும் நேரம்',my_details:'என் விவரங்கள்',change_pw:'கடவுச்சொல்லை மாற்று',language:'மொழி',history:'விடுப்பு வரலாறு',balance:'இந்த ஆண்டு என் மீத விடுப்பு',print_pdf:'அச்சிடு / PDF',good_morning:'காலை வணக்கம்',good_afternoon:'மதிய வணக்கம்',good_evening:'மாலை வணக்கம்',not_in:'இன்று நீங்கள் இன்னும் வருகை பதிவு செய்யவில்லை.'}};
const EN = { clock_in: 'Clock in', clock_out: 'Clock out', clocked_out: 'Clocked out', start_break: 'Start break', end_break: 'End break', good_morning: 'Good morning', good_afternoon: 'Good afternoon', good_evening: 'Good evening', not_in: 'You have not clocked in yet today.', sign_in: 'Sign in' };
let lang = 'en'; try { lang = localStorage.getItem('att_lang') || 'en'; } catch (e) { }
const T = k => (I18N[lang] && I18N[lang][k]) || EN[k] || k;
document.querySelectorAll('[data-i18n]').forEach(el => { el.dataset.en = el.textContent; });
function applyI18n() { document.documentElement.lang = lang; document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = (I18N[lang] && I18N[lang][el.dataset.i18n]) || el.dataset.en; }); document.querySelectorAll('.langSel').forEach(s => { s.value = lang; }); }
function setLang(l) { lang = LANGS[l] ? l : 'en'; try { localStorage.setItem('att_lang', lang); } catch (e) { } applyI18n(); }
document.querySelectorAll('.langSel').forEach(s => { s.innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join(''); s.onchange = () => { setLang(s.value); if (S.uid) render(); }; });
let theme = 'auto'; try { theme = localStorage.getItem('att_theme') || 'auto'; } catch (e) { }
function applyTheme() { if (theme === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', theme); $('themeBtn').textContent = 'Theme: ' + theme[0].toUpperCase() + theme.slice(1); }
$('themeBtn').onclick = () => { theme = { auto: 'light', light: 'dark', dark: 'auto' }[theme]; try { localStorage.setItem('att_theme', theme); } catch (e) { } applyTheme(); if (S.uid && S.tab === 'dash') drawCi(); };

// ================= helpers =================
const U = () => D && D.users[S.uid];
const role = () => { const u = U(); return u ? u.role : 'none'; };
function scope() { const r = role(), act_ = Object.values(D.users).filter(u => u.active !== false && !u.other); if (r === 'admin') return act_.map(u => u.id); return act_.filter(u => u.manager === S.uid).map(u => u.id); }
const soleAdmin = () => role() === 'admin' && !Object.values(D.users).some(u => u.id !== S.uid && u.role === 'admin' && u.active !== false);
const approvable = () => scope().filter(i => i !== S.uid || soleAdmin());
function tile(v, l, sub, cls) { return `<div class="tile ${cls || ''}"><b>${esc(v)}</b><span>${esc(l)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`; }
function stTag(s) { return s === 'approved' ? '<span class="tag t-ok">Approved</span>' : s === 'rejected' ? '<span class="tag t-no">Rejected</span>' : '<span class="tag t-late">Pending</span>'; }
function download(name, data, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
const dayLabel = (k, o) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10))).toLocaleDateString(undefined, { timeZone: 'UTC', ...o });
const fmtDist = m => m == null ? '' : m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
const photoUrl = (uid, d) => '/api/photo?u=' + encodeURIComponent(uid) + '&d=' + encodeURIComponent(d);
const mondayOf = k => kAdd(k, -((dow(k) + 6) % 7));

// ================= dialogs, camera, location =================
function dialog(html, buttons) {
  return new Promise(res => {
    $('dlgBody').innerHTML = html; const box = $('dlgBtns'); box.innerHTML = '';
    (buttons || [{ t: 'Close', v: null }]).forEach(b => { const e = document.createElement('button'); e.type = 'button'; e.className = b.cls || 'sec'; e.textContent = b.t; e.onclick = () => { $('dlg').close(); res(b.v); }; box.appendChild(e); });
    $('dlg').onclose = () => res(null); $('dlg').showModal();
  });
}
async function takeSelfie() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return { err: 'This browser has no camera access (the app must be opened over https).' };
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } }, audio: false }); } catch (e) { return { err: 'Camera not available (' + (e.name || 'blocked') + ').' }; }
  const p = dialog('<h3>Clock-in photo</h3><video id="camVid" autoplay playsinline muted></video>', [{ t: 'Cancel', v: 'cancel' }, { t: 'Take photo', v: 'snap', cls: 'pri' }]);
  const v = $('camVid'); v.srcObject = stream; await new Promise(r => { v.onloadedmetadata = r; setTimeout(r, 1500); });
  const ans = await p; let url = null;
  if (ans === 'snap') { const c = document.createElement('canvas'); c.width = 160; c.height = 120; const g = c.getContext('2d'); const vw = v.videoWidth || 320, vh = v.videoHeight || 240, sc = Math.max(160 / vw, 120 / vh); g.drawImage(v, (160 - vw * sc) / 2, (120 - vh * sc) / 2, vw * sc, vh * sc); url = c.toDataURL('image/jpeg', .6); }
  stream.getTracks().forEach(t => t.stop()); return ans === 'snap' ? { url } : { cancel: true };
}
function getPos() { return new Promise(res => { if (!navigator.geolocation) return res({ err: 'Location is not supported here.' }); navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }), e => res({ err: e.message || 'Location blocked.' }), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }); }); }
async function checkInExtras(st) {
  const out = {};
  if (st.geo && st.geo !== 'off') { const p = await getPos(); out.geo = p; }
  if (st.selfie && st.selfie !== 'off') { const s = await takeSelfie(); if (s.cancel) return { cancel: true }; if (s.url) out.photo = s.url; }
  return out;
}
function geoTag(r) { if (!r || !r.geo) return ''; const g = r.geo; if (g.err) return '<span class="tag t-mute">No location</span>'; if (g.ok) return `<span class="tag t-ok">On site${g.dist != null ? ' · ' + fmtDist(g.dist) : ''}</span>`; if (g.office) return `<span class="tag t-no">${esc(fmtDist(g.dist))} from ${esc(g.office)}</span>`; return '<span class="tag t-mute">Recorded</span>'; }

// ================= clock face =================
function tick() {
  const tz = S.uid && D ? tzOf(S.uid) : Intl.DateTimeFormat().resolvedOptions().timeZone, n = Date.now() + skew, p = parts(n, tz);
  $('time').textContent = fm(p.min) + ':' + pad(p.sec);
  try { $('date').textContent = new Date(n).toLocaleDateString(lang === 'en' ? undefined : lang, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { $('date').textContent = p.date; }
  if (S.uid && D && p.date !== today) render();
}
setInterval(tick, 1000);

// ================= render =================
const PANES = ['dash', 'me', 'leave', 'team', 'admin', 'acct', 'profile'];
function showOnly(id) { ['gSetup', 'gLogin'].forEach(g => { $(g).hidden = g !== id; }); }
function render() {
  applyI18n();
  const st = D ? D.settings : PUB, org = st.org || '', logo = st.logo || '';
  $('orgLine').textContent = org; document.title = (org ? org + ' · ' : '') + 'Attendance';
  $('logo').hidden = !logo; if (logo && $('logo').getAttribute('src') !== logo) $('logo').src = logo;
  if (!D) {
    showOnly(PUB.setup ? 'gSetup' : 'gLogin'); $('tabs').hidden = true; $('idbar').hidden = true; $('mustChange').hidden = true; PANES.forEach(t => { $('p-' + t).hidden = true; }); return;
  }
  today = C.todayOf(S.uid); tick();
  showOnly(null); $('idbar').hidden = false; $('tabs').hidden = false; $('mustChange').hidden = !D.mustChange;
  const u = U(), r = u.role; $('who').textContent = u.name; $('av').textContent = (u.name.trim()[0] || '·').toUpperCase(); $('roleChip').className = 'role ' + r; $('roleChip').textContent = r[0].toUpperCase() + r.slice(1);
  const allowed = { dash: 1, me: 1, leave: 1, team: r !== 'staff', admin: r === 'admin', acct: 1, profile: r === 'admin' }; if (!allowed[S.tab]) S.tab = 'dash';
  document.querySelectorAll('#tabs button').forEach(b => { b.hidden = !allowed[b.dataset.t]; b.setAttribute('aria-selected', b.dataset.t === S.tab || (S.tab === 'profile' && b.dataset.t === 'admin')); });
  PANES.forEach(t => { $('p-' + t).hidden = S.tab !== t; });
  document.querySelectorAll('.subtabs').forEach(stb => { const cur = S.sub[stb.dataset.for]; stb.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.s === cur)); stb.parentElement.querySelectorAll(':scope>.sub').forEach(s => { s.hidden = s.dataset.s !== cur; }); });
  ({ dash: renderDash, me: renderMe, leave: renderLeave, team: renderTeam, admin: renderAdmin, acct: renderAcct, profile: renderProfile })[S.tab]();
}
document.querySelectorAll('#tabs button').forEach(b => { b.onclick = () => { S.tab = b.dataset.t; render(); }; });
document.querySelectorAll('.subtabs').forEach(st => st.querySelectorAll('button').forEach(b => { b.onclick = () => { S.sub[st.dataset.for] = b.dataset.s; render(); }; }));
$('goAcct').onclick = () => { S.tab = 'acct'; render(); };

// ---------- clock pane
function renderMe() {
  const id = S.uid, t = recs(id)[today], open = openRec(id), ph = holOn(today, regOf(id)), sh = shiftFor(id, today), lv = onLeave(id, today);
  const dot = $('dot'), st = $('stateTxt'), p = $('punch'), bb = $('brkBtn'); dot.className = 'dot'; p.className = 'big'; p.textContent = T('clock_in'); p.disabled = false; bb.hidden = true;
  if (open) {
    const b = (open.breaks || []).find(x => !x.e); dot.classList.add(b ? 'brk' : 'in');
    st.textContent = b ? 'On break since ' + hmOf(b.s, id) : 'Clocked in at ' + hmOf(open.in, id) + (open.date !== today ? ' yesterday' : '') + (isLate(open, id) ? ' · late' : '');
    p.textContent = T('clock_out'); p.className = 'big outb'; bb.hidden = false; bb.textContent = b ? T('end_break') : T('start_break');
  } else if (t && t.in) { dot.classList.add('out'); st.textContent = 'Done: ' + hmOf(t.in, id) + '–' + hmOf(t.out, id) + ' · ' + fmtH(hoursOf(t, id)) + ' h'; p.textContent = T('clocked_out'); p.disabled = true; }
  else if (ph && !isWorkday(id, today)) st.textContent = 'Public holiday: ' + ph.name;
  else if (lv) { dot.classList.add('leave'); st.textContent = 'On ' + lv.kind.toLowerCase() + (lv.part && lv.part !== 'full' ? ' (' + (lv.part === 'am' ? 'morning' : 'afternoon') + ')' : '') + ' today'; }
  else if (sh.off) st.textContent = 'Day off today'; else st.textContent = T('not_in');
  if ($('brk').value === '') $('brk').value = D.settings.defBreak;
  $('shiftNote').textContent = 'Today: ' + shiftLabel(id, today) + (sh.off || !sh.start ? '' : ' · late after ' + fm(toMin(sh.start) + sh.grace)) + ' · times shown in ' + tzOf(id);
  const mon = mondayOf(today), wk = [...Array(7)].map((_, i) => { const k = kAdd(mon, i); return { k, r: recs(id)[k], x: dayStatus(id, k) }; });
  const max = Math.max(D.settings.hours * 1.25, ...wk.map(w => hoursOf(w.r, id)));
  $('week').innerHTML = wk.map(w => { const h = hoursOf(w.r, id), lvx = w.x === 'leave', hol = w.x === 'holiday'; const pc = h ? h / max * 100 : (lvx || hol) ? 40 : 2; const cls = h ? (w.k === today ? 'today' : '') : hol ? 'hol' : lvx ? 'lv' : 'none'; return `<div class="day"><small>${h ? fmtH(h) + 'h' : hol ? 'Holiday' : lvx ? 'Leave' : ''}</small><div class="bar ${cls}" style="height:${pc}%"></div><span>${DOW[dow(w.k)]}</span><small>${+w.k.slice(8)}</small></div>`; }).join('');
  $('weekTitle').textContent = 'This week · ' + fmtH(wk.reduce((a, w) => a + hoursOf(w.r, id), 0)) + ' h worked';
  const m = personMonth(id, today.slice(0, 7));
  $('stats').innerHTML = [[m.present, 'Days present this month'], [m.late, 'Late arrivals'], [fmtD(m.leave), 'Leave days'], [fmtH(m.hours), 'Hours this month'], [fmtH(m.ot), 'Overtime hours' + (D.settings.otApproval ? ' (approved)' : '')]].map(s => `<div class="stat"><b>${s[0]}</b><span>${s[1]}</span></div>`).join('');
  const rs = Object.values(recs(id)).filter(r => r.in).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 31);
  $('hist').innerHTML = rs.map(r => {
    const off = !isWorkday(id, r.date), ot = otRaw(r, id), od = decOf(id, 'ot_' + r.date);
    const tag = off ? '<span class="tag t-hol">Day-off work</span>' : isLate(r, id) ? '<span class="tag t-late">Late</span>' : '<span class="tag t-ok">On time</span>';
    return `<tr><td data-l="Date">${esc(dayLabel(r.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td data-l="Status">${tag}${r.fixedBy ? ' <span class="tag t-lv">Corrected</span>' : ''}</td><td data-l="In">${hmOf(r.in, id)}</td><td data-l="Out">${r.out ? hmOf(r.out, id) : '<i>open</i>'}</td><td class="n" data-l="Breaks">${Math.round(breakMin(r))} min</td><td class="n" data-l="Hours">${fmtH(hoursOf(r, id))}</td><td class="n" data-l="Overtime">${ot ? fmtH(ot) + (D.settings.otApproval ? ' ' + (od ? od.status === 'approved' ? '✓' : '✗' : '…') : '') : ''}</td><td data-l="Mode / note">${esc([r.mode, r.note].filter(Boolean).join(' · '))}</td></tr>`;
  }).join('');
  $('histEmpty').hidden = rs.length > 0;
  const cs = Object.values(D.corr[id] || {}).sort((a, b) => b.date.localeCompare(a.date));
  $('myCr').innerHTML = cs.map(c => { const s = (decOf(id, 'cr_' + c.id) || {}).status || 'pending'; return `<tr><td data-l="Date">${esc(dshort(c.date))}</td><td data-l="In">${esc(c.in)}</td><td data-l="Out">${esc(c.out || '–')}</td><td data-l="Status">${stTag(s)}</td><td>${s === 'pending' ? `<button class="sec sm" data-crcancel="${esc(c.id)}">Cancel</button>` : ''}</td></tr>`; }).join('');
  $('myCrEmpty').hidden = cs.length > 0; $('crDate').max = today; $('crDate').min = kAdd(today, -31);
  if (!$('myMonth').value) $('myMonth').value = today.slice(0, 7);
}
async function doPunch() {
  const b = $('punch'); b.disabled = true; say('msg', 'Working…');
  const id = S.uid, needsIn = !openRec(id) && !(recs(id)[today] || {}).in; let extra = {};
  if (needsIn) { extra = await checkInExtras(D.settings); if (extra.cancel) { say('msg', 'Clock-in cancelled.'); render(); return; } }
  const r = await act('punch', { mode: $('mode').value, note: $('note').value.trim(), brk: $('brk').value, ...extra });
  if (sayR('msg', r)) $('note').value = '';
}
$('punch').onclick = doPunch;
$('brkBtn').onclick = async () => { const r = await act('break'); sayR('msg', r); };
$('dPunch').onclick = () => { S.tab = 'me'; render(); doPunch(); };
$('crForm').onsubmit = async e => { e.preventDefault(); const r = await act('corrReq', { date: $('crDate').value, in: $('crIn').value, out: $('crOut').value, reason: $('crWhy').value.trim() }); if (sayR('crMsg', r)) $('crWhy').value = ''; };
$('myCr').onclick = e => { const id = e.target.dataset.crcancel; if (id) act('corrCancel', { id }); };

// ---------- leave pane
function renderLeave() {
  const id = S.uid, rg = regOf(id), y = today.slice(0, 4), ls = leavesOf(id).sort((a, b) => b.from.localeCompare(a.from));
  const sel = $('lKind'), cur = sel.value; sel.innerHTML = ltypes().map(t => `<option${t.name === cur ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
  $('bal').innerHTML = ltypes().map(t => {
    const b = balance(id, t, y); if (b.unlimited) return `<tr><td>${esc(t.name)}</td><td class="n">No limit</td><td class="n">–</td><td class="n">${fmtD(b.used)}</td><td class="n">–</td></tr>`;
    return `<tr><td>${esc(t.name)}${t.accrue ? ' <small style="color:var(--mute)">(accrues monthly)</small>' : ''}</td><td class="n">${fmtD(b.ent)}</td><td class="n">${fmtD(b.carry)}</td><td class="n">${fmtD(b.used)}</td><td class="n"><b>${fmtD(b.left)}</b></td></tr>`;
  }).join('');
  $('balNote').textContent = 'Counts approved working days only, not weekends or public holidays in ' + (rg || 'your location') + '. Replacement leave is earned by working on days off.';
  $('myLv').innerHTML = ls.map(l => { const s = lvStatus(id, l); return `<tr><td data-l="Type">${esc(l.kind)}</td><td data-l="Dates">${esc(dshort(l.from))}${l.to !== l.from ? ' – ' + esc(dshort(l.to)) : ''}${l.part && l.part !== 'full' ? ' (' + (l.part === 'am' ? 'morning' : 'afternoon') + ')' : ''}</td><td class="n" data-l="Days">${fmtD(leaveDays(id, l, l.from, l.to))}</td><td data-l="Reason">${esc(l.reason)}</td><td data-l="Status">${stTag(s)}</td><td>${s === 'pending' ? `<button class="sec sm" data-cancel="${esc(l.id)}">Cancel</button>` : ''}</td></tr>`; }).join('');
  $('myLvEmpty').hidden = ls.length > 0;
  const hs = Object.values(D.holidays).filter(h => h.region === rg && h.date >= kAdd(today, -60)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 20);
  $('holTitle').textContent = 'Public holidays' + (rg ? ' · ' + rg : '');
  $('holList').innerHTML = hs.map(h => `<li class="${h.date < today ? 'past' : ''}"><b>${esc(dayLabel(h.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</b><span>${esc(h.name)} <small style="color:var(--mute)">${DOW[dow(h.date)]}${h.type === 'Provisional' ? ' · provisional' : ''}</small></span></li>`).join('');
  $('holEmpty').hidden = hs.length > 0;
}
$('lvForm').onsubmit = async e => { e.preventDefault(); const from = $('lFrom').value, to = $('lTo').value || from;
  const r = await act('leaveReq', { kind: $('lKind').value, from, to, part: from === to ? $('lPart').value : 'full', reason: $('lWhy').value.trim() }); if (sayR('lMsg', r)) $('lWhy').value = ''; };
$('lFrom').onchange = () => { if (!$('lTo').value || $('lTo').value < $('lFrom').value) $('lTo').value = $('lFrom').value; };
$('myLv').onclick = e => { const id = e.target.dataset.cancel; if (id) act('leaveCancel', { id }); };

// ---------- dashboard
function renderDash() {
  const id = S.uid, u = U(), r = u.role, rg = regOf(id), hNow = Math.floor(parts(Date.now() + skew, tzOf(id)).min / 60), t = recs(id)[today], open = openRec(id), ph = holOn(today, rg);
  $('hi').textContent = T(hNow < 12 ? 'good_morning' : hNow < 17 ? 'good_afternoon' : 'good_evening') + ', ' + (u.name.split(' ')[0] || '');
  $('hiSub').textContent = open ? `Clocked in at ${hmOf(open.in, id)}${isLate(open, id) ? ' (late)' : ''} · ${fmtH(hoursOf(open, id))} h so far.` : t && t.in ? `You worked ${fmtH(hoursOf(t, id))} h today (${hmOf(t.in, id)}–${hmOf(t.out, id)}).` : ph ? `Today is a public holiday: ${ph.name}.` : T('not_in');
  $('dPunch').textContent = open ? T('clock_out') : t && t.in ? T('clocked_out') : T('clock_in'); $('dPunch').disabled = !open && !!(t && t.in);
  const mk = today.slice(0, 7), y = mk.slice(0, 4), n = +monthEnd(mk).slice(8);
  $('calTitle').textContent = dayLabel(mk + '-01', { month: 'long', year: 'numeric' }) + ' attendance';
  let cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="h">${d}</div>`).join('') + '<div></div>'.repeat((dow(mk + '-01') + 6) % 7);
  for (let d = 1; d <= n; d++) { const k = mk + '-' + pad(d), x = dayStatus(id, k), hh = holOn(k, rg); cells += `<div class="cell c-${x}" title="${esc(k + ' · ' + (hh ? hh.name : x))}">${d}</div>`; }
  $('cal').innerHTML = cells;
  const pm = personMonth(id, mk), pres = pm.present, ontime = pres ? (pres - pm.late) / pres : null, counted = pres + pm.absent, target = counted * D.settings.hours;
  const al = ltypes().find(x => x.name === 'Annual leave') || ltypes()[0], alb = al ? balance(id, al, y) : null;
  let streak = 0; for (let k = today, i = 0; i < 120; i++, k = kAdd(k, -1)) { const x = dayStatus(id, k); if (x === 'before' || x === 'late' || x === 'absent') break; if (x === 'present') streak++; }
  $('dAlert').hidden = !pm.flags.length; $('dAlert').textContent = pm.flags.length ? `Heads up: ${pm.flags.join(' and ')} this month. Alert levels are ${D.settings.alertRate}% attendance and ${D.settings.lateLimit} late arrivals.` : '';
  $('dKpi').innerHTML = tile(pct(pm.rate), 'Attendance rate', pm.rate == null ? 'No working days yet' : `${counted - pm.absent} of ${counted} working days so far`, pm.rate != null && pm.rate * 100 < D.settings.alertRate ? 'warn' : 'good')
    + tile(pct(ontime), 'On time', pm.late ? `${pm.late} late arrival${pm.late > 1 ? 's' : ''} this month` : 'No late arrivals this month', pm.late >= D.settings.lateLimit ? 'warn' : '')
    + tile(fmtH(pm.hours) + ' h', 'Hours this month', target ? `Expected about ${fmtH(target)} h` : '', target && pm.hours < target * .9 ? 'warn' : '')
    + (alb && !alb.unlimited ? tile(fmtD(alb.left), al.name + ' left', `of ${fmtD(alb.ent + alb.carry)} days available`) : '')
    + tile(fmtH(pm.ot) + ' h', 'Overtime this month', D.settings.otApproval ? 'Approved only' : '')
    + tile(streak, 'On-time streak', streak === 1 ? 'working day' : 'working days in a row');
  drawCi();
  const nh = Object.values(D.holidays).filter(x => x.region === rg && x.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (nh) { const dd = Math.round((Date.parse(nh.date) - Date.parse(today)) / 864e5); $('dHol').innerHTML = `<b style="font-size:24px">${esc(nh.name)}</b><p style="margin:4px 0 0">${esc(dayLabel(nh.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</p><p class="note">${dd === 0 ? 'Today' : dd === 1 ? 'Tomorrow' : 'In ' + dd + ' days'} · ${esc(rg)}${nh.type === 'Provisional' ? ' · provisional' : ''}</p>`; }
  else $('dHol').innerHTML = `<p class="note">No upcoming holidays set for ${esc(rg || 'your location')}.</p>`;
  const up = leavesOf(id).filter(l => l.to >= today && lvStatus(id, l) !== 'rejected').sort((a, b) => a.from.localeCompare(b.from)).slice(0, 4);
  $('dLv').innerHTML = up.length ? up.map(l => `<li>${stTag(lvStatus(id, l))} ${esc(l.kind)} · ${esc(dshort(l.from))}${l.to !== l.from ? '–' + esc(dshort(l.to)) : ''}${l.part && l.part !== 'full' ? ' ½' : ''}</li>`).join('') : '<li class="note">No upcoming leave. Apply from the Leave tab.</li>';
  const wr = personRange(id, mondayOf(today), today);
  $('dWeek').innerHTML = `<b style="font-size:32px">${fmtH(wr.hours)} h</b><p style="margin:2px 0 0">worked since Monday</p><p class="note">${wr.late ? wr.late + ' late arrival' + (wr.late > 1 ? 's' : '') + ' this week' : 'No late arrivals this week'} · today: ${esc(shiftLabel(id, today))}</p>`;
  $('dTeam').hidden = r === 'staff'; if (r !== 'staff') renderTeamDash();
}
function drawCi() {
  const box = $('ciFig'), W = box.clientWidth, Hh = box.clientHeight; if (!W || !S.uid || !D) return;
  const since = kAdd(today, -30), pts = Object.values(recs(S.uid)).filter(d => d.date >= since && d.in).map(d => { const sh = shiftFor(S.uid, d.date); return { k: d.date, m: inMinOf(d, S.uid), late: isLate(d, S.uid), lim: sh.off || !sh.start ? null : toMin(sh.start) + sh.grace }; });
  if (!pts.length) { box.innerHTML = ''; $('ciNote').textContent = 'No clock-ins in the last 30 days yet.'; return; }
  const lims = pts.map(p => p.lim).filter(x => x != null), lim = lims.length ? lims[lims.length - 1] : toMin(D.settings.start);
  const lo = Math.floor((Math.min(lim, ...pts.map(p => p.m)) - 30) / 30) * 30, hi = Math.ceil((Math.max(lim, ...pts.map(p => p.m)) + 30) / 30) * 30;
  const L = 44, R = 12, T0 = 12, B = 26, x0 = Date.parse(since), x1 = Date.parse(today);
  const X = k => L + (Date.parse(k) - x0) / ((x1 - x0) || 1) * (W - L - R), Y = m => T0 + (m - lo) / ((hi - lo) || 1) * (Hh - T0 - B); let g = '';
  const step = (hi - lo) > 360 ? 120 : (hi - lo) > 180 ? 60 : 30; for (let m = lo; m <= hi; m += step) g += `<line x1="${L}" x2="${W - R}" y1="${Y(m)}" y2="${Y(m)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(m) + 4}" text-anchor="end">${fm(m)}</text>`;
  g += `<line x1="${L}" x2="${W - R}" y1="${Y(lim)}" y2="${Y(lim)}" stroke="var(--amber)" stroke-dasharray="5 4" stroke-width="1.5"/><text x="${L + 6}" y="${Y(lim) + 16}" style="fill:var(--amber)">Late after ${fm(lim)}</text>`;
  g += pts.map(p => `<circle cx="${X(p.k)}" cy="${Y(p.m)}" r="5.5" fill="${p.late ? 'var(--amber)' : 'var(--blue)'}"><title>${p.k} · ${fm(p.m)}</title></circle>`).join('');
  g += `<text x="${L}" y="${Hh - 6}">${esc(dshort(since))}</text><text x="${W - R}" y="${Hh - 6}" text-anchor="end">Today</text>`;
  box.innerHTML = `<svg role="img" aria-label="Clock-in times">${g}</svg>`;
  $('ciNote').textContent = `Average clock-in ${fm(Math.round(pts.reduce((a, p) => a + p.m, 0) / pts.length))} over ${pts.length} day${pts.length > 1 ? 's' : ''}.`;
}
const ro = new ResizeObserver(() => { if (S.uid && D && S.tab === 'dash') drawCi(); if (S.uid && D && S.tab === 'team' && S.sub.team === 'trend') drawTrends(); }); ro.observe($('ciFig')); ro.observe($('trRate'));
function renderTeamDash() {
  const r = role(), ids = scope(), mk = today.slice(0, 7); $('dTeamTitle').textContent = r === 'admin' ? 'Company overview' : 'My team';
  const rows = ids.map(id => personMonth(id, mk)); const c = { in: 0, late: 0, lv: 0 };
  ids.forEach(id => { const s = todayState(id); if (s === 'in' || s === 'out') { c.in++; const rr = openRec(id) || recs(id)[C.todayOf(id)]; if (isLate(rr, id)) c.late++; } else if (s !== 'none') c.lv++; });
  const expected = ids.length - c.lv, rated = rows.filter(x => x.rate != null), avg = rated.length ? rated.reduce((a, x) => a + x.rate, 0) / rated.length : null;
  const pend = pendingLeaves().length + pendingCorr().length + pendingOt().length, missed = missedList().length, fl = rows.filter(x => x.flags.length);
  $('tKpi').innerHTML = tile(`${c.in} / ${expected}`, 'In today', expected ? pct(c.in / expected) + ' of expected staff' : 'No one expected', expected && c.in / expected < .8 ? 'warn' : 'good')
    + tile(c.late, 'Late today', '', c.late ? 'warn' : '') + tile(c.lv, 'Off, leave or holiday today') + tile(pend, 'Requests waiting', 'Leave, corrections, overtime', pend ? 'warn' : '')
    + tile(missed, 'Missed clock-outs', 'Last 14 days', missed ? 'bad' : '') + tile(pct(avg), 'Average attendance', 'This month so far', avg != null && avg * 100 < D.settings.alertRate ? 'warn' : '') + tile(fl.length, 'Alerts', 'Below alert levels', fl.length ? 'bad' : 'good');
  $('tAttnList').innerHTML = fl.length ? fl.map(x => `<div class="hb" style="grid-template-columns:minmax(6em,12em) minmax(0,1fr)"><b style="text-align:left">${esc(x.name)}</b><span>${x.flags.map(f => '<span class="tag t-no">' + esc(f) + '</span>').join(' ')}</span></div>`).join('') : '<p class="note">Nobody is below the alert levels this month.</p>';
  $('tAttn').style.borderLeftColor = fl.length ? 'var(--red)' : 'var(--green)';
  const bar = (label, v) => `<div class="hb"><span title="${esc(label)}">${esc(label)}</span><span class="tr"><i class="${v < .8 ? 'lo' : v < .95 ? 'mid' : ''}" style="width:${Math.round(v * 100)}%"></i></span><b>${pct(v)}</b></div>`;
  $('tRate').innerHTML = rated.length ? [...rated].sort((a, b) => a.rate - b.rate).slice(0, 12).map(x => bar(x.name, x.rate)).join('') : '<p class="note">No working days recorded yet this month.</p>';
  const lt = rows.filter(x => x.late).sort((a, b) => b.late - a.late).slice(0, 6), mx = Math.max(1, ...lt.map(x => x.late));
  $('tLate').innerHTML = lt.length ? lt.map(x => `<div class="hb"><span>${esc(x.name)}</span><span class="tr"><i class="mid" style="width:${x.late / mx * 100}%"></i></span><b>${x.late}</b></div>`).join('') : '<p class="note">No late arrivals this month.</p>';
  $('dAdminBox').hidden = r !== 'admin';
  if (r === 'admin') {
    const dep = {}; rated.forEach(x => { (dep[x.dept || 'Unassigned'] = dep[x.dept || 'Unassigned'] || []).push(x.rate); });
    $('tDept').innerHTML = Object.keys(dep).length ? Object.entries(dep).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]).sort((a, b) => a[1] - b[1]).map(([k, v]) => bar(k, v)).join('') : '<p class="note">No data yet.</p>';
    const act_ = Object.values(D.users).filter(u => u.active !== false), loc = {}, rc = { staff: 0, manager: 0, admin: 0 }; act_.forEach(u => { loc[u.region || 'Not set'] = (loc[u.region || 'Not set'] || 0) + 1; rc[u.role]++; });
    $('tHead').innerHTML = `<b style="font-size:32px">${act_.length}</b> active people<ul class="mini" style="margin-top:10px">${Object.entries(loc).map(([k, v]) => `<li>${esc(k)}: <b>${v}</b></li>`).join('')}<li>Staff ${rc.staff} · Managers ${rc.manager} · Admins ${rc.admin}</li></ul>`;
  }
}

// ---------- team
function pendingLeaves() { const lim = kAdd(today, -30); return approvable().flatMap(id => leavesOf(id).filter(l => lvStatus(id, l) === 'pending' && l.to >= lim).map(l => ({ ...l, uid: id }))).sort((a, b) => a.from.localeCompare(b.from)); }
function pendingCorr() { return approvable().flatMap(id => Object.values(D.corr[id] || {}).filter(c => !decOf(id, 'cr_' + c.id)).map(c => ({ ...c, uid: id }))).sort((a, b) => a.date.localeCompare(b.date)); }
function pendingOt() { if (!D.settings.otApproval) return []; const lim = kAdd(today, -31); return approvable().flatMap(id => Object.values(recs(id)).filter(r => r.date >= lim && otRaw(r, id) > 0 && !decOf(id, 'ot_' + r.date)).map(r => ({ ...r, uid: id }))); }
function missedList() { const since = kAdd(today, -14); return approvable().flatMap(id => { const o = openRec(id); return Object.values(recs(id)).filter(r => r.in && !r.out && r.date < C.todayOf(id) && r.date >= since && r !== o).map(r => ({ ...r, uid: id })); }); }
function renderTeam() { ({ today: renderBoard, appr: renderAppr, roster: renderRoster, lcal: renderLcal, rep: renderReport, trend: renderTrend, week: renderWeekly })[S.sub.team](); }
function renderBoard() {
  const ids = scope().sort((a, b) => nm(a).localeCompare(nm(b))); $('teamTitle').textContent = role() === 'admin' ? 'Everyone today' : 'My team today'; const c = { in: 0, out: 0, lv: 0 };
  $('board').innerHTML = ids.map(id => {
    const s = todayState(id), td = C.todayOf(id), t = openRec(id) || recs(id)[td]; let tag;
    if (s === 'in') { c.in++; const b = (t.breaks || []).find(x => !x.e); tag = b ? '<span class="tag t-late">On break</span>' : isLate(t, id) ? '<span class="tag t-late">In · late</span>' : '<span class="tag t-ok">In</span>'; }
    else if (s === 'out') { c.out++; tag = '<span class="tag t-ok">Clocked out</span>'; }
    else if (s === 'leave') { c.lv++; tag = '<span class="tag t-lv">On leave</span>'; } else if (s === 'holiday') { c.lv++; tag = '<span class="tag t-hol">Public holiday</span>'; } else if (s === 'off') { c.lv++; tag = '<span class="tag t-mute">Day off</span>'; }
    else tag = '<span class="tag t-no">Not in</span>';
    return `<tr><td data-l="Employee"><b>${esc(nm(id))}</b></td><td data-l="Shift">${esc(shiftLabel(id, td))}</td><td data-l="Today">${tag}</td><td data-l="In">${t && t.in ? hmOf(t.in, id) : '–'}</td><td data-l="Out">${t && t.in ? hmOf(t.out, id) : '–'}</td><td data-l="Mode">${t ? esc(t.mode || '') : ''}</td><td data-l="Location">${geoTag(t)}</td><td data-l="Photo">${t && t.photo ? `<img class="thumb" src="${esc(photoUrl(id, t.date))}" alt="Clock-in photo of ${esc(nm(id))}" data-photo="${esc(id)}|${esc(t.date)}">` : t && t.photoFail ? '<span class="tag t-mute">Camera failed</span>' : ''}</td></tr>`;
  }).join('');
  $('boardEmpty').hidden = ids.length > 0; $('todaySum').textContent = ids.length ? `${c.in} in · ${c.out} out · ${c.lv} off/leave · ${ids.length - c.in - c.out - c.lv} not in` : '';
}
$('board').onclick = e => { const p = e.target.dataset.photo; if (!p) return; const [id, d] = p.split('|'); dialog(`<h3>${esc(nm(id))} · ${esc(dshort(d))}</h3><img src="${esc(photoUrl(id, d))}" style="width:320px;max-width:100%;border-radius:6px" alt="">`); };
const decBtns = (k, u) => `<span class="row" style="gap:6px;flex-wrap:nowrap"><button class="ok sm" data-k="${esc(k)}" data-u="${esc(u)}" data-s="approved">Approve</button><button class="no sm" data-k="${esc(k)}" data-u="${esc(u)}" data-s="rejected">Reject</button></span>`;
function renderAppr() {
  const pl = pendingLeaves();
  $('appr').innerHTML = pl.map(l => { const b = balance(l.uid, ltOf(l.kind), l.from.slice(0, 4)), n = leaveDays(l.uid, l, l.from, l.to); return `<tr><td data-l="Employee"><b>${esc(nm(l.uid))}</b></td><td data-l="Type">${esc(l.kind)}</td><td data-l="Dates">${esc(dshort(l.from))}${l.to !== l.from ? ' – ' + esc(dshort(l.to)) : ''}${l.part && l.part !== 'full' ? ' (' + l.part + ')' : ''}</td><td class="n" data-l="Days">${fmtD(n)}</td><td class="n" data-l="Left after">${b.unlimited ? 'No limit' : fmtD(b.left - n)}</td><td data-l="Reason">${esc(l.reason)}</td><td data-l="Decision">${decBtns('lv_' + l.id, l.uid)}</td></tr>`; }).join('');
  $('apprEmpty').hidden = pl.length > 0;
  const cr = pendingCorr();
  $('crAppr').innerHTML = cr.map(c => { const r = recs(c.uid)[c.date]; return `<tr><td data-l="Employee"><b>${esc(nm(c.uid))}</b></td><td data-l="Date">${esc(dshort(c.date))}</td><td data-l="Asked for">${esc(c.in)}–${esc(c.out || '?')}</td><td data-l="Current record">${r && r.in ? hmOf(r.in, c.uid) + '–' + (r.out ? hmOf(r.out, c.uid) : 'open') : 'None'}</td><td data-l="Reason">${esc(c.reason)}</td><td data-l="Decision">${decBtns('cr_' + c.id, c.uid)}</td></tr>`; }).join('');
  $('crApprEmpty').hidden = cr.length > 0;
  const ot = pendingOt();
  $('otAppr').innerHTML = ot.map(r => `<tr><td data-l="Employee"><b>${esc(nm(r.uid))}</b></td><td data-l="Date">${esc(dshort(r.date))}</td><td data-l="Worked">${hmOf(r.in, r.uid)}–${hmOf(r.out, r.uid)} · ${fmtH(hoursOf(r, r.uid))} h</td><td class="n" data-l="Overtime">${fmtH(otRaw(r, r.uid))} h</td><td data-l="Decision">${decBtns('ot_' + r.date, r.uid)}</td></tr>`).join('');
  $('otApprEmpty').hidden = ot.length > 0; $('otApprEmpty').textContent = D.settings.otApproval ? 'No overtime waiting for approval.' : 'Overtime approval is off: all overtime counts automatically.';
  const ml = missedList();
  $('fix').innerHTML = ml.map((r, i) => `<tr><td data-l="Employee"><b>${esc(nm(r.uid))}</b></td><td data-l="Date">${esc(dshort(r.date))}</td><td data-l="In">${hmOf(r.in, r.uid)}</td><td data-l="Set out time"><input type="time" id="fx${i}" value="18:00"></td><td><button class="pri sm" data-fx="${i}" data-u="${esc(r.uid)}" data-d="${esc(r.date)}">Save</button></td></tr>`).join('');
  $('fixEmpty').hidden = ml.length > 0;
}
async function decide(e) { const b = e.target.closest('button[data-s]'); if (!b) return; b.disabled = true; const r = await act('decide', { uid: b.dataset.u, key: b.dataset.k, status: b.dataset.s }); if (r.error) alert(r.error); }
['appr', 'crAppr', 'otAppr'].forEach(id => { $(id).onclick = decide; });
$('fix').onclick = async e => { const b = e.target.closest('button[data-fx]'); if (!b) return; const r = await act('fixOut', { uid: b.dataset.u, date: b.dataset.d, time: $('fx' + b.dataset.fx).value || '18:00' }); if (r.error) alert(r.error); };
function renderRoster() {
  const sel = $('rosWeek'), mon = mondayOf(today);
  if (sel.dataset.base !== mon) { sel.dataset.base = mon; sel.innerHTML = [-1, 0, 1, 2, 3].map(i => { const a = kAdd(mon, 7 * i); return `<option value="${a}"${i === 0 ? ' selected' : ''}>${i === 0 ? 'This week · ' : i === 1 ? 'Next week · ' : ''}${esc(dshort(a))} – ${esc(dshort(kAdd(a, 6)))}</option>`; }).join(''); }
  const a = sel.value, days = [...Array(7)].map((_, i) => kAdd(a, i)), ids = scope().sort((x, y) => nm(x).localeCompare(nm(y))), sh = D.settings.shifts || [];
  $('rosHead').innerHTML = '<tr><th>Employee</th>' + days.map(k => `<th>${DOW[dow(k)]} ${+k.slice(8)}</th>`).join('') + '</tr>';
  $('rosBody').innerHTML = ids.map(id => '<tr><td><b>' + esc(nm(id)) + '</b><br><small style="color:var(--mute)">Default: ' + esc((shiftById((D.users[id] || {}).shift) || { name: 'Standard' }).name) + '</small></td>' + days.map(k => {
    const v = (D.roster[id] || {})[k] || '', def = isWorkdayNoRoster(id, k);
    return `<td><select data-u="${esc(id)}" data-d="${k}" aria-label="${esc(nm(id))} ${k}"><option value="">${def ? 'Default' : 'Off (default)'}</option><option value="off"${v === 'off' ? ' selected' : ''}>Day off</option>${sh.map(s => `<option value="${esc(s.id)}"${v === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></td>`;
  }).join('') + '</tr>').join('') || '<tr><td>No people in scope.</td></tr>';
}
$('rosWeek').onchange = () => render();
$('rosBody').onchange = async e => { const s = e.target; if (!s.dataset.u) return; const r = await act('roster', { uid: s.dataset.u, date: s.dataset.d, value: s.value }); if (r.error) alert(r.error); };
function renderLcal() {
  if (!$('lcMonth').value) $('lcMonth').value = today.slice(0, 7); const mk = $('lcMonth').value, n = +monthEnd(mk).slice(8), ids = scope().sort((a, b) => nm(a).localeCompare(nm(b)));
  const ks = [...Array(n)].map((_, i) => mk + '-' + pad(i + 1));
  $('lcHead').innerHTML = '<tr><th>Employee</th>' + ks.map(k => `<th>${DOW[dow(k)][0]}<br>${+k.slice(8)}</th>`).join('') + '</tr>';
  $('lcBody').innerHTML = ids.map(id => '<tr><td>' + esc(nm(id)) + '</td>' + ks.map(k => {
    const ls = leavesOf(id).filter(l => l.from <= k && l.to >= k && lvStatus(id, l) !== 'rejected'), hol = holOn(k, regOf(id)), wdy = isWorkday(id, k);
    if (ls.length && wdy) { const l = ls[0], ap = lvStatus(id, l) === 'approved', half = l.part && l.part !== 'full'; return `<td class="${ap ? 'L' : 'P'}" title="${esc(l.kind + (ap ? '' : ' (pending)'))}">${half ? '½' : esc(l.kind[0])}</td>`; }
    if (hol && !wdy) return `<td class="H" title="${esc(hol.name)}">H</td>`; if (!wdy) return '<td class="O"></td>'; return '<td></td>';
  }).join('') + '</tr>').join('');
}
$('lcMonth').onchange = () => render();
let repRows = [];
function renderReport() {
  if (!$('month').value) $('month').value = today.slice(0, 7); const mk = $('month').value; repRows = scope().map(id => personMonth(id, mk)).sort((a, b) => a.name.localeCompare(b.name));
  $('rep').innerHTML = repRows.length ? repRows.map(r => `<tr><td data-l="Employee"><b>${esc(r.name)}</b>${r.flags.map(f => ' <span class="tag t-no">' + esc(f) + '</span>').join('')}</td><td data-l="Dept">${esc(r.dept)}</td><td class="n" data-l="Working days">${r.wdays}</td><td class="n" data-l="Present">${r.present}</td><td class="n" data-l="Late">${r.late}</td><td class="n" data-l="Leave">${fmtD(r.leave)}</td><td class="n" data-l="Absent">${r.absent}</td><td class="n" data-l="Hours">${fmtH(r.hours)}</td><td class="n" data-l="Overtime">${fmtH(r.ot)}</td><td class="n" data-l="Lieu earned">${fmtD(r.toil)}</td><td><button class="sec sm" data-pdf="${esc(r.id)}">Print / PDF</button></td></tr>`).join('') : '<tr><td colspan="11">No staff in scope.</td></tr>';
}
$('month').onchange = () => render();
$('rep').onclick = e => { const id = e.target.dataset.pdf; if (id) printReport(id, $('month').value || today.slice(0, 7)); };
$('csv').onclick = () => download('attendance-' + $('month').value + '.csv', '﻿' + ['Employee,Employee ID,Department,Location,Working days,Days present,Late,Leave days,Absent,Total hours,Overtime hours,Replacement leave earned,Alerts', ...repRows.map(r => [csvq(r.name), csvq(r.emp), csvq(r.dept), csvq(r.region), r.wdays, r.present, r.late, fmtD(r.leave), r.absent, fmtH(r.hours), fmtH(r.ot), fmtD(r.toil), csvq(r.flags.join('; '))].join(','))].join('\n'), 'text/csv');
$('payCsv').onclick = () => { const mk = $('month').value; download('payroll-' + mk + '.csv', '﻿' + C.payrollCsv(scope(), mk), 'text/csv'); };
function renderTrend() {
  const sel = $('trWho'), cur = sel.value || 'all', ids = scope(), depts = [...new Set(ids.map(i => (D.users[i] || {}).dept).filter(Boolean))];
  sel.innerHTML = `<option value="all">${role() === 'admin' ? 'Everyone' : 'My whole team'}</option>` + depts.map(d => `<option value="d:${esc(d)}">Department: ${esc(d)}</option>`).join('') + ids.map(i => `<option value="u:${esc(i)}">${esc(nm(i))}</option>`).join('');
  sel.value = [...sel.options].some(o => o.value === cur) ? cur : 'all'; drawTrends();
}
$('trWho').onchange = () => drawTrends();
function trendData() {
  const v = $('trWho').value || 'all', ids = scope().filter(i => v === 'all' || (v.startsWith('d:') && (D.users[i] || {}).dept === v.slice(2)) || v === 'u:' + i), out = [];
  let y = +today.slice(0, 4), m = +today.slice(5, 7); const mks = []; for (let i = 0; i < 12; i++) { mks.unshift(y + '-' + pad(m)); if (--m === 0) { m = 12; y--; } }
  mks.forEach(mk => { const rs = ids.map(id => personMonth(id, mk)), rated = rs.filter(r => r.rate != null); out.push({ mk, rate: rated.length ? rated.reduce((a, r) => a + r.rate, 0) / rated.length : null, late: rs.reduce((a, r) => a + r.late, 0), ot: rs.reduce((a, r) => a + r.ot, 0) }); });
  return out;
}
function drawTrends() {
  const box1 = $('trRate'), box2 = $('trLate'); if (!box1.clientWidth) return; const data = trendData(), lab = mk => dayLabel(mk + '-01', { month: 'short' });
  { const W = box1.clientWidth, Hh = box1.clientHeight, L = 40, R = 10, T0 = 14, B = 24, X = i => L + i * (W - L - R) / 11, Y = v => T0 + (1 - v) * (Hh - T0 - B); let g = '';
    [0, .25, .5, .75, 1].forEach(v => { g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v * 100}%</text>`; });
    const al = D.settings.alertRate / 100; g += `<line x1="${L}" x2="${W - R}" y1="${Y(al)}" y2="${Y(al)}" stroke="var(--amber)" stroke-dasharray="5 4"/><text x="${L + 4}" y="${Y(al) + 14}" style="fill:var(--amber)">Alert ${D.settings.alertRate}%</text>`;
    const pts = data.map((d, i) => d.rate == null ? null : [X(i), Y(d.rate)]); let pth = ''; pts.forEach(p => { if (p) pth += (pth ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); });
    g += `<path d="${pth}" fill="none" stroke="var(--blue)" stroke-width="2.5"/>` + pts.map((p, i) => p ? `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="var(--blue)"><title>${lab(data[i].mk)} ${pct(data[i].rate)}</title></circle>` : '').join('');
    data.forEach((d, i) => { if (W > 520 || i % 2 === 1) g += `<text x="${X(i)}" y="${Hh - 6}" text-anchor="middle">${esc(lab(d.mk))}</text>`; }); box1.innerHTML = `<svg role="img" aria-label="Attendance rate by month">${g}</svg>`; }
  { const W = box2.clientWidth, Hh = box2.clientHeight, L = 36, R = 10, T0 = 14, B = 24, bw = (W - L - R) / 12, mx = Math.max(1, ...data.map(d => Math.max(d.late, d.ot))); let g = '';
    const Y = v => T0 + (1 - v / mx) * (Hh - T0 - B); [0, .5, 1].forEach(f => { g += `<line x1="${L}" x2="${W - R}" y1="${Y(mx * f)}" y2="${Y(mx * f)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(mx * f) + 4}" text-anchor="end">${Math.round(mx * f)}</text>`; });
    data.forEach((d, i) => { const x = L + i * bw, w = Math.max(2, bw * .35); g += `<rect x="${x + bw * .12}" y="${Y(d.late)}" width="${w}" height="${Y(0) - Y(d.late)}" fill="var(--amber)"><title>${lab(d.mk)}: ${d.late} late</title></rect><rect x="${x + bw * .12 + w + 2}" y="${Y(d.ot)}" width="${w}" height="${Y(0) - Y(d.ot)}" fill="var(--blue)"><title>${lab(d.mk)}: ${fmtH(d.ot)} h overtime</title></rect>`; if (W > 520 || i % 2 === 1) g += `<text x="${x + bw / 2}" y="${Hh - 6}" text-anchor="middle">${esc(lab(d.mk))}</text>`; });
    box2.innerHTML = `<svg role="img" aria-label="Late arrivals and overtime by month">${g}</svg>`; }
}
let wk = null;
function renderWeekly() {
  const sel = $('wkSel'), mon = mondayOf(today);
  if (sel.dataset.base !== mon) { sel.dataset.base = mon; sel.innerHTML = [0, 1, 2, 3, 4, 5].map(i => { const a = kAdd(mon, -7 * i); return `<option value="${a}|${kAdd(a, 6)}"${i === 1 ? ' selected' : ''}>${i === 0 ? 'This week · ' : i === 1 ? 'Last week · ' : ''}${esc(dshort(a))} – ${esc(dshort(kAdd(a, 6)))}</option>`; }).join(''); }
  const [from, to] = sel.value.split('|'); wk = C.weekly(scope(), from, to, role() === 'admin' ? 'All staff' : 'Team of ' + U().name); wk.from = from; wk.to = to;
  $('wkPrev').innerHTML = wk.html; if (!$('wkTo').value && U().email) $('wkTo').value = U().email;
}
$('wkSel').onchange = () => render();
$('wkMail').onclick = () => { if (!wk) return; const to = $('wkTo').value.split(',').map(x => x.trim()).filter(Boolean).join(','); location.href = 'mailto:' + encodeURIComponent(to).replace(/%2C/g, ',').replace(/%40/g, '@') + '?subject=' + encodeURIComponent(wk.subject) + '&body=' + encodeURIComponent(wk.text); say('wkMsg', 'Opening your email app.'); };
$('wkSend').onclick = async () => { if (!wk) return; say('wkMsg', 'Sending…'); const r = await act('weeklySend', { from: wk.from, to: wk.to, recipients: $('wkTo').value }); sayR('wkMsg', r); };
$('wkCopy').onclick = async () => { if (!wk) return; try { if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([wk.html], { type: 'text/html' }), 'text/plain': new Blob([wk.text], { type: 'text/plain' }) })]); else await navigator.clipboard.writeText(wk.text); say('wkMsg', 'Copied. Paste it into an email.'); } catch (e) { say('wkMsg', 'Copy was blocked by this browser. Use Download as HTML.', true); } };
$('wkFile').onclick = () => { if (wk) download('weekly-attendance-' + wk.from + '.html', '<!doctype html><meta charset="utf-8"><title>' + esc(wk.subject) + '</title>' + wk.html, 'text/html'); };

// ---------- print / PDF
const STL = { present: 'On time', late: 'Late', leave: 'Leave', holiday: 'Public holiday', absent: 'Absent', off: 'Day off', future: '', before: 'Not yet joined', pending: 'Today' };
function printReport(id, mk) {
  const r = personMonth(id, mk); let rows = '';
  for (let k = mk + '-01'; k <= monthEnd(mk); k = kAdd(k, 1)) {
    const x = dayStatus(id, k), rec = recs(id)[k], ph = holOn(k, r.region), lv = x === 'leave' || x === 'pending' ? onLeave(id, k) : null;
    rows += `<tr><td>${esc(dshort(k))}</td><td>${DOW[dow(k)]}</td><td>${esc(shiftLabel(id, k))}</td><td>${esc(ph && !(rec && rec.in) && !isWorkday(id, k) ? 'Holiday: ' + ph.name : lv ? lv.kind + (lv.part && lv.part !== 'full' ? ' (half)' : '') : STL[x] || x)}</td><td>${rec && rec.in ? hmOf(rec.in, id) : ''}</td><td>${rec && rec.in ? (rec.out ? hmOf(rec.out, id) : 'open') : ''}</td><td style="text-align:right">${rec && rec.in ? fmtH(hoursOf(rec, id)) : ''}</td><td style="text-align:right">${rec && otCounted(rec, id) ? fmtH(otCounted(rec, id)) : ''}</td><td>${rec ? esc([rec.mode, rec.note, rec.fixedBy ? 'corrected' : ''].filter(Boolean).join(' · ')) : ''}</td></tr>`;
  }
  const kp = [['Working days', r.wdays], ['Present', r.present], ['Late', r.late], ['Leave', fmtD(r.leave)], ['Absent', r.absent], ['Hours', fmtH(r.hours)], ['Overtime', fmtH(r.ot)], ['Attendance', pct(r.rate)]], u = D.users[id] || {};
  $('print').innerHTML = `${D.settings.logo ? `<img src="${esc(D.settings.logo)}" alt="">` : ''}<h1>Monthly attendance report</h1><p>${esc([D.settings.org, dayLabel(mk + '-01', { month: 'long', year: 'numeric' })].filter(Boolean).join(' · '))}</p>
<table style="width:auto"><tr><td>Employee</td><td><b>${esc(r.name)}</b></td></tr><tr><td>Employee ID</td><td>${esc(r.emp || '–')}</td></tr><tr><td>Department</td><td>${esc(r.dept || '–')}</td></tr><tr><td>Job title</td><td>${esc(u.title || '–')}</td></tr><tr><td>Location</td><td>${esc(r.region || '–')} (${esc(tzOf(id))})</td></tr></table>
<div class="kp">${kp.map(([k, v]) => `<div><b>${esc(v)}</b>${esc(k)}</div>`).join('')}</div>${r.flags.length ? `<p style="color:#b42318"><b>Alert:</b> ${esc(r.flags.join(', '))}</p>` : ''}
<table><thead><tr><th>Date</th><th>Day</th><th>Shift</th><th>Status</th><th>In</th><th>Out</th><th style="text-align:right">Hours</th><th style="text-align:right">Overtime</th><th>Mode / note</th></tr></thead><tbody>${rows}</tbody></table>
${r.lv.length ? `<h3>Approved leave</h3><table><tr><th>Type</th><th>From</th><th>To</th><th>Days this month</th></tr>${r.lv.map(l => `<tr><td>${esc(l.kind)}</td><td>${esc(l.from)}</td><td>${esc(l.to)}</td><td>${fmtD(leaveDays(id, l, mk + '-01', monthEnd(mk)))}</td></tr>`).join('')}</table>` : ''}
<p style="color:#666;margin-top:16px">Generated ${esc(new Date().toLocaleString('en-GB'))}</p>`;
  const old = document.title; document.title = ('attendance-' + r.name + '-' + mk).replace(/[^A-Za-z0-9-]+/g, '-').toLowerCase(); window.print(); setTimeout(() => { document.title = old; }, 1000);
}
$('myPdf').onclick = () => printReport(S.uid, $('myMonth').value || today.slice(0, 7));
$('dPdf').onclick = () => printReport(S.uid, today.slice(0, 7));

// ---------- admin
function deptOpts(cur) { const o = (D.settings.depts && D.settings.depts.length ? D.settings.depts : ['General']).slice(); if (cur && !o.includes(cur)) o.push(cur); return o.map(x => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join(''); }
function shiftOpts(cur) { return '<option value="">Standard (location rules)</option>' + (D.settings.shifts || []).map(s => `<option value="${esc(s.id)}"${s.id === cur ? ' selected' : ''}>${esc(s.name)} ${esc(s.start)}–${esc(s.end)}</option>`).join(''); }
function mgrOpts(cur, self) { return '<option value="">None</option>' + Object.values(D.users).filter(u => u.id !== self && u.active !== false && u.role !== 'staff').map(u => `<option value="${esc(u.id)}"${u.id === cur ? ' selected' : ''}>${esc(u.name)}</option>`).join(''); }
function renderAdmin() { ({ people: renderPeople, hol: renderHolAdmin, rules: renderRules, ltypes: renderLtypes, checks: renderChecks, mail: renderMail, data: renderData })[S.sub.admin](); }
function renderPeople() {
  { const cur = $('aReg').value; $('aReg').innerHTML = Object.keys(D.settings.locs || {}).map(o => `<option${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join(''); }
  $('aDept').innerHTML = deptOpts($('aDept').value); $('aShift').innerHTML = shiftOpts($('aShift').value); $('aMgr').innerHTML = mgrOpts($('aMgr').value, null);
  const us = Object.values(D.users).sort((a, b) => (a.active === false) - (b.active === false) || a.name.localeCompare(b.name));
  $('people').innerHTML = us.map(u => `<tr data-uid="${esc(u.id)}"><td data-l="Name"><button class="link" data-prof="${esc(u.id)}">${esc(u.name)}</button><br><small style="color:var(--mute)">@${esc(u.username)}${u.empId ? ' · ' + esc(u.empId) : ''}${u.email ? '' : ' · no email'}</small></td>
    <td data-l="Department"><select class="pd">${deptOpts(u.dept)}</select></td>
    <td data-l="Location"><select class="pg">${Object.keys(D.settings.locs || {}).map(o => `<option${u.region === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></td>
    <td data-l="Shift"><select class="ps">${shiftOpts(u.shift)}</select></td>
    <td data-l="Role"><select class="pr">${['staff', 'manager', 'admin'].map(o => `<option value="${o}"${u.role === o ? ' selected' : ''}>${o[0].toUpperCase() + o.slice(1)}</option>`).join('')}</select></td>
    <td data-l="Reports to"><select class="pm">${mgrOpts(u.manager, u.id)}</select></td>
    <td data-l="Status"><select class="pa"><option value="1"${u.active !== false ? ' selected' : ''}>Active</option><option value="0"${u.active === false ? ' selected' : ''}>Inactive</option></select></td>
    <td><span class="row" style="gap:6px"><button class="sec sm" data-save>Save</button><button class="sec sm" data-reset>Reset password</button></span><div class="msg${S.rowMsg && S.rowMsg.id === u.id && S.rowMsg.bad ? ' err' : ''}">${S.rowMsg && S.rowMsg.id === u.id ? esc(S.rowMsg.t) : ''}</div></td></tr>`).join('');
  S.rowMsg = null;
}
$('addForm').onsubmit = async e => { e.preventDefault();
  const r = await act('addUser', { name: $('aName').value.trim(), username: $('aUser').value.trim(), password: $('aPass').value, empId: $('aEmp').value.trim(), joinDate: $('aJoin').value, email: $('aEmail').value.trim(), dept: $('aDept').value, title: $('aTitle').value.trim(), region: $('aReg').value, shift: $('aShift').value, role: $('aRole').value, manager: $('aMgr').value });
  if (sayR('aMsg', r)) ['aName', 'aUser', 'aPass', 'aEmp', 'aTitle', 'aJoin', 'aEmail'].forEach(i => { $(i).value = ''; }); };
$('people').onclick = async e => {
  const pb = e.target.dataset.prof; if (pb) { S.pid = pb; S.tab = 'profile'; render(); return; }
  const tr = e.target.closest('tr'); if (!tr) return; const id = tr.dataset.uid;
  if (e.target.matches('[data-save]')) { const r = await act('updUser', { id, dept: tr.querySelector('.pd').value, region: tr.querySelector('.pg').value, shift: tr.querySelector('.ps').value, role: tr.querySelector('.pr').value, manager: tr.querySelector('.pm').value, active: tr.querySelector('.pa').value === '1' }); S.rowMsg = { id, t: r.error || 'Saved.', bad: !!r.error }; render(); }
  if (e.target.matches('[data-reset]')) { const r = await act('resetPw', { id }); S.rowMsg = { id, t: r.error || r.msg, bad: !!r.error }; render(); }
};
function renderHolAdmin() {
  { const cur = $('hRegion').value; $('hRegion').innerHTML = Object.keys(D.settings.locs || {}).map(o => `<option${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join(''); }
  const yrs = [...new Set([today.slice(0, 4), String(+today.slice(0, 4) + 1), ...Object.values(D.holidays).map(h => h.date.slice(0, 4))])].sort(), ys = $('hYear'), cur = ys.value || today.slice(0, 4);
  ys.innerHTML = yrs.map(y => `<option${y === cur ? ' selected' : ''}>${y}</option>`).join(''); const rg = $('hRegion').value, y = ys.value, hs = Object.values(D.holidays).filter(h => h.region === rg && h.date.startsWith(y)).sort((a, b) => a.date.localeCompare(b.date));
  $('hTable').innerHTML = hs.map(h => `<tr><td data-l="Date">${esc(dayLabel(h.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</td><td data-l="Day">${DOW[dow(h.date)]}${(D.settings.workdays || []).includes(dow(h.date)) ? '' : ' <span class="tag t-mute">Day off anyway</span>'}</td><td data-l="Holiday">${esc(h.name)}</td><td data-l="Type">${esc(h.type || '')}</td><td><button class="no sm" data-hdel="${esc(h.id)}">Remove</button></td></tr>`).join('');
  $('hEmpty').hidden = hs.length > 0;
}
$('hRegion').onchange = () => render(); $('hYear').onchange = () => render();
$('hAdd').onclick = async () => { const date = $('hDate').value; const r = await act('holAdd', { date, name: $('hName').value.trim(), region: $('hRegion').value, type: $('hType').value }); if (sayR('hMsg', r)) { $('hName').value = ''; $('hYear').innerHTML += `<option>${date.slice(0, 4)}</option>`; $('hYear').value = date.slice(0, 4); render(); } };
$('hTable').onclick = e => { const id = e.target.dataset.hdel; if (!id) return; if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Confirm'; return; } act('holDel', { id }); };
$('hTpl').onclick = () => download('holidays-template.csv', 'date,name,region,type\n2027-01-14,Pongal,India,State\n2027-02-01,Federal Territory Day,Malaysia,State\n', 'text/csv');
function parseCsv(t) { const rows = []; let row = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c; } if (f || row.length) { row.push(f); rows.push(row); } return rows.filter(r => r.some(x => x.trim())); }
$('hImport').onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = async () => { e.target.value = ''; const r = await act('holImport', { rows: parseCsv(String(rd.result).replace(/^﻿/, '')) }); sayR('hImpMsg', r); }; rd.readAsText(f); };
function renderRules() {
  const s = D.settings, v = (id, x) => { if (document.activeElement !== $(id)) $(id).value = x ?? ''; };
  v('sOrg', s.org); v('sDepts', (s.depts || []).join(', ')); v('sStart', s.start); v('sGrace', s.grace); v('sHours', s.hours); v('sBreak', s.defBreak); v('sOtMin', s.otMin); v('sAlert', s.alertRate); v('sLate', s.lateLimit); v('sIdle', s.idle);
  const L = s.locs || {}; v('sStartIN', (L.India || {}).start); v('sGraceIN', (L.India || {}).grace); v('sStartMY', (L.Malaysia || {}).start); v('sGraceMY', (L.Malaysia || {}).grace);
  v('sTz', s.tz); v('sTzIN', (L.India || {}).tz); v('sTzMY', (L.Malaysia || {}).tz);
  $('sOtAppr').checked = !!s.otApproval; $('sToil').checked = !!s.toil;
  $('sWork').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => `<label class="ck"><input type="checkbox" value="${d}"${(s.workdays || []).includes(d) ? ' checked' : ''}>${DOW[d]}</label>`).join('');
  $('shiftTable').innerHTML = (s.shifts || []).map(x => `<tr><td data-l="Name"><b>${esc(x.name)}</b></td><td data-l="Start">${esc(x.start)}</td><td data-l="End">${esc(x.end)}${x.end < x.start ? ' <span class="tag t-lv">overnight</span>' : ''}</td><td class="n" data-l="Grace">${esc(x.grace)} min</td><td class="n" data-l="Hours">${esc(x.hours)}</td><td data-l="People">${Object.values(D.users).filter(u => u.shift === x.id).length}</td><td><button class="no sm" data-shdel="${esc(x.id)}">Remove</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No shifts yet. Everyone uses the standard start time.</td></tr>';
}
$('saveRules').onclick = async () => {
  const loc = (a, b, z) => ({ start: $(a).value || '', grace: $(b).value === '' ? null : +$(b).value, tz: $(z).value.trim() });
  const r = await act('settings', { patch: { org: $('sOrg').value.trim(), depts: $('sDepts').value.split(',').map(x => x.trim()).filter(Boolean), start: $('sStart').value || '09:00', grace: $('sGrace').value, hours: $('sHours').value, defBreak: $('sBreak').value,
    workdays: [...$('sWork').querySelectorAll('input:checked')].map(i => +i.value), otMin: $('sOtMin').value, otApproval: $('sOtAppr').checked, toil: $('sToil').checked, alertRate: $('sAlert').value, lateLimit: $('sLate').value, idle: $('sIdle').value,
    tz: $('sTz').value.trim() || 'Asia/Kolkata', locs: { India: loc('sStartIN', 'sGraceIN', 'sTzIN'), Malaysia: loc('sStartMY', 'sGraceMY', 'sTzMY') } } });
  sayR('ruleMsg', r);
};
$('sLogo').onchange = e => { const f = e.target.files[0]; if (!f) return; const img = new Image(); img.onload = async () => { const sc = Math.min(1, 64 / img.height, 240 / img.width), c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  let url = c.toDataURL('image/png'); if (url.length > 100000) url = c.toDataURL('image/jpeg', .85); URL.revokeObjectURL(img.src); e.target.value = ''; const r = await act('settings', { patch: { logo: url } }); sayR('ruleMsg', r, 'Logo saved.'); }; img.onerror = () => say('ruleMsg', 'That file is not an image.', true); img.src = URL.createObjectURL(f); };
$('sLogoDel').onclick = () => act('settings', { patch: { logo: '' } });
$('shAdd').onclick = async () => { const r = await act('shiftAdd', { name: $('shName').value.trim(), start: $('shStart').value, end: $('shEnd').value, grace: $('shGrace').value, hours: $('shHours').value }); if (sayR('shMsg', r)) $('shName').value = ''; };
$('shiftTable').onclick = e => { const id = e.target.dataset.shdel; if (!id) return; if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Confirm'; return; } act('shiftDel', { id }); };
let ltDraft = null;
function renderLtypes() {
  const list = ltDraft || ltypes().map(t => ({ ...t, was: t.name }));
  $('ltTable').innerHTML = list.map((t, i) => `<tr data-i="${i}"><td><input class="ln" value="${esc(t.name)}" maxlength="40" aria-label="Leave type name"></td><td class="n"><input class="ld w7" type="number" min="0" max="365" step="0.5" value="${t.days == null ? '' : esc(t.days)}" ${t.toil ? 'disabled' : ''} placeholder="${t.toil ? 'Earned' : 'No limit'}" aria-label="Days per year"></td><td class="n"><input class="lc2 w7" type="number" min="0" max="60" step="0.5" value="${esc(t.carry || 0)}" ${t.toil ? 'disabled' : ''} aria-label="Carry forward"></td><td><input type="checkbox" class="la"${t.accrue ? ' checked' : ''}${t.toil ? ' disabled' : ''} aria-label="Accrue monthly"></td><td><input type="checkbox" class="lp"${t.paid !== false ? ' checked' : ''} aria-label="Paid"></td><td>${t.toil ? '<small style="color:var(--mute)">Earned from day-off work</small>' : '<button class="no sm" data-ltdel>Remove</button>'}</td></tr>`).join('');
  ltDraft = list;
}
function readLtypes() { return [...$('ltTable').querySelectorAll('tr')].map(tr => { const o = ltDraft[+tr.dataset.i] || {}; const d = tr.querySelector('.ld').value; return { ...o, name: tr.querySelector('.ln').value.trim() || o.name || 'Leave', days: o.toil ? null : d === '' ? null : +d, carry: +tr.querySelector('.lc2').value || 0, accrue: tr.querySelector('.la').checked, paid: tr.querySelector('.lp').checked }; }); }
$('ltAdd').onclick = () => { ltDraft = readLtypes(); ltDraft.push({ name: 'New leave type', days: null, carry: 0, accrue: false, paid: true }); renderLtypes(); };
$('ltTable').onclick = e => { if (!e.target.matches('[data-ltdel]')) return; const i = +e.target.closest('tr').dataset.i, cur = readLtypes(), t = cur[i];
  if (Object.values(D.leaves).some(m => Object.values(m).some(l => l.kind === t.was)) && e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'In use · confirm'; return; } cur.splice(i, 1); ltDraft = cur; renderLtypes(); say('ltMsg', 'Removed. Press Save to keep the change.'); };
$('ltSave').onclick = async () => { const list = readLtypes(); const r = await act('leaveTypes', { list }); if (!r.error) ltDraft = null; sayR('ltMsg', r); render(); };
document.querySelector('.subtabs[data-for=admin]').addEventListener('click', () => { ltDraft = null; });
function renderChecks() {
  $('gMode').value = D.settings.geo || 'off'; $('pMode').value = D.settings.selfie || 'off'; if (document.activeElement !== $('pDays')) $('pDays').value = D.settings.photoDays || 30;
  $('offTable').innerHTML = (D.settings.offices || []).map(o => `<tr><td data-l="Office"><b>${esc(o.name)}</b></td><td data-l="Latitude">${esc(o.lat)}</td><td data-l="Longitude">${esc(o.lng)}</td><td class="n" data-l="Radius">${esc(o.radius)}</td><td><button class="no sm" data-ofdel="${esc(o.id)}">Remove</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No offices yet.</td></tr>';
}
$('gSave').onclick = async () => sayR('gMsg', await act('settings', { patch: { geo: $('gMode').value } }));
$('pSave').onclick = async () => sayR('pMsg', await act('settings', { patch: { selfie: $('pMode').value, photoDays: $('pDays').value } }));
$('ofHere').onclick = async () => { say('ofMsg', 'Getting location…'); const p = await getPos(); if (p.err) return say('ofMsg', p.err, true); $('ofLat').value = p.lat.toFixed(6); $('ofLng').value = p.lng.toFixed(6); say('ofMsg', `Got it (accurate to about ${p.acc} m).`); };
$('ofAdd').onclick = async () => { const r = await act('officeAdd', { name: $('ofName').value.trim(), lat: $('ofLat').value, lng: $('ofLng').value, radius: $('ofRad').value }); if (sayR('ofMsg', r)) ['ofName', 'ofLat', 'ofLng'].forEach(i => { $(i).value = ''; }); };
$('offTable').onclick = e => { const id = e.target.dataset.ofdel; if (id) act('officeDel', { id }); };
function renderMail() {
  const m = D.settings.mail || {}, ck = (id, k) => { $(id).checked = !!m[k]; }, v = (id, x) => { if (document.activeElement !== $(id)) $(id).value = x ?? ''; };
  ck('mNewReq', 'newReq'); ck('mDec', 'decisions'); ck('mLate', 'lateLimit'); ck('mDigest', 'digest'); ck('mRemind', 'remindStaff'); ck('mMissed', 'missedOut'); ck('mWeekly', 'weekly'); ck('mMonthly', 'monthly');
  v('mDigestAt', m.digestAt); v('mMissedAt', m.missedOutAt); v('mWeeklyAt', m.weeklyAt); v('mWeeklyExtra', m.weeklyExtra); v('mMonthlyTo', m.monthlyTo); if (!$('mTestTo').value) $('mTestTo').value = U().email || '';
  $('mailWarn').hidden = !!D.mailReady;
  $('mailLog').innerHTML = (D.mailLog || []).slice().reverse().map(x => `<tr><td data-l="When">${esc(new Date(x.at).toLocaleString())}</td><td data-l="Type">${esc(x.kind)}</td><td data-l="To">${esc(x.to)}</td><td data-l="Subject">${esc(x.subject)}</td><td data-l="Result">${x.status === 'sent' ? '<span class="tag t-ok">Sent</span>' : `<span class="tag t-no">${esc(x.status)}</span> <small>${esc(x.err)}</small>`}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No emails yet.</td></tr>';
}
$('mSave').onclick = async () => sayR('mMsg', await act('settings', { patch: { mail: { newReq: $('mNewReq').checked, decisions: $('mDec').checked, lateLimit: $('mLate').checked, digest: $('mDigest').checked, digestAt: $('mDigestAt').value, remindStaff: $('mRemind').checked,
  missedOut: $('mMissed').checked, missedOutAt: $('mMissedAt').value, weekly: $('mWeekly').checked, weeklyAt: $('mWeeklyAt').value, weeklyExtra: $('mWeeklyExtra').value, monthly: $('mMonthly').checked, monthlyTo: $('mMonthlyTo').value } } }));
$('mTest').onclick = async () => { say('mTestMsg', 'Sending…'); sayR('mTestMsg', await act('testEmail', { to: $('mTestTo').value })); };
function renderData() {
  const f = $('auFilter').value.trim().toLowerCase(), rows = (D.audit || []).slice().reverse().filter(a => !f || (nm(a.by) + ' ' + a.action + ' ' + a.detail).toLowerCase().includes(f)).slice(0, 300);
  $('auBody').innerHTML = rows.map(a => `<tr><td data-l="When">${esc(new Date(a.at).toLocaleString())}</td><td data-l="Who">${esc(a.by ? nm(a.by) : 'System')}</td><td data-l="Action">${esc(a.action)}</td><td data-l="Details">${esc(a.detail)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Nothing logged yet.</td></tr>';
}
$('auFilter').oninput = () => renderData();
$('auCsv').onclick = () => download('audit-log-' + today + '.csv', '﻿' + ['When,Who,Action,Details', ...(D.audit || []).map(a => [csvq(new Date(a.at).toLocaleString()), csvq(a.by ? nm(a.by) : 'System'), csvq(a.action), csvq(a.detail)].join(','))].join('\n'), 'text/csv');
let pendingRestore = null;
$('bkLoad').onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { e.target.value = ''; try { const d = JSON.parse(rd.result); if (!d || typeof d.users !== 'object' || !d.settings) throw 0; pendingRestore = d; } catch (x) { return say('bkMsg', 'That file is not a valid backup.', true); }
  say('bkMsg', `Backup loaded: ${Object.keys(pendingRestore.users).length} people. Press the red button to replace all current data with it.`); $('bkWipe').textContent = 'Replace current data with backup'; $('bkWipe').dataset.mode = 'restore'; $('bkWipe').dataset.sure = ''; }; rd.readAsText(f); };
$('bkWipe').onclick = async () => {
  const b = $('bkWipe'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = b.dataset.mode === 'restore' ? 'Click again to replace all data' : 'Click again to erase everything'; return; }
  const r = b.dataset.mode === 'restore' && pendingRestore ? await act('restore', { data: pendingRestore }) : await act('wipe', { confirm: 'ERASE' });
  pendingRestore = null; b.dataset.sure = ''; b.dataset.mode = ''; b.textContent = 'Erase all data'; if (r.error) say('bkMsg', r.error, true);
};

// ---------- account & profile
function historyTable(uid) {
  const ys = [], cy = +today.slice(0, 4), jy = +(joined(uid) || today).slice(0, 4); for (let y = Math.min(jy, cy); y <= cy; y++) ys.push(String(y));
  const types = ltypes().filter(t => ys.some(y => usedLeave(uid, t.name, y) > 0) || t.name === 'Annual leave');
  return '<thead><tr><th>Year</th>' + types.map(t => `<th class="n">${esc(t.name)}</th>`).join('') + '</tr></thead><tbody>' + ys.reverse().map(y => '<tr><td>' + y + '</td>' + types.map(t => `<td class="n">${fmtD(usedLeave(uid, t.name, y))}</td>`).join('') + '</tr>').join('') + '</tbody>';
}
function renderAcct() {
  const u = U(); $('acctInfo').innerHTML = [['Name', u.name], ['Username', u.username], ['Role', u.role], ['Employee ID', u.empId || '–'], ['Department', u.dept || '–'], ['Job title', u.title || '–'], ['Location', (u.region || '–') + ' · ' + tzOf(u.id)], ['Default shift', (shiftById(u.shift) || { name: 'Standard' }).name], ['Joined', joined(u.id) || '–'], ['Manager', u.manager ? nm(u.manager) : 'None']].map(([k, v]) => `<li><span style="color:var(--mute)">${esc(k)}:</span> ${esc(v)}</li>`).join('');
  const v = (id, x) => { if (document.activeElement !== $(id)) $(id).value = x ?? ''; }; v('meEmail', u.email); v('mePhone', u.phone); v('meEm', u.emergency); $('myHist').innerHTML = historyTable(u.id);
}
$('meForm').onsubmit = async e => { e.preventDefault(); setLang($('meLang').value); sayR('meMsg', await act('me', { email: $('meEmail').value.trim(), phone: $('mePhone').value.trim(), emergency: $('meEm').value.trim(), lang: $('meLang').value })); };
$('pwForm').onsubmit = async e => { e.preventDefault(); const r = await act('pw', { old: $('pwOld').value, new: $('pwNew').value }); if (sayR('pwMsg', r)) { $('pwOld').value = ''; $('pwNew').value = ''; } };
function renderProfile() {
  const u = D.users[S.pid]; if (!u) { S.tab = 'admin'; return render(); } $('pfTitle').textContent = u.name;
  const v = (id, x) => { if (document.activeElement !== $(id)) $(id).value = x ?? ''; }; v('pfName', u.name); v('pfUser', u.username); v('pfEmp', u.empId); v('pfJoin', u.joinDate || joined(u.id)); v('pfTitleIn', u.title); v('pfEmail', u.email); v('pfPhone', u.phone); v('pfEm', u.emergency); v('pfNotes', u.notes);
  $('pfDocs').innerHTML = (u.docs || []).map((d, i) => `<li>${/^https:\/\//.test(d.url) ? `<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.name)}</a>` : esc(d.name)} <button class="link" data-docdel="${i}" style="color:var(--red);margin-left:8px">Remove</button></li>`).join('') || '<li class="note">No documents linked.</li>';
  $('pfHist').innerHTML = historyTable(u.id);
}
$('pfBack').onclick = () => { S.tab = 'admin'; S.sub.admin = 'people'; render(); };
$('pfForm').onsubmit = async e => { e.preventDefault(); sayR('pfMsg', await act('profile', { id: S.pid, name: $('pfName').value.trim(), username: $('pfUser').value.trim(), empId: $('pfEmp').value.trim(), joinDate: $('pfJoin').value, title: $('pfTitleIn').value.trim(), email: $('pfEmail').value.trim(), phone: $('pfPhone').value.trim(), emergency: $('pfEm').value.trim(), notes: $('pfNotes').value })); };
$('pfDocAdd').onclick = async () => { const r = await act('docAdd', { id: S.pid, name: $('pfDocName').value.trim(), url: $('pfDocUrl').value.trim() }); if (sayR('pfMsg', r, 'Linked.')) { $('pfDocName').value = ''; $('pfDocUrl').value = ''; } };
$('pfDocs').onclick = e => { const i = e.target.dataset.docdel; if (i != null) act('docDel', { id: S.pid, i: +i }); };

// ---------- setup, login, quick punch
$('gSetup').onsubmit = async e => { e.preventDefault(); const r = await api('/api/setup', { org: $('suOrg').value.trim(), name: $('suName').value.trim(), username: $('suUser').value.trim(), password: $('suPass').value, email: $('suEmail').value.trim(), region: $('suReg').value.trim(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); if (r.error) return say('suMsg', r.error, true); S.tab = 'dash'; await refresh(); };
let quick = false;
function setMode(q) { quick = q; $('mSign').setAttribute('aria-pressed', !q); $('mQuick').setAttribute('aria-pressed', q); $('quickMode').hidden = !q; $('lgBtn').dataset.i18n = q ? 'quick' : 'sign_in'; $('lgBtn').dataset.en = q ? 'Clock in / out' : 'Sign in'; applyI18n(); say('lgMsg', ''); }
$('mSign').onclick = () => setMode(false); $('mQuick').onclick = () => setMode(true);
// Two-step sign-in: ask for the authenticator (or recovery) code. A fuller screen can replace this prompt later.
async function twoStep(ticket) { for (let i = 0; i < 3; i++) { const code = window.prompt('Enter the 6-digit code from your authenticator app (or a recovery code):'); if (code === null) return { error: 'Sign-in cancelled.' }; const r = await api('/api/login2fa', { ticket, code }); if (!r.error) return r; if (r.restart) return r; } return { error: 'Too many wrong codes.' }; }
$('loginForm').onsubmit = async e => {
  e.preventDefault(); const username = $('lgUser').value, password = $('lgPass').value; $('lgBtn').disabled = true; say('lgMsg', 'Checking…');
  try {
    if (!quick) { const r = await api('/api/login', { username, password }); if (r.error) return say('lgMsg', r.error, true); if (r.need2fa) { const r2 = await twoStep(r.ticket); if (r2.error) return say('lgMsg', r2.error, true); } $('lgPass').value = ''; say('lgMsg', ''); S.tab = 'dash'; await refresh(); const u = U(); if (u && u.lang) setLang(u.lang); return; }
    let code = ''; let probe = await api('/api/quick', { username, password, probe: true }); if (probe.need2fa) { code = window.prompt('Enter the 6-digit code from your authenticator app:') || ''; probe = await api('/api/quick', { username, password, probe: true, code }); } if (probe.error) return say('lgMsg', probe.error, true);
    let extra = {}; if (probe.next === 'in') { extra = await checkInExtras(probe); if (extra.cancel) return say('lgMsg', 'Clock-in cancelled.'); }
    const r = await api('/api/quick', { username, password, code, mode: $('qMode').value, ...extra }); $('lgPass').value = ''; $('lgUser').value = '';
    say('lgMsg', r.error || r.msg, !!r.error || r.ok === false);
  } finally { $('lgBtn').disabled = false; }
};
$('logout').onclick = async () => { await api('/api/logout', {}); D = null; S.uid = null; await refresh(); };
let lastAct = Date.now(); ['click', 'keydown', 'pointermove', 'touchstart'].forEach(ev => addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true }));
setInterval(() => { const m = Number(D && D.settings.idle || 0); if (S.uid && m > 0 && Date.now() - lastAct > m * 6e4) $('logout').click(); }, 15000);

applyTheme(); applyI18n(); if (location.hash === '#quick') setMode(true);
refresh();
})();
