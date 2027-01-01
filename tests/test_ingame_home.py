"""Synthetic game install, local release tags and the same Lua stubs as the guide suite."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import unittest

from helper_mark import MARK, mark_helper, mark_stamp
from live import COMPANION_VERSION
from tests.test_guide import GUIDE, ROOT, run


class HomeTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.game = Path(temp.name)
        self.marker = self.game / 'Interface/AddOns/ForeverLink/Helper.lua'
        self.marker.parent.mkdir(parents=True)
        self.cache = self.game / 'latest-versions.json'

    def test_marker_only_accepts_bounded_numeric_versions_from_a_recent_summary(self):
        now = int(time.time())
        self.assertIn(f'helper = "{COMPANION_VERSION}"', MARK)
        mark_helper(self.game, self.game)
        self.assertEqual(self.marker.read_text(), MARK)
        for bad in ('null', '{', '[]', '{"helper":4}', json.dumps({'at': now, 'helper': '1.2.3"'}),
                    json.dumps({'at': now, 'addon': '1.2.3456789'}), json.dumps({'at': now, 'helper': True}),
                    json.dumps({'at': now + 3600, 'addon': '1.2.3'}),
                    json.dumps({'at': now - 86400 * 8, 'helper': '1.2.3'})):
            self.cache.write_text(bad)
            mark_helper(self.game, self.game)
            self.assertEqual(self.marker.read_text(), MARK)
        self.cache.write_text(json.dumps({'at': now, 'helper': '1.2.3', 'addon': '4.5.6'}))
        self.assertTrue(mark_helper(self.game, self.game))
        self.assertIn('latestHelper = "1.2.3"', self.marker.read_text())
        self.assertIn('latestAddon = "4.5.6"', self.marker.read_text())
        if os.name == 'posix':
            self.assertFalse(mark_helper(self.game, self.game))
        self.cache.write_text(json.dumps({'at': now, 'addon': '4.5.7'}))
        mark_helper(self.game, self.game)
        self.assertNotIn('latestHelper', self.marker.read_text())
        self.assertIn('latestAddon = "4.5.7"', self.marker.read_text())

    @unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
    def test_released_writer_and_reader_in_both_directions(self):
        def tagged(tag, path):
            return subprocess.check_output(['git', 'show', tag + ':' + path], cwd=ROOT)
        old = {}
        exec(compile(tagged('v0.4.81', 'companion/helper_mark.py'), 'released_writer', 'exec'), old)
        old['mark_helper'](self.game)
        legacy = self.game / 'Guide.lua'
        legacy.write_bytes(tagged('v0.4.83', 'addon/ForeverLink/Guide.lua'))
        for guide, state in ((GUIDE, 'oldmarker'), (legacy, 'oldguide')):
            if state == 'oldguide':
                self.cache.write_text(json.dumps({'at': int(time.time()), 'addon': '1.2.3', 'helper': '1.2.4'}))
                mark_helper(self.game, self.game)
            for locale in ('enUS', 'zhCN'):
                subprocess.run(['luajit', 'tests/guide_harness.lua', guide, locale, state, str(self.marker)],
                               cwd=ROOT, check=True)

    def test_an_addon_update_changes_the_marker_stamp(self):
        self.assertIsNone(mark_stamp(self.game))
        mark_helper(self.game)
        stamp = mark_stamp(self.game)
        self.assertEqual(mark_stamp(self.game), stamp)
        shutil.copy(ROOT / 'addon/ForeverLink/Helper.lua', self.marker)
        self.assertNotEqual(mark_stamp(self.game), stamp)

    @unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
    def test_status_and_reminders(self):
        for locale in ('enUS', 'zhCN'):
            for state in ('status', 'updates', 'addononly', 'helperonly', 'missing', 'addonupdated', 'legacy',
                          'disabled', 'instance', 'combat', 'equal', 'delayed'):
                with self.subTest(locale=locale, state=state):
                    self.assertIn('verified', run(locale, state, 'status'))

    @unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
    def test_current_installer_and_pairing_paths(self):
        for locale, connect, install in [('enUS', 'Connect another AI', 'Open ForeverLink'),
                                         ('zhCN', '连接其他 AI', '打开 ForeverLink')]:
            for state in ('mac', 'new'):
                with self.subTest(locale=locale, state=state):
                    out = run(locale, state)
                    self.assertIn(connect, out)
                    self.assertIn(install, out)
                    self.assertIn('wowforeverlink.com/go', out)
                    if state == 'mac':
                        self.assertIn('fallback= curl -fsSL https://wowforeverlink.com/mac | bash', out)

    def test_native_art_is_power_of_two_and_bottom_up(self):
        for name in ('computer', 'home', *(f'{art}-{lang}' for lang in ('en', 'zh')
                                           for art in ('terminal', 'command', 'mac1', 'mac2', 'install', 'consent', 'approve', 'trouble'))):
            header = (GUIDE.parent / 'Media' / f'{name}.tga').read_bytes()[:18]
            self.assertEqual(header[2], 10, name)
            for offset in (12, 14):
                size = int.from_bytes(header[offset:offset + 2], 'little')
                self.assertIn(size, (128, 256, 512, 1024), name)
            self.assertEqual(header[17] & 32, 0, name)

    def test_shortcuts_and_conditional_pairing_in_player_instructions(self):
        for lang, files in (
            ('en', ['README.md', 'docs/CHATGPT.md', 'docs/SETUP_PROMPT.md', 'docs/DATA.md',
                    'cloud/support.html', 'integrations/plugin/skills/getting-started/SKILL.md',
                    '.agents/skills/foreverlink/SKILL.md']),
            ('zh', ['README.zh-CN.md', 'docs/CHATGPT.zh-CN.md', 'cloud/support-zh.html']),
        ):
            for path in files:
                with self.subTest(path=path):
                    source = (ROOT / path).read_text()
                    line = next((s for s in source.splitlines() if 'ForeverLink Pairing' in s and
                                 ('Get pairing code' in s or '获取配对码' in s)), '')
                    self.assertRegex(line, r'ForeverLink.{1,35}ForeverLink Pairing')
                    self.assertIn('Connect another AI' if lang == 'en' else '连接其他 AI', line)
