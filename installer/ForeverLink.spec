# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path

root = Path(SPECPATH).parent
companion = root / 'companion'
payload = [(str(path), 'companion') for pattern in ('*.py', '*.lua') for path in companion.glob(pattern)]
payload += [
    (str(root / 'addon' / 'ForeverLink'), 'addon/ForeverLink'),
    (str(root / 'data' / 'forever_content.json'), 'data'),
    (str(root / 'examples' / 'forever.config.example.json'), 'examples'),
]

analysis = Analysis(
    [str(root / 'installer' / 'foreverlink_setup.py')],
    pathex=[str(companion)],
    datas=payload,
    excludes=['cbor2'],
)
pyz = PYZ(analysis.pure)
exe = EXE(
    pyz,
    analysis.scripts,
    analysis.binaries,
    analysis.datas,
    [],
    name='ForeverLinkSetup',
    console=True,
    upx=False,
)
