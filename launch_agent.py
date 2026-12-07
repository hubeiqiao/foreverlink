"""Print, install or remove per-user companion autostart."""
import argparse
import csv
import getpass
import os
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

from forever_config import DEFAULT_CONFIG

LABEL = 'local.forever-mcp.companion'


def launchd_plist(args, log, path=None):
    entry = {
        'Label': LABEL, 'ProgramArguments': args, 'RunAtLoad': True, 'KeepAlive': True,
        'ThrottleInterval': 30, 'ProcessType': 'Background', 'StandardErrorPath': log,
    }
    if path:
        entry['EnvironmentVariables'] = {'PATH': path}
    return plistlib.dumps(entry)


def systemd_unit(args, path=None):
    def quote(arg):
        return '"' + arg.replace('\\', '\\\\').replace('"', '\\"').replace('%', '%%') + '"'

    command = ' '.join(quote(arg.replace('$', '$$')) for arg in args)
    environment = 'Environment=' + quote('PATH=' + path) + '\n' if path else ''
    return ('[Unit]\nDescription=Forever MCP companion\n'
            f'[Service]\nType=simple\n{environment}ExecStart={command}\nRestart=always\nRestartSec=30\n'
            '[Install]\nWantedBy=default.target\n')


def windows_task(args, user=None):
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
    ET.SubElement(command, 'Arguments').text = subprocess.list2cmdline(args[1:])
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
    path = os.environ.get('PATH')
    if sys.platform == 'darwin':
        plist = Path.home() / 'Library/LaunchAgents' / (LABEL + '.plist')
        domain = f'gui/{os.getuid()}'
        log = plist.parent / (LABEL + '.log')
        rendered = launchd_plist(args, str(log), path)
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
                xml.write_text(windows_task(args, sid), encoding='utf-16')
                subprocess.run(['schtasks', '/Create', '/TN', task, '/XML', str(xml), '/F'], check=True)
            subprocess.run(['schtasks', '/Run', '/TN', task], check=True)
        else:
            print(windows_task(args, getpass.getuser()))
    else:
        unit = LABEL + '.service'
        config_home = Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config')
        file = config_home / 'systemd/user' / unit
        if options.install:
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(systemd_unit(args, path), encoding='utf-8')
            subprocess.run(['systemctl', '--user', 'daemon-reload'], check=True)
            subprocess.run(['systemctl', '--user', 'enable', unit], check=True)
            subprocess.run(['systemctl', '--user', 'restart', unit], check=True)
        elif options.uninstall:
            subprocess.run(['systemctl', '--user', 'disable', '--now', unit], check=True)
            file.unlink(missing_ok=True)
            subprocess.run(['systemctl', '--user', 'daemon-reload'], check=True)
        else:
            print(systemd_unit(args, path), end='')


if __name__ == '__main__':
    main()
