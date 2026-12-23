/* pages/announcements.js — post and manage announcements for everyone, a department or a location. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;

function render(d) {
  const pane = document.getElementById('p-announcements'), list = (d.announce || []).slice().sort((a, b) => b.created - a.created), tdy = Kit.today();
  pane.innerHTML = `
    <div class="card" style="max-width:820px"><h2>Post an announcement</h2><p class="note" style="margin:0 0 8px">It appears at the top of every screen for the audience you choose and shows in their inbox.</p>
      <form id="anForm" novalidate>${Kit.input('title', 'Title', '', 'maxlength="100" required')}${Kit.textarea('body', 'Message', '', 'maxlength="1000" required')}
        <div class="form-grid" style="margin-top:10px">${Kit.select('dept', 'Department', [['', 'Everyone']].concat(Kit.depts()), '')}${Kit.select('region', 'Location', [['', 'All locations']].concat(Kit.locs()), '')}${Kit.input('until', 'Show until (optional)', '', 'type="date"')}</div>
        ${d.mailReady ? `<div style="margin-top:10px">${Kit.check('email', 'Also email it', false)}</div>` : ''}
        <div class="btnrow" style="margin-top:12px"><button type="submit" class="pri">Post</button></div><div id="anMsg" class="msg" hidden></div></form></div>
    <div class="card"><h2>Announcements</h2>${Kit.table([
      { h: 'Title', v: a => `<span class="strong">${esc(a.title)}</span><div style="font-size:13px">${esc(a.body)}</div>` },
      { h: 'Audience', v: a => esc([a.audience && a.audience.dept, a.audience && a.audience.region].filter(Boolean).join(' \u00b7 ') || 'Everyone') },
      { h: 'Posted', v: a => esc(Kit.when(a.created)) + `<div class="mute" style="font-size:12px">by ${esc(Kit.nameOf(a.by))}</div>` },
      { h: 'Status', v: a => (a.until && a.until < tdy ? Kit.tag('Ended', 't-mute') : Kit.tag(a.until ? 'Until ' + Kit.dshort(a.until) : 'Showing', 't-ok')) },
      { h: '', v: a => `<button type="button" class="link sm" data-act="del" data-arg="${esc(a.id)}">Delete</button>` }], list, { empty: 'No announcements yet.' })}</div>`;
  if (!pane.__b) {
    pane.__b = true;
    pane.addEventListener('submit', async e => {
      e.preventDefault(); const v = Kit.read(e.target);
      const res = await Kit.act('announcePost', { title: v.title, body: v.body, dept: v.dept, region: v.region, until: v.until, email: !!v.email }, { msgId: 'anMsg' });
      if (Kit.ok(res)) e.target.reset();
    });
    UI.actions(pane, { del: async id => { if (await Kit.confirm('Delete announcement', 'Delete this announcement?', 'Delete')) Kit.act('announceDel', { id }); } });
  }
}

App.registerRoute('announcements', { render: d => d && d.auth && render(d) });
