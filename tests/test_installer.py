from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
from pathlib import Path
import plistlib
import stat
import subprocess
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, call, patch
import xml.etree.ElementTree as ET

from installer import foreverlink_setup as setup
from helper_mark import MARK
import launch_agent
from forever_config import first_player, load_config


class InstallerTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name).resolve()

    def make_game(self, parent):
        game = parent / '_forever_'
        (game / 'Interface/AddOns').mkdir(parents=True)
        return game

    def make_addon(self, folder, version, contents):
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'ForeverLink.toc').write_text(f'## Version: {version}\n', encoding='utf-8-sig')
        (folder / 'ForeverLink.lua').write_text(contents, encoding='utf-8')

    def test_discovers_fake_windows_roots_and_deduplicates_candidates(self):
        programs = self.root / 'Program Files (x86)'
        game = self.make_game(programs / 'World of Warcraft')
        alternate = self.make_game(self.root / 'Games/World of Warcraft')
        third = self.make_game(self.root / 'Registry Install')
        env = {'ProgramFiles(x86)': str(programs), 'ProgramFiles': str(self.root / 'Program Files'),
               'SystemDrive': str(self.root)}
        with patch.object(setup, 'registry_roots', return_value=[game, third]):
            self.assertEqual(setup.discover_game(platform='win32', env=env), [game, alternate, third])

    def test_environment_override_accepts_parent_or_game_and_never_falls_back(self):
        game = self.make_game(self.root / 'World of Warcraft')
        (game / 'WowForever.exe').touch()
        with patch.object(setup, 'windows_roots') as roots:
            for value in (game.parent, game):
                with self.subTest(value=value.name):
                    self.assertEqual(setup.discover_game(platform='win32', env={'FOREVER_WOW_DIR': f' "{value}" '}),
                                     [game])
            self.assertEqual(setup.discover_game(platform='win32', env={'FOREVER_WOW_DIR': str(self.root)}), [])
        roots.assert_not_called()

    def test_darwin_discovery_reuses_companion_paths(self):
        game = self.make_game(self.root / 'Applications/World of Warcraft')
        system = self.root / 'System Applications/World of Warcraft/_forever_'
        (system / 'World of Warcraft Forever.app').mkdir(parents=True)
        with patch.object(setup, 'default_game_dirs', return_value=[system, game]) as dirs:
            self.assertEqual(setup.discover_game(platform='darwin', env={}, home=self.root), [system, game])
            dirs.assert_called_once_with('darwin', self.root, {})
        self.assertEqual(setup.default_game_dirs('darwin', self.root, {}),
                         [Path('/Applications/World of Warcraft/_forever_'), game])

    def test_addon_upgrades_with_backup_outside_addons_and_preserves_neighbors(self):
        game = self.make_game(self.root / 'World of Warcraft')
        addons = game / 'Interface/AddOns'
        source, target = self.root / 'bundle/ForeverLink', addons / 'ForeverLink'
        neighbor = addons / 'OtherAddon'
        neighbor.mkdir()
        (neighbor / 'OtherAddon.lua').write_text('other addon', encoding='utf-8')
        self.make_addon(source, '0.4.10', 'new')
        self.make_addon(target, '0.4.9', 'old')
        self.assertTrue(setup.install_addon(source, game))
        self.assertEqual((target / 'ForeverLink.lua').read_text(encoding='utf-8'), 'new')
        backup, = (game / 'Interface/ForeverLink Backups').iterdir()
        self.assertRegex(backup.name, r'^ForeverLink-\d{8}T\d{6}')
        self.assertEqual((backup / 'ForeverLink.lua').read_text(encoding='utf-8'), 'old')
        self.assertEqual((neighbor / 'OtherAddon.lua').read_text(encoding='utf-8'), 'other addon')
        for version in ('0.4.10', '0.4.2', '0.4.10-beta.1', '0.4.10.0'):
            with self.subTest(version=version):
                self.make_addon(source, version, 'would replace')
                self.assertFalse(setup.install_addon(source, game))
        self.assertEqual((target / 'ForeverLink.lua').read_text(encoding='utf-8'), 'new')
        self.assertEqual(list(backup.parent.iterdir()), [backup])

    def test_missing_addon_installs_and_unknown_installed_version_is_kept(self):
        game = self.make_game(self.root / 'World of Warcraft')
        target = game / 'Interface/AddOns/ForeverLink'
        source = self.root / 'bundle/ForeverLink'
        self.make_addon(source, '0.4.10', 'new')
        self.assertTrue(setup.install_addon(source, game))
        (target / 'ForeverLink.toc').write_text('## Title: ForeverLink\n', encoding='utf-8')
        self.assertFalse(setup.install_addon(source, game))
        self.assertFalse((game / 'Interface/ForeverLink Backups').exists())

    def test_config_defaults_to_automatic_discovery_and_leaves_existing_bytes(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        self.assertTrue(setup.create_config(config, game))
        data = json.loads(config.read_text(encoding='utf-8'))
        self.assertEqual(data['wow_dir'], str(game))
        self.assertIsNone(data['account'])
        self.assertEqual(data['character'], {'name': None, 'realm': None})
        self.assertEqual(data['state_dir'], '.forever-state')
        self.assertIsNone(data['python'])
        self.assertIsNone(data['news_node'])
        private = b'{"mode":"cloud","character":{"name":"Demohunter"}}\n'
        config.write_bytes(private)
        self.assertFalse(setup.create_config(config, game))
        self.assertEqual(config.read_bytes(), private)

    def test_account_chooser_confirms_the_first_character_and_persists_the_folder(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        setup.create_config(config, game)
        for key, name in (('Approved', 'First'), ('Other', 'Second')):
            saved = game / 'WTF/Account' / key / 'SavedVariables'
            saved.mkdir(parents=True)
            body = json.dumps({'name': name, 'realm': 'SyntheticGroup', 'level': 42, 'class': 'MAGE'})
            (saved / 'ForeverLink.lua').write_text(
                'ForeverLinkDB = { last = { player = { t = 100, body = %s } } }' % json.dumps(body))
        with patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup.ctypes, 'windll', create=True) as win:
            win.user32.MessageBoxW.return_value = 6
            first = setup.select_account(config, game, setup.TEXT['en'])
            self.assertEqual(first.name, 'First')
            self.assertIn('First, level 42, class MAGE', win.user32.MessageBoxW.call_args.args[1])
            self.assertEqual(json.loads(config.read_text())['account'], 'Approved')

            data = json.loads(config.read_text())
            data.update(mode='cloud', cloud_token='a' * 64, cloud_pairing={'code': 'fixture'})
            config.write_text(json.dumps(data))
            win.user32.MessageBoxW.side_effect = [7, 6]
            second = setup.select_account(config, game, setup.TEXT['en'], choose=True)
            self.assertEqual(second.name, 'Second')
            self.assertEqual(json.loads(config.read_text())['account'], 'Other')
            self.assertNotIn('cloud_token', json.loads(config.read_text()))
            self.assertNotIn('cloud_pairing', json.loads(config.read_text()))
            win.user32.MessageBoxW.side_effect = [6]
            setup.select_account(config, game, setup.TEXT['en'], choose=True)
            self.assertEqual(json.loads(config.read_text())['cloud_token'], 'a' * 64)

    def test_declining_a_saved_account_can_wait_for_a_different_folder(self):
        game = self.make_game(self.root / 'Game')
        config = self.root / 'forever.config.json'
        setup.create_config(config, game)
        saved = game / 'WTF/Account/FixtureA/SavedVariables'
        saved.mkdir(parents=True)
        (saved / 'ForeverLink.lua').write_text(
            'ForeverLinkDB = { last = { player = { t = 100, body = '
            + json.dumps(json.dumps({'name': 'FixtureA', 'realm': 'SyntheticGroup'})) + ' } } }')
        (game / 'WTF/Account/FixtureB').mkdir()
        with patch.object(setup.sys, 'platform', 'win32'), patch.object(setup.ctypes, 'windll', create=True) as win:
            win.user32.MessageBoxW.return_value = 7
            self.assertIsNone(setup.select_account(config, game, setup.TEXT['en'], choose=True))
        data = json.loads(config.read_text())
        self.assertEqual((data['account'], data['account_pending']), ('FixtureB', 'save'))

    def test_empty_accounts_can_be_chosen_in_a_mac_terminal_or_deferred(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        for account in ('FixtureA', 'FixtureB'):
            (game / 'WTF/Account' / account).mkdir(parents=True)

        class Terminal(StringIO):
            def close(self):
                pass

        for interactive in (True, False):
            with self.subTest(interactive=interactive):
                config.unlink(missing_ok=True)
                setup.create_config(config, game)
                screen = Terminal()
                with patch.object(setup.sys, 'platform', 'darwin'), \
                        patch.object(setup, 'open', side_effect=[screen, Terminal('2\n')] if interactive else OSError,
                                     create=True):
                    self.assertIsNone(setup.select_account(config, game, setup.TEXT['en']))
                data = json.loads(config.read_text())
                self.assertEqual(data['account'], 'FixtureB' if interactive else None)
                self.assertEqual(data['account_pending'], 'save' if interactive else 'choice')
                if interactive:
                    self.assertIn('1. FixtureA', screen.getvalue())
                    self.assertIn('2. FixtureB', screen.getvalue())

    def test_empty_account_windows_dialog_lists_folders_and_cancel_defers(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        for account in ('FixtureA', 'FixtureB'):
            (game / 'WTF/Account' / account).mkdir(parents=True)
        setup.create_config(config, game)
        root = Mock()
        dialog = Mock(side_effect=[None, 2])
        tk = SimpleNamespace(Tk=lambda: root, simpledialog=SimpleNamespace(askinteger=dialog))
        with patch.object(setup.sys, 'platform', 'win32'), patch.dict(setup.sys.modules, {'tkinter': tk}), \
                patch.object(setup.sys, 'stdin', None):
            self.assertIsNone(setup.select_account(config, game, setup.TEXT['en']))
            self.assertEqual(json.loads(config.read_text())['account_pending'], 'choice')
        dialog.assert_not_called()
        with patch.object(setup.sys, 'platform', 'win32'), patch.dict(setup.sys.modules, {'tkinter': tk}), \
                patch.object(setup.sys, 'stdin', SimpleNamespace(isatty=lambda: True)):
            self.assertIsNone(setup.select_account(config, game, setup.TEXT['en']))
            self.assertEqual(json.loads(config.read_text())['account_pending'], 'choice')
            self.assertIsNone(setup.select_account(config, game, setup.TEXT['en']))
        self.assertIn('1. FixtureA\n2. FixtureB', dialog.call_args.args[1])
        self.assertEqual(root.destroy.call_count, 2)
        self.assertEqual(json.loads(config.read_text())['account'], 'FixtureB')

    def test_frozen_task_runs_permanent_exe_with_companion_mode_and_config(self):
        home = self.root / 'Local App Data/ForeverLink'
        config, log = home / 'forever.config.json', home / 'companion.log'
        with patch.object(launch_agent.sys, 'frozen', True, create=True), \
                patch.object(launch_agent.sys, 'platform', 'win32'):
            args = launch_agent.companion_command(config)
        task = ET.fromstring(launch_agent.windows_task(args, log))
        self.assertEqual(task.findtext('.//{*}Command'), str(home / 'ForeverLink.exe'))
        self.assertEqual(task.findtext('.//{*}Arguments'),
                         f'--companion --config "{config}" --autostart-log "{log}"')

    def test_dry_run_prints_steps_without_writing_to_game_or_localappdata(self):
        game = self.make_game(self.root / 'World of Warcraft')
        home = self.root / 'Local App Data'
        output = StringIO()
        with patch.dict(setup.os.environ, {'LOCALAPPDATA': str(home)}), redirect_stdout(output):
            self.assertEqual(setup.run_setup(str(game), True, False, setup.TEXT['en']), 0)
        self.assertEqual(output.getvalue().splitlines(), [setup.TEXT['en']['preview'] + setup.TEXT['en'][step]
                                                        for step in setup.STEPS])
        self.assertFalse(home.exists())
        self.assertEqual(list((game / 'Interface/AddOns').iterdir()), [])

    def test_frozen_mac_setup_registers_launch_agent_and_removes_its_shortcut(self):
        game = self.make_game(self.root / 'World of Warcraft')
        alternate = self.make_game(self.root / 'Alternate/World of Warcraft')
        downloads = self.root / 'ForeverLinkSetup-macos'
        downloads.write_bytes(b'synthetic setup executable')
        (self.root / 'Desktop').mkdir()
        directory = self.root / 'Library/Application Support/ForeverLink'
        program = directory / 'ForeverLink'
        config = directory / 'forever.config.json'
        plist = self.root / 'Library/LaunchAgents' / (launch_agent.LABEL + '.plist')
        log = self.root / 'Library/Logs/forever-mcp/companion.log'
        shortcut = self.root / 'Desktop/ForeverLink Pairing.command'
        domain = 'gui/501'
        browser_link = 'https://cloud.example/link?t=synthetic'
        output = StringIO()

        with patch.object(setup.sys, 'platform', 'darwin'), \
                patch.object(setup.Path, 'home', return_value=self.root), \
                patch.object(setup.sys, 'executable', str(downloads)), \
                patch.object(setup.sys, 'stdin', SimpleNamespace(isatty=lambda: False)), \
                patch.object(setup.sys, 'frozen', True, create=True), \
                patch.object(setup, 'FROZEN', True), \
                patch.object(setup, 'discover_game', return_value=[game, alternate]), \
                patch.object(setup, 'pick_game') as picker, \
                patch.object(launch_agent.os, 'getuid', return_value=501, create=True), \
                patch.object(setup, 'wow_running', return_value=True), \
                patch.object(setup, 'select_account', return_value=SimpleNamespace()), \
                patch.object(setup, 'refresh'), \
                patch.object(setup, 'cloud_command', side_effect=lambda path, action: 0) as cloud, \
                patch.object(setup, 'link_browser', return_value=browser_link), \
                patch.object(setup.pair_page, 'launch_url', return_value='http://127.0.0.1:47615/?ticket=synthetic'), \
                patch.object(setup.webbrowser, 'open', return_value=True) as browser, \
                patch.object(launch_agent, 'install_launchd') as install, \
                patch.object(launch_agent, 'launchd_loaded', side_effect=[True, False]) as loaded, \
                patch.object(launch_agent, 'unload_launchd') as unload, redirect_stdout(output):
            t = {**setup.TEXT['en'], **setup.MAC_TEXT['en']}
            self.assertEqual(setup.run_setup(None, True, False, t), 0)
            self.assertFalse(directory.exists())
            self.assertEqual(setup.run_setup(None, False, False, t), 0)
            self.assertEqual(program.read_bytes(), downloads.read_bytes())
            self.assertTrue(program.stat().st_mode & stat.S_IXUSR)
            self.assertIn('--pair-page', shortcut.read_text())
            self.assertEqual(install.call_args.args[::2], (plist, domain))
            rendered = install.call_args.args[1]
            job = plistlib.loads(rendered)
            self.assertEqual(job['ProgramArguments'], [str(program), '--companion', '--config', str(config)])
            self.assertEqual(job['StandardErrorPath'], str(log))
            self.assertTrue(job['RunAtLoad'])
            launch_agent.replace_job_file(plist, rendered)
            self.assertEqual(setup.run_setup(None, False, True, t), 0)
            self.assertEqual(setup.run_setup(None, False, True, t), 0)

        addon = game / 'Interface/AddOns/ForeverLink'
        picker.assert_not_called()
        self.assertEqual(list((alternate / 'Interface/AddOns').iterdir()), [])
        self.assertIn(t['game_auto'].format(game=game), output.getvalue().splitlines())
        self.assertEqual((addon / 'Helper.lua').read_text(encoding='utf-8'), MARK)
        self.assertEqual(json.loads(config.read_text(encoding='utf-8'))['wow_dir'], str(game))
        self.assertFalse(plist.exists())
        self.assertFalse(shortcut.exists())
        self.assertEqual(loaded.call_count, 2)
        unload.assert_called_once_with(launch_agent.processes.run, f'{domain}/{launch_agent.LABEL}',
                                       launch_agent.time.sleep)
        cloud.assert_called_once_with(config, 'register')
        self.assertEqual(browser.call_args_list, [call(browser_link), call('http://127.0.0.1:47615/?ticket=synthetic')])
        self.assertIn(t['done_restart'], output.getvalue())
        self.assertNotIn(browser_link, output.getvalue())

    def test_mac_folder_picker_is_used_on_a_terminal_and_skipped_without_one(self):
        candidates = [self.make_game(self.root / 'World of Warcraft'),
                      self.make_game(self.root / 'Alternate/World of Warcraft')]
        with patch.object(setup.sys, 'platform', 'darwin'), \
                patch.object(setup.sys, 'stdin', SimpleNamespace(isatty=lambda: True)), \
                patch.object(setup, 'discover_game', return_value=candidates) as discover, \
                patch.object(setup, 'pick_game', return_value=None) as picker, \
                patch.object(setup, 'FROZEN', True), \
                patch.object(setup, 'copy_program'), patch.object(setup, 'copy_payload'), \
                patch.object(setup, 'permanent_home', return_value=self.root / 'Permanent'), \
                patch.object(setup, 'report_error', return_value=1), redirect_stdout(StringIO()):
            t = {**setup.TEXT['en'], **setup.MAC_TEXT['en']}
            self.assertEqual(setup.run_setup(None, False, False, t), 1)
            picker.assert_called_once_with(candidates, t['folder'])
            picker.reset_mock()
            discover.return_value = []
            with patch.object(setup.sys, 'stdin', None):
                self.assertEqual(setup.run_setup(None, False, False, t), 1)
            picker.assert_not_called()

    def test_setup_stages_the_exe_and_payload_then_runs_cloud_setup(self):
        for running, existing, language, done in (
            (False, False, 'en', 'Setup complete. The ForeverLink addon is installed too. Open WoW and log in: the guide in the game shows the last two steps.'),
            (True, False, 'en', 'Setup complete. The ForeverLink addon is installed too. Quit WoW completely, reopen it and log in: the guide in the game shows the last two steps.'),
            (True, False, 'zh-CN', '完成，游戏插件也一起装好了。请完全退出魔兽世界再重新打开，登录角色后游戏里会弹出教程，带你做完最后两步。'),
            (True, True, 'zh-CN', '完成，游戏插件也一起装好了。游戏里的教程会带你做完最后两步。'),
        ):
            with self.subTest(running=running, existing=existing, language=language):
                folder = self.root / f'{running}-{existing}-{language}'
                self.check_setup(folder, running, existing, language, done)

    def check_setup(self, folder, running, existing, language, done):
        game = self.make_game(folder / 'World of Warcraft')
        addon = game / 'Interface/AddOns/ForeverLink'
        if existing:
            self.make_addon(addon, '99.0.0', 'existing')
            (addon / 'Helper.lua').write_text('-- unmarked', encoding='utf-8')
            saved = game / 'WTF/Account/FixtureA/SavedVariables'
            saved.mkdir(parents=True)
            (saved / 'BagBrother.lua').write_text(
                'BrotherBags = { SyntheticGroup = { Fixturehunter = { level = 42 } } }')
        appdata = folder / 'Local App Data'
        home = appdata / 'ForeverLink'
        download = folder / 'ForeverLinkSetup.exe'
        download.write_bytes(b'synthetic setup executable')
        browser_link = 'https://cloud.example/link?t=synthetic'
        output = StringIO()

        def check_running():
            self.assertEqual(addon.is_dir(), existing)
            return running

        with patch.dict(setup.os.environ, {'LOCALAPPDATA': str(appdata)}), \
                patch.object(setup, 'FROZEN', True), \
                patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup.sys, 'executable', str(download)), \
                patch.object(setup, 'wow_running', side_effect=check_running), \
                patch.object(setup, 'refresh') as refresh, \
                patch.object(setup, 'cloud_command', side_effect=lambda path, action: 0) as cloud, \
                patch.object(setup, 'link_browser', return_value=browser_link), \
                patch.object(setup.pair_page, 'create_shortcut', return_value=self.root / 'Pairing.url'), \
                patch.object(setup.pair_page, 'launch_url', return_value='http://127.0.0.1:47615/?ticket=synthetic'), \
                patch.object(setup.webbrowser, 'open', return_value=True) as browser, \
                patch.object(setup, 'install_task') as task, redirect_stdout(output):
            self.assertEqual(setup.run_setup(str(game), False, False, setup.TEXT[language]), 0)

        config = home / 'forever.config.json'
        self.assertEqual((home / 'ForeverLink.exe').read_bytes(), download.read_bytes())
        self.assertFalse((home / 'companion/gear_export.lua').exists())
        self.assertTrue((home / 'companion/helper_mark.py').is_file())
        self.assertTrue((home / 'data/forever_content.json').is_file())
        self.assertNotEqual((addon / 'Helper.lua').read_text(encoding='utf-8'), MARK)
        if existing:
            self.assertEqual((addon / 'ForeverLink.lua').read_text(encoding='utf-8'), 'existing')
        settings = json.loads(config.read_text(encoding='utf-8'))
        self.assertEqual(settings['wow_dir'], str(game))
        self.assertEqual(settings['account'], 'FixtureA' if existing else None)
        self.assertEqual(settings['account_pending'], 'save' if existing else 'first')
        refresh.assert_not_called()
        cloud.assert_not_called()
        task.assert_called_once_with(config, already_stopped=False)
        browser.assert_called_once_with('http://127.0.0.1:47615/?ticket=synthetic')
        self.assertNotIn(browser_link, output.getvalue())
        self.assertEqual(output.getvalue().splitlines()[-2], done)
        self.assertIn('/reload', output.getvalue().splitlines()[-1])

    def test_tasklist_filters_for_the_three_wow_images(self):
        images = ('Wow.exe', 'WowClassic.exe', 'WowForever.exe')
        for running in (*images, None):
            with self.subTest(running=running):
                commands = []

                def tasklist(command, **_options):
                    commands.append(command)
                    rows = 'INFO: No tasks match the specified criteria.\n'
                    if running and running in command[2]:
                        rows = f'"{running.upper()}","123","Console","1","1,234 K"\n'
                    return SimpleNamespace(stdout=rows, returncode=0)

                with patch.object(setup.processes, 'windows_utility', return_value=r'C:\Windows\System32\tasklist.exe'):
                    self.assertEqual(setup.wow_running(platform='win32', run=tasklist), running is not None)
                expected = images[:images.index(running) + 1] if running else images
                self.assertEqual(commands, [[r'C:\Windows\System32\tasklist.exe', '/FI', f'IMAGENAME eq {image}', '/FO', 'CSV', '/NH']
                                            for image in expected])

    def test_darwin_process_list_distinguishes_wow_from_the_launcher(self):
        background = '/Applications/Battle.net.app/Contents/MacOS/Battle.net\nWorld of Warcraft Helper\n'
        for name in (*setup.MAC_WOW, None):
            with self.subTest(name=name), patch.object(setup.processes, 'run') as ps:
                game_process = f'/Applications/{name}.app/Contents/MacOS/{name}\n' if name else ''
                ps.return_value = SimpleNamespace(stdout=background + game_process, returncode=0)
                self.assertEqual(setup.wow_running(platform='darwin', run=ps), name is not None)
                self.assertEqual(ps.call_args.args[0], ['/bin/ps', '-axww', '-o', 'comm='])
        with patch.object(setup.processes, 'run', side_effect=PermissionError) as ps:
            self.assertFalse(setup.wow_running(platform='darwin', run=ps))

    def test_console_waits_for_success_and_failure_only_for_interactive_windows_setup(self):
        for status, windows, frozen, tty, dry_run in (
            (0, True, True, True, False), (1, True, True, True, False),
            (0, True, True, True, True), (1, True, True, False, False),
            (1, False, True, True, False), (1, True, False, True, False),
        ):
            with self.subTest(status=status, windows=windows, frozen=frozen, tty=tty, dry_run=dry_run), \
                    patch.object(setup.sys, 'platform', 'win32' if windows else 'darwin'), \
                    patch.object(setup, 'FROZEN', frozen), \
                    patch.object(setup.sys, 'stdin', SimpleNamespace(isatty=lambda: tty)), \
                    patch.object(setup, 'messages', return_value=setup.TEXT['en']), \
                    patch.object(setup, 'run_setup', return_value=status), patch('builtins.input') as prompt:
                self.assertEqual(setup.main(['--dry-run'] if dry_run else []), status)
                self.assertEqual(prompt.call_count, int(windows and frozen and tty and not dry_run))

    def test_windows_ui_language_takes_priority_over_process_locale(self):
        for lang_id, expected in ((0x0804, 'zh-CN'), (0x0404, 'zh-CN'), (0x0409, 'en')):
            with self.subTest(lang_id=lang_id):
                api = SimpleNamespace(kernel32=SimpleNamespace(GetUserDefaultUILanguage=lambda: lang_id))
                with patch.object(setup.sys, 'platform', 'win32'), \
                        patch.object(setup.ctypes, 'windll', api, create=True), \
                        patch.object(setup.locale, 'getlocale', return_value=('zh_CN', 'UTF-8')):
                    self.assertIs(setup.messages(), setup.TEXT[expected])

    def test_mac_preferred_language_and_locale_fallback(self):
        with patch.object(setup.sys, 'platform', 'darwin'), \
                patch.object(setup.locale, 'getlocale', return_value=('zh_CN', 'UTF-8')), \
                patch.object(setup.processes, 'run') as defaults:
            defaults.return_value = SimpleNamespace(stdout='(\n    "en-CA",\n    "zh-Hans-CN"\n)')
            self.assertEqual(setup.messages()['title'], 'ForeverLink Setup')
            defaults.return_value = SimpleNamespace(stdout='(\n    "zh-Hant-TW",\n    "en-CA"\n)')
            chinese = setup.messages()
            self.assertEqual(chinese['title'], 'ForeverLink 安装')
            self.assertIn('登录 macOS', chinese['task'])
            self.assertIn('在访达中显示', chinese['game_error'])
            self.assertIn('~/Library/Application Support/ForeverLink', chinese['home'])
            defaults.side_effect = subprocess.CalledProcessError(1, 'defaults')
            self.assertEqual(setup.messages(), chinese)

    def test_companion_opens_guide_then_binds_and_starts_with_the_first_save(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        origin = 'https://fixture.example'
        config.write_text(json.dumps({'wow_dir': str(game), 'mode': 'cloud', 'cloud_origin': origin,
                                      'cloud_token': 'x' * 64, 'account_pending': 'first'}))
        calls = []
        uploads = []
        uploaded = threading.Event()

        def first_save(_seconds):
            self.assertEqual(calls, ['guide'])
            self.assertFalse((game / 'Interface/AddOns/ForeverLink/Helper.lua').exists())
            self.assertIsNone(json.loads(config.read_text()).get('account'))
            saved = game / 'WTF/Account/FixtureA/SavedVariables'
            saved.mkdir(parents=True)
            body = json.dumps({'name': 'Fixturehunter', 'realm': 'SyntheticGroup'})
            (saved / 'ForeverLink.lua').write_text(
                'ForeverLinkDB = { last = { player = { t = 100, body = %s } } }' % json.dumps(body))
            with self.assertRaisesRegex(ValueError, 'Approve'):
                first_player(load_config(config))
            from forever_config import approve_pending_account, pending_player
            preview = pending_player(load_config(config))
            approve_pending_account(config, 'FixtureA', preview.id)

        def upload(settings, player):
            calls.append('upload')
            uploads.append((settings.account, player.name))
            uploaded.set()
            return True

        def follow(*_args, **_kwargs):
            self.assertTrue(uploaded.wait(5))
            self.assertEqual(calls, ['guide', 'upload'])

        with patch.object(setup.pair_page, 'serve_in_background', side_effect=lambda _: calls.append('guide')) as serve, \
                patch('cloud_client.cloud_request', side_effect=[
                    {'upload_token': 'y' * 64}, {'pairing_code': 'ABCD2345'},
                ]) as cloud, \
                patch.object(setup.companion.time, 'sleep', side_effect=first_save), \
                patch.object(setup.companion, 'register_stack_dump'), \
                patch.object(setup.companion, 'refresh_snapshot', side_effect=upload) as refresh, \
                patch.object(setup.companion.live, 'run', side_effect=follow), \
                patch.object(setup.sys, 'argv', ['ForeverLink.exe']), redirect_stderr(StringIO()):
            self.assertEqual(setup.run_companion(['--config', str(config)]), 0)
        serve.assert_called_once_with(config)
        self.assertEqual(cloud.call_args_list, [
            call(origin, '/v1/accounts', 'POST'), call(origin, '/v1/pairing', 'POST', 'y' * 64),
        ])
        refresh.assert_called_once()
        self.assertEqual(uploads, [('FixtureA', 'Fixturehunter')])
        self.assertEqual(json.loads(config.read_text())['account'], 'FixtureA')
        self.assertNotIn('account_pending', json.loads(config.read_text()))

    def test_pending_account_stays_blocked_if_multiple_folders_appear_then_one_disappears(self):
        game = self.make_game(self.root / 'World of Warcraft')
        path = self.root / 'forever.config.json'
        path.write_text(json.dumps({'wow_dir': str(game), 'mode': 'cloud', 'cloud_token': 'x' * 64,
                                    'account_pending': 'first'}))
        first = game / 'WTF/Account/FixtureA'
        second = game / 'WTF/Account/FixtureB'
        first.mkdir(parents=True)
        second.mkdir()
        with self.assertRaisesRegex(ValueError, 'Choose your WoW account'):
            first_player(load_config(path))
        first.rmdir()
        with self.assertRaisesRegex(ValueError, 'Choose your WoW account'):
            first_player(load_config(path))
        self.assertIsNone(json.loads(path.read_text())['account'])

    def test_frozen_companion_normalizes_or_drops_the_game_override(self):
        game = self.make_game(self.root / 'World of Warcraft')
        for raw, expected in ((f'"{game.parent}"', str(game)), (str(self.root / 'moved'), None)):
            with self.subTest(raw=raw), patch.dict(setup.os.environ, {'FOREVER_WOW_DIR': raw}), \
                    patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'argv', ['ForeverLink.exe']), \
                    patch.object(setup.companion, 'main', return_value=0):
                self.assertEqual(setup.run_companion(['--help']), 0)
                self.assertEqual(setup.os.environ.get('FOREVER_WOW_DIR'), expected)

    def test_uninstall_preserves_task_when_stop_fails(self):
        with patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup, 'task_call', side_effect=[SimpleNamespace(returncode=0),
                                                             SimpleNamespace(returncode=5)]) as task:
            with self.assertRaises(launch_agent.InstallError):
                setup.unlink_startup()
        self.assertFalse(any(entry.args[0] == '/Delete' for entry in task.call_args_list))

    def test_uninstall_removes_its_shortcut_and_leaves_game_and_settings(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        setup.create_config(config, game)
        desktop = self.root / 'Desktop'
        desktop.mkdir()
        target = desktop / 'ForeverLink Pairing.url'
        target.write_bytes(b'[InternetShortcut]\r\nURL=http://127.0.0.1:47615/\r\n')
        neighbor = desktop / 'Other link.url'
        neighbor.touch()
        statuses = [SimpleNamespace(returncode=status) for status in (0, 0, 0, 2)]
        with patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup, 'task_call', side_effect=statuses) as task, \
                patch.object(launch_agent, 'wait_windows_task_stopped') as waited, \
                patch.object(setup.pair_page, 'desktop_folder', return_value=desktop):
            setup.unlink_startup()
            setup.unlink_startup()
        self.assertEqual(task.call_args_list, [call('/Query', '/HRESULT', allowed=None),
                                                call('/End', '/HRESULT', allowed=None),
                                                call('/Delete', '/F'), call('/Query', '/HRESULT', allowed=None)])
        waited.assert_called_once_with(launch_agent.WINDOWS_TASK)
        self.assertFalse(target.exists())
        self.assertTrue(neighbor.is_file())
        self.assertTrue(config.is_file())
        self.assertTrue(game.is_dir())


if __name__ == '__main__':
    unittest.main()
