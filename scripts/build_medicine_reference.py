"""Build an offline approval lookup from an explicitly supplied FDA data ZIP.

No network calls. Uses Applications + ORIG/AP Submissions; tentative-only records
are excluded. The label reader never needs FDA availability to use this lookup.
"""
import argparse
import csv
from datetime import datetime, timezone
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import zipfile

SOURCE = 'https://www.fda.gov/media/89850/download?attachment='

def sha(raw): return hashlib.sha256(raw).hexdigest()
def canonical(value): return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()

def build(archive, output, source_date):
    archive = Path(archive); output = Path(output)
    raw_zip = archive.read_bytes()
    with zipfile.ZipFile(io.BytesIO(raw_zip)) as z:
        if z.testzip() is not None: raise ValueError('FDA source ZIP CRC failure')
        members = {name: z.read(name) for name in ('Applications.txt', 'Submissions.txt')}
    def rows(name):
        try: text = members[name].decode('utf-8-sig')
        except UnicodeDecodeError: text = members[name].decode('cp1252')
        return csv.DictReader(io.StringIO(text), delimiter='\t')
    types = {}
    for row in rows('Applications.txt'):
        number, kind = row['ApplNo'].strip(), row['ApplType'].strip()
        if kind not in ('NDA', 'ANDA', 'BLA'): continue
        if not re.fullmatch(r'\d{1,6}', number): raise ValueError('Unexpected FDA application number')
        number = number.zfill(6)
        if number in types and types[number] != kind: raise ValueError('Conflicting FDA application type')
        types[number] = kind
    approved = set()
    for row in rows('Submissions.txt'):
        number = row['ApplNo'].strip()
        if not re.fullmatch(r'\d{1,6}', number): raise ValueError('Unexpected submission application number')
        number = number.zfill(6)
        if row['SubmissionType'].strip() == 'ORIG' and row['SubmissionStatus'].strip() == 'AP' and number in types:
            approved.add(types[number] + number)
    if not approved: raise ValueError('Empty FDA approval reference')
    criteria = {'application_types': ['NDA', 'ANDA', 'BLA'], 'submission_type': 'ORIG', 'submission_status': 'AP', 'human_product_types': ['HUMAN PRESCRIPTION DRUG', 'HUMAN OTC DRUG']}
    reference = {'schema_version': 1, 'reference_id': 'drugsfda-orig-ap-' + sha(raw_zip)[:16], 'source_date': source_date,
                 'retrieved_at': datetime.now(timezone.utc).isoformat(), 'source_zip_url': SOURCE,
                 'source_zip_sha256': sha(raw_zip), 'source_members_sha256': {k: sha(v) for k,v in members.items()},
                 'criteria': criteria, 'approved_applications': sorted(approved), 'application_count': len(approved)}
    raw = canonical(reference); packed = gzip.compress(raw, compresslevel=9, mtime=0)
    relative = 'index/' + sha(packed)[:20] + '.json.gz'
    path = output / 'data/medicines' / relative; path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(packed)
    descriptor = {'path': relative, 'sha256': sha(packed), 'bytes': len(packed), 'uncompressed_bytes': len(raw), 'encoding': 'gzip'}
    summary = {k:v for k,v in reference.items() if k != 'approved_applications'}
    config = {'descriptor': descriptor, 'reference': summary}
    js = '/* Generated from the saved FDA source ZIP; refresh with scripts/build_medicine_reference.py. */\n(function(root,factory){if(typeof module===\'object\'&&module.exports)module.exports=factory();else root.MedicineReference=factory();})(globalThis,function(){return '+json.dumps(config, ensure_ascii=False, separators=(',', ':'))+';});\n'
    (output / 'medicine-reference.js').write_text(js)
    (output / 'data/medicines/reference-source.json').write_text(json.dumps(summary, indent=2)+'\n')
    return reference, descriptor

if __name__ == '__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--zip',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--source-date',required=True)
    a=p.parse_args();r,d=build(a.zip,a.output,a.source_date)
    print(json.dumps({'reference_id':r['reference_id'],'applications':r['application_count'],'compressed_bytes':d['bytes'],'source_date':r['source_date']},indent=2))
