"""Count what a released helper sends while Cloud refuses its live captures, for example after a character switch."""
from contextlib import nullcontext, redirect_stderr
import io
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import Mock, patch
from urllib.error import HTTPError

from legacy_addon import extract

START = 1796400000


def play(live, sync, directory, seconds, *, paced=True, market_wait=60, accept_at=None, cn_paused=False):
    """The run loop's 0.5 s cadence with a log line every second. Cloud's burst bucket is 40, then 20 a minute."""
    directory.mkdir()
    clock, bucket, puts, refused = [float(START)], [40.0, float(START)], [], [None]
    pause = directory / 'pause'
    socket = Mock(connected=True)
    uploader = live.CloudUploader('https://fixture.invalid', lambda: 'fixture', directory / 'market', 600,
                                  usage=directory / 'usage', pause=pause, socket=socket)

    def refuse(url, status, code, retry=None):
        raise HTTPError(url, status, 'fixture', {'Retry-After': str(retry)} if retry else {},
                        io.BytesIO(json.dumps({'error': code}).encode()))

    def send(request, **_options):
        now = clock[0]
        level = min(40, bucket[0] + (now - bucket[1]) / 3)
        if level < 1:
            puts.append((now - START, 429))
            refuse(request.full_url, 429, 'upload_rate', int(3 * (1 - level)) + 1)
        bucket[:] = level - 1, now
        if accept_at is not None and now - START >= accept_at:
            puts.append((now - START, 204))
            return nullcontext(Mock(status=204, headers={'X-ForeverLink-Pull': '1', 'X-ForeverLink-Live-Interval': '600'}))
        if cn_paused:
            puts.append((now - START, 503))
            refuse(request.full_url, 503, 'cn_sync_paused', 86400)
        if request.selector == '/live/market':
            puts.append((now - START, 429 if market_wait else 409))
            if market_wait:
                refuse(request.full_url, 429, 'helper_interval', market_wait)
            refuse(request.full_url, 409, 'outdated_upload')
        refused[0] = refused[0] or now
        if paced:
            puts.append((now - START, 429))
            refuse(request.full_url, 429, 'live_interval', 15 if now - refused[0] < 300 else 60)
        puts.append((now - START, 409))
        refuse(request.full_url, 409, 'outdated_upload')

    uploader.open = send
    paused = 0
    with patch.object(live.time, 'monotonic', side_effect=lambda: clock[0]), \
            patch.object(live.time, 'time', side_effect=lambda: clock[0]), redirect_stderr(io.StringIO()):
        for tick in range(seconds * 2):
            clock[0] = START + tick / 2
            paused += sync.paused_for(pause) > 0
            state = {'version': 1, 'updatedAt': clock[0], 'currentCharacter': 'fixture', 'characters': {'fixture': {'sections': {}}},
                     'heartbeat': {'at': clock[0], 'gameRunning': True, 'companionVersion': live.COMPANION_VERSION},
                     'sources': {'general.log': {'lastLineAt': int(clock[0])}}}
            try:
                uploader.send(state, b'{}', 'same')
            except HTTPError as error:
                error.close()
    return {'puts': len(puts), 'afterBurst': sum(at >= 300 for at, _ in puts), 'pausedSeconds': paused / 2,
            'accepted': next((at for at, status in puts if status == 204), None)}


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        if sys.argv[1] == 'current':
            sys.path.insert(0, 'companion')
        else:
            extract(sys.argv[1], root)
            sys.path.insert(0, str(root / 'companion'))
        import live
        import sync
        print(json.dumps({
            'before': play(live, sync, root / 'before', 900, paced=False),
            'conflict': play(live, sync, root / 'conflict', 900, paced=False, market_wait=None),
            'paced': play(live, sync, root / 'paced', 900),
            'switched': play(live, sync, root / 'switched', 900, accept_at=180.0),
            'cnPaused': play(live, sync, root / 'cn-paused', 900, cn_paused=True)}))
