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
    def test_new_player_sees_the_panel_once_per_login(self):
        out = run('zhCN', 'new')
        self.assertIn('shown=1 printed=0', out)

    def test_after_got_it_only_a_chat_line_remains(self):
        out = run('zhCN', 'seen')
        self.assertIn('shown=0 printed=1', out)
        self.assertIn('wowforeverlink.com/go', out)
        self.assertIn('/flk guide', out)

    def test_nothing_once_the_helper_is_installed(self):
        self.assertIn('shown=0 printed=0', run('enUS', 'helper'))

    def test_reload_stays_quiet(self):
        self.assertIn('shown=0 printed=0', run('enUS', 'reload'))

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
