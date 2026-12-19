"""Project synthetic captures on either side of a released helper's history ACK."""
import json
import os
from pathlib import Path
import sys
import tempfile

from legacy_addon import extract


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    extract('v0.4.32', root)
    sys.path.insert(0, str(root / 'companion'))
    from history_outbox import HistoryOutbox
    from live_schema import project_upload

    capture, older, fight = json.loads(Path(os.environ['FORLINK_TEST_INPUT']).read_text())
    queue = HistoryOutbox(root / 'history.sqlite3', capture['currentCharacter'])
    try:
        queue.capture({older['key']: older}, {})
        queue.attach(capture)  # Pin the older batch before the fight finishes.
        queue.capture({}, {fight['key']: fight})
        first, watermark = queue.attach(capture)
        queue.acknowledge(watermark)
        second, _ = queue.attach(capture)
        print(json.dumps([project_upload(first), project_upload(second)]))
    finally:
        queue.close()
