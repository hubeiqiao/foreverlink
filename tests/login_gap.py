"""Feed scripted addon records through a helper's own parser and print the /live uploads it would send.

Run: python3 tests/login_gap.py current|v0.4.84 < runs.json
Each run is a list of steps, and each computer in it has a helper of its own:
  ["log", computer, session, seq, kind, time, body]   one addon record in General.log
  ["upload", computer, time]                          the player asks an AI
  ["restart", computer]                               the helper stops and resumes from its checkpoint
  ["forget", computer]                                the same without a checkpoint. Only the state file is left.
  ["client", computer]                                the game starts again with an empty General.log
"""
import json
from pathlib import Path
import sys
import tempfile
import time

from legacy_addon import extract

ID = 'aaaaaaaa-bbbbbbbb'


def uploads(live, steps):
    clock, states, saved = [0], {}, {}

    def helper(**options):
        return live.State(lambda name, realm: ID, now=lambda: clock[0], farm_owner=ID, reliable_history=True, **options)

    for kind, computer, *step in steps:
        state = states.setdefault(computer, helper()) if computer not in states else states[computer]
        if kind == 'log':
            session, seq, record, at, body = step
            clock[0] = max(clock[0], at)
            stamp = time.strftime('%m/%d/%Y %H:%M:%S.500', time.localtime(at))
            state.feed_general(f'{stamp}  [N][Lua] FLK1 {session} {seq} {record} 1/1 {at} ' + json.dumps(body))
        elif kind == 'upload':
            clock[0] = step[0]
            snap = state.snapshot(include_market=False)
            snap['updatedAt'] = step[0]
            snap['heartbeat'] = {'at': step[0], 'gameRunning': True, 'companionVersion': live.COMPANION_VERSION}
            snap['region'] = 'US'
            saved[computer] = json.loads(json.dumps(snap))
            yield live.project_upload(saved[computer])
            state.farm_events.clear()  # acknowledged
        elif kind == 'restart':
            states[computer] = helper(checkpoint=json.loads(json.dumps(state.checkpoint())), combat_streams={})
        elif kind == 'forget':
            states[computer] = helper(saved_state=saved.get(computer))
        elif kind == 'client':
            state.reset_sessions()


with tempfile.TemporaryDirectory() as folder:
    if sys.argv[1] == 'current':
        sys.path.insert(0, 'companion')
    else:
        extract(sys.argv[1], Path(folder))
        sys.path.insert(0, str(Path(folder) / 'companion'))
    import live
    print(json.dumps([list(uploads(live, steps)) for steps in json.load(sys.stdin)]))
