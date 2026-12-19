"""Background companion logs carry a time and name the step that timed out."""
from contextlib import nullcontext, redirect_stderr
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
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


if __name__ == '__main__':
    unittest.main()
