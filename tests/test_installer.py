from contextlib import nullcontext, redirect_stderr, redirect_stdout, suppress
from io import StringIO
import json
import ntpath
import os
from pathlib import Path
import plistlib
import stat
import subprocess
import threading
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, call, patch
import xml.etree.ElementTree as ET

from installer import foreverlink_setup as setup
from forever_config import account_scope, load_config
from helper_mark import MARK
import launch_agent
import processes
from tests.fake_windows import FakeWindows
from tests.desktop_images import check_local_images


def setUpModule():
    # The Windows runner is elevated. Only ElevatedSetupTest is about that.
    fake = patch.object(processes, 'elevated', return_value=False)
    fake.start()
    unittest.addModuleCleanup(fake.stop)

TOKEN = 'synthetic-reinstall-upload-credential-0123456789'
OTHER_TOKEN = 'synthetic-unrelated-upload-credential-0123456789'


def system_utility(name):
    # The test replaces ctypes.windll, so resolve System32 without it on a real Windows runner.
    return ntpath.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', name + '.exe')


class InstallerTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ))  # Setup changes its own environment.
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name).resolve()
        # Missing, so read-only: the app goes to the player's own folder unless a test creates it.
        self.shared = self.root / 'Shared'
        self.enterContext(patch.object(launch_agent, 'SHARED_APPS', self.shared))

    def make_app(self, parent, version='1', identifier=launch_agent.APP_ID):
        app = parent / 'ForeverLink.app'
        (app / 'Contents/MacOS').mkdir(parents=True)
        (app / 'Contents/MacOS/ForeverLink').write_text(version)
        (app / 'Contents/Info.plist').write_bytes(plistlib.dumps({'CFBundleIdentifier': identifier}))
        return app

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

    def test_finds_a_game_on_another_drive_from_the_battlenet_list_or_a_usual_folder(self):
        def field(number, value):
            return bytes([number << 3 | 2, len(value)]) + value

        def listed(*paths):
            return b''.join(field(1, field(1, b'wow') + field(2, b'wow') + b'\x20\x01' + field(3, field(1, str(path).encode())))
                            for path in paths)
        odd, usual = self.make_game(self.root / 'D/我的游戏'), self.make_game(self.root / 'E/Games/World of Warcraft')
        database = self.root / 'ProgramData' / setup.BATTLENET
        database.parent.mkdir(parents=True)
        env = {'ProgramFiles(x86)': str(self.root / 'x86'), 'ProgramFiles': str(self.root / 'x64'),
               'SystemDrive': str(self.root / 'C'), 'ProgramData': str(self.root / 'ProgramData')}
        whole = listed('//server/share', 'relative', odd.parent)
        with patch.object(setup, 'registry_roots', return_value=[]), \
                patch.object(setup, 'fixed_drives', return_value=[self.root / 'D', self.root / 'E']):
            self.assertEqual(setup.discover_game(platform='win32', env=env), [usual], 'no list at all')
            database.write_bytes(whole)
            self.assertEqual(list(setup.battlenet_roots(database)), [odd.parent])
            self.assertEqual(setup.discover_game(platform='win32', env=env), [odd, usual])
            for broken in (b'\xff' * 40, whole[:-3], b'\x0a\x7f', b'\x0b', field(1, field(3, field(1, b'\xff\xfe')))):
                with self.subTest(broken=broken[:8]):
                    database.write_bytes(broken)
                    self.assertEqual(setup.discover_game(platform='win32', env=env), [usual])

    def test_setup_asks_only_for_the_folder_when_the_game_is_not_found(self):
        from installer.setup_window import words
        page, _, _ = self.setup_page(configured_game=lambda: None)
        for zh in (False, True):
            page.zh = zh
            html, text = page.html(), words(zh)
            self.assertIn(text['find'], html)
            self.assertIn(text['where'], html)
            self.assertNotIn(text['install'], html)
            self.assertNotIn('class="err"', html)
        page.do_change(str(self.root))
        self.assertIn(words(True)['game_error'], page.html())
        page.error = None
        page.do_change(str(self.root / 'Page'))
        self.assertIn(words(True)['install'], page.html())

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
        with patch.object(setup, 'battlenet_roots', return_value=[]), \
                patch.object(setup, 'default_game_dirs', return_value=[system, game]) as dirs:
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

    def test_config_defaults_to_automatic_discovery(self):
        game = self.make_game(self.root / 'World of Warcraft')
        data = setup.config_defaults(game)
        self.assertEqual(data['wow_dir'], str(game))
        self.assertIsNone(data['account'])
        self.assertEqual(data['character'], {'name': None, 'realm': None})
        self.assertEqual(data['state_dir'], '.forever-state')
        self.assertIsNone(data['python'])
        self.assertIsNone(data['news_node'])

    def test_existing_save_and_advanced_choice_never_prompt_in_setup(self):
        game = self.make_game(self.root / 'Game')
        config = self.root / 'forever.config.json'
        config.write_text(json.dumps(setup.config_defaults(game)), encoding='utf-8')
        saved = game / 'WTF/Account/FixtureA/SavedVariables'
        saved.mkdir(parents=True)
        body = json.dumps({'name': 'Fixture Hunter', 'realm': 'FixtureGroup', 'level': 42, 'class': 'HUNTER'})
        (saved / 'ForeverLink.lua').write_text(
            'ForeverLinkDB = { last = { player = { t = 100, body = %s } } }' % json.dumps(body))
        for platform in ('win32', 'darwin'):
            for choose in (False, True):
                with self.subTest(platform=platform, choose=choose), \
                        patch.object(setup.sys, 'platform', platform), \
                        patch.object(processes, 'windows_utility', system_utility), \
                        patch.object(setup.ctypes, 'windll', create=True) as native:
                    self.assertIsNone(setup.select_account(config, game, choose=choose))
                    native.user32.MessageBoxW.assert_not_called()
                    self.assertTrue(json.loads(config.read_text(encoding='utf-8'))['account_pending'])

    def test_frozen_task_runs_permanent_exe_with_companion_mode_and_config(self):
        home = self.root / 'Local App Data/ForeverLink'
        config, log = home / 'forever.config.json', home / 'companion.log'
        with patch.object(launch_agent.sys, 'frozen', True, create=True), \
                patch.object(launch_agent.sys, 'platform', 'win32'):
            args = launch_agent.companion_command(config)
        with patch.object(processes, 'windows_utility', system_utility):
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

    def test_addon_only_installs_the_addon_and_nothing_that_can_upload(self):
        game = self.make_game(self.root / 'World of Warcraft')
        home = self.root / 'Local App Data'
        output = StringIO()
        with patch.dict(setup.os.environ, {'LOCALAPPDATA': str(home)}), \
                patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup, 'wow_running', return_value=False), \
                patch.object(setup, 'install_task') as task, patch.object(setup, 'open_guide') as guide, \
                patch.object(setup, 'copy_program') as program, redirect_stdout(output):
            self.assertEqual(setup.run_setup(str(game), False, False, setup.TEXT['en'], addon_only=True), 0)
        self.assertTrue((game / 'Interface/AddOns/ForeverLink/ForeverLink.toc').is_file())
        for call in (task, guide, program):
            call.assert_not_called()
        self.assertFalse(home.exists())
        self.assertIn('nothing is sent', output.getvalue())

    def test_setup_names_the_privacy_policy_and_the_way_to_send_nothing(self):
        for lang, policy in (('en', 'https://mcp.wowforeverlink.com/privacy'), ('zh-CN', 'https://wowforeverlink.com/zh/privacy')):
            self.assertIn(policy, setup.TEXT[lang]['privacy'])
            self.assertNotIn('--addon-only', setup.TEXT[lang]['privacy'])
            self.assertRegex(setup.TEXT[lang]['privacy'], 'names and combat numbers of your group|BOSS 战也包含队友的名字')

    def test_frozen_mac_setup_registers_launch_agent_and_removes_its_shortcut(self):
        game = self.make_game(self.root / 'World of Warcraft')
        self.make_addon(game / 'Interface/AddOns/ForeverLink', '0.0.1', 'old addon')
        alternate = self.make_game(self.root / 'Alternate/World of Warcraft')
        downloads = self.root / 'ForeverLinkSetup-macos'
        downloads.write_bytes(b'synthetic setup executable')
        (self.root / 'Desktop').mkdir()
        directory = self.root / 'Library/Application Support/ForeverLink'
        program = directory / 'ForeverLink'
        config = directory / 'forever.config.json'
        plist = self.root / 'Library/LaunchAgents' / (launch_agent.LABEL + '.plist')
        log = self.root / 'Library/Logs/forever-mcp/companion.log'
        shortcut = self.root / 'Desktop/ForeverLink.app'
        domain = 'gui/501'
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
                patch.object(setup.pair_page, 'launch_url', return_value='http://127.0.0.1:47615/?ticket=synthetic'), \
                patch.object(setup.pair_page.webbrowser, 'open', return_value=True) as browser, \
                patch.object(setup.cloud_route, 'reachable', return_value=True), \
                patch.object(launch_agent, 'install_launchd') as install, \
                patch.object(launch_agent, 'launchd_loaded', side_effect=[True, False]) as loaded, \
                patch.object(launch_agent, 'unload_launchd') as unload, redirect_stdout(output):
            t = {**setup.TEXT['en'], **setup.MAC_TEXT['en']}
            self.assertEqual(setup.run_setup(None, True, False, t), 0)
            self.assertFalse(directory.exists())
            self.assertEqual(setup.run_setup(None, False, False, t), 0)
            self.assertIn(t['privacy'], output.getvalue())
            self.assertEqual(program.read_bytes(), downloads.read_bytes())
            if os.name != 'nt':  # Windows reports no POSIX execute bit
                self.assertTrue(program.stat().st_mode & stat.S_IXUSR)
            self.assertIn('--pair-page', (shortcut / 'Contents/MacOS/ForeverLink').read_text(encoding='utf-8'))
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
        self.assertNotEqual((addon / 'Helper.lua').read_text(encoding='utf-8'), MARK)
        self.assertEqual(json.loads(config.read_text(encoding='utf-8'))['wow_dir'], str(game))
        self.assertFalse(plist.exists())
        self.assertFalse(shortcut.exists())
        self.assertEqual(loaded.call_count, 2)
        unload.assert_called_once_with(launch_agent.processes.run, f'{domain}/{launch_agent.LABEL}',
                                       launch_agent.time.sleep)
        browser.assert_called_once_with('https://wowforeverlink.com/#connect')
        lines = output.getvalue().splitlines()
        done = t['done'].format(restart=t['restart_wow'] + ' ')
        self.assertEqual(lines.count(done), 1)
        self.assertIn('quit it completely and reopen it', done)
        self.assertTrue((addon / 'Guide.lua').is_file())

    def test_mac_setup_names_an_occupied_pairing_port(self):
        game = self.make_game(self.root / 'World of Warcraft')
        for lang, expected in (('en', 'restart your Mac'), ('zh-CN', '重启 Mac')):
            with self.subTest(lang=lang), patch.object(setup.sys, 'platform', 'darwin'), \
                    patch.object(setup, 'FROZEN', True), \
                    patch.object(setup, 'permanent_home', return_value=self.root / lang), \
                    patch.object(setup, 'copy_program'), patch.object(setup, 'copy_payload'), \
                    patch.object(setup, 'wow_running', return_value=False), patch.object(setup, 'install_addon'), \
                    patch.object(launch_agent, 'launchd_location', return_value=(self.root / 'absent.plist', 'gui/501')), \
                    patch.object(setup.pair_page, 'create_shortcut', return_value=True), \
                    patch.object(setup, 'install_task'), \
                    patch.object(setup.pair_page, 'launch_url', return_value=None), \
                    patch.object(setup.pair_page, 'mac_port_in_use', return_value=True), \
                    patch.object(setup.pair_page, 'time', SimpleNamespace(monotonic=Mock(side_effect=[0, 26]))), \
                    patch.object(setup.pair_page.webbrowser, 'open') as browser, \
                    redirect_stdout(StringIO()), redirect_stderr(StringIO()) as output:
                t = {**setup.TEXT[lang], **setup.MAC_TEXT[lang]}
                self.assertEqual(setup.run_setup(str(game), False, False, t), 1)
                self.assertIn(expected, output.getvalue())
                self.assertIn('47615', output.getvalue())
                self.assertNotIn(t['guide_error'], output.getvalue())
                browser.assert_not_called()

    def test_setup_warns_and_opens_the_guide_when_the_shortcut_fails(self):
        game = self.make_game(self.root / 'World of Warcraft')
        with patch.object(setup.sys, 'platform', 'darwin'), patch.object(setup, 'FROZEN', True), \
                patch.object(setup, 'permanent_home', return_value=self.root / 'no-shortcut'), \
                patch.object(setup, 'copy_program'), patch.object(setup, 'copy_payload'), \
                patch.object(setup, 'wow_running', return_value=False), patch.object(setup, 'install_addon'), \
                patch.object(launch_agent, 'launchd_location', return_value=(self.root / 'absent.plist', 'gui/501')), \
                patch.object(setup.pair_page, 'create_shortcut', return_value=None), patch.object(setup, 'install_task'), \
                patch.object(setup.pair_page, 'launch_url', return_value='http://127.0.0.1:47615/'), \
                patch.object(setup.pair_page.webbrowser, 'open') as browser, \
                redirect_stdout(StringIO()), redirect_stderr(StringIO()) as output:
            self.assertEqual(setup.run_setup(str(game), False, False, setup.TEXT['en']), 0)
            self.assertIn(setup.TEXT['en']['shortcut_error'], output.getvalue())
            browser.assert_called_once()

    def check_reinstall(self, platform, source='job', rejection=None, *, choose=False, stale_pending=False):
        game = self.make_game(self.root / 'Game')
        previous_game = self.make_game(self.root / 'Other game') if rejection == 'game' else game
        home = self.root / 'Application Support/ForeverLink'
        config = home / setup.CONFIG
        previous = {'installed': config, 'legacy': home.with_name('ForeverMCP') / setup.CONFIG,
                    'job': self.root / 'Source checkout/cloud.forever.config.json'}[source]
        previous.parent.mkdir(parents=True)
        account = 'Fixture账号'
        wow_dir = previous_game if source == 'installed' else previous_game.parent
        previous_data = {'mode': 'cloud', 'wow_dir': os.path.relpath(wow_dir, previous.parent),
                         'account': account, 'cloud_token': TOKEN, 'state_dir': 'old state',
                         'cloud_pairing': {'code': 'SYNTHETIC'}, 'character': {'name': 'Previous Hunter'}}
        if rejection == 'origin':
            previous_data['cloud_origin'] = 'https://other.fixture.example'
        scope = account_scope(previous_data, previous_game, account)
        alternate_scope = account_scope({}, game, 'FixtureB')
        wrong_scope = account_scope({'cloud_origin': 'https://other.fixture.example'}, game, 'FixtureC')
        wrong_game_scope = account_scope({}, self.root / 'Old Game', 'FixtureC')
        if platform == 'win32' or source == 'installed':
            previous_data['cloud_scope'] = scope
        if stale_pending:
            previous_data['account_pending'] = 'save'
        previous_data['cloud_identities'] = {alternate_scope: {'cloud_token': TOKEN},
                                              wrong_scope: {'cloud_token': OTHER_TOKEN},
                                              wrong_game_scope: {'cloud_token': OTHER_TOKEN}}
        fixture = previous
        if rejection == 'symlink':
            fixture = previous.with_name('target.json')
        fixture.write_text(json.dumps(previous_data, ensure_ascii=False), encoding='utf-8')
        if os.name == 'nt':
            # Elevated runners may default the file owner to the Administrators group. Python 3.12.4+ temporary
            # folders grant access through OWNER RIGHTS, which /setowner disables, so grant the user access first.
            sid = processes.windows_sid()
            for change in (['/grant', f'*{sid}:(F)'], ['/setowner', f'*{sid}']):
                processes.run([processes.windows_utility('icacls'), str(fixture), *change], check=True, capture_output=True)
        if rejection == 'symlink':
            try:
                previous.symlink_to(fixture)
            except OSError as error:
                if os.name == 'nt' and error.winerror == 1314:
                    self.skipTest('Windows symlink creation requires Developer Mode or privilege')
                raise
        original = fixture.read_bytes()
        args = [str(self.root / 'companion'), '--config', str(previous)]
        log = self.root / 'companion.log'
        plist = self.root / 'companion.plist'
        if source == 'job' and platform == 'darwin':
            plist.write_bytes(launch_agent.launchd_plist(args, log))
        task_xml = launch_agent.windows_task(args, log).encode('utf-16')
        query = SimpleNamespace(returncode=0, stdout=task_xml)
        output, errors = StringIO(), StringIO()
        t = setup.TEXT['en']
        ownership = nullcontext()
        if rejection == 'owner':
            ownership = (patch.object(setup, 'windows_config_owned_by_user', return_value=False) if os.name == 'nt'
                         else patch.object(setup.os, 'getuid', return_value=fixture.stat().st_uid + 1))
        with patch.object(setup.sys, 'platform', platform), patch.object(setup, 'FROZEN', True), \
                patch.object(setup, 'permanent_home', return_value=home), \
                patch.object(setup, 'copy_program'), patch.object(setup, 'copy_payload'), \
                patch.object(setup, 'app_disappeared', return_value=False), \
                patch.object(setup, 'wow_running', return_value=False), patch.object(setup, 'install_addon'), \
                patch.object(launch_agent, 'launchd_location', return_value=(plist, 'gui/501')) as location, \
                patch.object(setup, 'task_call', return_value=query) as task, \
                patch.object(setup, 'pause_existing_companion'), \
                patch.object(setup.pair_page, 'create_shortcut', return_value=True), \
                patch.object(setup, 'install_task') as install, patch.object(setup, 'open_guide', return_value=0) as open_guide, \
                patch('cloud_client.cloud_request', side_effect=AssertionError('no Cloud request')) as remote, \
                ownership, redirect_stdout(output), redirect_stderr(errors):
            self.assertEqual(setup.run_setup(str(game), False, False, t, choose=choose), 0)

        install.assert_called_once_with(config, None)
        remote.assert_not_called()
        if source == 'installed':
            location.assert_not_called()
            task.assert_not_called()
        elif platform == 'win32':
            task.assert_called_once_with('/Query', '/XML', '/HRESULT', allowed=None)
        else:
            location.assert_called_once_with()
        if source != 'installed' or not (choose or stale_pending):
            self.assertEqual(fixture.read_bytes(), original)
        settings = json.loads(config.read_text(encoding='utf-8'))
        self.assertNotIn(TOKEN, output.getvalue() + errors.getvalue())
        self.assertNotIn(OTHER_TOKEN, output.getvalue() + errors.getvalue())
        if rejection or choose:
            open_guide.assert_called_once_with(config, 'https://wowforeverlink.com/#connect')
            self.assertNotIn('cloud_token', settings)
            self.assertEqual(settings['account_pending'], 'choice' if choose else 'first')
            self.assertNotIn(t['kept'], output.getvalue())
            if choose:
                self.assertEqual(settings['cloud_identities'][scope]['cloud_token'], TOKEN)
            else:
                self.assertNotIn('cloud_identities', settings)
        else:
            open_guide.assert_called_once_with(config, 'https://wowforeverlink.com/#connect')
            config_data = load_config(config)
            self.assertEqual((config_data.game, config_data.account, config_data.write_token), (game, account, TOKEN))
            self.assertNotIn('account_pending', settings)
            self.assertEqual(output.getvalue().splitlines().count(t['kept']), 1)
            self.assertEqual(output.getvalue().splitlines()[-1], t['done_linked'].format(restart=''))
            if source != 'installed':
                self.assertEqual(settings['cloud_scope'], scope)
                self.assertEqual(settings['cloud_identities'], {alternate_scope: {'cloud_token': TOKEN}})
                self.assertEqual(settings['state_dir'], '.forever-state')
                self.assertNotIn('cloud_pairing', settings)
                self.assertNotIn('character', settings)
                if os.name != 'nt':
                    self.assertEqual(stat.S_IMODE(config.stat().st_mode), 0o600)

    def test_reinstall_reuses_the_installed_config_without_querying_jobs(self):
        self.check_reinstall('win32', 'installed')

    def test_reinstall_clears_a_stale_approval_flag_on_the_linked_install(self):
        self.check_reinstall('win32', 'installed', stale_pending=True)

    def test_reinstall_reuses_the_launch_agent_config(self):
        self.check_reinstall('darwin')

    def test_reinstall_reuses_the_windows_scheduled_task_config(self):
        self.check_reinstall('win32')

    def test_reinstall_falls_back_to_the_legacy_mac_config(self):
        self.check_reinstall('darwin', 'legacy')

    def test_reinstall_ignores_a_config_for_a_different_game(self):
        self.check_reinstall('darwin', rejection='game')

    def test_reinstall_ignores_a_config_for_a_different_cloud_origin(self):
        self.check_reinstall('win32', rejection='origin')

    def test_reinstall_ignores_a_symlinked_config(self):
        self.check_reinstall('darwin', rejection='symlink')

    def test_reinstall_ignores_a_config_owned_by_another_user(self):
        self.check_reinstall('win32', rejection='owner')

    def test_reinstall_keeps_the_previous_scope_for_an_explicit_account_switch(self):
        self.check_reinstall('win32', choose=True)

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

    def test_setup_installs_and_opens_the_localized_connection_guide(self):
        for running, version, language in (
            (False, None, 'en'), (True, None, 'en'), (True, None, 'zh-CN'),
            (True, '0.0.1', 'en'), (True, '0.0.1', 'zh-CN'), (True, '99.0.0', 'zh-CN'),
        ):
            with self.subTest(running=running, version=version, language=language):
                folder = self.root / f'{running}-{version}-{language}'
                self.check_setup(folder, running, version, language)

    def check_setup(self, folder, running, version, language):
        game = self.make_game(folder / 'World of Warcraft')
        addon = game / 'Interface/AddOns/ForeverLink'
        existing = version is not None
        if existing:
            self.make_addon(addon, version, 'existing')
            (addon / 'Helper.lua').write_text('-- unmarked', encoding='utf-8')
            saved = game / 'WTF/Account/FixtureA/SavedVariables'
            saved.mkdir(parents=True)
            body = json.dumps({'name': 'Fixture Hunter', 'realm': 'FixtureGroup', 'level': 42, 'class': 'HUNTER'})
            (saved / 'ForeverLink.lua').write_text(
                'ForeverLinkDB = { last = { player = { t = 100, body = %s } } }' % json.dumps(body))
        appdata = folder / 'Local App Data'
        home = appdata / 'ForeverLink'
        download = folder / 'ForeverLinkSetup.exe'
        download.write_bytes(b'synthetic setup executable')
        output = StringIO()

        def check_running():
            self.assertEqual(addon.is_dir(), existing)
            return running

        with patch.dict(setup.os.environ, {'LOCALAPPDATA': str(appdata)}), \
                patch.object(setup, 'FROZEN', True), \
                patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup.sys, 'executable', str(download)), \
                patch.object(setup, 'wow_running', side_effect=check_running), \
                patch('cloud_client.cloud_request', side_effect=AssertionError('no Cloud request')), \
                patch.object(setup.pair_page, 'create_shortcut', return_value=self.root / 'Pairing.url'), \
                patch.object(setup.pair_page, 'launch_url', return_value='http://127.0.0.1:47615/?ticket=synthetic'), \
                patch.object(setup.pair_page.webbrowser, 'open', return_value=True) as browser, \
                patch.object(setup.cloud_route, 'reachable', return_value=True), \
                patch.object(setup, 'task_call', return_value=SimpleNamespace(returncode=2)), \
                patch.object(setup, 'install_task') as task, redirect_stdout(output):
            self.assertEqual(setup.run_setup(str(game), False, False, setup.TEXT[language]), 0)

        config = home / 'forever.config.json'
        self.assertEqual((home / 'ForeverLink.exe').read_bytes(), download.read_bytes())
        self.assertFalse((home / 'companion').exists())  # The program carries its own modules.
        self.assertTrue((home / 'data/forever_content.json').is_file())
        self.assertTrue((home / 'data/helper-release.json').is_file())
        self.assertNotEqual((addon / 'Helper.lua').read_text(encoding='utf-8'), MARK)
        if version == '99.0.0':
            self.assertEqual((addon / 'ForeverLink.lua').read_text(encoding='utf-8'), 'existing')
        else:
            self.assertTrue((addon / 'Guide.lua').is_file())
        settings = json.loads(config.read_text(encoding='utf-8'))
        self.assertEqual(settings['wow_dir'], str(game))
        self.assertIsNone(settings['account'])
        self.assertEqual(settings['account_pending'], 'first')
        self.assertNotIn('cloud_token', settings)
        task.assert_called_once_with(config, None)
        expected = 'https://wowforeverlink.com/zh#connect' if language == 'zh-CN' else 'https://wowforeverlink.com/#connect'
        browser.assert_called_once_with(expected)
        t = setup.TEXT[language]
        lines = output.getvalue().splitlines()
        self.assertEqual(lines[-1], t['done'].format(restart=t['restart_wow'] + ' ' if running else ''))
        self.assertIn(
            '现在请在 AI 应用里添加 ForeverLink，并点击「连接」。' if language == 'zh-CN'
            else 'Now add ForeverLink in your AI app and click Connect.',
            lines[-1],
        )
        hint = '完全退出再重新启动' if language == 'zh-CN' else 'quit it completely and reopen it'
        self.assertEqual(hint in lines[-1], running)
        self.assertIn(t['start'], lines)
        self.assertNotIn('ForeverLink Pairing', t['config'] + t['shortcut'])

    def test_the_guide_opens_on_this_computer_when_the_website_cannot_be_reached(self):
        for reached, expected in ((True, 'https://wowforeverlink.com/#connect'), (False, None)):
            with self.subTest(reached=reached), patch.object(setup.cloud_route, 'reachable', return_value=reached), \
                    patch.object(setup.pair_page, 'open_page', return_value=0) as page:
                self.assertEqual(setup.open_guide(self.root / 'forever.config.json', 'https://wowforeverlink.com/#connect'), 0)
                self.assertEqual(page.call_args.kwargs['destination'], expected)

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

    def test_cloud_deletion_rejects_unowned_settings_before_stopping(self):
        with patch.object(setup, 'permanent_home', return_value=self.root), \
                patch.object(setup, 'read_owned_config', side_effect=PermissionError), \
                patch.object(setup, 'pause_existing_companion') as pause, patch('cloud_client.manage_cloud') as manage:
            with self.assertRaises(PermissionError):
                setup.delete_account()
            pause.assert_not_called()
            manage.assert_not_called()

    def test_cloud_deletion_is_an_independent_explicit_action(self):
        with patch.object(setup, 'permanent_home', return_value=self.root), \
                patch.object(setup, 'read_owned_config', return_value={'cloud_token': TOKEN}), \
                patch.object(setup, 'pause_existing_companion') as pause, \
                patch('cloud_client.manage_cloud') as manage, patch.object(setup, 'unlink_startup') as unlink:
            setup.delete_account()
            pause.assert_called_once()
            manage.assert_called_once_with(self.root / setup.CONFIG, 'delete')
            unlink.assert_not_called()

    def test_setup_window_uses_the_selected_language_and_opens_only_public_links(self):
        from installer.setup_window import public_link
        for zh, suffix in ((False, ''), (True, '/zh')):
            for page in ('data', 'privacy'):
                self.assertEqual(public_link(zh, page), f'https://wowforeverlink.com{suffix}/{page}')

    def test_app_reopen_failure_offers_repair_without_copying_anything(self):
        with patch.object(setup.sys, 'platform', 'darwin'), patch.object(setup, 'FROZEN', True), \
                patch.object(Path, 'home', return_value=self.root), \
                patch.object(setup, 'current_app', return_value=setup.installed_app()), \
                patch.object(setup, 'open_home', side_effect=OSError), patch.object(setup, 'messages', return_value=setup.TEXT['en']), \
                patch.object(setup, 'run_window', return_value=0) as window:
            self.assertEqual(setup.main([]), 0)
            window.assert_called_once()
            self.assertEqual(list(self.root.iterdir()), [])

    def test_only_setup_resets_the_environment_for_everything_it_starts(self):
        seen = []

        def record(*_args, **_options):
            seen.append(os.environ.get('PYINSTALLER_RESET_ENVIRONMENT'))
            return 0

        with patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'platform', 'win32'), patch.object(setup, 'ensure_streams'), \
                patch.object(setup, 'wow_running', return_value=False), \
                patch.object(setup, 'run_companion', side_effect=record), patch.object(setup, 'run_window', side_effect=record):
            for argv in (['--companion'], ['--update']):
                with patch.dict(os.environ):
                    setup.main(argv)
        self.assertEqual(seen, [None, '1'])  # The helper's snapshot worker shares its temporary folder.

    def test_a_worker_whose_helper_is_gone_ends_without_an_error_box(self):
        for error in (OSError(87, 'The parameter is incorrect'), EOFError()):
            with patch.object(setup.multiprocessing, 'freeze_support', side_effect=error), self.assertRaises(SystemExit) as end:
                setup.start_worker()
            self.assertEqual(end.exception.code, 1)
        with patch.object(setup.multiprocessing, 'freeze_support'):
            self.assertIsNone(setup.start_worker())

    def setup_page(self, *, remove=False, installed=False, **api):
        """The installer page and its server, with every installer step replaced."""
        from installer import setup_page
        game = self.make_game(self.root / 'Page')
        home = self.root / 'settings'
        calls = SimpleNamespace(
            TEXT=setup.TEXT, PAYLOAD=setup.PAYLOAD, SetupFailure=setup.SetupFailure, game_folder=setup.game_folder,
            permanent_home=lambda: home, CONFIG=setup.CONFIG,
            configured_game=lambda: game, discover_game=lambda: [], already_installed=lambda: installed,
            setup_kind=lambda: 'update' if installed else 'install', own_version=setup.own_version, release_notes=setup.release_notes,
            run_setup=Mock(return_value=0), remove_install=Mock(), delete_account=Mock(), home_url=Mock(return_value='http://127.0.0.1:1/?ticket=x'))
        calls.__dict__.update(api)
        page = setup_page.Page(calls, setup.TEXT['zh-CN'], remove=remove)
        with patch('socket.getfqdn', side_effect=AssertionError('name lookup')):  # It can take 22 seconds.
            server = setup_page.Server(page, setup.PAYLOAD)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return page, server, calls

    def request_page(self, server, path='', *, body=None, host=None, origin=None, prefix=None):
        import http.client
        connection = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=10)
        headers = {'Host': host or server.host}
        if body is not None:
            headers |= {'Content-Type': 'application/json', 'Origin': origin or 'http://' + server.host}
        connection.request('POST' if body is not None else 'GET', (prefix or f'/{server.token}/') + path,
                           None if body is None else json.dumps(body), headers)
        answer = connection.getresponse()
        content = answer.read()
        connection.close()
        return answer, content

    def test_only_a_first_install_shows_the_disclosure_and_asks_for_consent(self):
        from installer import setup_page
        from installer.setup_window import words
        version = setup.own_version()
        _, _, calls = self.setup_page(release_notes=lambda zh: ['说明 <一>' if zh else 'Note <one>'])
        for kind, shown in (('install', 'install'), ('update', 'update'), ('repair', 'mend'), ('again', 'again')):
            calls.setup_kind = lambda: kind
            page = setup_page.Page(calls, setup.TEXT['en'], remove=False)
            for zh in (False, True):
                page.zh = zh
                html, text = page.html(), words(zh, version)
                with self.subTest(kind=kind, zh=zh):
                    self.assertIn(f'>{text[shown]}</button>', html)
                    for key in ('data', 'privacy'):
                        self.assertIn(text[key], html)
                    for key in ('disclosure', 'readers', 'startup'):
                        (self.assertIn if kind == 'install' else self.assertNotIn)(text[key], html)
                    new = (text[f'{shown}_title'], text[f'{shown}_what'], version, '说明 &lt;一&gt;' if zh else 'Note &lt;one&gt;',
                           'https://wowforeverlink.com' + ('/zh/changes' if zh else '/changes')) if kind != 'install' else ()
                    for part in new:
                        self.assertIn(part, html)
                    self.assertNotIn('{version}', html)

    def test_setup_knows_an_update_from_a_repair_and_from_a_first_install(self):
        home, config = self.root / 'kind', {'cloud_token': 'synthetic'}
        (home / 'data').mkdir(parents=True)
        login = home / 'login.plist'
        login.touch()

        def kind(platform='win32', *, program=False, version=None, settings=None, store=None, starts=False):
            (home / 'data/helper-release.json').unlink(missing_ok=True)
            if version:
                (home / 'data/helper-release.json').write_text(json.dumps({'version': version}))
            with patch.object(setup, 'permanent_home', return_value=home), patch.object(setup.sys, 'platform', platform), \
                    patch.object(setup, 'already_installed', return_value=program), \
                    patch.object(setup.processes, 'package_family', return_value=store), \
                    patch.object(setup.launch_agent, 'launchd_file', return_value=login if starts else home / 'missing'), \
                    patch.object(setup, 'read_owned_config', side_effect=settings if isinstance(settings, Exception) else None,
                                 return_value=settings):
                return setup.setup_kind()
        own = setup.own_version()
        self.assertEqual(kind(program=True, version='0.4.1', settings=config), 'update')
        self.assertEqual(kind(program=True, version=own, settings=config), 'repair')
        self.assertEqual(kind(program=True, version='0.4.1', store='family'), 'repair')
        self.assertEqual(kind(version=own, settings=config), 'repair', 'security software removed the program')
        self.assertEqual(kind(version='0.4.1', settings=config), 'repair')
        self.assertEqual(kind(settings=config), 'again', 'the player removed it and kept the settings')
        self.assertEqual(kind('darwin', version=own, settings=config), 'again')
        self.assertEqual(kind('darwin', program=True, version='0.4.1', settings=config), 'update')
        self.assertEqual(kind('darwin', program=True, settings=FileNotFoundError()), 'install', 'only dragged into Applications')
        self.assertEqual(kind('darwin', program=True, version='0.4.1', settings={}, starts=True), 'update', 'set up before')
        for settings in ({}, {'cloud_token': ''}, FileNotFoundError(), PermissionError(), ValueError()):
            self.assertEqual(kind(version=own, settings=settings), 'install', 'nobody agreed yet')

    def test_the_update_window_shows_the_first_notes_about_the_app(self):
        folder = self.root / 'notes'
        for name in ('data', 'docs'):
            (folder / name).mkdir(parents=True)
        (folder / 'data/helper-release.json').write_text('{"version": "1.2.3"}')
        notes = folder / 'docs/RELEASE-NOTES.md'
        notes.write_text('# Notes\n\n## 1.2.4\n\n- Later\n- 以后\n\n## 1.2.3\n\n- Addon: a\n- 插件：a\n- One `x`\n- 一 `x`\n- **Two**\n- **二**\n'
                         '- Cloud: c\n- 云端：c\n- Three\n- 三\n- Four\n- 四\n\n## 1.2.2\n\n- Old\n- 旧\n', encoding='utf-8')
        with patch.object(setup, 'PAYLOAD', folder):
            self.assertEqual(setup.release_notes(False), ['One x', 'Two', 'Three'])
            self.assertEqual(setup.release_notes(True), ['一 x', '二', '三'])
            notes.write_text(f'## {setup.own_version()}\n\n- On Windows, w\n- 窗\n- On a Mac, m\n- 苹\n- Both\n- 都\n', encoding='utf-8')
            for system, shown in (('darwin', ['苹', '都']), ('win32', ['窗', '都'])):
                with patch.object(setup.sys, 'platform', system):
                    self.assertEqual(setup.release_notes(True), shown)
            notes.unlink()
            self.assertEqual(setup.release_notes(True), [])
        for zh in (False, True):  # The notes of this version, as the program brings them.
            own = setup.release_notes(zh)
            self.assertTrue(all(any('\u4e00' <= c <= '\u9fff' for c in note) is zh for note in own), own)

    def test_installer_page_answers_only_its_own_window(self):
        page, server, calls = self.setup_page()
        answer, body = self.request_page(server)
        self.assertEqual(answer.status, 200)
        self.assertIn("default-src 'none'", answer.headers['Content-Security-Policy'])
        check_local_images(self, answer, body.decode())
        self.assertIn('让 ChatGPT 读懂你的角色', body.decode())
        for name in ('hero.jpg', 'cinzel.woff2', 'kai.ttf', 'icon.png', 'app.png'):
            answer, body = self.request_page(server, name)
            self.assertEqual((answer.status, len(body) > 1000), (200, True), name)
        install = {'name': 'install'}
        for refused in (dict(prefix='/wrong/'), dict(prefix='/'), dict(host='evil.example'), dict(host=f'localhost:{server.server_port}'),
                        dict(origin='http://evil.example'), dict(origin='null')):
            self.assertEqual(self.request_page(server, 'act', body=install, **refused)[0].status, 403, refused)
        self.assertEqual(self.request_page(server, host='evil.example')[0].status, 404)
        self.assertEqual(self.request_page(server, '../../installer/setup_page.py')[0].status, 404)
        self.assertEqual(self.request_page(server, 'act', body=['install'])[0].status, 400)
        self.assertTrue(page.jobs.empty())
        calls.run_setup.assert_not_called()

    def test_installer_page_opens_its_own_links_in_the_default_browser(self):
        from installer import setup_page
        _, server, _ = self.setup_page()
        known = setup_page.public_link(True, 'privacy')
        with patch.object(setup_page.webbrowser, 'open', return_value=True) as browser:
            with patch.object(setup_page, 'WINDOWS', False):
                self.assertNotIn(b'display-mode', self.request_page(server)[1])
                self.assertEqual(self.request_page(server, 'open', body={'name': 'open', 'value': known})[0].status, 403)
            with patch.object(setup_page, 'WINDOWS', True):
                self.assertIn(b'display-mode: standalone', self.request_page(server)[1])
                for value in ('https://evil.example/', known + '/', setup_page.public_link(True, 'guide'), None, [known]):
                    self.assertEqual(self.request_page(server, 'open', body={'name': 'open', 'value': value})[0].status, 403, value)
                for refused in (dict(prefix='/wrong/'), dict(host='evil.example'), dict(origin='http://evil.example'), dict(origin='null')):
                    self.assertEqual(self.request_page(server, 'open', body={'name': 'open', 'value': known}, **refused)[0].status, 403)
                browser.assert_not_called()
                self.assertEqual(self.request_page(server, 'open', body={'name': 'open', 'value': known})[0].status, 200)
        browser.assert_called_once_with(known)

    def test_installer_page_opens_in_the_shared_app_window(self):
        from installer import setup_page
        with patch.object(setup_page, 'app_window', return_value=None), \
                patch.object(setup_page.pair_page, 'open_window', return_value=True) as window:
            self.assertIs(setup_page.open_window('http://127.0.0.1:1/x/'), True)
        window.assert_called_once_with('http://127.0.0.1:1/x/', '820,890')

    def test_installer_page_installs_once_and_then_opens_the_home_page(self):
        def run(*_, progress, **__):
            for key in (*setup.STEPS, 'restart_wow'):
                progress(key)
        page, server, calls = self.setup_page(run_setup=Mock(side_effect=run))
        for _ in range(2):
            self.assertEqual(self.request_page(server, 'act', body={'name': 'install'})[0].status, 200)
        page.run(*page.jobs.get_nowait())
        self.assertTrue(page.jobs.empty())
        self.assertEqual((page.screen, page.status, page.notes), ('done', 0, ['restart']))
        self.assertFalse(calls.run_setup.call_args.kwargs['addon_only'])
        page.act('open', None)
        page.run(*page.jobs.get_nowait())
        self.assertEqual(json.loads(self.request_page(server, 'state?n=0')[1])['go'], 'http://127.0.0.1:1/?ticket=x')

    def test_installer_page_keeps_one_language_choice(self):
        page, _, calls = self.setup_page()
        self.assertEqual((page.zh, page.html().count('<select')), (True, 1))
        page.act('language', 'fr')
        self.assertTrue(page.zh)
        page.act('language', 'en')
        self.assertFalse(page.zh)
        home = self.root / 'settings'
        self.assertFalse(home.exists())  # Nothing is written before the player installs.
        home.mkdir()
        page.act('install', None)
        page.run(*page.jobs.get_nowait())
        self.assertEqual((home / 'language').read_text(), 'en')
        self.assertFalse(type(page)(calls, setup.TEXT['zh-CN'], remove=True).zh)  # Removal or an update later opens in the same language.

    def test_installer_page_explains_a_failure_and_lets_the_player_retry(self):
        page, _, _ = self.setup_page(run_setup=Mock(side_effect=setup.SetupFailure('repair')))
        page.act('install', None)
        page.run(*page.jobs.get_nowait())
        self.assertEqual((page.screen, page.status, page.busy), ('main', 1, None))
        self.assertIn(page.text['repair'], page.html())
        self.assertIn('data-act="install"', page.html())
        page.act('change', str(self.root / 'missing'))
        page.run(*page.jobs.get_nowait())
        self.assertIn(page.text['game_error'], page.html())

    def test_installer_page_removes_only_what_was_ticked_and_confirms_cloud_deletion(self):
        page, _, calls = self.setup_page(remove=True, installed=True)
        self.assertEqual(page.status, 2)
        page.act('delete', None)
        self.assertTrue(page.jobs.empty())
        page.act('ask_delete', None)
        calls.delete_account.assert_not_called()
        page.act('back', None)
        page.act('data', True)
        page.act('remove', None)
        page.run(*page.jobs.get_nowait())
        calls.remove_install.assert_called_once_with(page.game, remove_addon=False, remove_data=True)
        self.assertEqual((page.screen, page.status), ('removed', 0))

    def test_installer_page_falls_back_to_the_plain_window_and_ends_when_closed(self):
        from installer import setup_page
        _, _, calls = self.setup_page()
        with patch.object(setup_page.setup_window, 'show', return_value=7) as plain:
            self.assertEqual(setup_page.show(calls, setup.TEXT['en'], opener=lambda _: False), 7)
            with patch.object(setup_page, 'FIRST', .3):
                self.assertEqual(setup_page.show(calls, setup.TEXT['en'], opener=lambda _: True), 7)
            self.assertEqual(plain.call_count, 2)

            def visit(url):
                def close():
                    import urllib.request
                    with urllib.request.urlopen(url) as page:
                        page.read()
                    origin = url.split('/', 3)
                    urllib.request.urlopen(urllib.request.Request(url + 'act', b'{"name":"close"}', {
                        'Content-Type': 'application/json', 'Origin': '/'.join(origin[:3])})).read()
                threading.Thread(target=close, daemon=True).start()
                return True
            self.assertEqual(setup_page.show(calls, setup.TEXT['en'], opener=visit), 0)
            self.assertEqual(plain.call_count, 2)

    def test_a_second_copy_of_the_app_opens_the_home_page_unless_it_is_newer(self):
        here = Path('/Applications/ForeverLink.app')
        home, payload = self.root / 'home', self.root / 'payload'
        cases = [('0.4.84', '0.4.84', True, True), ('0.4.90', '0.4.84', True, True), ('0.4.81', '0.4.84', True, False),
                 ('0.4.84', '0.4.84', False, False), (None, '0.4.84', True, False)]
        for installed, own, app, expected in cases:
            with self.subTest(installed=installed, app=app), patch.object(setup.sys, 'platform', 'darwin'), \
                    patch.object(setup, 'FROZEN', True), patch.object(Path, 'home', return_value=self.root), \
                    patch.object(setup, 'PAYLOAD', payload), patch.object(setup, 'permanent_home', return_value=home), \
                    patch.object(setup, 'current_app', return_value=here), patch.object(setup, 'finish_app_update'), \
                    patch.object(setup, 'open_home', return_value=0) as page, \
                    patch.object(setup, 'run_window', return_value=0) as window:
                for folder, version in ((home, installed), (payload, own)):
                    file = folder / 'data/helper-release.json'
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_text(json.dumps({'version': version}) if version else '{}')
                if app:
                    setup.installed_app().mkdir(parents=True, exist_ok=True)
                elif setup.installed_app().is_dir():
                    setup.installed_app().rmdir()
                self.assertEqual(setup.main([]), 0)
                self.assertEqual((page.called, window.called), (expected, not expected))

    def mac_home(self, app, version):
        """A Mac with our helper installed from app, all in the scratch folder."""
        home = self.root / 'Library/Application Support/ForeverLink'
        (home / 'data').mkdir(parents=True)
        (home / 'data/helper-release.json').write_text(json.dumps({'version': version}))
        (home / setup.CONFIG).write_text('{"fixture": 1}')
        desktop = self.root / 'Desktop'
        desktop.mkdir()
        plist = self.root / 'Library/LaunchAgents' / (launch_agent.LABEL + '.plist')
        plist.parent.mkdir(parents=True)
        program = app / 'Contents/MacOS/ForeverLink' if app.suffix == '.app' else app
        plist.write_bytes(launch_agent.launchd_plist([str(program), '--companion', '--config', str(home / setup.CONFIG)], self.root / 'log'))
        setup.pair_page.create_shortcut(home / setup.CONFIG, 'darwin', desktop, executable=app)
        return home, plist, desktop / 'ForeverLink.app'

    def on_mac(self, program):
        for item in (patch.object(setup.sys, 'platform', 'darwin'), patch.object(setup, 'FROZEN', True),
                     patch.object(Path, 'home', return_value=self.root), patch.object(setup.sys, 'executable', str(program))):
            self.enterContext(item)

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_dragging_the_app_to_applications_takes_over_an_older_install(self):
        release = json.loads((setup.PAYLOAD / 'data/helper-release.json').read_text())['version']
        for name, version in (('app', '0.0.1'), ('same', release), ('standalone', '0.0.1')):
            with self.subTest(name):
                self.root = self.root / name
                shared = self.make_app(self.root / 'Shared', 'new')
                self.enterContext(patch.object(launch_agent, 'SHARED_APPS', shared.parent))
                self.on_mac(shared / 'Contents/MacOS/ForeverLink')
                old = setup.installed_program() if name == 'standalone' else self.make_app(self.root / 'Applications', 'old')
                home, plist, link = self.mac_home(old, version)
                if name == 'standalone':
                    old.write_text('old')
                with patch.object(launch_agent, 'install_launchd') as start, patch.object(setup, 'open_home', return_value=0) as page, \
                        patch.object(setup, 'run_window') as window:
                    self.assertEqual(setup.main([]), 0)
                    job = plistlib.loads(start.call_args.args[1])
                    self.assertEqual(job['ProgramArguments'][0], str(shared / 'Contents/MacOS/ForeverLink'))
                    page.assert_called_once_with(60)  # A replaced app starts slowly the first time.
                    window.assert_not_called()
                    plist.write_bytes(start.call_args.args[1])
                    self.assertEqual(setup.main([]), 0)
                    start.assert_called_once()  # Opening it again changes nothing.
                    page.assert_called_with(20)
                self.assertFalse(old.exists())
                self.assertEqual(link.readlink(), shared)
                self.assertEqual((home / setup.CONFIG).read_text(), '{"fixture": 1}')
                setup.pair_page.remove_shortcut(home / setup.CONFIG, 'darwin')
                self.assertFalse(link.is_symlink())

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_an_older_or_unrelated_install_is_never_taken_over(self):
        shared = self.make_app(self.shared, 'dragged')
        self.on_mac(shared / 'Contents/MacOS/ForeverLink')
        own = self.make_app(self.root / 'Applications', 'installed')
        home, plist, _ = self.mac_home(own, '99.0.0')
        with patch.object(launch_agent, 'install_launchd') as start:
            setup.finish_app_update()  # The installed copy is newer.
            (home / 'data/helper-release.json').write_bytes((setup.PAYLOAD / 'data/helper-release.json').read_bytes())
            plist.write_bytes(launch_agent.launchd_plist(['python3', 'companion.py', '--config', str(self.root / 'checkout')], self.root / 'log'))
            setup.finish_app_update()  # A source checkout runs its own helper.
            start.assert_not_called()
        self.assertTrue(own.is_dir())

    @unittest.skipIf(os.name == 'nt' or getattr(os, 'geteuid', lambda: 1)() == 0, 'folder permissions')
    def test_the_app_goes_to_applications_or_to_the_players_own_folder(self):
        source = self.make_app(self.root / 'AppTranslocation/0/d', 'new')
        self.on_mac(source / 'Contents/MacOS/ForeverLink')
        own = self.root / 'Applications/ForeverLink.app'

        def install():
            with setup.ExitStack() as cleanup, setup.ExitStack() as recovery:
                app = setup.install_app(source, recovery, cleanup)
                recovery.pop_all()
            with patch.object(launch_agent, 'install_launchd') as start:
                setup.install_task(self.root / 'settings', app)
            self.assertEqual(plistlib.loads(start.call_args.args[1])['ProgramArguments'][0], str(app / 'Contents/MacOS/ForeverLink'))
            setup.retire_copies(app)
            return app

        self.assertEqual(install(), own)  # /Applications cannot be written.
        self.shared.mkdir()
        self.assertEqual(install(), self.shared / own.name)
        self.assertFalse(own.exists())
        self.assertEqual(install(), self.shared / own.name)  # Replaces the copy that is there.
        for blocked in (self.shared / own.name, self.shared):  # Another account installed it, or this one is not an administrator.
            blocked.chmod(0o555)
            self.addCleanup(blocked.chmod, 0o755)
            self.assertEqual(install(), own)
            self.assertTrue((self.shared / own.name).is_dir())
            blocked.chmod(0o755)

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_only_our_own_app_is_replaced_or_removed(self):
        source, other = self.make_app(self.root / 'Volume'), self.make_app(self.shared, 'theirs', 'com.example.other')
        self.on_mac(source / 'Contents/MacOS/ForeverLink')
        with setup.ExitStack() as cleanup, setup.ExitStack() as recovery:
            self.assertEqual(setup.install_app(source, recovery, cleanup).parent, self.root / 'Applications')
            recovery.pop_all()
        own = self.root / 'Applications/ForeverLink.app'
        with patch.object(setup.sys, 'executable', str(own / 'Contents/MacOS/ForeverLink')), patch.object(setup, 'unlink_startup'):
            setup.remove_install(None, remove_addon=False, remove_data=False)
        self.assertFalse(own.exists())
        self.assertTrue(other.is_dir())

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_removal_clears_both_places(self):
        shared, own = self.make_app(self.shared), self.make_app(self.root / 'Applications')
        self.on_mac(shared / 'Contents/MacOS/ForeverLink')
        with patch.object(setup, 'unlink_startup'):
            setup.remove_install(None, remove_addon=False, remove_data=False)
        self.assertFalse(shared.exists() or own.exists())

    @unittest.skipIf(os.name == 'nt' or getattr(os, 'geteuid', lambda: 1)() == 0, 'folder permissions')
    def test_removal_without_permission_cleans_up_and_points_to_the_trash(self):
        from installer.setup_window import words
        shared = self.make_app(self.shared)
        self.on_mac(shared / 'Contents/MacOS/ForeverLink')
        home, _, _ = self.mac_home(shared, '0.0.1')
        self.shared.chmod(0o555)
        self.addCleanup(self.shared.chmod, 0o755)
        with patch.object(setup, 'unlink_startup') as unlink, self.assertRaises(setup.SetupFailure) as failure:
            setup.remove_install(None, remove_addon=False, remove_data=False)
        unlink.assert_called_once()
        self.assertTrue((shared / 'Contents/Info.plist').is_file())  # Whole, not half removed.
        self.assertFalse((home / 'data').exists())
        for zh, place in ((False, 'Trash'), (True, '废纸篓')):
            self.assertIn(place, words(zh)[str(failure.exception)])

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_a_dragged_app_is_new_until_it_is_set_up(self):
        shared = self.make_app(self.shared)
        self.on_mac(shared / 'Contents/MacOS/ForeverLink')
        self.assertFalse(setup.already_installed())
        self.mac_home(shared, '0.0.1')
        self.assertTrue(setup.already_installed())

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_the_sign_in_job_goes_with_an_app_dragged_to_the_trash(self):
        app = self.make_app(self.shared)
        self.on_mac(app / 'Contents/MacOS/ForeverLink')
        home, plist, link = self.mac_home(app, '0.0.1')
        away, waits = self.root / 'Trash', []

        def sleep(_seconds):
            waits.append(app.exists())
            if len(waits) == 2:
                app.rename(away)
            elif len(waits) == 4:
                away.rename(app)  # An update swaps the app within moments.
            elif len(waits) == 6:
                app.rename(away)

        with patch.object(launch_agent, 'launchd_loaded', side_effect=[True, False]), \
                patch.object(launch_agent, 'scheduler', return_value=SimpleNamespace(returncode=0)) as run:
            setup.leave_with_app(app, sleep=sleep)
            self.assertEqual(run.call_args.args[1:3], ('launchctl', 'bootout'))
        self.assertEqual(len(waits), 8)
        self.assertFalse(plist.exists() or link.is_symlink())
        self.assertTrue((home / setup.CONFIG).is_file())

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_the_old_helper_leaves_a_job_that_already_starts_the_new_copy(self):
        app, own = self.make_app(self.shared), self.make_app(self.root / 'Applications')
        self.on_mac(own / 'Contents/MacOS/ForeverLink')
        _, plist, link = self.mac_home(app, '0.0.1')
        setup.shutil.rmtree(own)
        with patch.object(launch_agent, 'remove_launchd') as remove:
            setup.leave_with_app(own, sleep=lambda _: None)
            remove.assert_not_called()
        self.assertTrue(plist.is_file() and link.is_symlink())

    def test_configured_game_wins_over_automatic_detection(self):
        game = self.make_game(self.root / 'Custom')
        (self.root / setup.CONFIG).touch()
        with patch.object(setup, 'permanent_home', return_value=self.root), \
                patch.object(setup, 'read_owned_config', return_value={'wow_dir': str(game)}), \
                patch.object(setup, 'discover_game', return_value=[]) as discover:
            self.assertEqual(setup.configured_game(), game)
            discover.assert_not_called()

    def test_double_click_asks_first_and_flags_stay_silent(self):
        with patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup, 'run_window', create=True, return_value=0) as window, \
                patch.object(setup, 'run_setup', return_value=1) as silent, \
                patch.object(setup, 'messages', return_value=setup.TEXT['en']):
            self.assertEqual(setup.main([]), 0)
            silent.assert_not_called()
            self.assertEqual(setup.main(['--remove']), 0)
            self.assertEqual(window.call_count, 2)
            for flags in (['--dry-run'], ['--game', 'fixture'], ['--uninstall'], ['--addon-only'], ['--choose-account']):
                self.assertEqual(setup.main(flags), 1)
            self.assertEqual(window.call_count, 2)

    def test_windowless_streams_are_ready_before_companion(self):
        def background(args):
            # Windows calls its null device a terminal, so check where the streams lead instead.
            for stream in (setup.sys.stderr, setup.sys.stdout):
                self.assertEqual(stream.name, os.devnull)
                print('synthetic', file=stream, flush=True)
            return 4

        with patch.object(setup.sys, 'stderr', None), patch.object(setup.sys, 'stdout', None), \
                patch.object(setup, 'run_companion', side_effect=background):
            self.assertEqual(setup.main(['--companion']), 4)
            setup.sys.stderr.close()
            setup.sys.stdout.close()

    def test_setup_consent_and_next_click(self):
        from installer.setup_window import words
        for zh, consent, heading in ((True, '同意并安装', '让 ChatGPT 读懂你的角色'),
                                     (False, 'Agree and install', 'Let ChatGPT read your character')):
            copy = words(zh)
            self.assertEqual(copy['install'], consent)
            self.assertEqual(copy['title'], heading)
            self.assertIn('/reload', copy['next'])

    def test_consent_is_bilingual_and_separates_both_removal_choices(self):
        from installer.setup_window import words
        en, zh = words(False), words(True)
        self.assertEqual(set(en), set(zh))
        for text in (en, zh):
            for key in ('install', 'update', 'addon_only', 'cancel', 'change', 'open', 'remove',
                        'remove_addon', 'remove_data', 'cloud', 'privacy', 'data', 'disclosure', 'startup'):
                self.assertTrue(text[key])
            self.assertNotRegex(' '.join(text.values()), r'--|PowerShell|Terminal|终端|命令行')
            self.assertIn('ChatGPT', text['readers'])
            self.assertIn('ForeverLink', text['disclosure'])
        self.assertIn('登录', zh['startup'])
        self.assertIn('客户端', zh['startup'])
        self.assertIn('sign in', en['startup'])

    def test_window_progress_waits_for_open_and_does_not_fall_back_to_another_game(self):
        windows, exe, game = self.windows_setup()
        progress = []
        with patch.object(setup, 'register_uninstall') as register, redirect_stdout(StringIO()), \
                patch.object(setup, 'pick_game', side_effect=AssertionError('unexpected prompt')):
            self.assertEqual(setup.run_setup(str(game), False, False, setup.TEXT['en'], progress=progress.append), 0)
            self.assertEqual(progress, list(setup.STEPS))
            setup.open_guide.assert_not_called()
            register.assert_called_once()
            with self.assertRaises(setup.SetupFailure):
                setup.run_setup(str(self.root / 'missing'), False, False, setup.TEXT['en'], progress=progress.append)

    def test_shortcut_migrates_only_the_receipted_link(self):
        import hashlib
        desktop = self.root / 'Desktop'
        desktop.mkdir()
        old = desktop / 'ForeverLink Pairing.lnk'
        old.write_bytes(b'legacy')
        receipt = self.root / 'pair-shortcut.sha256'
        receipt.write_text(hashlib.sha256(old.read_bytes()).hexdigest())
        config = self.root / 'fixture-settings'
        with patch.object(setup.pair_page, 'windows_shortcut', side_effect=lambda path, args: path.write_bytes(b'new')), \
                patch.object(setup.pair_page, 'desktop_folder', return_value=desktop):
            new = setup.pair_page.create_shortcut(config, 'win32', desktop)
            self.assertEqual(new.name, 'ForeverLink.lnk')
            self.assertFalse(old.exists())
            old.write_bytes(b'unrelated')
            new.write_bytes(b'custom')
            self.assertIsNone(setup.pair_page.create_shortcut(config, 'win32', desktop))
            setup.pair_page.remove_shortcut(config, 'win32')
            self.assertEqual(old.read_bytes(), b'unrelated')
            self.assertEqual(new.read_bytes(), b'custom')

    def test_registration_belongs_to_current_user_and_never_runs_setup_on_remove(self):
        registry = unittest.mock.MagicMock()
        with patch.dict(setup.sys.modules, winreg=registry), patch.object(processes, 'windows_utility', system_utility):
            setup.register_uninstall(self.root)
        self.assertEqual(registry.CreateKey.call_args.args[0], registry.HKEY_CURRENT_USER)
        self.assertTrue(registry.CreateKey.call_args.args[1].endswith(r'Uninstall\ForeverLink'))
        values = {arg.args[1]: arg.args[-1] for arg in registry.SetValueEx.call_args_list}
        self.assertEqual(values['Publisher'], 'ForeverLink')
        self.assertEqual(values['DisplayName'], 'ForeverLink')
        self.assertIn('ForeverLink-remove.js', values['UninstallString'])
        self.assertIn('--remove', (self.root / 'ForeverLink-remove.js').read_text())

    def test_remove_only_owned_files_and_never_game_saves(self):
        windows, exe, game = self.windows_setup()
        home = exe.parent
        self.make_addon(game / 'Interface/AddOns/ForeverLink', '1.0', 'fixture')
        other = game / 'Interface/AddOns/Other'
        other.mkdir()
        save = game / 'WTF/Account/Fixture/SavedVariables/ForeverLink.lua'
        save.parent.mkdir(parents=True)
        save.touch()
        (home / 'pair-launch.key').touch()
        (home / 'unrelated').touch()
        (home / 'ForeverLink-start.js').touch()
        windows.add_helper(exe)
        setup.remove_install(game, remove_addon=False, remove_data=False)
        self.assertTrue((home / 'pair-launch.key').is_file())
        self.assertFalse((home / 'ForeverLink-start.js').exists())
        self.assertTrue((game / 'Interface/AddOns/ForeverLink').exists())
        self.assertIsNone(windows.task)
        registry = unittest.mock.MagicMock()
        with patch.dict(setup.sys.modules, winreg=registry):
            setup.remove_install(game, remove_addon=True, remove_data=True)
        self.assertEqual(registry.DeleteKey.call_args_list[0].args, (registry.HKEY_CURRENT_USER, r'Software\ForeverLink\ForeverLink\WinSparkle'))
        self.assertTrue((home / 'unrelated').is_file())
        self.assertFalse((home / 'pair-launch.key').exists())
        self.assertFalse((game / 'Interface/AddOns/ForeverLink').exists())
        self.assertTrue(save.is_file())
        self.assertTrue(other.is_dir())

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_mac_removal_leaves_nothing_of_ours_when_local_data_is_ticked(self):
        def files():
            return sorted(str(p.relative_to(self.root)) for p in self.root.rglob('*') if p.is_file())
        library = self.root / 'Library'
        with patch.object(setup.sys, 'platform', 'darwin'), patch.object(Path, 'home', return_value=self.root), \
                patch.object(setup, 'unlink_startup'), patch.object(processes, 'run') as run:
            home, log = setup.permanent_home(), launch_agent.log_file('darwin', self.root)
            ours = [home / setup.CONFIG, home / 'language', home / 'pair-launch.key', home / '.forever-state/latest.json',
                    log, launch_agent.stack_log(log), *(library / name / launch_agent.APP_ID / 'fixture' for name in ('Caches', 'WebKit'))]
            theirs = library / 'Caches/other.app/fixture'
            for path in (*ours, theirs):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.touch()
            before = files()
            setup.remove_install(None, remove_addon=False, remove_data=False)
            self.assertEqual(files(), before)
            run.assert_not_called()
            setup.remove_install(None, remove_addon=False, remove_data=True)
            self.assertEqual(files(), [str(theirs.relative_to(self.root))])
            self.assertFalse(home.exists() or log.parent.exists())
            self.assertEqual(run.call_args.args[0], ['/usr/bin/defaults', 'delete', launch_agent.APP_ID])

    @unittest.skipIf(os.name == 'nt', 'POSIX links')
    def test_removal_rejects_redirected_addon_and_data(self):
        windows, exe, game = self.windows_setup()
        outside = self.root / 'Other'
        self.make_addon(outside, '1.0', 'fixture')
        for target in (game / 'Interface/AddOns/ForeverLink', exe.parent / '.forever-state'):
            target.symlink_to(outside, target_is_directory=True)
            with self.assertRaises(PermissionError):
                setup.remove_install(game, remove_addon=True, remove_data=True)
            self.assertTrue((outside / 'ForeverLink.lua').is_file())
            target.unlink()

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_app_install_update_rollback_shortcut_and_reopen(self):
        app = self.root / 'Volume/ForeverLink.app'
        binary = app / 'Contents/MacOS/ForeverLink'
        binary.parent.mkdir(parents=True)
        binary.write_bytes(b'first')
        (app / 'Contents/Info.plist').write_bytes(plistlib.dumps({'CFBundleIdentifier': launch_agent.APP_ID}))
        (self.root / 'Desktop').mkdir()
        with patch.object(setup.sys, 'platform', 'darwin'), patch.object(setup, 'FROZEN', True), \
                patch.object(Path, 'home', return_value=self.root), patch.object(setup.sys, 'executable', str(binary)), \
                patch.object(setup, 'messages', return_value=setup.TEXT['en']), \
                patch.object(setup, 'run_window', return_value=0) as window:
            with setup.ExitStack() as cleanup, setup.ExitStack() as recovery:
                installed = setup.install_app(app, recovery, cleanup)
                recovery.pop_all()
            target = self.root / 'Applications/ForeverLink.app'
            self.assertEqual(installed, target)
            link = setup.pair_page.create_shortcut(self.root / 'settings', 'darwin', executable=installed)
            self.assertEqual(link.resolve(), target)
            binary.write_bytes(b'update')
            with setup.ExitStack() as cleanup, setup.ExitStack() as recovery:
                setup.install_app(app, recovery, cleanup)
                self.assertEqual((target / 'Contents/MacOS/ForeverLink').read_bytes(), b'update')
            self.assertEqual((target / 'Contents/MacOS/ForeverLink').read_bytes(), b'first')
            with patch.object(setup.sys, 'executable', str(target / 'Contents/MacOS/ForeverLink')), \
                    patch.object(setup.pair_page, 'launch_url', side_effect=[None, 'http://127.0.0.1:1/', None]), \
                    patch.object(launch_agent, 'start_helper', side_effect=[True, False]) as start, \
                    patch.object(setup.time, 'sleep') as sleep, \
                    patch.object(setup.pair_page, 'open_page', return_value=0) as page:
                self.assertEqual(setup.main([]), 0)  # A stopped helper is started first.
                page.assert_called_once()
                window.assert_not_called()
                self.assertEqual(setup.main([]), 0)  # With nothing to start, the setup window shows at once.
                window.assert_called_once()
                self.assertEqual((start.call_count, page.call_count, sleep.call_count), (2, 1, 0))
            setup.pair_page.remove_shortcut(self.root / 'settings', 'darwin')
            self.assertFalse(link.is_symlink())
        job = plistlib.loads(launch_agent.launchd_plist([str(binary), '--companion'], self.root / 'log'))
        self.assertIn(launch_agent.APP_ID, job['AssociatedBundleIdentifiers'])

    @unittest.skipIf(os.name == 'nt', 'Mac app bundle')
    def test_app_migrates_source_shortcut_and_runs_signed_program_inside_bundle(self):
        game = self.make_game(self.root / 'Custom')
        bundle = self.root / 'Volume/ForeverLink.app'
        binary = bundle / 'Contents/MacOS/ForeverLink'
        binary.parent.mkdir(parents=True)
        binary.write_bytes(b'fixture')
        (bundle / 'Contents/Info.plist').write_bytes(plistlib.dumps({'CFBundleIdentifier': launch_agent.APP_ID}))
        desktop = self.root / 'Desktop'
        desktop.mkdir()
        source_config = self.root / 'source/settings'
        source_config.parent.mkdir()
        import hashlib
        old = desktop / 'ForeverLink Pairing.command'
        old.write_bytes(b'legacy fixture shortcut')
        source_config.with_name('pair-shortcut.sha256').write_text(hashlib.sha256(old.read_bytes()).hexdigest())
        home = self.root / 'Library/Application Support/ForeverLink'
        home.mkdir(parents=True)
        previous = home / 'ForeverLink'
        previous.write_bytes(b'old standalone program')
        with patch.object(setup.sys, 'platform', 'darwin'), patch.object(setup, 'FROZEN', True), \
                patch.object(Path, 'home', return_value=self.root), patch.object(setup.sys, 'executable', str(binary)), \
                patch.object(setup.sys, 'frozen', True, create=True), patch.object(setup, 'wow_running', return_value=False), \
                patch.object(setup, 'previous_job_config', return_value=source_config), \
                patch.object(launch_agent, 'install_launchd') as start, patch.object(launch_agent, 'remove_launchd'), \
                patch.object(setup, 'open_guide', side_effect=AssertionError('must wait for Open')), redirect_stdout(StringIO()):
            self.assertEqual(setup.run_setup(str(game), False, False, setup.TEXT['en'], progress=lambda _: None), 0)
            job = plistlib.loads(start.call_args.args[1])
            target = setup.installed_app() / 'Contents/MacOS/ForeverLink'
            self.assertEqual(job['ProgramArguments'][0], str(target))
            self.assertFalse(previous.exists())
            self.assertFalse(old.exists())
            self.assertTrue((desktop / 'ForeverLink.app').is_symlink())
            self.assertTrue(target.is_file())
            setup.remove_install(game, remove_addon=False, remove_data=False)
            self.assertFalse(setup.installed_app().exists())
            self.assertTrue((home / setup.CONFIG).exists())
            self.assertTrue((game / 'Interface/AddOns/ForeverLink').is_dir())

    def test_catalog_is_copied_when_available(self):
        payload = self.root / 'payload'
        for rel in (setup.EXAMPLE, 'data/forever_content.json', 'data/helper-release.json', 'data/data-catalog.json'):
            (payload / rel).parent.mkdir(parents=True, exist_ok=True)
            (payload / rel).write_text('{}')
        dest = self.root / 'home'
        dest.mkdir()
        with patch.object(setup, 'PAYLOAD', payload):
            setup.copy_payload(dest)
        self.assertTrue((dest / 'data/data-catalog.json').exists())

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

    def test_background_companion_never_enrolls_or_uploads_while_waiting(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        config.write_text(json.dumps({'wow_dir': str(game), 'mode': 'cloud',
                                      'cloud_origin': 'https://fixture.example', 'account_pending': 'first'}))
        saved = game / 'WTF/Account/FixtureA/SavedVariables'
        saved.mkdir(parents=True)
        body = json.dumps({'name': 'Fixture Hunter', 'realm': 'FixtureGroup', 'level': 42, 'class': 'HUNTER'})
        (saved / 'ForeverLink.lua').write_text(
            'ForeverLinkDB = { last = { player = { t = 100, body = %s } } }' % json.dumps(body))
        with patch('cloud_client.cloud_request', side_effect=AssertionError('no Cloud request')) as remote, \
                patch.object(setup.pair_page, 'serve_in_background') as serve, \
                patch.object(setup.companion.live, 'run') as live, \
                patch.object(setup.companion, 'refresh_snapshot') as upload, \
                patch.object(setup.companion, 'register_stack_dump'), \
                patch.object(setup.companion.time, 'sleep', side_effect=InterruptedError), \
                patch.object(setup.sys, 'argv', ['ForeverLink.exe']), redirect_stderr(StringIO()):
            with self.assertRaises(InterruptedError):
                setup.run_companion(['--config', str(config)])
        serve.assert_called_once_with(config)
        remote.assert_not_called()
        live.assert_not_called()
        upload.assert_not_called()
        self.assertEqual(json.loads(config.read_text(encoding='utf-8'))['account_pending'], 'first')

    def test_frozen_companion_normalizes_or_drops_the_game_override(self):
        game = self.make_game(self.root / 'World of Warcraft')
        for raw, expected in ((f'"{game.parent}"', str(game)), (str(self.root / 'moved'), None)):
            with self.subTest(raw=raw), patch.dict(setup.os.environ, {'FOREVER_WOW_DIR': raw}), \
                    patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'argv', ['ForeverLink.exe']), \
                    patch.object(setup.companion, 'main', return_value=0):
                self.assertEqual(setup.run_companion(['--help']), 0)
                self.assertEqual(setup.os.environ.get('FOREVER_WOW_DIR'), expected)

    def windows_setup(self, *, task='running', upgrade=True):
        """The installed 'old' program, a download with the new one, and a fake Windows that runs the old one."""
        home = self.root / 'Local App Data/ForeverLink'
        home.mkdir(parents=True)
        download, exe = self.root / 'ForeverLinkSetup.exe', home / 'ForeverLink.exe'
        download.write_bytes(b'new program')
        exe.write_bytes(b'old program' if upgrade else b'new program')
        windows = FakeWindows(task=task).install(self, libraries=False)
        windows.on_run = lambda: windows.add_helper(exe)
        real = Path.replace

        def replace(source, target):
            if any(process.alive and process.path == str(target) for process in windows.processes.values()):
                raise PermissionError(13, 'Access is denied', str(source), 5, str(target))
            return real(source, target)

        for fake in (patch.dict(setup.os.environ, {'LOCALAPPDATA': str(home.parent)}),
                     patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'platform', 'win32'),
                     patch.object(setup.sys, 'executable', str(download)),
                     patch.object(setup.ctypes, 'windll', create=True),
                     patch.object(Path, 'replace', replace), patch.object(setup.time, 'sleep'),
                     patch.object(setup.time, 'monotonic', side_effect=range(10000)),
                     patch.object(processes, 'windows_utility', system_utility),
                     # A real runner writes private settings for its own account.
                     nullcontext() if os.name == 'nt' else patch.object(processes, 'windows_sid', return_value='S-1-5-21-1-1001'),
                     patch.object(setup, 'wow_running', return_value=False),
                     patch.object(setup.pair_page, 'create_shortcut', return_value=True),
                     patch.object(setup.pair_page, 'remove_shortcut'),
                     patch.object(setup, 'open_guide', return_value=0),
                     patch.object(launch_agent, 'windows_task_call',
                                  side_effect=lambda _name, action, *args, run=None, **options: windows.schtasks(action, *args, **options))):
            self.enterContext(fake)
        return windows, exe, self.make_game(self.root / 'World of Warcraft')

    def run_windows_setup(self, game, *, uninstall=False, language='en'):
        output, errors = StringIO(), StringIO()
        with redirect_stdout(output), redirect_stderr(errors):
            status = setup.run_setup(str(game), False, uninstall, setup.TEXT[language])
        return status, errors.getvalue()

    @unittest.skipIf(os.name == 'nt', 'Run historical installers on the isolated POSIX fixture, never the runner desktop')
    def test_upgrade_public_installer_tags(self):
        import io
        import zipfile
        from tests.legacy_addon import pinned_repo
        tags = {'0.4.51': '814667b36cabe236cb4f8b3aedb32a04b6a0ae73',
                '0.4.72': '092459370028ad47e1e45458dcf2203da337ddd8',
                '0.4.78': '7448c8b7f1b889ddc9ab11458facc68055e42e3f',
                '0.4.81': '447f612f152d9379ed64986bf102cd53003d816e'}
        interpreter = setup.sys.executable
        for version, commit in tags.items():
            with self.subTest(version=version):
                source = self.root / 'released'
                source.mkdir()
                repo = pinned_repo(commit, source)
                archive = subprocess.check_output(['git', 'archive', '--format=zip', commit, 'installer',
                                                   'companion', 'addon/ForeverLink', 'data/helper-release.json',
                                                   'data/forever_content.json', str(setup.EXAMPLE)], cwd=repo)
                with zipfile.ZipFile(io.BytesIO(archive)) as files:
                    files.extractall(source)
                windows, exe, game = self.windows_setup()
                exe.unlink()
                desktop = self.root / 'Desktop'
                config = exe.with_name(setup.CONFIG)
                config.write_text(json.dumps({'mode': 'cloud', 'account': 'Fixture', 'wow_dir': str(game),
                                              'cloud_token': TOKEN, 'custom': 42, 'linked': ['fixture']}))
                history = exe.with_name('history.fixture')
                history.write_bytes(b'local history')
                subprocess.run([interpreter, '-I', 'tests/legacy_installer.py', source, game, desktop],
                               check=True, env={**os.environ, 'HOME': str(self.root)})
                original = config.read_bytes()
                task = (source / 'task.xml').read_bytes()
                self.assertEqual(json.loads((exe.parent / 'data/helper-release.json').read_bytes())['version'], version)
                self.assertTrue((desktop / 'ForeverLink Pairing.lnk').exists())
                old = windows.add_helper(exe)
                scheduler = windows.schtasks

                def call(action, *args, **opts):
                    result = scheduler(action, *args, **opts)
                    if action == '/Query':
                        result.stdout = task
                    return result

                with patch.object(windows, 'schtasks', side_effect=call), patch.object(setup, 'register_uninstall'), \
                        patch.object(setup.sys, 'frozen', True, create=True):
                    self.assertEqual(setup.previous_job_config(), config)
                    with patch.object(launch_agent, 'install_windows_task', side_effect=KeyboardInterrupt()):
                        with self.assertRaises(KeyboardInterrupt):
                            self.run_windows_setup(game)
                    self.assertEqual(exe.read_bytes(), b'old program')
                    self.assertEqual(config.read_bytes(), original)
                    self.assertEqual((exe.parent / 'data/helper-release.json').read_bytes(),
                                     (source / 'data/helper-release.json').read_bytes())
                    self.assertEqual(self.run_windows_setup(game), (0, ''))
                self.assertEqual(windows.alive(*old), [])
                self.assertEqual(windows.task, 'running')
                self.assertIn('/Create', windows.log)
                self.assertEqual(exe.read_bytes(), b'new program')
                self.assertEqual(config.read_bytes(), original)
                self.assertEqual(history.read_bytes(), b'local history')
                self.doCleanups()
                self.setUp()

    def test_task_failure_and_interruption_restore_previous_payload_and_launcher(self):
        for error in [KeyboardInterrupt(), launch_agent.InstallError('fixture')]:
            with self.subTest(error=type(error).__name__):
                windows, exe, game = self.windows_setup()
                windows.add_helper(exe)
                self.enterContext(patch.object(setup.sys, 'frozen', True, create=True))
                self.enterContext(patch.object(setup, 'register_uninstall'))
                launcher = exe.with_name('ForeverLink-start.js')
                launcher.write_bytes(b'old launcher')
                marker = exe.parent / 'data/helper-release.json'
                marker.parent.mkdir()
                marker.write_bytes(b'old marker')
                with patch.object(launch_agent, 'install_windows_task', side_effect=error):
                    if isinstance(error, KeyboardInterrupt):
                        with self.assertRaises(KeyboardInterrupt):
                            self.run_windows_setup(game)
                    else:
                        self.assertEqual(self.run_windows_setup(game)[0], 1)
                self.assertEqual(exe.read_bytes(), b'old program')
                self.assertEqual(marker.read_bytes(), b'old marker')
                self.assertEqual(launcher.read_bytes(), b'old launcher')
                self.assertEqual(windows.task, 'running')
                self.doCleanups()
                self.setUp()

    def test_update_replaces_the_old_launcher_and_keeps_a_correct_task(self):
        windows, exe, game = self.windows_setup()
        old = windows.add_helper(exe)
        self.enterContext(patch.object(setup.sys, 'frozen', True, create=True))
        self.enterContext(patch.object(setup, 'register_uninstall'))
        launcher = exe.with_name('ForeverLink-start.js')
        # The runner's files belong to its Administrators group.
        self.enterContext(patch.object(setup, 'windows_config_owned_by_user', return_value=True))
        launcher.write_bytes(b'old launcher')
        self.assertEqual(self.run_windows_setup(game), (0, ''))
        self.assertEqual(windows.alive(*old), [])
        self.assertFalse(launcher.exists())
        self.assertEqual(ET.fromstring(windows.xml).findtext('.//{*}Command'), str(exe))
        self.assertLess(windows.log.index('/Change'), windows.log.index('/End'))  # Paused before it is stopped.
        self.assertEqual((windows.task, windows.enabled), ('running', True))
        windows.log.clear()
        exe.write_bytes(b'old program')
        self.assertEqual(self.run_windows_setup(game), (0, ''))
        self.assertEqual(exe.read_bytes(), b'new program')
        self.assertNotIn('/Create', windows.log)
        self.assertEqual((windows.task, windows.enabled), ('running', True))

    def test_a_failed_update_switches_the_task_on_again(self):
        for target in ('copy_payload', 'install_addon', 'prepare_config', 'install_task'):
            for error in (PermissionError(13, 'fixture'), KeyboardInterrupt()):
                with self.subTest(target=target, error=type(error).__name__):
                    windows, exe, game = self.windows_setup()
                    windows.add_helper(exe)

                    def broken(*_args, **_options):
                        self.assertFalse(windows.enabled)
                        raise error
                    with patch.object(setup, target, side_effect=broken), suppress(KeyboardInterrupt):
                        self.assertEqual(self.run_windows_setup(game)[0], 1)
                    self.assertEqual((windows.task, windows.enabled), ('running', True))
                    self.assertEqual(exe.read_bytes(), b'old program')
                    self.assertFalse(setup.task_paused)
                    self.doCleanups()
                    self.setUp()

    def test_says_when_the_program_disappeared_after_setup(self):
        windows, exe, game = self.windows_setup()
        windows.add_helper(exe)

        def removed(*_args, **_options):
            for process in windows.processes.values():
                process.alive = process.alive and process.path != str(exe)
            exe.unlink()
            return 1
        with patch.object(setup, 'open_guide', side_effect=removed):
            status, errors = self.run_windows_setup(game)
        self.assertEqual(status, 1)
        self.assertIn(setup.TEXT['en']['disappeared'], errors)
        from installer import setup_page
        page = setup_page.Page(setup, setup.TEXT['zh-CN'])
        page.screen = 'done'
        page.watch()
        self.assertEqual((page.status, page.error), (1, 'disappeared'))
        html = page.html()
        self.assertIn('ForeverLink 被删除了', html)
        self.assertNotIn('data-act="open"', html)
        for words in (page.text['disappeared'], setup.TEXT['en']['disappeared']):
            self.assertNotRegex(words, '(?i)restore|exclu|allow|还原|排除|允许|信任')
        exe.write_bytes(b'new program')
        page = setup_page.Page(setup, setup.TEXT['en'])
        page.screen = 'done'
        page.watch()
        self.assertIsNone(page.error)

    def test_failed_job_restores_settings_rewritten_during_setup(self):
        windows, exe, game = self.windows_setup()
        windows.add_helper(exe)
        config = exe.with_name(setup.CONFIG)
        original = {'mode': 'cloud', 'account': 'Fixture', 'wow_dir': str(game),
                    'custom': 37, 'account_pending': True, 'cloud_token': TOKEN}
        config.write_text(json.dumps(original))
        with patch.object(setup, 'install_task', side_effect=launch_agent.InstallError('fixture')):
            self.assertEqual(self.run_windows_setup(game)[0], 1)
        self.assertTrue(json.loads(config.read_bytes()) == original)
        self.assertEqual(exe.read_bytes(), b'old program')
        self.assertEqual(windows.task, 'running')

    def test_stale_installer_cannot_replace_a_newer_helper(self):
        windows, exe, game = self.windows_setup()
        marker = exe.parent / 'data/helper-release.json'
        marker.parent.mkdir()
        marker.write_text('{"version":"99.0.0"}')
        self.assertEqual(self.run_windows_setup(game)[0], 1)
        self.assertEqual(exe.read_bytes(), b'old program')
        self.assertNotIn('/End', windows.log)

    @unittest.skipIf(os.name == 'nt', 'Unprivileged fixture symlinks')
    def test_linked_personal_addon_survives_helper_upgrade(self):
        windows, exe, game = self.windows_setup()
        target = self.root / 'managed'
        target.mkdir()
        link = game / 'Interface/AddOns/ForeverLink'
        link.symlink_to(target)
        self.assertEqual(self.run_windows_setup(game), (0, ''))
        self.assertEqual(exe.read_bytes(), b'new program')
        self.assertEqual(link.readlink(), target)
        self.assertEqual(list(target.iterdir()), [])

    def test_upgrade_replaces_a_helper_that_outlives_its_task(self):
        for task in ('running', 'stopped', None):
            with self.subTest(task=task):
                windows, exe, game = self.windows_setup(task=task)
                old = windows.add_helper(exe)
                elsewhere = windows.add_helper(self.root / 'Copy/ForeverLink.exe')
                self.assertEqual(self.run_windows_setup(game), (0, ''))
                self.assertEqual(exe.read_bytes(), b'new program')
                self.assertEqual(windows.alive(*old), [])
                self.assertEqual(windows.alive(*elsewhere), list(elsewhere))
                running = [p for p in windows.processes.values() if p.alive and p.path == str(exe)]
                self.assertEqual((len(running), windows.task), (2, 'running'))
                self.doCleanups()
                self.setUp()

    def test_setup_brings_the_icon_back_with_a_program_that_had_vanished(self):
        _, exe, game = self.windows_setup(task=None)
        exe.unlink()  # As security software does, together with the icon.
        self.assertEqual(self.run_windows_setup(game), (0, ''))
        self.assertTrue(setup.pair_page.create_shortcut.call_args.kwargs['repair'])

    def test_setup_leaves_a_deleted_icon_alone_while_the_program_is_there(self):
        _, _, game = self.windows_setup(task=None)
        self.assertEqual(self.run_windows_setup(game), (0, ''))
        self.assertFalse(setup.pair_page.create_shortcut.call_args.kwargs['repair'])

    def test_running_the_same_version_again_leaves_one_helper(self):
        windows, exe, game = self.windows_setup(upgrade=False)
        old = windows.add_helper(exe)
        self.assertEqual(self.run_windows_setup(game), (0, ''))
        self.assertEqual(windows.alive(*old), [])
        self.assertEqual(len([p for p in windows.processes.values() if p.alive and p.path == str(exe)]), 2)

    def test_a_later_failure_starts_the_old_helper_again_and_keeps_its_settings(self):
        windows, exe, game = self.windows_setup()
        old = windows.add_helper(exe)
        config = exe.with_name(setup.CONFIG)
        config.write_text('{"cloud_token":"synthetic"}')
        with patch.object(setup, 'install_addon', side_effect=ValueError('synthetic')):
            status, errors = self.run_windows_setup(game)
        self.assertEqual(status, 1)
        self.assertIn('ValueError', errors)
        self.assertEqual(windows.alive(*old), [])
        self.assertEqual(exe.read_bytes(), b'old program')
        self.assertEqual((windows.log[-1], windows.task), ('/Run', 'running'))
        self.assertEqual(config.read_text(), '{"cloud_token":"synthetic"}')

    def test_a_helper_that_cannot_be_stopped_gives_steps_for_a_beginner(self):
        for language, words in (('en', ('still running', 'Ctrl+Shift+Esc', 'End task', 'Run ForeverLinkSetup.exe again')),
                                ('zh-CN', ('还在运行', '任务管理器', '结束任务', '重新运行 ForeverLinkSetup.exe'))):
            with self.subTest(language=language):
                windows, exe, game = self.windows_setup()
                old = windows.add_helper(exe, access='protected')
                status, errors = self.run_windows_setup(game, language=language)
                self.assertEqual(status, 1)
                for word in words:
                    self.assertIn(word, errors)
                self.assertNotIn('Error', errors)
                setup.ctypes.windll.user32.MessageBoxW.assert_not_called()
                self.assertEqual(windows.alive(*old), list(old))
                self.assertEqual((exe.read_bytes(), windows.log[-1]), (b'old program', '/Run'))
                self.doCleanups()
                self.setUp()

    def test_leftovers_of_an_elevated_setup_give_one_step(self):
        for language, words in (('en', ('Run as administrator', 'only once')), ('zh-CN', ('以管理员身份运行', '只需要做这一次'))):
            for failing, error in (('prepare_config', PermissionError('ForeverLink settings must be owned by the current user.')),
                                   ('install_task', launch_agent.InstallError('schtasks /Create failed with exit status 1'))):
                with self.subTest(language=language, failing=failing):
                    windows, exe, game = self.windows_setup()
                    with patch.object(setup, failing, side_effect=error), \
                            patch.object(setup, 'made_by_administrator', return_value=True):
                        status, errors = self.run_windows_setup(game, language=language)
                    self.assertEqual(status, 1)
                    for word in words:
                        self.assertIn(word, errors)
                    self.assertNotIn(str(self.root), errors)
                    self.doCleanups()
                    self.setUp()

    def test_a_file_locked_by_something_else_does_not_blame_the_helper(self):
        for language, unknown in (('en', 'cannot tell which one'), ('zh-CN', '无法判断是哪一个')):
            with self.subTest(language=language):
                windows, exe, game = self.windows_setup(task='stopped')
                windows.add(exe, access='none')  # Not ours to look into, for example another account's process.
                # An elevated runner makes this fixture for Administrators. A player's own file is what this is about.
                with patch.object(setup, 'windows_config_owned_by_user', return_value=True):
                    status, errors = self.run_windows_setup(game, language=language)
                self.assertEqual(status, 1)
                self.assertIn('ForeverLink.exe', errors)
                self.assertIn(unknown, errors)
                self.assertNotIn(setup.TEXT[language]['helper_running'][:20], errors)
                self.assertNotIn(str(self.root), errors)
                self.assertNotIn('(PermissionError)', errors)
                self.doCleanups()
                self.setUp()

    def test_pause_stops_the_helper_and_starts_it_again_after_a_failure(self):
        windows, exe, _ = self.windows_setup()
        old = windows.add_helper(exe)
        with setup.ExitStack() as recovery:
            setup.pause_existing_companion(recovery)
            self.assertEqual((windows.alive(*old), windows.task), ([], 'stopped'))
        self.assertEqual(windows.task, 'running')

    def test_uninstall_stops_the_helper_even_without_its_task(self):
        for task in ('running', None):
            with self.subTest(task=task):
                windows, exe, game = self.windows_setup(task=task)
                old = windows.add_helper(exe)
                self.assertEqual(self.run_windows_setup(game, uninstall=True), (0, ''))
                self.assertEqual((windows.alive(*old), windows.task), ([], None))
                self.doCleanups()
                self.setUp()

    def test_uninstall_preserves_task_when_stop_fails(self):
        windows, exe, game = self.windows_setup()
        windows.add_helper(exe, access='protected')
        status, errors = self.run_windows_setup(game, uninstall=True)
        self.assertEqual((status, windows.task), (1, 'stopped'))
        self.assertIn('Uninstall ForeverLink again.', errors)
        self.assertNotIn('ForeverLinkSetup.exe', errors)
        windows.end_status = 5
        with self.assertRaises(launch_agent.InstallError):
            setup.unlink_startup()
        self.assertNotIn('/Delete', windows.log)

    def test_uninstall_removes_its_shortcut_and_leaves_game_and_settings(self):
        game = self.make_game(self.root / 'World of Warcraft')
        config = self.root / 'forever.config.json'
        config.write_text(json.dumps(setup.config_defaults(game)), encoding='utf-8')
        desktop = self.root / 'Desktop'
        desktop.mkdir()
        target = desktop / 'ForeverLink Pairing.url'
        target.write_bytes(b'[InternetShortcut]\r\nURL=http://127.0.0.1:47615/\r\n')
        neighbor = desktop / 'Other link.url'
        neighbor.touch()
        statuses = [SimpleNamespace(returncode=status) for status in (0x8004130B, 0, 0, 2, 2)]
        with patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup, 'task_call', side_effect=statuses) as task, \
                patch.object(processes, 'end_program', return_value=False) as ended, \
                patch.object(setup.pair_page, 'desktop_folder', return_value=desktop):
            setup.unlink_startup()
            setup.unlink_startup()
        self.assertEqual(task.call_args_list, [call('/End', '/HRESULT', allowed=None),
                                                call('/Query', '/HRESULT', allowed=None), call('/Delete', '/F'),
                                                call('/End', '/HRESULT', allowed=None),
                                                call('/Query', '/HRESULT', allowed=None)])
        self.assertEqual(ended.call_count, 3)  # Once more after the task is gone.
        self.assertFalse(target.exists())
        self.assertTrue(neighbor.is_file())
        self.assertTrue(config.is_file())
        self.assertTrue(game.is_dir())



class ElevatedSetupTest(unittest.TestCase):
    """"Run as administrator" once left a helper folder that the helper itself could not open."""
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()

    def make_home(self, *, own):
        # A process of its own, because the default owner stays changed.
        home = self.root / ('player' if own else 'administrators')
        code = ('import sys, tempfile; from pathlib import Path; import processes\n'
                'home = Path(sys.argv[1])\n'
                'if sys.argv[2] == "own": processes.own_new_files(processes.windows_sid())\n'
                'home.mkdir(mode=0o700)\n'
                'with tempfile.TemporaryDirectory(dir=home) as staging:\n'
                '    staged = Path(staging) / "ForeverLink.exe"; staged.write_bytes(b"program"); staged.replace(home / staged.name)\n'
                '(home / "forever.config.json").write_text("{}")\n')
        env = {**os.environ, 'PYTHONPATH': str(Path(processes.__file__).parent)}
        subprocess.run([setup.sys.executable, '-c', code, str(home), 'own' if own else ''], check=True, env=env)
        return home, [home, home / 'ForeverLink.exe', home / 'forever.config.json']

    @unittest.skipUnless(os.name == 'nt', 'real Windows permissions')
    def test_player_can_use_what_an_elevated_setup_made(self):
        from tests.player_access import denied
        if not setup.ctypes.windll.shell32.IsUserAnAdmin():
            self.skipTest('needs an elevated runner')
        _, paths = self.make_home(own=True)
        self.assertEqual(denied(paths), [])
        home, paths = self.make_home(own=False)
        self.assertEqual(denied(paths), paths)  # What released versions did.
        setup.give_to_player(home, processes.windows_sid())
        self.assertEqual(denied(paths), [])
        self.assertEqual(setup.read_owned_config(home / 'forever.config.json'), {})

    def test_repair_never_follows_a_link(self):
        home, outside = self.root / 'home', self.root / 'outside'
        home.mkdir()
        outside.write_text('synthetic')
        os.link(outside, home / 'linked')
        with patch.object(processes, 'run') as run, patch.object(processes, 'windows_utility', side_effect=str):
            setup.give_to_player(home, 'S-1-5-21-1')
            run.assert_not_called()
            (home / 'linked').unlink()
            setup.give_to_player(home, 'S-1-5-21-1')
            self.assertEqual([call.args[0][2] for call in run.call_args_list], ['/grant', '/setowner'])
            run.reset_mock()
            setup.give_to_player(self.root / 'missing', 'S-1-5-21-1')
            run.assert_not_called()

    def test_elevated_task_stays_changeable_for_the_player(self):
        sid = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
        args = [str(self.root / 'ForeverLink.exe'), '--companion', '--config', str(self.root / 'forever.config.json')]
        fake = patch.object(processes, 'windows_utility', side_effect=str)
        fake.start()
        self.addCleanup(fake.stop)
        task = ET.fromstring(launch_agent.windows_task(args, Path('companion.log'), sid, elevated=True))
        self.assertIn(f'(A;;FA;;;{sid})', task.findtext('./{*}RegistrationInfo/{*}SecurityDescriptor'))
        plain = ET.fromstring(launch_agent.windows_task(args, Path('companion.log'), sid))
        self.assertIsNone(plain.find('./{*}RegistrationInfo/{*}SecurityDescriptor'))
        self.assertEqual(plain.findtext('./{*}RegistrationInfo/{*}Author'), 'ForeverLink')
        self.assertIn('ForeverLink', plain.findtext('./{*}RegistrationInfo/{*}Description'))


if __name__ == '__main__':
    unittest.main()
