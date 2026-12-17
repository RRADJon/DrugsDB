/* Promise interface around the worker; large search metadata never enters the UI. */
window.StaticCatalog=class {
 constructor(onProgress){this.onProgress=onProgress;this.pending=new Map();this.sequence=0;this.worker=new Worker('catalog-worker.js?v=medicines-20261217-v1');
  this.worker.onmessage=event=>{const data=event.data;if(data.type==='progress'){this.onProgress?.(data);return;}const p=this.pending.get(data.id);if(!p)return;this.pending.delete(data.id);data.type==='error'?p.reject(Error(data.error)):p.resolve(data);};
  this.worker.onerror=event=>{for(const p of this.pending.values())p.reject(Error(event.message||'Local search worker failed.'));this.pending.clear();};
 }
 request(type,args){const id=++this.sequence;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.worker.postMessage({id,type,...args});});}
 async init(){this.snapshot=await SnapshotIO.open('data/labels/');this.reader=SnapshotIO.reader(this.snapshot);const m=this.snapshot.manifest;const medicineData=await SnapshotIO.read(MedicineReference.descriptor,new URL('data/medicines/',document.baseURI).href);if(medicineData.reference_id!==MedicineReference.reference.reference_id)throw Error('Medicine reference version mismatch.');this.medicineReference=MedicineFilter.prepare(medicineData);await this.request('init',{index:m.index,base:this.snapshot.base,total:m.total_records,exportDate:m.source_export_date,medicineReference:medicineData});return m;}
 search(values,offset=0){return this.request('query',{values,offset});}
 lookup(id){return this.request('lookup',{recordId:id});}
 labels(key,browseBy='brand',medicinesOnly=true){return this.request('labels',{key,browseBy,medicinesOnly});}
 medicineInfo(record){return MedicineFilter.classify(record,this.medicineReference);}
 application(application,medicinesOnly=true){return this.request('application',{application,medicinesOnly});}
 record(id){return this.reader.record(id);}
};
