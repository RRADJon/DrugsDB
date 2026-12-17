"""Build a complete, resumable, lossless static openFDA label snapshot.

Only this maintenance script contacts FDA. The published site's search and record
reader use exclusively same-origin files. Requires Python 3.10+ and ijson.
No snapshot manifest is promoted until every source partition and record passes.
"""
from __future__ import annotations
import argparse, gzip, hashlib, json, os, re, sqlite3, sys, time, zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
import ijson
import brotli

SOURCE = 'https://api.fda.gov/download.json'
def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',',':')).encode('utf-8')
def sha(data): return hashlib.sha256(data).hexdigest()
def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp=path.with_name(path.name+'.tmp');tmp.write_bytes(data);os.replace(tmp,path)
def metadata():
    with urlopen(Request(SOURCE,headers={'User-Agent':'DrugsDB-full-static-snapshot/2.0'}),timeout=90) as r:
        return json.load(r)['results']['drug']['label']
def download(url, path):
    """Resume valid byte ranges, report HTTP status, and promote only CRC-valid ZIPs."""
    if not url.startswith('https://download.open.fda.gov/drug/label/'):
        raise ValueError('Unexpected bulk-source host/path')
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    partial=path.with_suffix(path.suffix+'.part')
    def valid_zip(candidate):
        try:
            with zipfile.ZipFile(candidate) as archive:return archive.testzip() is None
        except (OSError,ValueError,zipfile.BadZipFile):return False
    if path.exists():
        if valid_zip(path):return
        os.replace(path,path.with_suffix(path.suffix+'.invalid'))
        print(f'Quarantined invalid cached ZIP: {path.name}; downloading a replacement',flush=True)
    if partial.exists() and valid_zip(partial):
        os.replace(partial,path);return
    for attempt in range(6):
        offset=partial.stat().st_size if partial.exists() else 0
        headers={'User-Agent':'DrugsDB-full-static-snapshot/3.0'}
        if offset:headers['Range']=f'bytes={offset}-'
        delay=min(30,2**attempt);detail=''
        try:
            with urlopen(Request(url,headers=headers),timeout=90) as response:
                append=bool(offset and response.status==206)
                if response.status==206:
                    match=re.fullmatch(r'bytes (\d+)-(\d+)/(\d+|\*)',response.headers.get('Content-Range',''))
                    if not match or int(match[1])!=offset:
                        partial.unlink(missing_ok=True)
                        raise ValueError('Invalid Content-Range; restarting the partial download')
                expected=response.headers.get('Content-Length');received=0
                with partial.open('ab' if append else 'wb') as target:
                    while chunk:=response.read(2*1024*1024):
                        target.write(chunk);received+=len(chunk)
                if expected and expected.isdigit() and received!=int(expected):
                    raise OSError('Incomplete HTTP response; partial bytes preserved')
            if not valid_zip(partial):
                partial.unlink(missing_ok=True)
                raise ValueError('Downloaded response is not a CRC-valid ZIP')
            os.replace(partial,path);return
        except HTTPError as error:
            detail=f'HTTP {error.code}'
            if error.code==416:
                partial.unlink(missing_ok=True);delay=0
                detail+=' (discarded an unusable partial range; retrying from byte zero)'
            elif error.code not in (408,429,500,502,503,504):
                hint=' The FDA bulk export may have changed; start a fresh refresh work directory.' if error.code==404 else ''
                raise RuntimeError(f'FDA {detail} for {path.name}.{hint} The previously published dataset is unchanged.') from None
            retry=error.headers.get('Retry-After','') if error.headers else ''
            if retry.isdigit():delay=min(60,int(retry))
        except (URLError,TimeoutError,OSError,ValueError,zipfile.BadZipFile) as error:
            detail=f'{type(error).__name__}: {error}'
        if attempt==5:
            raise RuntimeError(f'Download/CRC failed for {path.name} after 6 attempts: {detail}. The previously published dataset is unchanged.') from None
        print(f'Retrying {path.name}: {detail}; attempt {attempt+2}/6 in {delay}s',flush=True)
        time.sleep(delay)

def db_open(path):
    db=sqlite3.connect(path);db.execute('PRAGMA journal_mode=WAL');db.execute('PRAGMA synchronous=FULL')
    db.executescript('''
    CREATE TABLE IF NOT EXISTS objects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, pack TEXT NOT NULL, summary TEXT NOT NULL, effective TEXT NOT NULL, shard TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS parts (number INTEGER PRIMARY KEY, receipt TEXT NOT NULL);
    ''');return db
def ingest(db, zip_path, number, partition):
    digest=hashlib.file_digest(zip_path.open('rb'),'sha256').hexdigest() if sys.version_info>=(3,11) else sha(zip_path.read_bytes())
    with zipfile.ZipFile(zip_path) as z:
        names=[n for n in z.namelist() if n.endswith('.json')]
        if len(names)!=1: raise ValueError('Expected one JSON member per FDA ZIP')
        member=names[0];count=0
        try:
            db.execute('BEGIN')
            with z.open(member) as source:
                for record in ijson.items(source,'results.item',use_float=True):
                    rid=record.get('id')
                    if not isinstance(rid,str) or not re.fullmatch(r'[\w-]+',rid): raise ValueError('Invalid source record ID')
                    direct,pooled={},{}
                    for field,value in record.items():
                        raw=canonical(value)
                        if len(raw)>256:
                            h=sha(raw);pooled[field]=h
                            db.execute('INSERT OR IGNORE INTO objects VALUES (?,?)',(h,raw.decode()))
                        else: direct[field]=value
                    o=record.get('openfda',{})
                    summary={k:record.get(k) for k in ('id','set_id','version','effective_time')}
                    summary['openfda']={k:o[k] for k in ('brand_name','generic_name','manufacturer_name','application_number','product_type','substance_name') if k in o}
                    packed={'direct':direct,'pooled':pooled,'record_sha256':sha(canonical(record)),
                            'source_part':number,'source_record_index':count}
                    db.execute('INSERT INTO records VALUES (?,?,?,?,?)',(rid,canonical(packed).decode(),canonical(summary).decode(),str(record.get('effective_time','')),sha(rid.encode())[:3]))
                    count+=1
                    if count%5000==0: print(f'  part {number}: {count:,} records indexed',flush=True)
            if count!=partition['records']: raise ValueError(f'Part {number}: expected {partition["records"]}, got {count}')
            receipt={'partition':number,'source_url':partition['file'],'zip_filename':zip_path.name,
                     'zip_bytes':zip_path.stat().st_size,'zip_sha256':digest,'json_member':member,'records':count}
            db.execute('INSERT INTO parts VALUES (?,?)',(number,json.dumps(receipt)))
            db.commit();return receipt
        except BaseException: db.rollback();raise
def pack_file(directory, relative, value):
    raw=canonical(value)
    encoding='br' if relative.endswith('.br') else 'gzip'
    path=directory/relative;compressed=None
    if path.exists():
        candidate=path.read_bytes()
        try:
            restored=brotli.decompress(candidate) if encoding=='br' else gzip.decompress(candidate)
            if restored==raw:compressed=candidate
        except (ValueError,OSError,brotli.error):pass
    if compressed is None:compressed=brotli.compress(raw,quality=7,lgwin=22) if encoding=='br' else gzip.compress(raw,compresslevel=9,mtime=0)
    atomic(directory/relative,compressed)
    return {'path':relative,'sha256':sha(compressed),'bytes':len(compressed),'uncompressed_bytes':len(raw),'encoding':encoding}
def export(db,directory,source,work):
    total=db.execute('SELECT count(*) FROM records').fetchone()[0]
    if total!=source['total_records']: raise ValueError('Whole-catalog record count mismatch')
    receipts=[json.loads(r[0]) for r in db.execute('SELECT receipt FROM parts ORDER BY number')]
    if len(receipts)!=len(source['partitions']): raise ValueError('Missing source partitions')
    snapshot_id=source['export_date']+'-'+sha(canonical(receipts))[:12]+'-br1'
    final=directory/'snapshots'/snapshot_id;stage=work/('publish-'+snapshot_id);stage.mkdir(exist_ok=True)
    manifest={'schema_version':2,'snapshot_id':snapshot_id,'scope':'Complete openFDA drug/label bulk export',
              'source_export_date':source['export_date'],'retrieved_at':datetime.now(timezone.utc).isoformat(),
              'total_records':total,'source_manifest_url':SOURCE,'sources':receipts,'index':[],'records':{},'objects':{},'locations':{}}
    print('Exporting searchable metadata...',flush=True)
    batch=[];index_number=0
    for (summary,) in db.execute('SELECT summary FROM records ORDER BY effective DESC,id'):
        batch.append(json.loads(summary))
        if len(batch)==8192:
            manifest['index'].append(pack_file(stage,f'index/{index_number:03}.json.gz',batch));batch=[];index_number+=1
    if batch:manifest['index'].append(pack_file(stage,f'index/{index_number:03}.json.gz',batch))
    print('Exporting immutable record packs...',flush=True)
    for (prefix,) in db.execute('SELECT DISTINCT shard FROM records ORDER BY shard'):
        values={rid:json.loads(packed) for rid,packed in db.execute('SELECT id,pack FROM records WHERE shard=?',(prefix,))}
        manifest['records'][prefix]=pack_file(stage,f'records/{prefix}.json.gz',values)
    print('Clustering equal/similar source values for compact lossless storage...',flush=True)
    # This phase interleaves a long object scan and many locator commits. A WAL
    # cannot be checkpointed behind that scan and would grow to several GB.
    # Serial rollback journaling bounds temporary disk use for this phase.
    db.commit();db.execute('PRAGMA wal_checkpoint(TRUNCATE)');db.execute('PRAGMA journal_mode=DELETE')
    # Index only the first 512 characters rather than sorting multi-GB strings in
    # temporary files. This keeps similar label passages close inside Brotli's
    # dictionary. Values, versions and all original characters remain unchanged.
    db.execute('CREATE INDEX IF NOT EXISTS objects_content ON objects(substr(data,1,512),id)')
    db.execute('CREATE TABLE IF NOT EXISTS locations (id TEXT PRIMARY KEY, pack TEXT NOT NULL)')
    db.execute('DELETE FROM locations');db.commit()
    values={};size=0;number=0;mapping=[]
    for h,data in db.execute('SELECT id,data FROM objects ORDER BY substr(data,1,512),id'):
        pack=f'{number:04x}';values[h]=json.loads(data);size+=len(data.encode())+70;mapping.append((h,pack))
        if size>=4_000_000:
            manifest['objects'][pack]=pack_file(stage,f'objects/{pack}.json.br',values)
            db.executemany('INSERT INTO locations VALUES (?,?)',mapping);db.commit();values={};size=0;mapping=[];number+=1
            if number%250==0:print(f'  {number} grouped value packs written',flush=True)
    if values:
        pack=f'{number:04x}';manifest['objects'][pack]=pack_file(stage,f'objects/{pack}.json.br',values)
        db.executemany('INSERT INTO locations VALUES (?,?)',mapping);db.commit()
    current=None;values={}
    for h,pack in db.execute('SELECT id,pack FROM locations ORDER BY id'):
        prefix=h[:3]
        if current is not None and prefix!=current:
            manifest['locations'][current]=pack_file(stage,f'locations/{current}.json.gz',values);values={}
        current=prefix;values[h]=pack
    if current is not None:manifest['locations'][current]=pack_file(stage,f'locations/{current}.json.gz',values)
    if db.execute('SELECT count(*) FROM locations').fetchone()[0]!=db.execute('SELECT count(*) FROM objects').fetchone()[0]:raise ValueError('Source-value locator coverage mismatch')
    print('Verifying every reconstructed record against its source hash...',flush=True)
    # Independent database round-trip: missing/incorrect stored fields stop promotion.
    checked=0
    for rid,packed in db.execute('SELECT id,pack FROM records ORDER BY id'):
        p=json.loads(packed);record=p['direct'];hashes=list(set(p['pooled'].values()))
        values={h:json.loads(v) for h,v in db.execute('SELECT id,data FROM objects WHERE id IN ('+','.join('?' for _ in hashes)+')',hashes)} if hashes else {}
        for field,h in p['pooled'].items():record[field]=values[h]
        if sha(canonical(record))!=p['record_sha256']:raise ValueError('Reconstruction hash mismatch: '+rid)
        checked+=1
        if checked%50000==0:print(f'  {checked:,}/{total:,} reconstructed records verified',flush=True)
    manifest['validation']={'all_records_roundtrip_verified':checked,'all_zip_crc_verified':True,'all_partition_counts_match':True}
    manifest['unique_pooled_values']=db.execute('SELECT count(*) FROM objects').fetchone()[0]
    manifest['data_bytes']=sum(d['bytes'] for d in manifest['index'])+sum(d['bytes'] for kind in ('records','objects','locations') for d in manifest[kind].values())
    # Leave room for the existing curated Atlas and frontend, and never deploy an
    # oversized Pages site while claiming it fits. The old manifest stays untouched.
    if manifest['data_bytes']>900_000_000:raise ValueError('Snapshot exceeds conservative Pages budget; do not promote. Use another static data host.')
    atomic(stage/'manifest.json',json.dumps(manifest,indent=2).encode())
    directory.mkdir(parents=True,exist_ok=True);final.parent.mkdir(exist_ok=True)
    if final.exists():
        # Same immutable source already built: verify every published file before
        # accepting a previous output, rather than replacing it mid-read.
        for descriptor in manifest['index']+[d for kind in ('records','objects','locations') for d in manifest[kind].values()]:
            if sha((final/descriptor['path']).read_bytes())!=descriptor['sha256']:raise ValueError('Existing immutable snapshot differs')
    else: os.replace(stage,final)
    # Tiny pointer is switched only after the entire new snapshot is in place.
    pointer={'schema_version':2,'snapshot_id':snapshot_id,'manifest':f'snapshots/{snapshot_id}/manifest.json',
             'manifest_sha256':sha((final/'manifest.json').read_bytes())}
    atomic(directory/'current.json',json.dumps(pointer,indent=2).encode())
    print(json.dumps({'snapshot_id':snapshot_id,'records':total,'published_data_bytes':manifest['data_bytes'],'validated':checked}),flush=True)
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--work-dir',type=Path,default=Path('.snapshot-work'))
    parser.add_argument('--output',type=Path,default=Path(__file__).resolve().parents[1]/'data/labels')
    args=parser.parse_args();work=args.work_dir.resolve();work.mkdir(parents=True,exist_ok=True)
    current=metadata();saved=work/'source-manifest.json'
    if saved.exists():
        source=json.loads(saved.read_text())
        if canonical(source)!=canonical(current):raise RuntimeError('Upstream export changed. Choose a fresh work directory; old complete website snapshot is unchanged.')
    else: source=current;atomic(saved,json.dumps(source,indent=2).encode())
    db=db_open(work/'snapshot.sqlite');db.execute('CREATE INDEX IF NOT EXISTS records_shard ON records(shard)');db.commit()
    for number,partition in enumerate(source['partitions'],1):
        if db.execute('SELECT 1 FROM parts WHERE number=?',(number,)).fetchone():
            print(f'Part {number} already indexed; resuming',flush=True);continue
        path=work/Path(partition['file']).name
        print(f'Downloading part {number}/{len(source["partitions"])}: {partition["size_mb"]} MB',flush=True)
        download(partition['file'],path);ingest(db,path,number,partition)
    if canonical(metadata())!=canonical(source):raise RuntimeError('Upstream changed during build; no snapshot promoted')
    export(db,args.output.resolve(),source,work);db.close()
if __name__=='__main__':main()
