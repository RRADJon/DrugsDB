/* All search and reading use this website's complete saved snapshot. */
(() => {
 'use strict';
 const C=LabelCore,$=id=>document.getElementById(id);
 const state={manifest:null,records:[],record:null,provenance:null,total:0,offset:0,values:{},generation:0,selection:0,ready:false};
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 function status(text,error=false){$('status').textContent=text;$('status').className=error?'error':'';}
 const catalog=new StaticCatalog(p=>status(`Loading the website's saved search index: ${p.loaded.toLocaleString()} / ${p.total.toLocaleString()} labels. No openFDA requests are used.`));
 function download(name,data,type){const url=URL.createObjectURL(new Blob([data],{type})),a=node('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
 function sourceLink(text,url){const a=node('a',text);a.href=url;a.target='_blank';a.rel='noopener';return a;}
 function values(){return {text:$('query').value,application:$('application').value,productType:$('product-type').value};}
 function renderList(){
  const list=$('record-list');list.replaceChildren();
  for(const r of state.records){const s=C.summary(r),b=node('button',null,'record-card'+(r.id===state.record?.id?' selected':''));b.type='button';b.setAttribute('aria-pressed',String(r.id===state.record?.id));b.dataset.recordId=r.id;
   b.append(node('strong',s.title),node('small',s.generic||s.productType||'Product metadata not reported'),node('small',s.company||'Labeler not reported'),node('small',`Label effective ${s.effective} · version ${r.version||'not reported'}`),node('span',s.application||'No application number in source metadata','tag'));b.addEventListener('click',()=>select(r));list.append(b);
  }
  if(!state.records.length)list.append(node('p','No matching records in this saved snapshot. This does not establish whether a product is approved or studies exist.','muted'));
  $('result-count').textContent=state.total.toLocaleString();$('result-source').textContent=`Complete local snapshot · ${state.manifest.total_records.toLocaleString()} total label records · export ${state.manifest.source_export_date}`;
  $('page-info').textContent=state.total?`${state.offset+1}–${state.offset+state.records.length}`:'0';$('previous').disabled=state.offset===0;$('next').disabled=state.offset+10>=state.total;$('export-page').disabled=!state.records.length;
 }
 async function search(v=values(),offset=0){
  if(!state.ready){status('The complete saved index is still loading. Your search fields are retained.');return;}
  try{C.applications(v.application||'');}catch(e){status(e.message,true);return;}
  const generation=++state.generation;state.selection++;status('Searching the saved local catalog…');$('previous').disabled=true;$('next').disabled=true;
  try{const result=await catalog.search(v,offset);if(generation!==state.generation)return;state.records=result.records;state.total=result.total;state.offset=result.offset;state.values={...v};state.record=null;$('label-detail').hidden=true;$('label-empty').hidden=false;renderList();status(state.total?'Local search complete. Select a label to read the saved sections.':'No matches in this saved snapshot.');if(state.records.length)await select(state.records[0]);}
  catch(e){if(generation===state.generation){status(e.message+' The existing saved snapshot has not been replaced.',true);renderList();}}
 }
 async function select(stub){
  const generation=state.generation,selection=++state.selection;status('Reading saved label and checking its source hash…');
  try{const result=await catalog.record(stub.id);if(generation!==state.generation||selection!==state.selection)return;state.record=result.record;state.provenance=result.provenance;renderRecord();renderList();
   history.replaceState(null,'',location.pathname+'#label='+encodeURIComponent(stub.id));status(`Saved label verified against its bulk-source hash · snapshot ${state.manifest.source_export_date}. openFDA availability is not needed.`);
  }catch(e){if(generation===state.generation&&selection===state.selection)status(e.message+' No unverified replacement was displayed.',true);}
 }
  function renderRecord(){
    const r=state.record,s=C.summary(r),o=r.openfda||{},p=state.provenance;
    $('label-empty').hidden=true;$('label-detail').hidden=false;$('record-crumb').textContent=s.application||r.id;$('record-type').textContent=s.productType||'Product type not reported';$('record-title').textContent=s.title;$('record-generic').textContent=s.generic;$('record-company').textContent=s.company||'Manufacturer not reported in API metadata';
    const entries=[['Application field',s.application||'Not reported'],['Route',s.route||'Not reported'],['Label effective date',s.effective],['SPL version',r.version||'Not reported'],['SPL set ID',r.set_id||'Not reported'],['API record ID',r.id],['Bulk export date',p.api_last_updated||'Not reported'],['Retrieved (UTC)',p.retrieved_at],['Displayed source','Complete local snapshot']];
    $('record-meta').replaceChildren(...entries.map(([k,v])=>{const div=node('div');const dl=node('dl');dl.append(node('dt',k),node('dd',v));div.append(dl);return div;}));
    const identifiers=node('table');for(const [key,value] of Object.entries(o)){const tr=node('tr'),th=node('th',C.title(key)),td=node('td');th.scope='row';th.append(node('div','openfda.'+key,'field-path'));td.className='source-text';td.textContent=Array.isArray(value)?value.map((v,i)=>`[${i}] ${typeof v==='string'?v:JSON.stringify(v)}`).join('\n'):JSON.stringify(value);tr.append(th,td);identifiers.append(tr);}$('identifier-fields').replaceChildren(identifiers);if(!Object.keys(o).length)$('identifier-fields').append(node('p','No harmonized product identifiers are reported in this record.'));
    const links=[sourceLink('Snapshot manifest ↗',p.snapshot_manifest),sourceLink('Upstream API citation ↗',C.recordURL(r.id))];
    if(r.set_id&&/^[\w-]+$/.test(r.set_id))links.push(sourceLink('SPL / DailyMed ↗','https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid='+encodeURIComponent(r.set_id)));
    for(const app of o.application_number||[]){const m=app.match(/^(NDA|ANDA|BLA)(\d{6})$/);if(m)links.push(sourceLink('Drugs@FDA '+app+' ↗','https://www.accessdata.fda.gov/scripts/cder/daf/index.cfm?event=overview.process&ApplNo='+m[2]));}
    $('source-links').replaceChildren(...links);$('section-group').value='all';$('section-search').value='';renderSections();
  }

  // Reconstruct an allowlisted DOM from an inert template. Never insert source HTML
  // into the live document: scripts, event handlers, resource URLs and styles vanish.
  function safeTable(html){
    const template=document.createElement('template');template.innerHTML=html;
    const allowed=new Set(['TABLE','THEAD','TBODY','TFOOT','TR','TD','TH','CAPTION','COLGROUP','COL','P','DIV','SPAN','BR','SUP','SUB','B','STRONG','I','EM','UL','OL','LI','H3','H4']);
    const drop=new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','SVG','MATH','LINK','META','BASE','FORM','INPUT','BUTTON']);
    function clean(source,target){for(const child of source.childNodes){if(child.nodeType===Node.TEXT_NODE){target.append(document.createTextNode(child.textContent));continue;}if(child.nodeType!==Node.ELEMENT_NODE)continue;
        if(drop.has(child.tagName))continue;
        if(child.tagName==='IMG'){target.append(node('span','[Source image: '+(child.getAttribute('alt')||'not embedded in this view')+']'));continue;}
        if(!allowed.has(child.tagName)){clean(child,target);continue;}
        const el=document.createElement(child.tagName.toLowerCase());for(const attr of ['colspan','rowspan','span']){const value=child.getAttribute(attr);if(value&&/^\d{1,3}$/.test(value)&&Number(value)>0)el.setAttribute(attr,value);}if(['row','col','rowgroup','colgroup'].includes(child.getAttribute('scope')))el.setAttribute('scope',child.getAttribute('scope'));clean(child,el);target.append(el);
    }}
    const out=node('div',null,'table-wrap');clean(template.content,out);return out;
  }
  function renderSections(){
    if(!state.record)return;const group=$('section-group').value,q=$('section-search').value.trim().toLowerCase();
    const all=C.sections(state.record),selected=all.filter(s=>(group==='all'||s.group===group)&&(!q||s.text.toLowerCase().includes(q)||s.field.includes(q.replace(/ /g,'_'))));
    const nav=$('section-nav'),container=$('sections');nav.replaceChildren();container.replaceChildren();
    for(const s of selected){const id='section-'+s.field+'-'+s.index,section=node('section',null,'label-section');section.id=id;
      section.append(node('h2',C.title(s.field)+(s.index?' · item '+(s.index+1):'')),node('div',`record ${state.record.id} · ${s.field}[${s.index}]`,'field-path'));
      if(s.kind==='html_table')section.append(safeTable(s.text));else section.append(node('div',s.text,'source-text'));
      const details=node('details'),summary=node('summary','Exact original field value');details.append(summary,node('pre',s.text));section.append(details);
      const a=node('a',C.title(s.field)+(s.index?' ['+s.index+']':''));a.href='#'+id;a.addEventListener('click',e=>{e.preventDefault();section.scrollIntoView({behavior:'smooth',block:'start'});});nav.append(a);container.append(section);
    }
    if(!selected.length)container.append(node('div',q?'No matching section text.':'No section in this group is present in this API record. This is not evidence that testing was absent.','empty'));
  }
 function citation(){const r=state.record,p=state.provenance;return `openFDA Drug Labeling bulk snapshot ${p.snapshot_id}. ${C.summary(r).title}; SPL set ${r.set_id}; version ${r.version}; effective ${C.date(r.effective_time)}; record ${r.id}. Source ${p.bulk_source_url}, ZIP SHA-256 ${p.bulk_file_sha256}, JSON member ${p.bulk_json_member}, zero-based record index ${p.source_record_index}. Record SHA-256 ${p.record_sha256}. Saved manifest ${p.snapshot_manifest}. Cite section_field[array_index] for a passage.`;}
 $('search-form').addEventListener('submit',e=>{e.preventDefault();search();});
 function reset(){ $('search-form').reset();search(values(),0); }
 $('clear').addEventListener('click',reset);$('examples').addEventListener('click',reset);
 $('previous').addEventListener('click',()=>search(state.values,Math.max(0,state.offset-10)));$('next').addEventListener('click',()=>search(state.values,state.offset+10));
 $('section-group').addEventListener('change',renderSections);let filterTimer;$('section-search').addEventListener('input',()=>{clearTimeout(filterTimer);filterTimer=setTimeout(renderSections,200);});
 $('download-json').addEventListener('click',()=>{if(state.record)download(state.record.id+'.json',JSON.stringify(state.record,null,2)+'\n','application/json');});
 $('download-provenance').addEventListener('click',()=>{if(state.record)download(state.record.id+'-provenance.json',JSON.stringify({record_id:state.record.id,set_id:state.record.set_id,version:state.record.version,...state.provenance},null,2)+'\n','application/json');});
 $('download-csv').addEventListener('click',async()=>{if(!state.record)return;try{const r=state.record,p=state.provenance;download(r.id+'-sections.csv',await C.sectionCSV(r,p),'text/csv;charset=utf-8');status('All sections downloaded with local snapshot and bulk-source provenance.');}catch(e){status(e.message,true);}});
 $('export-page').addEventListener('click',async()=>{
  const records=[...state.records],query={...state.values},offset=state.offset;if(!records.length)return;$('export-page').disabled=true;
  try{const results=[];for(const r of records){status(`Preparing saved page download: ${results.length+1}/${records.length}`);results.push(await catalog.record(r.id));}
   download('saved-label-result-page.json',JSON.stringify({scope:'Current local search result page only',snapshot_id:state.manifest.snapshot_id,query,offset,results},null,2)+'\n','application/json');status('Current page downloaded. The full saved dataset remains available on this website.');
  }catch(e){status(e.message,true);}finally{$('export-page').disabled=!state.records.length;}
 });
 $('copy-citation').addEventListener('click',async()=>{if(!state.record)return;try{await navigator.clipboard.writeText(citation());status('Source citation copied, including saved snapshot and bulk file hashes.');}catch{status(citation());}});
 $('about-button').addEventListener('click',()=>$('about').showModal());$('close-about').addEventListener('click',()=>$('about').close());
 async function init(){
  $('search-form').querySelector('button[type=submit]').disabled=true;$('examples').disabled=true;
  const params=new URLSearchParams(location.search),hash=new URLSearchParams(location.hash.slice(1)),application=params.get('application')||hash.get('drug');if(application)$('application').value=application;
  try{state.manifest=await catalog.init();state.ready=true;const m=state.manifest;$('dataset-date').textContent=`Saved export ${m.source_export_date} · ${m.total_records.toLocaleString()} labels · no upstream API dependency`;
   $('search-form').querySelector('button[type=submit]').disabled=false;$('examples').disabled=false;$('snapshot-manifest').href=catalog.snapshot.manifestURL;
   const id=hash.get('label');if(id){const result=await catalog.lookup(id);if(result.record){state.records=[result.record];state.total=1;state.values={};renderList();await select(result.record);return;}status('That label ID is not in this snapshot. Browse or search the saved records.',true);}
   await search();
  }catch(e){status('The website snapshot could not be loaded: '+e.message+' No request to openFDA was attempted. Retry after checking the website files/connection.',true);}
 }
 init();
})();
