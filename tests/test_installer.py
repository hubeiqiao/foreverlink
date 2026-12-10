from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import call, patch
import xml.etree.ElementTree as ET

from installer import foreverlink_setup as setup
from helper_mark import MARK
import launch_agent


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

    def test_frozen_task_runs_permanent_exe_with_companion_mode_and_config(self):
        home = self.root / 'Local App Data/ForeverLink'
        config, log = home / 'forever.config.json', home / 'companion.log'
        with patch.object(launch_agent.sys, 'frozen', True, create=True):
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

    def test_setup_stages_the_exe_and_payload_then_runs_cloud_setup(self):
        for running, existing, language, done in (
            (False, False, 'en', 'Setup complete. The ForeverLink addon is installed too. Open WoW and log in: the guide in the game shows the last two steps.'),
            (True, False, 'en', 'Setup complete. The ForeverLink addon is installed too. Quit WoW completely, reopen it and log in: the guide in the game shows the last two steps.'),
            (True, False, 'zh-CN', '完成，游戏插件也一起装好了。请完全退出魔兽世界再重新打开，登录角色后游戏里会弹出教程，带你做完最后两步。'),
            (True, True, 'zh-CN', '完成，游戏插件也一起装好了。打开魔兽世界登录角色，游戏里会弹出教程，带你做完最后两步。'),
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
                patch.object(setup, 'cloud_command', return_value=0) as cloud, \
                patch.object(setup, 'link_browser', return_value=browser_link), \
                patch.object(setup.pair_page, 'create_shortcut', return_value=self.root / 'Pairing.url'), \
                patch.object(setup.pair_page, 'page_running', return_value=True), \
                patch.object(setup.webbrowser, 'open', return_value=True) as browser, \
                patch.object(setup, 'install_task') as task, redirect_stdout(output):
            self.assertEqual(setup.run_setup(str(game), False, False, setup.TEXT[language]), 0)

        config = home / 'forever.config.json'
        self.assertEqual((home / 'ForeverLink.exe').read_bytes(), download.read_bytes())
        self.assertTrue((home / 'companion/gear_export.lua').is_file())
        self.assertTrue((home / 'companion/helper_mark.py').is_file())
        self.assertTrue((home / 'data/forever_content.json').is_file())
        self.assertEqual((addon / 'Helper.lua').read_text(encoding='utf-8'), MARK)
        if existing:
            self.assertEqual((addon / 'ForeverLink.lua').read_text(encoding='utf-8'), 'existing')
        self.assertEqual(json.loads(config.read_text(encoding='utf-8'))['wow_dir'], str(game))
        cloud.assert_called_once_with(config, 'register')
        task.assert_called_once_with(config, already_stopped=False)
        self.assertEqual(browser.call_args_list, [call(browser_link), call(setup.pair_page.PAIR_PAGE)])
        self.assertNotIn(browser_link, output.getvalue())
        self.assertEqual(output.getvalue().splitlines()[-1], done)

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

                self.assertEqual(setup.wow_running(run=tasklist), running is not None)
                expected = images[:images.index(running) + 1] if running else images
                self.assertEqual(commands, [['tasklist', '/FI', f'IMAGENAME eq {image}', '/FO', 'CSV', '/NH']
                                            for image in expected])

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

    def test_companion_starts_guide_before_the_first_character_and_reuses_it(self):
        config = self.root / 'forever.config.json'

        def companion_main():
            with self.assertRaisesRegex(ValueError, 'No character save'):
                setup.companion.discover(SimpleNamespace(cloud=True))
            setup.pair_page.serve_in_background(config)
            return 0

        with patch.object(setup.companion, 'main', side_effect=companion_main), \
                patch.object(setup.companion, 'discover', side_effect=ValueError('No character save')), \
                patch.object(setup.pair_page, 'serve_in_background') as serve, \
                patch.object(setup.sys, 'argv', ['ForeverLink.exe']):
            self.assertEqual(setup.run_companion(['--config', str(config)]), 0)
            serve.assert_called_once_with(config)

    def test_frozen_companion_normalizes_or_drops_the_game_override(self):
        game = self.make_game(self.root / 'World of Warcraft')
        for raw, expected in ((f'"{game.parent}"', str(game)), (str(self.root / 'moved'), None)):
            with self.subTest(raw=raw), patch.dict(setup.os.environ, {'FOREVER_WOW_DIR': raw}), \
                    patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'argv', ['ForeverLink.exe']), \
                    patch.object(setup.companion, 'main', return_value=0):
                self.assertEqual(setup.run_companion(['--help']), 0)
                self.assertEqual(setup.os.environ.get('FOREVER_WOW_DIR'), expected)

    def test_uninstall_removes_its_shortcut_and_leaves_game_and_settings(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        setup.create_config(config, game)
        name, contents = setup.pair_page.shortcut('win32')
        desktop = self.root / 'Desktop'
        desktop.mkdir()
        target = desktop / name
        target.write_bytes(contents)
        neighbor = desktop / 'Other link.url'
        neighbor.touch()
        with patch.object(setup, 'task_exists', side_effect=[True, False]), \
                patch.object(setup, 'task_call') as task, \
                patch.object(setup.pair_page, 'desktop_folder', return_value=desktop), \
                patch.object(setup.pair_page, 'shortcut', return_value=(name, contents)):
            setup.unlink_startup()
            setup.unlink_startup()
        self.assertEqual(task.call_args_list, [call('/End', allowed=None), call('/Delete', '/F')])
        self.assertFalse(target.exists())
        self.assertTrue(neighbor.is_file())
        self.assertTrue(config.is_file())
        self.assertTrue(game.is_dir())


if __name__ == '__main__':
    unittest.main()
