"""Exercise the pinned helper's actual HTTP scheduler, projection, gzip and byte counter."""
import base64
from collections import Counter
from contextlib import nullcontext, redirect_stderr
from email.message import Message
import gzip
import io
import json
import os
from pathlib import Path
import random
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError

from legacy_addon import extract


def freshness(live, root, hint, checkpoint, mode):
    """Return only the projected documents delivered by each question time."""
    start = int(live.time.time()) - 630
    socket = SimpleNamespace(connected=mode != 'fallback')
    uploader = live.CloudUploader('https://fixture.invalid', lambda: 'fixture', root / mode, 600, socket=socket)
    uploader.gzip = True
    delivered, answers, live_puts = {}, {}, []

    def send(request, **kwargs):
        if request.selector == '/live/status':
            # The initial checkpoint already answered the opening question. Price reads
            # never request another capture, so polling cannot rescue a late market.
            return nullcontext(SimpleNamespace(read=lambda _: b'{"due":false}'))
        if request.selector == '/live':
            live_puts.append(second)
        delivered[request.selector] = json.loads(gzip.decompress(request.data))
        return nullcontext(SimpleNamespace(status=204, headers={
            'X-ForeverLink-Live-Interval': str(hint), 'X-ForeverLink-Pull': '1'}))

    uploader.open = send
    with patch.object(live.time, 'monotonic', lambda: start + second), patch.object(live.time, 'time', lambda: start + second):
        for second in range({'fallback': 591, 'healthy': 46, 'drop': 621}[mode]):
            now = start + second
            change = 608 if mode == 'drop' else 15
            changed = second >= change
            at = start + (change if changed else 0)
            player = {'source': 'general.log', 'eventTime': at, 'data': {'money': 20000 if changed else 10000}}
            state = {'version': 1, 'currentCharacter': 'fixture-a', 'updatedAt': now,
                     'heartbeat': {'at': now, 'gameRunning': True, 'companionVersion': live.COMPANION_VERSION},
                     'characters': {'fixture-a': {'sections': {'player': player}}}}
            if mode == 'drop':
                if second == 300:
                    # Both tagged loops apply the socket ACK before scheduling HTTP.
                    delivered['/live'] = live.project_upload(state)
                    if checkpoint:
                        uploader.checkpoint_by = now + 595
                if second == 610:
                    socket.connected = False
                uploader.send(state, None, None)
            else:
                price = 27 if changed else 9
                scan = {'source': 'general.log', 'eventTime': at, 'data': {
                    'market': 'faction', 'at': at, 'items': [[101, price, 7, 7, price, []]], 'ref': []}}
                market = {'version': 1, 'generation': at, 'scans': {'fixture-a': {'ahScan': scan}}, 'priceHistory': {}}
                uploader.send(state, json.dumps(market).encode(), str(at))
            if second in (45, 590, 620):
                answers[second] = delivered.copy()
    return {'answers': answers, 'livePuts': live_puts}


def heavy_fixture(start):
    # Size synthetic bodies to a played character with a full event ring and a large auction scan.
    rng = random.Random(44)
    items = [[i, rng.randrange(10**7), 2, rng.randrange(100), rng.randrange(10**7), []] for i in range(1, 12601)]
    market = {'version': 1, 'scans': {'fixture': {'ahScan': {'eventTime': start, 'source': 'general.log',
        'data': {'market': 'faction', 'at': start, 'items': items, 'ref': []}}}}}
    recipes = [{'id': i, 'name': rng.randbytes(26).hex(), 'mats': [[rng.randrange(99999), 1]]} for i in range(2010)]
    events = [{'kind': 'loot', 'key': str(i), 'eventTime': start, 'source': 'general.log',
               'data': {'name': 'Fixture', 'id': i, 'count': 1}} for i in range(300)]
    state = {'version': 1, 'currentCharacter': 'fixture', 'characters': {'fixture': {'events': events,
        'sections': {}, 'recipes': {'Test': {'data': {'profession': 'Test', 'recipes': recipes}}}}}}
    return rng, market, state, events


def replay(live, root, hint, checkpoint, market_seconds, hours=8):
    start = 20806 * 86400
    rng, market, state, events = heavy_fixture(start)
    sock = SimpleNamespace(connected=True)
    receipt = root / 'receipt'
    receipt.unlink(missing_ok=True)
    uploader = live.CloudUploader('https://fixture.invalid', lambda: 'fixture', receipt, 600, socket=sock)
    uploader.gzip = True
    counts, sizes = Counter(), Counter()

    def send(request, **kwargs):
        if request.selector == '/live/status':
            return nullcontext(SimpleNamespace(read=lambda _: b'{"due":false}'))
        key = request.selector.split('/')[-1]
        counts[key] += 1
        sizes[key] += len(request.data)
        # An initial missed question keeps the Worker hot for the first 15 minutes.
        headers = {'X-ForeverLink-Live-Interval': str(hint if second <= 900 else 600), 'X-ForeverLink-Pull': '1', 'X-ForeverLink-Combat': '1'}
        return nullcontext(SimpleNamespace(status=204, headers=headers))

    uploader.open = send
    # Keep the final close inside the same UTC day for the continuous 24-hour run.
    end = hours * 3600 - (5 if hours == 24 else 0)
    with patch.object(live.time, 'monotonic', lambda: start + second), patch.object(live.time, 'time', lambda: start + second):
        for second in range(0, end + 1, 5):
            # One five-second outage and one successful player-initiated socket pull per five minutes.
            sock.connected = second % 300 != 295 and second != end
            if second % 300 == 120:
                counts['pulls'] += 1
                # Only checkpoint ACKs renew the fallback deadline. Frequent HTTP checkpoints
                # keep the two-hour compaction timer from firing on socket deltas.
                if checkpoint:
                    uploader.checkpoint_by = start + second + 595
            if second % market_seconds == 0 and second < end:
                market['generation'] = start + second
                market_body = json.dumps(market, separators=(',', ':')).encode()
            state['updatedAt'] = start + second
            state['heartbeat'] = {'at': start + second, 'gameRunning': second < end, 'companionVersion': live.COMPANION_VERSION}
            events[0]['eventTime'] = start + second
            uploader.send(state, market_body, str(market['generation']))
            if second % 60 == 15:
                fight = {'key': str(second), 'eventTime': start + second, 'abilities': [
                    {'id': i, 'name': rng.randbytes(8).hex(), 'damage': rng.randrange(100000)} for i in range(54)]}
                outbox = SimpleNamespace(owner='fixture', check_combat=True, acknowledge_combat=lambda *_: None,
                    combat_batch=lambda: ({'id': 'fixture', 'encounters': [fight]}, [second]))
                uploader.push_combat(outbox, 'fixture')
        assert uploader.used_today() == sum(sizes.values())
        return {**counts, 'byPath': sizes, 'bytes': uploader.used_today()}


def cloud_day(live, root):
    """Run actual PUTs through the bundled account, including its refusal bodies and response headers."""
    from history_outbox import HistoryOutbox
    from sync import cloud_files

    start = 20806 * 86400
    rng, market, state, events = heavy_fixture(start)
    sock = SimpleNamespace(connected=True)
    files = cloud_files(root, 'fixture')
    files['gzip_marker'].touch()
    uploader = live.CloudUploader('https://fixture.invalid', lambda: 'fixture', root / 'receipt',
                                  600, usage=root / 'usage', socket=sock, **files)
    outbox = HistoryOutbox(root / 'history.sqlite3', 'fixture')
    counts, sizes = Counter(), Counter()
    errors = io.StringIO()
    scans, waits = [], []
    end = 16 * 3600
    close = end + 3600
    close_receipt = None

    def send(request, **kwargs):
        nonlocal close_receipt
        if request.selector == '/live/status':
            return nullcontext(SimpleNamespace(read=lambda _: b'{"due":false}'))
        assert request.get_header('Content-encoding') == 'gzip'
        print(json.dumps(dict(at=start + second, path=request.selector,
                              checkpoint=request.has_header('X-foreverlink-live-checkpoint'),
                              final=request.has_header('X-foreverlink-game-closed'),
                              body=base64.b64encode(request.data).decode())), flush=True)
        reply = json.loads(input())
        headers = Message()
        for key, value in reply['headers']:
            headers[key] = value
        if reply['status'] != 204:
            assert reply['status'] == 429, reply
            wait = int(headers['Retry-After'])
            assert wait > 0
            waits.append([second, request.selector, wait])
            raise HTTPError(request.full_url, 429, '', headers, io.BytesIO(reply['error'].encode()))
        key = request.selector.split('/')[-1]
        counts[key] += 1
        sizes[key] += len(request.data)
        if key == 'market':
            sent = json.loads(gzip.decompress(request.data))
            scans.append([second, sent['scans']['fixture']['ahScan']['data']['at'] - start])
        if key == 'live' and request.has_header('X-foreverlink-game-closed'):
            close_receipt = second
        return nullcontext(SimpleNamespace(status=204, headers=headers))

    uploader.open = send
    with redirect_stderr(errors), patch.object(live.time, 'monotonic', lambda: start + second), \
            patch.object(live.time, 'time', lambda: start + second), patch('random.uniform', lambda a, b: b):
        # A prior 429 can still be in effect when the game closes. The helper
        # keeps running. Allow one maximum wait, its jitter and one loop tick.
        for second in range(0, close + 666, 5):
            now = start + second
            sock.connected = second % 300 != 295 and second < close
            if (second < end and second % 480 == 0) or second in (end, close):
                scan = market['scans']['fixture']['ahScan']
                scan['eventTime'] = scan['data']['at'] = market['generation'] = now
                market_body = json.dumps(market, separators=(',', ':')).encode()
            state['updatedAt'] = events[0]['eventTime'] = now
            state['heartbeat'] = {'at': now, 'gameRunning': second < close, 'companionVersion': live.COMPANION_VERSION}
            if second < end and second % 60 == 15:
                fight = {'key': str(second), 'eventTime': now, 'id': 1, 'duration': 10, 'abilities': [
                    {'id': i, 'name': rng.randbytes(8).hex(), 'damage': rng.randrange(100000)} for i in range(54)]}
                outbox.capture({}, {str(second): fight})
            # Model a successful socket delta ACK every five minutes, including during HTTP backoff.
            if sock.connected and second % 300 == 120:
                _, watermark = outbox.attach(state)
                outbox.acknowledge(watermark)
            doc, watermark = outbox.attach(state)
            receipt = uploader.live_receipt
            try:
                try:
                    uploader.send(doc, market_body, str(market['generation']))
                finally:
                    if uploader.live_receipt != receipt:
                        outbox.acknowledge(watermark, uploader.history_excluded)
                uploader.push_combat(outbox, 'fixture')
            except HTTPError as error:
                error.close()
                assert error.code == 429
                if error.url.endswith('/live/market'):
                    assert uploader.market_changed(str(market['generation']))
            if close_receipt is not None:
                break
        assert uploader.used_today() == sum(sizes.values())
    outbox.close()
    return dict(counts=counts, sizes=sizes, scans=scans, waits=waits, final=start + close, closeReceipt=close_receipt,
                stopped='Live uploads paused until 00:00 UTC' in errors.getvalue(), bytes=sum(sizes.values()))


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory).resolve()
    tag = sys.argv[1] if len(sys.argv) > 1 else 'v0.4.44'
    source = Path.cwd() if tag == 'current' else root
    if tag != 'current':
        extract(tag, root)
    sys.path.insert(0, str(source / 'companion'))
    import live
    assert Path(live.__file__).is_relative_to(source / 'companion')
    if tag != 'current':
        assert 'v' + live.COMPANION_VERSION == tag
        assert live.LIVE_SOFT_BYTES == 6 << 20 and live.LIVE_HARD_BYTES == 12 << 20
    if 'cloud-day' in sys.argv:
        print(json.dumps({'result': cloud_day(live, root)}))
        sys.exit()
    policy = json.loads(Path(os.environ['FORLINK_TEST_INPUT']).read_text())
    if 'freshness' in sys.argv:
        result = {mode: freshness(live, root, **policy, mode=mode) for mode in ('fallback', 'healthy', 'drop')}
    elif tag == 'current':
        result = {'eightHours': replay(live, root, **policy, market_seconds=480),
                  'fullDay': replay(live, root, **policy, market_seconds=480, hours=24)}
    else:
        result = {'before': replay(live, root, 30, False, 1800),
                  'after': replay(live, root, **policy, market_seconds=1800),
                  'marketBefore': replay(live, root, 30, False, 480),
                  'marketHeavy': replay(live, root, **policy, market_seconds=480)}
    print(json.dumps(result))
