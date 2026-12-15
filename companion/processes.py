"""Start console helpers (tasklist, whoami, icacls, schtasks, luajit, node) without opening a window.

The companion runs in the background. On Windows every console program it
starts would otherwise get a console window of its own that flashes over the game.
"""
import ctypes
import ntpath
import os
import re
import subprocess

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
