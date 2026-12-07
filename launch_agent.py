"""Print, install or remove per-user companion autostart."""
import argparse
import csv
import getpass
import os
from pathlib import Path, PureWindowsPath
import plistlib
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

from forever_config import DEFAULT_CONFIG

LABEL = 'local.forever-mcp.companion'


def autostart_path(executable, platform):
    if platform == 'win32':
        root = PureWindowsPath(os.environ.get('SystemRoot') or r'C:\Windows')
        directories = [PureWindowsPath(executable).parent, root / 'System32', root]
        separator = ';'
    else:
        directories = [Path(executable).parent, Path('/usr/bin'), Path('/bin'), Path('/usr/sbin'), Path('/sbin')]
        homebrew = Path('/opt/homebrew/bin')
        if platform == 'darwin' and homebrew.is_dir():
            directories.append(homebrew)
        separator = ':'
    return separator.join(dict.fromkeys(map(str, directories)))


def log_file(platform, home):
    if platform == 'darwin':
        directory = home / 'Library/Logs'
    elif platform == 'win32':
        directory = Path(os.environ.get('LOCALAPPDATA') or home / 'AppData/Local')
    else:
        directory = Path(os.environ.get('XDG_STATE_HOME') or '')
        if not directory.is_absolute():
            directory = home / '.local/state'
    return directory / 'forever-mcp/companion.log'


def launchd_plist(args, log):
    return plistlib.dumps({
        'Label': LABEL, 'ProgramArguments': args, 'RunAtLoad': True, 'KeepAlive': True,
        'ThrottleInterval': 30, 'ProcessType': 'Background', 'StandardErrorPath': str(log),
        'EnvironmentVariables': {'PATH': autostart_path(args[0], 'darwin')},
    })


def systemd_unit(args, log):
    def quote(arg):
        return '"' + arg.replace('\\', '\\\\').replace('"', '\\"').replace('%', '%%') + '"'

    command = ' '.join(quote(arg.replace('$', '$$')) for arg in args)
    environment = quote('PATH=' + autostart_path(args[0], 'linux'))
    log = str(log).replace('%', '%%')
    return ('[Unit]\nDescription=Forever MCP companion\n'
            f'[Service]\nType=simple\nEnvironment={environment}\nExecStart={command}\n'
            f'StandardError=append:{log}\nUMask=0077\nRestart=always\nRestartSec=30\n'
            '[Install]\nWantedBy=default.target\n')


def windows_task(args, log, user=None):
    task = ET.Element('Task', {'version': '1.2', 'xmlns': 'http://schemas.microsoft.com/windows/2004/02/mit/task'})
    trigger = ET.SubElement(ET.SubElement(task, 'Triggers'), 'LogonTrigger')
    principal = ET.SubElement(ET.SubElement(task, 'Principals'), 'Principal', {'id': 'Player'})
    if user:
        ET.SubElement(trigger, 'UserId').text = user
        ET.SubElement(principal, 'UserId').text = user
    ET.SubElement(principal, 'LogonType').text = 'InteractiveToken'
    settings = ET.SubElement(task, 'Settings')
    for key, value in {'MultipleInstancesPolicy': 'IgnoreNew', 'ExecutionTimeLimit': 'PT0S',
                       'DisallowStartIfOnBatteries': 'false', 'StopIfGoingOnBatteries': 'false'}.items():
        ET.SubElement(settings, key).text = value
    restart = ET.SubElement(settings, 'RestartOnFailure')
    ET.SubElement(restart, 'Interval').text = 'PT1M'
    ET.SubElement(restart, 'Count').text = '3'
    actions = ET.SubElement(task, 'Actions', {'Context': 'Player'})
    command = ET.SubElement(actions, 'Exec')
    ET.SubElement(command, 'Command').text = args[0]
    ET.SubElement(command, 'Arguments').text = subprocess.list2cmdline([*args[1:], '--autostart-log', str(log)])
    return ET.tostring(task, encoding='unicode')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path, default=DEFAULT_CONFIG)
    parser.add_argument('--local', action='store_true')
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--install', action='store_true')
    action.add_argument('--uninstall', action='store_true')
    options = parser.parse_args()
    os.umask(0o077)
    python = Path(sys.executable)
    if sys.platform == 'win32' and python.with_name('pythonw.exe').is_file():
        python = python.with_name('pythonw.exe')
    args = [str(python), str(Path(__file__).resolve().with_name('companion.py')),
            '--config', str(options.config.expanduser().resolve())]
    if options.local:
        args.append('--local')
    log = log_file(sys.platform, Path.home())
    if options.install:
        log.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if sys.platform == 'darwin':
        plist = Path.home() / 'Library/LaunchAgents' / (LABEL + '.plist')
        domain = f'gui/{os.getuid()}'
        rendered = launchd_plist(args, log)
        if options.install or options.uninstall:
            subprocess.run(['launchctl', 'bootout', f'{domain}/{LABEL}'], capture_output=True)
            if options.install:
                plist.parent.mkdir(parents=True, exist_ok=True)
                plist.write_bytes(rendered)
                subprocess.run(['launchctl', 'bootstrap', domain, str(plist)], check=True)
            else:
                plist.unlink(missing_ok=True)
        else:
            sys.stdout.buffer.write(rendered)
    elif sys.platform == 'win32':
        task = 'Forever MCP Companion'
        if options.uninstall:
            subprocess.run(['schtasks', '/Delete', '/TN', task, '/F'], check=True)
        elif options.install:
            who = subprocess.check_output(['whoami', '/user', '/fo', 'csv', '/nh'], text=True)
            sid = next(csv.reader(who.splitlines()))[1]
            with tempfile.TemporaryDirectory() as tmp:
                xml = Path(tmp) / 'task.xml'
                xml.write_text(windows_task(args, log, sid), encoding='utf-16')
                subprocess.run(['schtasks', '/Create', '/TN', task, '/XML', str(xml), '/F'], check=True)
            subprocess.run(['schtasks', '/Run', '/TN', task], check=True)
        else:
            print(windows_task(args, log, getpass.getuser()))
    else:
        unit = LABEL + '.service'
        config_home = Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config')
        file = config_home / 'systemd/user' / unit
        if options.install:
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(systemd_unit(args, log), encoding='utf-8')
            subprocess.run(['systemctl', '--user', 'daemon-reload'], check=True)
            subprocess.run(['systemctl', '--user', 'enable', unit], check=True)
            subprocess.run(['systemctl', '--user', 'restart', unit], check=True)
        elif options.uninstall:
            subprocess.run(['systemctl', '--user', 'disable', '--now', unit], check=True)
            file.unlink(missing_ok=True)
            subprocess.run(['systemctl', '--user', 'daemon-reload'], check=True)
        else:
            print(systemd_unit(args, log), end='')


if __name__ == '__main__':
    main()
