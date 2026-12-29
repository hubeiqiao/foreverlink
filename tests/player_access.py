"""Check that a player without administrator rights can use files that an elevated setup made.

python tests/player_access.py <path>...   Windows only. Prints "ok <name>" or "denied <name>" for each path.
"""
from contextlib import contextmanager
import ctypes
from ctypes import wintypes
import os
from pathlib import Path
import sys


@contextmanager
def without_administrator():
    """Act with the filtered token Windows gives the desktop and scheduled tasks of an administrator account."""
    kernel, security = ctypes.WinDLL('kernel32', use_last_error=True), ctypes.WinDLL('advapi32', use_last_error=True)
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    security.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    security.CreateRestrictedToken.argtypes = [
        wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p,
        wintypes.DWORD, ctypes.c_void_p, ctypes.POINTER(wintypes.HANDLE)]
    security.ImpersonateLoggedOnUser.argtypes = [wintypes.HANDLE]

    def check(ok):
        if not ok:
            raise ctypes.WinError(ctypes.get_last_error())

    full, filtered = wintypes.HANDLE(), wintypes.HANDLE()
    check(security.OpenProcessToken(kernel.GetCurrentProcess(), 0x02000000, ctypes.byref(full)))  # MAXIMUM_ALLOWED
    try:
        check(security.CreateRestrictedToken(full, 4, 0, None, 0, None, 0, None, ctypes.byref(filtered)))  # LUA_TOKEN
        try:
            check(security.ImpersonateLoggedOnUser(filtered))
            try:
                yield
            finally:
                check(security.RevertToSelf())
        finally:
            kernel.CloseHandle(filtered)
    finally:
        kernel.CloseHandle(full)


def denied(paths):
    found = []
    with without_administrator():
        for path in map(Path, paths):
            try:
                if path.is_dir():
                    os.listdir(path)
                else:
                    with path.open('rb'):
                        pass
            except PermissionError:
                found.append(path)
    return found


if __name__ == '__main__':
    blocked = denied(sys.argv[1:])
    for argument in sys.argv[1:]:
        print('denied' if Path(argument) in blocked else 'ok', Path(argument).name)
    raise SystemExit(bool(blocked))
