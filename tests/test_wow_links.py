"""Synthetic sync folders. Never inspect an installed game."""
from contextlib import nullcontext, redirect_stderr, redirect_stdout
from io import StringIO
import os
from pathlib import Path, PureWindowsPath
import tempfile
import unittest
from unittest.mock import Mock, patch

import pair_page
import sync
import wow_paths

from installer import foreverlink_setup as setup
from forever_config import Config, discover
from helper_mark import MARK, mark_helper
from snapshot import read_saved, snapshot


class SyncFolders(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name).resolve()
        self.game = self.root / '_forever_'
        (self.game / 'Interface').mkdir(parents=True)
        self.addons = self.game / 'Interface/AddOns'
        self.account = self.game / 'WTF/Account/Fixture'
        self.saved = self.account / 'SavedVariables'
        self.config = Config(self.game, self.root / 'state', account='Fixture', cloud=True)
        self.source = self.root / 'bundle'
        self.source.mkdir()
        (self.source / 'ForeverLink.toc').write_text('## Version: 2.0.0\n')

    def link(self, path, target):
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            path.symlink_to(target, target_is_directory=True)
        except OSError:
            self.skipTest('Directory symlinks unavailable')

    def test_windows_crlf_manifests_work_for_bundled_and_installed_versions(self):
        toc = 'ForeverLink.toc'
        (self.source / toc).write_bytes(b'## Title: ForeverLink\r\n## Version: 2.0.0\r\n')
        previous = self.addons / 'ForeverLink'
        previous.mkdir(parents=True)
        (previous / toc).write_bytes(b'## Version: 1.0.0\r\n')
        with patch('wow_paths.windows_owned', side_effect=AssertionError('ordinary folder owner check')):
            self.assertTrue(setup.install_addon(self.source, self.game))
            self.assertEqual((previous / toc).read_bytes(), (self.source / toc).read_bytes())

    def test_source_helper_diagnoses_the_failed_operation_without_logging_private_paths(self):
        self.addons.mkdir()
        with patch.object(setup, 'check_game_folders',
                          side_effect=PermissionError(13, 'Permission denied', str(self.root / 'Private'))), \
                redirect_stderr(StringIO()) as errors:
            self.assertEqual(setup.main(['--game', str(self.game), '--check-game-folders']), 1)
        self.assertIn('folder check', errors.getvalue())
        self.assertIn('PermissionError', errors.getvalue())
        self.assertIn('13', errors.getvalue())
        self.assertNotIn(str(self.root), errors.getvalue())

    def test_linked_addons_install_upgrade_and_marker(self):
        real = self.root / 'Sync'
        real.mkdir()
        self.link(self.addons, real)
        self.assertTrue(setup.install_addon(self.source, self.game))
        toc = real / 'ForeverLink/ForeverLink.toc'
        toc.write_text('## Version: 1.0.0\n')
        self.assertTrue(setup.install_addon(self.source, self.game))
        self.assertIn('2.0.0', toc.read_text())
        backup, = (real / '.ForeverLink Backups').iterdir()
        self.assertIn('1.0.0', (backup / 'ForeverLink.toc').read_text())
        self.assertTrue(mark_helper(self.game))
        self.assertEqual((real / 'ForeverLink/Helper.lua').read_text(), MARK)
        self.assertTrue(self.addons.is_symlink())

    def test_nested_links_preserve_account_and_character_identity(self):
        folder = self.account / 'Realm/Oak/SavedVariables'
        folder.mkdir(parents=True)
        (folder / 'ForeverLink.lua').write_text('ForeverLinkCharDB = {}')
        self.saved.mkdir()
        save = self.saved / 'BagBrother.lua'
        save.write_text('BrotherBags = { Realm = { Oak = { level = 21 } } }')
        before = discover(self.config)
        for i, path in enumerate((self.game / 'WTF', self.account.parent, self.account, self.saved, folder)):
            real = self.root / f'Sync{i}'
            path.rename(real)
            self.link(path, real)
            with self.subTest(folder=i):
                self.assertIn('BrotherBags', read_saved(save))
                player = discover(self.config, foreverlink_only=True)
                self.assertEqual((player.name, player.id, player.saved), ('Oak', before.id, self.saved))

    def test_snapshot_pins_one_save_directory_across_synced_files(self):
        first, other = self.root / 'First', self.root / 'Other'
        for folder in first, other:
            folder.mkdir()
            (folder / 'BagBrother.lua').write_text('BrotherBags = { Realm = { Oak = { level = 21 } } }')
        (other / 'ForeverLink.lua').write_text('Incomplete = {')
        self.link(self.saved, first)
        player = discover(self.config)
        original = wow_paths.Directory.read

        def switch(directory, name, section):
            if name == 'BagBrother.lua':
                self.saved.unlink()
                self.link(self.saved, other)
            return original(directory, name, section)

        with patch.object(wow_paths.Directory, 'read', switch):
            self.assertEqual(snapshot(self.config, player)['characters'][0]['level'], 21)

    def test_broken_or_looping_links_explain_how_to_repair_setup(self):
        self.addons.mkdir()
        wtf = self.game / 'WTF'
        self.link(wtf, wtf)
        with self.assertRaisesRegex(PermissionError, 'WTF.*local folder'):
            discover(self.config)
        with redirect_stdout(StringIO()), redirect_stderr(StringIO()) as errors:
            self.assertEqual(setup.run_setup(str(self.game), True, False, setup.TEXT['en']), 1)
        self.assertRegex(errors.getvalue(), 'WTF.*local folder')
        self.assertNotIn(str(self.root), errors.getvalue())

    def test_installer_keeps_using_the_checked_target_if_link_changes(self):
        first, other = self.root / 'First', self.root / 'Other'
        first.mkdir()
        other.mkdir()
        self.link(self.addons, first)
        copy = setup.copy_addon

        def switch(source, staging):
            self.addons.unlink()
            self.link(self.addons, other)
            copy(source, staging)

        with patch.object(setup, 'copy_addon', side_effect=switch):
            self.assertTrue(setup.install_addon(self.source, self.game))
        self.assertTrue((first / 'ForeverLink/ForeverLink.toc').is_file())
        self.assertEqual(list(other.iterdir()), [])

    def test_linked_individual_files_and_addon_directory_are_never_followed(self):
        self.saved.mkdir(parents=True)
        source = self.root / 'original'
        source.write_text('ForeverLinkDB = {}')
        save = self.saved / 'ForeverLink.lua'
        try:
            save.symlink_to(source)
        except OSError:
            self.skipTest('File symlinks unavailable')
        with self.assertRaisesRegex(PermissionError, 'SavedVariables'):
            read_saved(save)
        addon = self.addons / 'ForeverLink'
        self.link(addon, self.source)
        with self.assertRaisesRegex(PermissionError, 'ForeverLink'):
            setup.install_addon(self.source, self.game)
        with self.assertRaisesRegex(PermissionError, 'ForeverLink'):
            mark_helper(self.game)
        self.assertFalse((self.source / 'Helper.lua').exists())

    def test_foreign_or_nonlocal_target_fails_closed_in_setup_and_log(self):
        real = self.root / 'PrivateTarget'
        real.mkdir()
        self.link(self.addons, real)
        self.link(self.saved, real)
        check = 'wow_paths.windows_owned' if os.name == 'nt' else 'wow_paths.posix_location'
        with patch(check, return_value=False):
            with self.assertRaisesRegex(PermissionError, 'AddOns.*local folder'):
                setup.install_addon(self.source, self.game)
            with self.assertRaisesRegex(PermissionError, 'AddOns.*local folder'):
                mark_helper(self.game)
            with self.assertRaisesRegex(PermissionError, 'SavedVariables.*local folder') as error:
                discover(self.config)
            self.assertEqual(sync.http_detail(error.exception), str(error.exception))
            self.assertIn('local folder', pair_page.failure_message(pair_page.TEXT['en'], error.exception))
            self.assertIn('本地文件夹', pair_page.failure_message(pair_page.TEXT['zh'], error.exception))
            with redirect_stdout(StringIO()), redirect_stderr(StringIO()) as output:
                self.assertEqual(setup.run_setup(str(self.game), True, False, setup.TEXT['en']), 1)
            self.assertIn('SavedVariables', output.getvalue())
            self.assertNotIn('PrivateTarget', output.getvalue())
            self.assertEqual(list(real.iterdir()), [])

    @unittest.skipIf(os.name == 'nt', 'POSIX ownership')
    def test_rejects_other_uid_and_nonlocal_mac_volume(self):
        self.link(self.addons, self.root / 'sync')
        (self.root / 'sync').mkdir()
        with patch('wow_paths.os.getuid', return_value=os.getuid() + 1):
            with self.assertRaisesRegex(PermissionError, 'AddOns'):
                setup.install_addon(self.source, self.game)
        with patch('wow_paths.sys.platform', 'darwin'), patch('wow_paths.mac_local', return_value=False):
            with self.assertRaisesRegex(PermissionError, 'AddOns'):
                setup.install_addon(self.source, self.game)

    def test_windows_locations_and_drive_types(self):
        home = PureWindowsPath('C:/Users/Fixture')
        for raw, local in ((r'\\?\D:\Sync', True), (r'\\?\UNC\server\share', False),
                           (r'\\server\share', False), (r'..\Sync', True)):
            target = wow_paths.windows_link_target(home, raw)
            self.assertEqual(wow_paths.local_drive(target, lambda root: 3), local)
        for path, drive, allowed in (
                ('D:/Sync/AddOns', 3, True), ('C:/Users/Fixture/Sync', 3, True), ('E:/Sync', 2, True),
                ('D:/Sync', 0, False), ('Z:/Sync', 4, False), ('//server/share/Sync', 3, False),
                ('C:/Users/Other/Sync', 3, False), ('C:/WINDOWS/System32', 3, False),
                ('D:/CustomOS/etc', 3, False), ('C:/Program Files/World of Warcraft/AddOns', 3, True),
                ('C:/Program Files', 3, False), ('C:/Program Files (x86)', 3, False),
                ('C:/ProgramData/Sync', 3, True), ('C:/ProgramData', 3, False), ('C:/', 3, False)):
            with self.subTest(path=path):
                with nullcontext() if allowed else self.assertRaises(PermissionError):
                    wow_paths.check_windows_location(PureWindowsPath(path), home,
                                                    {'SystemRoot': 'D:/CustomOS'}, lambda root: drive)

    def test_windows_handle_must_be_an_owned_directory_without_reparse_attributes(self):
        kernel = Mock()
        kernel.CreateFileW.return_value = 77
        with patch('ctypes.WinDLL', create=True, return_value=kernel), patch('wow_paths.windows_owned') as owned:
            for owner, flags, allowed in ((True, 16, True), (False, 16, False),
                                          (True, 16 | 1024, False), (True, 0, False)):
                def attributes(handle, kind, buffer, size):
                    buffer._obj[0] = flags
                    return 1

                kernel.GetFileInformationByHandleEx.side_effect = attributes
                owned.return_value = owner
                with self.subTest(owner=owner, flags=flags):
                    with nullcontext() if allowed else self.assertRaises(PermissionError):
                        with wow_paths.windows_folder(self.root, owned=True):
                            owned.assert_called_with(77, allow_admin=True)
                kernel.CloseHandle.assert_called_with(77)
        self.assertEqual(kernel.CreateFileW.call_args.args[1] & 0x20000, 0x20000)
        self.assertFalse(kernel.CreateFileW.call_args.args[2] & 4)  # no delete sharing
