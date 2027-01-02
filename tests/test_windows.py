"""Windows-only paths exercised with synthetic data (issue #1): SID lookup, hidden consoles and Cloud gear sync."""
from contextlib import nullcontext, redirect_stderr
import ctypes
from functools import partial
from io import StringIO
import json
import os
from pathlib import Path
import shutil
import re
import queue  # noqa: F401  Loaded before a test fakes the clock, or it would keep the fake one.
import subprocess
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, Mock, patch
from urllib.error import HTTPError, URLError
import uuid
import xml.etree.ElementTree as ET

import cloud_client
import companion
import launch_agent
import live
import pair_page
import processes
import wow_paths
from tests.fake_windows import FakeWindows

TOKEN = 'synthetic-upload-secret-'.ljust(64, 'x')
SID = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
# Patching os.name itself would turn every Path into a WindowsPath on macOS and Linux.
WINDOWS_OS = SimpleNamespace(**{**vars(os), 'name': 'nt'})
POSIX_OS = SimpleNamespace(**{**vars(os), 'name': 'posix'})


def inbox(name):
    return rf'C:\Windows\System32\{name}.exe'


def fake_alias(name, realm):
    return f'id-{name}'


class WindowsSidTest(unittest.TestCase):
    def sid_from(self, output):
        with patch.object(processes, 'windows_utility', side_effect=inbox), \
                patch.object(processes.subprocess, 'check_output', return_value=output) as command:
            sid = processes.windows_sid()
        self.assertEqual(command.call_args.args[0], [inbox('whoami'), '/user', '/fo', 'csv', '/nh'])
        return sid

    def test_reads_sid_from_whoami_csv_in_any_code_page(self):
        outputs = [
            b'"pc\\synthetic","' + SID.encode() + b'"\r\n',
            b'\r\n"pc\\synthetic","' + SID.encode() + b'"\r\n',
            # A localized account name in the OEM code page (cp857 bytes are not valid UTF-8 or cp1254).
            b'"pc\\y\x81n\x8d\x9e","' + SID.encode() + b'"\r\n',
            '"pc\\synthetic","{}"\r\n'.format(SID).encode('utf-16-le'),
            # An account name that itself looks like a SID: the SID column is the last one.
            b'"pc\\S-1-2-3","' + SID.encode() + b'"\r\n',
        ]
        for output in outputs:
            self.assertEqual(self.sid_from(output), SID)

    def test_missing_sid_is_a_clear_error(self):
        for output in (b'', b'\r\n', b'"pc\\synthetic"\r\n', b'ERROR: Access denied.\r\n'):
            with self.assertRaisesRegex(ValueError, 'Windows account'):
                self.sid_from(output)

    def test_private_config_uses_sid_and_hides_consoles(self):
        calls = []

        def run(args, **options):
            calls.append((args, options))
            return subprocess.CompletedProcess(args, 0)

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'forever.config.json'
            with patch.object(cloud_client, 'os', WINDOWS_OS), patch.object(processes, 'os', WINDOWS_OS), \
                    patch.object(processes, 'windows_utility', side_effect=inbox), \
                    patch.object(processes.subprocess, 'check_output',
                                 return_value=b'\r\n"pc\\y\x81n","' + SID.encode() + b'"\r\n') as whoami, \
                    patch.object(processes.subprocess, 'run', side_effect=run):
                cloud_client.write_private_config(path, {'cloud': True})
            self.assertEqual(json.loads(path.read_text(encoding='utf-8')), {'cloud': True})
        self.assertEqual(whoami.call_args.kwargs['creationflags'] & processes.CREATE_NO_WINDOW, processes.CREATE_NO_WINDOW)
        (args, options), = calls
        self.assertEqual(args[0], inbox('icacls'))
        self.assertEqual(args[-1], f'*{SID}:(F)')
        self.assertEqual(options['creationflags'] & processes.CREATE_NO_WINDOW, processes.CREATE_NO_WINDOW)


    def test_acl_failure_never_writes_a_credential(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'forever.config.json'
            path.write_text('existing', encoding='utf-8')
            def failed(command, **options):
                self.assertTrue(options['check'])
                self.assertEqual(Path(command[1]).read_bytes(), b'')
                raise subprocess.CalledProcessError(5, command)
            with patch.object(cloud_client, 'os', WINDOWS_OS), \
                    patch.object(processes, 'windows_sid', return_value=SID), \
                    patch.object(processes, 'windows_utility', side_effect=inbox), \
                    patch.object(processes, 'run', side_effect=failed):
                with self.assertRaises(subprocess.CalledProcessError):
                    cloud_client.write_private_config(path, {'cloud_token': TOKEN})
            self.assertEqual(path.read_text(encoding='utf-8'), 'existing')
            self.assertEqual(list(path.parent.iterdir()), [path])


class WindowsLinkTests(unittest.TestCase):
    def setUp(self):
        self.kernel, self.security = Mock(), Mock()
        self.kernel.CreateFileW.return_value = 77
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.target = Path(scratch.name).resolve()
        probe = patch('tempfile.NamedTemporaryFile', wraps=tempfile.NamedTemporaryFile)
        self.probe = probe.start()
        self.addCleanup(probe.stop)
        self.owner = SID
        self.enabled = False

        def attributes(handle, kind, buffer, size):
            buffer._obj[0] = 16  # FILE_ATTRIBUTE_DIRECTORY
            return 1

        def get_owner(handle, kind, flags, owner, *args):
            self.assertEqual((handle.value, kind, flags), (77, 1, 1))
            owner._obj.value = 123
            return 0

        def stringify(owner, text):
            text._obj.value = self.owner
            return 1

        def membership(token, owner, enabled):
            self.assertIsNone(token)
            self.assertEqual(owner.value, 123)
            self.assertFalse(self.kernel.LocalFree.called, 'owner pointer outlived its security descriptor')
            enabled._obj.value = self.enabled
            return 1

        self.kernel.GetFileInformationByHandleEx.side_effect = attributes
        self.security.GetSecurityInfo.side_effect = get_owner
        self.security.ConvertSidToStringSidW.side_effect = stringify
        self.security.CheckTokenMembership.side_effect = membership
        for mock in (patch('ctypes.WinDLL', create=True,
                           side_effect=lambda name, **kw: self.kernel if name == 'kernel32' else self.security),
                     patch('wow_paths.current_sid', return_value=SID)):
            mock.start()
            self.addCleanup(mock.stop)

    def test_writable_sync_folder_works_even_when_reopening_the_directory_is_denied(self):
        # windows-latest denied FILE_ADD_FILE on the directory handle even though
        # the same process could create files inside the resolved target.
        self.kernel.ReOpenFile.side_effect = PermissionError(13, 'Access denied')
        existing = self.target / 'keep.tmp'
        existing.write_bytes(b'existing')
        with wow_paths.windows_folder(self.target, owned=True):
            self.probe.assert_called_once()
            self.assertEqual(self.probe.call_args.kwargs['dir'], self.target)
            self.kernel.CloseHandle.assert_not_called()
            self.assertEqual(list(self.target.iterdir()), [existing])
            self.assertEqual(existing.read_bytes(), b'existing')
        self.kernel.CloseHandle.assert_called_once_with(77)

    def test_ordinary_folders_do_not_check_owner_or_request_write_access(self):
        with wow_paths.windows_folder('C:/Program Files/World of Warcraft/_forever_/Interface/AddOns'):
            pass
        self.assertEqual(self.kernel.CreateFileW.call_args.args[1], 0x80)
        self.security.GetSecurityInfo.assert_not_called()
        self.probe.assert_not_called()

    def test_enabled_admin_can_use_admin_owned_sync_target_but_not_private_config(self):
        self.owner, self.enabled = 'S-1-5-32-544', True
        with wow_paths.windows_folder(self.target, owned=True):
            pass
        self.security.CheckTokenMembership.assert_called_once()
        self.assertFalse(wow_paths.windows_owned(77))
        self.assertEqual(self.security.CheckTokenMembership.call_count, 1)
        self.probe.assert_called_once()

    def test_disabled_admin_sid_is_not_membership(self):
        self.owner = 'S-1-5-32-544'
        with self.assertRaisesRegex(PermissionError, 'Administrators'):
            with wow_paths.windows_folder(self.target, owned=True):
                self.fail('disabled token accepted')
        self.probe.assert_not_called()

    def test_another_owner_is_rejected_even_if_the_user_is_an_admin(self):
        self.owner, self.enabled = 'S-1-5-18', True
        with self.assertRaisesRegex(PermissionError, 'owner'):
            with wow_paths.windows_folder(self.target, owned=True):
                self.fail('unrelated owner accepted')
        self.probe.assert_not_called()
        self.security.CheckTokenMembership.assert_not_called()

    def test_win32_errors_preserve_the_failing_check_and_status(self):
        def win_error(code):
            error = PermissionError(13, 'Access denied')
            error.winerror = code
            return error

        with patch('ctypes.WinError', create=True, side_effect=win_error), \
                patch('ctypes.get_last_error', create=True, return_value=5):
            self.security.GetSecurityInfo.side_effect = None
            self.security.GetSecurityInfo.return_value = 1314
            with self.assertRaises(PermissionError) as failed:
                with wow_paths.windows_folder(self.target, owned=True):
                    self.fail('owner lookup failure accepted')
            self.assertIn('GetSecurityInfo', wow_paths.failure_detail(failed.exception))
            self.assertIn('WinError 1314', wow_paths.failure_detail(failed.exception))
            self.security.GetSecurityInfo.return_value = 0
            self.probe.side_effect = win_error(5)
            with self.assertRaises(PermissionError) as denied:
                with wow_paths.windows_folder(self.target, owned=True):
                    self.fail('write probe failure accepted')
            self.assertIn('temporary file', wow_paths.failure_detail(denied.exception))
            self.assertIn('WinError 5', wow_paths.failure_detail(denied.exception))

    def test_both_accepted_owners_still_need_write_access(self):
        self.enabled = True
        self.probe.side_effect = PermissionError(13, 'Permission denied')
        for self.owner in (SID, 'S-1-5-32-544'):
            self.kernel.reset_mock()
            with self.subTest(owner=self.owner), self.assertRaisesRegex(PermissionError, 'write'):
                with wow_paths.windows_folder(self.target, owned=True):
                    self.fail('read-only folder accepted')
            self.kernel.CloseHandle.assert_called_once_with(77)

    def test_temporary_file_cleanup_failure_rejects_the_target_and_releases_the_handle(self):
        self.probe.return_value = MagicMock()
        self.probe.return_value.__exit__.side_effect = PermissionError(13, 'Permission denied')
        with self.assertRaisesRegex(PermissionError, 'temporary file') as failed:
            with wow_paths.windows_folder(self.target, owned=True):
                self.fail('temporary file cleanup failure accepted')
        self.assertIn('Errno 13', wow_paths.failure_detail(failed.exception))
        self.kernel.CloseHandle.assert_called_once_with(77)


class StopHelperTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.home = Path(scratch.name).resolve() / 'ForeverLink'
        self.home.mkdir()
        self.exe = self.home / 'ForeverLink.exe'
        self.exe.touch()

    def windows(self, **options):
        return FakeWindows(**options).install(self)

    def stop(self, windows, program=None):
        try:
            launch_agent.stop_windows_helper(windows.schtasks, program or self.exe)
        finally:
            self.assertEqual((windows.handles, windows.sessions), ({}, {}), 'leaked handles')
            self.assertEqual([file.name for file in self.home.iterdir()], ['ForeverLink.exe'])

    def test_ends_both_processes_of_an_old_helper_after_the_launcher(self):
        windows = self.windows(task='running')
        outer, inner = windows.add_helper(self.exe)
        windows.on_end = lambda: self.assertEqual(windows.alive(outer, inner), [outer, inner])
        self.stop(windows)
        self.assertEqual(windows.alive(outer, inner), [])
        self.assertEqual(windows.task, 'stopped')

    def test_a_helper_that_obeys_the_request_is_never_forced(self):
        windows = self.windows(task='running')
        helper = windows.add_helper(self.exe, obeys=True)
        self.stop(windows)
        self.assertEqual(windows.alive(*helper), [])
        self.assertFalse(any(windows.processes[pid].forced for pid in helper))

    def test_never_touches_another_program_or_copy(self):
        windows = self.windows(task='running')
        others = [windows.add(self.home.parent / 'Copy/ForeverLink.exe'), windows.add(self.home / 'Other.exe'),
                  windows.add(self.home.parent / 'ForeverLinkSetup.exe')]
        helper = windows.add(self.exe)
        self.stop(windows)
        self.assertEqual(windows.alive(helper), [])
        self.assertEqual(windows.alive(*others), others)

    def test_nothing_is_forced_while_another_program_uses_the_file(self):
        for options in ({'path': 'scanner.exe'}, {'path': 'unknown.exe', 'access': 'none'}):
            with self.subTest(**options):
                windows = self.windows(task='running')
                scanner = windows.add(options.pop('path'), holds=self.exe, **options)
                self.stop(windows)  # Not a helper, so there is nothing to stop.
                helper = windows.add_helper(self.exe)
                with self.assertRaises(launch_agent.HelperRunning):
                    self.stop(windows)
                self.assertEqual(windows.alive(scanner, *helper), [scanner, *helper])
                # A scan that ends in time does not get in the way.
                windows.kernel.OpenProcess = lambda *args, left=[6]: self.finish(windows, scanner, left) or windows.OpenProcess(*args)
                self.stop(windows)
                self.assertEqual(windows.alive(*helper), [])

    @staticmethod
    def finish(windows, scanner, left):
        left[0] -= 1
        if not left[0]:
            windows.processes[scanner].alive = False

    def test_uninstall_from_the_installed_program_asks_and_never_ends_itself(self):
        windows = self.windows(task='running')
        own = [windows.add(self.exe, pid=os.getppid()), windows.add(self.exe, pid=os.getpid(), parent=os.getppid())]
        helper = windows.add_helper(self.exe, obeys=True)
        with patch.object(sys, 'frozen', True, create=True):
            self.stop(windows)
            self.assertEqual(windows.alive(*helper, *own), own)
            stuck = windows.add(self.exe)
            with self.assertRaises(launch_agent.HelperRunning):
                self.stop(windows)
        self.assertEqual(windows.alive(stuck, *own), [stuck, *own])

    def test_follows_a_linked_home_folder(self):
        link = self.home.with_name('Linked')
        try:
            link.symlink_to(self.home, target_is_directory=True)
        except OSError:
            self.skipTest('Windows symlink creation requires Developer Mode or privilege')
        windows = self.windows(task='running')
        helper = windows.add(self.exe)
        self.stop(windows, link / 'ForeverLink.exe')
        self.assertEqual(windows.alive(helper), [])

    def test_catches_a_helper_that_comes_back(self):
        windows = self.windows(task='running')

        def restarted():
            windows.task = 'running'
            windows.add(self.exe)
        windows.add(self.exe, on_end=restarted)
        self.stop(windows)
        self.assertEqual([p for p in windows.processes.values() if p.alive and p.path == str(self.exe)], [])
        self.assertEqual(windows.task, 'stopped')

        def again():
            windows.add(self.exe, on_end=again)
        again()
        with self.assertRaises(launch_agent.HelperRunning):
            self.stop(windows)

    def test_a_helper_that_windows_does_not_end_is_reported(self):
        windows = self.windows(task='running')
        helper = windows.add(self.exe, access='protected')
        with self.assertRaises(launch_agent.HelperRunning):
            self.stop(windows)
        self.assertEqual(windows.alive(helper), [helper])
        self.assertEqual(windows.log.count('/End'), 1)

    def test_a_removed_program_file_needs_no_stop(self):
        self.exe.unlink()
        self.assertFalse(processes.end_program(self.exe))

    def test_a_restart_manager_failure_is_not_taken_for_a_stopped_helper(self):
        windows = self.windows(task='stopped')
        windows.add(self.exe)
        windows.manager_status = 121
        with self.assertRaises(OSError):
            self.stop(windows)

    def test_a_task_that_cannot_be_ended_blames_the_helper_only_when_it_runs(self):
        windows = self.windows(task='running')
        windows.end_status = 0x80070005
        with self.assertRaises(launch_agent.InstallError) as failed:
            self.stop(windows)
        self.assertNotIsInstance(failed.exception, launch_agent.HelperRunning)
        helper = windows.add(self.exe)
        with self.assertRaises(launch_agent.HelperRunning):
            self.stop(windows)
        self.assertEqual(windows.alive(helper), [helper])


class StopRequestTest(unittest.TestCase):
    """The running helper's side: a real process that ends when setup asks."""

    def test_the_helper_and_its_worker_end_after_a_new_request_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            request = home / processes.STOP_REQUEST
            request.write_text('left over from an earlier setup')
            os.utime(request, (1, 1))
            script = home / 'helper.py'
            script.write_text(f"""import multiprocessing, sys, time
from pathlib import Path
sys.path.insert(0, {str(Path(processes.__file__).parent)!r})
import processes

if __name__ == '__main__':
    processes.obey_stop_requests(Path({tmp!r}), interval=0.05)
    worker = multiprocessing.get_context('spawn').Process(target=time.sleep, args=(60,), daemon=True)
    worker.start()
    print(worker.pid, flush=True)
    time.sleep(60)
""", encoding='utf-8')
            helper = subprocess.Popen([sys.executable, str(script)], stdout=subprocess.PIPE, text=True)
            self.addCleanup(helper.stdout.close)
            self.addCleanup(helper.wait)
            self.addCleanup(helper.kill)
            self.assertTrue(int(helper.stdout.readline()))
            time.sleep(0.5)
            self.assertIsNone(helper.poll(), 'an old request stopped a new helper')
            request.write_text('stop')
            self.assertEqual(helper.wait(20), 0)
            # The worker inherited the pipe, so its end closes only when both are gone.
            self.assertEqual(helper.stdout.read(), '')


@unittest.skipUnless(os.name == 'nt', 'needs Windows')
class RealWindowsTest(unittest.TestCase):
    """Runs on the Windows CI runner against the real whoami and tasklist."""

    def make_probe(self):
        """A program that starts itself again as a child, both running until ended, like a one-file build."""
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        home = Path(scratch.name) / "Test & O'Brien 测试"
        home.mkdir()
        base = Path(sys.base_prefix)
        exe = home / 'python.exe'
        for source in (base / 'python.exe', *base.glob('*.dll')):
            shutil.copy(source, home)
        # A copied interpreter finds its library through this file. A scheduled task gets no environment from us.
        name = f'python{sys.version_info.major}{sys.version_info.minor}._pth'
        (home / name).write_text(f'{base / "Lib"}\n{base / "DLLs"}\n', encoding='utf-8')
        probe = home / 'probe.py'
        probe.write_text("""import subprocess, sys, time
from pathlib import Path
if sys.argv[1] != 'child':
    child = subprocess.Popen([sys.executable, __file__, 'child'])
    Path(__file__).with_name('started').write_text('')
    sys.exit(child.wait())
time.sleep(600)
""", encoding='utf-8')
        self.addCleanup(processes.end_program, exe)  # Before the folder is deleted, also after a failure.
        return exe, [str(exe), str(probe), '--config', str(home / 'config.json')], home / 'output.log'

    def wait_for_probe(self, exe):
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            pids = [pid for pid, helper in processes.program_users(exe) if helper]
            if len(pids) == 2 and exe.with_name('started').exists():
                return pids
            time.sleep(0.25)
        self.fail(f'The probe never ran as two processes, found {len(pids)}.')

    def check_stopped(self, exe, call):
        replacement = exe.with_name('new.exe')
        replacement.write_bytes(b'new')
        with self.assertRaises(PermissionError):  # The incident: the program file is locked while it runs.
            replacement.replace(exe)
        launch_agent.stop_windows_helper(call, exe)
        self.assertFalse(processes.program_running(exe))
        replacement.replace(exe)
        self.assertEqual(exe.read_bytes(), b'new')

    def test_real_helper_that_outlives_its_outer_process_is_stopped(self):
        exe, args, log = self.make_probe()
        copy = exe.parent / 'copy'
        shutil.copytree(exe.parent, copy)
        # Without a console of their own, Windows would send both the Ctrl+C that ends one. The app has no console.
        quiet = {'creationflags': subprocess.CREATE_NO_WINDOW}
        neighbor = subprocess.Popen([str(copy / 'python.exe'), str(copy / 'probe.py'), 'child'], **quiet)
        self.addCleanup(neighbor.wait)
        self.addCleanup(neighbor.kill)
        outer = subprocess.Popen(args, **quiet)
        self.addCleanup(outer.wait)
        pids = self.wait_for_probe(exe)
        outer.kill()  # Ending the task does this. The inner process of a one-file program goes on.
        outer.wait()
        self.assertIn(outer.pid, pids)
        self.assertTrue(processes.program_running(exe))
        self.check_stopped(exe, lambda *_args, **_options: SimpleNamespace(returncode=0x80070002))
        self.assertIsNone(neighbor.poll(), 'a copy in another folder was ended')

    @unittest.skipUnless(os.environ.get('CI'), 'registers a sign-in task, so only on a runner')
    def test_real_task_starts_the_program_itself_and_is_left_alone_when_it_is_correct(self):
        exe, args, log = self.make_probe()
        task = f'ForeverLink test {uuid.uuid4().hex}'
        call = partial(launch_agent.windows_task_call, task)
        xml = launch_agent.windows_task(args, log, processes.windows_sid())
        self.addCleanup(call, '/Delete', '/F', allowed=None)
        self.addCleanup(call, '/End', allowed=None)
        self.assertFalse(launch_agent.windows_task_exists(call))
        self.assertFalse(launch_agent.end_windows_task(call))
        launch_agent.install_windows_task(task, xml, exe)
        pids = self.wait_for_probe(exe)
        call('/Run')  # As the ten-minute check does: nothing, while it runs.
        time.sleep(3)
        self.assertEqual(sorted(self.wait_for_probe(exe)), sorted(pids))

        def saved():
            return launch_agent.task_xml(call('/Query', '/XML').stdout)
        self.assertTrue(launch_agent.same_task(xml, saved()[0]), saved()[0])
        self.assertTrue(launch_agent.pause_windows_task(call, exe.parent))
        self.assertFalse(saved()[1])
        self.assertFalse(launch_agent.same_task(xml, saved()[0]))
        launch_agent.resume_windows_task(call, exe.parent)
        self.assertTrue(launch_agent.same_task(xml, saved()[0]), saved()[0])
        self.assertTrue(launch_agent.end_windows_task(call))
        self.check_stopped(exe, call)

    def test_real_whoami_and_tasklist(self):
        self.assertRegex(processes.windows_sid(), r'^S-1-(?:\d+-)+\d+$')
        response = processes.run([processes.windows_utility('tasklist'), '/NH', '/FO', 'CSV'], capture_output=True, text=True,
                                 errors='replace', timeout=30)
        self.assertEqual(response.returncode, 0)
        self.assertIn('.exe', response.stdout.lower())


class OldBundleTest(unittest.TestCase):
    def test_clears_only_our_own_unused_folders(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)

            def unpacked(name, *, ours=True, age=3600):
                folder = root / name
                (folder / ('addon/ForeverLink' if ours else 'addon')).mkdir(parents=True)
                (folder / 'data').mkdir()
                (folder / 'data/helper-release.json').touch()
                os.utime(folder, (time.time() - age,) * 2)
                return folder
            kept = [unpacked('_MEI1'), unpacked('_MEI2', ours=False), unpacked('_MEI3', age=0), unpacked('other')]
            gone = [unpacked('_MEI4')]
            (gone[0] / 'python399.dll').touch()
            os.utime(gone[0], (time.time() - 3600,) * 2)
            held = None
            if os.name == 'nt':  # A library that a program loaded from the folder, as in a helper that still runs.
                kept.append(unpacked('_MEI6'))
                shutil.copy(Path(os.environ['SystemRoot']) / 'System32/version.dll', kept[-1] / 'python399.dll')
                (kept[-1] / 'python3.dll').touch()
                os.utime(kept[-1], (time.time() - 3600,) * 2)
                held = ctypes.WinDLL(str(kept[-1] / 'python399.dll'))
            try:
                companion.clear_old_bundles(str(kept[0]))
                self.assertEqual([folder.name for folder in kept if not (folder / 'data/helper-release.json').is_file()], [])
                self.assertEqual([folder.name for folder in gone if folder.exists()], [])
                self.assertTrue(held is None or (kept[-1] / 'python3.dll').is_file())
                self.assertEqual(len(list(root.iterdir())), len(kept))
            finally:
                if held:
                    free = ctypes.windll.kernel32.FreeLibrary
                    free.argtypes = [ctypes.c_void_p]
                    free(held._handle)


class TaskEncodingTest(unittest.TestCase):
    def test_reads_a_task_in_the_code_page_of_the_system(self):
        folder = '\u9b54\u517d'
        task = launch_agent.windows_task(['C:/' + folder + '/ForeverLink.exe'], Path('companion.log'))
        saved = '<?xml version="1.0" encoding="UTF-16"?>\r\n' + task
        for encoding, raw in (('gbk', saved.encode('gbk')), ('utf-8', saved.encode('utf-8-sig')), ('oem', saved.encode('utf-16'))):
            with self.subTest(encoding), patch.object(launch_agent, 'TASK_ENCODING', encoding):
                self.assertEqual(launch_agent.task_xml(raw), (task, True))
        with patch.object(launch_agent, 'TASK_ENCODING', 'utf-8'):
            self.assertTrue(launch_agent.task_xml(saved.encode('gbk'))[1])  # Unreadable letters never stop an update.
        self.assertTrue(ET.fromstring(launch_agent.windows_task(['x'], Path('y'))).findtext('.//{*}Description').isascii())

    @unittest.skipUnless(os.name == 'nt' and os.environ.get('CI'), 'registers a sign-in task, so only on a Windows runner')
    def test_reads_back_a_real_task_with_a_letter_outside_ascii(self):
        name, program = f'ForeverLink test {uuid.uuid4()}', 'C:\\Fixture \u00e9\\ForeverLink.exe'
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'task.xml'
            path.write_text(launch_agent.windows_task([program], Path(tmp) / 'companion.log', processes.windows_sid()), 'utf-16')
            launch_agent.windows_task_call(name, '/Create', '/XML', str(path), '/F')
        try:
            xml, _ = launch_agent.task_xml(launch_agent.windows_task_call(name, '/Query', '/XML').stdout)
        finally:
            launch_agent.windows_task_call(name, '/Delete', '/F')
        self.assertEqual(ET.fromstring(xml).findtext('.//{*}Command'), program)


class WindowsStartupTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve() / "Synthetic & O'Brien 测试"
        self.home.mkdir()
        self.exe = self.home / 'ForeverLink.exe'
        self.config = self.home / 'forever.config.json'
        self.log = self.home / 'companion.log'
        self.args = [str(self.exe), '--companion', '--config', str(self.config), '--local']
        for fake in [patch.object(processes, 'windows_utility', side_effect=inbox),
                     patch.object(processes, 'windows_sid', return_value=SID)]:
            fake.start()
            self.addCleanup(fake.stop)

    def task(self, **options):
        return launch_agent.windows_task(self.args, self.log, SID, **options)

    def test_the_task_starts_the_program_itself_as_the_player(self):
        xml = self.task()
        task = ET.fromstring(xml)
        self.assertEqual(task.findtext('.//{*}Command'), str(self.exe))
        self.assertEqual(task.findtext('.//{*}Arguments'), subprocess.list2cmdline([*self.args[1:], '--autostart-log', str(self.log)]))
        for host in ('wscript', 'cscript', 'powershell', 'cmd.exe', 'start.js'):
            self.assertNotIn(host, xml.lower())
        self.assertEqual(list(self.home.iterdir()), [])
        self.assertEqual(task.findtext('.//{*}LogonType'), 'InteractiveToken')
        self.assertIsNone(task.find('.//{*}RunLevel'))
        self.assertEqual(task.findtext('.//{*}Principal/{*}UserId'), SID)
        self.assertEqual(task.findtext('.//{*}LogonTrigger/{*}UserId'), SID)

    def test_the_task_looks_again_after_any_exit_and_never_ends_a_long_run(self):
        task = ET.fromstring(self.task())
        check = task.find('.//{*}TimeTrigger')
        self.assertEqual(check.findtext('{*}Repetition/{*}Interval'), 'PT10M')
        # With an end, or a start in the future, the helper could stay stopped until the next sign-in.
        self.assertIsNone(check.find('{*}EndBoundary'))
        self.assertIsNone(check.find('{*}Repetition/{*}Duration'))
        self.assertLess(check.findtext('{*}StartBoundary'), time.strftime('%Y-%m-%dT%H:%M:%S'))
        settings = {child.tag.rpartition('}')[2]: child.text for child in task.find('{*}Settings')}
        self.assertEqual({key: value for key, value in settings.items() if value}, {
            'MultipleInstancesPolicy': 'IgnoreNew', 'ExecutionTimeLimit': 'PT0S', 'DisallowStartIfOnBatteries': 'false',
            'StopIfGoingOnBatteries': 'false', 'RunOnlyIfIdle': 'false', 'WakeToRun': 'false'})
        self.assertEqual(task.findtext('.//{*}IdleSettings/{*}StopOnIdleEnd'), 'false')

    def test_recognizes_its_own_task_after_windows_saved_it(self):
        xml = self.task()
        saved = (xml.replace('<WakeToRun>false</WakeToRun>', '').replace('<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>', '')
                 .replace('<Settings>', '<Settings><Enabled>true</Enabled><UseUnifiedSchedulingEngine>true</UseUnifiedSchedulingEngine>')
                 .replace('<LogonType>', '<RunLevel>LeastPrivilege</RunLevel><LogonType>'))
        self.assertTrue(launch_agent.same_task(xml, saved))
        self.assertTrue(launch_agent.same_task(self.task(elevated=True), saved))
        for old, new in (('<Enabled>true', '<Enabled>false'), ('LeastPrivilege', 'HighestAvailable'), ('PT10M', 'PT20M'),
                         ('PT0S', 'P3D'), ('ForeverLink.exe</', 'Other.exe</'), (SID, SID + '1'), ('--local', '--once'),
                         ('<DisallowStartIfOnBatteries>false', '<DisallowStartIfOnBatteries>true')):
            with self.subTest(change=new):
                self.assertIn(old, saved)
                self.assertFalse(launch_agent.same_task(xml, saved.replace(old, new)))
        for other in ('<bad', '<Task/>', re.sub('<TimeTrigger>.*</TimeTrigger>', '', saved)):
            self.assertFalse(launch_agent.same_task(xml, other))

    def install(self, windows, xml, **options):
        with patch.object(launch_agent, 'windows_task_call',
                          side_effect=lambda _task, action, *args, run=None, **rest: windows.schtasks(action, *args, **rest)):
            launch_agent.install_windows_task('fixture', xml, self.exe, **options)

    def old_task(self):
        """The task of releases 0.4.37 to 0.4.86."""
        task = ET.fromstring(self.task())
        triggers = task.find('{*}Triggers')
        triggers.remove(triggers.find('{*}TimeTrigger'))
        command, arguments = task.find('.//{*}Command'), task.find('.//{*}Arguments')
        arguments.text = subprocess.list2cmdline(['//B', '//NoLogo', str(self.home / 'ForeverLink-start.js'), command.text]) + ' ' + arguments.text
        command.text = inbox('wscript')
        return ET.tostring(task, encoding='unicode')

    def test_replaces_every_older_task_and_leaves_a_correct_one_alone(self):
        self.exe.write_bytes(b'program')
        direct = re.sub('<ns0:TimeTrigger>.*</ns0:TimeTrigger>|<TimeTrigger>.*</TimeTrigger>', '', self.task())
        for name, before in (('script', self.old_task()), ('direct', direct), ('current', self.task())):
            with self.subTest(name):
                windows = FakeWindows(task='running').install(self)
                windows.xml = before
                windows.add_helper(self.exe)
                self.install(windows, self.task())
                self.assertEqual('/Create' in windows.log, name != 'current')
                self.assertTrue(launch_agent.same_task(self.task(), windows.xml))
                self.assertEqual((windows.task, windows.enabled), ('running', True))

    def test_recognises_the_task_as_windows_reads_it_back(self):
        wanted = self.task()
        saved = wanted.replace(f'<UserId>{SID}</UserId><', '<UserId>HOME-PC\\玩家</UserId><', 1)
        self.assertNotEqual(saved, wanted)
        with patch.dict(os.environ, {'USERDOMAIN': 'Home-PC', 'USERNAME': '玩家'}), \
                patch.object(launch_agent, 'TASK_ENCODING', 'cp437'):
            lossy = saved.encode('cp437', errors='replace').decode('cp437')
            self.assertIn('??', lossy)
            self.assertTrue(launch_agent.same_task(wanted, lossy))
            self.assertFalse(launch_agent.same_task(wanted, lossy.replace('HOME-PC', 'OTHER-PC')))
            self.assertFalse(launch_agent.same_task(wanted, lossy.replace('ForeverLink.exe', 'Other.exe')))

    def test_never_writes_back_a_task_with_unreadable_folder_names(self):
        self.exe.write_bytes(b'program')
        windows = FakeWindows(task='stopped').install(self)
        windows.xml = self.old_task().replace('测试', '??')
        scheduler, runs = windows.schtasks, []

        def call(action, *args, **options):
            if action == '/Run' and not runs:
                runs.append(action)
                raise launch_agent.InstallError('fixture')
            return scheduler(action, *args, **options)
        with patch.object(windows, 'schtasks', side_effect=call), self.assertRaises(launch_agent.InstallError):
            self.install(windows, self.task())
        self.assertNotIn('?', windows.xml)
        self.assertEqual(windows.task, 'running')

    def test_switches_a_paused_task_on_again_without_writing_it(self):
        self.exe.write_bytes(b'program')
        windows = FakeWindows(task='running').install(self)
        windows.xml = self.task()
        self.assertTrue(launch_agent.pause_windows_task(windows.schtasks, self.home))
        self.assertFalse(windows.enabled)
        self.install(windows, self.task(), paused=True)
        self.assertNotIn('/Create', windows.log)
        self.assertEqual((windows.task, windows.enabled), ('running', True))

    def test_a_task_that_the_player_switched_off_is_not_taken_for_a_pause(self):
        windows = FakeWindows(task='stopped').install(self)
        windows.enabled = False
        self.assertFalse(launch_agent.pause_windows_task(windows.schtasks, self.home))
        self.assertNotIn('/Change', windows.log)
        windows.task = None
        self.assertFalse(launch_agent.pause_windows_task(windows.schtasks, self.home))

    def click(self, windows):
        """What the desktop shortcut does while nothing runs. Returns the program it started itself, if any."""
        self.exe.write_bytes(b'program')
        with patch.object(launch_agent, 'windows_home', return_value=self.home), \
                patch.object(launch_agent, 'windows_task_call',
                             side_effect=lambda _task, action, *args, run=None, **rest: windows.schtasks(action, *args, **rest)), \
                patch.object(sys, 'platform', 'win32'), patch.object(sys, 'frozen', True, create=True), \
                patch.object(processes, 'launch_window') as start, patch.object(pair_page, 'launch_url', return_value=None), \
                patch.object(pair_page, 'open_page', return_value=0) as page, \
                patch.object(sys, 'argv', ['ForeverLink.exe', '--config', str(self.config), '--pair-page']):
            self.assertEqual(companion.main(), 0)
        page.assert_called_once_with(self.config, wait=20)
        return start.call_args and start.call_args.args[0]

    def test_the_icon_brings_the_app_back_after_setup_was_cut_off(self):
        windows = FakeWindows(task='running').install(self)
        windows.xml = self.task()
        self.assertTrue(launch_agent.pause_windows_task(windows.schtasks, self.home))
        windows.schtasks('/End')  # Here the power fails. Nothing switches the task on again.
        self.assertFalse(windows.enabled)
        self.assertIsNone(self.click(windows))
        self.assertEqual((windows.task, windows.enabled), ('running', True))
        self.assertFalse((self.home / launch_agent.TASK_PAUSED).exists())
        # Switched off by the player afterwards: that is not setup's pause any more.
        windows.task, windows.enabled = 'stopped', False
        self.assertIsNotNone(self.click(windows))
        self.assertFalse(windows.enabled)

    def test_the_icon_runs_the_app_but_keeps_startup_off_when_the_player_disabled_it(self):
        windows = FakeWindows(task='stopped').install(self)
        windows.xml, windows.enabled = self.task(), False
        started = self.click(windows)
        self.assertEqual(Path(started[0]).name, 'ForeverLink.exe')
        self.assertIn('--companion', started)
        self.assertNotIn('--pair-page', started)
        self.assertEqual((windows.task, windows.enabled), ('stopped', False))
        self.assertEqual(windows.log, ['/Query'])

    def test_the_icon_leaves_a_pause_alone_while_setup_works(self):
        windows = FakeWindows(task='stopped').install(self)
        windows.xml = self.task()
        self.assertTrue(launch_agent.pause_windows_task(windows.schtasks, self.home))
        with launch_agent.file_lock(self.home / 'setup.lock', wait=False) as held:
            self.assertTrue(held)
            self.assertIsNone(self.click(windows))
        self.assertEqual((windows.task, windows.enabled), ('stopped', False))

    def test_a_later_setup_still_knows_the_pause_of_one_that_was_cut_off(self):
        windows = FakeWindows(task='stopped').install(self)
        windows.xml = self.task()
        for _ in range(2):
            self.assertTrue(launch_agent.pause_windows_task(windows.schtasks, self.home))
        launch_agent.resume_windows_task(windows.schtasks, self.home)
        self.assertTrue(windows.enabled)
        self.assertEqual([path.name for path in self.home.iterdir()], [])

    def test_removal_ends_a_helper_that_the_check_started_just_before(self):
        self.exe.write_bytes(b'program')
        windows = FakeWindows(task='running').install(self)
        windows.add_helper(self.exe)
        scheduler = windows.schtasks

        def call(action, *args, **options):
            if action == '/Delete':
                windows.add_helper(self.exe)
            return scheduler(action, *args, **options)
        launch_agent.remove_windows_task('fixture', self.exe, call=call)
        self.assertIsNone(windows.task)
        self.assertEqual([p for p in windows.processes.values() if p.alive and p.path == str(self.exe)], [])

    def test_frozen_start_never_touches_the_sign_in_task(self):
        config = SimpleNamespace(state_dir=self.home, cloud=False)
        args = SimpleNamespace(config=self.config, autostart_log=self.log, once=False, local=False)
        with patch.object(sys, 'platform', 'win32'), patch.object(sys, 'frozen', True, create=True), \
                patch.object(sys, '_MEIPASS', str(Path('missing')), create=True), \
                patch.object(sys, 'executable', str(self.exe)), patch.object(companion, 'register_stack_dump'), \
                patch.object(companion, 'load_config', return_value=config), \
                patch.object(companion, 'first_player', return_value=(None, None)) as player, \
                patch.object(processes, 'obey_stop_requests') as obey, \
                patch.object(launch_agent, 'windows_task_call', return_value=SimpleNamespace(returncode=2)) as call:
            companion.run(args)
        # The real one starts a thread that would go on in later tests.
        obey.assert_called_once_with(self.home)
        call.assert_not_called()
        player.assert_called_once_with(config)


@unittest.skipUnless(os.name == 'nt', 'needs Windows')
class RealShortcutTest(unittest.TestCase):
    def test_makes_and_reads_a_shortcut_without_starting_a_program(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve() / "Test & O'Brien 测试"
            home.mkdir()
            exe = home / 'ForeverLink.exe'
            exe.write_bytes(b'program')
            link, args = home / 'ForeverLink.lnk', [str(exe), '--companion', '--config', str(home / 'forever.config.json'), '--pair-page']
            with patch.object(subprocess, 'Popen', side_effect=AssertionError('started a program')):
                for _ in range(3):
                    pair_page.windows_shortcut(link, args)
                self.assertEqual(pair_page.read_windows_shortcut(link), (str(exe), subprocess.list2cmdline(args[1:])))
                self.assertTrue(pair_page.windows_shortcut_matches(link, args))
                self.assertFalse(pair_page.windows_shortcut_matches(link, args[:-1]))
                self.assertFalse(pair_page.windows_shortcut_matches(link, [str(home / 'Other.exe'), *args[1:]]))
                self.assertFalse(pair_page.windows_shortcut_matches(home / 'missing.lnk', args))
                exe.unlink()
                self.assertTrue(pair_page.windows_shortcut_matches(link, args))  # Never searches for a moved program.
                thread = threading.Thread(target=pair_page.windows_shortcut, args=(home / 'Second.lnk', args))
                thread.start()
                thread.join(30)
            self.assertTrue((home / 'Second.lnk').is_file())
            self.assertEqual(sorted(path.name for path in home.iterdir()), ['ForeverLink.lnk', 'Second.lnk'])

    def test_an_update_keeps_a_correct_shortcut(self):
        with tempfile.TemporaryDirectory() as tmp:
            desktop, config = Path(tmp) / 'Desktop', Path(tmp) / 'forever.config.json'
            desktop.mkdir()
            exe = Path(tmp) / 'ForeverLink.exe'
            exe.touch()
            link = pair_page.create_shortcut(config, 'win32', desktop, executable=exe)
            with patch.object(pair_page, 'windows_shortcut', side_effect=AssertionError('written again')):
                self.assertEqual(pair_page.create_shortcut(config, 'win32', desktop, executable=exe), link)
            moved = Path(tmp).resolve() / 'Moved.exe'
            pair_page.create_shortcut(config, 'win32', desktop, executable=moved)
            self.assertEqual(pair_page.read_windows_shortcut(link)[0], str(moved))
            link.unlink()  # By the player, or together with the program.
            self.assertIs(pair_page.create_shortcut(config, 'win32', desktop, executable=moved), True)
            self.assertFalse(link.exists())
            self.assertEqual(pair_page.create_shortcut(config, 'win32', desktop, executable=moved, repair=True), link)
            self.assertEqual(pair_page.read_windows_shortcut(link)[0], str(moved))


class HiddenConsoleTest(unittest.TestCase):
    def test_flag_only_on_windows(self):
        with patch.object(processes, 'os', POSIX_OS):
            self.assertEqual(processes.hidden({'timeout': 5}), {'timeout': 5})
        with patch.object(processes, 'os', WINDOWS_OS):
            self.assertEqual(processes.hidden({'creationflags': 0x10}),
                             {'creationflags': 0x10 | processes.CREATE_NO_WINDOW})

    def test_a_program_that_opens_the_app_again_does_not_use_its_temporary_folder(self):
        with patch.dict(os.environ), patch.object(processes.subprocess, 'Popen') as start:
            os.environ.pop('PYINSTALLER_RESET_ENVIRONMENT', None)
            processes.launch_window(['fixture'])
            self.assertNotIn('PYINSTALLER_RESET_ENVIRONMENT', os.environ)  # The snapshot worker needs the shared folder.
        self.assertEqual(start.call_args.kwargs['env']['PYINSTALLER_RESET_ENVIRONMENT'], '1')

    def test_background_commands_go_through_the_hidden_runner(self):
        # Every console program the background companion or setup can start must use processes.run/check_output.
        root = Path(__file__).resolve().parent.parent / 'companion'
        offenders = []
        for path in sorted(root.glob('*.py')):
            if path.name == 'processes.py':
                continue
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                if any(call in line for call in ('subprocess.run(', 'subprocess.check_output(', 'subprocess.Popen(',
                                                  'subprocess.call(', 'subprocess.check_call(', 'os.system(')):
                    offenders.append(f'{path.name}:{number}')
        # sync.py reads the macOS Keychain only on darwin.
        self.assertEqual([name.split(':')[0] for name in offenders], ['sync.py'])
        line = int(offenders[0].split(':')[1])
        sync = (root / 'sync.py').read_text(encoding='utf-8').splitlines()
        self.assertIn("sys.platform == 'darwin'", sync[line - 2])
        self.assertIn("'/usr/bin/security'", sync[line])

    def test_tasklist_is_hidden(self):
        with patch.object(live.sys, 'platform', 'win32'), patch.object(processes, 'os', WINDOWS_OS), \
                    patch.object(processes, 'windows_utility', side_effect=inbox), \
                patch.object(live.subprocess, 'run',
                             return_value=subprocess.CompletedProcess([], 0, stdout='')) as command:
            live.game_running(Path('/synthetic/_forever_'))
        options = command.call_args.kwargs
        self.assertEqual(options['creationflags'] & processes.CREATE_NO_WINDOW, processes.CREATE_NO_WINDOW)
        self.assertEqual(options['errors'], 'replace')


class WindowsCloudGearTest(unittest.TestCase):
    """Unequip, then the companion's first poll: Cloud must receive the new equipment without /reload."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.game = Path(self.tmp.name) / '_forever_'
        (self.game / 'Logs').mkdir(parents=True)
        self.now = 1796400000

    def write_log(self):
        now = self.now
        player = '{"name":"Synthia","realm":"","level":20}'
        worn = '{"items":[[1,1001,{"cur":40,"max":40}],[5,1005,{"cur":60,"max":60}]]}'
        unequipped = '{"items":[[1,1001,{"cur":40,"max":40}]]}'
        stamp = time.strftime('%m/%d %H:%M:%S.123', time.localtime(now))
        (self.game / 'Logs/General.log').write_text(''.join(
            f'{stamp}  [N][Lua] {line}\r\n' for line in (
                f'FLK1 s1 1 player 1/1 {now - 30} {player}',
                f'FLK1 s1 2 equip 1/1 {now - 30} {worn}',
                f'FLK1 s1 3 equip 1/1 {now - 2} {unequipped}',
            )), encoding='utf-8')

    def upload(self, tasklist):
        self.write_log()
        requests = []

        def put(req, **_options):
            requests.append((req.selector, json.loads(req.data) if req.selector == '/live' else None))
            return nullcontext(Mock(status=204, headers={}))

        with patch.object(live.sys, 'platform', 'win32'), \
                patch.object(processes, 'windows_utility', side_effect=inbox), \
                patch.object(live.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, stdout=tasklist)), \
                patch.object(live, 'State', partial(live.State, now=lambda: self.now)), \
                patch.object(live, 'make_alias', return_value=(fake_alias, self.game)), \
                patch('live.time.time', return_value=self.now), \
                patch('live.urllib.request.build_opener', return_value=Mock(open=put)), \
                redirect_stderr(StringIO()):
            live.run(self.game, 'https://cloud.example', Path(self.tmp.name) / 'live-state.json', once=True,
                     player=Mock(id='id-Synthia', region='US'), token=TOKEN, cloud_interval=30)
        return requests

    def assert_unequipped(self, requests):
        live_bodies = [body for path, body in requests if path == '/live']
        self.assertTrue(live_bodies, 'no live upload reached Cloud')
        equip = live_bodies[-1]['characters']['id-Synthia']['sections']['equip']
        self.assertEqual(equip['data']['items'], [[1, 1001, {'cur': 40, 'max': 40}]])
        self.assertEqual(equip['eventTime'], self.now - 2)
        self.assertIs(live_bodies[-1]['heartbeat']['gameRunning'], True)
        self.assertEqual(live_bodies[-1]['heartbeat']['companionVersion'], live.COMPANION_VERSION)

    def test_client_named_by_its_game_folder(self):
        # The client's image name is whatever executable sits in the _forever_ folder, not a fixed guess.
        (self.game / 'WowSynthetic.exe').write_bytes(b'')
        rows = '"svchost.exe","4","Services","0","10.000 K"\r\n"WowSynthetic.exe","82","Console","1","1.234.567 K"\r\n'
        self.assert_unequipped(self.upload(rows))

    def test_fresh_addon_records_prove_the_game_is_running(self):
        # tasklist lists no recognised client, but General.log received ForeverLink records seconds ago.
        rows = '"svchost.exe","4","Services","0","10.000 K"\r\n"SyntheticLauncher.exe","82","Console","1","10 K"\r\n'
        self.assert_unequipped(self.upload(rows))

    def test_no_game_and_no_records_still_reports_closed(self):
        with patch.object(live.sys, 'platform', 'win32'), \
                patch.object(processes, 'windows_utility', side_effect=inbox), \
                patch.object(live.subprocess, 'run',
                             return_value=subprocess.CompletedProcess([], 0, stdout='"svchost.exe","4","Services","0","10 K"\r\n')):
            self.assertIs(live.game_running(self.game), False)
            self.assertIs(live.game_running(self.game, time.time() - 600), False)


class CloudRetryAfterTest(unittest.TestCase):
    def test_proxy_startup_retries_live_without_a_health_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp)
            now = [1796400000]
            attempts = []
            errors = StringIO()

            def put(req, **options):
                if req.selector == '/live/status':
                    return nullcontext(Mock(status=200, read=lambda _limit: b'{"due":false}'))
                if req.selector == '/live':
                    attempts.append(now[0] - 1796400000)
                    if len(attempts) <= 3:
                        raise URLError('synthetic') if len(attempts) % 2 else TimeoutError()
                return nullcontext(Mock(status=204, headers={}))

            def tick(_):
                self.assertFalse(list(game.glob('cloud-pause.*.live.json')))
                now[0] += 1

            with patch.object(live, 'game_running', return_value=True), \
                    patch.object(live, 'make_alias', return_value=(fake_alias, game)), \
                    patch('live.time.time', side_effect=lambda: now[0]), \
                    patch('live.time.monotonic', side_effect=lambda: now[0]), \
                    patch('live_socket.LiveSocket.set_running'), \
                    patch('live_socket.LiveSocket.wait_for_capture', side_effect=tick), \
                    patch('live.urllib.request.build_opener', return_value=Mock(open=put)) as opener, redirect_stderr(errors):
                live.run(game, 'https://cloud.example', game / 'live-state.json',
                         player=Mock(id='id-Synthia', region='US'), token=TOKEN, cloud_interval=600,
                         stop_capture=lambda: now[0] > 1796400036)
            self.assertEqual(attempts, [0, 5, 15, 35])
            self.assertEqual(opener.call_count, 4)  # urllib reads the system proxy when it builds an opener.
            self.assertEqual(len(errors.getvalue().splitlines()), 1)
            self.assertNotIn('failed', errors.getvalue())

    def test_interval_collision_retries_when_the_server_says(self):
        # The Worker starts its 30 s window when a request arrives; the companion starts it when the request
        # leaves. A faster next request lands a moment early and gets 429 with Retry-After: 1.
        with tempfile.TemporaryDirectory() as tmp:
            uploader = live.CloudUploader('https://cloud.example', lambda: TOKEN, Path(tmp) / 'market.sent', 30)
            responses = [None, None, HTTPError('https://cloud.example/live', 429, 'synthetic', {'Retry-After': '1'}, None), None]
            requests = []

            def put(req, **_options):
                requests.append(req.selector)
                response = responses.pop(0)
                if response:
                    raise response
                return nullcontext(Mock(status=204, headers={}))

            uploader.open = put
            active = {'heartbeat': {'gameRunning': True}}
            with patch('live.time.monotonic', return_value=100) as clock:
                self.assertTrue(uploader.send({**active, 'version': 1}, b'{}', 'same'))
                clock.return_value = 130
                with self.assertRaises(HTTPError) as rejected:
                    uploader.send({**active, 'version': 2}, b'{}', 'same')
                rejected.exception.close()
                clock.return_value = 131
                self.assertTrue(uploader.send({**active, 'version': 2}, b'{}', 'same'))
            self.assertEqual(requests, ['/live', '/live/market', '/live', '/live'])

    def test_live_loop_does_not_add_its_own_backoff_to_a_cloud_429(self):
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp) / '_forever_'
            (game / 'Logs').mkdir(parents=True)
            now = [1796400000.0]
            requests = []

            def put(req, **_options):
                if req.selector == '/live/status':
                    return nullcontext(Mock(status=200, read=lambda _limit: b'{"due":false}'))
                requests.append(req.selector)
                if len(requests) == 1:
                    raise HTTPError(req.full_url, 429, 'synthetic', {'Retry-After': '1'}, None)
                return nullcontext(Mock(status=204, headers={}))

            def tick(_seconds):
                now[0] += 2
                if now[0] > 1796400010:
                    raise StopIteration

            with patch.object(live, 'game_running', return_value=True), \
                    patch.object(live, 'make_alias', return_value=(fake_alias, game)), \
                    patch('live.time.time', side_effect=lambda: now[0]), \
                    patch('live.time.monotonic', side_effect=lambda: now[0]), \
                    patch('live_socket.LiveSocket.set_running'), \
                    patch('live_socket.LiveSocket.wait_for_capture', side_effect=tick), \
                    patch('live.urllib.request.build_opener', return_value=Mock(open=put)), \
                    redirect_stderr(StringIO()), self.assertRaises(StopIteration):
                live.run(game, 'https://cloud.example', Path(tmp) / 'live-state.json',
                         player=Mock(id='id-Synthia', region='US'), token=TOKEN, cloud_interval=30)
            # Retried two seconds later (one poll after Retry-After), not after a further 15 s backoff.
            self.assertEqual(requests[:2], ['/live', '/live'])


if __name__ == '__main__':
    unittest.main()
