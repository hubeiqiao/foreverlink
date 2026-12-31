"""Run in an isolated interpreter against one extracted public tag. All OS boundaries are synthetic."""
from contextlib import redirect_stdout
import io
from pathlib import Path
import sys
from unittest.mock import patch

source, game, desktop = map(Path, sys.argv[1:])
sys.path.insert(0, str(source))
from installer import foreverlink_setup as old

assert Path(old.__file__).resolve().is_relative_to(source)
assert Path(old.launch_agent.__file__).resolve().is_relative_to(source)
assert Path(old.pair_page.__file__).resolve().is_relative_to(source)
binary = source / 'ForeverLinkSetup.exe'
binary.write_bytes(b'old program')
desktop.mkdir(exist_ok=True)
with patch.object(old.sys, 'platform', 'win32'), patch.object(old, 'FROZEN', True), \
        patch.object(old.sys, 'frozen', True, create=True), patch.object(old.sys, 'executable', str(binary)), \
        patch.object(old.processes, 'windows_utility', return_value='wscript.exe'), \
        patch.object(old.processes, 'windows_sid', return_value='S-1-5-21-1-1001'), \
        patch.object(old.processes, 'elevated', return_value=False, create=True), \
        patch.object(old.pair_page, 'desktop_folder', return_value=desktop), \
        patch.object(old.pair_page, 'windows_shortcut', side_effect=lambda p, a: p.write_text(str(a))), \
        patch.object(old, 'open_guide', return_value=0), patch.object(old, 'wow_running', return_value=False), \
        patch.object(old.launch_agent, 'install_windows_task') as register, redirect_stdout(io.StringIO()):
    assert old.run_setup(str(game), False, False, old.TEXT['en']) == 0
    task, xml = register.call_args.args[:2]
    assert task == 'Forever MCP Companion'
    (source / 'task.xml').write_text(xml, encoding='utf-16')
