"""Writes a synthetic live state (addon harness -> live.State) to the path in argv[1]."""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import live  # noqa: E402
from test_live import addon_lines, as_general_log  # noqa: E402

st = live.State(lambda name, realm: 'x-1')
for line in as_general_log(addon_lines(sys.argv[2] if len(sys.argv) > 2 else 'basic')).splitlines():
    st.feed_general(line)
snap = st.snapshot()
snap['heartbeat'] = {'at': time.time(), 'gameRunning': True}
Path(sys.argv[1]).write_text(json.dumps(snap))
