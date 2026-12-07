import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from forever_config import Config, default_game_dirs, discover, find_game
from launch_agent import launchd_plist, systemd_unit, windows_task


class SetupTests(unittest.TestCase):
    def test_platform_game_discovery(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            env = {'ProgramFiles(x86)': str(home / 'Program Files (x86)')}
            expected = {
                'darwin': home / 'Applications/World of Warcraft/_forever_',
                'win32': home / 'Program Files (x86)/World of Warcraft/_forever_',
                'linux': home / 'Games/battlenet/drive_c/Program Files (x86)/World of Warcraft/_forever_',
            }
            for platform, game in expected.items():
                with self.subTest(platform=platform):
                    self.assertIn(game, default_game_dirs(platform, home, env))
                    (game / 'Interface/AddOns').mkdir(parents=True, exist_ok=True)
                    with patch('forever_config.default_game_dirs', return_value=[game]):
                        self.assertEqual(find_game(platform=platform, home=home, env=env), game.resolve())
            override = home / 'custom/_forever_'
            (override / 'Interface/AddOns').mkdir(parents=True)
            self.assertEqual(find_game(env={'FOREVER_WOW_DIR': str(override.parent)}), override.resolve())

    def test_latest_played_and_explicit_owner(self):
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp)
            root = game / 'WTF/Account'
            for account, name, region, at in [('old', 'Ash', 1, 100), ('new', 'Oak', 3, 200)]:
                saved = root / account / 'SavedVariables'
                saved.mkdir(parents=True)
                player = json.dumps({'name': name, 'realm': 'Test Realm', 'region': region})
                (saved / 'ForeverLink.lua').write_text(
                    'ForeverLinkDB = { last = { player = { t = %d, body = %s } } }' % (at, json.dumps(player)))
            config = Config(game, game / 'state')
            owner = discover(config)
            self.assertEqual((owner.saved.parent.name, owner.name, owner.realm, owner.region),
                             ('new', 'Oak', 'Test Realm', 'EU'))
            self.assertEqual(discover(Config(game, game / 'state', account='old')).name, 'Ash')
            self.assertEqual(discover(Config(game, game / 'state', name='Ash', realm='Test Realm')).name, 'Ash')

    def test_per_character_wtf_mtime_breaks_shared_save_tie(self):
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp)
            account = game / 'WTF/Account/demo'
            saved = account / 'SavedVariables'
            saved.mkdir(parents=True)
            (saved / 'BagBrother.lua').write_text('BrotherBags = { Realm = { Ash = { level = 21 }, Oak = { level = 20 } } }')
            for name, at in [('Ash', 100), ('Oak', 200)]:
                path = account / 'Realm' / name / 'SavedVariables/ForeverLink.lua'
                path.parent.mkdir(parents=True)
                path.touch()
                os.utime(path, (at, at))
            self.assertEqual(discover(Config(game, game / 'state')).name, 'Oak')

    def test_bag_key_merges_with_numbered_character_folder_without_last_player(self):
        from live import make_alias
        from snapshot import snapshot

        for key_format in ['{name}-{realm}', '{name} - {realm}', '{name} {realm}']:
            for suffix in ['', '-TestRealm']:
                with self.subTest(key_format=key_format, suffix=suffix), tempfile.TemporaryDirectory() as tmp:
                    game = Path(tmp)
                    account = game / 'WTF/Account/demo'
                    saved = account / 'SavedVariables'
                    saved.mkdir(parents=True)
                    key = key_format.format(name='Oak', realm='Test Realm')
                    older = key_format.format(name='Ash', realm='Test Realm')
                    (saved / 'BagBrother.lua').write_text(
                        f'BrotherBags = {{ ["91"] = {{ ["{key}"] = {{ level=60, class="HUNTER", '
                        f'faction=true, lastUpdate=100 }}, ["{older}"] = {{ level=20, class="MAGE" }} }} }}'
                    )
                    (saved / 'ForeverLink.lua').write_text('ForeverLinkDB = { last = {} }')
                    for name, at in [('Oak', 300), ('Ash', 200)]:
                        path = account / '91' / (name + suffix) / 'SavedVariables/ForeverLink.lua'
                        path.parent.mkdir(parents=True)
                        path.write_text('ForeverLinkCharDB = {}')
                        os.utime(path, (at, at))
                    config = Config(game, game / 'state')
                    player = discover(config)
                    self.assertEqual((player.name, player.realm, player.key, player.bucket),
                                     ('Oak', 'Test Realm', key, '91'))
                    self.assertEqual(discover(Config(game, game / 'state', name='Oak', realm='91')), player)
                    alias, _ = make_alias(game, player)
                    self.assertEqual(alias('Oak', 'TestRealm'), player.id)
                    self.assertNotEqual(alias('Oak', 'Other Realm'), player.id)
                    character, = snapshot(config, player)['characters']
                    self.assertEqual((character['id'], character['job'], character['level']), (player.id, 'HUNTER', 60))
                    self.assertIn('context', character)

    def test_foreverlink_saved_player_uses_its_owner_envelope(self):
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp)
            saved = game / 'WTF/Account/demo/SavedVariables'
            saved.mkdir(parents=True)
            body = json.dumps({'class': 'HUNTER', 'level': 45, 'region': 3})
            (saved / 'ForeverLink.lua').write_text(
                'ForeverLinkDB = { last = { player = { t = 200, owner = "Oak-Test Realm", '
                f'session = "fixture", body = {json.dumps(body)} }} }} }}'
            )
            player = discover(Config(game, game / 'state'))
            self.assertEqual((player.name, player.realm, player.region), ('Oak', 'Test Realm', 'EU'))
            self.assertEqual(player.info['class'], 'HUNTER')

    def test_autostart_renderers(self):
        import plistlib
        import xml.etree.ElementTree as ET

        args = ['/path with space/python', '/repo % space/companion.py', '--local']
        self.assertEqual(plistlib.loads(launchd_plist(args, '/out.log'))['ProgramArguments'], args)
        self.assertIn('ExecStart="/path with space/python" "/repo %% space/companion.py" "--local"', systemd_unit(args))
        task = ET.fromstring(windows_task([r'C:\Program Files\Python\pythonw.exe', r'C:\My Repo\companion.py', '--local']))
        self.assertTrue(task.findall('.//{*}LogonTrigger'))
        self.assertEqual(task.find('.//{*}Command').text, r'C:\Program Files\Python\pythonw.exe')
        self.assertEqual(task.find('.//{*}Arguments').text, '"C:\\My Repo\\companion.py" --local')
