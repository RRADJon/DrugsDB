/* Pure, dependency-free helpers. Raw API records are never rewritten. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.LabelCore=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const API='https://api.fda.gov/drug/label.json';
  const META=new Set(['id','set_id','version','effective_time','openfda']);
  const GROUPS={overview:['description','indications_and_usage','purpose','active_ingredient','inactive_ingredient'],nonclinical:['nonclinical_toxicology','carcinogenesis_and_mutagenesis_and_impairment_of_fertility','animal_pharmacology_and_or_toxicology'],clinical:['clinical_studies','clinical_pharmacology','mechanism_of_action','pharmacodynamics','pharmacokinetics'],safety:['adverse_reactions','warnings','warnings_and_cautions','boxed_warning','contraindications','drug_interactions','use_in_specific_populations','pregnancy','pregnancy_or_breast_feeding','teratogenic_effects','nonteratogenic_effects','labor_and_delivery','nursing_mothers','pediatric_use','geriatric_use','risks','overdosage','drug_abuse_and_dependence','abuse','dependence'],dosing:['dosage_and_administration','dosage_forms_and_strengths','how_supplied','storage_and_handling','instructions_for_use','safe_handling_warning']};
  const join=v=>Array.isArray(v)?v.join(' · '):(v==null?'':String(v));
  const title=s=>s.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  function date(s){return /^\d{8}$/.test(String(s))?String(s).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'):(s||'Not reported');}
  // Escape the Lucene query language before placing user input inside a phrase.
  function phrase(s){return '"'+s.replace(/[+\-!(){}\[\]^"~*?:\\/|&]/g,'\\$&')+'"';}
  function applications(value){
    const v=value.toUpperCase().replace(/[\s-]/g,'');if(!v)return [];
    const m=v.match(/^(NDA|ANDA|BLA)?(\d{1,6})$/);if(!m)throw Error('Use an NDA, ANDA or BLA number with up to six digits.');
    const n=m[2].padStart(6,'0');return m[1]?[m[1]+n]:['NDA'+n,'ANDA'+n,'BLA'+n];
  }
  function query({text='',application='',productType=''}={}){
    const parts=[];text=text.trim();if(text){const p=phrase(text);parts.push('('+['brand_name','generic_name','substance_name','manufacturer_name'].map(f=>'openfda.'+f+':'+p).join(' OR ')+')');}
    const a=applications(application);if(a.length)parts.push('('+a.map(v=>'openfda.application_number.exact:'+phrase(v)).join(' OR ')+')');
    if(productType)parts.push('openfda.product_type.exact:'+phrase(productType));
    return parts.join(' AND ');
  }
  function searchURL(values,skip=0){const u=new URL(API);const q=query(values);if(q)u.searchParams.set('search',q);u.searchParams.set('limit','10');if(skip)u.searchParams.set('skip',String(skip));u.searchParams.set('sort','effective_time:desc');return u.href;}
  function recordURL(id){const u=new URL(API);u.searchParams.set('search','id:'+phrase(id));u.searchParams.set('limit','1');return u.href;}
  function nextURL(link){if(!link)return null;for(const part of link.split(',')){const m=part.match(/<([^>]+)>;\s*rel="?next"?/i);if(m){const u=new URL(m[1]);if(u.origin==='https://api.fda.gov'&&u.pathname==='/drug/label.json'&&!u.searchParams.has('api_key'))return u.href;}}return null;}
  function sections(record){const out=[];for(const [key,value] of Object.entries(record)){if(META.has(key))continue;const base=key.replace(/_table$/,'');const group=Object.keys(GROUPS).find(g=>GROUPS[g].includes(base))||'other';const values=Array.isArray(value)?value:[value];values.forEach((v,i)=>out.push({field:key,index:i,text:typeof v==='string'?v:JSON.stringify(v),group,kind:key.endsWith('_table')?'html_table':'text'}));}return out;}
  function summary(r){const o=r.openfda||{};return {id:r.id,title:join(o.brand_name)||join(o.generic_name)||'Unnamed label',generic:join(o.generic_name),company:join(o.manufacturer_name),application:join(o.application_number),productType:join(o.product_type),route:join(o.route),effective:date(r.effective_time)};}
  function chunks(s,size=30000){const out=[];let part='',units=0;for(const character of s){if(units+character.length>size&&part){out.push(part);part='';units=0;}part+=character;units+=character.length;}out.push(part);return out;}
  function csvCell(value){const s=String(value??'');return '"'+s.replace(/"/g,'""')+'"';}
  // Formula protection is reversible using the per-value flag. Original JSON stays exact.
  function sheetSafe(s){return /^[\s]*[=+\-@\t\r]/.test(s)?{text:"'"+s,escaped:true}:{text:s,escaped:false};}
  async function sha256(s){const bytes=new TextEncoder().encode(s);if(!globalThis.crypto?.subtle)throw Error('SHA-256 export needs HTTPS or localhost.');return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
  async function sectionCSV(record,provenance={}){
    const cols=['record_id','set_id','version','effective_time','application_numbers','brand_names','generic_names','manufacturers','source_url','api_last_updated','retrieved_at','retrieval_mode','section_field','array_index','content_kind','chunk_number','chunk_count','codepoint_offset','content_sha256','spreadsheet_formula_escaped','content','snapshot_id','snapshot_manifest','bulk_source_url','bulk_file_sha256','bulk_json_member','source_record_index','record_sha256','record_pack'];
    const rows=[cols],o=record.openfda||{};
    for(const s of sections(record)){const pieces=chunks(s.text);const hash=await sha256(s.text);let offset=0;pieces.forEach((piece,i)=>{const safe=sheetSafe(piece);rows.push([record.id,record.set_id,record.version,record.effective_time,join(o.application_number),join(o.brand_name),join(o.generic_name),join(o.manufacturer_name),recordURL(record.id),provenance.api_last_updated||'',provenance.retrieved_at||'',provenance.mode||'',s.field,s.index,s.kind,i+1,pieces.length,offset,hash,safe.escaped?'true':'false',safe.text,...['snapshot_id','snapshot_manifest','bulk_source_url','bulk_file_sha256','bulk_json_member','source_record_index','record_sha256','record_pack'].map(k=>provenance[k]??'')]);offset+=Array.from(piece).length;});}
    // Every cell is formula-guarded, including source metadata, then RFC-4180 quoted.
    return '\ufeff'+rows.map((row,i)=>row.map((x,j)=>csvCell(i&&j===20?x:sheetSafe(String(x??'')).text)).join(',')).join('\r\n')+'\r\n';
  }
  return {API,GROUPS,join,title,date,phrase,applications,query,searchURL,recordURL,nextURL,sections,summary,chunks,csvCell,sheetSafe,sha256,sectionCSV};
});
