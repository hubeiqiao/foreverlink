"""Create a synthetic Forever installation in a new directory for a local-mode smoke test."""
import json
from pathlib import Path
import sys
import time


def lua_json(value):
    return json.dumps(json.dumps(value, separators=(',', ':')))


game = Path(sys.argv[1]) / 'World of Warcraft/_forever_'
saved = game / 'WTF/Account/FIXTURE_ACCOUNT/SavedVariables'
saved.mkdir(parents=True, exist_ok=False)
(game / 'Interface/AddOns').mkdir(parents=True)
logs = game / 'Logs'
logs.mkdir()
now = int(time.time())
name = sys.argv[2] if len(sys.argv) > 2 else 'FixtureHunter'
player = {'name': name, 'realm': 'Fixture Realm', 'class': 'HUNTER',
          'faction': 'Alliance', 'level': 24, 'money': 900, 'region': 3}
quests = {'count': 1, 'quests': [{'id': 31337, 'title': 'Synthetic quest', 'objectives': []}]}
(saved / 'ForeverLink.lua').write_text(
    f'ForeverLinkDB = {{ last = {{ player = {{ t = {now}, body = {lua_json(player)} }}, '
    f'quests = {{ t = {now}, owner = "{name}-Fixture Realm", body = {lua_json(quests)} }} }} }}',
    encoding='utf-8',
)
alt = {**player, 'name': 'FixtureAlt'}
other = {'count': 1, 'quests': [{'id': 222222, 'title': 'Alt quest', 'objectives': []}]}
records = []
for session, who, log in [('other', alt, other), ('own', player, quests)]:
    records += [f'FLK1 {session} {seq} {kind} 1/1 {now} {json.dumps(data)}'
                for seq, (kind, data) in enumerate([('player', who), ('quests', log)], 1)]
(logs / 'General.log').write_text('\n'.join(records) + '\n', encoding='utf-8')
