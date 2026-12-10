"""First-login guide in the addon. Run: python3 -m unittest tests/test_guide.py (needs luajit)."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GUIDE = ROOT / 'addon/ForeverLink/Guide.lua'


def run(locale, state):
    out = subprocess.run(['luajit', str(ROOT / 'tests/guide_harness.lua'), str(GUIDE), locale, state],
                         capture_output=True, text=True, check=True)
    return out.stdout


@unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
class GuideTest(unittest.TestCase):
    def test_new_player_starts_at_the_first_page_and_can_finish(self):
        out = run('zhCN', 'new')
        self.assertIn('shown=1 printed=0', out)
        self.assertIn('page=1', out)
        self.assertIn('done=true', out)

    def test_old_got_it_click_still_shows_the_new_guide_once(self):
        self.assertIn('shown=1', run('zhCN', 'oldseen'))

    def test_after_finishing_only_a_chat_line_remains_until_the_helper(self):
        out = run('zhCN', 'seen')
        self.assertIn('shown=0 printed=1', out)
        self.assertIn('wowforeverlink.com/go', out)
        self.assertIn('/flk guide', out)

    def test_with_the_helper_it_starts_at_connecting_the_ai(self):
        out = run('enUS', 'helper')
        self.assertIn('shown=1', out)
        self.assertIn('page=4', out)

    def test_nothing_once_helper_installed_and_guide_finished(self):
        self.assertIn('shown=0 printed=0', run('enUS', 'helperdone'))

    def test_mac_players_get_the_terminal_command_instead_of_the_exe(self):
        mac = run('zhCN', 'mac')
        self.assertIn('head2=第 1 步：打开「终端」', mac)
        self.assertIn('done=true', mac)
        self.assertIn('copy2=nil', mac)
        self.assertIn('Command+Tab', mac)
        self.assertNotIn('Alt+Tab', mac)
        self.assertNotIn('Ctrl+C', mac)
        self.assertIn('Alt+Tab', run('zhCN', 'new'))
        pc = run('zhCN', 'new')
        self.assertIn('copy2=wowforeverlink.com/go', pc)
        self.assertIn('curl -fsSL https://wowforeverlink.com/mac | bash', GUIDE.read_text())

    def test_reload_stays_quiet(self):
        self.assertIn('shown=0 printed=0', run('enUS', 'reload'))

    def test_reload_after_helper_install_continues_at_step_3(self):
        out = run('zhCN', 'helperreload')
        self.assertIn('shown=1', out)
        self.assertIn('page=4', out)

    def test_every_picture_the_guide_names_is_shipped(self):
        import re
        source = GUIDE.read_text()
        zh_tabs = source[source.index('zh = {'):source.index('en = {')]
        en_tabs = source[source.index('en = {'):]
        for lang, block in (('zh', zh_tabs), ('en', en_tabs)):
            for name in re.findall(r'id = "(\w+)"', block):
                art = ROOT / f'addon/ForeverLink/Media/{name}-{lang}.tga'
                self.assertTrue(art.is_file(), art)
                width, height = int.from_bytes(art.read_bytes()[12:14], 'little'), int.from_bytes(art.read_bytes()[14:16], 'little')
                self.assertEqual((width, height), (1024, 512), art)

    def test_toc_loads_helper_marker_before_guide(self):
        toc = (ROOT / 'addon/ForeverLink/ForeverLink.toc').read_text().split()
        self.assertLess(toc.index('Helper.lua'), toc.index('Guide.lua'))
        self.assertNotIn('installed', (ROOT / 'addon/ForeverLink/Helper.lua').read_text())


if __name__ == '__main__':
    unittest.main()


class HelperMarkTest(unittest.TestCase):
    def test_marks_once_and_restores_after_an_addon_update(self):
        import sys
        import tempfile
        sys.path.insert(0, str(ROOT / 'companion'))
        from helper_mark import MARK, mark_helper
        with tempfile.TemporaryDirectory() as tmp:
            game = Path(tmp)
            self.assertFalse(mark_helper(game))
            addon = game / 'Interface/AddOns/ForeverLink'
            addon.mkdir(parents=True)
            shipped = (ROOT / 'addon/ForeverLink/Helper.lua').read_text()
            (addon / 'Helper.lua').write_text(shipped)
            self.assertTrue(mark_helper(game))
            self.assertFalse(mark_helper(game))
            (addon / 'Helper.lua').write_text(shipped)
            self.assertTrue(mark_helper(game))
            self.assertEqual((addon / 'Helper.lua').read_text(), MARK)
