"""Writes a synthetic live state (addon harness -> live.State) to the path in argv[1]."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import live  # noqa: E402
from test_live import addon_lines  # noqa: E402

now = 1796400005
st = live.State(lambda name, realm: 'x-1', now=lambda: now)
for line in addon_lines(sys.argv[2] if len(sys.argv) > 2 else 'basic'):
    st.feed_general(line)
snap = st.snapshot()
snap['heartbeat'] = {'at': now, 'gameRunning': True}
Path(sys.argv[1]).write_text(json.dumps(snap))
