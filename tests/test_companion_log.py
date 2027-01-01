"""Background companion logs carry a time and name the step that timed out."""
from contextlib import nullcontext, redirect_stderr, suppress
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError

import companion
from forever_config import Config
from state_files import file_lock
import sync


class CompanionLogTests(unittest.TestCase):
    def test_each_line_gets_one_timestamp(self):
        out = io.StringIO()
        log = companion.Stamped(out)
        log.write('first\nsec')
        log.write('ond\n')
        lines = out.getvalue().splitlines()
        self.assertEqual(len(lines), 2)
        self.assertTrue(all(re.match(r'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d ', line) for line in lines))
        self.assertTrue(lines[1].endswith(' second'))

    def test_waiting_for_a_character_logs_the_reason_not_the_class_name(self):
        from forever_config import NoCharacterSave
        reason = 'No matching character save. Log in with ForeverLink enabled, then run /reload.'
        self.assertEqual(companion.waiting_status(NoCharacterSave(reason)), reason)
        self.assertEqual(companion.waiting_status(ValueError('Choose a WoW account folder in setup.')),
                         'Choose a WoW account folder in setup.')
        self.assertEqual(companion.waiting_status(TimeoutError()), 'TimeoutError')

    def test_waiting_names_the_missing_step_once_in_both_languages(self):
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp) / '_forever_'
            addon = game / 'Interface/AddOns/ForeverLink'
            (game / 'Interface/AddOns').mkdir(parents=True)
            settings = Path(tmp) / 'settings.json'
            settings.write_text(json.dumps({'mode': 'cloud', 'wow_dir': str(game), 'account_pending': 'first',
                                            'state_dir': str(Path(tmp) / 'state')}))

            def install():
                addon.mkdir()
                (addon / 'ForeverLink.toc').write_text('')

            def save():
                saved = game / 'WTF/Account/Fixture/SavedVariables'
                saved.mkdir(parents=True)
                (saved / 'ForeverLink.lua').write_text('ForeverLinkDB = {}')

            def stop():
                raise KeyboardInterrupt

            steps = iter([lambda: None, install, lambda: None, save, lambda: None, stop])
            errors = io.StringIO()
            with patch('pair_page.serve_in_background'), patch.object(companion, 'register_stack_dump'), \
                    patch.object(companion.time, 'sleep', side_effect=lambda _: next(steps)()), redirect_stderr(errors), \
                    self.assertRaises(KeyboardInterrupt):
                companion.run(SimpleNamespace(config=settings, local=False, once=False, autostart_log=None))
        self.assertEqual(errors.getvalue().splitlines(), [
            'The ForeverLink addon isn’t installed / 还没装 ForeverLink 插件',
            'Log in so ForeverLink can read your character / 登录游戏，让 ForeverLink 读取角色',
            'Allow the connection in your AI app / 在 AI 应用里允许连接',
        ])

    def test_startup_snapshot_retries_in_parent_and_defers_health(self):
        # Run each spawned job inline, still using its pipe and the actual publish/receipt path.
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            config = Config(folder, folder, cloud=True, origin='https://cloud.example', write_token='x' * 64)
            now = [1000]
            ctx = companion.multiprocessing.get_context('spawn')
            def inline(*, target, args, daemon):
                return Mock(start=lambda: target(*args), exitcode=0)
            opener = Mock(open=Mock(side_effect=TimeoutError()))
            errors = io.StringIO()
            with patch.object(ctx, 'Process', side_effect=inline), patch('sync.snapshot', return_value={'n': 1}), \
                    patch('sync.questdb.build', return_value=None), patch('sync.time.monotonic', side_effect=lambda: now[0]), \
                    patch('sync.urllib.request.build_opener', return_value=opener), redirect_stderr(errors):
                startup = sync.NetworkStartup()
                retry = sync.StartupRetry(startup)
                for elapsed, delay in [(0, 5), (5, 10), (15, 20), (35, 40), (75, 80), (155, 120), (180, 120)]:
                    now[0] = 1000 + elapsed
                    self.assertFalse(companion.refresh_snapshot(config, None, retry=retry))
                    self.assertEqual(retry.delay, delay)
                    self.assertFalse(list(folder.glob('cloud-pause.*.snapshot.json')))
                self.assertEqual(len(errors.getvalue().splitlines()), 1)
                self.assertNotIn('failed', errors.getvalue())
                now[0] += 1
                self.assertFalse(companion.refresh_snapshot(config, None, retry=retry))
                self.assertTrue(list(folder.glob('cloud-pause.*.snapshot.json')))
                self.assertIn('Snapshot refresh failed (TimeoutError)', errors.getvalue())
                opener.open.side_effect = None
                opener.open.return_value = nullcontext(Mock(status=204, headers={}))
                self.assertTrue(companion.refresh_snapshot(config, None, retry=retry))
                self.assertEqual(retry.delay, 0)
                self.assertFalse(list(folder.glob('cloud-pause.*.snapshot.json')))

    def test_startup_transport_notice_is_shared_and_http_errors_still_reach_health(self):
        with tempfile.TemporaryDirectory() as tmp, redirect_stderr(io.StringIO()) as errors, \
                patch('sync.time.monotonic', return_value=1000) as clock:
            startup = sync.NetworkStartup()
            live, snapshot = sync.StartupRetry(startup), sync.StartupRetry(startup)
            self.assertTrue(live.defer())
            self.assertTrue(snapshot.defer())
            self.assertEqual(len(errors.getvalue().splitlines()), 1)
            for code in [429, 422]:
                failure = sync.UploadFailure(Path(tmp) / 'cloud-pause', 'live')
                with HTTPError('https://cloud.example/live', code, 'synthetic', {'Retry-After': '90'}, None) as error:
                    self.assertFalse(sync.network_error(error))
                    failure.record(error, 'digest', live.until)
                detail = json.loads(failure.path.read_text())
                self.assertEqual(detail['status'], code)
                if code == 429:
                    self.assertEqual(detail['retryAt'], detail['at'] + 90)
                else:
                    self.assertEqual(detail['rejected'], 'digest')
                    failure.record(TimeoutError(), 'other', live.until)
                    self.assertEqual(json.loads(failure.path.read_text()), detail)
            clock.return_value += 181
            live.reset()
            self.assertFalse(live.defer())
            self.assertEqual(live.delay, 0)

    def test_manual_sync_reports_lock_wait_once_then_times_out(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            with file_lock(folder / 'snapshot.lock'), redirect_stderr(io.StringIO()) as errors, \
                    patch('sys.argv', ['sync.py', '--config', 'synthetic.json']), \
                    patch.object(sync, 'load_config', return_value=Config(folder, folder)), \
                    patch.object(sync, 'discover'), patch.object(sync, 'snapshot') as snapshot, \
                    patch.object(sync, 'SNAPSHOT_LOCK_TIMEOUT', 0.25, create=True), \
                    patch('state_files.time.monotonic', side_effect=[0, 0, 0.3]), \
                    patch('state_files.time.sleep', side_effect=[None, AssertionError('waiting without a deadline')]):
                self.assertEqual(sync.main(), 1)
            self.assertEqual(errors.getvalue().count("Waiting for the companion's snapshot refresh…"), 1)
            self.assertIn('Timed out after 0.25s waiting for snapshot.lock', errors.getvalue())
            snapshot.assert_not_called()

    def test_refresh_process_propagates_sync_failure_to_stamped_log(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            invalid_state = folder / 'not-a-directory'
            invalid_state.touch()
            config = Config(folder, invalid_state)
            errors = io.StringIO()
            with redirect_stderr(companion.Stamped(errors)), \
                    patch('companion.time.monotonic', side_effect=[0, 11.5]):
                self.assertFalse(companion.refresh_snapshot(config, None))
        self.assertRegex(errors.getvalue(), r'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d Snapshot refresh failed \(FileExistsError\)')
        self.assertIn('Snapshot refresh took 11.5s', errors.getvalue())

    def run_with_bundle(self, folder, *, frozen=True, cloud=True, before_capture=lambda bundle: None, during_capture=lambda: None,
                        account=None, played=lambda refreshed: None):
        """Run the companion over a synthetic unpacked bundle. Every bundled file is four days old."""
        bundle, outside = folder / '_MEIfixture', folder / 'outside'
        for path in (bundle / 'base_library.zip', bundle / 'companion/live.py', bundle / 'data/content.json',
                     outside / 'kept.txt'):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('synthetic')
        (bundle / 'linked-file').symlink_to(outside / 'kept.txt')
        (bundle / 'linked-folder').symlink_to(outside, target_is_directory=True)
        old = time.time() - 4 * 86400
        for path in [*bundle.rglob('*'), bundle, outside / 'kept.txt', outside]:
            if not path.is_symlink():
                os.utime(path, (old, old))
        config = Config(folder, folder / 'state', cloud=cloud, config_path=folder / 'forever.config.json', official_news=False,
                        account=account)
        config.state_dir.mkdir()
        (folder / 'forever.config.json').write_text('{}')
        refreshed = []
        threads = set(threading.enumerate())

        def choose_player(_config):
            before_capture(bundle)
            return config, SimpleNamespace(region='US')

        def capture(*_args, stop_capture=None, **_kwargs):
            deadline = time.monotonic() + 5
            while not refreshed and time.monotonic() < deadline:
                if stop_capture and stop_capture():
                    return None
                time.sleep(0.01)
            during_capture()
            played(refreshed)
            raise ValueError('fixture finished')

        errors = io.StringIO()
        with patch.object(companion.sys, 'frozen', frozen, create=True), \
                patch.object(companion.sys, '_MEIPASS', str(bundle), create=True), \
                patch.object(companion, 'load_config', return_value=config), \
                patch.object(companion, 'first_player', side_effect=choose_player) as chosen, \
                patch.object(companion, 'register_stack_dump'), patch('pair_page.serve_in_background'), \
                patch.object(companion.processes, 'obey_stop_requests'), \
                patch.object(companion, 'pull_feedback'), patch.object(companion, 'MARKER_CHECK', 0.01), \
                patch.object(companion, 'refresh_snapshot', side_effect=lambda *a, **k: refreshed.append(1) or True), \
                patch.object(companion.live, 'run', side_effect=capture), redirect_stderr(errors):
            result = companion.run(SimpleNamespace(config=folder / 'forever.config.json', local=False, once=False, autostart_log=None))
        self.assertEqual(chosen.call_count, 1)
        # A leftover loop would spin in later tests that replace time.sleep.
        self.assertEqual(set(threading.enumerate()) - threads, set())
        return result, errors.getvalue(), refreshed, bundle, outside, old

    @unittest.skipUnless(os.name == 'posix', 'macOS and Linux clean the temporary folder by age')
    def test_each_snapshot_pass_keeps_the_unpacked_bundle_recent(self):
        with tempfile.TemporaryDirectory() as directory:
            _, log, refreshed, bundle, outside, old = self.run_with_bundle(Path(directory))
            self.assertTrue(refreshed)
            self.assertEqual(log, 'Live capture failed (ValueError)\n')
            for path in [bundle, *bundle.rglob('*')]:
                if not path.is_symlink():
                    self.assertGreater(path.stat().st_mtime, old + 86400, path.name)
                    self.assertGreater(path.stat().st_atime, old + 86400, path.name)
            for path in (outside, outside / 'kept.txt'):
                self.assertAlmostEqual(path.stat().st_mtime, old, delta=2)

    def test_a_new_save_is_read_soon_and_once(self):
        with tempfile.TemporaryDirectory() as directory:
            save = Path(directory) / 'WTF/Account/FixtureA/SavedVariables/ForeverLink.lua'
            save.parent.mkdir(parents=True)
            save.write_text('first')
            seen = []

            def played(refreshed):
                time.sleep(0.2)
                seen.append(len(refreshed))  # Nothing changed.
                save.write_text('after a /reload')
                time.sleep(0.5)
                seen.append(len(refreshed))
            with patch.object(companion, 'SAVE_GAP', 0.05):
                self.run_with_bundle(Path(directory), account='FixtureA', played=played)
            self.assertEqual(seen, [1, 2])

    def test_the_marker_returns_right_after_an_addon_update(self):
        with tempfile.TemporaryDirectory() as directory:
            marker = Path(directory) / 'Interface/AddOns/ForeverLink/Helper.lua'
            marker.parent.mkdir(parents=True)

            def marked():
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    with suppress(OSError):
                        if 'installed = true' in marker.read_text():
                            return True
                    time.sleep(0.01)

            def update():
                self.assertTrue(marked())
                time.sleep(0.05)
                marker.write_text('-- The packaged copy is empty.\n')
                self.assertTrue(marked())
            self.run_with_bundle(Path(directory), frozen=False, during_capture=update)

    @unittest.skipUnless(os.name == 'posix', 'macOS and Linux clean the temporary folder by age')
    def test_a_bundle_that_lost_files_stops_the_helper_for_a_restart(self):
        for cloud in (True, False):
            with self.subTest(cloud=cloud), tempfile.TemporaryDirectory() as directory:
                result, log, refreshed, *_ = self.run_with_bundle(
                    Path(directory), cloud=cloud, before_capture=lambda bundle: (bundle / 'base_library.zip').unlink())
                self.assertEqual(result, 1)
                self.assertFalse(refreshed)
                self.assertEqual(len(log.splitlines()), 1)
                self.assertIn('temporary files were removed', log)

    @unittest.skipUnless(os.name == 'posix', 'macOS and Linux clean the temporary folder by age')
    def test_a_source_run_never_touches_or_stops_for_bundle_files(self):
        with tempfile.TemporaryDirectory() as directory:
            _, log, refreshed, bundle, _, old = self.run_with_bundle(
                Path(directory), frozen=False, before_capture=lambda bundle: (bundle / 'base_library.zip').unlink())
            self.assertTrue(refreshed)
            self.assertNotIn('temporary files', log)
            self.assertAlmostEqual((bundle / 'data/content.json').stat().st_mtime, old, delta=2)


if __name__ == '__main__':
    unittest.main()
