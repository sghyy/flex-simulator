"""Fast package preflight before downloading the desktop runtimes."""
import shutil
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
        assert tree.find('.//CustomAction').get('FileRef')
    (app/'README.md').write_text('[wrong license](LICENSE)', encoding='utf-8')
    try:
        check_docs(app)
    except ValueError:
        pass
    else:
        raise AssertionError('Must not point at the Electron license')
    print('Distribution links and both MSI source trees passed')
