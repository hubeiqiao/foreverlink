"""Synthetic installer transitions and native updater boundaries."""
import base64
import os
from pathlib import Path
import plistlib
import tempfile
import unittest
from unittest.mock import Mock, patch

from installer import foreverlink_setup as setup


class Updates(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ))  # Setup changes its own environment.
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.enterContext(patch.object(Path, 'home', return_value=self.root))
        self.enterContext(patch.object(setup.launch_agent, 'SHARED_APPS', self.root / 'Shared'))

    def test_source_and_missing_keys_never_start(self):
        import updater
        with patch.object(updater.subprocess, 'Popen') as start:
            self.assertFalse(updater.available())
            self.assertFalse(updater.start())
            with patch.object(updater.sys, 'frozen', True, create=True), patch.object(updater.sys, '_MEIPASS', str(self.root), create=True):
                self.assertFalse(updater.available())
                self.assertFalse(updater.start())
            start.assert_not_called()

    def test_windows_requires_a_key_and_only_requests_interactive_checks(self):
        import updater
        api = Mock()
        api.win_sparkle_get_automatic_check_for_updates.return_value = 0
        api.win_sparkle_set_eddsa_public_key.return_value = 0
        with self.assertRaises(ValueError):
            updater.configure_windows(api, b'bad', '1.0.0')
        api.win_sparkle_init.assert_not_called()
        api.win_sparkle_set_eddsa_public_key.return_value = 1
        updater.configure_windows(api, base64.b64encode(bytes(range(32))), '1.0.0')
        api.win_sparkle_set_automatic_check_for_updates.assert_called_once_with(0)
        api.win_sparkle_check_update_with_ui.assert_called_once_with()
        api.win_sparkle_check_update_with_ui_and_install.assert_not_called()
        api.win_sparkle_set_appcast_url.assert_called_once_with(b'https://wowforeverlink.com/updates/windows/1.0.0.xml')

    @unittest.skipIf(setup.os.name == 'nt', 'Mac Finder launcher')
    def test_mac_app_back_to_script(self):
        desktop = self.root / 'Desktop'
        desktop.mkdir()
        config = self.root / 'settings'
        bundle = self.root / 'Applications/ForeverLink.app'
        bundle.mkdir(parents=True)
        link = setup.pair_page.create_shortcut(config, 'darwin', desktop, executable=bundle)
        self.assertTrue(link.is_symlink())
        result = setup.pair_page.create_shortcut(config, 'darwin', desktop, executable=self.root / 'ForeverLink')
        self.assertEqual(result, link)
        self.assertFalse(link.is_symlink())
        self.assertIn('--pair-page', (link / 'Contents/MacOS/ForeverLink').read_text())
        self.assertTrue(bundle.is_dir())

    def test_deleted_or_renamed_shortcut_is_not_recreated_and_blank_legacy_is_safe(self):
        for state in ['deleted', 'renamed', 'blank']:
            with self.subTest(state=state), patch.object(setup.pair_page, 'windows_shortcut',
                    side_effect=lambda path, args: path.write_bytes(b'fixture')):
                desktop = self.root / state
                desktop.mkdir()
                config = desktop / 'settings'
                link = setup.pair_page.create_shortcut(config, 'win32', desktop, executable=self.root / 'ForeverLink.exe')
                if state == 'renamed':
                    link.rename(desktop / 'Custom.lnk')
                else:
                    link.unlink()
                if state == 'blank':
                    (desktop / 'ForeverLink Pairing.lnk').touch()
                setup.pair_page.create_shortcut(config, 'win32', desktop, executable=self.root / 'ForeverLink.exe')
                self.assertEqual(link.exists(), state == 'blank')
                if state == 'renamed':
                    self.assertEqual((desktop / 'Custom.lnk').read_bytes(), b'fixture')

    def test_build_pins_verified_archives_and_rejects_corruption(self):
        from installer import update_dependencies as deps
        for platform in ['darwin', 'win32']:
            with self.assertRaises(ValueError):
                deps.verified(platform, b'corrupt archive')

    def test_click_uses_the_visible_installer_and_mac_relaunch_restarts_only_the_service(self):
        with patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup, 'wow_running', return_value=False), patch.object(setup, 'run_window', return_value=0) as window:
            self.assertEqual(setup.main(['--update']), 0)
            window.assert_called_once()
        home = self.root / 'state'
        (home / 'data').mkdir(parents=True)
        (home / 'data/helper-release.json').write_text('{"version":"0.0.1"}')
        with patch.object(setup, 'permanent_home', return_value=home), patch.object(setup, 'install_task') as task, \
                patch.object(setup, 'install_addon') as addon, patch.object(setup, 'copy_payload') as payload:
            setup.finish_app_update()
            task.assert_called_once_with(home / setup.CONFIG, None)
            payload.assert_called_once()
            addon.assert_not_called()

    @unittest.skipIf(setup.os.name == 'nt', 'Mac app bundle')
    def test_mac_updates_work_from_both_places_and_nowhere_else(self):
        import updater
        for folder, expected in (('Shared', True), ('Applications', True), ('Volume', False)):
            app = self.root / folder / 'ForeverLink.app'
            driver = app / 'Contents/MacOS/ForeverLinkUpdate'
            driver.parent.mkdir(parents=True)
            driver.touch()
            (app / 'Contents/Info.plist').write_bytes(plistlib.dumps({'SUPublicEDKey': base64.b64encode(bytes(32)).decode()}))
            with self.subTest(folder), patch.object(updater.sys, 'frozen', True, create=True), \
                    patch.object(updater.sys, 'platform', 'darwin'), patch.object(updater.platform, 'mac_ver', return_value=('15.0', (), '')), \
                    patch.object(updater.sys, 'executable', str(driver.with_name('ForeverLink'))), \
                    patch.object(updater.processes, 'run') as run:
                self.assertEqual(updater.available(), expected)
                self.assertEqual(run.called, expected)

    def test_running_game_blocks_click_before_any_install(self):
        with patch.object(setup, 'FROZEN', True), patch.object(setup.sys, 'platform', 'win32'), \
                patch.object(setup, 'wow_running', return_value=True), patch.object(setup, 'run_window') as window, \
                patch.object(setup.ctypes, 'windll', create=True) as lib:
            setup.main(['--update'])
            window.assert_not_called()
            lib.user32.MessageBoxW.assert_called_once()

    def test_installed_windows_build_rejects_partial_setup_and_start_failures(self):
        import updater
        folder = self.root / 'native-update'
        folder.mkdir()
        program = self.root / 'ForeverLink.exe'
        with patch.object(updater.sys, 'frozen', True, create=True), \
                patch.object(updater.sys, '_MEIPASS', str(self.root), create=True), \
                patch.object(updater.sys, 'platform', 'win32'), patch.object(updater.sys, 'executable', str(program)), \
                patch.object(updater.launch_agent, 'windows_home', return_value=self.root), \
                patch.object(updater, '_start_windows', side_effect=OSError) as start:
            (folder / 'WinSparkle.dll').touch()
            self.assertFalse(updater.available())
            (folder / 'public.key').write_bytes(base64.b64encode(bytes(range(32))))
            self.assertTrue(updater.available())
            start.assert_not_called()
            self.assertFalse(updater.start())
            start.assert_called_once()
            with patch.object(updater.sys, 'executable', str(self.root / 'Downloads/ForeverLink.exe')):
                self.assertFalse(updater.available())

    def test_failed_windows_registry_write_cannot_enable_background_checks(self):
        import updater
        api = Mock()
        api.win_sparkle_set_eddsa_public_key.return_value = 1
        api.win_sparkle_get_automatic_check_for_updates.return_value = 1
        with self.assertRaises(ValueError):
            updater.configure_windows(api, base64.b64encode(bytes(range(32))), '1.0.0')
        api.win_sparkle_init.assert_not_called()
