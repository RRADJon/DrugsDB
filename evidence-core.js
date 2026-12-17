/* Deterministic presentation/exports of source data. No LLM, inferred numerical
 * results, unit conversions, or changes to the original record. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./labels-core.js'));else root.Evidence=factory(root.LabelCore);})(globalThis,function(C){
 'use strict';
 const DOMAINS=[['all','All research'],['nonclinical','Nonclinical & tox'],['pk','PK'],['pd','PD'],['safety','Clinical safety'],['adverse','Adverse reactions'],['clinical','Clinical studies'],['other','Other label']];
 const flat=s=>String(s||'').replace(/\s+/g,' ').trim();
 const primary={clinical_studies:['clinical'],clinical_trials:['clinical'],nonclinical_toxicology:['nonclinical'],animal_pharmacology_and_or_toxicology:['nonclinical'],carcinogenesis_and_mutagenesis_and_impairment_of_fertility:['nonclinical'],pharmacokinetics:['pk'],pharmacodynamics:['pd'],mechanism_of_action:['pd'],clinical_pharmacology:['pk','pd'],drug_interactions:['pk','safety'],adverse_reactions:['adverse'],warnings_and_cautions:['safety'],warnings:['safety'],boxed_warning:['safety'],overdosage:['safety'],contraindications:['safety'],laboratory_tests:['safety'],pregnancy:['nonclinical','safety'],teratogenic_effects:['nonclinical'],nonteratogenic_effects:['nonclinical'],nursing_mothers:['nonclinical','safety'],pediatric_use:['safety'],geriatric_use:['safety']};
 const parents={clinical_pharmacology:['mechanism_of_action','pharmacodynamics','pharmacokinetics'],nonclinical_toxicology:['carcinogenesis_and_mutagenesis_and_impairment_of_fertility','animal_pharmacology_and_or_toxicology'],use_in_specific_populations:['pregnancy','pediatric_use','geriatric_use','nursing_mothers','labor_and_delivery']};
 function topics(field,title=''){
  const key=field.replace(/_table$/,'');let list=[...(primary[key]||['other'])];
  if(key==='clinical_pharmacology'&&/pharmacokinetic|\bauc\b|c\s*max|clearance|half.life|drug interaction/i.test(title))list=['pk'];
  return list;
 }
 // SPL uses custom paragraph, content, footnote and footnoteRef elements. Treat
 // those as document structure instead of concatenating their text into numbers.
 function sourceText(node,notes=false){
  if(node.nodeType===3)return node.textContent;if(node.nodeType!==1&&node.nodeType!==11)return '';
  const tag=(node.tagName||'').toLowerCase();if(tag==='footnoteref'||(!notes&&tag==='footnote')||['script','style'].includes(tag))return '';
  if(tag==='br')return '\n';const text=[...node.childNodes].map(n=>sourceText(n,notes)).join('');
  return /^(p|paragraph|div|li|tr|td|th|caption)$/.test(tag)?text+'\n':text;
 }
 function text(node,notes=false){return sourceText(node,notes).replace(/\u00a0/g,' ').split('\n').map(s=>s.replace(/[\t ]+/g,' ').trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim();}
 function parseTable(table){
  const footnotes=[],byId=new Map();
  for(const el of table.querySelectorAll('footnote')){const id=el.getAttribute('id')||'note-'+(footnotes.length+1);if(!byId.has(id)){const item={id,number:footnotes.length+1,text:text(el,true)};byId.set(id,item);footnotes.push(item);}}
  const trs=[...table.querySelectorAll('tr')].filter(r=>r.closest('table')===table),cells=[],occupied=new Map();let columns=0;
  trs.forEach((tr,row)=>{let column=0;for(const cell of [...tr.children].filter(n=>/^(TD|TH)$/.test(n.tagName))){while(occupied.has(row+','+column))column++;
   const rs=cell.getAttribute('rowspan'),cs=cell.getAttribute('colspan');const rowSpan=rs!==null&&/^\d+$/.test(rs)?Number(rs):1,colSpan=cs!==null&&/^\d+$/.test(cs)?Math.max(1,Number(cs)):1;
   const refs=[...cell.querySelectorAll('footnote,footnoteref')].map(n=>n.getAttribute('idref')||n.getAttribute('id')).filter(Boolean);
   const item={row,column,row_span:rowSpan,column_span:colSpan,cell_type:cell.tagName.toLowerCase(),text:text(cell),footnote_ids:[...new Set(refs)],html:cell.innerHTML};cells.push(item);
   // A coordinate map is sufficient; do not allocate unbounded expanded grids for
   // malformed spans. Original attributes and HTML are always retained in JSON.
   const height=Math.min(rowSpan===0?trs.length-row:Math.max(1,rowSpan),trs.length-row),width=Math.min(colSpan,256);
   for(let y=row;y<row+height;y++)for(let x=column;x<column+width;x++)occupied.set(y+','+x,true);
   column+=width;columns=Math.max(columns,column);
  }});
  return {caption:flat(table.querySelector('caption')?.textContent),rows:trs.length,columns,cells,footnotes};
 }
 function normalizeMap(s){let value='',starts=[],ends=[],white=false;for(let i=0;i<s.length;i++){const c=s[i];if(/\s/.test(c)){if(!white){value+=' ';starts.push(i);ends.push(i+1);}else if(ends.length)ends[ends.length-1]=i+1;white=true;}else{value+=c;starts.push(i);ends.push(i+1);white=false;}}return {value,starts,ends};}
 function removeContained(raw,candidates){
  const map=normalizeMap(raw),ranges=[];
  for(const candidate of candidates){const needle=flat(candidate);if(needle.length<100)continue;let at=map.value.indexOf(needle);while(at>=0){ranges.push([map.starts[at],map.ends[at+needle.length-1]]);at=map.value.indexOf(needle,at+needle.length);}}
  ranges.sort((a,b)=>a[0]-b[0]);const merged=[];for(const r of ranges){if(merged.length&&r[0]<=merged.at(-1)[1])merged.at(-1)[1]=Math.max(r[1],merged.at(-1)[1]);else merged.push([...r]);}
  const segments=[];let start=0;for(const [a,b] of merged){if(a>start)segments.push({start,end:a,text:raw.slice(start,a)});start=Math.max(start,b);}if(start<raw.length)segments.push({start,end:raw.length,text:raw.slice(start)});return segments;
 }
 function headingOnly(s){return /^(?:\s*\d[\d.]*\s*)?(?:clinical pharmacology|nonclinical toxicology|use in specific populations)[\s.]*$/i.test(s.trim());}
 function narrativeParts(segment,field){
  const raw=segment.text,kind=field.replace(/_table$/,'');let matches=[];
  if(kind==='adverse_reactions')matches=[...raw.matchAll(/\b(?:6\.\d+\s+)?(?:Clinical Trials Experience|Postmarketing Experience)\b/g)];
  if(kind==='pregnancy')matches=[...raw.matchAll(/\b(?:Human Data|Animal Data)\b/g)];
  matches=matches.filter(m=>!/(?:see\s*|\()$/i.test(raw.slice(Math.max(0,m.index-12),m.index)));
  if(!matches.length)return [{...segment,subtype:'',heading:''}];
  const points=[0,...matches.map(m=>m.index).filter(i=>i>0),raw.length],out=[];
  for(let n=0;n<points.length-1;n++){const a=points[n],b=points[n+1],part=raw.slice(a,b);if(!part.trim())continue;const h=matches.find(m=>m.index===a)?.[0]||'';out.push({start:segment.start+a,end:segment.start+b,text:part,heading:h,subtype:/Postmarketing/.test(h)?'postmarketing':/Clinical Trials/.test(h)?'trial_safety':/Animal Data/.test(h)?'animal':/Human Data/.test(h)?'human':''});}return out;
 }
 async function build(record,doc){
  const tableMap=new Map(),items=[],flatTables=[],fields=Object.keys(record).filter(f=>!['id','set_id','version','effective_time','openfda'].includes(f)).sort(),sourceValues=new Map();
  for(const field of fields){const a=Array.isArray(record[field])?record[field]:[record[field]];sourceValues.set(field,a.map(v=>typeof v==='string'?v:JSON.stringify(v)));}
  for(const field of fields.filter(f=>f.endsWith('_table'))){const values=sourceValues.get(field);for(let i=0;i<values.length;i++){
   const value=values[i],valueHash=await C.sha256(value),template=doc.createElement('template');template.innerHTML=value;const tables=[...template.content.querySelectorAll('table')];
   for(let t=0;t<tables.length;t++){const groupKey=valueHash+':'+t,ref={field,array_index:i,table_index:t,start:0,end:value.length,value_sha256:valueHash,offset_unit:'UTF-16 code units'};
    const existing=tableMap.get(groupKey);if(existing){existing.sources.push(ref);existing.domains=[...new Set([...existing.domains,...topics(field,existing.title)])];continue;}
    const parsed=parseTable(tables[t]),title=parsed.caption||C.title(field.replace(/_table$/,''))+' · '+(i+1),id=await C.sha256(record.id+'|table|'+groupKey);
    const item={id,kind:'table',title,domains:topics(field,title),source_html:value,table_html:tables[t].outerHTML,sources:[ref],...parsed};tableMap.set(groupKey,item);flatTables.push(text(tables[t],true));items.push(item);
   }
   if(!tables.length){const id=await C.sha256(record.id+'|html|'+field+'|'+i);items.push({id,kind:'text',title:C.title(field),domains:topics(field),text:text(template.content,true),segments:[{start:0,end:value.length,text:value}],sources:[{field,array_index:i,start:0,end:value.length,value_sha256:valueHash,offset_unit:'UTF-16 code units'}],html_source:value});}
  }}
  const textMap=new Map();
  for(const field of fields.filter(f=>!f.endsWith('_table'))){const values=sourceValues.get(field);for(let i=0;i<values.length;i++){
   const value=values[i],valueHash=await C.sha256(value),children=(parents[field]||[]).flatMap(k=>sourceValues.get(k)||[]),segments=removeContained(value,[...children,...flatTables]);
   for(const segment of segments){if(!segment.text.trim()||headingOnly(segment.text))continue;for(const part of narrativeParts(segment,field)){
    const key=await C.sha256(part.text),ref={field,array_index:i,start:part.start,end:part.end,value_sha256:valueHash,offset_unit:'UTF-16 code units'},found=textMap.get(key);let domains=topics(field);
    if(field==='risks'||field==='use_in_specific_populations')domains=['other'];
    if(part.subtype==='animal')domains=['nonclinical'];else if(part.subtype==='human')domains=['safety'];
    if(field==='pregnancy'&&!part.subtype&&!/\b(rat|rats|rabbit|rabbits|monkey|monkeys|animal)\b/i.test(part.text))domains=['safety'];
    if(found){found.sources.push(ref);found.domains=[...new Set([...found.domains,...domains])];continue;}
    const item={id:await C.sha256(record.id+'|text|'+key),kind:'text',title:part.heading||C.title(field)+(values.length>1?' · '+(i+1):''),domains,subtype:part.subtype,text:part.text,segments:[{start:part.start,end:part.end,text:part.text}],sources:[ref]};textMap.set(key,item);items.push(item);
   }}
  }}
  const order=Object.fromEntries(DOMAINS.map(([key],i)=>[key,i]));items.sort((a,b)=>(a.kind==='table'?0:1)-(b.kind==='table'?0:1)||Math.min(...a.domains.map(x=>order[x]))-Math.min(...b.domains.map(x=>order[x]))||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
  return items;
 }
 function publicItem(item,record,provenance){return {record_id:record.id,set_id:record.set_id,version:record.version,effective_time:record.effective_time,openfda:record.openfda||{},...item,provenance};}
 function csv(rows){return '\ufeff'+rows.map(row=>row.map(x=>C.csvCell(C.sheetSafe(String(x??'')).text)).join(',')).join('\r\n')+'\r\n';}
 function evidenceCSV(items,record,provenance){const cols=['record_id','set_id','version','effective_time','brand','generic','application_numbers','evidence_id','topic','kind','title','subtype','sources_json','snapshot_id','record_sha256','provenance_json','chunk_number','chunk_count','formula_escaped','content'];const rows=[cols],o=record.openfda||{};
  for(const item of items){const content=item.kind==='table'?item.source_html:item.text,pieces=C.chunks(content);pieces.forEach((piece,i)=>{const safe=C.sheetSafe(piece);rows.push([record.id,record.set_id,record.version,record.effective_time,C.join(o.brand_name),C.join(o.generic_name),C.join(o.application_number),item.id,item.domains.join('|'),item.kind,item.title,item.subtype||'',JSON.stringify(item.sources),provenance.snapshot_id,provenance.record_sha256,JSON.stringify(provenance),i+1,pieces.length,safe.escaped?'true':'false',piece]);});}return csv(rows);
 }
 function cellsCSV(item,record,provenance={}){const rows=[['record_id','table_id','caption','row_index','column_index','row_span','column_span','cell_type','footnote_ids_json','sources_json','chunk_number','chunk_count','formula_escaped','cell_text','footnotes_json','provenance_json']];
  for(const cell of item.cells){const pieces=C.chunks(cell.text);pieces.forEach((piece,i)=>rows.push([record.id,item.id,item.title,cell.row,cell.column,cell.row_span,cell.column_span,cell.cell_type,JSON.stringify(cell.footnote_ids),JSON.stringify(item.sources),i+1,pieces.length,C.sheetSafe(piece).escaped?'true':'false',piece,JSON.stringify(item.footnotes),JSON.stringify(provenance)]));}return csv(rows);
 }
 function renderTable(item,doc){
  const template=doc.createElement('template');template.innerHTML=item.table_html;const result=doc.createElement('div');result.className='source-table-scroll';
  const allowed=new Set(['table','thead','tbody','tfoot','tr','td','th','caption','colgroup','col','p','div','span','br','sup','sub','b','strong','i','em','ul','ol','li']);const drop=new Set(['script','style','iframe','object','embed','svg','math','link','meta','base','input','form','button']);
  const byId=new Map(item.footnotes.map(f=>[f.id,f]));
  function copy(source,target){for(const child of source.childNodes){if(child.nodeType===3){target.append(doc.createTextNode(child.textContent));continue;}if(child.nodeType!==1)continue;const tag=child.tagName.toLowerCase();if(drop.has(tag))continue;
   if(tag==='footnote'||tag==='footnoteref'){const note=byId.get(child.getAttribute('idref')||child.getAttribute('id'));if(note){const a=doc.createElement('a');a.className='footnote-marker';a.href='#fn-'+item.id+'-'+note.number;a.textContent='['+note.number+']';a.title=note.text;a.addEventListener('click',event=>{event.preventDefault();doc.getElementById('fn-'+item.id+'-'+note.number)?.scrollIntoView({block:'nearest'});});target.append(a);}continue;}
   if(tag==='img'){const el=doc.createElement('span');el.textContent=child.getAttribute('alt')||'[Image]';target.append(el);continue;}
   const mapped=tag==='paragraph'?'p':tag==='content'?'span':tag;if(!allowed.has(mapped)){copy(child,target);continue;}
   const el=doc.createElement(mapped);for(const key of ['rowspan','colspan','span']){const v=child.getAttribute(key);if(v&&/^\d{1,3}$/.test(v))el.setAttribute(key,v);}if(['row','col','rowgroup','colgroup'].includes(child.getAttribute('scope')))el.setAttribute('scope',child.getAttribute('scope'));copy(child,el);target.append(el);
  }}copy(template.content,result);
  const fragment=doc.createDocumentFragment();fragment.append(result);if(item.footnotes.length){const notes=doc.createElement('ol');notes.className='table-footnotes';for(const note of item.footnotes){const li=doc.createElement('li');li.id='fn-'+item.id+'-'+note.number;li.value=note.number;li.textContent=note.text;notes.append(li);}fragment.append(notes);}return fragment;
 }
 return {DOMAINS,topics,parseTable,build,publicItem,evidenceCSV,cellsCSV,renderTable,flat,text};
});
