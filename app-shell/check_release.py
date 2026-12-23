"""Check desktop version metadata before building, then test the delivered ZIP."""
import argparse
import json
import os
from pathlib import Path
import re
import zipfile

from distribution import check_docs
from package import DIST, PORTABLE, ROOT, VERSION, digest


def check_compatibility():
    desktop = json.loads((ROOT / 'app-shell/compatibility.json').read_bytes())
    upstream = json.loads((ROOT / 'data/upstream.lock.json').read_bytes())
    replay = json.loads((ROOT / 'data/compatibility/replay.json').read_bytes())
    if desktop['opentrons'] != upstream['version'] or any(
        replay[key] != upstream[key] for key in ('version', 'commit')
    ):
        raise ValueError('Review analyzer, robot and replay baselines together')
    for target in ('linux', 'windows'):
        requirements = (ROOT / f'app-shell/requirements-{target}.txt').read_text(encoding='utf-8')
        for name in ('opentrons', 'opentrons-shared-data'):
            versions = re.findall(r'^' + name + r'==([^ ]+) --hash=sha256:[a-f0-9]{64}$', requirements, re.M)
            if versions != [desktop['opentrons']]:
                raise ValueError(f'Check {name} pin and hash for {target}')
    for file in ('README.md', 'src/app/pythonGuide.ts'):
        if f"opentrons=={desktop['opentrons']}" not in (ROOT / file).read_text(encoding='utf-8'):
            raise ValueError(f'Check the analyzer version in {file}')
    if 'API Level ' + desktop['maxApiLevel'] not in (ROOT / 'README.md').read_text(encoding='utf-8'):
        raise ValueError('Check API level in README.md')


def check_version(version, ref):
    check_compatibility()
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

    for name, label in [('README.md', f'Source version **{version}**'),
                        ('README.md', f'源码版本 **{version}**'),
                        ('docs/guide.zh-CN.md', f'**{version}**'),
                        ('docs/code-signing.md', f'Windows {version}'),
                        ('app-shell/README.md', f'Updates and local attachments ({version})'),
                        ('CHANGELOG.md', f'## {version}\n')]:
        if label not in (ROOT / name).read_text(encoding='utf-8'):
            raise ValueError(f'Update {name} to match {version}')


def check_paths(package, stem):
    # Reserve 50 UTF-16 units for the download directory, including its separator.
    # Classic Win32 paths must stay below 260 for files and 248 for directories.
    longest = 0
    for entry in package.infolist():
        path = entry.filename.rstrip('/')
        if not path.startswith('Flex/') or '..' in path.split('/') or '\\' in path or ':' in path:
            raise ValueError(f'Unexpected portable path: {path}')
        length = 50 + len((stem + '/' + path).encode('utf-16-le')) // 2
        if length >= (248 if entry.is_dir() else 260):
            raise ValueError(f'Path too long for Windows extraction ({length}): {path}')
        longest = max(longest, length)
    print(f'Longest Windows path with 50-unit download prefix: {longest}')


def extract(folder, destination):
    archive = folder / (PORTABLE + '.zip')
    checksum = folder / (archive.name + '.sha256')
    if checksum.read_text().strip() != f'{digest(archive)}  {archive.name}':
        raise ValueError('Archive hash or name does not match the checksum')
    destination.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(archive) as package:
        check_paths(package, archive.stem)
        package.extractall(destination)
    app = destination / 'Flex'
    if not os.environ.get('LEGACY_REPACK'):
        check_docs(app)
    for asset in ['Flex Simulator.exe', 'resources/python/python.exe', 'resources/app/web/index.html']:
        if not (app / asset).is_file():
            raise ValueError(f'Incomplete portable app, missing {asset}')
    for file, source in [('Flex-LICENSE.txt', 'LICENSE'), ('Flex-Models.txt', 'public/licenses/Flex-Models.txt')]:
        if (app / file).read_bytes() != (ROOT / source).read_bytes():
            raise ValueError(f'License mismatch for {file}')
    if json.loads((app / 'resources/app/package.json').read_bytes())['version'] != VERSION:
        raise ValueError('Packaged application version mismatch')


def check_registration(installed):
    """Ask Windows Installer directly, independent of the registry view."""
    import ctypes
    from msi import PRODUCT, UPGRADE

    installer = ctypes.WinDLL('msi.dll')
    code = ctypes.create_unicode_buffer(39)
    products = []
    while True:
        status = installer.MsiEnumRelatedProductsW('{' + str(UPGRADE).upper() + '}', 0, len(products), code)
        if status == 259:  # ERROR_NO_MORE_ITEMS
            break
        if status:
            raise ctypes.WinError(status)
        products.append(code.value)
    print('Related MSI products:', products)
    if len(products) != int(installed):
        raise ValueError(f'Expected {int(installed)} registered products')
    if installed:
        for key, expected in [('ProductName', PRODUCT), ('VersionString', VERSION)]:
            value = ctypes.create_unicode_buffer(256)
            length = ctypes.c_uint(len(value))
            status = installer.MsiGetProductInfoW(products[0], key, value, ctypes.byref(length))
            if status:
                raise ctypes.WinError(status)
            if value.value != expected:
                raise ValueError(f'Expected {key}={expected}, got {value.value}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--extract', action='store_true')
    parser.add_argument('--installed', type=Path)
    parser.add_argument('--registration', choices=['installed', 'absent'])
    args = parser.parse_args()
    check_version(VERSION, os.environ.get('GITHUB_REF', ''))
    if args.extract:
        extract(DIST, Path(os.environ['RUNNER_TEMP']) / 'portable')
    elif args.registration:
        check_registration(args.registration == 'installed')
    elif args.installed:
        reference = DIST / f'Flex-Simulator-{VERSION}-windows-x64'
        def inventory(root):
            return {p.relative_to(root) for p in root.rglob('*') if p.is_file()}
        files = inventory(reference)
        actual = inventory(args.installed)
        if not files or files != actual:
            raise ValueError(f'Installed file list mismatch: {list(files ^ actual)[:10]}')
        for name in files:
            if digest(reference / name) != digest(args.installed / name):
                raise ValueError(f'Installed file mismatch: {name}')
        print(f'Verified {len(files)} installed files')
    elif 'GITHUB_OUTPUT' in os.environ:
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
            print(f'version={VERSION}', file=output)
