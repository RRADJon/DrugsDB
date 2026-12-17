/* A reversible browse filter, not an ingredient blacklist or a change to labels.
 * Matches human Rx/OTC labels to saved Drugs@FDA ORIG/AP application records. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.MedicineFilter=factory();})(globalThis,function(){
 'use strict';
 const HUMAN=new Set(['HUMAN PRESCRIPTION DRUG','HUMAN OTC DRUG']);
 const values=v=>Array.isArray(v)?v:typeof v==='string'?[v]:[];
 function applications(record){return [...new Set(values(record.openfda?.application_number).map(v=>String(v).trim().toUpperCase()).filter(v=>/^(NDA|ANDA|BLA)\d{6}$/.test(v)))];}
 function prepare(data){
  if(data?.schema_version!==1||!data.reference_id||!Array.isArray(data.approved_applications)||!data.approved_applications.length||data.criteria?.submission_type!=='ORIG'||data.criteria?.submission_status!=='AP')throw Error('Invalid saved medicine approval reference.');
  if(data.approved_applications.some(v=>typeof v!=='string'||!/^(NDA|ANDA|BLA)\d{6}$/.test(v)))throw Error('Invalid application in medicine approval reference.');
  const approved=new Set(data.approved_applications);if(approved.size!==data.application_count||approved.size!==data.approved_applications.length)throw Error('Medicine reference count/duplicate mismatch.');
  const reference={...data};delete reference.approved_applications;
  return {approved,reference};
 }
 function classify(record,reference){
  if(!reference?.approved||!reference?.reference)throw Error('Medicine approval reference is not loaded.');
  const types=values(record.openfda?.product_type).map(v=>String(v).trim().toUpperCase()),reported=applications(record),matched=reported.filter(v=>reference.approved.has(v));
  const human=types.some(v=>HUMAN.has(v)),included=human&&matched.length>0;
  return {included,reason:included?'matched_approved_human':!human?'human_product_type_not_matched':!reported.length?'no_nda_anda_bla_reported':'approved_application_not_matched',matched_applications:matched,reported_applications:reported,reference:reference.reference};
 }
 return {prepare,classify,applications};
});
