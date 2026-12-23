const {chromium}=require('playwright');const fs=require('fs');const B=process.env.BASE||'http://localhost:3999/';const OUT=process.env.OUT||'.';
async function launchBrowser(){
  try{return await chromium.launch();}catch(e){}
  const candidates=[
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge'
  ].filter(Boolean);
  for(const exe of candidates){if(fs.existsSync(exe))return chromium.launch({executablePath:exe});}
  throw new Error('No supported Chromium browser found. Install Playwright Chromium (`npx playwright install chromium`) or set CHROME_PATH to a Chrome/Edge executable.');
}
(async()=>{const br=await launchBrowser();const errs=[];
const mk=async(opts={})=>{const ctx=await br.newContext({acceptDownloads:true,...opts});const p=await ctx.newPage();p.on('pageerror',e=>errs.push('pageerror '+e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource: .*(400|401|403)/.test(m.text()))errs.push('console '+m.text())});p.on('dialog',d=>d.accept());return p};
// ---------- fresh server: setup first ----------
const a=await mk();await a.goto(B);
await a.waitForSelector('#suOrg');
await a.fill('#suOrg','Acme Pvt Ltd');await a.fill('#suName','Asha Admin');await a.fill('#suUser','admin');await a.fill('#suPass','AdminPass1');await a.fill('#suEmail','admin@acme.test');await a.fill('#suRegion','India');await a.click('#suForm button.pri');await a.waitForSelector('#p-home:not([hidden])');
console.log('setup ok:',await a.textContent('h2'));
// add a staff user via the API (admin session cookie is in the browser)
const addStaff=await a.evaluate(async()=>{const r=await fetch('/api/act',{method:'POST',headers:{'Content-Type':'application/json','X-Att':'1'},body:JSON.stringify({type:'addUser',p:{name:'Siti Staff',username:'siti',password:'StaffPass1',email:'siti@acme.test',role:'staff',region:'India',manager:''}})});return {status:r.status,body:await r.text()};});
console.log('add staff:',JSON.stringify(addStaff));
// sign out
await a.click('#hdrSignout');await a.waitForSelector('#lgForm');
// ---------- staff sign in ----------
const s=await mk();await s.goto(B);await s.waitForSelector('#lgForm');
await s.fill('#lgUser','siti');await s.fill('#lgPass','StaffPass1');await s.click('#lgForm button[type=submit]');
await s.waitForSelector('#p-gate:not([hidden]), #p-account:not([hidden]), #p-home:not([hidden])');
// ---------- password change (first-login temporary password gate) ----------
if(await s.isVisible('#p-gate:not([hidden])')) await s.click('#gateGoAcct');
await s.waitForSelector('#p-account:not([hidden])');
await s.click('.subtab[data-s=password]');await s.waitForSelector('#acPwForm');
await s.fill('#acPwOld','StaffPass1');await s.fill('#acPwNew','StaffPass2');await s.fill('#acPwConfirm','StaffPass2');await s.click('#acPwForm button.pri');await s.waitForTimeout(400);console.log('pw change:',await s.textContent('#acPwMsg'));
// sign out, sign back in with new pw
await s.click('#hdrSignout');await s.waitForSelector('#lgForm');
await s.fill('#lgUser','siti');await s.fill('#lgPass','StaffPass2');await s.click('#lgForm button[type=submit]');await s.waitForSelector('#p-home:not([hidden])');
console.log('sign in with new password ok');
console.log('staff signed in, tabs:',(await s.$$eval('.bt-btn:not([hidden])',b=>b.map(x=>x.getAttribute('data-route')))).join('|'));
// ---------- clock in/out ----------
await s.goto(B+'#clock');await s.waitForSelector('#clockMainBtn:not([disabled])');
await s.click('#clockMainBtn');await s.waitForTimeout(400);console.log('clock in:',await s.textContent('#clockMsg'));
await s.waitForTimeout(600);
await s.click('#clockMainBtn');await s.waitForTimeout(400);console.log('clock out:',await s.textContent('#clockMsg'));
// ---------- correction ----------
await s.click('#sideNav [data-route=attendance]');await s.waitForSelector('#crBtn');
const d2=await s.evaluate(()=>{const d=new Date();d.setDate(d.getDate()-2);return d.toISOString().slice(0,10)});
await s.fill('#crDate',d2);await s.fill('#crIn','09:05');await s.fill('#crOut','18:10');await s.fill('#crWhy','Phone died');await s.click('#crBtn');await s.waitForTimeout(400);console.log('corr:',await s.textContent('#crMsg'));
// ---------- leave over balance (refused) ----------
await s.click('#sideNav [data-route=leave]');await s.waitForSelector('#lvBtn');
const far=await s.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+10);return d.toISOString().slice(0,10)});
await s.selectOption('#lvKind','Annual leave');await s.fill('#lvFrom',far);await s.fill('#lvTo',far);await s.fill('#lvWhy','Too much');await s.click('#lvBtn');await s.waitForTimeout(400);
const overMsg=await s.textContent('#lvMsg');console.log('leave over-balance msg:',overMsg.trim());
// valid leave request
await s.fill('#lvFrom',far);await s.fill('#lvTo',far);await s.fill('#lvWhy','Doctor');await s.click('#lvBtn');await s.waitForTimeout(400);console.log('leave ok:',await s.textContent('#lvMsg'));
// ---------- staff cannot touch another person's data ----------
const leak=await s.evaluate(async()=>{const st=(await (await fetch('/api/state')).json());const r=await fetch('/api/act',{method:'POST',headers:{'Content-Type':'application/json','X-Att':'1'},body:JSON.stringify({type:'addUser',p:{name:'hack',username:'hack',password:'12345678'}})});return {users:Object.values(st.users).map(u=>u.name+(u.hash?'+HASH':'')+(u.other?'(name only)':'')),addUser:(await r.json()).error};});
console.log('staff sees:',JSON.stringify(leak.users),'| addUser blocked:',leak.addUser);
// ---------- phone width ----------
await s.setViewportSize({width:390,height:844});await s.waitForTimeout(300);await s.screenshot({path:OUT+'/mobile.png',fullPage:false});
const sw=await s.evaluate(()=>document.documentElement.scrollWidth);console.log('mobile scrollWidth:',sw);
console.log('ERRORS:',errs.length?errs:'none');await br.close();process.exit(errs.length?1:0);
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
