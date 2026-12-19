"""Cloud uploads stay inside the per-account daily quota and back off when Cloud says it is reached."""
from contextlib import nullcontext, redirect_stderr
import gzip
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError
import urllib.request

import live
from forever_config import Config, DEFAULT_CLOUD_ORIGIN
from sync import http_detail, refresh

TOKEN = 'synthetic-upload-secret-'.ljust(64, 'x')
DAY = 86400
DAILY_BYTES = 448 << 20  # Cloud's default per-account wire budget
DAILY_REQUESTS = 8192


def quota_error(url, code='daily_upload_bytes', wait='3600'):
    body = json.dumps({'error': code, 'error_description': 'synthetic'}).encode()
    return HTTPError(url, 429, 'synthetic', {'Retry-After': wait}, io.BytesIO(body))


def synthetic_live(n, events=300):
    """A live document the size of a played character: full sections and 300 recent events."""
    rows = [{'kind': 'loot', 'eventTime': 1796400000 + i, 'observedAt': 1796400000 + i, 'lineTime': None,
             'source': 'general.log', 'key': f'{i:07x}:{i}',
             'data': {'at': 1796400000 + i, 'bind': 0, 'count': 1 + i % 3, 'id': 1000 + i * 7 % 9000,
                      'instance': 'Synthetic Vale', 'name': f'Synthetic Item {i * 13 % 997}', 'origin': 'loot',
                      'vendor': i % 50}} for i in range(events)]
    sections = {f'section{k}': {'eventTime': 1796400000, 'source': 'general.log',
                                'data': {'rows': [[k, i, f'value {i}'] for i in range(120)]}} for k in range(12)}
    return {'version': 1, 'updatedAt': 1796400000 + n, 'heartbeat': {'at': 1796400000 + n, 'gameRunning': True},
            'currentCharacter': 'id-Synthia',
            'characters': {'id-Synthia': {'sections': {**sections, 'pos': {'eventTime': n, 'data': {'x': n}}},
                                          'events': rows, 'errors': [], 'recipes': {}, 'unavailable': {}}}}


class Recorder:
    def __init__(self, accept_gzip=True):
        self.requests, self.accept_gzip = [], accept_gzip

    def __call__(self, req, **_options):
        self.requests.append((req.selector, req.data, dict(req.header_items())))
        headers = {'X-ForeverLink-Accept-Encoding': 'gzip'} if self.accept_gzip else {}
        return nullcontext(Mock(status=204, headers=headers))

    @property
    def wire(self):
        return sum(len(data) for _, data, _ in self.requests)


class CloudQuotaTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def uploader(self, opener, interval=30):
        uploader = live.CloudUploader(DEFAULT_CLOUD_ORIGIN, lambda: TOKEN, self.root / 'market.sent', interval,
                                      usage=self.root / 'cloud-usage.json', gzip_marker=self.root / 'cloud-gzip',
                                      pause=self.root / 'cloud-pause')
        uploader.open = opener
        return uploader

    def play(self, seconds, *, changing=True, start=20792 * DAY):  # starts at midnight UTC, as Cloud's quota day does
        """Drive the uploader the way live.run does: a 0.5 s loop, a fresh heartbeat every 60 s."""
        opener = Recorder()
        uploader = self.uploader(opener)
        clock = [float(start)]
        with patch('live.time.monotonic', side_effect=lambda: clock[0]), \
                patch('live.time.time', side_effect=lambda: clock[0]), redirect_stderr(io.StringIO()):
            beat, changed, n = None, True, 0
            for second in range(0, seconds, 10):
                clock[0] = start + second
                if beat is None or clock[0] - beat >= 60:
                    beat, changed = clock[0], True
                if changing:
                    n, changed = second, True
                if changed:
                    doc = synthetic_live(n)
                    doc['heartbeat']['at'] = doc['updatedAt'] = beat
                    sent = uploader.send(doc, b'{}', 'same')
                    changed = not (sent or sent is None)
        return opener

    def test_four_hours_of_play_stay_well_under_the_daily_quota(self):
        opener = self.play(4 * 3600)
        self.assertLess(opener.wire, DAILY_BYTES // 2)
        self.assertLess(len(opener.requests), DAILY_REQUESTS // 4)
        # Cloud allows a live upload every 30 s: play keeps that pace.
        self.assertGreater(len(opener.requests), 4 * 3600 / 30 * 0.9)

    def test_a_day_with_the_game_open_never_reaches_the_daily_quota(self):
        opener = self.play(DAY)
        self.assertLess(opener.wire, live.LIVE_SOFT_BYTES)
        self.assertLess(opener.wire, DAILY_BYTES)
        self.assertLess(len(opener.requests), DAILY_REQUESTS // 2)
        self.assertGreaterEqual(len(opener.requests), DAY // 30)

    def test_only_runaway_traffic_changes_the_ordinary_schedule(self):
        self.assertEqual((live.LIVE_SOFT_BYTES, live.LIVE_HARD_BYTES), (512 << 20, 1 << 30))
        opener = Recorder()
        uploader = self.uploader(opener)
        with patch('live.time.monotonic', return_value=100) as clock, redirect_stderr(io.StringIO()):
            uploader.used_today()
            for i, (sent, wait) in enumerate([(12 << 20, 30), (256 << 20, 30), (512 << 20, 120)]):
                uploader.usage['bytes'] = sent
                self.assertTrue(uploader.send(synthetic_live(i), b'{}', None))
                self.assertEqual(uploader.next_attempt, clock.return_value + wait)
                clock.return_value += wait
            uploader.usage['bytes'] = live.LIVE_HARD_BYTES
            self.assertIsNone(uploader.send(synthetic_live(4), b'{}', None))
            self.assertEqual(len(opener.requests), 3)

    def test_heartbeat_only_changes_upload_often_enough_to_stay_online(self):
        opener = self.play(3600, changing=False)
        live_uploads = [r for r in opener.requests if r[0] == '/live']
        # The Worker reports the companion offline 150 s after the last heartbeat (server/live-tools.mjs).
        self.assertLessEqual(len(live_uploads), 3600 / 120 + 1)
        self.assertGreaterEqual(len(live_uploads), 3600 / 150)

    def test_uploads_are_gzipped_once_cloud_advertises_it_and_fall_back_when_refused(self):
        opener = Recorder()
        uploader = self.uploader(opener)
        with patch('live.time.monotonic', return_value=100) as clock:
            self.assertTrue(uploader.send(synthetic_live(1), b'{}', 'same'))
            clock.return_value = 131
            self.assertTrue(uploader.send(synthetic_live(2), b'{}', 'same'))
        (_, first, plain), (_, second, packed) = [r for r in opener.requests if r[0] == '/live']
        self.assertNotIn('Content-encoding', plain)
        self.assertEqual(packed['Content-encoding'], 'gzip')
        self.assertEqual(json.loads(gzip.decompress(second)), live.project_upload(synthetic_live(2)))
        self.assertLess(len(second), len(first) / 4)
        self.assertTrue((self.root / 'cloud-gzip').exists())

        def refuse(req, **_options):
            raise HTTPError(req.full_url, 415, 'synthetic', {}, io.BytesIO(b'{}'))
        uploader.open = refuse
        with patch('live.time.monotonic', return_value=200), self.assertRaises(HTTPError) as refused:
            uploader.send(synthetic_live(3), b'{}', 'same')
        refused.exception.close()
        self.assertFalse((self.root / 'cloud-gzip').exists())
        self.assertFalse(uploader.gzip)

    def test_permanent_live_rejection_ignores_clock_changes_but_accepts_new_data(self):
        for code in (400, 401, 403, 404, 409, 413, 415, 422, 451, 499):
            with self.subTest(code=code):
                requests = []

                def put(req, **kwargs):
                    requests.append(req.selector)
                    if len(requests) == 1:
                        raise HTTPError(req.full_url, code, 'synthetic', {}, io.BytesIO(b'{"error":"invalid_upload"}'))
                    return nullcontext(Mock(status=204, headers={}))

                uploader = self.uploader(put)
                uploader.force_checkpoint = True
                doc = synthetic_live(code, events=0)
                with self.assertRaises(HTTPError) as rejected:
                    uploader.send(doc, b'{}', None)
                rejected.exception.close()
                doc['updatedAt'] += 60
                doc['heartbeat']['at'] += 60
                self.assertIsNone(uploader.send(doc, b'{}', None))
                self.assertEqual(uploader.live_receipt, 0)
                self.assertTrue(uploader.send(synthetic_live(code + 1), b'{}', None))
                self.assertEqual(requests, ['/live', '/live'])

    def test_market_rejection_does_not_requeue_live_or_block_new_scan(self):
        requests = []

        def put(req, **kwargs):
            requests.append(req.selector)
            if len(requests) == 2:
                raise HTTPError(req.full_url, 422, 'synthetic', {}, None)
            return nullcontext(Mock(status=204, headers={}))

        uploader = self.uploader(put)
        with patch('live.time.monotonic', return_value=100) as clock:
            with self.assertRaises(HTTPError) as rejected:
                uploader.send(synthetic_live(1), b'{}', 'first')
            rejected.exception.close()
            clock.return_value += 31
            uploader.send(synthetic_live(2), b'{}', 'first')
            clock.return_value += 31
            uploader.send(synthetic_live(3), b'{"generation":2}', 'second')
        self.assertEqual(requests, ['/live', '/live/market', '/live', '/live', '/live/market'])

    def test_permanent_snapshot_rejection_is_not_a_receipt_or_a_retry_loop(self):
        config = Config(game=self.root, state_dir=self.root, origin=DEFAULT_CLOUD_ORIGIN, write_token=TOKEN, cloud=True)
        doc = {'characters': [{'id': 'fixture', 'level': 1}], 'markets': {}}
        opener = Mock(side_effect=[HTTPError(DEFAULT_CLOUD_ORIGIN + '/snapshot', 409, 'synthetic', {}, None),
                                   nullcontext(Mock(status=204, headers={}))])
        with patch('sync.snapshot', return_value=doc), patch('sync.questdb.build', return_value=None), \
                patch.object(urllib.request, 'build_opener', return_value=Mock(open=opener)):
            with self.assertRaises(HTTPError) as rejected:
                refresh(config, None)
            rejected.exception.close()
            refresh(config, None)
            with self.assertRaisesRegex(ValueError, 'rejected this snapshot'):
                refresh(config, None, manual=True)
            opener.assert_called_once()
            self.assertFalse(any(p for p in self.root.glob('last-upload.*') if p.suffix != '.lock'))
            doc['characters'][0]['level'] = 2
            refresh(config, None)
        self.assertEqual(opener.call_count, 2)

    def test_daily_quota_expires_at_reset_even_if_monotonic_clock_slept(self):
        opener = Recorder()
        uploader = self.uploader(Mock(side_effect=quota_error(DEFAULT_CLOUD_ORIGIN + '/live',
                                                              'daily_request_quota', '5')))
        with patch('live.time.monotonic', return_value=100), patch('live.time.time', return_value=20793 * DAY - 5) as wall:
            with self.assertRaises(HTTPError) as rejected:
                uploader.send(synthetic_live(1), b'{}', None)
            rejected.exception.close()
            uploader.open = opener
            wall.return_value += 4
            self.assertFalse(uploader.send(synthetic_live(2), b'{}', None))
            wall.return_value += 1
            self.assertTrue(uploader.send(synthetic_live(3), b'{}', None))
        self.assertEqual(len(opener.requests), 1)

    def test_408_is_transient_even_for_one_shot_uploads(self):
        from sync import send_upload

        request = urllib.request.Request(DEFAULT_CLOUD_ORIGIN + '/snapshot', method='PUT')
        opener = Mock(side_effect=[HTTPError(request.full_url, 408, 'synthetic', {}, None),
                                   nullcontext(Mock(status=204, headers={}))])
        with patch('sync.time.sleep'):
            send_upload(opener, request, 1, attempts=2)
        self.assertEqual(opener.call_count, 2)

    def test_rejected_history_does_not_block_next_batch_or_report_healthy(self):
        from history_outbox import HistoryOutbox
        from sync import cloud_target

        target = cloud_target(DEFAULT_CLOUD_ORIGIN, TOKEN)
        queue = HistoryOutbox(self.root / f'cloud-history.{target}.fixture.sqlite3', 'fixture')
        self.addCleanup(queue.close)
        queue.capture({'bad': {'kind': 'death', 'key': 'bad', 'eventTime': 1, 'data': {}}}, {})
        now = [1796400000]
        path = self.root / 'live-state.json'
        marker = self.root / f'cloud-pause.{target}.live.json'
        requests = []

        def put(req, **kwargs):
            if req.selector == '/live':
                doc = json.loads(req.data)
                self.assertNotIn('cloudTarget', doc)
                keys = [row['key'] for row in doc.get('farm', {}).get('events', [])]
                requests.append(keys)
                if keys == ['bad']:
                    raise HTTPError(req.full_url, 422, 'fixture', {}, io.BytesIO(b'{"error":"invalid_upload"}'))
            return nullcontext(Mock(status=204, headers={}))

        def tick(_):
            if len(requests) == 1:
                self.assertEqual(json.loads(path.read_text())['cloudTarget'], target)
                self.assertEqual(json.loads(marker.read_text())['status'], 422)
                queue.capture({'new': {'kind': 'death', 'key': 'new', 'eventTime': 2, 'data': {}}}, {})
            now[0] += 61

        original = live.State.snapshot
        def capture(state, **kwargs):
            return {**original(state, **kwargs), 'currentCharacter': 'fixture',
                    'characters': {'fixture': {'sections': {}}}}

        errors = io.StringIO()
        with patch.object(live.State, 'snapshot', capture), patch.object(live, 'game_running', return_value=True), \
                patch.object(live, 'make_alias', return_value=(None, self.root)), \
                patch('live_socket.LiveSocket.set_running'), patch('live_socket.LiveSocket.wait_for_capture', side_effect=tick), \
                patch('live.time.time', side_effect=lambda: now[0]), patch('live.time.monotonic', side_effect=lambda: now[0]), \
                patch('live.urllib.request.build_opener', return_value=Mock(open=put)), redirect_stderr(errors):
            live.run(self.root, DEFAULT_CLOUD_ORIGIN, path, player=Mock(id='fixture', region='US'), token=TOKEN,
                     cloud_interval=30, stop_capture=lambda: now[0] > 1796400061)
        self.assertEqual(requests, [['bad'], ['new']])
        self.assertEqual(errors.getvalue().count('HTTP 422'), 1)
        self.assertNotIn('Retrying', errors.getvalue())
        self.assertFalse(marker.exists())

    def test_close_is_acked_before_a_separate_market_failure(self):
        requests = []

        def put(req, **kwargs):
            requests.append(req.selector)
            if req.selector == '/live/market':
                raise HTTPError(req.full_url, 409, 'fixture', {}, None)
            return nullcontext(Mock(status=204, headers={'X-ForeverLink-Pull': '1'}))

        uploader = self.uploader(put)
        uploader.was_active = uploader.adaptive = True
        doc = {'heartbeat': {'gameRunning': False, 'at': 10}}
        with self.assertRaises(HTTPError) as rejected:
            uploader.send(doc, b'{}', 'market')
        rejected.exception.close()
        self.assertEqual(uploader.live_receipt, 1)
        doc['heartbeat']['at'] += 60
        self.assertIsNone(uploader.send(doc, b'{}', 'market'))
        self.assertEqual(requests, ['/live', '/live/market'])

    def test_daily_quota_cannot_extend_past_the_utc_reset(self):
        from sync import note_pause, paused_for

        pause = self.root / 'pause'
        with patch('sync.time.time', return_value=20793 * DAY - 7):
            with quota_error(DEFAULT_CLOUD_ORIGIN + '/live', 'daily_request_quota', '86400') as error:
                note_pause(pause, error)
            self.assertEqual(paused_for(pause), 7)

    def test_409_quarantine_survives_restart_and_retains_newer_history(self):
        from history_outbox import HistoryOutbox
        path = self.root / 'queue.sqlite3'
        queue = HistoryOutbox(path, 'fixture')
        owner = {'currentCharacter': 'fixture'}
        queue.capture({'a': {'key': 'a'}}, {})
        _, cursor = queue.attach(owner)
        queue.capture({'b': {'key': 'b'}}, {})
        queue.quarantine(cursor)
        queue.close()
        queue = HistoryOutbox(path, 'fixture')
        self.addCleanup(queue.close)
        doc, next_cursor = queue.attach(owner)
        self.assertEqual(doc['farm']['events'], [{'key': 'b'}])
        self.assertGreater(next_cursor, cursor)
        queue.acknowledge(next_cursor)
        self.assertEqual(queue.attach(owner), (owner, 0))

    def test_expired_quota_rechecks_heartbeat_before_sending_a_queued_close(self):
        opener = Recorder(accept_gzip=False)
        uploader = self.uploader(Mock(side_effect=quota_error(DEFAULT_CLOUD_ORIGIN + '/live',
                                                              'daily_request_quota', '5')))
        uploader.was_active = uploader.adaptive = True
        state = {'heartbeat': {'gameRunning': False}, 'farm': {'id': 'fixture', 'events': [{}]}}
        with patch('live.time.time', return_value=20793 * DAY - 5) as wall:
            with self.assertRaises(HTTPError) as rejected:
                uploader.send(state, b'{}', None)
            rejected.exception.close()
            uploader.open = opener
            wall.return_value += 5
            state['heartbeat']['gameRunning'] = None
            self.assertTrue(uploader.send(state, b'{}', None))
            state['heartbeat']['gameRunning'] = False
            self.assertTrue(uploader.send(state, b'{}', None))
        unknown, stopped = opener.requests
        self.assertNotIn('X-foreverlink-game-closed', unknown[2])
        self.assertNotIn('gameRunning', json.loads(unknown[1])['heartbeat'])
        self.assertEqual(stopped[2]['X-foreverlink-game-closed'], '1')
        self.assertIs(json.loads(stopped[1])['heartbeat']['gameRunning'], False)

    def test_daily_quota_429_is_logged_with_its_code_and_pauses_snapshots(self):
        state = self.root / 'state'
        config = Config(game=self.root, state_dir=state, origin=DEFAULT_CLOUD_ORIGIN, write_token=TOKEN, cloud=True)
        docs = [{'characters': [{'id': 'fixture', 'level': 1}], 'markets': {}}]
        requests = []

        def put(req, **_options):
            requests.append(req.selector)
            if len(requests) == 1:
                raise quota_error(req.full_url)
            return nullcontext(Mock(status=204, headers={}))

        with patch('sync.snapshot', side_effect=lambda *_args: docs[0]), patch('sync.questdb.build', return_value=None), \
                patch.object(urllib.request, 'build_opener', return_value=Mock(open=put)), \
                patch('sync.time.time', return_value=1796400000) as clock:
            with self.assertRaises(HTTPError) as limited:
                refresh(config, None)
            self.assertEqual(http_detail(limited.exception), 'HTTP 429 daily_upload_bytes, retry in 3600 s')
            limited.exception.close()
            clock.return_value += 300
            refresh(config, None)
            self.assertEqual(requests, ['/snapshot'])
            with self.assertRaisesRegex(ValueError, 'uploads resume at'):
                refresh(config, None, manual=True)
            clock.return_value += 3661
            refresh(config, None)
        self.assertEqual(requests, ['/snapshot', '/snapshot'])

    def test_live_429_logs_the_cloud_code_and_waits_for_retry_after(self):
        opener = Recorder()
        uploader = self.uploader(opener)
        def limited(req, **_options):
            raise quota_error(req.full_url)
        uploader.open = limited
        with patch('live.time.monotonic', return_value=100) as clock, \
                patch('live.time.time', side_effect=lambda: 1796400000 + clock.return_value):
            with self.assertRaises(HTTPError) as rejected:
                uploader.send(synthetic_live(1), b'{}', 'same')
            self.assertEqual(http_detail(rejected.exception), 'HTTP 429 daily_upload_bytes, retry in 3600 s')
            rejected.exception.close()
            uploader.open = opener
            clock.return_value = 3600
            self.assertFalse(uploader.send(synthetic_live(2), b'{}', 'same'))
            clock.return_value = 3761
            self.assertTrue(uploader.send(synthetic_live(3), b'{}', 'same'))
        self.assertTrue((self.root / 'cloud-pause').exists())

    def test_urgent_checkpoint_backs_off_on_unhinted_throttle_across_uploaders(self):
        attempts = []

        def put(req, **_options):
            attempts.append(req.selector)
            if len(attempts) <= 2:
                headers = {} if len(attempts) == 1 else {'Retry-After': 'invalid'}
                raise HTTPError(req.full_url, 429, 'synthetic', headers, io.BytesIO(b'{}'))
            return nullcontext(Mock(status=204, headers={}))

        def checkpoint():
            uploader = self.uploader(put)
            uploader.force_checkpoint = True
            return uploader.send(synthetic_live(1), b'{}', None)

        with patch('live.time.time', return_value=1796400000) as clock, patch('sync.random.uniform', return_value=1):
            for delay in (2, 4):
                with self.assertRaises(HTTPError) as rejected:
                    checkpoint()
                rejected.exception.close()
                clock.return_value += delay - 0.5
                self.assertFalse(checkpoint())
                clock.return_value += 0.5
            self.assertTrue(checkpoint())
        self.assertEqual(attempts, ['/live'] * 3)

    def test_urgent_throttle_still_waits_when_pause_storage_is_unavailable(self):
        uploader = self.uploader(Mock(side_effect=HTTPError(
            'https://fixture.invalid/live', 429, 'synthetic', {}, io.BytesIO(b'{}'))))
        uploader.force_checkpoint = True
        uploader.pause = None
        with patch('live.time.monotonic', return_value=100) as clock:
            with self.assertRaises(HTTPError) as rejected:
                uploader.send(synthetic_live(1), b'{}', None)
            rejected.exception.close()
            clock.return_value = 100.5
            self.assertFalse(uploader.send(synthetic_live(1), b'{}', None))
            uploader.open.assert_called_once()

    def test_snapshots_are_gzipped_once_cloud_advertises_it(self):
        config = Config(game=self.root, state_dir=self.root / 'state', origin=DEFAULT_CLOUD_ORIGIN, write_token=TOKEN,
                        cloud=True)
        doc = {'characters': [{'id': 'fixture', 'level': 1}], 'markets': {}, 'notes': ['synthetic text'] * 500}
        opener = Recorder()
        with patch('sync.snapshot', side_effect=lambda *_args: doc), patch('sync.questdb.build', return_value=None), \
                patch.object(urllib.request, 'build_opener', return_value=Mock(open=opener)):
            refresh(config, None)
            doc['characters'][0]['level'] = 2
            refresh(config, None)
        (_, first, plain), (_, second, packed) = opener.requests
        self.assertNotIn('Content-encoding', plain)
        self.assertEqual(packed['Content-encoding'], 'gzip')
        self.assertEqual(json.loads(gzip.decompress(second))['characters'][0]['level'], 2)
        self.assertLess(len(second), len(first) / 10)

    def test_http_detail_never_echoes_free_text(self):
        error = HTTPError('https://cloud.invalid/live', 429, 'untrusted-reason', {'Retry-After': '9'},
                          io.BytesIO(b'{"error": "Not a code <b>", "error_description": "untrusted-detail"}'))
        self.assertEqual(http_detail(error), 'HTTP 429, retry in 9 s')
        error.close()


if __name__ == '__main__':
    unittest.main()
