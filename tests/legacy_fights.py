"""What a released helper records from this addon's lines plus a combat log that names the group.

Usage: legacy_fights.py <tag>, with {scenario: addon lines} on stdin. Prints {scenario: encounters}."""
import json
from pathlib import Path
import re
import sys
import tempfile
import time

from legacy_addon import extract

LOGIN = 1796400000  # tests/addon_harness.lua: login, a raid 60 s later and the pull 10 s after that
PULL = LOGIN + 75
ME, MATE = 'Player-1-00000001,"Hunterx-Dawnbringer",0x511,0x0', 'Player-1-00000002,"Raidmate-Otherwood",0x514,0x0'
BOSS = 'Creature-0-1-249-1-1084-0000000001,"Fixture",0x10a48,0x0'


def stamp(at):
    return time.strftime('%m/%d/%Y %H:%M:%S', time.localtime(at)) + '.000'


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    extract(sys.argv[1], root)
    sys.path.insert(0, str(root / 'companion'))
    import live
    assert Path(live.__file__).resolve().is_relative_to(root.resolve())
    out = {}
    for scenario, lines in json.load(sys.stdin).items():
        state = live.State(lambda name, realm: 'fixture', now=lambda: PULL + 60, farm_owner='fixture')
        # An older addon named the raid. The helper still has that from its checkpoint.
        state.combat.mark(LOGIN - 100, 'Player-1-00000001', None, 'Fixture Keep')
        for line in lines:
            if at := re.match(r'FLK1 \S+ \d+ \S+ \d+/\d+ (\d+) ', line):
                state.feed_general(f'{stamp(int(at[1]))}  [N][Lua] {line}')
        hit = '133,"Fireball",0x4,100,100,-1,4,0,0,0,nil,nil,nil'
        for offset, row in enumerate(['ENCOUNTER_START,1084,"Fixture",9,40,249',
                                      *(f'SPELL_DAMAGE,{who},{BOSS},{hit}' for who in (ME, MATE, ME, MATE)),
                                      f'UNIT_DIED,0000000000000000,nil,0x80000000,0x80000000,{MATE},0',
                                      'ENCOUNTER_END,1084,"Fixture",9,40,0']):
            state.feed_combat(f'{stamp(PULL + 5 * offset)}  {row}', 'log')
        out[scenario] = state.snapshot().get('combat', {}).get('encounters', [])
    print(json.dumps(out))
