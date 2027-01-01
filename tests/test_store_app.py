"""The Microsoft Store build: its own folder, the watcher, and taking over from the downloaded helper."""
from contextlib import ExitStack
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import home_page
from installer import foreverlink_setup as setup
from installer import store_setup
import launch_agent
import pair_page
import processes
import store_app
from state_files import file_lock
from tests.fake_windows import FakeWindows
import updater

FAMILY = 'PLACEHOLDER.ForeverLink_0000000000000'
TOKEN = 'x' * 40


class StoreCase(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.local = Path(scratch.name).resolve()
        self.home = self.local / 'Packages' / FAMILY / 'LocalState/ForeverLink'
        self.old = self.local / 'ForeverLink'
        # Never the real folders of this computer, which may run a helper of its own.
        for fake in (patch.dict(os.environ, LOCALAPPDATA=str(self.local)),
                     patch.object(setup, 'permanent_home', launch_agent.windows_home),
                     patch.object(pair_page, 'desktop_folder', return_value=self.local / 'Desktop'),
                     patch.object(processes, 'package_family', return_value=FAMILY)):
            fake.start()
            self.addCleanup(fake.stop)


class PackageTest(StoreCase):
    def test_settings_state_and_log_live_in_the_folder_of_the_package(self):
        self.assertEqual(launch_agent.windows_home(), self.home)
        self.assertEqual(launch_agent.downloaded_home(), self.old)
        self.assertEqual(launch_agent.log_file('win32', None), self.home.parent / 'forever-mcp/companion.log')
        self.assertEqual(launch_agent.companion_command(self.home / 'forever.config.json')[:2], [sys.executable, '--companion'])

    def test_no_update_of_its_own_and_no_download_hint(self):
        with patch.object(sys, 'frozen', True, create=True), patch.object(sys, 'platform', 'win32'):
            self.assertFalse(updater.available())
        self.local.mkdir(exist_ok=True)
        home_page.cache_versions(self.local, {'latest_helper': '99.0.0', 'latest_addon': '99.0.0'})
        saved = json.loads((self.local / 'latest-versions.json').read_text())
        self.assertEqual((saved['helper'], saved['addon']), (home_page.COMPANION_VERSION, '99.0.0'))


class UnpackagedTest(unittest.TestCase):
    def test_a_source_checkout_is_never_a_package(self):
        processes.package_family.cache_clear()
        self.addCleanup(processes.package_family.cache_clear)
        self.assertIsNone(processes.package_family())


class WatchTest(StoreCase):
    def test_does_nothing_before_setup(self):
        self.assertEqual(store_app.watch(self.home / setup.CONFIG, launch=self.fail), 0)
        self.assertFalse(self.home.exists())

    def test_starts_an_ended_helper_again_but_never_during_setup(self):
        self.home.mkdir(parents=True)
        config, request = self.home / setup.CONFIG, self.home / processes.STOP_REQUEST
        config.write_text('{}')
        starts, waits = [], []

        def launch(args, env):
            self.assertFalse(request.exists())
            self.assertEqual(env[store_app.WATCHER], str(os.getpid()))
            self.assertEqual(store_app.watch(config, launch=self.fail), 0, 'a second watcher')
            starts.append(args)
            if len(starts) == 2:
                request.write_text('stop')
            if len(starts) == 3:
                config.unlink()
            return SimpleNamespace(wait=lambda: 1)

        def sleep(seconds):
            waits.append(seconds)
            if waits.count(1) == 3:
                request.unlink(missing_ok=True)

        store_app.watch(config, launch=launch, sleep=sleep)
        self.assertEqual(waits, [30, 1, 1, 1, 30])
        self.assertEqual(starts[0][1:4], ['--companion', '--config', str(config)])

    def test_a_request_that_a_crash_left_behind_passes(self):
        self.home.mkdir(parents=True)
        request = self.home / processes.STOP_REQUEST
        request.write_text('stop')
        self.assertTrue(store_app.paused(self.home))
        os.utime(request, (1, 1))
        self.assertFalse(store_app.paused(self.home))

    def test_holds_the_lock_that_the_downloaded_helper_waits_for(self):
        lock = self.old / '.forever-state/companion.lock'
        with store_app.downloaded_helper_excluded(self.home / '.forever-state'):
            self.assertFalse(lock.exists())  # A new file here would be a private copy that the other never sees.
        lock.parent.mkdir(parents=True)
        lock.touch()
        with store_app.downloaded_helper_excluded(self.home / '.forever-state'):
            with file_lock(lock, wait=False) as free:
                self.assertFalse(free)
        with file_lock(lock, wait=False) as free:
            self.assertTrue(free)


class TakeOverTest(StoreCase):
    """From ForeverLinkSetup.exe to the Store app, with a stand-in for Task Scheduler and the Restart Manager."""

    def setUp(self):
        super().setUp()
        self.game = self.local / 'World of Warcraft/_forever_'
        (self.game / 'Interface/AddOns').mkdir(parents=True)
        (self.game / 'WTF/Account/FIXTURE').mkdir(parents=True)
        (self.old / '.forever-state').mkdir(parents=True)
        for name in ('companion.lock', 'live-state.json', 'history.sqlite'):
            (self.old / '.forever-state' / name).write_text('{}')
        self.program = self.old / 'ForeverLink.exe'
        self.program.write_bytes(b'old program')
        (self.old / 'language').write_text('zh')
        self.settings = {'mode': 'cloud', 'wow_dir': str(self.game), 'account': 'FIXTURE',
                         'cloud_origin': 'https://cloud.example', 'cloud_token': TOKEN}
        (self.old / setup.CONFIG).write_text(json.dumps(self.settings))
        self.windows = FakeWindows(task='running')
        self.windows.install(self, libraries=False)
        self.helper = self.windows.add_helper(self.program)
        self.answers, self.started, self.state = 'http://127.0.0.1/', [], 2
        for target, name, value in (
                (setup, 'task_call', self.windows.schtasks), (setup, 'install_addon', lambda *_: True),
                (setup, 'windows_config_owned_by_user', lambda _: True), (setup, 'validate_save_folders', lambda _: None),
                (store_setup, 'validate_save_folders', lambda _: None),
                (setup, 'home_url', lambda wait=0: self.answers), (store_app, 'start', self.start),
                (store_app, 'startup_state', lambda: self.state), (processes, 'windows_process_api',
                                                                   lambda: (self.windows.kernel, self.windows.manager))):
            fake = patch.object(target, name, value)
            fake.start()
            self.addCleanup(fake.stop)

    def start(self):
        self.assertFalse(self.windows.enabled, 'the old task could start the old helper beside this one')
        self.assertEqual(self.windows.alive(*self.helper), [])
        self.assertIsNotNone(self.windows.task, 'the old startup went before the new helper answered')
        self.started.append(True)

    def install(self):
        return store_setup.install(setup, self.game, lambda _: None)

    def test_keeps_the_linked_account_and_history_then_removes_the_old_startup(self):
        self.assertTrue(self.install())
        saved = json.loads((self.home / setup.CONFIG).read_text())
        self.assertEqual((saved['cloud_token'], saved['account'], saved['wow_dir']), (TOKEN, 'FIXTURE', str(self.game)))
        state = self.home / '.forever-state'
        self.assertEqual(sorted(path.name for path in state.iterdir()), ['history.sqlite', 'live-state.json'])
        self.assertEqual((self.home / 'language').read_text(), 'zh')
        self.assertEqual(json.loads((self.old / setup.CONFIG).read_text()), self.settings, 'the old settings changed')
        self.assertTrue(self.started)
        self.assertIsNone(self.windows.task)
        self.assertTrue(store_setup.configured(setup))

    def test_gives_everything_back_when_the_new_helper_does_not_answer(self):
        self.answers = None
        with self.assertRaises(launch_agent.InstallError):
            self.install()
        self.assertEqual((self.windows.task, self.windows.enabled), ('running', True))
        self.assertFalse((self.home / setup.CONFIG).exists())
        self.assertFalse(store_setup.configured(setup))

    def test_keeps_the_old_task_switched_off_when_the_player_turned_the_new_startup_off(self):
        self.state = 1
        self.install()
        self.assertEqual((self.windows.task, self.windows.enabled), ('stopped', False))
        self.assertTrue(store_setup.configured(setup))

    def test_a_setup_that_was_cut_off_is_not_complete(self):
        self.install()
        (self.home / launch_agent.TASK_PAUSED).touch()
        self.assertFalse(store_setup.configured(setup))

    def test_stops_its_own_helper_through_a_file(self):
        lock = self.home / '.forever-state/companion.lock'
        lock.parent.mkdir(parents=True)
        lock.touch()
        with ExitStack() as recovery:
            store_setup.pause_own(self.home, recovery)
            self.assertTrue(store_app.paused(self.home))
        self.assertFalse(store_app.paused(self.home))
        with file_lock(lock, wait=False), self.assertRaises(launch_agent.HelperRunning), ExitStack() as recovery:
            store_setup.pause_own(self.home, recovery, wait=0.2)


if __name__ == '__main__':
    unittest.main()
