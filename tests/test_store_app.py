"""The Microsoft Store build: its own folder, the watcher, and taking over from the downloaded helper."""
from contextlib import ExitStack
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import home_page
from installer import foreverlink_setup as setup
from installer import setup_window, store_setup
import launch_agent
import pair_page
import processes
import setup_step
import store_app
import store_words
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
        with patch.object(store_app, 'give_way'), store_app.downloaded_helper_excluded(self.home / '.forever-state'):
            self.assertFalse(lock.exists())  # A new file here could be a private copy that the other never sees.
        lock.parent.mkdir(parents=True)
        lock.touch()
        with patch.object(store_app, 'give_way'), store_app.downloaded_helper_excluded(self.home / '.forever-state'):
            with file_lock(lock, wait=False) as free:
                self.assertFalse(free)
        with file_lock(lock, wait=False) as free:
            self.assertTrue(free)


class TwoInstallsTest(StoreCase):
    """ForeverLinkSetup.exe runs after the Store app, also when it was never there before."""

    def test_gives_way_to_a_downloaded_helper_that_came_later(self):
        lock, left = self.old / '.forever-state/companion.lock', []

        def appear(_):
            if not running:
                running.append(file_lock(lock))
                self.assertTrue(running[0].__enter__())

        running = []
        with patch.object(store_app.time, 'sleep', appear):
            store_app.give_way(lock, None, 1, leave=lambda: left.append(True))
        running[0].__exit__(None, None, None)
        self.assertEqual(left, [True])

    def test_takes_the_lock_that_a_downloaded_helper_left(self):
        lock = self.old / '.forever-state/companion.lock'
        lock.parent.mkdir(parents=True)
        lock.touch()
        rounds = []

        def sleep(_):
            rounds.append(True)
            if len(rounds) == 2:
                with file_lock(lock, wait=False) as free:
                    self.assertFalse(free)
                raise InterruptedError

        with patch.object(store_app.time, 'sleep', sleep), self.assertRaises(InterruptedError):
            store_app.give_way(lock, None, 1, leave=self.fail)

    def test_the_downloaded_helper_waits_for_the_store_helper(self):
        with store_app.store_helper_excluded():
            pass  # No Store app.
        lock = self.home / '.forever-state/companion.lock'
        lock.parent.mkdir(parents=True)
        lock.touch()
        self.assertEqual(store_app.store_files('.forever-state/companion.lock'), [lock])
        with store_app.store_helper_excluded(), file_lock(lock, wait=False) as free:
            self.assertFalse(free)

    def test_setup_refuses_beside_a_store_app_that_is_set_up(self):
        game = self.local / 'World of Warcraft/_forever_'
        (game / 'Interface/AddOns').mkdir(parents=True)
        self.home.mkdir(parents=True)
        (self.home / setup.CONFIG).write_text('{}')
        with patch.object(processes, 'package_family', return_value=None), patch.object(setup, 'FROZEN', True), \
                patch.object(setup, 'permanent_home', return_value=self.old), patch.object(sys, 'platform', 'win32'), \
                patch.object(setup, 'game_folder', return_value=game), patch.object(processes, 'elevated', return_value=False), \
                self.assertRaises(setup.SetupFailure) as refused:
            setup.run_setup(str(game), False, False, setup.TEXT['en'], progress=lambda _: None)
        self.assertEqual(refused.exception.args, ('store_app',))
        self.assertFalse(self.old.exists())


class WordsTest(StoreCase):
    WRONG = re.compile(r'ForeverLinkSetup|Task Manager|Task Scheduler|from your desktop|desktop shortcut|ForeverLink Setup'
                       '|任务管理器|任务计划|从桌面|桌面上|桌面快捷方式|安装程序')
    # Removal by our own window, its shortcut and the message about a deleted program never appear in the Store app.
    UNUSED = {'shortcut', 'shortcut_error', 'remove_what', 'disappeared', 'store_app', 'trash_app'}

    def test_no_step_that_does_not_exist_in_the_store_app(self):
        for zh in (False, True):
            for key, text in setup_window.words(zh).items():
                if key not in self.UNUSED:
                    self.assertNotRegex(text, self.WRONG, key)
        pages, steps = ({language: dict(rows) for language, rows in texts.items()} for texts in (pair_page.TEXT, setup_step.STEPS))
        for rows in (*store_words.adapt(pages, 'page').values(), *store_words.adapt(steps, 'steps').values()):
            for key, text in rows.items():
                if key != 'unsafe_link':
                    self.assertNotRegex(str(text), self.WRONG, key)

    def test_home_page_in_both_languages(self):
        facts = {'catalog': home_page.load_catalog(), 'os': 'Windows', 'helper': '0.4.86', 'addon': '0.4.86', 'uninstall': 'settings', 'local': [],
                 'installed': {}, 'reads': {}}
        for zh, stays, update in ((False, 'The addon stays in the game.', 'A new version starts after you restart your computer.'),
                                  (True, '插件会留在游戏里。', '重启电脑后换成新版本')):
            page = home_page.render(facts, zh, 'n', 'c', 60)
            self.assertNotRegex(page, self.WRONG)
            self.assertEqual(page.count(stays), 1)
            self.assertEqual(page.count('/zh/changes"' if zh else '.com/changes"'), 1)
            self.assertEqual(page.count(update), 1)  # The running helper keeps the old version in use until then.
            self.assertEqual(page.count('Interface → AddOns'), 1)

    def test_other_builds_keep_their_words(self):
        with patch.object(processes, 'package_family', return_value=None):
            for index, zh in enumerate((False, True)):
                self.assertEqual({key: value for key, value in setup_window.words(zh).items() if key != 'where'},
                                 {key: pair[index] for key, pair in setup_window.COPY.items() if key != 'where'})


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
                (store_setup, 'missing_step', lambda _: 'save'), (setup, 'windows_config_owned_by_user', lambda _: True), (setup, 'validate_save_folders', lambda _: None),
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
        with file_lock(lock, wait=False), self.assertRaises(launch_agent.InstallError), ExitStack() as recovery:
            store_setup.pause_own(self.home, recovery, wait=0.2)


if __name__ == '__main__':
    unittest.main()
