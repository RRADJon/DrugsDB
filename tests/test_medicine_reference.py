"""Source-index join tests: all data are synthetic, no network access."""
import gzip
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('medicine_builder', Path(__file__).resolve().parents[1] / 'scripts/build_medicine_reference.py')
builder = importlib.util.module_from_spec(spec); spec.loader.exec_module(builder)

class MedicineSourceTests(unittest.TestCase):
    def build(self, apps, submissions):
        work = tempfile.TemporaryDirectory(); self.addCleanup(work.cleanup)
        root = Path(work.name); archive = root / 'source.zip'
        with zipfile.ZipFile(archive, 'w') as z:
            z.writestr('Applications.txt', apps.encode('cp1252'))
            z.writestr('Submissions.txt', submissions.encode('cp1252'))
        return builder.build(archive, root / 'site', '2026-12-16')

    def test_original_approval_required_not_tentative_or_supplement_only(self):
        apps = 'ApplNo\tApplType\n000001\tNDA\n000002\tANDA\n000003\tBLA\n'
        subs = 'ApplNo\tSubmissionType\tSubmissionStatus\n000001\tORIG\tAP\n000002\tORIG\tTA\n000002\tSUPPL\tAP\n000003\tORIG\tAP\n'
        data, _ = self.build(apps, subs)
        self.assertEqual(data['approved_applications'], ['BLA000003', 'NDA000001'])

    def test_source_numbers_are_zero_padded_for_join(self):
        data, _ = self.build('ApplNo\tApplType\n19019 \tNDA\n', 'ApplNo\tSubmissionType\tSubmissionStatus\n019019\tORIG\tAP\n')
        self.assertEqual(data['approved_applications'], ['NDA019019'])

    def test_cp1252_and_duplicate_original_approvals(self):
        data, _ = self.build('ApplNo\tApplType\n000001\tNDA\n', 'ApplNo\tSubmissionType\tSubmissionStatus\tNote\n000001\tORIG\tAP\tSponsor’s note\n000001\tORIG\tAP\tRepeat\n')
        self.assertEqual(data['application_count'], 1)
        self.assertEqual(len(data['source_members_sha256']), 2)

    def test_empty_or_malformed_source_rejected(self):
        with self.assertRaises(ValueError): self.build('ApplNo\tApplType\n000001\tNDA\n', 'ApplNo\tSubmissionType\tSubmissionStatus\n000001\tORIG\tTA\n')
        with self.assertRaises(ValueError): self.build('ApplNo\tApplType\nbad\tNDA\n', 'ApplNo\tSubmissionType\tSubmissionStatus\nbad\tORIG\tAP\n')

if __name__ == '__main__': unittest.main()
