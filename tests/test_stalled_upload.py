"""The capture loop while the network holds, cuts or reroutes its uploads. Synthetic files and no network."""
from contextlib import nullcontext, redirect_stderr
import io
import json
import os
from pathlib import Path
from queue import Empty, Queue
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

import live
from sync import NetworkStartup

HEADERS = {'X-ForeverLink-Pull': '1', 'X-ForeverLink-Combat': '1', 'X-ForeverLink-Live-Interval': '600',
           'X-ForeverLink-Live-Checkpoint': '1'}


class Fixture(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        (self.root / 'Logs').mkdir()
        self.seq, self.errors = 0, io.StringIO()
        for fake in (patch.object(live, 'make_alias', return_value=(lambda *_: 'fixture', self.root)),
                     patch.object(live, 'game_running', return_value=True), redirect_stderr(self.errors)):
            self.enterContext(fake)

    def record(self, kind, body):
        self.seq += 1
        text = json.dumps(body)
        parts = [text[i:i + 1600] for i in range(0, len(text), 1600)]
        with (self.root / 'Logs/General.log').open('a') as log:
            for part, chunk in enumerate(parts, 1):
                log.write(f'FLK1 fixture {self.seq} {kind} {part}/{len(parts)} {int(time.time())} {chunk}\n')

    def scan(self, count, ago=0):
        self.record('ahScan', {'at': int(time.time()) - ago, 'market': 'faction', 'ref': [],
                               'items': [[i, 100 + ago, 1, 5, 100, [[100, 5]]] for i in range(1, count + 1)]})

    def run_loop(self, stop, **options):
        live.run(self.root, 'https://fixture.invalid', self.root / 'live-state.json', token='synthetic-token',
                 player=Mock(id='fixture', region='US'), cloud_interval=600, stop_capture=stop, **options)


class Socket:
    """The Cloud end of one WebSocket."""
    ABNF = SimpleNamespace(OPCODE_CLOSE=8, OPCODE_TEXT=1)
    WebSocketException = WebSocketBadStatusException = ConnectionError

    def __init__(self):
        self.incoming, self.sent, self.pulls = Queue(), Queue(), 0

    def create_connection(self, *_args, **_options):
        return Mock(getstatus=lambda: 101, getheaders=lambda: {}, recv_data=lambda **_: self.incoming.get(), send=self.send,
                    abort=lambda: self.incoming.put((8, b'')))

    def send(self, body):
        if body != 'ping':
            self.sent.put((time.monotonic(), json.loads(body)))

    def pull(self, timeout=2.5):
        """Seconds until the answer and its document, or (None, None) when Cloud has given up."""
        self.pulls += 1
        asked = time.monotonic()
        self.incoming.put((1, json.dumps({'type': 'pull', 'id': f'pull{self.pulls}'}).encode()))
        try:
            at, message = self.sent.get(timeout=timeout)
        except Empty:
            return None, None
        self.incoming.put((1, json.dumps({'type': 'ack', 'id': message['id'], 'ok': True}).encode()))
        return at - asked, message['doc']


class StalledUploadTest(Fixture):
    def stall(self, path, during, outcome=None):
        """Hold the first upload to `path` while `during` asks. Returns every upload in order."""
        cloud, held, release, stop = Socket(), threading.Event(), threading.Event(), threading.Event()
        uploads, open_now, most = [], [0], [0]

        def put(request, timeout=None):
            if request.get_method() == 'GET':
                return nullcontext(Mock(read=lambda _limit: b'{"due":false}'))
            open_now[0] += 1
            most[0] = max(most[0], open_now[0])
            uploads.append((request.selector, json.loads(request.data)))
            try:
                if request.selector == path and not held.is_set():
                    held.set()
                    release.wait(10)
                    if outcome:
                        raise outcome
                return nullcontext(Mock(status=204, headers=HEADERS))
            finally:
                open_now[0] -= 1

        with patch('live_socket.websocket', cloud), patch('live.urllib.request.build_opener', return_value=Mock(open=put)):
            loop = threading.Thread(target=self.run_loop, args=(stop.is_set,), daemon=True)
            loop.start()
            try:
                self.assertTrue(held.wait(5), f'no {path} upload')
                during(cloud)
                release.set()
                time.sleep(0.8)
            finally:
                release.set()
                stop.set()
                loop.join(5)
            self.assertFalse(loop.is_alive())
        self.assertEqual(most[0], 1)
        return uploads

    def test_a_pull_is_answered_with_new_data_while_any_upload_hangs(self):
        for path in ('/live', '/live/market', '/live/combat'):
            with self.subTest(path=path):
                self.setUp()
                self.record('player', {'name': 'Fixture', 'level': 40})
                self.scan(3)
                if path == '/live/combat':
                    self.enterContext(patch('history_outbox.HistoryOutbox.combat_batch',
                                            return_value=({'id': 'fixture', 'encounters': []}, [])))

                def during(cloud):
                    for level in (41, 42):
                        self.record('player', {'name': 'Fixture', 'level': level})
                        waited, doc = cloud.pull()
                        self.assertIsNotNone(waited, 'no answer within the 2.5 s Cloud waits')
                        self.assertLess(waited, 0.6)
                        self.assertEqual(doc['characters']['fixture']['sections']['player']['data']['level'], level)
                self.stall(path, during)

    def test_a_login_of_another_character_during_the_upload_is_left_to_the_main_loop(self):
        self.enterContext(patch.object(live, 'make_alias', return_value=(
            lambda name, _realm: 'fixture' if name == 'Fixture' else 'other', self.root)))
        self.record('player', {'name': 'Fixture', 'level': 40})

        def during(cloud):
            self.record('player', {'name': 'Another', 'level': 10})
            self.assertEqual(cloud.pull(timeout=1), (None, None))
        self.stall('/live', during)

    def test_a_late_upload_that_cloud_refuses_as_older_than_the_answer_is_not_a_failure(self):
        self.record('player', {'name': 'Fixture', 'level': 40})

        def during(cloud):
            self.record('player', {'name': 'Fixture', 'level': 41})
            self.assertIsNotNone(cloud.pull()[0])
        uploads = self.stall('/live', during, HTTPError('https://fixture.invalid/live', 409, 'fixture', {},
                                                        io.BytesIO(b'{"error":"outdated_upload"}')))
        self.assertNotIn('failed', self.errors.getvalue())
        self.assertFalse(list(self.root.glob('*.live.json')))
        # The checkpoint is still due, so it follows at once with the newer capture.
        levels = [doc['characters']['fixture']['sections']['player']['data']['level'] for path, doc in uploads if path == '/live']
        self.assertEqual(levels, [40, 41])

    def test_history_recorded_while_an_upload_hangs_is_neither_lost_nor_acknowledged_early(self):
        self.record('player', {'name': 'Fixture', 'level': 40})
        self.record('loot', {'id': 1, 'count': 1})
        answers = []

        def during(cloud):
            self.record('loot', {'id': 2, 'count': 1})
            answers.append(cloud.pull(timeout=2.5)[1])
        uploads = self.stall('/live', during, TimeoutError())
        items = lambda doc: [row['data']['id'] for row in doc['farm']['events'] if row['kind'] == 'loot']
        self.assertEqual(items(uploads[0][1]), [1])
        self.assertEqual(items(answers[0]), [1, 2])


class LoopTest(Fixture):
    def loop(self, put, each_second, seconds, **options):
        """The real loop with a clock that moves one second per pass."""
        start, passes = 1796400000, [0]
        now = lambda: start + passes[0]

        def tick(_seconds):
            passes[0] += 1
            each_second(passes[0])
        with patch('live_socket.LiveSocket.set_running', lambda sock, active: setattr(sock, 'connected', active)), \
                patch('live_socket.LiveSocket.wait_for_capture', side_effect=tick), \
                patch('live.time.time', side_effect=now), patch('live.time.monotonic', side_effect=now), \
                patch('live.urllib.request.build_opener', side_effect=lambda *_: Mock(open=put(os.environ.get('https_proxy')))):
            self.record('player', {'name': 'Fixture'})
            each_second(0)
            self.run_loop(lambda: passes[0] >= seconds, **options)

    def test_new_bags_do_not_upload_the_same_scan_again(self):
        markets = []

        def put(_proxy):
            def send(request, timeout=None):
                if request.selector == '/live/market':
                    markets.append(json.loads(request.data))
                return nullcontext(Mock(status=204, headers=HEADERS))
            return send

        def play(second):
            if second in (0, 400):
                self.scan(300)
            if second in (100, 200, 300):  # Only 128 past prices fit. These items are not among the first ones.
                self.record('bags', {'items': [[200 + second // 100, 1]]})
            if second == 390:
                local = json.loads((self.root / 'live-market.json').read_text())
                self.assertIn('203', local['priceHistory']['fixture']['faction'])
        self.loop(put, play, 500)
        self.assertEqual([len(doc['scans']) for doc in markets], [1, 1])
        self.assertNotIn('203', markets[0]['priceHistory']['fixture']['faction'])
        self.assertIn('203', markets[1]['priceHistory']['fixture']['faction'])
        # A restart recognizes the scan it already sent.
        self.loop(put, lambda second: None, 100)
        self.assertEqual(len(markets), 2)

    def test_after_a_network_error_the_next_connection_reads_the_proxy_settings_again(self):
        for up in (0, 600):
            with self.subTest(helper_up_for=up), patch.dict(os.environ, {'https_proxy': 'http://old.invalid:1'}):
                self.setUp()
                used = []

                def put(proxy):
                    def send(request, timeout=None):
                        used.append(proxy)
                        if 'old' in proxy:
                            raise URLError(OSError('Tunnel connection failed: 502'))
                        return nullcontext(Mock(status=204, headers=HEADERS))
                    return send

                def play(second):
                    if second == 3:
                        os.environ['https_proxy'] = 'http://new.invalid:1'
                startup = NetworkStartup()
                startup.until = 1796400000 + 180 - up
                self.loop(put, play, 60, startup=startup)
                self.assertEqual(used[0], 'http://old.invalid:1')
                self.assertEqual(set(used[1:]), {'http://new.invalid:1'})


if __name__ == '__main__':
    unittest.main()
