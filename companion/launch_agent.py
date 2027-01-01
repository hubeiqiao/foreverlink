"""Print, install or remove per-user companion autostart."""
import argparse
from contextlib import suppress
from functools import partial
import getpass
import os
from pathlib import Path, PureWindowsPath
import plistlib
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET

from forever_config import DEFAULT_CONFIG
import processes
from state_files import file_lock

APP_ID = 'com.wowforeverlink.ForeverLink'
LABEL = 'local.forever-mcp.companion'
WINDOWS_TASK = 'Forever MCP Companion'
TASK_MISSING = (2, 0x80070002)
TASK_NOT_RUNNING = 0x8004130B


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
        directory = package_data() or Path(os.environ.get('LOCALAPPDATA') or home / 'AppData/Local')
    else:
        directory = Path(os.environ.get('XDG_STATE_HOME') or '')
        if not directory.is_absolute():
            directory = home / '.local/state'
    return directory / 'forever-mcp/companion.log'


SHARED_APPS = Path('/Applications')  # Tests replace it, so that they never touch the real folder.


def mac_apps():
    """Where the Mac app may live: dragged to /Applications, or the player's own folder when that one is read-only."""
    return SHARED_APPS / 'ForeverLink.app', Path.home() / 'Applications/ForeverLink.app'


def mac_app():
    """The installed app: the copy that runs now, else the one on disk, else the place for a new one."""
    shared, own = mac_apps()
    for app in (shared, own):
        if Path(sys.executable).is_relative_to(app):
            return app
    for app in (shared, own):
        if app.is_dir():
            return app
    return shared if os.access(shared.parent, os.W_OK) else own


def stack_log(log):
    return log.with_name('companion-stacks.log')


def launchd_plist(args, log):
    return plistlib.dumps({
        **({'AssociatedBundleIdentifiers': [APP_ID]} if args[1:2] == ['--companion'] else {}),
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
    return ('[Unit]\nDescription=ForeverLink companion\n'
            f'[Service]\nType=simple\nEnvironment={environment}\nExecStart={command}\n'
            f'StandardError=append:{log}\nUMask=0077\nRestart=always\nRestartSec=30\n'
            '[Install]\nWantedBy=default.target\n')


# Windows starts the program itself. Releases 0.4.37 to 0.4.86 went through this script, which setup now removes.
OLD_LAUNCHER = 'ForeverLink-start.js'

# Task Scheduler was seen leaving the helper stopped after a failure exit, and a clean exit never counts as a failure.
# So a second trigger looks every ten minutes for as long as the player is signed in, also after sleep and before the
# next sign-in. IgnoreNew makes it do nothing while the helper runs. Disabling the task turns all of it off.
TASK_CHECK, TASK_CHECK_FROM = 'PT10M', '2026-01-01T00:00:00'


def windows_task(args, log, user=None, *, elevated=False):
    task = ET.Element('Task', {'version': '1.2', 'xmlns': 'http://schemas.microsoft.com/windows/2004/02/mit/task'})
    info = ET.SubElement(task, 'RegistrationInfo')
    ET.SubElement(info, 'Author').text = 'ForeverLink'
    ET.SubElement(info, 'Description').text = 'ForeverLink syncs your WoW Forever data at sign-in.'
    if elevated:
        # Otherwise only an administrator could update or remove a task that setup made as administrator.
        ET.SubElement(info, 'SecurityDescriptor').text = \
            f'D:(A;;FA;;;BA)(A;;FA;;;SY)(A;;FA;;;{user})'
    triggers = ET.SubElement(task, 'Triggers')
    trigger = ET.SubElement(triggers, 'LogonTrigger')
    check = ET.SubElement(triggers, 'TimeTrigger')
    ET.SubElement(check, 'StartBoundary').text = TASK_CHECK_FROM
    ET.SubElement(ET.SubElement(check, 'Repetition'), 'Interval').text = TASK_CHECK  # Without an end.
    principal = ET.SubElement(ET.SubElement(task, 'Principals'), 'Principal', {'id': 'Player'})
    if user:
        ET.SubElement(trigger, 'UserId').text = user
        ET.SubElement(principal, 'UserId').text = user
    ET.SubElement(principal, 'LogonType').text = 'InteractiveToken'
    settings = ET.SubElement(task, 'Settings')
    for key, value in {'MultipleInstancesPolicy': 'IgnoreNew', 'ExecutionTimeLimit': 'PT0S',
                       'DisallowStartIfOnBatteries': 'false', 'StopIfGoingOnBatteries': 'false',
                       'RunOnlyIfIdle': 'false', 'WakeToRun': 'false'}.items():
        ET.SubElement(settings, key).text = value
    # The defaults wait for an idle computer, end a long run or depend on mains power. This runs while the player plays.
    idle = ET.SubElement(settings, 'IdleSettings')
    for key, value in (('StopOnIdleEnd', 'false'), ('RestartOnIdle', 'false')):
        ET.SubElement(idle, key).text = value
    restart = ET.SubElement(settings, 'RestartOnFailure')
    ET.SubElement(restart, 'Interval').text = 'PT1M'
    ET.SubElement(restart, 'Count').text = '3'
    actions = ET.SubElement(task, 'Actions', {'Context': 'Player'})
    command = ET.SubElement(actions, 'Exec')
    ET.SubElement(command, 'Command').text = str(args[0])
    ET.SubElement(command, 'Arguments').text = subprocess.list2cmdline([*args[1:], '--autostart-log', str(log)])
    return ET.tostring(task, encoding='unicode')


class InstallError(Exception):
    pass


class HelperRunning(InstallError):
    def __init__(self):
        super().__init__('The old ForeverLink helper is still running and could not be stopped. In Task Manager, '
                         'end every entry that starts with ForeverLink, then try again.')


def scheduler(run, *command, allowed=(0,)):
    name = ' '.join(command[:2]) if command[1] != '--user' else f'{command[0]} {command[2]}'
    try:
        result = run(list(command), capture_output=True, timeout=120)
    except (OSError, subprocess.SubprocessError) as error:
        raise InstallError(f'{name} failed ({type(error).__name__})') from error
    if allowed is not None and result.returncode not in allowed:
        raise InstallError(f'{name} failed with exit status {result.returncode}')
    return result


def replace_job_file(path, contents):
    if contents is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        replacement = Path(tmp) / path.name
        replacement.write_bytes(contents)
        replacement.replace(path)


def restore_job(failure, restore, restored_message):
    try:
        restore()
    except (InstallError, OSError) as error:
        raise InstallError(f'{failure}. Recovery failed ({error}).') from failure
    raise InstallError(f'{failure}. {restored_message}.') from failure


def launchd_loaded(run, target):
    status = scheduler(run, 'launchctl', 'print', target, allowed=None)
    if status.returncode == 0:
        return True
    if status.returncode == 113 or b'could not find service' in status.stderr.lower():
        return False
    raise InstallError(f'launchctl print failed with exit status {status.returncode}')


def unload_launchd(run, target, sleep):
    result = scheduler(run, 'launchctl', 'bootout', target, allowed=None)
    for attempt in range(21):
        if not launchd_loaded(run, target):
            return
        if attempt < 20:
            sleep(0.25)
    raise InstallError(f'launchctl did not unload the companion (bootout status {result.returncode})')


def install_launchd(plist, rendered, domain, *, run=processes.run, sleep=time.sleep):
    previous = plist.read_bytes() if plist.exists() else None
    target = f'{domain}/{LABEL}'
    was_loaded = launchd_loaded(run, target)
    if was_loaded:
        if previous is None:
            raise InstallError('The companion is loaded but its previous plist is missing')
        unload_launchd(run, target, sleep)

    def bootstrap():
        scheduler(run, 'launchctl', 'bootstrap', domain, str(plist))

    try:
        replace_job_file(plist, rendered)
        bootstrap()
    except (InstallError, OSError, KeyboardInterrupt) as failure:
        def restore():
            replace_job_file(plist, previous)
            if launchd_loaded(run, target):
                unload_launchd(run, target, sleep)
            if was_loaded:
                bootstrap()

        message = 'Previous launchd configuration restored' if previous is not None else 'New plist removed'
        restore_job(failure, restore, message)


def launchd_file():
    return Path.home() / 'Library/LaunchAgents' / (LABEL + '.plist')


def launchd_location():
    return launchd_file(), f'gui/{os.getuid()}'


def remove_launchd(plist, domain):
    target = f'{domain}/{LABEL}'
    if launchd_loaded(processes.run, target):
        unload_launchd(processes.run, target, time.sleep)
    plist.unlink(missing_ok=True)


def install_systemd(file, unit, rendered, *, run=processes.run):
    previous = file.read_bytes() if file.exists() else None

    def call(*args, allowed=(0,)):
        return scheduler(run, 'systemctl', '--user', *args, allowed=allowed)

    active = call('is-active', unit, allowed=(0, 3, 4)).returncode == 0
    enabled = call('is-enabled', unit, allowed=None).stdout.strip()
    enabling = False
    try:
        replace_job_file(file, rendered.encode('utf-8'))
        call('daemon-reload')
        call('restart', unit)
        enabling = True
        call('enable', unit)
    except (InstallError, OSError) as failure:
        def restore():
            # Run disable while the attempted unit file is still available to systemd.
            try:
                if enabling and enabled != b'enabled':
                    call('disable', unit)
            finally:
                replace_job_file(file, previous)
                call('daemon-reload')
                call('restart' if active else 'stop', unit, allowed=(0,) if active else (0, 5))
                if enabling and enabled == b'enabled-runtime':
                    call('enable', '--runtime', unit)

        message = 'Previous systemd configuration restored' if previous is not None else 'New unit file removed'
        restore_job(failure, restore, message)


TASK_ENCODING = 'oem' if os.name == 'nt' else 'utf-8'


def task_xml(raw):
    if raw.startswith((b'\xff\xfe', b'\xfe\xff')):
        xml = raw.decode('utf-16')
    elif b'\x00' in raw[:32]:
        xml = raw.decode('utf-16-le')
    else:
        # schtasks writes to a pipe in the system's own code page, such as GBK on Chinese Windows. A folder
        # named after the player is enough to need it. An unreadable character must not stop an update.
        xml = raw.decode(TASK_ENCODING, errors='replace').removeprefix('\ufeff')
    # Re-encode the saved task as UTF-16 without copying a conflicting XML declaration.
    xml = xml.strip()
    if xml.startswith('<?xml'):
        xml = xml.partition('?>')[2].lstrip()
    enabled = ET.fromstring(xml).findtext('./{*}Settings/{*}Enabled', default='true') != 'false'
    return xml, enabled


TASK_DEFAULTS = {'Enabled': 'true', 'RunLevel': 'LeastPrivilege', 'StopAtDurationEnd': 'false',
                 'MultipleInstancesPolicy': 'IgnoreNew', 'RunOnlyIfIdle': 'false', 'WakeToRun': 'false',
                 'RestartOnIdle': 'false', 'Duration': 'PT10M', 'WaitTimeout': 'PT1H'}  # The last two: idle settings.


def same_task(wanted, saved):
    """Whether Windows already has this task, so that an update can leave it alone. Windows adds settings of its own,
    orders them differently, may leave out a default and names the player of the sign-in trigger instead of the SID."""
    def read(text):  # schtasks answers "?" for a letter that its code page lacks: see task_xml.
        return text.encode(TASK_ENCODING, errors='replace').decode(TASK_ENCODING, errors='replace')

    player = read(f"{os.environ.get('USERDOMAIN')}\\{os.environ.get('USERNAME')}").casefold()

    def shape(element):
        children = [shape(child) for child in element]
        name, text = element.tag.rpartition('}')[2], read((element.text or '').strip())
        if name == 'UserId' and text.casefold() == player:
            text = sid
        return name, text, tuple(sorted(child for child in children if TASK_DEFAULTS.get(child[0]) != child[1]))

    def sections(xml):
        return {name: children for name, _, children in map(shape, ET.fromstring(xml))}

    try:
        sid = ET.fromstring(wanted).findtext('.//{*}Principal/{*}UserId', default='')
        wanted, saved = sections(wanted), sections(saved)
    except ET.ParseError:
        return False
    return (all(wanted.get(name) and wanted[name] == saved.get(name) for name in ('Triggers', 'Principals', 'Actions'))
            and set(wanted.get('Settings', ())) <= set(saved.get('Settings', ()))
            # What is left of these differs from the default, such as a task that was switched off.
            and not any(name in TASK_DEFAULTS for name, *_ in saved.get('Settings', ())))


def windows_task_call(task, action, *args, allowed=(0,), run=processes.run):
    return scheduler(run, processes.windows_utility('schtasks'), action, '/TN', task, *args, allowed=allowed)


def start_windows_helper(config, call):
    """The player opened ForeverLink and it does not run."""
    home = windows_home()
    if (home / TASK_PAUSED).is_file():
        with file_lock(home / 'setup.lock', wait=False) as free:
            if not free:
                return True  # Setup is at work and starts the helper itself.
            resume_windows_task(call, home)  # Setup was cut off, for example by a power failure.
    query, enabled = call('/Query', '/XML', '/HRESULT', allowed=None), True
    with suppress(UnicodeError, ET.ParseError):
        enabled = query.returncode != 0 or task_xml(query.stdout)[1]
    if enabled:
        call('/Run')
        return True
    # The player switched sign-in startup off. Opening the app runs it now and leaves that choice alone.
    args = companion_command(config)
    processes.launch_window([*args, '--autostart-log', str(log_file('win32', Path.home()))])
    return True


def start_helper(config=None, *, platform=None, run=processes.run):
    """Start the registered helper after something ended it. A job that the player removed stays off, and one that the
    player disabled stays disabled. False when there is nothing to wait for."""
    platform = platform or sys.platform
    try:
        if platform == 'win32':
            return start_windows_helper(config or windows_home() / DEFAULT_CONFIG.name, partial(windows_task_call, WINDOWS_TASK, run=run))
        if platform == 'darwin':
            plist, domain = launchd_location()
            if not launchd_loaded(run, f'{domain}/{LABEL}'):
                if not plist.is_file():
                    return False
                scheduler(run, 'launchctl', 'bootstrap', domain, str(plist))
            return True
    except (InstallError, OSError, subprocess.SubprocessError):
        pass
    return False


def windows_task_exists(call):
    status = call('/Query', '/HRESULT', allowed=None).returncode & 0xffffffff
    if status in TASK_MISSING:
        return False
    if status:
        raise InstallError(f'schtasks /Query failed ({status})')
    return True


def end_windows_task(call):
    """End what the task started. Return whether it may have been running."""
    status = call('/End', '/HRESULT', allowed=None).returncode & 0xffffffff
    if status == TASK_NOT_RUNNING or status in TASK_MISSING:
        return False
    if status:
        if not windows_task_exists(call):
            return False
        raise InstallError(f'schtasks /End failed ({status})')
    # Windows also answers 0 for a task that has already ended, so this proves nothing. On a real system the
    # old launcher script was gone within a second. The caller looks again whether the helper came back.
    time.sleep(1)
    return True


def stop_windows_helper(call, program):
    """Stop the installed helper, started by the task or by hand, and check that it stays stopped.

    The task goes first. An old one ran a launcher script that would start the helper again. Ending the task ends only
    the process that it started: that script, or the outer process of the one-file program.
    """
    for attempt in range(5):
        try:
            running = end_windows_task(call)
        except InstallError as error:
            if processes.program_running(program):
                raise HelperRunning from error
            raise
        try:
            found = processes.end_program(program)
        except processes.ProgramRunning as error:
            raise HelperRunning from error
        if not found and (attempt or not running):
            return
        time.sleep(0.5)
    raise HelperRunning


def remove_windows_task(task, program, *, call=None):
    call = call or partial(windows_task_call, task)
    stop_windows_helper(call, program)
    if windows_task_exists(call):
        call('/Delete', '/F')
        # The task looks every ten minutes, so it could have started the helper once more just before.
        try:
            processes.end_program(program)
        except processes.ProgramRunning as error:
            raise HelperRunning from error
    with suppress(OSError):
        Path(program).with_name(TASK_PAUSED).unlink(missing_ok=True)


def remove_old_launcher(home):
    """Only after the task no longer needs it. A file that stays is never run."""
    with suppress(OSError):
        (home / OLD_LAUNCHER).unlink(missing_ok=True)


# Beside the program while setup has the task switched off. Without it, the player did that.
TASK_PAUSED = 'setup-paused-startup'


def pause_windows_task(call, home):
    """Keep the ten-minute check from starting the helper in the middle of an update. True when setup has to switch the
    task on again: now, or after an earlier setup that was cut off."""
    mark = home / TASK_PAUSED
    with suppress(InstallError, OSError, UnicodeError, ET.ParseError):
        query = call('/Query', '/XML', '/HRESULT', allowed=None)
        if query.returncode:
            return False
        if not task_xml(query.stdout)[1]:
            return mark.is_file()
        mark.touch()  # First, so that a power failure never leaves a pause that looks like the player's choice.
        try:
            call('/Change', '/DISABLE')
        except InstallError:
            mark.unlink(missing_ok=True)
            raise
        return True
    return False  # Also a task that only an administrator may change. Setup stops the helper again before it goes on.


def resume_windows_task(call, home):
    with suppress(InstallError, OSError):
        call('/Change', '/ENABLE')
        (home / TASK_PAUSED).unlink(missing_ok=True)


def install_windows_task(task, rendered, program, *, paused=False, run=processes.run):
    def call(action, *args, allowed=(0,)):
        return windows_task_call(task, action, *args, allowed=allowed, run=run)

    if paused:
        resume_windows_task(call, Path(program).parent)  # The new program is in place, and the saved task below must be the player's own.

    query = call('/Query', '/XML', '/HRESULT', allowed=None)
    if query.returncode == 0:
        try:
            previous, enabled = task_xml(query.stdout)
        except (UnicodeError, ET.ParseError) as error:
            raise InstallError('Could not read the existing scheduled task XML') from error
    elif (query.returncode & 0xffffffff) in TASK_MISSING or b'cannot find the file specified' in query.stderr.lower():
        previous, enabled = None, False
    else:
        raise InstallError(f'schtasks /Query failed with exit status {query.returncode}')
    try:
        stop_windows_helper(call, program)
    except InstallError:
        if enabled:
            with suppress(InstallError):
                call('/Run')
        raise

    if previous is not None and same_task(rendered, previous):
        call('/Run')
        return

    with tempfile.TemporaryDirectory() as tmp:
        xml = Path(tmp) / 'task.xml'

        def register(contents):
            xml.write_text(contents, encoding='utf-16')
            call('/Create', '/XML', str(xml), '/F')

        created = False
        try:
            register(rendered)
            created = True
            with suppress(OSError):
                Path(program).with_name(TASK_PAUSED).unlink(missing_ok=True)
            call('/Run')
        except (InstallError, OSError, KeyboardInterrupt) as failure:
            def restore():
                if previous is not None:
                    # Its folder names may have been read back as "?". The new task starts the same program.
                    register(rendered if '?' in previous else previous)
                    if enabled:
                        call('/Run')
                elif created:
                    call('/Delete', '/F')

            message = 'Previous scheduled task restored' if previous is not None else 'New task was not kept'
            restore_job(failure, restore, message)


def local_app_data():
    return Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData/Local')


def package_data():
    """The Store app's own data folder. Windows deletes it with the app. Other new folders in AppData become
    private copies that no other program sees, and existing ones do not, so settings and state use this folder by its real name."""
    family = processes.package_family()
    return local_app_data() / 'Packages' / family / 'LocalState' if family else None


def downloaded_home():
    """Where ForeverLinkSetup.exe installs."""
    return local_app_data() / 'ForeverLink'


def windows_home():
    return (package_data() or local_app_data()) / 'ForeverLink'


def helper_program(platform):
    return 'ForeverLink' if platform == 'darwin' else 'ForeverLink.exe'


def companion_command(config, *, local=False):
    config = config.expanduser().resolve()
    if processes.package_family():
        args = [sys.executable, '--companion']
    elif getattr(sys, 'frozen', False):
        args = [str(config.with_name(helper_program(sys.platform))), '--companion']
    else:
        python = Path(sys.executable)
        if sys.platform == 'win32' and python.with_name('pythonw.exe').is_file():
            python = python.with_name('pythonw.exe')
        args = [str(python), str(Path(__file__).resolve().with_name('companion.py'))]
    args.extend(('--config', str(config)))
    if local:
        args.append('--local')
    return args


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path, default=DEFAULT_CONFIG)
    parser.add_argument('--local', action='store_true')
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--install', action='store_true')
    action.add_argument('--uninstall', action='store_true')
    options = parser.parse_args()
    os.umask(0o077)
    args = companion_command(options.config, local=options.local)
    log = log_file(sys.platform, Path.home())
    if options.install:
        log.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if sys.platform == 'darwin':
        plist, domain = launchd_location()
        rendered = launchd_plist(args, log)
        if options.install:
            install_launchd(plist, rendered, domain)
        elif options.uninstall:
            remove_launchd(plist, domain)
        else:
            sys.stdout.buffer.write(rendered)
    elif sys.platform == 'win32':
        task = WINDOWS_TASK
        # A source checkout can take over the task of an installed helper.
        program = windows_home() / helper_program('win32')
        if options.uninstall:
            remove_windows_task(task, program)
        elif options.install:
            install_windows_task(task, windows_task(args, log, processes.windows_sid()), program)
            remove_old_launcher(options.config.expanduser().resolve().parent)
        else:
            print(windows_task(args, log, getpass.getuser()))
    else:
        unit = LABEL + '.service'
        config_home = Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config')
        file = config_home / 'systemd/user' / unit
        if options.install:
            install_systemd(file, unit, systemd_unit(args, log))
        elif options.uninstall:
            processes.run(['systemctl', '--user', 'disable', '--now', unit], check=True)
            file.unlink(missing_ok=True)
            processes.run(['systemctl', '--user', 'daemon-reload'], check=True)
        else:
            print(systemd_unit(args, log), end='')


if __name__ == '__main__':
    try:
        main()
    except (InstallError, OSError, ValueError, subprocess.SubprocessError) as error:
        raise SystemExit(f'Companion autostart failed. {error}') from None
