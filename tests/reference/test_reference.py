"""Guard the offline fixture and the separate Python reference setup."""

import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    'reference', ROOT / 'tools/upstream/reference/run.py'
)
reference = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reference)


class ReferenceTests(unittest.TestCase):
    def test_source_hash_checks_path_and_blob(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / '_version.py').write_bytes(b'generated')
            (root / 'a.py').write_bytes(b'hello\n')
            # git hash-object on a six-byte file containing "hello" and LF.
            row = b'a.py\0ce013625030ba8dba906f756967f9e9ca394464a\n'
            expected = 1, hashlib.sha256(row).hexdigest()
            self.assertEqual(reference.package_digest(root), expected)
            (root / 'a.py').write_bytes(b'other\n')
            self.assertNotEqual(reference.package_digest(root), expected)

    def test_trace_coverage(self):
        data = json.loads(reference.OUTPUT.read_text(encoding='utf-8'))
        self.assertEqual(data['commit'], reference.COMMIT)
        self.assertEqual(data['robotSoftware'], reference.VERSION)
        self.assertEqual(data['apiLevel'], reference.LEVEL)
        self.assertEqual(
            [command['commandType'] for case in data['cases'] for command in case['commands']],
            ['thermocycler/closeLid', 'thermocycler/openLid',
             'heaterShaker/closeLabwareLatch', 'heaterShaker/openLabwareLatch',
             'absorbanceReader/openLid', 'absorbanceReader/closeLid'],
        )
        for case in data['cases']:
            self.assertIsNone(case['error'])
            self.assertTrue(case['commands'])
            for command in case['commands']:
                self.assertEqual(command['params']['moduleId'], case['slot'])
                self.assertEqual(command['status'], 'succeeded')
        self.assertEqual(data['rejected'][0]['commands'], [])
        self.assertEqual(data['rejected'][0]['error'], 'ValueError')


if __name__ == '__main__':
    unittest.main()
