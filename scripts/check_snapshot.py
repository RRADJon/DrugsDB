"""Audit all published pack files without contacting any outside service.

Checks every compressed hash/size, every pooled original value's canonical hash,
all locators, record IDs/field references, source positions, and index coverage.
The builder separately reconstructed every record against its original source.
"""
import argparse, gzip, hashlib, json
from pathlib import Path
import brotli
def digest(data):return hashlib.sha256(data).hexdigest()
def canonical(value):return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--site',type=Path,default=Path(__file__).resolve().parents[1]);a=p.parse_args()
 root=a.site/'data/labels';pointer=json.loads((root/'current.json').read_text());mf=root/pointer['manifest'];raw=mf.read_bytes();assert digest(raw)==pointer['manifest_sha256'];m=json.loads(raw);base=mf.parent
 assert m['validation']['all_records_roundtrip_verified']==m['total_records']
 files=0;compressed_bytes=0
 def read(d):
  nonlocal files,compressed_bytes
  raw=(base/d['path']).read_bytes();assert len(raw)==d['bytes'];assert digest(raw)==d['sha256'];files+=1;compressed_bytes+=len(raw)
  data=brotli.decompress(raw) if d.get('encoding')=='br' else gzip.decompress(raw)
  assert len(data)==d['uncompressed_bytes'];return json.loads(data)
 values={};value_count=0
 for pack,d in m['objects'].items():
  for h,value in read(d).items():
   assert digest(canonical(value))==h;assert h not in values;values[h]=pack;value_count+=1
 print(f'{value_count:,} original values checked',flush=True)
 located=set()
 for prefix,d in m['locations'].items():
  for h,pack in read(d).items():assert h.startswith(prefix);assert values[h]==pack;assert h not in located;located.add(h)
 assert len(located)==len(values);del located
 ids=set();positions={s['partition']:bytearray(s['records']) for s in m['sources']};refs=0
 for prefix,d in m['records'].items():
  for rid,packed in read(d).items():
   assert digest(rid.encode()).startswith(prefix);assert rid not in ids;ids.add(rid);assert packed['direct']['id']==rid
   assert not(set(packed['direct'])&set(packed['pooled']));assert len(packed['record_sha256'])==64
   for h in packed['pooled'].values():assert h in values;refs+=1
   marks=positions[packed['source_part']];i=packed['source_record_index'];assert 0<=i<len(marks);assert marks[i]==0;marks[i]=1
 assert len(ids)==m['total_records'];assert all(all(b) for b in positions.values())
 indexed=set()
 for d in m['index']:
  for r in read(d):assert r['id'] in ids;assert r['id'] not in indexed;indexed.add(r['id'])
 assert indexed==ids;assert compressed_bytes==m['data_bytes'];assert value_count==m['unique_pooled_values']
 site_bytes=sum(f.stat().st_size for f in a.site.rglob('*') if f.is_file() and '.git' not in f.parts and 'node_modules' not in f.parts)
 assert site_bytes<1_000_000_000,f'Published site is too large: {site_bytes}'
 report={'snapshot_id':m['snapshot_id'],'source_export_date':m['source_export_date'],'records':len(ids),'pooled_values':value_count,'field_references':refs,'verified_pack_files':files,'compressed_data_bytes':compressed_bytes,'site_bytes':site_bytes,'all_checks_pass':True}
 (a.site/'tests').mkdir(exist_ok=True);(a.site/'tests/snapshot-check-results.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2),flush=True)
if __name__=='__main__':main()
