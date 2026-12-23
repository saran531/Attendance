/* pages/onboarding.js — HR onboarding board (invitations, progress, leavers) and the employee's first-sign-in welcome. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

let tab = 'onboarding', obHost = null;
const D = () => App.D;

const step = (ok, text) => `<span class="${ok ? 'strong' : 'mute'}" style="white-space:nowrap">${ok ? '\u2713' : '\u25cb'} ${esc(text)}</span>`;
const tasksOf = u => (u.onboard && Array.isArray(u.onboard.tasks)) ? u.onboard.tasks : [];
const taskStats = u => { const t = tasksOf(u); return { total: t.length, done: t.filter(x => x.done).length }; };

function boardData() {
  const all = Kit.allUsers(true), tdy = Kit.today();
  const onboarding = all.filter(u => u.active !== false && ((u.onboard && u.onboard.done === false) || u.mustChange));
  const leaving = all.filter(u => u.exitDate && (u.active !== false || u.exitDate >= window.AttUtil.kAdd(tdy, -30)));
  return { onboarding, leaving, tdy };
}

function renderBoard(d, hostPane) {
  const pane = hostPane || document.getElementById('p-onboarding');
  if (!pane) return;
  if (pane.id !== 'p-onboarding' && document.getElementById('p-onboarding')) document.getElementById('p-onboarding').innerHTML = '';
  obHost = pane;
  const b = boardData(), manage = Kit.has('onboarding.manage');
  const joinedSoon = Kit.allUsers().filter(u => u.joinDate && u.joinDate > b.tdy).length;
  let body = '';
  if (tab === 'onboarding') {
    body = Kit.table([
      { h: 'Person', v: u => `<button type="button" class="link" data-act="open" data-arg="${esc(u.id)}">${esc(u.name)}</button><div class="mute" style="font-size:12px">${esc(u.title || '')}${u.title && u.dept ? ' \u00b7 ' : ''}${esc(u.dept || '')}</div>` },
      { h: 'Added', v: u => esc(Kit.when(u.created)) },
      { h: 'Progress', v: u => `<div style="display:grid;gap:2px">${step(true, 'Account created')}${step(!u.mustChange, 'Password chosen')}${step(!(u.onboard && u.onboard.done === false), 'Contact details confirmed')}${step(!!(u.dept && u.manager), 'Department and manager set')}</div>` },
      { h: 'Checklist', v: u => { const s = taskStats(u); return manage ? `<button type="button" class="link sm" data-act="checklist" data-arg="${esc(u.id)}">${s.total ? `${s.done} of ${s.total} done` : 'Start checklist'}</button>` : esc(s.total ? `${s.done} of ${s.total} done` : '\u2013'); } },
      { h: '', v: u => (manage ? `<span class="stack-btn"><button type="button" class="sec sm" data-act="invite" data-arg="${esc(u.id)}">Send invitation again</button><button type="button" class="link sm" data-act="open" data-arg="${esc(u.id)}">Edit</button></span>` : '') },
    ], b.onboarding, { empty: 'Nobody is waiting to finish onboarding.' });
  } else {
    body = Kit.table([
      { h: 'Person', v: u => `<button type="button" class="link" data-act="open" data-arg="${esc(u.id)}">${esc(u.name)}</button>` },
      { h: 'Department', v: u => esc(u.dept || '\u2013') }, { h: 'Manager', v: u => esc(u.manager ? Kit.nameOf(u.manager) : '\u2013') },
      { h: 'Last working day', v: u => esc(Kit.dlong(u.exitDate)) },
      { h: 'Status', v: u => (u.active === false ? Kit.tag('Left', 't-mute') : Kit.tag(u.exitDate < b.tdy ? 'Leaving' : 'Leaving soon', 't-warn')) },
      { h: 'Reason', v: u => esc((u.offboard && u.offboard.reason) || '\u2013') },
    ], b.leaving.sort((x, y) => x.exitDate.localeCompare(y.exitDate)), { empty: 'Nobody is leaving.' });
  }
  pane.innerHTML = `
    <div class="card">
      <div class="toolbar"><div><h2 style="margin:0">Onboarding and offboarding</h2><p style="margin:2px 0 0">Follow new joiners until they have signed in, and manage leavers.</p></div>
        <div class="btnrow">${manage ? '<button type="button" class="sec sm" data-act="templates">Checklist templates</button>' : ''}${Kit.has('people.manage') ? '<button type="button" class="pri sm" data-act="add">Add person</button>' : ''}${manage ? '<button type="button" class="no sm" data-act="offboardPick">Offboard someone</button>' : ''}</div></div>
      <div class="stats" style="margin-top:12px">
        <div class="tile"><b>${b.onboarding.length}</b><span>Finishing onboarding</span></div>
        <div class="tile"><b>${joinedSoon}</b><span>Joining soon</span></div>
        <div class="tile"><b>${b.leaving.filter(u => u.active !== false).length}</b><span>Leaving</span></div>
      </div>
    </div>
    <div class="card">${Kit.subtabs([['onboarding', 'New joiners', b.onboarding.length], ['leaving', 'Leavers', b.leaving.length]], tab, 'tab')}${body}</div>`;
  if (!pane.__b) {
    pane.__b = true;
    UI.actions(pane, {
      tab: t => { tab = t; renderBoard(D(), obHost); },
      open: id => App.go('person', { id }),
      add: () => window.Pages && window.Pages.openAdd && window.Pages.openAdd(),
      checklist: id => { const u = D().users[id]; if (u) openChecklist(u); },
      templates: () => openTemplates(),
      invite: async id => { const res = await Kit.act('inviteResend', { id }); if (Kit.ok(res) && res.data) UI.info('Temporary password', `<p>${esc(res.msg)}</p><div class="code">${esc(res.data)}</div>`); },
      offboardPick: () => {
        const list = Kit.scopeUsers().filter(u => u.role !== 'admin' || Kit.has('*'));
        Kit.modal('Offboard someone', Kit.select('id', 'Who is leaving?', Kit.peopleOpts(list, 'Choose a person'), ''), { submit: 'Continue', onSubmit: v => { const u = D().users[v.id]; if (!u) { UI.msg('kitMsg', 'Choose a person.', 'err'); return false; } setTimeout(() => window.Pages.openOffboard(u), 50); return true; } });
      },
    });
  }
}

/* ---------- checklists and templates */
function openChecklist(u) {
  const tasks = tasksOf(u), tpls = (D().settings || {}).onboardingTemplates || [];
  const body = `<p class="note" style="margin:0 0 10px">${esc(u.name)}${u.title ? ' \u00b7 ' + esc(u.title) : ''}. Tick a task when it is done; untick it to reopen.</p>
    ${tasks.length ? `<div class="check-grid">${tasks.map(t => `<label class="ck"><input type="checkbox" name="task[]" value="${esc(t.id)}"${t.done ? ' checked' : ''}> ${esc(t.label)}</label>`).join('')}</div>` : '<div class="banner-inline">No checklist yet. Add tasks below, or apply a template.</div>'}
    <div class="form-grid" style="margin-top:12px"><div class="span2"><label>Add tasks (one per line)</label><textarea name="newTasks" rows="3" placeholder="Collect the signed NDA"></textarea></div></div>
    ${tpls.length ? `<div class="toolbar" style="margin-top:12px;align-items:flex-end"><div class="grow"><label>Template</label><select name="template">${tpls.map(t => `<option value="${esc(t.id)}">${esc(t.name)} (${(t.tasks || []).length})</option>`).join('')}</select></div><button type="button" class="sec" data-apply-template>Replace with template</button></div>` : ''}`;
  const dlg = Kit.modal('Onboarding checklist', body, {
    submit: 'Save checklist',
    onSubmit: v => Kit.send('onboardTaskSave', { id: u.id, done: v.task || [], add: String(v.newTasks || '').split('\n').map(x => x.trim()).filter(Boolean) })
  });
  const btn = dlg.querySelector('[data-apply-template]');
  if (btn) btn.onclick = async () => {
    const tpl = dlg.querySelector('[name=template]').value;
    const res = await Kit.act('onboardApply', { id: u.id, template: tpl });
    if (Kit.ok(res)) { dlg.close(); setTimeout(() => { const nu = D().users[u.id]; if (nu) openChecklist(nu); }, 120); }
  };
}

let tplDialog = null;
function openTemplates() {
  const tpls = (D().settings || {}).onboardingTemplates || [];
  const rows = tpls.length ? tpls.map(t => `<div class="tpl-row"><div><b>${esc(t.name)}</b><div class="note">${esc((t.tasks || []).join(' \u00b7 ') || 'No tasks')}</div></div><div class="btnrow"><button type="button" class="link sm" data-tpl-edit="${esc(t.id)}">Edit</button><button type="button" class="link sm" data-tpl-del="${esc(t.id)}">Remove</button></div></div>`).join('') : Kit.empty('No templates yet.');
  const dlg = Kit.modal('Onboarding templates', `<p class="note" style="margin:0 0 8px">Templates are reusable checklists for documents, assets, probation and first-week tasks. Applying one copies its tasks to a person; later template edits do not change people already on it.</p>${rows}<div class="btnrow" style="margin-top:12px"><button type="button" class="pri sm" data-tpl-add>Add template</button></div>`, { hideCancel: true, submit: 'Done', onSubmit: async () => true });
  tplDialog = dlg;
  dlg.querySelectorAll('[data-tpl-edit]').forEach(b => { b.onclick = () => { const t = tpls.find(x => x.id === b.getAttribute('data-tpl-edit')); if (t) editTemplate(t); }; });
  dlg.querySelectorAll('[data-tpl-del]').forEach(b => { b.onclick = async () => {
    const t = tpls.find(x => x.id === b.getAttribute('data-tpl-del')); if (!t) return;
    if (!(await Kit.confirm('Remove template', `Remove “${t.name}”? People already using it keep their tasks.`, 'Remove'))) return;
    if (Kit.ok(await Kit.act('onboardTemplateDel', { id: t.id }))) { dlg.close(); setTimeout(openTemplates, 120); }
  }; });
  const add = dlg.querySelector('[data-tpl-add]'); if (add) add.onclick = () => editTemplate(null);
}

function editTemplate(t) {
  const editing = !!t;
  const dlg = Kit.modal(editing ? 'Edit template' : 'Add template', `<div class="form-grid">
      ${Kit.input('name', 'Template name', editing ? t.name : '', 'required maxlength="60" placeholder="Standard onboarding"')}
      ${Kit.textarea('tasks', 'Tasks (one per line)', editing ? (t.tasks || []).join('\n') : '', 'rows="7" placeholder="Sign the employment contract\nAssign a laptop\nAdd to payroll"', 'span2')}
    </div><p class="note" style="margin:0">A template can hold up to 50 tasks. Apply it from a person's checklist.</p>`, {
    submit: editing ? 'Save template' : 'Add template',
    onSubmit: async v => {
      const ok = await Kit.send('onboardTemplateSave', { id: editing ? t.id : '', name: v.name, tasks: String(v.tasks || '').split('\n').map(x => x.trim()).filter(Boolean) });
      if (ok) { if (tplDialog) { try { tplDialog.close(); } catch (e) { } } setTimeout(openTemplates, 120); }
      return ok;
    }
  });
  return dlg;
}
window.Pages = window.Pages || {};
window.Pages.openChecklist = openChecklist;

/* ---------- the employee's welcome ---------- */
function renderWelcome(d) {
  const pane = document.getElementById('p-onboard');
  const me = d.users[d.me]; if (!me) return;
  const mgr = me.manager ? Kit.nameOf(me.manager) : '';
  pane.innerHTML = `
    <div class="card" style="max-width:720px">
      <h2>Welcome, ${esc(me.name.split(' ')[0])}</h2>
      <p>Two quick steps before you start: check where you work, then confirm how we can reach you.</p>
      <h3>1. Your setup</h3>
      ${Kit.kv([['Department', me.dept || 'Not set yet'], ['Job title', me.title || ''], ['Location', me.region], ['Reporting manager', mgr || 'Not set yet'], ['Shift', Kit.shiftName(me.shift) || 'Standard working hours'], ['Joining date', me.joinDate ? Kit.dlong(me.joinDate) : '']])}
      <p class="note">If something here is wrong, tell your HR team. They can fix it from the people directory.</p>
      <h3 style="margin-top:18px">2. Your contact details</h3>
      <form id="obForm" novalidate>
        <div class="form-grid">
          ${Kit.input('email', 'Email', me.email, 'type="email" autocomplete="email"')}
          ${Kit.input('phone', 'Phone', me.phone, 'type="tel" autocomplete="tel"')}
          ${Kit.input('emergency', 'Emergency contact (name and number)', me.emergency, '', 'span2')}
        </div>
        <div style="margin-top:12px">${Kit.check('confirm', 'These details are correct.', false)}</div>
        <div class="btnrow" style="margin-top:12px"><button type="submit" class="pri">Finish and go to my dashboard</button><button type="button" class="link" data-act="later">Do this later</button></div>
        <div id="obMsg" class="msg" hidden></div>
      </form>
    </div>`;
  if (!pane.__b) {
    pane.__b = true;
    pane.addEventListener('submit', async e => {
      e.preventDefault(); const v = Kit.read(e.target);
      const res = await Kit.act('onboardDone', { email: v.email, phone: v.phone, emergency: v.emergency, confirm: v.confirm === true }, { msgId: 'obMsg' });
      if (Kit.ok(res)) App.go('home');
    });
    UI.actions(pane, { later: () => { App.S.skipOnboard = true; App.go('home'); } });
  }
}

window.Pages = window.Pages || {};
window.Pages.renderOnboarding = renderBoard;
App.registerRoute('onboarding', { render: d => d && d.auth && renderBoard(d) });
App.registerRoute('onboard', { render: d => d && d.auth && renderWelcome(d) });
