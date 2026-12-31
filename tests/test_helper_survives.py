"""A file that is locked for a moment must not stop the helper, lose records or send them twice."""
from contextlib import nullcontext, redirect_stderr
import gzip
import io
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from character_context import owner_instance_observations
import companion
from forever_config import Config
from history_outbox import HistoryOutbox
import launch_agent
import live
import state_files
from wow_paths import UnsafeLink


def locked(path):
    return PermissionError(13, 'synthetic sharing violation', str(path))


class Fixture(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / 'Private User' / 'state'
        self.root.mkdir(parents=True)
        self.errors = io.StringIO()
        for fake in (redirect_stderr(self.errors), patch.dict(state_files.faults, clear=True)):
            fake.__enter__()
            self.addCleanup(fake.__exit__, None, None, None)


@unittest.skipUnless(os.name == 'nt', 'Only Windows refuses to replace an open file')
class RealSharingTest(Fixture):
    def test_a_real_reader_never_stops_a_save(self):
        path, held = self.root / 'live-state.json', threading.Event()
        state_files.write_json(path, {'n': 0})

        def read():
            for _ in range(20):
                with state_files.retry_sharing(path.open, 'rb'):
                    held.set()
                    time.sleep(0.1)
                time.sleep(0.1)  # Longer than the wait between two attempts.

        # The hold must be long enough to refuse an unprotected replace, or this test proves nothing.
        with path.open('rb'), patch.object(state_files, 'SHARING_TRIES', 1), self.assertRaises(PermissionError):
            state_files.write_json(path, {'n': -1})
        reader = threading.Thread(target=read)
        reader.start()
        self.assertTrue(held.wait(5))
        for n in range(1, 11):
            state_files.write_json(path, {'n': n})
        reader.join()
        self.assertEqual(state_files.read_json(path), {'n': 10})
        self.assertEqual([entry.name for entry in self.root.iterdir()], ['live-state.json'])


class SharingTest(Fixture):
    def setUp(self):
        super().setUp()
        self.path = self.root / 'live-state.json'
        self.path.write_text('{"old":1}')
        for fake in (patch.object(state_files, 'SHARING_TRIES', 5), patch.object(state_files.time, 'sleep')):
            fake.start()
            self.addCleanup(fake.stop)

    def replace_failing(self, times):
        real, left = os.replace, [times]

        def replace(source, target):
            if left[0]:
                left[0] -= 1
                raise PermissionError(13, 'synthetic', str(source), None, str(target))
            real(source, target)
        return patch.object(state_files.os, 'replace', side_effect=replace)

    def test_a_replace_that_is_refused_a_few_times_succeeds(self):
        with self.replace_failing(4) as replace:
            state_files.write_json(self.path, {'new': 1})
        self.assertEqual(replace.call_count, 5)
        self.assertEqual(state_files.read_json(self.path), {'new': 1})
        self.assertEqual(list(self.root.iterdir()), [self.path])

    def test_a_lasting_refusal_names_the_file_and_leaves_the_old_copy(self):
        with self.replace_failing(99), self.assertRaises(PermissionError) as failed:
            state_files.write_json(self.path, {'new': 1})
        self.assertEqual(failed.exception.filename, str(self.path))
        self.assertEqual(state_files.read_json(self.path), {'old': 1})
        self.assertEqual(list(self.root.iterdir()), [self.path])

    def test_readers_wait_for_the_writer_too(self):
        self.path.write_text(json.dumps({'characters': {'id': {'events': [
            {'kind': 'loot', 'eventTime': 5, 'data': {'instance': 'Fixture Raid'}}]}}}))
        raw = self.path.read_bytes()
        for read in (lambda: owner_instance_observations(self.path, 'id'), lambda: state_files.read_json(self.path)):
            with patch.object(Path, 'read_bytes', side_effect=[locked(self.path), locked(self.path), raw]):
                self.assertTrue(read())


class CaptureTest(Fixture):
    def setUp(self):
        super().setUp()
        self.now = 1796400000.0
        self.log = self.root / 'Logs/General.log'
        self.log.parent.mkdir()
        self.log.write_text('')
        self.seq = 0
        self.sent = []
        self.record('player', {'name': 'Fixture', 'instance': {'name': 'Fixture Raid', 'type': 'raid'}})

    def record(self, kind, body):
        self.seq += 1
        with self.log.open('a') as stream:
            stream.write(f'FLK1 fixture {self.seq} {kind} 1/1 {int(self.now)} {json.dumps(body)}\n')

    def loot(self, item):
        self.record('loot', {'id': item, 'count': 1, 'instance': 'Fixture Raid'})

    def capture(self, each_pass, *, passes=20, connected=False):
        """Run the real loop in Cloud mode. Every pass advances the clock by one second."""
        done = [0]

        def put(request, **_options):
            if request.selector == '/live/status':
                return nullcontext(Mock(status=200, read=lambda _limit: b'{"due":false}'))
            data = gzip.decompress(request.data) if request.get_header('Content-encoding') == 'gzip' else request.data
            if request.selector == '/live':
                self.sent.extend((row['key'], row['recent']['data']['id'])
                                 for row in json.loads(data).get('farm', {}).get('events', []))
            return nullcontext(Mock(status=204, headers={'X-ForeverLink-Pull': '1', 'X-ForeverLink-Live-Interval': '30'}))

        def tick(_seconds):
            done[0] += 1
            self.now += 1
            each_pass(done[0])

        with patch('live.make_alias', return_value=(lambda *_: 'fixture', self.root)), \
                patch('live.game_running', return_value=True), \
                patch('live_socket.LiveSocket.set_running', lambda sock, active: setattr(sock, 'connected', connected and active)), \
                patch('live_socket.LiveSocket.wait_for_capture', side_effect=tick), \
                patch('live.time.time', side_effect=lambda: self.now), \
                patch('live.time.monotonic', side_effect=lambda: self.now), \
                patch('live.urllib.request.build_opener', return_value=Mock(open=put)):
            live.run(self.root, 'https://fixture.invalid', self.root / 'live-state.json',
                     player=Mock(id='fixture', region='US'), token='fixture', cloud_interval=30,
                     stop_capture=lambda: done[0] >= passes)

    def test_records_arrive_once_while_the_checkpoint_cannot_be_written(self):
        write, refused = live.write_json, []

        def write_json(path, data, **options):
            if path.name.endswith('.checkpoint.gz') and self.now < 1796400040:
                refused.append(self.now)
                raise locked(path)
            write(path, data, **options)

        with patch('live.write_json', side_effect=write_json):
            self.capture(lambda n: self.loot(1000 + n) if n <= 5 else None, passes=110)
        self.assertEqual([item for _, item in self.sent], [1001, 1002, 1003, 1004, 1005])
        self.assertLess(len(refused), 8)  # backoff, not one attempt per pass
        self.assertEqual(len(self.errors.getvalue().splitlines()), 1)
        self.assertIn('live-state.json.checkpoint.gz (PermissionError 13)', self.errors.getvalue())
        self.assertNotIn('Private User', self.errors.getvalue())
        # The recovered checkpoint covers everything: a restart sends nothing again.
        self.capture(lambda n: None, passes=40)
        self.assertEqual(len(self.sent), 5)

    def test_a_restart_before_the_checkpoint_recovers_repeats_the_same_keys(self):
        # The Worker deduplicates by key, so a repeat is harmless and a missing record is not.
        write = live.write_json

        def write_json(path, data, **options):
            if path.name.endswith('.checkpoint.gz') and self.now > 1796400001:
                raise locked(path)
            write(path, data, **options)

        with patch('live.write_json', side_effect=write_json):
            self.capture(lambda n: self.loot(1000 + n) if n <= 5 else None, passes=50)
        first = list(self.sent)
        self.assertEqual(len(first), 5)
        self.capture(lambda n: self.loot(1006) if n == 2 else None, passes=40)
        self.assertEqual({item for _, item in self.sent}, set(range(1001, 1007)))
        self.assertEqual(len(set(self.sent)), 6)

    def test_a_log_that_cannot_be_opened_is_read_later_from_the_same_place(self):
        real = Path.open

        def refuse(path, *args, **options):
            if path == self.log and args == ('rb',) and 1796400003 <= self.now < 1796400020:
                raise locked(path)
            return real(path, *args, **options)

        with patch.object(Path, 'open', refuse):
            self.capture(lambda n: self.loot(1000 + n) if n <= 9 else None, passes=80)
        self.assertEqual([item for _, item in self.sent], list(range(1001, 1010)))
        self.assertEqual(len(self.errors.getvalue().splitlines()), 1)
        self.assertIn('General.log', self.errors.getvalue())

    def test_a_read_that_fails_halfway_does_not_move_the_cursor(self):
        self.log.write_text('one\ntwo\n')
        tail = live.Tail(self.log)
        real = tail._read

        def fail_late(stream):
            real(stream)
            raise locked(self.log)

        with patch.object(tail, '_read', fail_late), self.assertRaises(PermissionError):
            tail.read()
        self.assertEqual(tail.read(), ['one', 'two'])

    def test_waiting_for_the_next_upload_does_not_rewrite_the_state_file(self):
        # Our own snapshot worker reads this file. Each needless rewrite is a chance to collide with it.
        for connected in (True, False):
            with self.subTest(connected=connected), patch('live.write_json', side_effect=live.write_json) as write:
                self.capture(lambda n: self.loot(2000 + self.seq) if n == 3 else None, passes=25, connected=connected)
                states = [entry for entry in write.call_args_list if entry.args[0].name == 'live-state.json']
                self.assertEqual(len(states), 2)


class RestartTest(Fixture):
    def run_companion(self, outcomes):
        config = Config(self.root, self.root, cloud=False)
        sleeps, own = [], threading.get_ident()

        def sleep(seconds):
            if threading.get_ident() == own:
                sleeps.append(seconds)
            else:  # A news thread that another test started may wake up here. Its wait is not ours.
                threading.Event().wait(.05)

        with patch.object(companion, 'load_config', return_value=config), \
                patch.object(companion, 'first_player', return_value=(config, SimpleNamespace(id='fixture', region='US'))), \
                patch.object(companion, 'register_stack_dump'), patch.object(companion, 'pull_feedback'), \
                patch.object(companion.shutil, 'which', return_value=None), \
                patch.object(companion, 'refresh_snapshot', return_value=True), \
                patch.object(companion.time, 'sleep', side_effect=sleep), \
                patch.object(companion.live, 'run', side_effect=outcomes) as capture:
            result = companion.run(SimpleNamespace(config=self.root / 'forever.config.json', local=True, once=False, autostart_log=None))
        return result, sleeps, capture.call_count, self.errors.getvalue().splitlines()

    def test_transient_local_errors_restart_capture_with_backoff_and_one_log_line(self):
        path = self.root / 'cloud-usage.json'
        result, sleeps, runs, log = self.run_companion([locked(path)] * 8 + [None])
        self.assertEqual((result, runs), (0, 9))
        self.assertEqual(sleeps, [5, 10, 20, 40, 80, 160, 300, 300])
        self.assertEqual(len(log), 1)
        self.assertIn('cloud-usage.json (PermissionError 13)', log[0])
        self.assertNotIn('Private User', log[0])

    def test_a_busy_history_queue_restarts_capture(self):
        result, sleeps, runs, log = self.run_companion([sqlite3.OperationalError('database is locked'), None])
        self.assertEqual((result, sleeps, runs), (0, [5], 2))
        self.assertIn('local history queue (OperationalError', log[0])

    def test_permanent_errors_still_exit(self):
        for error in (UnsafeLink('WTF'), ValueError('synthetic'), sqlite3.DatabaseError('file is not a database')):
            with self.subTest(error=type(error).__name__):
                result, sleeps, runs, log = self.run_companion([error])
                self.assertEqual((result, sleeps, runs), (1, [], 1))
                self.assertIn('Live capture failed', log[-1])

    def test_a_full_disk_under_the_log_does_not_raise(self):
        stream = Mock(write=Mock(side_effect=OSError(28, 'full')), flush=Mock(side_effect=OSError(28, 'full')))
        print('synthetic', file=companion.Stamped(stream), flush=True)
        stream.write.assert_called()


@unittest.skipUnless(shutil.which('node'), 'needs Node to run the launcher')
class LauncherTest(unittest.TestCase):
    """Run the real script with a stand-in for Windows Script Host."""

    def launch(self, runs, passes):
        host = '''
const [runs, passes] = JSON.parse(process.argv[1]), calls = [], sleeps = []
let now = 0, active = 0
class Quit extends Error {}
Date.prototype.getTime = () => now
const WScript = {
  Arguments: {length: 2, Item: i => ['C:\\\\Fixture Dir\\\\ForeverLink.exe', '--companion'][i]},
  Sleep: ms => {
    sleeps.push(ms / 60000); now += ms
    if (sleeps.length === passes) { console.log(JSON.stringify({calls, sleeps})); throw new Quit() }
  },
  Quit: () => { throw new Error('gave up') },
}
function ActiveXObject() {
  this.Run = (command, style, wait) => {
    const [minutes, code] = runs[Math.min(calls.length, runs.length - 1)]
    calls.push([command, style, wait]); now += minutes * 60000
    if (code === null) throw new Error('The system cannot find the file specified.')
    return code
  }
}
try { new Function('WScript', 'ActiveXObject', process.argv[2])(WScript, ActiveXObject) }
catch (error) { if (!(error instanceof Quit)) throw error }
'''
        out = subprocess.run([shutil.which('node'), '-e', host, json.dumps([runs, passes]), launch_agent.WINDOWS_LAUNCHER.decode()],
                             check=True, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
        return json.loads(out.stdout)

    def test_starts_the_helper_hidden_again_after_any_exit(self):
        # Exit status 0 also means "another helper holds the lock", which can end later.
        for status in (1, 0, -1073741510):
            result = self.launch([[90, status]], passes=3)
            self.assertEqual(result['calls'], [['"C:\\Fixture Dir\\ForeverLink.exe" "--companion"', 0, True]] * 3)
            self.assertEqual(result['sleeps'], [1, 1, 1])

    def test_waits_longer_after_each_quick_exit_and_never_gives_up(self):
        for outcome in (1, 0, None):  # None: the program file is missing, for example after an antivirus removed it.
            with self.subTest(outcome=outcome):
                self.assertEqual(self.launch([[0, outcome]], passes=9)['sleeps'], [1, 2, 4, 8, 16, 30, 30, 30, 30])

    def test_a_long_healthy_run_earns_new_attempts(self):
        result = self.launch([[0, 1], [0, 1], [60, 1], [0, 1], [0, 0]], passes=5)
        self.assertEqual(result['sleeps'], [1, 2, 1, 2, 4])


class StartTest(Fixture):
    """At sign-in the helper waits for what is not ready yet instead of ending."""

    def start(self, **options):
        args = SimpleNamespace(config=self.root / 'forever.config.json', local=True, once=False, autostart_log=self.root / 'log', **options)
        with patch.object(companion, 'register_stack_dump'), patch.object(companion, 'pull_feedback'), \
                patch.object(companion, 'first_player', side_effect=lambda config: (config, SimpleNamespace(id='fixture', region='US'))), \
                patch.object(companion.shutil, 'which', return_value=None), \
                patch.object(companion, 'refresh_snapshot', return_value=True), \
                patch.object(companion.live, 'run', return_value=None) as capture:
            return companion.run(args), capture.call_count

    def test_waits_for_settings_and_a_game_folder_that_are_not_there_yet(self):
        config = Config(self.root, self.root, cloud=False)
        missing = [companion.GameNotFound('no game'), locked(self.root / 'forever.config.json'), ValueError('half written')]
        with patch.object(companion, 'load_config', side_effect=[*missing, missing[2], config, config]), \
                patch.object(companion.time, 'sleep') as sleep:
            self.assertEqual(self.start(), (0, 1))
        self.assertEqual(sleep.call_count, 4)
        self.assertEqual(len(self.errors.getvalue().splitlines()), 3)  # One line for each new reason.

    def test_a_start_by_hand_still_reports_and_ends(self):
        with patch.object(companion, 'load_config', side_effect=ValueError('synthetic')):
            result = companion.run(SimpleNamespace(config=self.root / 'x', local=True, once=False, autostart_log=None))
        self.assertEqual(result, 1)

    def test_takes_over_when_another_helper_ends(self):
        config, held = Config(self.root, self.root, cloud=False), []
        holder = state_files.file_lock(self.root / 'companion.lock', wait=False)
        self.assertTrue(holder.__enter__())

        def release(seconds):
            held.append(seconds)
            if len(held) == 2:
                holder.__exit__(None, None, None)
        with patch.object(companion, 'load_config', return_value=config), patch.object(state_files.time, 'sleep', side_effect=release):
            self.assertEqual(self.start(), (0, 1))
        self.assertEqual(held, [10, 10])
        self.assertEqual(self.errors.getvalue().count('already running'), 1)

    def test_a_log_that_cannot_be_opened_does_not_stop_the_helper(self):
        folder = self.root / 'companion.log'
        folder.mkdir()
        argv = ['companion', '--config', str(self.root / 'x'), '--autostart-log', str(folder)]
        with patch.object(companion.sys, 'argv', argv), patch.dict(os.environ), \
                patch.object(companion.os, 'umask'), patch.object(companion, 'run', return_value=0) as run:
            self.assertEqual(companion.main(), 0)
        run.assert_called_once()


class DamagedHistoryTest(Fixture):
    def test_a_queue_damaged_by_a_power_cut_is_set_aside(self):
        path = self.root / 'cloud-history.fixture.sqlite3'
        queue = HistoryOutbox(path, 'fixture')
        queue.capture({str(i): {'key': str(i), 'eventTime': i, 'text': 'x' * 200} for i in range(200)}, {})
        queue.close()
        whole = path.read_bytes()
        for damaged in (b'\0' * len(whole), whole[:4096] + b'\xff' * (len(whole) - 4096)):
            path.write_bytes(damaged)
            queue = HistoryOutbox(path, 'fixture')
            self.addCleanup(queue.close)
            queue.capture({'new': {'key': 'new', 'eventTime': 1}}, {})
            batch, _ = queue.attach({'currentCharacter': 'fixture'})
            self.assertEqual([row['key'] for row in batch['farm']['events']], ['new'])
            queue.close()
            self.assertEqual(path.with_name(path.name + '.damaged').read_bytes(), damaged)
        self.assertIn('damaged', self.errors.getvalue())

    def test_a_locked_queue_is_not_taken_for_a_damaged_one(self):
        path = self.root / 'cloud-history.fixture.sqlite3'
        HistoryOutbox(path, 'fixture').close()
        with patch('history_outbox.sqlite3.connect', side_effect=sqlite3.OperationalError('database is locked')), \
                self.assertRaises(sqlite3.OperationalError):
            HistoryOutbox(path, 'fixture')
        self.assertFalse(path.with_name(path.name + '.damaged').exists())


if __name__ == '__main__':
    unittest.main()
