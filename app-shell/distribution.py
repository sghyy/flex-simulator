"""Generate offline reading material without overwriting Electron's LICENSE."""
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r'\]\(([^()\s]+)\)')


def write_docs(stage, release, revision):
    desktop = (ROOT / 'app-shell/README.md').read_text(encoding='utf-8').split('## Build from source')[0]
    (stage / 'Desktop.md').write_text(desktop, encoding='utf-8')
    (stage / 'README.md').write_text(f"""# Flex Simulator {release}

[Start here / 使用说明](Desktop.md) · [Release notes / 版本记录](CHANGELOG.md)
[Privacy / 隐私](Privacy.md) · [Checksums / 校验](Verification.md)

Use only trusted Python files. Scripts run with your permissions.
请仅打开可信的 Python 文件。脚本以你的账户权限执行。

[Project MIT license / 项目许可](Flex-LICENSE.txt) · [Models / 模型](Flex-Models.txt)
[Third-party notices / 第三方许可](THIRD_PARTY_NOTICES.md)

[Source / 源码](https://github.com/sghyy/flex-simulator/tree/{revision})
""", encoding='utf-8')
    for source, target in [('docs/privacy.md','Privacy.md'), ('docs/code-signing.md','Verification.md'),
                           ('CHANGELOG.md','CHANGELOG.md')]:
        content = (ROOT / source).read_text(encoding='utf-8')
        if target == 'Verification.md':
            content = content.replace('](privacy.md)', '](Privacy.md)').replace(
                '](../THIRD_PARTY_NOTICES.md)', '](THIRD_PARTY_NOTICES.md)').replace(
                '](../.github/', f'](https://github.com/sghyy/flex-simulator/blob/{revision}/.github/')
        (stage / target).write_text(content, encoding='utf-8')

    def localize(match):
        url = match[1]
        if urlsplit(url).scheme:
            return match[0]
        if url == 'LICENSE':
            target = 'Flex-LICENSE.txt'
        elif url.startswith('public/licenses/'):
            target = 'resources/app/web/' + url.removeprefix('public/')
        else:
            target = f'https://github.com/sghyy/flex-simulator/tree/{revision}/{url}'
        return '](' + target + ')'

    notices = (ROOT / 'THIRD_PARTY_NOTICES.md').read_text(encoding='utf-8')
    (stage / 'THIRD_PARTY_NOTICES.md').write_text(LINK.sub(localize, notices), encoding='utf-8')
    check_docs(stage)


def check_docs(stage):
    for name in ('README.md','Desktop.md','THIRD_PARTY_NOTICES.md','Privacy.md','Verification.md','CHANGELOG.md'):
        for link in LINK.findall((stage / name).read_text(encoding='utf-8')):
            url = urlsplit(link)
            if url.scheme == 'https' or not url.path:
                continue
            path = (stage / url.path).resolve()
            if not path.is_relative_to(stage.resolve()) or not path.is_file() or path == (stage / 'LICENSE').resolve():
                raise ValueError(f'Invalid package link in {name}: {link}')
