"""A stand-in for the Windows Restart Manager and Task Scheduler, so the stop logic runs on every system."""
import ntpath
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

FORCED, MORE_DATA, FAILED_SHUTDOWN = 1, 234, 351


def number(handle):
    return getattr(handle, 'value', handle)


class FakeWindows:
    def __init__(self, *, task=None):
        """task is None when it does not exist, else 'running' or 'stopped'."""
        self.task, self.enabled, self.xml, self.log = task, True, None, []
        self.processes, self.handles, self.sessions = {}, {}, {}
        self.next, self.manager_status = 1000, 0
        self.on_run = self.on_end = None
        self.end_status = 0
        self.add('setup.exe', pid=os.getpid())
        self.kernel = self.library('OpenProcess QueryFullProcessImageNameW CloseHandle')
        self.manager = self.library('RmStartSession RmRegisterResources RmGetList RmShutdown RmEndSession')

    def library(self, names):
        # ctypes functions accept argtypes and restype. Bound methods do not, plain functions do.
        return SimpleNamespace(**{name: (lambda *args, _call=getattr(self, name): _call(*args)) for name in names.split()})

    def install(self, test, *, libraries=True):
        # Setup also checks folders and file owners through kernel32, for real on a Windows runner.
        api = (patch('ctypes.WinDLL', create=True, side_effect=lambda name, **_: self.kernel if name == 'kernel32' else self.manager)
               if libraries else patch('processes.windows_process_api', return_value=(self.kernel, self.manager)))
        for fake in (api, patch('launch_agent.time.sleep')):
            fake.start()
            test.addCleanup(fake.stop)
        return self

    def add(self, path, *, parent=1, pid=None, access='all', follows=False, obeys=False, holds=None, on_end=None):
        """follows: exits by itself after its children, like the outer process of a one-file build.
        obeys: ends by itself when setup asks. holds: has this file open without running it."""
        if pid is None:
            self.next += 4
            pid = self.next
        self.processes[pid] = SimpleNamespace(pid=pid, parent=parent, path=str(path), access=access, obeys=obeys,
                                              holds=str(holds or path), follows=follows, on_end=on_end, alive=True, forced=False)
        return pid

    def add_helper(self, path, **options):
        outer = self.add(path, follows=True, **options)
        return outer, self.add(path, parent=outer, **options)

    def alive(self, *pids):
        return [pid for pid in pids or self.processes if self.processes[pid].alive]

    def settle(self):
        for process in list(self.processes.values()):
            if process.alive and (
                    process.obeys and Path(process.path).with_name('stop-request').exists() or
                    process.follows and not any(p.alive for p in self.processes.values() if p.parent == process.pid)):
                self.end(process)

    def end(self, process):
        process.alive = False
        if process.on_end:
            process.on_end()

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
        elif action == '/Change':
            self.enabled = args == ('/ENABLE',)
        elif action == '/Run' and not self.enabled:
            status = 0x80041326
        elif action == '/Run' and self.task == 'stopped':
            self.task = 'running'
            if self.on_run:
                self.on_run()
        elif action == '/Delete':
            self.task = None
        elif action == '/Create':
            self.task, self.enabled = self.task or 'stopped', True
            self.xml = Path(args[args.index('/XML') + 1]).read_text(encoding='utf-16')
        if allowed is not None and status not in allowed:
            raise launch_agent.InstallError(f'schtasks {action} failed with exit status {status}')
        xml = self.xml or '<Task/>'
        if not self.enabled:  # Windows writes this setting into the saved task.
            xml = xml.replace('<Task/>', '<Task><Settings/></Task>').replace('<Settings/>', '<Settings></Settings>')
            xml = xml.replace('</Settings>', '<Enabled>false</Enabled></Settings>')
        return SimpleNamespace(returncode=status, stdout=xml.encode('utf-16'), stderr=b'')

    # Restart Manager
    def RmStartSession(self, session, _flags, _key):
        if self.manager_status:
            return self.manager_status
        self.next += 4
        self.sessions[self.next] = None
        session._obj.value = self.next
        return 0

    def RmRegisterResources(self, session, count, files, applications, _processes, services, _names):
        assert (count, applications, services) == (1, 0, 0), 'only the helper file may be registered'
        self.sessions[number(session)] = files[0]
        return 0

    def users(self, session):
        self.settle()
        file = ntpath.normcase(self.sessions[number(session)])
        return [p for p in self.processes.values() if p.alive and ntpath.normcase(p.holds) == file]

    def RmGetList(self, session, needed, count, rows, _reasons):
        users = self.users(session)
        needed._obj.value = len(users)
        if len(users) > count._obj.value:
            return MORE_DATA
        for row, process in zip(rows or (), users):
            row.Process.dwProcessId = process.pid
        count._obj.value = len(users)
        return 0

    def RmShutdown(self, session, flags, _callback):
        users = self.users(session)
        assert flags == FORCED
        assert not {os.getpid(), os.getppid()} & {p.pid for p in users}, 'setup would end itself'
        assert all(p.path == p.holds for p in users), 'another program would be ended'
        for process in users:
            if process.access != 'protected' and process.alive:
                process.forced = True
                self.end(process)
        return 0 if not self.users(session) else FAILED_SHUTDOWN

    def RmEndSession(self, session):
        del self.sessions[number(session)]
        return 0

    # kernel32
    def OpenProcess(self, access, _inherit, pid):
        assert access == 0x1000, 'only the file name of a process may be read'
        process = self.processes[pid]
        if not process.alive or process.access == 'none':
            return None
        self.next += 4
        self.handles[self.next] = process
        return self.next

    def QueryFullProcessImageNameW(self, handle, _flags, buffer, _size):
        buffer.value = self.handles[handle].path
        return 1

    def CloseHandle(self, handle):
        del self.handles[number(handle)]
        return 1
