"""Measure released HTTP bodies and the exact JSON envelope used for a WebSocket pull."""
from contextlib import nullcontext
import gzip
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
from unittest.mock import Mock, patch

from legacy_addon import extract


def measure(live, directory, batches, warm):
    directory.mkdir()
    state = live.State(lambda name, realm: 'fixture', now=lambda: now, farm_owner='fixture')
    uploader = live.CloudUploader('https://fixture.invalid', lambda: 'fixture', directory / 'market', 600)
    uploader.gzip = warm
    sizes, pulls = [], []

    def send(request, **kwargs):
        sizes.append([request.selector, len(request.data)])
        if request.selector == '/live':
            data = request.data
            doc = json.loads(gzip.decompress(data) if data.startswith(b'\x1f\x8b') else data)
            envelope = {'type': 'live', 'id': 'a' * 16, 'doc': doc}
            pulls.append(len(json.dumps(envelope, ensure_ascii=False, separators=(',', ':')).encode()))
        return nullcontext(Mock(status=204, headers={'X-ForeverLink-Accept-Encoding': 'gzip',
                                                    'X-ForeverLink-Live-Interval': '600', 'X-ForeverLink-Pull': '1'}))

    uploader.open = send
    for index, lines in enumerate(batches):
        now = 1796400000 + 600 * index
        with patch.object(live.time, 'monotonic', return_value=now), patch.object(live.time, 'time', return_value=now), \
                patch.object(live.time, 'time_ns', return_value=now * 10**9):
            for line in lines:
                state.feed_general(f'12/04/2026 {12 + index // 6}:{index % 6}0:00.123  [N][Lua] ' + line)
            snap = state.snapshot(include_market=False)
            snap['heartbeat'] = {'at': now, 'gameRunning': True, 'companionVersion': live.COMPANION_VERSION}
            market = json.dumps(state.market_snapshot(), sort_keys=True, separators=(',', ':')).encode()
            assert uploader.send(snap, market, hashlib.sha256(market).hexdigest())
            state.farm_events.clear()
            state.combat.pending.clear()
    assert len(pulls) == len(batches)
    return {'requests': len(sizes), 'bytes': sum(size for _, size in sizes),
            'first': sizes[0][1], 'socket': sum(pulls), 'maxSocket': max(pulls)}


if __name__ == '__main__':
    # A file, not stdin: a pipe that never reports end of file hung this read under the test runner.
    batches = json.loads(Path(os.environ['FORLINK_TEST_INPUT']).read_text(encoding='utf-8'))
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        extract(sys.argv[1], root)
        sys.path.insert(0, str(root / 'companion'))
        import live
        print(json.dumps({key: [measure(live, root / f'{key}-{warm}', rows, warm) for warm in (True, False)]
                          for key, rows in batches.items()}))
