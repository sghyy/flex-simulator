"""Check desktop version metadata before building, then test the delivered ZIP."""
import argparse
import json
import os
from pathlib import Path
import re
import zipfile

from package import DIST, ROOT, VERSION, digest


def check_version(version, ref):
    if not re.fullmatch(r'(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}', version):
        raise ValueError('Use a three-part package version')
    if ref.startswith('refs/tags/'):
        pattern = 'refs/tags/desktop-v' + re.escape(version) + r'(?:-preview\.[1-9][0-9]*)?'
        if not re.fullmatch(pattern, ref):
            raise ValueError(f'Tag {ref} does not match desktop-v{version}')
    lock = json.loads((ROOT / 'package-lock.json').read_bytes())
    if lock['version'] != version or lock['packages']['']['version'] != version:
        raise ValueError('Update package-lock.json to match package.json')
    if f'v{version}' not in (ROOT / 'index.html').read_text(encoding='utf-8').split():
        raise ValueError('Update the launcher version in index.html')


def extract(folder, destination):
    name = f'Flex-Simulator-{VERSION}-windows-x64'
    archive = folder / (name + '.zip')
    checksum = folder / (archive.name + '.sha256')
    if checksum.read_text().strip() != f'{digest(archive)}  {archive.name}':
        raise ValueError('Archive hash or name does not match the checksum')
    destination.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(archive) as package:
        package.extractall(destination)
    app = destination / name
    for asset in ['Flex Simulator.exe', 'resources/python/python.exe', 'resources/app/web/index.html']:
        if not (app / asset).is_file():
            raise ValueError(f'Incomplete portable app, missing {asset}')
    if json.loads((app / 'resources/app/package.json').read_bytes())['version'] != VERSION:
        raise ValueError('Packaged application version mismatch')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--extract', action='store_true')
    args = parser.parse_args()
    check_version(VERSION, os.environ.get('GITHUB_REF', ''))
    if args.extract:
        extract(DIST, Path(os.environ['RUNNER_TEMP']) / 'portable')
    elif 'GITHUB_OUTPUT' in os.environ:
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
            print(f'version={VERSION}', file=output)
