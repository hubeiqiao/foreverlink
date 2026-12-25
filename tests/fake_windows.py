"""A stand-in for the Windows process API and Task Scheduler, so the stop logic runs on every system."""
import ctypes
import ntpath
import os
from types import SimpleNamespace
from unittest.mock import patch

ME, OTHER_USER = 'S-1-5-21-1-1001', 'S-1-5-21-1-1002'
DENIED, GONE = 5, 87


def number(handle):
    return getattr(handle, 'value', handle)


class FakeWindows:
    def __init__(self, *, task=None):
        """task is None when it does not exist, else 'running' or 'stopped'."""
        self.task, self.log = task, []
        self.processes, self.handles, self.texts = {}, {}, {}
        self.error, self.next = 0, 1000
        self.on_run = self.on_end = None
        self.end_status = 0
        self.add('setup.exe', pid=os.getpid())
        names = ('CreateToolhelp32Snapshot Process32FirstW Process32NextW OpenProcess QueryFullProcessImageNameW '
                 'TerminateProcess WaitForSingleObject GetCurrentProcess CloseHandle LocalFree').split()
        self.kernel = self.library(names)
        self.security = self.library(['OpenProcessToken', 'GetTokenInformation', 'ConvertSidToStringSidW'])

    def library(self, names):
        # ctypes functions accept argtypes and restype. Bound methods do not, plain functions do.
        return SimpleNamespace(**{name: (lambda *args, _call=getattr(self, name): _call(*args)) for name in names})

    def install(self, test, *, libraries=True):
        # Setup also checks folders and file owners through these libraries, for real on a Windows runner.
        api = (patch('ctypes.WinDLL', create=True, side_effect=lambda name, **_: self.kernel if name == 'kernel32' else self.security)
               if libraries else patch('processes.windows_process_api', return_value=(self.kernel, self.security)))
        for fake in (api,
                     patch('ctypes.get_last_error', create=True, side_effect=lambda: self.error),
                     patch('launch_agent.time.sleep')):
            fake.start()
            test.addCleanup(fake.stop)
        return self

    def add(self, path, *, parent=1, pid=None, user=ME, access='all', follows=False, on_end=None):
        """follows: exits by itself after its children, like the outer process of a one-file build."""
        if pid is None:
            self.next += 4
            pid = self.next
        self.processes[pid] = SimpleNamespace(pid=pid, parent=parent, path=str(path), user=user, access=access,
                                              follows=follows, on_end=on_end, alive=True, terminated=False)
        return pid

    def add_helper(self, path, **options):
        outer = self.add(path, follows=True, **options)
        return outer, self.add(path, parent=outer, **options)

    def alive(self, *pids):
        return [pid for pid in pids or self.processes if self.processes[pid].alive]

    def handle(self, target):
        self.next += 4
        self.handles[self.next] = target
        return self.next

    # Task Scheduler
    def schtasks(self, action, *args, allowed=(0,)):
        import launch_agent
        self.log.append(action)
        status = 0
        if self.task is None and action != '/Create':
            status = 0x80070002
        elif action == '/End':
            status = self.end_status or 0  # Real Windows also answers 0 for a task that has already ended.
            if not status and self.task == 'running':
                self.task = 'stopped'
                if self.on_end:
                    self.on_end()
        elif action == '/Run' and self.task == 'stopped':
            self.task = 'running'
            if self.on_run:
                self.on_run()
        elif action == '/Delete':
            self.task = None
        elif action == '/Create':
            self.task = self.task or 'stopped'
        if allowed is not None and status not in allowed:
            raise launch_agent.InstallError(f'schtasks {action} failed with exit status {status}')
        return SimpleNamespace(returncode=status, stdout=b'<Task/>', stderr=b'')

    # kernel32
    def CreateToolhelp32Snapshot(self, _flags, _pid):
        return self.handle([p for p in self.processes.values() if p.alive])

    def Process32FirstW(self, snapshot, entry):
        rows = self.handles[snapshot]
        if not rows:
            return 0
        row = rows.pop(0)
        entry = entry._obj
        entry.th32ProcessID, entry.th32ParentProcessID = row.pid, row.parent
        entry.szExeFile = ntpath.basename(row.path)
        return 1

    Process32NextW = Process32FirstW

    def OpenProcess(self, access, _inherit, pid):
        process = self.processes[pid]
        if not process.alive:
            self.error = GONE
        elif process.access == 'none' or (process.access == 'query' and access & 1):
            self.error = DENIED
        else:
            return self.handle(process)
        return None

    def QueryFullProcessImageNameW(self, handle, _flags, buffer, _size):
        buffer.value = self.handles[handle].path
        return 1

    def TerminateProcess(self, handle, _code):
        process = self.handles[handle]
        process.terminated = True
        if process.access == 'protected':
            self.error = DENIED
            return 0
        process.alive = False
        if process.on_end:
            process.on_end()
        return 1

    def WaitForSingleObject(self, handle, _wait):
        process = self.handles[handle]
        if process.follows and not any(p.alive for p in self.processes.values() if p.parent == process.pid):
            process.alive = False
        return 0x102 if process.alive else 0

    def GetCurrentProcess(self):
        return -1

    def CloseHandle(self, handle):
        del self.handles[number(handle)]
        return 1

    def LocalFree(self, text):
        self.texts.pop(number(text))

    # advapi32
    def OpenProcessToken(self, handle, _access, token):
        process = self.processes[os.getpid()] if handle == -1 else self.handles[handle]
        if process.user is None:
            self.error = DENIED
            return 0
        token._obj.value = self.handle(process.user)
        return 1

    def GetTokenInformation(self, token, _kind, buffer, _size, needed):
        needed._obj.value = 64
        if buffer is None:
            return 0
        ctypes.c_void_p.from_buffer(buffer).value = number(token)
        return 1

    def ConvertSidToStringSidW(self, sid, text):
        value = ctypes.create_unicode_buffer(self.handles[sid.value])
        text._obj.value = ctypes.addressof(value)
        self.texts[text._obj.value] = value
        return 1
