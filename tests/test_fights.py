"""Released helpers are never updated, so the addon alone decides what they record."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CLIENTS = {'us': ('us', 'old'), 'us new': ('us', 'fresh'), 'overseas zhCN': ('us-zh', 'old'),
           'cn': ('cn', 'old'), 'cn new': ('cn', 'fresh'), 'cn portal': ('cn-portal', 'old')}


def addon_lines(*args):
    result = subprocess.run(['luajit', 'tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', *args],
                            cwd=ROOT, capture_output=True, encoding='utf-8', stdin=subprocess.DEVNULL)
    if result.returncode:
        raise AssertionError(f'{args}: {result.stderr}')
    return result.stdout.splitlines()


@unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
class OldHelperFightTest(unittest.TestCase):
    def test_old_helpers_record_no_logged_fight_in_china(self):
        lines = {name: addon_lines('fights', *args) for name, args in CLIENTS.items()}
        for tag in ('v0.4.13', 'v0.4.20', 'v0.4.36', 'v0.4.50', 'v0.4.67'):
            result = subprocess.run([sys.executable, 'tests/legacy_fights.py', tag], cwd=ROOT, input=json.dumps(lines),
                                    capture_output=True, encoding='utf-8')
            self.assertEqual(result.returncode, 0, result.stderr)
            for name, fights in json.loads(result.stdout).items():
                with self.subTest(tag=tag, client=name):
                    if not name.startswith('cn'):
                        fight, = fights
                        self.assertEqual([row['name'] for row in fight['raid']['players']], ['Hunterx', 'Raidmate'])
                    else:
                        self.assertEqual(fights, [])

    def test_ordinary_fights_pass_released_helpers(self):
        key = '!FLK2:mobfights'.ljust(121, '_')
        self.assertNotIn('Private', '\n'.join(addon_lines('mob-fights', 'all', 'us')))
        source = Path(self.enterContext(tempfile.TemporaryDirectory())) / 'lines.json'
        source.write_text(json.dumps({'fights': addon_lines('mob-fights', 'capture', 'us')}), encoding='utf-8')
        for tag in ('v0.4.13', 'v0.4.36', 'v0.4.67'):
            with self.subTest(tag=tag):
                result = subprocess.run([sys.executable, 'tests/legacy_addon.py', tag], cwd=ROOT, capture_output=True,
                                        encoding='utf-8', env={**os.environ, 'FORLINK_TEST_INPUT': str(source)})
                self.assertEqual(result.returncode, 0, result.stderr)
                _, requests = json.loads(result.stdout.splitlines()[0])
                carrier = requests['/live']['characters']['fixture']['recipes'][key]['data']
                fights = json.loads(''.join(row['name'] for row in carrier['recipes']))['fights']
                self.assertEqual([len(fights), fights[0]['done']['total'], fights[0]['foe']], [3, 300, 'Fixture Boar'])

    def test_own_fights_name_nobody_else_and_pass_released_helpers(self):
        key = '!FLK2:ownfights'.ljust(121, '_')
        for region in ('us', 'cn'):
            for mode in ('capture', 'all'):
                text = '\n'.join(addon_lines('own-fights', mode, region))
                self.assertIn('ownfights', text)
                self.assertNotIn('Private', text)
            source = Path(self.enterContext(tempfile.TemporaryDirectory())) / 'lines.json'
            source.write_text(json.dumps({'fights': addon_lines('own-fights', 'capture', region)}), encoding='utf-8')
            for tag in ('v0.4.13', 'v0.4.36', 'v0.4.67'):
                with self.subTest(region=region, tag=tag):
                    result = subprocess.run([sys.executable, 'tests/legacy_addon.py', tag], cwd=ROOT, capture_output=True,
                                            encoding='utf-8', env={**os.environ, 'FORLINK_TEST_INPUT': str(source)})
                    self.assertEqual(result.returncode, 0, result.stderr)
                    _, requests = json.loads(result.stdout.splitlines()[0])
                    carrier = requests['/live']['characters']['fixture']['recipes'][key]['data']
                    value = json.loads(''.join(row['name'] for row in carrier['recipes']))
                    self.assertEqual((value['v'], [row['id'] for row in value['fights']]), (1, [701, 700]))
                    fight = value['fights'][1]
                    self.assertEqual(fight['taken'], {'total': 900, 'spells': [[8, 800, 1, 'Fixture Lord'], [9, 100, 0]]})
                    self.assertEqual((fight['done']['total'], len(fight['done']['spells']), fight['casts']), (1248, 12, [[133, 2], [116, 1]]))


if __name__ == '__main__':
    unittest.main()
