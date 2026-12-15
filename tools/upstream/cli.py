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


def diff(before, after):
    locks = [extract(v) for v in (before, after)]
    result = index['diff'](candidate(before), candidate(after))
    result.update(versions=[before, after], commits=[v['commit'] for v in locks],
                  sources=changes(*locks))
    result['review'] = {
        'behavior': ['api', 'core', 'commands', 'state', 'execution', 'mechanics'],
        'geometry': ['hardware', 'sharedPython'], 'navigation': ['display', 'server'],
        'pending': 'No new API or command is enabled by extraction.'}
    dest = CACHE / 'reports' / f'{before}-to-{after}.json'
    emit(dest, result)
    print('API levels:', result['api']['max'], 'new objects:', result['api']['classes']['added'])
    print('New commands:', result['commands']['requests']['added'])
    print('Review:', dest)


def validate(path):
    runpy.run_path(str(HERE / 'transform/hardware.py'))['validate'](path)
    subprocess.run(['node', str(HERE / 'validate.mjs'), str(path)], check=True, cwd=REPO)


def files(path):
    for name in ['upstream.lock.json','definitions/hardware.json','assembly/fixtures.json','kinematics/anchors.json']:
        yield Path(name)
    for rel in sorted((path / 'compatibility').rglob('*.json')):
        yield rel.relative_to(path)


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
