/* Alphabetical browsing and name grouping run off the UI thread. Source records
 * remain independent; a name group is only a navigation folder, not a merged drug. */
importScripts('labels-core.js','snapshot-io.js','medicine-filter.js?v=medicines-20261217-v1');
let rows=[],ready=false,idMap=new Map(),groupCache=new Map(),medicineReference=null,exportDate="99999999";
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const collator=new Intl.Collator('en',{sensitivity:'base',numeric:true});
function nameFor(r,mode){const o=r.openfda||{};return LabelCore.join(mode==='ingredient'?o.generic_name:o.brand_name)||LabelCore.join(o.generic_name)||LabelCore.join(o.brand_name)||'Label '+r.id;}
function letterOf(s){const c=s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').trim().replace(/^[^\p{L}\p{N}]+/u,'').charAt(0).toUpperCase();return /^[A-Z]$/.test(c)?c:'#';}
function groupsFor(mode){
 if(groupCache.has(mode))return groupCache.get(mode);
 const groups=new Map();
 for(const item of rows){const title=nameFor(item.record,mode),o=item.record.openfda||{};
  // Ingredient folders may span brands; the label picker preserves every source.
  const key=mode==='ingredient'?norm(title):norm(title)+'\u001f'+norm(LabelCore.join(o.generic_name));
  const unnamed=!LabelCore.join(o.brand_name)&&!LabelCore.join(o.generic_name),stableKey=unnamed?key+'\u001f'+item.record.id:key;
  let g=groups.get(stableKey);if(!g){g={key:stableKey,title,unnamed,letter:unnamed?'#':letterOf(title),items:[],ingredient:LabelCore.join(o.generic_name)};groups.set(stableKey,g);}g.items.push(item);
 }
 const ordered=[...groups.values()].sort((a,b)=>Number(a.unnamed)-Number(b.unnamed)||collator.compare(a.title,b.title)||collator.compare(a.ingredient,b.ingredient)||a.key.localeCompare(b.key));
 groupCache.set(mode,{ordered,map:groups});return groupCache.get(mode);
}
function query(values={},offset=0){
 if(!ready)throw Error('Drug list is still loading.');
 const mode=values.browseBy==='ingredient'?'ingredient':'brand',source=groupsFor(mode),terms=norm(values.text).split(/\s+/).filter(Boolean),apps=LabelCore.applications(values.application||''),type=values.productType||'',letter=values.letter||'all',medicinesOnly=values.medicinesOnly!==false,limit=50;
 const counts=Object.fromEntries([...Array.from({length:26},(_,i)=>String.fromCharCode(65+i)),'#'].map(c=>[c,0]));const records=[];let total=0,labelCount=0;
 for(const g of source.ordered){const matches=g.items.filter(x=>(!medicinesOnly||x.medicine.included)&&(!apps.length||apps.some(a=>x.apps.includes(a)))&&(!type||x.types.includes(type))&&terms.every(t=>x.search.includes(t)));
  if(!matches.length)continue;counts[g.letter]++;
  if(letter!=='all'&&g.letter!==letter)continue;
  if(total>=offset&&records.length<limit){const first=matches.find(x=>/^\d{8}$/.test(x.record.effective_time)&&x.record.effective_time<=exportDate)||matches[0];records.push({key:g.key,title:g.title,ingredient:g.ingredient,letter:g.letter,labelCount:matches.length,representativeId:first.record.id});}total++;labelCount+=matches.length;
 }
 return {records,total,labelCount,offset,limit,counts,browseBy:mode,medicinesOnly};
}
self.onmessage=async event=>{const {id,type}=event.data;try{
 if(type==='init'){
  const {index,base,total}=event.data;medicineReference=MedicineFilter.prepare(event.data.medicineReference);exportDate=String(event.data.exportDate||'99999999').replace(/-/g,'');rows=[];idMap=new Map();groupCache=new Map();ready=false;
  for(const d of index){for(const r of await SnapshotIO.read(d,base)){const o=r.openfda||{},parts=['brand_name','generic_name','manufacturer_name','substance_name','application_number'].flatMap(k=>o[k]||[]);const item={record:r,medicine:MedicineFilter.classify(r,medicineReference),search:norm([...parts,r.id,r.set_id].filter(Boolean).join(' ')),apps:o.application_number||[],types:o.product_type||[]};rows.push(item);idMap.set(r.id,item);}self.postMessage({type:'progress',loaded:rows.length,total});}
  if(rows.length!==total)throw Error('Drug index is incomplete.');
  // The snapshot index is newest first; keep that order inside each name folder.
  ready=true;groupsFor('brand');self.postMessage({id,type:'ready',total:rows.length});
 }else if(type==='query')self.postMessage({id,type:'result',...query(event.data.values,event.data.offset)});
 else if(type==='labels'){
  const g=groupsFor(event.data.browseBy==='ingredient'?'ingredient':'brand').map.get(event.data.key);if(!g)throw Error('Drug name was not found.');
  self.postMessage({id,type:'labels',records:g.items.filter(x=>event.data.medicinesOnly===false||x.medicine.included).map(x=>x.record),key:g.key,title:g.title});
 }else if(type==='lookup')self.postMessage({id,type:'lookup',record:idMap.get(event.data.recordId)?.record||null});
 else if(type==='application'){const apps=LabelCore.applications(event.data.application),matches=rows.filter(x=>(event.data.medicinesOnly===false||x.medicine.included)&&apps.some(a=>x.apps.includes(a))),chosen=matches.find(x=>/^\d{8}$/.test(x.record.effective_time)&&x.record.effective_time<=exportDate)||matches[0];self.postMessage({id,type:'lookup',record:chosen?.record||null});}
 }catch(e){self.postMessage({id,type:'error',error:e.message});}};
