"""Background companion logs carry a time and name the step that timed out."""
from contextlib import redirect_stderr
import io
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import character_context
import companion
from forever_config import Config
import questdb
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

    def test_lua_export_timeouts_name_the_script(self):
        def time_out(cmd, *, timeout, **kwargs):
            raise subprocess.TimeoutExpired(cmd, timeout)

        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            (folder / 'AttuneClassQuests.lua').touch()
            (folder / 'Data_Gear.lua').touch()
            with patch('shutil.which', return_value='luajit'), patch('subprocess.run', side_effect=time_out):
                for build, name, seconds in [
                    (lambda: character_context.generated_attunes(folder, 'HUNTER', 'Alliance'), 'attune_export.lua', 30),
                    (lambda: questdb.gear(folder), 'gear_export.lua', 60),
                ]:
                    with self.subTest(script=name):
                        with self.assertRaises(subprocess.TimeoutExpired) as raised:
                            build()
                        self.assertEqual(sync.upload_status(raised.exception), f'TimeoutExpired: {name} after {seconds}s')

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
