"""Offline after fetch. Candidate generation never edits source inputs or app files."""
import argparse
import hashlib
import json
import runpy
import shutil
import subprocess
import tempfile
from pathlib import Path

from fetch import CACHE, DEFAULT, PINS, REPO, fetch
from inventory import changes, emit, inventory

HERE = Path(__file__).parent.resolve()
DATA = REPO / 'data'
index = runpy.run_path(str(HERE / 'extract/index.py'))


def candidate(version):
    return CACHE / 'candidate' / version


def read(file):
    return json.loads(file.read_bytes())


def extract(version):
    out = candidate(version)
    lock = inventory(version, out)
    print('API', index['extract'](CACHE / version, out))
    if version == DEFAULT:
        runpy.run_path(str(HERE / 'transform/hardware.py'))['transform'](CACHE / version, out)
    return lock


def hardware_impact(before, after, delta):
    """Report data paths to review. Geometry flags never imply a need to remake an asset."""
    rows = []
    for kind, names in sorted(delta.items()):
        for name in names:
            if '/definitions/' not in name or not name.endswith('.json'):
                continue
            old = read(CACHE / before / name) if kind != 'added' else {}
            new = read(CACHE / after / name) if kind != 'removed' else {}
            keys = (sorted(k for k in old.keys() | new.keys() if k not in old or k not in new or old[k] != new[k])
                    if isinstance(old, dict) and isinstance(new, dict) else ['*'])
            if not keys:
                continue
            if '/liquid/' in name:
                review = ['deferred']
            elif '/deck/' in name:
                review = ['assembly', 'slots', 'motion']
            elif '/general/' in name:
                review = ['hardwareRevision']
            else:
                review = ['hardwareRevision', 'geometry', 'model', 'motion']
            rows.append(dict(source=name, change=kind, fields=keys, review=review))
    return rows


def diff(before, after):
    locks = [extract(v) for v in (before, after)]
    result = index['diff'](candidate(before), candidate(after))
    result.update(versions=[before, after], commits=[v['commit'] for v in locks],
                  sources=changes(*locks))
    result['hardware'] = hardware_impact(before, after, result['sources'].get('hardware', {}))
    result['review'] = {
        'newApiNeedsImplementation': result['api']['members']['added'],
        'newCommandsNeedImplementation': result['commands']['requests']['added'],
        'unchangedSignaturesReview': result['api']['implementationOnly'],
        'unchangedRequestsReview': result['commands']['implementationOnly'],
        'behavior': ['api', 'core', 'commands', 'state', 'execution', 'mechanics'],
        'geometry': ['hardware', 'sharedPython'], 'navigation': ['display', 'server'],
        'pending': 'No new API or command is enabled by extraction.'}
    dest = CACHE / 'reports' / f'{before}-to-{after}.json'
    emit(dest, result)
    print('API levels:', result['api']['max'], 'new objects:', result['api']['classes']['added'])
    print('New commands:', result['commands']['requests']['added'])
    print('Review:', dest)


def validate(path):
    files(path)  # Reject partial or stale sets before reading the first artifact.
    runpy.run_path(str(HERE / 'transform/hardware.py'))['validate'](path)
    subprocess.run(['node', str(HERE / 'validate.mjs'), str(path)], check=True, cwd=REPO)


def files(path):
    base = ['upstream.lock.json', 'definitions/hardware.json', 'assembly/fixtures.json',
            'kinematics/anchors.json']
    indexes = ['api/index.json', 'commands/constraints.json', 'commands/index.json',
               'mappings/index.json']
    generated = path / 'compatibility'
    actual = {f.relative_to(generated).as_posix() for f in generated.rglob('*.json')}
    if actual != set(indexes):
        raise ValueError(f'Unexpected or missing indexes: {actual ^ set(indexes)}')
    expected = [Path(name) for name in base] + [Path('compatibility', name) for name in indexes]
    for rel in expected:
        file = path / rel
        if not file.is_file() or file.resolve() != path.resolve() / rel:
            raise ValueError(f'Missing or linked artifact: {rel}')
    return expected


def digest(path):
    h = hashlib.sha256()
    for rel in files(path):
        h.update(rel.as_posix().encode() + b'\0')
        h.update(hashlib.sha256((path / rel).read_bytes()).digest())
    return h.hexdigest()


def promote(out, reviewed):
    # Take a private copy so a concurrent extraction cannot swap reviewed bytes.
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        staged = Path(tmp) / 'staged'
        for rel in files(out):
            (staged / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(out / rel, staged / rel)
        validate(staged)
        if digest(staged) != reviewed:
            raise ValueError('Review digest does not match the candidate')
        originals = {}
        try:
            for rel in files(staged):
                dest = DATA / rel
                if dest.resolve() != DATA.resolve() / rel:
                    raise ValueError(f'Linked output: {rel}')
                dest.parent.mkdir(parents=True, exist_ok=True)
                originals[dest] = dest.read_bytes() if dest.exists() else None
                dest.write_bytes((staged / rel).read_bytes())
            validate(DATA)
        except BaseException:
            for file, value in originals.items():
                if value is None:
                    file.unlink(missing_ok=True)
                else:
                    file.write_bytes(value)
            raise


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('action', choices=('fetch','inventory','extract','diff','validate','build'))
    p.add_argument('--version', default=DEFAULT)
    p.add_argument('--from', dest='before', default='9.0.0')
    p.add_argument('--accept', metavar='SHA256', help='promote this exact reviewed build')
    args = p.parse_args()
    action, v = args.action, args.version
    if action == 'fetch':
        print(fetch(v))
    elif action == 'inventory':
        inventory(v, candidate(v))
    elif action == 'extract':
        extract(v)
    elif action == 'diff':
        diff(args.before, v)
    elif action == 'validate':
        validate(DATA)
    else:
        if v != DEFAULT or v not in PINS:
            p.error('Only the pinned application baseline can be promoted')
        out = candidate(v)
        if args.accept:
            promote(out, args.accept)
        else:
            extract(v)
            validate(out)
            print('Review', out, 'before promoting with --accept', digest(out))


if __name__ == '__main__':
    main()
