"""Fast package preflight before downloading the desktop runtimes."""
import shutil
import sys
import msi
from tempfile import TemporaryDirectory
from pathlib import Path
from distribution import ROOT, write_docs, check_docs
from msi import manifest, EXE, VERSION

with TemporaryDirectory() as folder:
    app = Path(folder)
    for name in (EXE, 'resources/python/python.exe', 'resources/app/web/index.html',
                 'Flex-LICENSE.txt', 'Flex-Models.txt', 'LICENSE'):
        file = app / name
        file.parent.mkdir(exist_ok=True, parents=True)
        file.touch()
    shutil.copyfile(ROOT/'package.json', app/'resources/app/package.json')
    shutil.copytree(ROOT/'public/licenses', app/'resources/app/web/licenses')
    write_docs(app, VERSION+'-preview.1', 'main')
    for chinese in (False,True):
        tree = manifest(app, Path('app'), chinese)
        assert tree.find('.//CustomAction[@Id="OpenFlex"]').get('FileRef')
        guard = tree.find('.//UI/EmbeddedUI')
        assert guard.get('SourceFile') == 'FlexGuard.dll'
        assert not any(guard.get('Ignore'+message) for message in ('Warning','Error','Progress'))
        preflight = tree.find('.//InstallExecuteSequence/Custom[@Action="CheckPrevious"]')
        assert preflight.get('Before') == 'InstallInitialize'
        assert preflight.get('Condition') == 'WIX_UPGRADE_DETECTED AND NOT Installed'
        assert tree.find('.//Property[@Id="FLEXPREVIOUS"]').get('Secure') == 'yes'
        assert tree.find('.//MajorUpgrade').get('Schedule') == 'afterInstallInitialize'
        assert tree.find('.//Property[@Id="DISABLEROLLBACK"]') is None
        level = int(tree.find('.//Property[@Id="INSTALLLEVEL"]').get('Value'))
        shortcut = tree.find('.//Feature[@Id="DesktopShortcut"]')
        assert 0 < int(shortcut.get('Level')) <= level
        assert shortcut.get('AllowAbsent') != 'no'
    if len(sys.argv) == 3 and sys.argv[1] == '--probe':
        # Small package with the same wizard for early Windows UI testing.
        # Never put this test-only package in the distribution directory.
        msi.DIST = Path(sys.argv[2]).resolve()
        msi.DIST.mkdir(exist_ok=False)
        msi.build(app, 'wix', chinese=True)
    (app/'README.md').write_text('[wrong license](LICENSE)', encoding='utf-8')
    try:
        check_docs(app)
    except ValueError:
        pass
    else:
        raise AssertionError('Must not point at the Electron license')
    print('Distribution links and both MSI source trees passed')
