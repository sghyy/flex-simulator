"""Build a per-user Windows installer from the verified, unpacked portable app."""
import argparse
import json
from pathlib import Path
from shutil import copytree
import subprocess
from tempfile import TemporaryDirectory
from uuid import UUID, uuid5
import xml.etree.ElementTree as ET

from package import DIST, VERSION, digest

NAME = f'Flex-Simulator-{VERSION}-windows-x64'
PRODUCT = 'Flex Simulator'
UPGRADE = UUID('a8ee9aca-cab9-49fb-9ec7-bbe894a774d8')
EXE = 'Flex Simulator.exe'


def identifier(prefix, path):
    return prefix + uuid5(UPGRADE, path.as_posix().casefold()).hex


def manifest(app, payload):
    major, minor, build = map(int, VERSION.split('.'))
    if not (0 <= major <= 255 and 0 <= minor <= 255 and 0 <= build <= 65535):
        raise ValueError('Version exceeds Windows Installer limits')
    for name in (EXE, 'resources/python/python.exe', 'resources/app/web/index.html',
                 'Flex-LICENSE.txt', 'Flex-Models.txt', 'THIRD_PARTY_NOTICES.md', 'LICENSE'):
        if not (app / name).is_file():
            raise ValueError(f'Missing {name}')
    if json.loads((app / 'resources/app/package.json').read_bytes())['version'] != VERSION:
        raise ValueError('Wrong application version')

    tree = ET.Element('Wix', xmlns='http://wixtoolset.org/schemas/v4/wxs',
                      attrib={'xmlns:ui': 'http://wixtoolset.org/schemas/v4/wxs/ui'})
    package = ET.SubElement(tree, 'Package', Name=PRODUCT, Manufacturer='Flex Simulator contributors',
                            Version=VERSION, UpgradeCode=str(UPGRADE), Scope='perUser',
                            InstallerVersion='500', Language='1033', Compressed='yes')
    ET.SubElement(package, 'MajorUpgrade', AllowSameVersionUpgrades='yes',
                  Schedule='afterInstallInitialize', DowngradeErrorMessage='A newer version is already installed.')
    ET.SubElement(package, 'MediaTemplate', EmbedCab='yes', CompressionLevel='medium',
                  MaximumUncompressedMediaSize='128')
    ET.SubElement(package, 'ui:WixUI', Id='WixUI_FeatureTree')
    ET.SubElement(package, 'WixVariable', Id='WixUILicenseRtf', Value='License.rtf')
    ET.SubElement(package, 'Property', Id='INSTALLLEVEL', Value='1')
    location = ET.SubElement(package, 'Property', Id='INSTALLFOLDER', Secure='yes')
    ET.SubElement(location, 'RegistrySearch', Id='PreviousFolder', Root='HKCU',
                  Key=r'Software\Flex Simulator', Name='InstallPath', Type='raw')
    ET.SubElement(package, 'StandardDirectory', Id='ProgramMenuFolder')
    base = ET.SubElement(package, 'StandardDirectory', Id='LocalAppDataFolder')
    root = ET.SubElement(base, 'Directory', Id='INSTALLFOLDER', Name=PRODUCT)
    feature = ET.SubElement(package, 'Feature', Id='Complete', Title=PRODUCT, Level='1',
                            ConfigurableDirectory='INSTALLFOLDER', AllowAbsent='no', AllowAdvertise='no',
                            Description='Select Browse to choose a short, writable folder for this app.')
    desktop = ET.SubElement(package, 'StandardDirectory', Id='DesktopFolder')
    optional = ET.SubElement(package, 'Feature', Id='DesktopShortcut', Title='Desktop shortcut',
                             Description='Add a shortcut to your desktop.', AllowAdvertise='no', Level='2')
    shortcut = ET.SubElement(desktop, 'Component', Id='DesktopLink', Guid=str(uuid5(UPGRADE, 'desktop')))
    ET.SubElement(shortcut, 'RegistryValue', Root='HKCU', Key=r'Software\Flex Simulator',
                  Name='DesktopLink', Type='integer', Value='1', KeyPath='yes')
    ET.SubElement(shortcut, 'Shortcut', Id='DesktopFlex', Name=PRODUCT,
                  WorkingDirectory='INSTALLFOLDER', Target='[INSTALLFOLDER]' + EXE)
    ET.SubElement(optional, 'ComponentRef', Id='DesktopLink')
    seen = set()

    def include(directory, folder):
        rel = folder.relative_to(app)
        cid = identifier('C', rel)
        # The entire directory is replaced as one unit during a major upgrade.
        component = ET.SubElement(directory, 'Component', Id=cid, Guid=str(uuid5(UPGRADE, cid)))
        ET.SubElement(feature, 'ComponentRef', Id=cid)
        ET.SubElement(component, 'RegistryValue', Root='HKCU', Key=r'Software\Flex Simulator\Components',
                      Name=cid, Type='string', Value=VERSION, KeyPath='yes')
        ET.SubElement(component, 'RemoveFolder', Id=identifier('R', rel), On='uninstall')
        for path in sorted(folder.iterdir(), key=lambda p: p.name.casefold()):
            name = path.relative_to(app)
            key = name.as_posix().casefold()
            if path.is_symlink() or path.is_junction() or key in seen:
                raise ValueError(f'Unsafe or duplicate MSI path: {name}')
            seen.add(key)
            if path.is_dir():
                child = ET.SubElement(directory, 'Directory', Id=identifier('D', name), Name=path.name)
                include(child, path)
            else:
                fid = identifier('F', name)
                ET.SubElement(component, 'File', Id=fid, Source=str(payload / name), Name=path.name)
                if name.as_posix() == EXE:
                    ET.SubElement(component, 'RegistryValue', Root='HKCU', Key=r'Software\Flex Simulator',
                                  Name='InstallPath', Type='string', Value='[INSTALLFOLDER]')
                    ET.SubElement(component, 'Shortcut', Id='LaunchFlex', Directory='ProgramMenuFolder',
                                  Name=PRODUCT, WorkingDirectory='INSTALLFOLDER', Target=f'[#{fid}]')
    include(root, app)
    return ET.ElementTree(tree)


def build(app, wix):
    output = DIST / (NAME + '.msi')
    # WiX's native cabinet writer cannot reliably handle long source paths.
    # Some shared data files are 178 characters below the application root.
    with TemporaryDirectory(prefix='fx') as folder:
        source = Path(folder) / 'Flex.wxs'
        payload = Path(folder) / 'app'
        # Replace the standard dialog's sample license with the actual project terms.
        text = ('Flex Simulator - current user installation\n\n'
                'Select Flex Simulator and click Browse to choose an installation folder. '
                'Use a dedicated, writable folder. The desktop shortcut is optional. '
                'Imported Python files run with your account permissions. Only open trusted files.\n\n'
                'The MIT terms below cover original code and original 3D work. '
                'Third-party materials retain their own terms. See Flex-Models.txt and '
                'THIRD_PARTY_NOTICES.md in the installed folder.\n\n'
                + (app / 'Flex-LICENSE.txt').read_text(encoding='ascii'))
        escaped = text.replace('\\', r'\\').replace('{', r'\{').replace('}', r'\}').replace('\n', r'\par ')
        (Path(folder) / 'License.rtf').write_text(r'{\rtf1\ansi\fs18 ' + escaped + '}', encoding='ascii')
        tree = manifest(app, payload)
        copytree(app, payload)
        tree.write(source, encoding='utf-8', xml_declaration=True)
        subprocess.run([wix, 'build', '-arch', 'x64', '-ext', 'WixToolset.UI.wixext',
                        '-o', str(output), str(source)],
                       cwd=folder, check=True)
    output.with_suffix('.msi.sha256').write_text(f'{digest(output)}  {output.name}\n', encoding='ascii', newline='\n')
    print(output, output.stat().st_size, 'bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--app', type=Path, default=DIST / NAME)
    parser.add_argument('--wix', default='wix')
    args = parser.parse_args()
    build(args.app, args.wix)
