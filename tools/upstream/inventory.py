"""Index source inputs independently from the simulator's supported operations."""
from collections import Counter
from pathlib import Path
from hashlib import sha256
import json
import re
from fetch import CACHE, DEFAULT, PINS, sources, verify

# Reviewed selected file names and Git blob IDs. A tree manifest is cached
# separately from its tarball, so checking its "sha" field alone is insufficient.
INPUTS = {
    '10.1.0': '5ad830356e077f906844f7293cb26840589686a170bd1ac685b7626abd0afe0a',
    '9.0.0': 'ff9fd299713baa8f2c3366a6180e90268540a50f9087376d48741eeb5d19cf79',
}


def emit(path, value):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_bytes((json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + '\n').encode())


def layer(name):
    if name.endswith(('LICENSE', 'NOTICE', 'pyproject.toml', 'uv.lock')):
        return 'dependency'
    if name.startswith('shared-data/'):
        category = name.split('/')[1]
        if category in ('liquid', 'liquid-class', 'labware'):
            return 'deferred'
        if category in ('robot', 'deck', 'module', 'pipette', 'gripper', 'peripheral'):
            return 'hardware'
        if category in ('command', 'commandAnnotation', 'protocol', 'errors'):
            return 'contracts'
        if name.startswith('shared-data/python/'):
            return 'sharedPython'
    if name.startswith('api/src/opentrons/'):
        path = name[len('api/src/opentrons/'):]
        for prefix, kind in [
            ('protocol_api/core/', 'core'), ('protocol_api/', 'api'),
            ('protocol_engine/commands/', 'commands'), ('protocol_engine/state/', 'state'),
            ('protocol_engine/', 'execution'), ('protocols/', 'protocols'),
            ('hardware_control/', 'mechanics'), ('config/', 'mechanics'),
            ('simulate.py', 'reference'), ('execute.py', 'reference'), ('types.py', 'api')
        ]:
            if path.startswith(prefix):
                return kind
    if name.startswith('robot-server/robot_server/') and re.search('/(modules|instruments|deck_configuration|commands|maintenance_runs)/', name):
        return 'server'
    if name.startswith(('app/src/pages/ODD/', 'app/src/organisms/', 'app/src/assets/localization/')) and re.search(
        'DeckConfiguration|InstrumentDetail|InstrumentsDashboard|RobotSettingsDashboard|ModuleCard|ModuleWizardFlows|PipetteWizardFlows|GripperWizardFlows|deck_configuration|instrument_wizard|pipette_wizard|gripper_wizard', name):
        return 'display'
    return None


def inventory(version, out):
    t = verify(version)
    manifest = sha256(json.dumps(sources(t), sort_keys=True).encode()).hexdigest()
    if version in PINS and INPUTS.get(version) != manifest:
        raise ValueError(f'Unreviewed input tree for {version}')
    counts = Counter()
    inputs = {}
    root = CACHE / version
    for obj in t['tree']:
        name = obj['path']
        kind = layer(name)
        if obj['type'] != 'blob' or not kind:
            continue
        file = root / name
        if not file.is_file():
            continue
        counts[kind] += 1
        inputs[name] = [kind, obj['sha'], sha256(file.read_bytes()).hexdigest()]
    lock = dict(repository='https://github.com/Opentrons/opentrons', version=version, commit=t['sha'],
                pinned=PINS.get(version) == t['sha'], contract=2, treeEntries=len(t['tree']),
                layers=counts, columns=['layer','gitBlob','sha256'], inputs=inputs)
    emit(out / 'upstream.lock.json', lock)
    print(version, dict(sorted(counts.items())))
    return lock


def changes(old, new):
    a, b = old['inputs'], new['inputs']
    result = {}
    for name in sorted(a.keys() | b.keys()):
        if a.get(name) == b.get(name):
            continue
        group = (b.get(name) or a[name])[0]
        kind = 'added' if name not in a else 'removed' if name not in b else 'modified'
        result.setdefault(group, {}).setdefault(kind, []).append(name)
    return result


if __name__ == '__main__':
    import sys
    v = sys.argv[1] if len(sys.argv) > 1 else DEFAULT
    emit_dir = CACHE / 'candidate' / v
    inventory(v, emit_dir)
