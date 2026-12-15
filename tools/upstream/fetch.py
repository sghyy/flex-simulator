"""Fetch pinned public source snapshots. No project files are written."""
import hashlib
import json
import os
import re
import shutil
import tarfile
import tempfile
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
CACHE = Path(os.environ.get('FLEX_UPSTREAM_CACHE', REPO / '.cache' / 'upstream')).resolve()
PINS = {
    "10.1.0": "cb3227a0901b52ef7c737ffb530ec492110332c5",
    "9.0.0": "44b37a2f91520bf2e7245c70bf799d46c8c2d9a5",
}
DEFAULT = "10.1.0"


def download(url, dest):
    if dest.exists():
        return
    partial = dest.with_suffix(dest.suffix + '.part')
    with urllib.request.urlopen(url, timeout=180) as source, partial.open('wb') as target:
        shutil.copyfileobj(source, target)
    partial.replace(dest)


def blob(raw):
    return hashlib.sha1(b'blob %d\0' % len(raw) + raw).hexdigest()


def tree(version):
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('Expected software version such as 10.1.0')
    file = CACHE / f'tree-{version}.json'
    data = json.loads(file.read_bytes())
    if data['truncated'] or data['sha'] != PINS.get(version, data['sha']) or not re.fullmatch('[0-9a-f]{40}', data['sha']):
        raise ValueError(f'Tree mismatch for {version}')
    return data


def sources(t):
    return {x['path']: x['sha'] for x in t['tree'] if x['type'] == 'blob'
            and x['mode'] != '120000' and (x['path'].split('/')[0] in
            {'api', 'shared-data', 'hardware', 'performance-metrics', 'LICENSE', 'NOTICE'}
            or x['path'].startswith(('app/src/', 'components/src/', 'robot-server/robot_server/'))
            and x['path'].endswith(('.ts', '.tsx', '.json', '.py')))}


def fetch(version):
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('Invalid version')
    CACHE.mkdir(parents=True, exist_ok=True)
    download(f'https://api.github.com/repos/Opentrons/opentrons/git/trees/v{version}?recursive=1',
             CACHE / f'tree-{version}.json')
    t = tree(version)
    sha = t['sha']
    expected = sources(t)
    root = CACHE / version
    if root.exists():
        verify(version)
        return root
    archive = CACHE / f'v{version}.tar.gz'
    download(f'https://codeload.github.com/Opentrons/opentrons/tar.gz/{sha}', archive)
    with tempfile.TemporaryDirectory(dir=CACHE) as temp:
        dest = Path(temp) / 'source'
        with tarfile.open(archive, 'r|gz') as tar:
            for entry in tar:
                name = entry.name.partition('/')[2]
                if not entry.isfile() or name not in expected:
                    continue
                if '..' in name.split('/') or '\\' in name or ':' in name:
                    raise ValueError(name)
                raw = tar.extractfile(entry).read()
                if blob(raw) != expected.pop(name):
                    raise ValueError(f'Blob mismatch: {name}')
                path = dest / name
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes(raw)
        if expected:
            raise ValueError(f'Missing sources: {list(expected)[:5]}')
        dest.rename(root)
    return root


def verify(version):
    t = tree(version)
    root = CACHE / version
    expected = sources(t)
    if not root.is_dir() or root.resolve() != CACHE.resolve() / version:
        raise ValueError(f'Missing or linked source root: {root}')
    for name in expected:
        if set(name.split('/')) & {'', '.', '..'} or '\\' in name or ':' in name:
            raise ValueError(f'Invalid source name: {name}')
    found = set()
    for directory, folders, files in os.walk(root):
        for name in folders + files:
            p = Path(directory) / name
            if p.is_symlink() or (name in folders and not p.resolve().is_relative_to(root.resolve())):
                raise ValueError(f'Linked reference: {p}')
        found.update((Path(directory) / name).relative_to(root).as_posix() for name in files)
    unexpected = {n for n in found - expected.keys() if n.lower().endswith(('.py', '.json', '.ts', '.tsx'))}
    if unexpected or expected.keys() - found:
        raise ValueError(f'Unexpected/missing reference: {sorted(unexpected | (expected.keys() - found))[:5]}')
    for name, sha in expected.items():
        if blob((root / name).read_bytes()) != sha:
            raise ValueError('Modified reference: ' + name)
    return t


if __name__ == '__main__':
    import sys
    print(fetch(sys.argv[1]))
