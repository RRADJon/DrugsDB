/* Approval-rule and scope regression tests. No FDA/network access.
 * UI/worker tests use synthetic navigation metadata + retained source fixtures.
 * Optional --metadata-dir audits every real cached metadata shard, not PDF data. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),zlib=require('node:zlib'),assert=require('node:assert/strict'),{webcrypto,createHash}=require('node:crypto');
const {JSDOM}=require('jsdom');
const root=process.env.TEST_SITE_ROOT?path.resolve(process.env.TEST_SITE_ROOT):path.resolve(__dirname,'..');
const F=require(path.join(root,'medicine-filter.js')),config=require(path.join(root,'medicine-reference.js'));
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const packed=fs.readFileSync(path.join(root,'data/medicines',config.descriptor.path));
assert.equal(hash(packed),config.descriptor.sha256);assert.equal(packed.length,config.descriptor.bytes);
const inflated=zlib.gunzipSync(packed);assert.equal(inflated.length,config.descriptor.uncompressed_bytes);
const data=JSON.parse(inflated),reference=F.prepare(data),report=[];
const site='https://medicine.test/DrugsDB/';
function record(id,title,application,type='HUMAN PRESCRIPTION DRUG'){return {id,set_id:'set-'+id,version:'1',effective_time:'20260101',openfda:{brand_name:[title],generic_name:[title],product_type:[type],application_number:application?[application]:[]},description:['Synthetic navigation fixture.']};}
const pause=ms=>new Promise(r=>setTimeout(r,ms));async function until(fn){const end=Date.now()+30000;while(Date.now()<end){if(fn())return;await pause(20);}throw Error('Medicine scope UI timeout');}
async function check(name,fn){await fn();report.push({name,status:'passed'});console.log('PASS',name);}
function contextWorker(fetcher){return class Worker{
 constructor(filename){const me=this;this.closed=false;this.context=vm.createContext({URL,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,Response,DecompressionStream,AbortController,setTimeout,clearTimeout,console,crypto:webcrypto,fetch:fetcher,location:{href:new URL(filename,site).href},postMessage:data=>setImmediate(()=>{if(!me.closed)me.onmessage?.({data:structuredClone(data)});})});this.context.self=this.context;const read=file=>fs.readFileSync(path.join(root,new URL(file,site).pathname.replace('/DrugsDB/','')),'utf8');this.context.importScripts=(...files)=>files.forEach(file=>vm.runInContext(read(file),me.context,{filename:file}));vm.runInContext(read(filename),this.context,{filename});}
 postMessage(data){setImmediate(()=>{if(!this.closed)Promise.resolve(this.context.onmessage({data:structuredClone(data)})).catch(error=>this.onerror?.(error));});}
 terminate(){this.closed=true;this.context=null;}
};}
(async()=>{
 await check('Saved approval index hash, count and ORIG/AP criteria validate',()=>{assert.equal(data.application_count,reference.approved.size);assert.equal(data.reference_id,config.reference.reference_id);assert(reference.approved.has('NDA020702'));assert(reference.approved.has('BLA125514'));});
 await check('Human NDA, ANDA, BLA and approved OTC labels qualify',()=>{for(const app of ['NDA020702','BLA125514',data.approved_applications.find(x=>x.startsWith('ANDA'))])assert(F.classify(record('x','Medicine',app),reference).included);assert(F.classify(record('otc','Approved OTC','NDA020702','HUMAN OTC DRUG'),reference).included);});
 await check('Ethanol and magnesium chloride without approved applications are hidden',()=>{for(const name of ['Ethanol','Magnesium chloride'])assert.equal(F.classify(record(name,name,null,'HUMAN OTC DRUG'),reference).included,false);});
 await check('CFR monographs, unknown applications, missing types and nonhuman products do not qualify',()=>{for(const app of ['part 333','NDA999999','NADA020702',null])assert.equal(F.classify(record('x','Other',app),reference).included,false);for(const type of ['BULK INGREDIENT','ANIMAL DRUG','HOMEOPATHIC',null])assert.equal(F.classify(record('x','Other','NDA020702',type),reference).included,false);});
 await check('Ingredient names are not blacklisted: approved medicinal alcohol remains eligible',()=>{assert(reference.approved.has('NDA207987'));assert(F.classify(record('alcohol','ABLYSINOL','NDA207987'),reference).included);});
 await check('Malformed or incomplete approval references fail closed',()=>{assert.throws(()=>F.prepare({...data,criteria:{submission_type:'ORIG',submission_status:'TA'}}));assert.throws(()=>F.prepare({...data,application_count:1}));assert.throws(()=>F.classify(record('x','Medicine','NDA020702'),null));});

 const fixtureFolder=path.join(root,'tests/source-fixtures');const sourceRecords=fs.readdirSync(fixtureFolder).filter(f=>f.endsWith('.json')&&f!=='manifest.json').map(f=>JSON.parse(fs.readFileSync(path.join(fixtureFolder,f))));
 const lipitor=sourceRecords.find(r=>r.openfda?.brand_name?.some(v=>v.toLowerCase()==='lipitor'));assert(lipitor);
 const ethanol=record('synthetic-ethanol','Ethanol',null,'HUMAN OTC DRUG'),salt=record('synthetic-magnesium','Magnesium chloride',null,'HUMAN OTC DRUG');
 const duplicate={...record('synthetic-unmatched-lipitor','Lipitor',null),openfda:{...lipitor.openfda,application_number:[]}};
 const raw=[lipitor,ethanol,salt,duplicate],original=JSON.stringify(raw),byId=new Map(raw.map(r=>[r.id,r]));
 const metadata=raw.map(r=>Object.fromEntries(['id','set_id','version','effective_time','openfda'].map(k=>[k,r[k]])));
 const indexRaw=Buffer.from(JSON.stringify(metadata)),indexPacked=zlib.gzipSync(indexRaw),indexDescriptor={path:'index/000.json.gz',sha256:hash(indexPacked),bytes:indexPacked.length,uncompressed_bytes:indexRaw.length,encoding:'gzip'};
 const manifest={schema_version:2,snapshot_id:'synthetic-medicine-scope',source_export_date:'2026-12-09',total_records:metadata.length,index:[indexDescriptor],validation:{all_records_roundtrip_verified:metadata.length}},manifestRaw=Buffer.from(JSON.stringify(manifest));
 const pointer={schema_version:2,snapshot_id:manifest.snapshot_id,manifest:'snapshots/'+manifest.snapshot_id+'/manifest.json',manifest_sha256:hash(manifestRaw)};
 const files=new Map([['data/labels/current.json',Buffer.from(JSON.stringify(pointer))],['data/labels/'+pointer.manifest,manifestRaw],['data/labels/snapshots/'+manifest.snapshot_id+'/'+indexDescriptor.path,indexPacked],['data/medicines/'+config.descriptor.path,packed]]),requests=[];
 async function localFetch(input){const url=new URL(input,site);assert.equal(url.origin,new URL(site).origin);requests.push(url.href);const raw=files.get(url.pathname.replace('/DrugsDB/',''));return new Response(raw||'missing',{status:raw?200:404});}
 const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:site+'?application=NDA020702',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window,d=w.document,workers=[],downloads=[],errors=[];
 w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.Blob=Blob;w.Response=Response;w.DecompressionStream=DecompressionStream;w.fetch=localFetch;Object.defineProperty(w.crypto,'subtle',{value:webcrypto.subtle});w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLAnchorElement.prototype.click=function(){};w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};w.URL.createObjectURL=b=>{downloads.push(b);return 'blob:test';};w.URL.revokeObjectURL=()=>{};w.addEventListener('error',e=>errors.push(e.message));
 const BaseWorker=contextWorker(localFetch);w.Worker=class extends BaseWorker{constructor(f){super(f);workers.push(this);}};
 const toggle=value=>{d.querySelector('#medicines-only').checked=value;d.querySelector('#medicines-only').dispatchEvent(new w.Event('change'));};
 const reset=()=>{d.querySelector('#reset-filters').click();};
 try{
  for(const file of ['labels-core.js','snapshot-io.js','medicine-reference.js','medicine-filter.js','catalog-client.js','evidence-core.js'])w.eval(fs.readFileSync(path.join(root,file),'utf8'));
  // Record reading is stubbed to original fixtures; the actual client and worker
  // still load and hash-check both compressed indexes through SnapshotIO.
  w.StaticCatalog.prototype.record=async function(id){const r=byId.get(id);assert(r);return {record:r,provenance:{snapshot_id:'fixture',record_sha256:await w.SnapshotIO.hash(w.SnapshotIO.canonical(r))}};};
  w.eval(fs.readFileSync(path.join(root,'labels.js'),'utf8'));
  await until(()=>d.querySelector('#drug-title').textContent.toLowerCase()==='lipitor'&&d.querySelector('#status').hidden);
  await check('Medicine checkbox is on by default and the initial picker excludes unmatched relabels',()=>{assert(d.querySelector('#medicines-only').checked);assert.equal(d.querySelectorAll('#label-picker option').length,1);});
  await check('Search, alphabet counts and group label counts respect medicine scope',async()=>{reset();await until(()=>d.querySelector('#drug-list').getAttribute('aria-busy')==='false');assert.equal(d.querySelectorAll('.drug-button').length,1);assert(!d.querySelector('#drug-list').textContent.includes('Ethanol'));assert.equal([...d.querySelectorAll('#alphabet button')].find(b=>b.textContent==='E').disabled,true);assert(d.querySelector('.drug-button small:last-child').textContent.includes('1 label'));});
  await check('Unchecking restores all label groups and label versions without changing source data',async()=>{toggle(false);await until(()=>d.querySelectorAll('.drug-button').length===3&&d.querySelectorAll('#label-picker option').length===2);assert(d.querySelector('#drug-list').textContent.includes('Ethanol'));assert(d.querySelector('#drug-list').textContent.includes('Magnesium chloride'));assert.equal([...d.querySelectorAll('#alphabet button')].find(b=>b.textContent==='E').disabled,false);});
  await check('Rechecking after switching browse mode restricts the picker and records scope provenance',async()=>{const browse=d.querySelector('#browse-by');browse.value='ingredient';browse.dispatchEvent(new w.Event('change'));await until(()=>d.querySelector('#drug-list').getAttribute('aria-busy')==='false');toggle(true);await until(()=>d.querySelectorAll('.drug-button').length===1&&d.querySelectorAll('#label-picker option').length===1);d.querySelector('#export-json').click();const p=JSON.parse(await downloads.pop().text());assert.equal(p.filter.medicines_only,true);assert.equal(p.medicine_filter.included,true);assert.equal(p.medicine_filter.reference.reference_id,data.reference_id);});
  await check('Re-enabling medicine scope clears an excluded active entry rather than leaving it displayed',async()=>{toggle(false);await until(()=>d.querySelectorAll('.drug-button').length===3);[...d.querySelectorAll('.drug-button')].find(b=>b.textContent.includes('Ethanol')).click();await until(()=>d.querySelector('#drug-title').textContent==='Ethanol'&&d.querySelector('#status').hidden);toggle(true);await until(()=>d.querySelector('#selected-drug').hidden&&d.querySelector('#drug-list').getAttribute('aria-busy')==='false');assert(!d.querySelector('#empty-view').hidden);assert(!w.location.hash.includes('label='));});
  await check('No raw source mutations, no external requests and no uncaught UI exceptions',()=>{assert.equal(JSON.stringify(raw),original);assert.deepEqual(errors,[]);assert(requests.length>2);assert(requests.every(u=>u.startsWith(site)));});
 }finally{workers.forEach(x=>x.terminate());w.close();}

 await check('An explicit excluded-record bookmark visibly switches to All labels',async()=>{
  const second=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:site+'#label='+ethanol.id,runScripts:'outside-only',pretendToBeVisual:true}),s=second.window,ws=[];
  s.TextEncoder=TextEncoder;s.TextDecoder=TextDecoder;s.Blob=Blob;s.Response=Response;s.DecompressionStream=DecompressionStream;s.fetch=localFetch;Object.defineProperty(s.crypto,'subtle',{value:webcrypto.subtle});s.HTMLElement.prototype.scrollIntoView=()=>{};
  s.Worker=class extends BaseWorker{constructor(f){super(f);ws.push(this);}};
  try{for(const file of ['labels-core.js','snapshot-io.js','medicine-reference.js','medicine-filter.js','catalog-client.js','evidence-core.js'])s.eval(fs.readFileSync(path.join(root,file),'utf8'));
   s.StaticCatalog.prototype.record=async id=>({record:byId.get(id),provenance:{snapshot_id:'fixture',record_sha256:'fixture-only'}});
   s.eval(fs.readFileSync(path.join(root,'labels.js'),'utf8'));
   await until(()=>s.document.querySelector('#drug-title').textContent==='Ethanol'&&s.document.querySelector('#status').hidden);
   assert.equal(s.document.querySelector('#medicines-only').checked,false);assert(s.location.hash.includes('medicines=0'));
  }finally{ws.forEach(w=>w.terminate());s.close();}
 });

 const flag=process.argv.indexOf('--metadata-dir');
 if(flag>=0){
  const folder=path.resolve(process.argv[flag+1]),rows=fs.readdirSync(folder).filter(f=>f.endsWith('.json.gz')).sort().flatMap(f=>JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(folder,f)))));
  let ctx;const Worker=contextWorker(async()=>new Response(zlib.gzipSync(Buffer.from(JSON.stringify(rows))))),worker=new Worker('catalog-worker.js');ctx=worker.context;
  const batch=Buffer.from(JSON.stringify(rows)),compressed=zlib.gzipSync(batch),descriptor={path:'index/000.json.gz',sha256:hash(compressed),bytes:compressed.length,uncompressed_bytes:batch.length,encoding:'gzip'};
  await ctx.onmessage({data:{id:1,type:'init',index:[descriptor],base:site+'data/labels/snapshots/metadata-audit/',total:rows.length,exportDate:'2026-12-09',medicineReference:data}});
  await check('Entire real cached catalog remains covered in All mode; default counts match approval rules',()=>{
   const full=vm.runInContext('query({medicinesOnly:false})',ctx),med=vm.runInContext('query({})',ctx),expected=rows.filter(r=>F.classify(r,reference).included).length;
   assert.equal(full.labelCount,rows.length);assert.equal(med.labelCount,expected);assert(med.total<full.total);
   const audit={source_records:rows.length,all_name_groups:full.total,approved_name_groups:med.total,approved_label_records:med.labelCount,letter_counts:JSON.parse(JSON.stringify(med.counts))};
   console.log('CATALOG_AUDIT',JSON.stringify(audit));
  });worker.terminate();
 }
 console.log(JSON.stringify({passed:report.length,scope:'Rule tests + actual UI/client/worker with synthetic metadata and original label fixture; optional whole real metadata audit. Not graphical Chromium or full label-pack reconstruction.',results:report},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
