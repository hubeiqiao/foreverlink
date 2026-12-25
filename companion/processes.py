"""Start console helpers (tasklist, whoami, icacls, schtasks, luajit, node) without opening a window.

The companion runs in the background. On Windows every console program it
starts would otherwise get a console window of its own that flashes over the game.
"""
from contextlib import ExitStack
import ctypes
from ctypes import wintypes
import ntpath
import os
import re
import subprocess
import sys
import time

CREATE_NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)
SID = re.compile(rb'S-1-(?:\d+-)+\d+')


def hide_task_console(argv):
    """Called only by the Windows one-file build, before starting any workers."""
    if argv[:1] != ['--companion'] or '--autostart-log' not in argv:
        return
    kernel = ctypes.windll.kernel32
    kernel.GetConsoleWindow.restype = ctypes.c_void_p
    window = kernel.GetConsoleWindow()
    if not window:
        return
    # The one-file bootloader waits in the same console as its Python child.
    # A shell or any other attached process makes this a shared terminal.
    pids = (ctypes.c_uint32 * 2)()
    count = kernel.GetConsoleProcessList(pids, len(pids))
    if 0 < count <= len(pids) and os.getpid() in pids[:count] and set(pids[:count]) <= {os.getpid(), os.getppid()}:
        ctypes.windll.user32.ShowWindow(ctypes.c_void_p(window), 0)  # SW_HIDE


def hidden(options):
    if os.name != 'nt':
        return options
    return {**options, 'creationflags': options.get('creationflags', 0) | CREATE_NO_WINDOW}


def run(args, **options):
    return subprocess.run(args, **hidden(options))


def check_output(args, **options):
    return subprocess.check_output(args, **hidden(options))


def windows_utility(name):
    """Resolve a Windows inbox utility through the OS, independent of PATH and environment."""
    buffer = ctypes.create_unicode_buffer(32768)
    size = ctypes.windll.kernel32.GetSystemDirectoryW(buffer, len(buffer))
    if not 0 < size < len(buffer) or not ntpath.isabs(buffer.value):
        raise OSError('Could not resolve the Windows system directory.')
    return ntpath.normpath(ntpath.join(buffer.value, name + '.exe'))


def windows_sid():
    """The current account's SID from `whoami /user`, whatever the console code page or account name."""
    output = check_output([windows_utility('whoami'), '/user', '/fo', 'csv', '/nh'], stderr=subprocess.DEVNULL)
    # The SID is ASCII in every code page. Drop UTF-16 padding instead of guessing the encoding.
    found = SID.findall(output.replace(b'\0', b''))
    if not found:
        raise ValueError('Could not identify the Windows account for private settings.')
    return found[-1].decode('ascii')


class ProgramRunning(Exception):
    """A process of this program runs and Windows does not let us end it."""


class ProcessEntry(ctypes.Structure):
    _fields_ = [('dwSize', wintypes.DWORD), ('cntUsage', wintypes.DWORD), ('th32ProcessID', wintypes.DWORD),
                ('th32DefaultHeapID', ctypes.c_size_t), ('th32ModuleID', wintypes.DWORD), ('cntThreads', wintypes.DWORD),
                ('th32ParentProcessID', wintypes.DWORD), ('pcPriClassBase', wintypes.LONG), ('dwFlags', wintypes.DWORD),
                ('szExeFile', wintypes.WCHAR * 260)]


QUERY, END = 0x1000, 0x1000 | 0x0001 | 0x100000  # QUERY_LIMITED_INFORMATION, plus TERMINATE and SYNCHRONIZE


def windows_process_api():
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    security = ctypes.WinDLL('advapi32', use_last_error=True)
    handle, dword, flag, pointer = wintypes.HANDLE, wintypes.DWORD, wintypes.BOOL, ctypes.POINTER
    for library, name, result, *arguments in (
        (kernel, 'CreateToolhelp32Snapshot', handle, dword, dword),
        (kernel, 'Process32FirstW', flag, handle, pointer(ProcessEntry)),
        (kernel, 'Process32NextW', flag, handle, pointer(ProcessEntry)),
        (kernel, 'OpenProcess', handle, dword, flag, dword),
        (kernel, 'QueryFullProcessImageNameW', flag, handle, dword, wintypes.LPWSTR, pointer(dword)),
        (kernel, 'TerminateProcess', flag, handle, wintypes.UINT),
        (kernel, 'WaitForSingleObject', dword, handle, dword),
        (kernel, 'GetCurrentProcess', handle),
        (kernel, 'CloseHandle', flag, handle),
        (kernel, 'LocalFree', ctypes.c_void_p, ctypes.c_void_p),
        (security, 'OpenProcessToken', flag, handle, dword, pointer(handle)),
        (security, 'GetTokenInformation', flag, handle, ctypes.c_int, ctypes.c_void_p, dword, pointer(dword)),
        (security, 'ConvertSidToStringSidW', flag, ctypes.c_void_p, pointer(ctypes.c_void_p)),
    ):
        function = getattr(library, name)
        function.argtypes, function.restype = arguments, result
    return kernel, security


def process_owner(kernel, security, process):
    """The SID of the account a process runs as, or None when Windows does not tell us."""
    token, size, text = wintypes.HANDLE(), wintypes.DWORD(), ctypes.c_void_p()
    if not security.OpenProcessToken(process, 0x0008, ctypes.byref(token)):  # TOKEN_QUERY
        return None
    try:
        security.GetTokenInformation(token, 1, None, 0, ctypes.byref(size))  # TokenUser
        if size.value < ctypes.sizeof(ctypes.c_void_p):
            return None
        user = ctypes.create_string_buffer(size.value)
        if not security.GetTokenInformation(token, 1, user, size, ctypes.byref(size)):
            return None
        # TOKEN_USER starts with a pointer to the SID, which lies in the same buffer.
        if not security.ConvertSidToStringSidW(ctypes.c_void_p.from_buffer(user), ctypes.byref(text)):
            return None
        try:
            return ctypes.wstring_at(text.value)
        finally:
            kernel.LocalFree(text)
    finally:
        kernel.CloseHandle(token)


def image_key(path):
    # Windows reports the real location of a running file, so follow linked folders and short names.
    return ntpath.normcase(os.path.realpath(path))


def program_processes(stack, program):
    """Open every process of the current user that runs exactly this file, except our own.

    Returns (pid, parent pid, handle, whether the handle may end it). Each check is made on the
    returned handle, which keeps naming the same process even if Windows reuses the number.
    """
    kernel, security = windows_process_api()
    wanted, name = image_key(program), ntpath.basename(str(program)).lower()
    me = process_owner(kernel, security, kernel.GetCurrentProcess())
    # A one-file build is two processes. Uninstall can run from the installed program itself.
    own = {os.getpid(), os.getppid()} if getattr(sys, 'frozen', False) else {os.getpid()}
    snapshot = kernel.CreateToolhelp32Snapshot(0x2, 0)  # TH32CS_SNAPPROCESS
    if snapshot in (None, ctypes.c_void_p(-1).value):
        raise ctypes.WinError(ctypes.get_last_error())
    entry, listed = ProcessEntry(dwSize=ctypes.sizeof(ProcessEntry)), []
    try:
        more = kernel.Process32FirstW(snapshot, ctypes.byref(entry))
        while more:
            # The name only decides which processes are worth opening. The full path below decides the rest.
            if entry.szExeFile.lower() == name and entry.th32ProcessID not in own:
                listed.append((entry.th32ProcessID, entry.th32ParentProcessID))
            more = kernel.Process32NextW(snapshot, ctypes.byref(entry))
    finally:
        kernel.CloseHandle(snapshot)

    found = []
    for pid, parent in listed:
        for access in (END, QUERY):
            if process := kernel.OpenProcess(access, False, pid):
                break
        else:
            continue  # It has ended, or it belongs to an account we cannot look into.
        stack.callback(kernel.CloseHandle, process)
        path, size = ctypes.create_unicode_buffer(32768), wintypes.DWORD(32768)
        if not kernel.QueryFullProcessImageNameW(process, 0, path, ctypes.byref(size)) or image_key(path.value) != wanted:
            continue
        owner = process_owner(kernel, security, process)
        if owner is None or owner == me:
            found.append((pid, parent, process, access == END and owner is not None))
    return kernel, found


def program_running(program):
    with ExitStack() as stack:
        return bool(program_processes(stack, program)[1])


def end_program(program):
    """End the current user's processes of exactly this file and wait for them. Return whether there were any."""
    with ExitStack() as stack:
        kernel, found = program_processes(stack, program)
        if not all(allowed for *_, allowed in found):
            raise ProgramRunning

        def alive(process, wait=0):
            return kernel.WaitForSingleObject(process, wait) != 0

        everyone = [process for _, _, process, _ in found]
        pids = {pid for pid, *_ in found}
        # The outer process of a one-file build deletes its unpacked files and exits once the inner one is gone.
        inner = [process for _, parent, process, _ in found if parent in pids]
        for group, seconds in ((inner, 5), (everyone, 10)):
            for process in group:
                if alive(process) and not kernel.TerminateProcess(process, 1) and alive(process, 1000):
                    raise ProgramRunning
            deadline = time.monotonic() + (seconds if group else 0)
            for process in everyone:
                alive(process, max(0, int((deadline - time.monotonic()) * 1000)))
        if any(map(alive, everyone)):
            raise ProgramRunning
        return bool(found)
