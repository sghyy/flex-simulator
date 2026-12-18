"""Guard the offline fixture and the separate Python reference setup."""

import hashlib
import importlib.util
import json
from pathlib import Path
import runpy
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    'reference', ROOT / 'tools/upstream/reference/run.py'
)
reference = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reference)


class ReferenceTests(unittest.TestCase):
    def test_analyzer_fixture(self):
        helper = runpy.run_path(str(reference.HERE / 'analyses.py'))
        sources = helper['sources']()
        data = json.loads(reference.OUTPUT.with_name('analyses.json').read_bytes())
        self.assertEqual((data['commit'], data['software']), (reference.COMMIT, reference.VERSION))
        self.assertEqual([case['name'] for case in data['cases']], list(sources))
        cases = {}
        for case in data['cases']:
            name = case['name']
            row = cases[name] = case['analysis']
            self.assertEqual(case['sourceSha256'], hashlib.sha256(sources[name]).hexdigest())
            self.assertEqual(row['config'], dict(protocolType='python', apiVersion=[2, 31]))
            self.assertEqual(row['robotType'], 'OT-3 Standard')
            self.assertEqual(row['files'], [dict(name=name + '.py', role='main')])
            self.assertEqual(row['result'], helper['EXPECTED_ERRORS'].get(name, 'ok'))
            self.assertEqual(bool(row['errors']), row['result'] != 'ok')
            self.assertEqual(row['commands'][0]['commandType'], 'home')
            self.assertEqual(len({c['id'] for c in row['commands']}), len(row['commands']))
            for command in row['commands']:
                self.assertTrue(command['key'])
                self.assertEqual(command['status'], 'succeeded')
                self.assertIsInstance(command['params'], dict)
                self.assertIsInstance(command['result'], dict)
            self.assertNotRegex(json.dumps(row), r'"(?:createdAt|startedAt|completedAt|traceback)"')

        first, second = [m['id'] for m in cases['pair']['modules']]
        self.assertNotEqual(first, second)
        self.assertEqual([c['params']['moduleId'] for c in cases['pair']['commands'][3:]],
                         [first, second, first])
        timers = cases['timer']['commands']
        self.assertEqual(timers[-1]['params']['task_ids'],
                         [timers[2]['result']['task_id'], timers[1]['result']['task_id']])
        self.assertEqual(cases['missing']['errors'][0]['wrappedErrors'][0]['errorCode'], '4010')

    def test_csv_metadata_and_empty_analysis_reference(self):
        data = json.loads(reference.OUTPUT.with_name('analyses.json').read_bytes())
        analysis = next(case['analysis'] for case in data['cases'] if case['name'] == 'csv')
        self.assertEqual(analysis['result'], 'ok')
        self.assertEqual(analysis['runTimeParameters'], [])
        commands = analysis['commands']
        self.assertEqual([c['commandType'] for c in commands],
                         ['home', 'createCSV', 'csvWriteRow', 'csvWriteRow', 'csvWriteRow'])
        self.assertEqual(commands[1]['params'], dict(fileName='Notes', columns=2))
        # The analyzer has no storage callback. Preserve its empty file ID
        # exactly, including all references to it in the emitted commands.
        self.assertEqual(commands[1]['result'], dict(fileId='', columns=2))
        rows = [['Name', 'Note'], ['Preview', 'Text, "quoted"'], ['Short', '']]
        for command, row in zip(commands[2:], rows):
            self.assertEqual(command['params'], dict(fileId='', rowData=row))
            self.assertEqual(command['result'], {})

    def test_static_object_identities_and_parent_links(self):
        data = json.loads(reference.OUTPUT.with_name('analyses.json').read_bytes())
        cases = {c['name']: c['analysis'] for c in data['cases']}
        stock = {w['key']: w for w in json.loads((ROOT / 'src/flex/data/wares.json').read_bytes())}
        kinds = runpy.run_path(str(reference.HERE / 'analyses.py'))['STATIC']
        for name in ('wares', 'covered'):
            case = cases[name]
            self.assertEqual([c['commandType'] for c in case['commands']], kinds[name])
            for field in ('modules', 'pipettes', 'liquids', 'liquidClasses', 'labwareOffsets'):
                self.assertEqual(case[field], [])
            results = {}
            objects = {item['id']: item for item in case['labware']}
            self.assertEqual(len(objects), len(case['labware']))
            for command in case['commands'][1:]:
                params, result = command['params'], command['result']
                uid = result['labwareId']
                self.assertTrue(uid)
                self.assertNotIn(uid, results)
                item = objects[uid]
                model = stock[item['loadName']]
                self.assertTrue((ROOT / 'public/models/local' / (model['model'] + '.glb')).is_file())
                definition = result['definition']
                self.assertEqual(definition['parameters']['loadName'], params['loadName'])
                self.assertEqual(item['loadName'], params['loadName'])
                self.assertEqual(item['definitionUri'], '{namespace}/{loadName}/{version}'.format(**params))
                for key in ('version', 'namespace'):
                    self.assertEqual(definition[key], params[key])
                self.assertEqual(item['location'], params['location'])
                chain = result['locationSequence']
                if 'slotName' in item['location']:
                    self.assertIn('deck', model['parents'])
                    slot = item['location']['slotName']
                    self.assertEqual(len(chain), 2)
                    self.assertEqual(chain[0], dict(kind='onAddressableArea', addressableAreaName=slot))
                    self.assertEqual(chain[1]['kind'], 'onCutoutFixture')
                    self.assertEqual(chain[1]['cutoutId'], 'cutout' + slot)
                    self.assertTrue(chain[1]['possibleCutoutFixtureIds'])
                else:
                    parent_id = item['location']['labwareId']
                    parent = objects[parent_id]
                    self.assertIn(parent['loadName'], model['parents'])
                    link = dict(kind='onLabware', labwareId=parent_id)
                    if command['commandType'] == 'loadLid':
                        self.assertEqual(parent['lid_id'], uid)
                        link['lidId'] = uid
                    else:
                        self.assertNotIn('lid_id', parent)
                    self.assertEqual(chain, [link, *results[parent_id]['locationSequence']])
                results[uid] = result
            self.assertEqual(set(results), set(objects))
        first, second, base, top = cases['wares']['commands'][1:]
        self.assertEqual(first['result']['definition'], second['result']['definition'])
        self.assertNotEqual(first['params']['location'], second['params']['location'])
        self.assertEqual(top['params']['location'], dict(labwareId=base['result']['labwareId']))
        plate, lid = cases['covered']['commands'][1:]
        self.assertEqual(lid['params']['location'], dict(labwareId=plate['result']['labwareId']))

    def test_empty_stacker_declared_in_column_four_binds_in_column_three(self):
        data = json.loads(reference.OUTPUT.with_name('analyses.json').read_bytes())
        case = next(c['analysis'] for c in data['cases'] if c['name'] == 'stacker')
        self.assertEqual([c['commandType'] for c in case['commands']], ['home', 'loadModule'])
        self.assertEqual(case['labware'], [])
        load = case['commands'][1]
        model, location = 'flexStackerModuleV1', dict(slotName='A3')
        self.assertEqual(load['params'], dict(model=model, location=location))
        self.assertEqual(load['result']['model'], model)
        self.assertTrue(load['result']['moduleId'])
        self.assertEqual(case['modules'], [
            dict(id=load['result']['moduleId'], model=model, location=location,
                 serialNumber=load['result']['serialNumber'])
        ])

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
