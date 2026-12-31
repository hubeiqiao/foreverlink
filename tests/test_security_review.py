"""Defensive regression checks for the companion release."""
import json
import os
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch

import forever_config
import helper_mark
import live
import processes
import questdb

ROOT = Path(__file__).resolve().parents[1]


class ReleaseBoundaries(unittest.TestCase):
    def test_installed_gear_catalog_does_not_start_an_interpreter(self):
        with tempfile.TemporaryDirectory() as folder:
            addons = Path(folder)
            data = addons / 'DungeonsForeverGear/Core/Data'
            data.mkdir(parents=True)
            (data / 'Data_Gear.lua').write_text('-- synthetic empty catalog')
            with patch('shutil.which', return_value='/synthetic/luajit'), \
                    patch('processes.run', side_effect=AssertionError('unexpected interpreter')):
                questdb.build(addons=addons)

    def test_windows_utility_resolves_from_system_api(self):
        def system_dir(buffer, size):
            buffer.value = 'C:/Windows/System32'
            return len(buffer.value)
        with patch('ctypes.windll', create=True) as dll:
            dll.kernel32.GetSystemDirectoryW.side_effect = system_dir
            self.assertEqual(processes.windows_utility('icacls'), r'C:\Windows\System32\icacls.exe')

    def test_hosted_discovery_requires_a_selected_account(self):
        config = forever_config.Config(Path('/synthetic'), Path('/synthetic/state'), cloud=True)
        with self.assertRaisesRegex(ValueError, 'choose a WoW account'):
            forever_config.discover(config)

    def test_selected_account_can_change_characters_without_reading_other_accounts(self):
        with tempfile.TemporaryDirectory() as folder:
            game = Path(folder)
            oldest = game / 'WTF/Account/Approved/SyntheticGroup/First/SavedVariables/ForeverLink.lua'
            recent = game / 'WTF/Account/Approved/SyntheticGroup/Second/SavedVariables/ForeverLink.lua'
            sibling = game / 'WTF/Account/Other/SyntheticGroup/Third/SavedVariables/ForeverLink.lua'
            for when, save in enumerate((oldest, recent, sibling), 100):
                save.parent.mkdir(parents=True)
                save.write_text('ForeverLinkCharDB = {}')
                os.utime(save, (when, when))
            config = forever_config.Config(game, game, account='Approved', cloud=True)
            self.assertEqual(forever_config.discover(config).name, 'Second')
            os.utime(oldest, (200, 200))
            self.assertEqual(forever_config.discover(config).name, 'First')

    def test_marker_reports_redirected_directory(self):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder)
            game = base / 'game'
            game.mkdir()
            other = base / 'other'
            (other / 'AddOns/ForeverLink').mkdir(parents=True)
            try:
                (game / 'Interface').symlink_to(other, target_is_directory=True)
            except OSError:
                self.skipTest('Directory symlinks unavailable')
            with self.assertRaises(OSError):
                helper_mark.mark_helper(game)

    def test_upload_projects_nested_fields_and_drops_unknown_sections(self):
        with tempfile.TemporaryDirectory() as folder:
            requests = {}
            uploader = live.Uploader('https://synthetic.example', lambda: 'synthetic-token', Path(folder) / 'sent')
            uploader.put = lambda path, body: requests.update({path: json.loads(body)})
            state = {'characters': {'synthetic': {'sections': {
                'money': {'data': {'copper': 42, 'privateNote': 'synthetic text'}},
                'unknown': {'data': {'copper': 42}},
                'quests': {'data': {'quests': [{'id': 7, 'title': 'Synthetic quest',
                                               'objectives': [{'have': 1, 'unknown': 'nested text'}]}]}},
            }}}, 'probe': {'token': 'synthetic probe'}}
            market = {'scans': {'synthetic': {'ahScan': {'data': {'at': 7, 'note': 'synthetic text'}}}}}
            self.assertTrue(uploader.send(state, json.dumps(market).encode(), 'synthetic'))
        sent = requests['/live']
        self.assertNotIn('probe', sent)
        self.assertEqual(sent['characters']['synthetic']['sections'], {
            'money': {'data': {'copper': 42}},
            'quests': {'data': {'quests': [{'id': 7, 'title': 'Synthetic quest', 'objectives': [{'have': 1}]}]}},
        })
        self.assertEqual(requests['/live/market']['scans']['synthetic']['ahScan']['data'], {'at': 7})

    def test_chat_logging_defaults_off(self):
        addon = (ROOT / 'addon/ForeverLink/ForeverLink.lua').read_text()
        self.assertNotIn('LoggingChat(true)', addon)

    def test_release_actions_and_installer_dependencies_are_pinned(self):
        for workflow in (ROOT / '.github/workflows').glob('*.yml'):
            for action in re.findall(r'^\s*(?:- )?uses:\s*(.+)$', workflow.read_text(), re.M):
                if action.startswith('./.github/workflows/'):
                    self.assertTrue((ROOT / action).is_file())
                else:
                    self.assertRegex(action, r'@[0-9a-f]{40} # v\d')
        helper = (ROOT / '.github/workflows/helper.yml').read_text()
        for script in ('build-windows.ps1', 'build-macos.sh'):
            self.assertIn('installer/' + script, helper)
            self.assertIn('install --require-hashes -r installer/requirements-build.txt', (ROOT / 'installer' / script).read_text())

    def test_documentation_orders_verification_and_hosted_deletion(self):
        windows = (ROOT / 'docs/WINDOWS.md').read_text()
        install, verify = windows.split('## Verify the download (optional)', 1)
        self.assertIn('https://wowforeverlink.com/download/windows', install)
        self.assertIn('GitHub', verify)
        for name in ('WINDOWS', 'MACOS'):
            doc = (ROOT / f'docs/{name}.md').read_text()
            self.assertNotRegex(doc, r'PowerShell|Terminal|--uninstall|--delete-cloud-account|命令行|终端')
            removal = doc.split('## Uninstall', 1)[1]
            self.assertLess(removal.index('Delete cloud account'), removal.index('Remove local data'))
            self.assertIn('SavedVariables', removal)
            self.assertIn('删除云端账号', removal)

    def test_readme_documents_contract(self):
        readme = (ROOT / 'README.md').read_text()
        for phrase in ('Armory-only', 'Helper.lua', 'regional reference prices'):
            self.assertIn(phrase, readme)
        self.assertNotIn('and any free-form notes', readme)
