"""What Windows lets a packaged app see and write. tests/store-package.ps1 runs this with the identity of the package."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import subprocess
import sys
import winreg

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'companion'))

import processes
import store_app
from state_files import write_json

KEY = r'Software\ForeverLinkProbe'


def family():
    size, name = wintypes.UINT(256), ctypes.create_unicode_buffer(256)
    status = ctypes.windll.kernel32.GetCurrentPackageFamilyName(ctypes.byref(size), name)
    return name.value if status == 0 else None


if sys.argv[1] == 'child':
    print(json.dumps({'family': family(), 'new': Path(sys.argv[2], 'new.txt').exists()}))
    sys.exit()

out, folder = Path(sys.argv[1]), Path(os.environ['LOCALAPPDATA'], 'ForeverLinkProbe')
found = {'family': family(), 'startup_state': store_app.startup_state(), 'reads_existing': (folder / 'edited.txt').read_text()}
(folder / 'edited.txt').write_text('inside')
write_json(folder / 'replaced.json', 'inside')
(folder / 'new.txt').write_text('inside')
(folder / 'deleted.txt').unlink()
fresh = folder.with_name('ForeverLinkProbeNew')  # A folder that nobody made before the package did.
fresh.mkdir()
(fresh / 'new.txt').write_text('inside')
with winreg.CreateKey(winreg.HKEY_CURRENT_USER, KEY) as key:
    winreg.SetValueEx(key, 'value', 0, winreg.REG_SZ, 'inside')
found['sees'] = {path.name: path.read_text() for path in sorted(folder.iterdir())}
found['child'] = json.loads(processes.check_output([sys.executable, __file__, 'child', str(folder)], text=True))
out.write_text(json.dumps(found, indent=1))
