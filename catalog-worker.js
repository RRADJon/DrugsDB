/* Runs all 265k+ metadata searches away from the interface thread. No FDA calls. */
importScripts('labels-core.js','snapshot-io.js');
let rows=[],ready=false;
const norm=s=>String(s||'').normalize('NFKC').toLowerCase();
function query(values={},offset=0){
 if(!ready)throw Error('The complete local search index is still loading.');
 const terms=norm(values.text).trim().split(/\s+/).filter(Boolean),apps=LabelCore.applications(values.application||''),type=values.productType||'';
 const records=[];let total=0;
 for(const item of rows){if(apps.length&&!apps.some(a=>item.apps.includes(a)))continue;if(type&&!item.types.includes(type))continue;if(!terms.every(t=>item.search.includes(t)))continue;
  if(total>=offset&&records.length<10)records.push(item.record);total++;
 }
 return {records,total,offset};
}
self.onmessage=async event=>{const {id,type}=event.data;try{
 if(type==='init'){
  const {index,base,total}=event.data;rows=[];ready=false;
  for(const d of index){const records=await SnapshotIO.read(d,base);for(const r of records){const o=r.openfda||{},parts=['brand_name','generic_name','manufacturer_name','substance_name'].flatMap(k=>o[k]||[]);rows.push({record:r,search:norm(parts.join(' ')),apps:o.application_number||[],types:o.product_type||[]});}self.postMessage({type:'progress',loaded:rows.length,total});}
  if(rows.length!==total)throw Error('Local search index count does not match the complete snapshot.');
  ready=true;self.postMessage({id,type:'ready',total:rows.length});
 }else if(type==='query')self.postMessage({id,type:'result',...query(event.data.values,event.data.offset)});
 else if(type==='lookup'){if(!ready)throw Error('Search index is not ready.');self.postMessage({id,type:'lookup',record:rows.find(r=>r.record.id===event.data.recordId)?.record||null});}
 }catch(e){self.postMessage({id,type:'error',error:e.message});}};
