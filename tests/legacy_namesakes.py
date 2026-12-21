"""Exercise the frozen helper's discovery, saved snapshot and live projection on two logins."""
import json
import os
from pathlib import Path
import sys
import tempfile
import time

from legacy_addon import extract


def captures(root):
    from forever_config import Config, discover
    import live
    from snapshot import snapshot

    game = root / '_forever_'
    account = game / 'WTF/Account/Fixture'
    saved = account / 'SavedVariables/ForeverLink.lua'
    saved.parent.mkdir(parents=True)
    config = Config(game, root / 'state', account='Fixture', region='US')
    start = int(time.time()) - 60
    previous = None
    for step, (surname, job, level, skill) in enumerate([
            ('Willow', 'MAGE', 30, 'Alchemy'), ('Birch', 'PRIEST', 12, 'Tailoring'),
            ('Willow', 'MAGE', 31, 'Alchemy')], 1):
        at = start + step * 10
        folder = account / '91' / ('Oak-' + surname) / 'SavedVariables'
        folder.mkdir(parents=True, exist_ok=True)
        local = folder / 'ForeverLink.lua'
        local.write_text('ForeverLinkCharDB = {}')
        data = {'name': 'Oak', 'realm': surname, 'level': level, 'class': job}
        body = json.dumps(json.dumps(data))
        saved.write_text(f'ForeverLinkDB = {{ last = {{ player = {{t={at}, owner="Oak-{surname}", body={body}}} }} }}')
        for file in (saved, local):
            os.utime(file, (at, at))
        player = discover(config)
        state = live.State(live.make_alias(game, player)[0], now=lambda: at, farm_owner=player.id, saved_state=previous)
        records = [('combatIdentity', {'player': 'Player-91-' + ('AB' if job == 'MAGE' else 'CD')}),
                   ('player', data), ('skills', {'skills': [{'name': skill, 'rank': level, 'max': 75}]}),
                   ('equip', {'items': [[1, 100 + step]]})]
        if step < 3:
            records += [('bank', {'items': [[200 + step, 1]]}),
                        ('mail', {'mails': [{'kind': 'player', 'items': [[300 + step, 2]], 'days': 20}]})]
        for seq, (kind, row) in enumerate(records, 1):
            state.feed_general(f'FLK1 fixture{step} {seq} {kind} 1/1 {at} ' + json.dumps(row))
        previous = state.snapshot(include_market=False)
        previous['heartbeat'] = dict(at=at, gameRunning=True, companionVersion=live.COMPANION_VERSION)
        yield dict(snapshot(config, player), generation=at * 1000), live.project_upload(previous)


with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    extract('v0.4.38', root)
    sys.path.insert(0, str(root / 'companion'))
    print(json.dumps(list(captures(root))))
