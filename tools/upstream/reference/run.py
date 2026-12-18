"""Capture the fixed virtual Flex mechanical cases. No protocol or plugin input."""

from __future__ import annotations

import argparse
import difflib
import hashlib
import importlib.metadata
import json
import os
import runpy
from pathlib import Path
import subprocess
import sys
import tempfile


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
OUTPUT = REPO / 'tests/reference/official.json'
COMMIT = 'cb3227a0901b52ef7c737ffb530ec492110332c5'
VERSION = '10.1.0'
LEVEL = '2.31'


def select_python():
    """Normal npm builds do not use Python. Prefer this project's reference venv."""
    cache = Path(os.environ.get('FLEX_UPSTREAM_CACHE', REPO / '.cache/upstream'))
    home = Path(os.environ.get('FLEX_REFERENCE_VENV', cache / '.venv'))
    exe = home / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    if exe.is_file() and Path(sys.prefix).resolve() != home.resolve():
        raise SystemExit(subprocess.call([str(exe), '-I', str(Path(__file__).resolve()), *sys.argv[1:]]))
    if sys.prefix == sys.base_prefix:
        raise SystemExit('Activate the reference venv first. See tools/upstream/reference/README.md.')


def package_digest(root: Path) -> tuple[int, str]:
    """Match the paths + Git blob IDs of the pinned source tree, independent of checkout."""
    digest = hashlib.sha256()
    paths = sorted(p.relative_to(root).as_posix() for p in root.rglob('*.py'))
    if '_version.py' in paths:  # Produced during wheel packaging, not in Git.
        paths.remove('_version.py')
    for path in paths:
        payload = (root / path).read_bytes()
        blob = hashlib.sha1(f'blob {len(payload)}\0'.encode() + payload).hexdigest()
        digest.update(f'{path}\0{blob}\n'.encode())
    return len(paths), digest.hexdigest()


def check_install():
    lock = json.loads((HERE / 'core-lock.json').read_text(encoding='utf-8'))
    if lock['commit'] != COMMIT:
        raise SystemExit('Unexpected reference commit')
    for package in ('opentrons', 'opentrons_shared_data'):
        dist = importlib.metadata.distribution(package)
        if dist.version != VERSION:
            raise SystemExit(f'Reference needs {package}=={VERSION}')
        pin = lock['packages'][package]
        if package_digest(dist.locate_file(package)) != (pin['count'], pin['sha256']):
            raise SystemExit(f'Python core differs from {COMMIT} in {package}')


def command_record(command, module_id, slot):
    params = command.params.model_dump(mode='json', exclude_none=True)
    if params.get('moduleId') != module_id:
        raise ValueError('Command routed to unexpected module')
    params['moduleId'] = slot  # UUIDs change with each fresh Protocol Engine.
    return dict(commandType=command.commandType, params=params, status=command.status.value)


def read_engine(modules, attribute, module_id):
    # PAPI reads some properties from the hardware simulator. In PE virtual
    # mode its stubs can disagree with the state store that handles results.
    if attribute == 'lid_position':
        opened = modules.get_thermocycler_module_substate(module_id).is_lid_open
        return 'open' if opened else 'closed'
    if attribute == 'labware_latch_status':
        return modules.get_heater_shaker_module_substate(module_id).labware_latch_status.value
    if attribute == 'is_lid_on':
        return modules.get_absorbance_reader_substate(module_id).is_lid_on
    raise ValueError(attribute)


def capture(simulate):
    """Use only predeclared, empty-deck mechanical scenarios and virtual hardware."""
    protocol = simulate.get_protocol_api(LEVEL, robot_type='Flex',
                                         extra_labware={}, use_virtual_hardware=True)
    engine = protocol._core._engine_client.state
    if not all((engine.config.use_virtual_modules, engine.config.use_virtual_pipettes,
                engine.config.use_virtual_gripper)):
        raise RuntimeError('Reference requires the virtual Protocol Engine.')
    cases = []
    for model, slot, attribute, methods in (
        ('thermocyclerModuleV2', 'B1', 'lid_position', ('close_lid', 'open_lid')),
        ('heaterShakerModuleV1', 'D1', 'labware_latch_status',
         ('close_labware_latch', 'open_labware_latch')),
        ('absorbanceReaderV1', 'C3', 'is_lid_on', ('open_lid', 'close_lid')),
    ):
        module = protocol.load_module(model, slot)
        for method in methods:
            start = len(engine.commands.get_all())
            result = getattr(module, method)()
            commands = [command_record(cmd, module._core.module_id, slot)
                        for cmd in engine.commands.get_all()[start:]]
            if not commands or any(cmd['status'] != 'succeeded' for cmd in commands):
                raise RuntimeError(f'No successful virtual command for {method}')
            read = getattr(module, attribute)
            state = {attribute: read_engine(engine.modules, attribute, module._core.module_id)}
            public = {attribute: read() if callable(read) else read}
            cases.append(dict(model=model, slot=slot, method=method, commands=commands,
                              result=result, state=state, publicState=public, error=None))
    # A staging slot cannot host a standalone temperature module. Rejection
    # happens during PAPI argument validation, before the engine sees a command.
    start = len(engine.commands.get_all())
    model, slot = 'temperatureModuleV2', 'C4'
    try:
        protocol.load_module(model, slot)
    except ValueError as error:
        if len(engine.commands.get_all()) != start:
            raise RuntimeError('Invalid slot reached the command queue') from error
        rejected = dict(model=model, slot=slot, method='load_module', commands=[],
                        error=type(error).__name__)
    else:
        raise RuntimeError('Expected the staging slot load to be rejected')
    return dict(robotSoftware=VERSION, commit=COMMIT, apiLevel=LEVEL,
                cases=cases, rejected=[rejected])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='compare without writing')
    mode.add_argument('--accept', metavar='SHA256', help='replace the fixture with this reviewed capture')
    suite = parser.add_mutually_exclusive_group()
    suite.add_argument('--controls', action='store_true', help='check fixed lighting and timer calls')
    suite.add_argument('--analyses', action='store_true', help='analyze the bundled empty-device test cases')
    args = parser.parse_args()
    output = OUTPUT
    if args.controls or args.analyses:
        output = OUTPUT.with_name('controls.json' if args.controls else 'analyses.json')
    select_python()
    check_install()
    with tempfile.TemporaryDirectory(prefix='flex-virtual-') as config:
        os.environ['OT_API_CONFIG_DIR'] = config
        if args.analyses:
            module = runpy.run_path(str(HERE / 'analyses.py'))
            trace = module['capture'](VERSION, COMMIT)
        else:
            from opentrons import simulate
            try:
                if args.controls:
                    module = runpy.run_path(str(HERE / 'controls.py'))
                    if (module['COMMIT'], module['SOFTWARE'], module['LEVEL']) != (COMMIT, VERSION, LEVEL):
                        raise SystemExit('Control fixture source mismatch')
                    trace = module['capture'](simulate)
                else:
                    trace = capture(simulate)
            finally:
                simulate._clear_live_protocol_engine_contexts()
    data = json.dumps(trace, indent=2, allow_nan=False) + '\n'
    if args.check:
        previous = output.read_text(encoding='utf-8')
        if data != previous:
            print(''.join(difflib.unified_diff(previous.splitlines(True), data.splitlines(True),
                                               fromfile='committed', tofile='captured')))
            raise SystemExit('Reference changed')
    else:
        digest = hashlib.sha256(data.encode()).hexdigest()
        if args.accept:
            if args.accept != digest:
                raise SystemExit('Capture does not match the reviewed digest')
            target = output
        else:
            cache = Path(os.environ.get('FLEX_UPSTREAM_CACHE', REPO / '.cache/upstream'))
            target = cache / 'reference' / VERSION / output.name
            print('Review', target, 'before promoting with --accept', digest)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(data, encoding='utf-8', newline='\n')
    if args.analyses:
        verdicts = [case['analysis']['result'] for case in trace['cases']]
        print(f"Official {VERSION} Flex analyzer, {len(verdicts)} cases, "
              f"{verdicts.count('ok')} successful, {verdicts.count('not-ok')} rejected, "
              f"{verdicts.count('parameter-value-required')} missing parameter")
    else:
        print(f"Official {VERSION} Flex virtual engine, API {LEVEL}, {output.name}, "
              f"{len(trace['cases'])} cases and {len(trace.get('rejected', []))} rejection checked")


if __name__ == '__main__':
    main()
