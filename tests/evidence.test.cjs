/* Deterministic source-preservation audit. Default: the original source fixtures
 * already in the repository. Pass a directory to audit additional label JSONs.
 * This checks presentation/exports; it does not infer scientific study results. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
let JSDOM;try{({JSDOM}=require('jsdom'));}catch{({JSDOM}=require('../../../openfda_site_update_20261209/test-deps/node_modules/jsdom'));}
globalThis.crypto ||=require('node:crypto').webcrypto;
const E=require('../evidence-core.js'),root=path.resolve(process.argv[2]||path.join(__dirname,'source-fixtures'));
(async()=>{const dom=new JSDOM(''),doc=dom.window.document,results=[];
try{for(const file of fs.readdirSync(root).filter(f=>f.endsWith('.json')&&f!=='manifest.json')){
 const record=JSON.parse(fs.readFileSync(path.join(root,file))),before=JSON.stringify(record);if(!record.id)continue;const items=await E.build(record,doc),tables=items.filter(i=>i.kind==='table');assert.equal(JSON.stringify(record),before);
 for(const item of items){for(const ref of item.sources){const value=Array.isArray(record[ref.field])?record[ref.field][ref.array_index]:record[ref.field];assert(ref.start>=0&&ref.end<=value.length);if(item.kind==='text'&&!item.html_source)assert.equal(value.slice(ref.start,ref.end),item.text);if(item.kind==='table')assert.equal(value,item.source_html);}if(item.kind==='table'){const holder=doc.createElement('div');holder.append(E.renderTable(item,doc));assert(!holder.querySelector('script,iframe,img,object,embed,style,svg'));assert.equal(holder.querySelectorAll('.table-footnotes li').length,item.footnotes.length);}}
 if(record.id==='dd011a82-7356-4b83-86c4-b21cd9138fc6'){assert.equal(tables.length,14);const pk=tables.find(i=>i.sources.some(s=>s.field==='pharmacokinetics_table'&&s.array_index===0));assert.equal(pk.sources.length,3);assert(pk.cells.some(c=>c.text==='8.69'));assert(pk.cells.some(c=>c.text==='Ratio of AUC'));assert(pk.footnotes.length>0);assert(items.some(i=>i.subtype==='animal'&&i.domains.includes('nonclinical')));}
 results.push({file,record_id:record.id,items:items.length,distinct_tables:tables.length,status:'passed'});console.log('PASS',file,items.length+' items',tables.length+' tables');
}assert(results.length>0);console.log(JSON.stringify({passed:results.length,distinct_tables:results.reduce((n,r)=>n+r.distinct_tables,0),results},null,2));
}finally{dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
