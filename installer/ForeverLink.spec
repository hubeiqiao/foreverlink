# -*- mode: python ; coding: utf-8 -*-
import json
import os
from pathlib import Path
import re
import sys

root = Path(SPECPATH).parent
mac = sys.platform == 'darwin'
store = sys.platform == 'win32' and os.environ.get('FOREVERLINK_STORE') == '1'
companion = root / 'companion'
payload = [(str(path), 'companion') for pattern in ('*.py', '*.lua') for path in companion.glob(pattern)]
payload += [
    (str(companion / 'icons'), 'companion/icons'),
    (str(root / 'addon' / 'ForeverLink'), 'addon/ForeverLink'),
    (str(root / 'data' / 'forever_content.json'), 'data'),
    (str(root / 'data' / 'helper-release.json'), 'data'),
    (str(root / 'examples' / 'forever.config.example.json'), 'examples'),
]

for name in ('site/assets/hero.jpg', 'site/assets/cinzel.woff2', 'site/assets/Cinzel-OFL.txt',
             'site/assets/gkai00mp.ttf', 'site/assets/ARPHICPL.TXT', 'public/icon.png', 'installer/icons/page.png',
             'site/public/logos/doubao.png', 'site/public/logos/kimi.png', 'site/public/logos/qwenwork.png',
             'site/public/logos/workbuddy.svg'):
    asset = root / name
    if asset.is_file():
        payload.append((str(asset), str(Path(name).parent)))
    elif os.environ.get('FOREVERLINK_RELEASE') == '1':
        raise SystemExit(f'A release requires {name}')

if sys.platform == 'win32' and not store and os.environ.get('FOREVERLINK_UPDATE_PUBLIC_KEY'):
    native = Path(os.environ['RUNNER_TEMP']) / 'native-update'
    for name in ('public.key', 'WinSparkle.dll', 'COPYING', 'COPYING.expat'):
        payload.append((str(native / name), 'native-update'))

# The setup window shows what this version changed. The notes of the other versions stay on the website.
own_version = json.loads((root / 'data' / 'helper-release.json').read_text(encoding='utf-8'))['version']
notes = re.search(rf'^## {re.escape(own_version)}\n.*?(?=^## |\Z)', (root / 'docs/RELEASE-NOTES.md').read_text(encoding='utf-8'), re.M | re.S)
if notes:
    section = Path(workpath) / 'RELEASE-NOTES.md'
    section.parent.mkdir(parents=True, exist_ok=True)
    section.write_text(notes[0], encoding='utf-8')
    payload.append((str(section), 'docs'))
elif os.environ.get('FOREVERLINK_RELEASE') == '1':
    raise SystemExit(f'docs/RELEASE-NOTES.md needs "## {own_version}"')

catalog = root / 'data' / 'data-catalog.json'
if catalog.is_file():
    payload.append((str(catalog), 'data'))
elif os.environ.get('FOREVERLINK_RELEASE') == '1':
    raise SystemExit('A release requires data/data-catalog.json')
if not store:  # Windows removes the Store app itself.
    payload.append((str(root / 'installer' / 'ForeverLink-remove.js'), 'installer'))
windows_resources = {}
if sys.platform == 'win32':
    from PyInstaller.utils.win32.versioninfo import (
        FixedFileInfo, StringFileInfo, StringStruct, StringTable, VarFileInfo, VarStruct, VSVersionInfo,
    )

    version = json.loads((root / 'data' / 'helper-release.json').read_text(encoding='utf-8'))['version']
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
        raise ValueError(f'Expected a numeric helper release version (major.minor.patch), got {version!r}')
    file_version = (*map(int, version.split('.')), 0)
    if any(part > 65535 for part in file_version):
        raise ValueError(f'Helper release version exceeds the Windows version resource range: {version}')

    windows_resources = {
        'icon': str(root / 'installer' / 'icons' / 'windows.ico'),
        'version': VSVersionInfo(
            ffi=FixedFileInfo(filevers=file_version, prodvers=file_version),
            kids=[
                StringFileInfo([StringTable('040904B0', [
                    StringStruct('CompanyName', 'ForeverLink'),
                    StringStruct('ProductName', 'ForeverLink'),
                    StringStruct('FileDescription', 'ForeverLink'),
                    StringStruct('FileVersion', version),
                    StringStruct('ProductVersion', version),
                    StringStruct('OriginalFilename', 'ForeverLink.exe' if store else 'ForeverLinkSetup.exe'),
                    StringStruct('LegalCopyright', 'Copyright (c) 2026 ForeverLink contributors'),
                ])]),
                VarFileInfo([VarStruct('Translation', [0x0409, 1200])]),
            ],
        ),
    }

analysis = Analysis(
    [str(root / 'installer' / 'foreverlink_setup.py')],
    pathex=[str(companion), str(root)],
    datas=payload,
    excludes=['cbor2'],
)
# The helper's own modules run from the readable files in payload, where their __file__ leads to the data folder.
# PyInstaller only reads them to find what they import, so they are not packed a second time.
pyz = PYZ([entry for entry in analysis.pure if Path(entry[1]).parent != companion])
exe = EXE(
    pyz,
    analysis.scripts,
    *([] if store else [analysis.binaries, analysis.datas]),
    [],
    exclude_binaries=store,
    name='ForeverLink' if store else 'ForeverLinkSetup-macos' if mac else 'ForeverLinkSetup',
    target_arch='universal2' if mac else None,
    console=mac,  # The legacy Mac script still needs stdio. Finder does not start a shell.
    codesign_identity=os.environ.get('FOREVERLINK_IDENTITY') if mac else None,
    entitlements_file=str(root / 'installer' / 'macos.entitlements') if mac and os.environ.get('FOREVERLINK_IDENTITY') else None,
    debug=False,
    upx=False,
    manifest=str(root / 'installer/store/program.manifest') if store else None,
    **windows_resources,
)
if store:
    # A package is a folder on disk already. One file would unpack itself into the temporary folder at every start.
    COLLECT(exe, analysis.binaries, analysis.datas, upx=False, name='ForeverLink')
