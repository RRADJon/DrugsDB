"""Recovery regression tests. Synthetic data and mocked HTTP; no FDA calls."""
import copy
import gzip
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import zipfile

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import restore_snapshot as recovery
import unpack_pages_snapshot as unpacker
spec = importlib.util.spec_from_file_location('snapshot_builder_under_test', SCRIPTS / 'build_snapshot.py')
builder = importlib.util.module_from_spec(spec); spec.loader.exec_module(builder)
BASE = 'https://saved.test/data/labels/'


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()


def fixture():
    sid = '2026-12-09-synthetic-br1'
    value = ['A synthetic clinical study result.']
    h = recovery.digest(canonical(value)); rid = 'synthetic-record'
    record = {'id': rid, 'set_id': 'synthetic-set', 'clinical_studies': value}
    rp = recovery.digest(rid.encode())[:3]; vp = h[:3]
    definitions = [('index/000.json.gz', [{'id': rid, 'set_id': 'synthetic-set', 'openfda': {}}]),
                   (f'records/{rp}.json.gz', {rid: {'direct': {'id': rid, 'set_id': 'synthetic-set'}, 'pooled': {'clinical_studies': h}, 'record_sha256': recovery.digest(canonical(record)), 'source_part': 1, 'source_record_index': 0}}),
                   ('objects/0000.json.gz', {h: value}), (f'locations/{vp}.json.gz', {h: '0000'})]
    # Gzip is accepted for every pack kind by both saved-snapshot readers.
    manifest = {'schema_version': 2, 'snapshot_id': sid, 'source_export_date': '2026-12-09', 'total_records': 1,
                'sources': [{'partition': 1, 'records': 1}], 'index': [], 'records': {}, 'objects': {}, 'locations': {}, 'unique_pooled_values': 1,
                'validation': {'all_records_roundtrip_verified': 1, 'all_zip_crc_verified': True, 'all_partition_counts_match': True}}
    web = {}; descriptors = []
    for relative, payload in definitions:
        raw = canonical(payload); packed = gzip.compress(raw, mtime=0)
        d = {'path': relative, 'bytes': len(packed), 'uncompressed_bytes': len(raw), 'sha256': recovery.digest(packed), 'encoding': 'gzip'}
        descriptors.append(d); kind = relative.split('/')[0]
        if kind == 'index': manifest[kind].append(d)
        else: manifest[kind][Path(relative).name.split('.')[0]] = d
        web[f'snapshots/{sid}/{relative}'] = packed
    manifest['data_bytes'] = sum(d['bytes'] for d in descriptors)
    manifest_raw = canonical(manifest)
    pointer = {'schema_version': 2, 'snapshot_id': sid, 'manifest': f'snapshots/{sid}/manifest.json', 'manifest_sha256': recovery.digest(manifest_raw)}
    web[pointer['manifest']] = manifest_raw; web['current.json'] = canonical(pointer)
    return web, pointer, manifest, descriptors


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.root = Path(self.temp.name)
        self.web, self.pointer, self.manifest, self.descriptors = fixture(); self.requests = []

    def tearDown(self): self.temp.cleanup()

    def fake_fetch(self, url, limit, attempts=5):
        self.assertTrue(url.startswith(BASE)); self.assertNotIn('fda.gov', url); self.requests.append(url)
        value = self.web[url[len(BASE):]]
        if isinstance(value, Exception): raise value
        self.assertLessEqual(len(value), limit)
        return value

    def seed(self, folder):
        for relative, data in self.web.items():
            target = folder / relative; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes(data)

    def run_restore(self, **kwargs):
        with patch.object(recovery, 'fetch', side_effect=self.fake_fetch), patch.object(recovery.time, 'sleep'):
            return recovery.restore(self.root / 'out', BASE, **kwargs)

    def test_cold_restore_and_offline_cache_roundtrip(self):
        cache = self.root / 'cache'
        result = self.run_restore(cache=cache, populate_cache=True)
        self.assertEqual(result['downloaded'], 4); self.assertEqual(result['records'], 1)
        with patch.object(recovery, 'fetch', side_effect=AssertionError('Network forbidden')):
            result = recovery.restore(self.root / 'second', BASE, cache=cache, offline=True)
        self.assertEqual(result['local'], 4)
        self.assertEqual((self.root / 'second/current.json').read_bytes(), self.web['current.json'])

    def test_restored_snapshot_passes_production_auditor(self):
        cache = self.root / 'cache'; self.seed(cache)
        site = self.root / 'complete-site'
        with patch.object(recovery, 'fetch', side_effect=AssertionError('Network forbidden')):
            recovery.restore(site / 'data/labels', BASE, cache=cache, offline=True)
        spec_check = importlib.util.spec_from_file_location('check_under_test', SCRIPTS / 'check_snapshot.py')
        check = importlib.util.module_from_spec(spec_check); spec_check.loader.exec_module(check)
        with patch.object(sys, 'argv', ['check_snapshot.py', '--site', str(site)]):
            check.main()
        report = json.loads((site / 'tests/snapshot-check-results.json').read_text())
        self.assertTrue(report['all_checks_pass']); self.assertEqual(report['records'], 1)
        self.assertEqual(report['field_references'], 1)

    def test_corrupt_cache_repairs_only_one_pack(self):
        cache = self.root / 'cache'; self.seed(cache)
        relative = str(Path(self.pointer['manifest']).parent / self.descriptors[0]['path'])
        (cache / relative).write_bytes(b'corrupt')
        result = self.run_restore(cache=cache)
        self.assertEqual(result['downloaded'], 1); self.assertEqual(result['local'], 3)
        self.assertEqual(len(self.requests), 1)

    def test_failed_recovery_does_not_replace_old_output(self):
        output = self.root / 'out'; output.mkdir(); (output / 'unchanged.txt').write_text('previous build')
        relative = str(Path(self.pointer['manifest']).parent / self.descriptors[0]['path'])
        self.web[relative] = RuntimeError('Simulated remote outage')
        with self.assertRaises(RuntimeError): self.run_restore()
        self.assertEqual((output / 'unchanged.txt').read_text(), 'previous build')
        self.assertFalse((output / 'current.json').exists())

    def test_interrupted_stage_resumes_checked_packs(self):
        relative = str(Path(self.pointer['manifest']).parent / self.descriptors[0]['path'])
        good = self.web[relative]; self.web[relative] = RuntimeError('Interrupted')
        with self.assertRaises(RuntimeError): self.run_restore()
        self.web[relative] = good
        result = self.run_restore()
        self.assertGreater(result['resumed'], 0); self.assertLess(result['downloaded'], 4)

    def test_bad_remote_hash_never_promotes(self):
        relative = str(Path(self.pointer['manifest']).parent / self.descriptors[0]['path'])
        original = self.web[relative]; self.web[relative] = b'x' * len(original)
        with self.assertRaisesRegex(RuntimeError, 'SHA-256 mismatch'): self.run_restore()
        self.assertFalse((self.root / 'out/current.json').exists())

    def test_manifest_hash_mismatch_rejected(self):
        self.web[self.pointer['manifest']] += b' '
        with self.assertRaisesRegex(ValueError, 'manifest SHA-256'): self.run_restore()

    def test_paths_and_incomplete_source_counts_rejected(self):
        for bad in ('../outside', '/absolute', 'https://other.test/evil', 'a\\b', 'a//b', 'a/%2e%2e/b'):
            with self.assertRaises(ValueError): recovery.safe_path(self.root, bad)
        manifest = copy.deepcopy(self.manifest); manifest['sources'][0]['records'] = 2
        raw = canonical(manifest); pointer = dict(self.pointer, manifest_sha256=recovery.digest(raw))
        with self.assertRaisesRegex(ValueError, 'coverage'): recovery.inspect(canonical(pointer), raw)

    def test_explicit_source_beats_old_output(self):
        source = self.root / 'fresh'; self.seed(source)
        output = self.root / 'out'; output.mkdir(); (output / 'obsolete').write_text('old')
        result = self.run_restore(source=source, offline=True)
        self.assertEqual(result['source'], 'explicit source'); self.assertFalse((output / 'obsolete').exists())
        self.assertEqual(self.requests, [])

    def test_previous_pages_tar_restores_without_network(self):
        archive = self.root / 'artifact.tar'
        with tarfile.open(archive, 'w') as tar:
            for relative, raw in self.web.items():
                member = tarfile.TarInfo('./data/labels/' + relative); member.size = len(raw); tar.addfile(member, io.BytesIO(raw))
            member = tarfile.TarInfo('./index.html'); member.size = 7; tar.addfile(member, io.BytesIO(b'ignored'))
        backup = self.root / 'previous'
        self.assertEqual(unpacker.unpack(archive, backup), 6)
        result = self.run_restore(backup=backup, offline=True)
        self.assertEqual(result['source'], 'previous Pages artifact'); self.assertEqual(self.requests, [])
        self.assertFalse((backup / 'index.html').exists())

    def test_tar_traversal_and_symlinks_rejected(self):
        for n, name in enumerate(('data/labels/../../outside', 'data/labels/link')):
            archive = self.root / f'unsafe-{n}.tar'
            with tarfile.open(archive, 'w') as tar:
                member = tarfile.TarInfo(name)
                if n: member.type = tarfile.SYMTYPE; member.linkname = '/tmp/outside'
                tar.addfile(member)
            with self.assertRaises(ValueError): unpacker.unpack(archive, self.root / f'reject-{n}')


class Response(io.BytesIO):
    def __init__(self, data, status=200, headers=None):
        super().__init__(data); self.status = status; self.headers = headers or {}; self.url = BASE


def zip_data():
    target = io.BytesIO()
    with zipfile.ZipFile(target, 'w') as archive: archive.writestr('labels.json', '{"results":[]}')
    return target.getvalue()


class DownloaderTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.target = Path(self.temp.name) / 'part.zip'
        self.url = 'https://download.open.fda.gov/drug/label/part.zip'; self.raw = zip_data()

    def tearDown(self): self.temp.cleanup()

    def test_429_retry_then_valid_zip(self):
        error = HTTPError(self.url, 429, 'rate limit', {'Retry-After': '2'}, None)
        with patch.object(builder, 'urlopen', side_effect=[error, Response(self.raw)]), patch.object(builder.time, 'sleep') as wait:
            builder.download(self.url, self.target)
        self.assertEqual(self.target.read_bytes(), self.raw); wait.assert_called_once_with(2)

    def test_404_status_explains_failure_without_retry(self):
        with patch.object(builder, 'urlopen', side_effect=HTTPError(self.url, 404, 'missing', {}, None)) as request:
            with self.assertRaisesRegex(RuntimeError, 'HTTP 404'): builder.download(self.url, self.target)
        self.assertEqual(request.call_count, 1); self.assertFalse(self.target.exists())

    def test_416_stale_partial_restarts_from_zero(self):
        self.target.with_suffix('.zip.part').write_bytes(b'not a zip')
        with patch.object(builder, 'urlopen', side_effect=[HTTPError(self.url, 416, 'range', {}, None), Response(self.raw)]) as request, patch.object(builder.time, 'sleep'):
            builder.download(self.url, self.target)
        self.assertEqual(request.call_args_list[0].args[0].get_header('Range'), 'bytes=9-')
        self.assertIsNone(request.call_args_list[1].args[0].get_header('Range'))
        self.assertEqual(self.target.read_bytes(), self.raw)

    def test_valid_byte_range_resume(self):
        self.target.with_suffix('.zip.part').write_bytes(self.raw[:16])
        response = Response(self.raw[16:], 206, {'Content-Range': f'bytes 16-{len(self.raw)-1}/{len(self.raw)}', 'Content-Length': str(len(self.raw)-16)})
        with patch.object(builder, 'urlopen', return_value=response): builder.download(self.url, self.target)
        self.assertEqual(self.target.read_bytes(), self.raw)

    def test_invalid_cached_zip_quarantined(self):
        self.target.write_bytes(b'old invalid archive')
        with patch.object(builder, 'urlopen', return_value=Response(self.raw)): builder.download(self.url, self.target)
        self.assertEqual(self.target.read_bytes(), self.raw)
        self.assertEqual(self.target.with_suffix('.zip.invalid').read_bytes(), b'old invalid archive')

    def test_complete_partial_requires_no_network(self):
        self.target.with_suffix('.zip.part').write_bytes(self.raw)
        with patch.object(builder, 'urlopen', side_effect=AssertionError('Network forbidden')): builder.download(self.url, self.target)
        self.assertEqual(self.target.read_bytes(), self.raw)


if __name__ == '__main__': unittest.main()
