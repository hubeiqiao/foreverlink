"""Exercise the frozen helper's discovery, saved snapshot and live projection on two logins.

With a tag and a start time it replays the current addon's own log instead."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from legacy_addon import extract


def addon_captures(root, start):
    """The current addon's log for three logins of one class, through the frozen helper."""
    from forever_config import Config, discover
    import live
    from snapshot import snapshot

    log = subprocess.check_output(['luajit', 'tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua',
                                   'namesake', 'capture', str(start)], text=True)
    game = root / '_forever_'
    account = game / 'WTF/Account/Fixture'
    saved = account / 'SavedVariables/ForeverLink.lua'
    saved.parent.mkdir(parents=True)
    config = Config(game, root / 'state', account='Fixture', region='US')
    previous = None
    for step, login in enumerate(log.split('LOGIN ')[1:], 1):
        header, *lines = login.splitlines()
        surname, level, at = header.split()
        at = int(at)
        folder = account / '91' / ('Oak-' + surname) / 'SavedVariables'
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'ForeverLink.lua').write_text('ForeverLinkCharDB = {}')
        body = json.dumps(json.dumps({'name': 'Oak', 'realm': surname, 'level': int(level), 'class': 'MAGE', 'money': step}))
        saved.write_text(f'ForeverLinkDB = {{ last = {{ player = {{t={at}, owner="Oak-{surname}", body={body}}} }} }}')
        for file in (saved, folder / 'ForeverLink.lua'):
            os.utime(file, (at, at))
        player = discover(config)
        state = live.State(live.make_alias(game, player)[0], now=lambda: at + 5, farm_owner=player.id, saved_state=previous)
        records = [line for line in lines if line.startswith('FLK1 ')]
        session = records[0].split()[1]
        extra = [('equip', {'items': [[slot, step % 2 * 1000 + slot] for slot in range(1, 9)]}), ('death', {'at': at})]
        if step < 3:
            extra += [('bank', {'items': [[200 + step, 1]]}),
                      ('mail', {'mails': [{'kind': 'player', 'items': [[300 + step, 2]], 'days': 20}]})]
        records += [f'FLK1 {session} {9000 + i} {kind} 1/1 {at + 1} ' + json.dumps(row) for i, (kind, row) in enumerate(extra)]
        for line in records:
            state.feed_general(line)
        previous = state.snapshot(include_market=False)
        previous['updatedAt'] = at + 5
        previous['heartbeat'] = dict(at=at + 5, gameRunning=True, companionVersion=live.COMPANION_VERSION)
        save = dict(snapshot(config, player), generation=at * 1000)
        # The client writes the file again at logout. Money changed since the last capture, the gear did not.
        out = at + 40
        body = json.dumps(json.dumps({'name': 'Oak', 'realm': surname, 'level': int(level), 'class': 'MAGE', 'money': step + 100}))
        # The addon's own saved record keeps the token of the login.
        stored = json.loads(next(line for line in lines if line.startswith('SAVED '))[6:])
        gear = json.dumps(json.dumps({**extra[0][1], 'login': stored['login']}))
        saved.write_text(f'ForeverLinkDB = {{ last = {{ player = {{t={out}, owner="Oak-{surname}", body={body}}}, '
                         f'equip = {{t={at + 1}, owner="Oak-{surname}", body={gear}}} }} }}')
        for file in (saved, folder / 'ForeverLink.lua'):
            os.utime(file, (out, out))
        logout = dict(snapshot(config, discover(config)), generation=(out + 5) * 1000)
        yield save, live.project_upload(previous), logout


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
    tag, start = sys.argv[1:] or ('v0.4.38', None)
    if tag == 'current':
        sys.path.insert(0, 'companion')
    else:
        extract(tag, root)
        sys.path.insert(0, str(root / 'companion'))
    print(json.dumps(list(addon_captures(root, start) if start else captures(root))))
