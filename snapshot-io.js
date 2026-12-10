/* Source-independent static snapshot reader, shared by the UI and search worker. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SnapshotIO=api;})(globalThis,function(){
 'use strict';
 const encoder=new TextEncoder();
 async function hash(data){const bytes=typeof data==='string'?encoder.encode(data):data;return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
 function canonical(value){if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';if(value!==null&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';return JSON.stringify(value);}
 function localURL(path,base){const u=new URL(path,base);if(u.origin!==new URL(base).origin||!u.pathname.startsWith(new URL(base).pathname))throw Error('Snapshot file must stay under its own hosting directory.');return u.href;}
 async function bytes(url){const c=new AbortController(),timer=setTimeout(()=>c.abort(),60000);try{const r=await fetch(url,{credentials:'same-origin',signal:c.signal});if(!r.ok)throw Error(`Snapshot file unavailable (HTTP ${r.status}). ${new URL(url).pathname}`);return new Uint8Array(await r.arrayBuffer());}catch(e){if(e.name==='AbortError')throw Error('Snapshot file timed out. Retry when your website connection is available.');throw e;}finally{clearTimeout(timer);}}
 async function checked(url,expected){const data=await bytes(url);if(await hash(data)!==expected)throw Error('Snapshot integrity check failed: '+new URL(url).pathname);return data;}
 async function open(root){root=new URL(root,location.href).href;if(!root.endsWith('/'))root+='/';
  const pointer=JSON.parse(new TextDecoder().decode(await bytes(localURL('current.json',root))));
  if(pointer.schema_version!==2||!/^snapshots\/[\w-]+\/manifest\.json$/.test(pointer.manifest))throw Error('Invalid snapshot pointer.');
  const manifestURL=localURL(pointer.manifest,root),manifest=JSON.parse(new TextDecoder().decode(await checked(manifestURL,pointer.manifest_sha256)));
  if(manifest.schema_version!==2||manifest.snapshot_id!==pointer.snapshot_id||manifest.validation?.all_records_roundtrip_verified!==manifest.total_records)throw Error('Snapshot is incomplete or was not fully verified.');
  return {manifest,base:new URL('./',manifestURL).href,manifestURL};
 }
 async function read(descriptor,base){
  if(!descriptor||!/^(index|records|objects|locations)\/[a-f0-9]+\.json\.(gz|br)$/.test(descriptor.path))throw Error('Invalid snapshot pack path.');
  const compressed=await checked(localURL(descriptor.path,base),descriptor.sha256);
  if(compressed.length!==descriptor.bytes)throw Error('Snapshot pack size mismatch.');
  let inflated;
  if(descriptor.encoding==='br'){
   if(typeof DrugsDBCodec==='undefined')throw Error('The website Brotli codec was not loaded.');inflated=await DrugsDBCodec.decode(compressed);
  }else{
   if(typeof DecompressionStream==='undefined')throw Error('This browser needs gzip DecompressionStream support. Use a current Edge, Chrome, Firefox or Safari.');
   const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));inflated=new Uint8Array(await new Response(stream).arrayBuffer());
  }
  if(inflated.length!==descriptor.uncompressed_bytes)throw Error('Snapshot decompressed size mismatch.');
  return JSON.parse(new TextDecoder().decode(inflated));
 }
 function reader(snapshot){
  const cache=new Map(),pending=new Map();let used=0;const budget=48*1024*1024;
  async function pack(d){if(cache.has(d.path)){const hit=cache.get(d.path);cache.delete(d.path);cache.set(d.path,hit);return hit.value;}
   if(pending.has(d.path))return pending.get(d.path);
   const request=read(d,snapshot.base).then(value=>{const size=d.uncompressed_bytes*2;cache.set(d.path,{value,size});used+=size;while(used>budget&&cache.size>1){const k=cache.keys().next().value;used-=cache.get(k).size;cache.delete(k);}return value;}).finally(()=>pending.delete(d.path));pending.set(d.path,request);return request;
  }
  async function record(id){
   const prefix=(await hash(id)).slice(0,3),descriptor=snapshot.manifest.records[prefix];
   if(!descriptor)throw Error('Record pack not found in this snapshot.');
   const packed=(await pack(descriptor))[id];if(!packed)throw Error('Label ID is not present in this snapshot.');
   const out={...packed.direct},groups=new Map();for(const [field,h] of Object.entries(packed.pooled)){const p=h.slice(0,3);if(!groups.has(p))groups.set(p,[]);groups.get(p).push([field,h]);}
   // Bounded concurrency keeps label loads from overwhelming the browser or host.
   async function load(grouped,descriptors,accept){const queue=[...grouped];let cursor=0;async function consume(){while(cursor<queue.length){const [p,fields]=queue[cursor++],d=descriptors[p];if(!d)throw Error('Missing source-value pack.');const values=await pack(d);for(const [field,h] of fields){if(!(h in values))throw Error('Missing original label field value.');accept(field,h,values[h]);}}}await Promise.all(Array.from({length:Math.min(4,queue.length)},consume));}
   const located=new Map();await load(groups,snapshot.manifest.locations,(field,h,p)=>{if(!located.has(p))located.set(p,[]);located.get(p).push([field,h]);});
   await load(located,snapshot.manifest.objects,(field,h,value)=>{out[field]=value;});
   if(out.id!==id||await hash(canonical(out))!==packed.record_sha256)throw Error('Reconstructed label does not match its source hash.');
   const source=snapshot.manifest.sources.find(s=>s.partition===packed.source_part);if(!source)throw Error('Missing bulk source receipt.');
   return {record:out,provenance:{mode:'complete_local_snapshot',api_last_updated:snapshot.manifest.source_export_date,retrieved_at:snapshot.manifest.retrieved_at,
    snapshot_id:snapshot.manifest.snapshot_id,snapshot_manifest:snapshot.manifestURL,record_pack:localURL(descriptor.path,snapshot.base),
    bulk_source_url:source.source_url,bulk_file_sha256:source.zip_sha256,bulk_json_member:source.json_member,source_record_index:packed.source_record_index,record_sha256:packed.record_sha256}};
  }
  return {record};
 }
 return {hash,canonical,localURL,open,read,reader};
});
