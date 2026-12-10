const assert=require('node:assert/strict');
globalThis.crypto ||= require('node:crypto').webcrypto;
const C=require('../labels-core.js');
const results=[];
async function test(name,fn){await fn();results.push({name,status:'passed'});console.log('PASS',name);}
(async()=>{
await test('Application numbers: explicit type preserved; bare number searches NDA/ANDA/BLA',()=>{
 assert.deepEqual(C.applications('nda-20702'),['NDA020702']);assert.deepEqual(C.applications('020702'),['NDA020702','ANDA020702','BLA020702']);assert.throws(()=>C.applications('bad OR *'));assert.throws(()=>C.applications('NDA1234567'));
});
await test('Lucene input is escaped and never becomes a raw query',()=>{
 const q=C.query({text:'foo" OR *:*',application:'BLA125514'});assert(q.includes('foo\\" OR \\*\\:\\*'));assert(q.includes('openfda.application_number.exact:"BLA125514"'));assert(!new URL(C.searchURL({text:'a+b'})).searchParams.has('api_key'));
});
await test('Every dynamic section and array value is retained, including unknown and tables',()=>{
 const r={id:'x',set_id:'s',version:'1',effective_time:'20260101',openfda:{},future_section:['a','b'],clinical_studies_table:['<table/>'],pregnancy:['animal and human']};const s=C.sections(r);assert.equal(s.length,4);assert.equal(s[2].kind,'html_table');assert.equal(s[3].group,'safety');assert.equal(s[0].group,'other');assert(!s.some(x=>x.field==='id'));
});
await test('Only official openFDA paging links accepted; keys rejected',()=>{
 assert.equal(C.nextURL('<https://evil.example/drug/label.json>; rel="next"'),null);assert.equal(C.nextURL('<https://api.fda.gov/drug/label.json?api_key=bad>; rel="next"'),null);assert(C.nextURL('<https://api.fda.gov/drug/label.json?search_after=a>; rel="next"').includes('search_after'));
});
await test('Long Unicode fields split reversibly on codepoints',()=>{
 const s='😀'.repeat(30001)+'e\n,"';const a=C.chunks(s);assert.equal(a.length,3);assert.equal(a[0].length,30000);assert.equal(Array.from(a[0]).length,15000);assert.equal(a.join(''),s);
});
await test('CSV raw values, multiline quoting, formula flags and hashes remain traceable',async()=>{
 const r={id:'test',set_id:'s',version:'2',effective_time:'20261209',openfda:{brand_name:['Test']},clinical_studies:['=formula,"x"\nnext'],future_section:['😀'.repeat(30001)]};const csv=await C.sectionCSV(r,{api_last_updated:'2026-12-09',retrieved_at:'now',mode:'test'});assert(csv.includes('"true","\'=formula,""x""\nnext"'));assert(csv.includes('future_section'));assert(csv.includes('"15000"'));assert(csv.includes(await C.sha256(r.clinical_studies[0])));assert.equal(r.clinical_studies[0],'=formula,"x"\nnext');
});
await test('Dates remain label dates and empty metadata is not invented',()=>{assert.equal(C.date('20261209'),'2026-12-09');assert.equal(C.summary({id:'x'}).application,'');assert.equal(C.date(undefined),'Not reported');});
console.log(JSON.stringify({passed:results.length,results},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
