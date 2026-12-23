"""Build an unpack-and-run x64 app. Run after the desktop Vite build."""
import argparse
from distribution import write_docs
from hashlib import sha256
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
import urllib.request
import zipfile

SHELL = Path(__file__).resolve().parent
ROOT = SHELL.parent
DIST = SHELL / 'dist'
VERSION = json.loads((ROOT / 'package.json').read_text())['version']
PORTABLE = f'Flex-{VERSION}-win64'
ELECTRON = '45.8.2'
# Interpreter archives pinned by Opentrons v10.1.0 app-shell/scripts/python-install.js
TARGETS = {
    'windows': ('win32', 'win_amd64', 'pc-windows-msvc',
                '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3',
                'e9a580c6b351dc2dcd01637fbf5ea3a2a0822d3e640104ae09f62f132f744a32'),
    'linux': ('linux', 'manylinux2014_x86_64', 'unknown-linux-gnu',
              'fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3',
              '0c4fea94c5ab7d0c3cc34fced0449310c01cb063de6018413984bf7283afe479'),
}


def digest(path):
    h = sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def fetch(cache, name, url, expected):
    path = cache / name
    if not path.is_file() or digest(path) != expected:
        print('Downloading', name, flush=True)
        with urllib.request.urlopen(url, timeout=120) as response, path.open('wb') as f:
            shutil.copyfileobj(response, f)
        if digest(path) != expected:
            raise ValueError(f'Checksum mismatch for {name}')
    return path


def portable_zip(app):
    """Keep both Explorer's default extraction folder and the internal root short."""
    archive = app.parent / (PORTABLE + '.zip')
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as package:
        for path in sorted(app.rglob('*')):
            package.write(path, Path('Flex') / path.relative_to(app))
    return archive


def checksum(out):
    out.with_name(out.name + '.sha256').write_text(f'{digest(out)}  {out.name}\n', encoding='ascii', newline='\n')
    print(out, out.stat().st_size, 'bytes')


def repackage(archive, expected):
    """Reuse a verified legacy release without rebuilding its payload."""
    name = f'Flex-Simulator-{VERSION}-windows-x64'
    if archive.name != name + '.zip' or digest(archive) != expected:
        raise ValueError('Original release name or SHA-256 mismatch')
    app = DIST / name
    if app.exists():
        raise FileExistsError(app)
    with zipfile.ZipFile(archive) as package:
        for entry in package.namelist():
            if not entry.startswith(name + '/') or '..' in entry.split('/') or ':' in entry or '\\' in entry:
                raise ValueError('Unexpected source path')
        package.extractall(DIST)
    checksum(portable_zip(app))


def build(target, cache, unpacked):
    cache.mkdir(parents=True, exist_ok=True)
    platform, wheels, triple, electron_hash, python_hash = TARGETS[target]
    windows = target == 'windows'
    name = f'Flex-Simulator-{VERSION}-{target}-x64'
    app = DIST / name
    web = DIST / 'web'
    if not (web / 'index.html').is_file() or (web / 'sw.js').exists():
        raise ValueError('Expected the desktop build in app-shell/dist/web')
    archive = f'electron-v{ELECTRON}-{platform}-x64.zip'
    electron = fetch(cache, archive,
                     f'https://github.com/electron/electron/releases/download/v{ELECTRON}/{archive}', electron_hash)
    python = fetch(cache, f'x86_64-{triple}.tar.gz',
                   'https://github.com/astral-sh/python-build-standalone/releases/download/20251202/'
                   f'cpython-3.12.12%2B20251202-x86_64-{triple}-install_only_stripped.tar.gz', python_hash)
    with TemporaryDirectory(dir=DIST) as temp:
        stage = Path(temp)
        with zipfile.ZipFile(electron) as package:
            package.extractall(stage)
            if not windows:
                for entry in package.infolist():
                    if entry.external_attr >> 16 & 0o111:
                        (stage / entry.filename).chmod(0o755)
        (stage / ('electron.exe' if windows else 'electron')).rename(
            stage / ('Flex Simulator.exe' if windows else 'flex-simulator'))
        resources = stage / 'resources'
        (resources / 'default_app.asar').unlink(missing_ok=True)
        with tarfile.open(python) as package:
            package.extractall(resources, filter='data')
        lib = 'Lib' if windows else 'lib/python3.12'
        packages = resources / 'python' / lib / 'site-packages'
        subprocess.run([sys.executable, '-m', 'pip', 'install', '--disable-pip-version-check',
                        '--no-deps', '--no-compile', '--only-binary=:all:', '--require-hashes',
                        '--platform', wheels, '--implementation', 'cp', '--python-version', '3.12',
                        '--abi', 'cp312', '--target', str(packages),
                        '-r', str(SHELL / f'requirements-{target}.txt')], check=True)
        app_dir = resources / 'app'
        shutil.copytree(web, app_dir / 'web')
        for file in ['main.cjs', 'preload.cjs', 'analysis.cjs', 'updates.cjs', 'definitions.cjs', 'validate_definitions.py']:
            shutil.copyfile(SHELL / file, app_dir / file)
        # Installer versions are numeric. Preserve preview identity for the update UI.
        tag = os.environ.get('GITHUB_REF', '')
        preview = re.fullmatch(r'refs/tags/desktop-v' + re.escape(VERSION) + r'(-preview\.[1-9][0-9]*)', tag)
        release = VERSION if tag == 'refs/tags/desktop-v' + VERSION else VERSION + '-preview.1'
        if preview:
            release = VERSION + preview[1]
        (app_dir / 'package.json').write_text(json.dumps(dict(
            name='flex-simulator', productName='Flex Simulator', version=VERSION, release=release, license='MIT', main='main.cjs')))
        # Electron ships its own LICENSE. Preserve that file under its upstream name.
        shutil.copyfile(ROOT / 'LICENSE', stage / 'Flex-LICENSE.txt')
        shutil.copyfile(ROOT / 'public/licenses/Flex-Models.txt', stage / 'Flex-Models.txt')
        revision = os.environ.get('GITHUB_SHA', 'main')
        if not re.fullmatch(r'[a-f0-9]{40}|main', revision):
            raise ValueError('Invalid source revision')
        write_docs(stage, release, revision)
        if windows:
            subprocess.run(['node', str(SHELL / 'brand/windows.mjs'), str(stage / 'Flex Simulator.exe'),
                            VERSION, release], check=True)
        if app.exists():
            shutil.rmtree(app)
        stage.rename(app)
    if not unpacked:
        if windows:
            out = portable_zip(app)
        else:
            out = DIST / (name + '.tar.gz')
            with tarfile.open(out, 'w:gz', compresslevel=3) as tar:
                tar.add(app, arcname=name)
        checksum(out)
    print('Application:', app)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--target', choices=TARGETS, default='windows')
    parser.add_argument('--cache', type=Path, default=SHELL / '.cache')
    parser.add_argument('--unpacked', action='store_true')
    parser.add_argument('--repackage', nargs=2, metavar=('ZIP', 'SHA256'))
    args = parser.parse_args()
    if args.repackage:
        repackage(Path(args.repackage[0]), args.repackage[1])
    else:
        build(args.target, args.cache, args.unpacked)
