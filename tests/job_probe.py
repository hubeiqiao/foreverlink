"""Temporary: list the processes in the container of the package this runs in."""
import ctypes
import json
import os
import sys
from ctypes import wintypes


class Pids(ctypes.Structure):
    _fields_ = [('assigned', wintypes.DWORD), ('count', wintypes.DWORD), ('pids', ctypes.c_size_t * 512)]


found, kernel = Pids(), ctypes.WinDLL('kernel32', use_last_error=True)
ok = kernel.QueryInformationJobObject(None, 3, ctypes.byref(found), ctypes.sizeof(found), None)
with open(sys.argv[1] + '.tmp', 'w') as out:
    json.dump({'ok': ok, 'error': ctypes.get_last_error(), 'self': os.getpid(), 'parent': os.getppid(),
               'pids': list(found.pids[:found.count])}, out)
os.replace(sys.argv[1] + '.tmp', sys.argv[1])
