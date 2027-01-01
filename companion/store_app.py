"""What differs when Windows installs the app from a package, such as the Microsoft Store build.

Windows starts it at sign-in through the startup task in the package manifest, and the player switches that off in
Settings. Nothing in Task Scheduler is used, so a small watcher process brings the helper back when it ends."""
from contextlib import contextmanager, suppress
import ctypes
import os
import subprocess
import sys
import time
import uuid

import launch_agent
import processes
from state_files import file_lock

STARTUP_TASK = 'ForeverLinkStartup'  # As in installer/store/AppxManifest.xml.
STARTS = (2, 4)  # StartupTaskState: Enabled, EnabledByPolicy.
WATCHER = 'FOREVERLINK_WATCHER'
RESTART_GAP, PAUSE_LIMIT = 30, 600


def restart_after_update():
    """Ask Windows to start the watcher again when an update had to close it. Sign-in has the startup task.

    Windows accepted this but did not act on it in tests/store-package.ps1, which updates without the Store."""
    with suppress(AttributeError, OSError):
        ctypes.windll.kernel32.RegisterApplicationRestart(ctypes.c_wchar_p('--companion'), 8)  # RESTART_NO_REBOOT


def paused(home):
    """Setup stops the helper with this file. One that a crash left behind does not count for long."""
    try:
        return time.time() - (home / processes.STOP_REQUEST).stat().st_mtime < PAUSE_LIMIT
    except OSError:
        return False


def watch(config, *, launch=subprocess.Popen, sleep=time.sleep):
    """Run the helper and start it again when it ends. A second watcher leaves at once."""
    home = config.parent
    if not config.is_file():
        return 0  # Nobody agreed to anything yet.
    with file_lock(home / 'watcher.lock', wait=False) as free:
        if not free:
            return 0
        restart_after_update()
        args = [*launch_agent.companion_command(config), '--autostart-log', str(launch_agent.log_file('win32', None))]
        while config.is_file():
            if paused(home):
                sleep(1)
                continue
            launch(args, env={**processes.fresh_env(), WATCHER: str(os.getpid())}).wait()
            if not paused(home):
                sleep(RESTART_GAP)
    return 0


def start():
    processes.launch_window([sys.executable, '--companion'])


@contextmanager
def downloaded_helper_excluded(own, *, on_wait=None):
    """Hold the lock of the helper that ForeverLinkSetup.exe installed. It waits for this lock itself, so the two never
    run together, whoever starts first. Only an existing file is sure to be the one that the other helper sees."""
    lock = launch_agent.downloaded_home() / '.forever-state/companion.lock'
    if own == lock.parent or not lock.is_file():
        yield
        return
    with file_lock(lock, on_wait=on_wait, interval=10):
        yield


def startup_state(task=STARTUP_TASK, *, wait=10):
    """StartupTaskState from Windows.ApplicationModel.StartupTask, or None when Windows does not say."""
    try:
        return _startup_state(task, wait)
    except (AttributeError, OSError):
        return None


def _startup_state(task, wait):
    runtime = ctypes.OleDLL('combase')
    text, pointer = ctypes.c_void_p, ctypes.c_void_p

    def call(target, index, *args, types=()):
        table = ctypes.cast(target, ctypes.POINTER(ctypes.POINTER(pointer))).contents
        return ctypes.WINFUNCTYPE(ctypes.HRESULT, pointer, *types)(table[index])(target, *args)

    def guid(value):
        return ctypes.create_string_buffer(uuid.UUID(value).bytes_le, 16)

    def string(value):
        made = text()
        runtime.WindowsCreateString(ctypes.c_wchar_p(value), len(value), ctypes.byref(made))
        return made

    with suppress(OSError):  # This thread may already use COM.
        runtime.RoInitialize(1)
    factory, operation, info, found = pointer(), pointer(), pointer(), pointer()
    out = (pointer,)
    runtime.RoGetActivationFactory(string('Windows.ApplicationModel.StartupTask'),
                                   guid('EE5B60BD-A148-41A7-B26E-E8B88A1E62F8'), ctypes.byref(factory))  # IStartupTaskStatics
    call(factory, 7, string(task), ctypes.byref(operation), types=(text, pointer))  # GetAsync
    call(operation, 0, guid('00000036-0000-0000-C000-000000000046'), ctypes.byref(info), types=(pointer, pointer))  # IAsyncInfo
    status, state = ctypes.c_int(), ctypes.c_int()
    deadline = time.monotonic() + wait
    while True:
        call(info, 7, ctypes.byref(status), types=out)  # get_Status
        if status.value or time.monotonic() > deadline:
            break
        time.sleep(0.05)
    if status.value != 1:  # Completed
        return None
    call(operation, 8, ctypes.byref(found), types=out)  # GetResults
    call(found, 8, ctypes.byref(state), types=out)  # get_State
    return state.value
