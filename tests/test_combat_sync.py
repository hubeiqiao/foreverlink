"""Synthetic connected, polling and backlogged companion captures."""
from contextlib import nullcontext
import gzip
import io
import json
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError

import live
from history_outbox import BATCH_ROWS, HistoryOutbox
from tests.test_raid_history import OWNER, raid_rows, feed, history


class CaptureLoopTest(unittest.TestCase):
    def test_connected_capture_pushes_appended_end_without_a_question(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        logs = root / 'Logs'
        logs.mkdir()
        start = int(time.time()) - 60
        records = [('player', {'name': 'Fixture', 'instance': {'name': 'Fixture Raid', 'type': 'raid'}}),
                   ('combatIdentity', {'player': OWNER, 'instance': 'Fixture Raid'})]
        (logs / 'General.log').write_text(''.join(
            f'FLK1 fixture {seq} {kind} 1/1 {start} {json.dumps(body)}\n'
            for seq, (kind, body) in enumerate(records, 1)))
        log = logs / 'WoWCombatLog-fixture.txt'
        lines = [time.strftime('%m/%d/%Y %H:%M:%S', time.localtime(start + offset))
                 + f'.{round(offset * 1000) % 1000:03d}  ' + ','.join(row) + '\n' for offset, row in raid_rows()]
        log.write_text(''.join(lines[:-1]))
        elapsed = 0
        uploads = []

        def tick(seconds):
            nonlocal elapsed
            if elapsed == 0:
                with log.open('a') as stream:
                    stream.write(lines[-1])
            elapsed += seconds

        def put(request, **kwargs):
            data = gzip.decompress(request.data) if request.get_header('Content-encoding') == 'gzip' else request.data
            uploads.append((elapsed, request.selector, json.loads(data)))
            return nullcontext(Mock(status=204, headers={'X-ForeverLink-Pull': '1', 'X-ForeverLink-Combat': '1',
                'X-ForeverLink-Live-Interval': '600', 'X-ForeverLink-Accept-Encoding': 'gzip'}))

        with patch('live.make_alias', return_value=(lambda *_: 'fixture', root)), \
                patch('live.game_running', return_value=True), \
                patch('live_socket.LiveSocket.set_running', lambda sock, active: setattr(sock, 'connected', active)), \
                patch('live_socket.LiveSocket.wait_for_capture', side_effect=tick), \
                patch('live_socket.LiveSocket.respond') as respond, \
                patch('live.time.monotonic', side_effect=lambda: 1000 + elapsed), \
                patch('live.urllib.request.build_opener', return_value=Mock(open=put)):
            live.run(root, 'https://fixture.invalid', root / 'live-state.json', player=Mock(id='fixture', region='US'),
                     token='fixture', cloud_interval=600, stop_capture=lambda: elapsed > 65)
        respond.assert_not_called()
        self.assertEqual([path for _, path, _ in uploads], ['/live', '/live/market', '/live/combat'])
        sent, _, doc = uploads[-1]
        self.assertLessEqual(sent, 30)
        fight, = doc['combat']['encounters']
        self.assertEqual(fight['eventTime'], start + 60)
        self.assertEqual(len(fight['raid']['players']), 4)


class CombatSyncTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.queue = HistoryOutbox(root / 'queue.sqlite3', 'fixture')
        self.addCleanup(self.queue.close)
        self.state = {'currentCharacter': 'fixture', 'characters': {'fixture': {'sections': {}}},
                      'heartbeat': {'gameRunning': True}, 'version': 1}
        patch('time.time', return_value=1796400000).start()
        self.time = patch('time.monotonic', return_value=1000).start()
        self.addCleanup(patch.stopall)
        self.uploader = live.CloudUploader('https://fixture.invalid', lambda: 'fixture', root / 'market', 600,
                                           socket=Mock(connected=True), pause=root / 'pause')
        self.bodies = []

        def record(request, **kwargs):
            body = request.data
            if request.get_header('Content-encoding') == 'gzip':
                body = gzip.decompress(body)
            self.bodies.append((request.selector, json.loads(body)))
            return nullcontext(Mock(status=204, headers={'X-ForeverLink-Pull': '1',
                'X-ForeverLink-Combat': '1', 'X-ForeverLink-Accept-Encoding': 'gzip'}))

        self.uploader.open = record
        self.uploader.send(self.state, b'{}', None)
        self.bodies.clear()

    def fight(self):
        parser = history()
        feed(parser, raid_rows())
        row, = parser.pending.values()
        row['eventTime'] = 1796400000
        with patch('time.time', return_value=row['eventTime']):
            self.queue.capture({}, parser.pending)
        return row

    def test_capture_after_batch_selection_is_visible_on_first_pull_and_safe_from_old_ack(self):
        self.queue.capture({'old': {'key': 'old'}}, {})
        _, before = self.queue.attach(self.state)
        fight = self.fight()
        doc, after = self.queue.attach(self.state)
        self.assertEqual(doc['combat']['encounters'], [fight])
        self.assertGreater(after, before)
        self.queue.acknowledge(before)
        self.assertEqual(self.queue.attach(self.state)[0]['combat']['encounters'], [fight])

    def test_combat_only_push_skips_farm_backlog_without_acknowledging_it(self):
        self.queue.capture({str(i): {'key': str(i)} for i in range(BATCH_ROWS + 1)}, {})
        self.queue.attach(self.state)
        fight = self.fight()
        self.uploader.push_combat(self.queue, 'other')
        self.assertFalse(self.bodies)
        self.time.return_value += 30
        self.uploader.push_combat(self.queue, 'fixture')
        path, doc = self.bodies[0]
        self.assertEqual(path, '/live/combat')
        self.assertEqual(doc, live.project_upload({'version': 1, 'currentCharacter': 'fixture',
            'characters': {'fixture': {'sections': {}}}, 'combat': {'id': 'fixture', 'encounters': [fight]}}))
        self.assertIn('raid', doc['combat']['encounters'][0])
        self.assertLess(self.uploader.used_today(), 4096)
        self.assertEqual(self.queue.db.execute('SELECT kind, count(*) FROM events GROUP BY kind').fetchall(),
                         [('farm', BATCH_ROWS + 1)])
        self.time.return_value += 600
        self.uploader.push_combat(self.queue, 'fixture')
        self.assertEqual(len(self.bodies), 1)

    def test_live_interval_wait_is_specific_to_full_captures(self):
        self.uploader.socket = None
        self.time.return_value += 601
        self.fight()
        capture, _ = self.queue.attach(self.state)
        error = HTTPError('https://fixture.invalid/live', 429, 'fixture', {'Retry-After': '600'},
                          io.BytesIO(b'{"error":"live_interval"}'))
        with patch.object(self.uploader, 'open', side_effect=error), self.assertRaises(HTTPError):
            self.uploader.send(capture, b'{}', None)
        error.close()
        self.time.return_value += 30
        self.assertFalse(self.uploader.send(capture, b'{}', None))
        self.uploader.push_combat(self.queue, 'fixture')
        self.assertEqual([path for path, _ in self.bodies], ['/live/combat'])

    def test_unsupported_or_rolled_back_worker_keeps_regular_history(self):
        fight = self.fight()
        self.uploader.combat_supported = False
        self.uploader.push_combat(self.queue, 'fixture')
        self.assertFalse(self.bodies)
        self.uploader.combat_supported = True
        error = HTTPError('https://fixture.invalid/live/combat', 404, 'fixture', {}, io.BytesIO())
        with patch.object(self.uploader, 'open', side_effect=error), self.assertRaises(HTTPError):
            self.uploader.push_combat(self.queue, 'fixture')
        error.close()
        self.time.return_value += 601
        self.uploader.push_combat(self.queue, 'fixture')
        self.assertFalse(self.bodies)
        self.assertEqual(self.queue.attach(self.state)[0]['combat']['encounters'], [fight])

    def test_disconnected_push_respects_pause_daily_limit_and_retry_and_coalesces(self):
        self.uploader.socket.connected = False
        self.fight()
        self.time.return_value += 30
        self.uploader.usage['bytes'] = live.LIVE_HARD_BYTES
        self.uploader.push_combat(self.queue, 'fixture')
        self.assertFalse(self.bodies)
        self.uploader.usage['bytes'] = 0
        with patch('time.time', return_value=1796400000) as wall:
            error = HTTPError('https://fixture.invalid/live/combat', 429, 'fixture', {'Retry-After': '90'}, io.BytesIO())
            with patch.object(self.uploader, 'open', side_effect=error), self.assertRaises(HTTPError):
                self.uploader.push_combat(self.queue, 'fixture')
            error.close()
            self.time.return_value += 60
            wall.return_value += 60
            self.uploader.push_combat(self.queue, 'fixture')
            self.assertFalse(self.bodies)
            self.time.return_value += 60
            wall.return_value += 60
            self.uploader.push_combat(self.queue, 'fixture')
            self.assertEqual(len(self.bodies), 1)
            self.assertEqual(self.queue.attach(self.state)[1], 0)
            self.fight()
            self.uploader.push_combat(self.queue, 'fixture')
            self.assertEqual(len(self.bodies), 1)
            self.time.return_value += 30
            self.uploader.push_combat(self.queue, 'fixture')
            self.assertEqual(len(self.bodies), 2)
