/* Real Chromium checks for CI. Run against a locally served complete snapshot.
 * All third-party requests are blocked; tests therefore need no openFDA uptime. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=require('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const root=process.env.TEST_SITE_ROOT?path.resolve(process.env.TEST_SITE_ROOT):path.resolve(__dirname,'..'),base=process.env.TEST_URL||'http://127.0.0.1:8765/',results=[];
let activePage;
async function check(name,fn){
 try{await fn();results.push({name,status:'passed'});console.log('PASS',name);}
 catch(error){
  let state;try{state=await activePage.evaluate(()=>({url:location.href,drug:document.querySelector('#drug-title')?.textContent,status:document.querySelector('#status')?.textContent,topic:document.querySelector('[data-domain][aria-pressed="true"]')?.dataset.domain,format:document.querySelector('#format-filter')?.value,search:document.querySelector('#evidence-search')?.value,count:document.querySelector('#evidence-count')?.textContent,rows:[...document.querySelectorAll('.evidence-summary')].map(r=>r.textContent),drugListBusy:document.querySelector('#drug-list')?.getAttribute('aria-busy')}));}catch{}
  results.push({name,status:'failed',error:String(error),page_state:state});console.error('FAILED CHECK:',name,JSON.stringify(state,null,2));throw error;
 }
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),blocked=[],errors=[];
  await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===new URL(base).origin)return route.continue();blocked.push(u.href);return route.abort();});
  const page=await context.newPage();activePage=page;page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(180000);
  await check('Complete local index opens Lipitor with its first table expanded',async()=>{await page.goto(base+'?application=NDA020702');await page.waitForFunction(()=>document.querySelector('#drug-title').textContent.toLowerCase()==='lipitor'&&document.querySelector('#status').hidden);assert.equal(await page.locator('#alphabet button').count(),28);assert(await page.locator('.evidence-detail .source-table-scroll table').count());});
  await check('Raw label and evidence downloads retain full data and provenance',async()=>{const [raw]=await Promise.all([page.waitForEvent('download'),page.locator('#export-record').selectOption('raw-json')]);const r=JSON.parse(fs.readFileSync(await raw.path()));assert(r.openfda.application_number.includes('NDA020702'));assert(r.nonclinical_toxicology.length);const [evidence]=await Promise.all([page.waitForEvent('download'),page.locator('#export-json').click()]);const p=JSON.parse(fs.readFileSync(await evidence.path()));assert(p.items.length>25);assert.equal(p.provenance.record_sha256.length,64);assert(p.items.some(i=>i.sources.length===3));});
  await check('PK tables retain clean multiline cells and footnotes',async()=>{await page.locator('[data-domain="pk"]').click();
   // The same number occurs in the table AND two legitimate text sections.
   // This check tests table rendering, so explicitly choose Tables first.
   await page.locator('#format-filter').selectOption('table');
   await page.locator('#evidence-search').fill('8.69');
   await page.waitForFunction(()=>document.querySelector('#format-filter').value==='table'&&document.querySelectorAll('.evidence-summary').length===1&&document.querySelector('.evidence-summary .type-label')?.textContent==='Table'&&document.querySelector('.evidence-detail .source-table-scroll')?.textContent.includes('8.69'));assert(await page.locator('.source-table-scroll').innerText().then(x=>x.includes('8.69')));assert(await page.locator('.table-footnotes li').count()>0);const before=page.url();await page.locator('.footnote-marker').first().click();assert.equal(page.url(),before);});
  await check('A–Z list and pagination cover names across the complete catalog',async()=>{await page.locator('#reset-filters').click();await page.waitForFunction(()=>document.querySelectorAll('.drug-button').length===50);await page.locator('#next-drugs').click();await page.waitForFunction(()=>document.querySelector('#drug-page').textContent==='51–100');await page.locator('#alphabet button',{hasText:/^L$/}).click();await page.waitForFunction(()=>document.querySelector('#drug-page').textContent==='1–50');assert(await page.locator('.drug-button strong').evaluateAll(nodes=>nodes.every(n=>/^L/i.test(n.textContent))));});
  await check('A second drug loads from saved records and its source dialog works',async()=>{await page.locator('#alphabet button',{hasText:/^All$/}).click();await page.locator('#drug-search').fill('keytruda');await page.locator('#search-button').click();await page.locator('.drug-button').filter({hasText:/keytruda/i}).first().click();await page.waitForFunction(()=>document.querySelector('#drug-title').textContent.toLowerCase()==='keytruda'&&document.querySelector('#status').hidden);// Nonclinical content can be narrative, so do not carry the Tables-only
   // filter from the preceding PK table check into this separate scenario.
   await page.locator('#format-filter').selectOption('all');
   await page.locator('#evidence-search').fill('');await page.locator('[data-domain="nonclinical"]').click();await page.waitForFunction(()=>document.querySelectorAll('.evidence-summary').length>0);await page.locator('.source-button').first().click();assert(await page.locator('#source-dialog').isVisible());assert(await page.locator('.source-location').count()>0);await page.locator('#close-source').click();});
  await check('Desktop and mobile layouts keep page width within the viewport',async()=>{assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(root,'tests/mobile-clean.png'),fullPage:true});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(root,'tests/desktop-clean.png'),fullPage:true});});
  await check('Success screen has no requested notes and makes no third-party requests',async()=>{const text=await page.locator('body').innerText();for(const note of ['Company-submitted label content','Saved label verified','ORIGINAL LABEL SECTIONS','Independent research interface'])assert(!text.includes(note));assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);});
 }finally{await browser.close();fs.writeFileSync(path.join(root,'tests/browser-offline-results.json'),JSON.stringify({run_at:new Date().toISOString(),passed:results.filter(r=>r.status==='passed').length,failed:results.filter(r=>r.status==='failed').length,results},null,2));}
})().catch(e=>{console.error(e);process.exitCode=1;});
