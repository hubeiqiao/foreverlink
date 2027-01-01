"""Start console helpers (tasklist, whoami, icacls, schtasks, luajit, node) without opening a window.

The companion runs in the background. On Windows every console program it
starts would otherwise get a console window of its own that flashes over the game.
"""
from contextlib import contextmanager, suppress
import ctypes
from ctypes import wintypes
from functools import cache
import multiprocessing
import ntpath
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time

CREATE_NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)
SID = re.compile(rb'S-1-(?:\d+-)+\d+')


def hidden(options):
    if os.name != 'nt':
        return options
    return {**options, 'creationflags': options.get('creationflags', 0) | CREATE_NO_WINDOW}


def run(args, **options):
    return subprocess.run(args, **hidden(options))


def fresh_env():
    """For a program that opens this app again. That copy must unpack its own files: this one's temporary folder is
    deleted when this one ends. The snapshot worker is the exception. It shares the folder, so never set this for
    the whole helper."""
    return {**os.environ, 'PYINSTALLER_RESET_ENVIRONMENT': '1'}


def launch_window(args, **options):
    """A player-requested native GUI must stay visible even when started from the scheduler."""
    return subprocess.Popen(args, env=fresh_env(), **options)


def check_output(args, **options):
    return subprocess.check_output(args, **hidden(options))


def windows_utility(name):
    """Resolve a Windows inbox utility through the OS, independent of PATH and environment."""
    buffer = ctypes.create_unicode_buffer(32768)
    size = ctypes.windll.kernel32.GetSystemDirectoryW(buffer, len(buffer))
    if not 0 < size < len(buffer) or not ntpath.isabs(buffer.value):
        raise OSError('Could not resolve the Windows system directory.')
    return ntpath.normpath(ntpath.join(buffer.value, name + '.exe'))


@cache
def package_family():
    """The package that Windows installed this app from, such as the Microsoft Store build, or None.

    A source checkout never counts, because the Python from the Store has a package of its own."""
    if sys.platform != 'win32' or not getattr(sys, 'frozen', False):
        return None
    size, name = wintypes.UINT(256), ctypes.create_unicode_buffer(256)
    try:
        status = ctypes.windll.kernel32.GetCurrentPackageFamilyName(ctypes.byref(size), name)
    except (AttributeError, OSError):
        return None
    return name.value if status == 0 and name.value else None


def work_area():
    """The main screen without the taskbar, in the units of a browser window, or a small screen when Windows does not say."""
    try:
        user, area = ctypes.windll.user32, wintypes.RECT()
        scale = user.GetDpiForSystem() / 96  # 1 for a program that Windows scales itself. Its sizes are scaled already.
        if user.SystemParametersInfoW(48, 0, ctypes.byref(area), 0) and scale > 0:  # SPI_GETWORKAREA
            return round((area.right - area.left) / scale), round((area.bottom - area.top) / scale)
    except (AttributeError, OSError):
        pass
    return 1280, 800


def windows_sid():
    """The current account's SID from `whoami /user`, whatever the console code page or account name."""
    output = check_output([windows_utility('whoami'), '/user', '/fo', 'csv', '/nh'], stderr=subprocess.DEVNULL)
    # The SID is ASCII in every code page. Drop UTF-16 padding instead of guessing the encoding.
    found = SID.findall(output.replace(b'\0', b''))
    if not found:
        raise ValueError('Could not identify the Windows account for private settings.')
    return found[-1].decode('ascii')


def elevated():
    """Whether this process runs with administrator rights, for example after "Run as administrator"."""
    return os.name == 'nt' and bool(ctypes.windll.shell32.IsUserAnAdmin())


def own_new_files(sid):
    """Make everything this elevated process creates belong to the player.

    Windows gives such files to the Administrators group. Python's private folders let in only their owner,
    administrators and the system, so the helper, which never runs as administrator, could not even start.
    """
    kernel, security = ctypes.WinDLL('kernel32', use_last_error=True), ctypes.WinDLL('advapi32', use_last_error=True)
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    security.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    security.ConvertStringSidToSidW.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_void_p)]
    security.SetTokenInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]

    def check(ok):
        if not ok:
            raise ctypes.WinError(ctypes.get_last_error())

    token, owner = wintypes.HANDLE(), ctypes.c_void_p()
    # TOKEN_ADJUST_DEFAULT and TOKEN_QUERY. Programs that setup starts receive the same default owner.
    check(security.OpenProcessToken(kernel.GetCurrentProcess(), 0x0088, ctypes.byref(token)))
    try:
        check(security.ConvertStringSidToSidW(sid, ctypes.byref(owner)))
        try:
            # TokenOwner takes a TOKEN_OWNER, a structure with one SID pointer.
            check(security.SetTokenInformation(token, 4, ctypes.byref(owner), ctypes.sizeof(owner)))
        finally:
            kernel.LocalFree(owner)
    finally:
        kernel.CloseHandle(token)


class ProgramRunning(Exception):
    """The installed helper runs and could not be stopped."""


# Setup leaves this file beside the installed helper, which then ends by itself. Older helpers do not look for it.
STOP_REQUEST = 'stop-request'


def leave():
    """End this helper and its workers now."""
    for worker in multiprocessing.active_children():
        worker.terminate()
    os._exit(0)


def end_with(parent):
    """End this helper when the process that watches over it is gone, so that ending the app ends all of it."""
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    handle = kernel.OpenProcess(0x00100000, False, parent)  # SYNCHRONIZE

    def watch():
        if handle:
            kernel.WaitForSingleObject(handle, 0xffffffff)
        leave()

    threading.Thread(target=watch, daemon=True).start()


def obey_stop_requests(home, *, interval=1):
    """End this helper when setup asks for it. A request that is older than this start does not count."""
    def asked():
        try:
            return (home / STOP_REQUEST).stat().st_mtime_ns
        except OSError:
            return None

    before = asked()

    def watch():
        while asked() in (None, before):
            time.sleep(interval)
        # Capture resumes from its last checkpoint, as after any other end. A worker would keep the program file in use.
        for worker in multiprocessing.active_children():
            worker.terminate()
        print('Setup asked the helper to stop.', file=sys.stderr, flush=True)
        os._exit(0)

    threading.Thread(target=watch, daemon=True).start()


class UniqueProcess(ctypes.Structure):
    _fields_ = [('dwProcessId', wintypes.DWORD), ('ProcessStartTime', wintypes.FILETIME)]


class ProcessInfo(ctypes.Structure):
    """RM_PROCESS_INFO"""
    _fields_ = [('Process', UniqueProcess), ('strAppName', wintypes.WCHAR * 256), ('strServiceShortName', wintypes.WCHAR * 64),
                ('ApplicationType', ctypes.c_int), ('AppStatus', wintypes.ULONG), ('TSSessionId', wintypes.DWORD),
                ('bRestartable', wintypes.BOOL)]


QUERY_LIMITED_INFORMATION, FORCE_SHUTDOWN, MORE_DATA = 0x1000, 1, 234


def windows_process_api():
    kernel, manager = ctypes.WinDLL('kernel32', use_last_error=True), ctypes.WinDLL('rstrtmgr')
    handle, dword, uint, flag, text, pointer = (wintypes.HANDLE, wintypes.DWORD, wintypes.UINT, wintypes.BOOL,
                                                wintypes.LPWSTR, ctypes.POINTER)
    for library, name, result, *arguments in (
        (kernel, 'OpenProcess', handle, dword, flag, dword),
        (kernel, 'QueryFullProcessImageNameW', flag, handle, dword, text, pointer(dword)),
        (kernel, 'CloseHandle', flag, handle),
        (manager, 'RmStartSession', dword, pointer(dword), dword, text),
        (manager, 'RmRegisterResources', dword, dword, uint, pointer(wintypes.LPCWSTR), uint, pointer(UniqueProcess),
         uint, pointer(wintypes.LPCWSTR)),
        (manager, 'RmGetList', dword, dword, pointer(uint), pointer(uint), pointer(ProcessInfo), pointer(dword)),
        (manager, 'RmShutdown', dword, dword, wintypes.ULONG, ctypes.c_void_p),
        (manager, 'RmEndSession', dword, dword),
    ):
        function = getattr(library, name)
        function.argtypes, function.restype = arguments, result
    return kernel, manager


def check_manager(status):
    if status:
        raise OSError(None, 'Windows Restart Manager', None, status) if os.name == 'nt' else OSError(status, 'Restart Manager')


@contextmanager
def restart_manager(program):
    """The documented way for an installer to find and close what uses a file. Only the helper file is registered."""
    kernel, manager = windows_process_api()
    session, key = wintypes.DWORD(), ctypes.create_unicode_buffer(33)
    check_manager(manager.RmStartSession(ctypes.byref(session), 0, key))
    try:
        files = (wintypes.LPCWSTR * 1)(os.path.realpath(program))
        check_manager(manager.RmRegisterResources(session, 1, files, 0, None, 0, None))
        yield kernel, manager, session
    finally:
        manager.RmEndSession(session)


def image_key(path):
    # Windows reports the real location of a running file, so follow linked folders and short names.
    return ntpath.normcase(os.path.realpath(path))


def runs_program(kernel, pid, wanted):
    process = kernel.OpenProcess(QUERY_LIMITED_INFORMATION, False, pid)
    if not process:
        return False
    try:
        path, size = ctypes.create_unicode_buffer(32768), wintypes.DWORD(32768)
        return bool(kernel.QueryFullProcessImageNameW(process, 0, path, ctypes.byref(size))) and image_key(path.value) == wanted
    finally:
        kernel.CloseHandle(process)


def session_users(kernel, manager, session, program):
    """[(pid, whether it runs this file)] for every process that uses it. A scanner may only have it open."""
    needed, count, reasons, rows = wintypes.UINT(), wintypes.UINT(), wintypes.DWORD(), None
    for _ in range(10):
        status = manager.RmGetList(session, ctypes.byref(needed), ctypes.byref(count), rows, ctypes.byref(reasons))
        if status != MORE_DATA:
            break
        count.value = needed.value + 2  # Another process may arrive in between.
        rows = (ProcessInfo * count.value)()
    check_manager(status)
    wanted = image_key(program)
    pids = [row.Process.dwProcessId for row in rows[:count.value]] if rows else []
    return [(pid, runs_program(kernel, pid, wanted)) for pid in pids]


def program_users(program):
    if not os.path.isfile(program):
        return []
    with restart_manager(program) as (kernel, manager, session):
        return session_users(kernel, manager, session, program)


def own_processes():
    # A one-file build is two processes. Uninstall can run from the installed program itself.
    return {os.getpid(), os.getppid()} if getattr(sys, 'frozen', False) else {os.getpid()}


def running_helpers(program):
    return {pid for pid, helper in program_users(program) if helper} - own_processes()


def program_running(program):
    return bool(running_helpers(program))


def ended(program, found):
    for _ in range(20):
        if not found & running_helpers(program):  # One that started since then is the caller's next round.
            return True
        time.sleep(0.25)
    return False


def shut_down(program):
    for _ in range(10):
        with restart_manager(program) as (kernel, manager, session):
            users = session_users(kernel, manager, session, program)
            if any(pid in own_processes() for pid, _ in users):
                return  # Windows would close this uninstaller too.
            if all(helper for _, helper in users):
                # Windows asks first and ends a program that does not answer. The helper has no window to ask.
                if users:
                    manager.RmShutdown(session, FORCE_SHUTDOWN, None)
                return
        time.sleep(0.5)  # An antivirus scan or Explorer has the file open. That passes, and is never ours to end.


def end_program(program):
    """Stop the helper that runs exactly this file and wait for it. Return whether there was one."""
    found = running_helpers(program)
    if not found:
        return False
    request = Path(program).with_name(STOP_REQUEST)
    try:
        with suppress(OSError):
            request.write_text('ForeverLink Setup asks the running helper to stop.\n', encoding='ascii')
        if not ended(program, found):
            shut_down(program)
            if not ended(program, found):
                raise ProgramRunning
    finally:
        with suppress(OSError):
            request.unlink(missing_ok=True)
    return True
