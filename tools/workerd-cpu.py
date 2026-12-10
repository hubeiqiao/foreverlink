"""Report CPU nanoseconds from the local workerd process for a serialized replay."""
import ctypes
from pathlib import Path
import sys


if sys.platform == 'darwin':
    libproc = ctypes.CDLL('/usr/lib/libproc.dylib', use_errno=True)
    libproc.proc_pid_rusage.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_void_p)
    libproc.proc_pid_rusage.restype = ctypes.c_int
    timebase = (ctypes.c_uint32 * 2)()
    if ctypes.CDLL('/usr/lib/libSystem.B.dylib').mach_timebase_info(ctypes.byref(timebase)):
        raise OSError('Cannot determine the Mach timebase')

    def cpu_time(pid):
        # rusage_info_v0 begins with a 16-byte UUID, followed by user and system CPU in Mach ticks.
        info = (ctypes.c_uint64 * 16)()
        if libproc.proc_pid_rusage(pid, 0, ctypes.byref(info)):
            raise OSError(ctypes.get_errno(), 'Cannot sample workerd CPU')
        return (info[2] + info[3]) * timebase[0] // timebase[1]

elif sys.platform == 'linux':
    def cpu_time(pid):
        # schedstat accounts CPU running time in ns for each live thread.
        total = 0
        for task in Path(f'/proc/{pid}/task').iterdir():
            try:
                total += int((task / 'schedstat').read_text().split()[0])
            except FileNotFoundError:
                continue
        return total

else:
    raise SystemExit('Local workerd CPU sampling requires macOS or Linux')


for sample in sys.stdin:
    print(cpu_time(int(sample)), flush=True)
