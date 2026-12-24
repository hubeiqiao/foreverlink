"""The /flk copy window. Run: python3 -m unittest tests/test_copy.py (needs luajit)."""
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ADDON = ROOT / 'addon/ForeverLink'
LOCALES = ('enUS', 'zhCN', 'zhTW')
SCENARIOS = ('full', 'fresh', 'missing', 'restricted', 'secret', 'large', 'mac')
# Everything the fixtures plant that must never be shown.
PRIVATE = ('Testhero', 'Fixturerealm', 'Fixture Guild', 'Partymate', 'Linkedplayer', 'Unlistedplayer',
           'Lastmate', 'Raidmate', 'Farsurname', 'Mailfriend', 'Private subject', 'Crafterfriend', 'Player-1-0000FEED', 'HIDDENTEXT', '987654')


def lua(*args):
    out = subprocess.run(['luajit', *map(str, args)], capture_output=True)
    if out.returncode:
        raise AssertionError(out.stderr.decode('utf-8', 'replace'))
    return out.stdout.decode('utf-8')  # strict: a cut character fails here


def copied(locale, scenario='full', *args):
    return lua(ROOT / 'tests/copy_harness.lua', ADDON, locale, scenario, *args).removesuffix('\n')


def section(text, heading):
    return re.search(rf'^## {re.escape(heading)}[^\n]*\n(.*?)(?=\n\n)', text, re.M | re.S)[1]


@unittest.skipUnless(shutil.which('luajit'), 'luajit not installed')
class CopyTest(unittest.TestCase):
    def test_no_names_realm_guild_mail_or_hidden_values(self):
        for locale in LOCALES:
            for scenario in SCENARIOS:
                text = copied(locale, scenario)
                for value in PRIVATE:
                    with self.subTest(locale=locale, scenario=scenario, value=value):
                        self.assertNotIn(value.lower(), text.lower())

    def test_english_text(self):
        text = copied('enUS')
        self.assertTrue(text.startswith('This is a snapshot of my own WoW Forever character, taken 2026-12-04 16:00 '))
        self.assertTrue(text.endswith('Using the data above, please answer my question: '))
        self.assertIn('level 58, race Night Elf, class Hunter, faction Alliance', text)
        self.assertIn('Gold: 123g 45s 67c', text)
        gear = section(text, 'Equipped gear')
        self.assertIn('Chest: Thunder Chestplate, item level 60, enchanted, durability 80/100', gear)
        self.assertIn('Back: Swift Cloak, item level 60, no enchant', gear)
        self.assertIn('Ring 1: Ring of Guarding, item level 60\n', gear)
        self.assertIn('Ranged: Fine Hunting Bow, item level 60, enchant +7 Damage, durability 0/75', gear)
        self.assertIn('Resistances: holy 0, fire 45', section(text, 'Stats and resistances'))
        self.assertIn('points 10/0, 3 unspent', section(text, 'Talents'))
        self.assertEqual(section(text, 'Professions'), 'Alchemy 225/300 (+5), Enchanting 150/300, Fishing 1/300')
        self.assertEqual(section(text, 'Active quests').splitlines(), [
            '- [57] The Yeti Threat: Ice Yeti slain: 3/10',
            '- [58] Escort: 0/1; 1/1 (done); 0/1',
            '- [58] Quest 3: ready to turn in',
            '- [58] Quest 4: 0/2; 1/1 (done)'])
        self.assertEqual(section(text, 'Reputation'), 'Stormwind Honored 6000/12000, Argent Dawn Neutral 1200/3000')
        self.assertIn('## Known recipes Alchemy (captured 2026-12-04 16:00)\nRecipe 11, Recipe 12\n', text)
        self.assertIn('not captured for Enchanting. Open that profession window once.', text)
        self.assertNotIn('Recipe 13', text)
        self.assertNotRegex(text, '[\u4e00-\u9fff]')

    def test_chinese_text(self):
        for locale in ('zhCN', 'zhTW'):
            text = copied(locale)
            self.assertTrue(text.startswith('这是我自己的《魔兽世界：无限》（WoW Forever）角色快照，时间 2026-12-04 16:00，'))
            self.assertTrue(text.endswith('请根据上面的数据回答我的问题：'))
            self.assertIn('等级 58，种族 暗夜精灵，职业 猎人，阵营 联盟', text)
            self.assertIn('胸：雷霆胸甲，物品等级 60，已附魔，耐久 80/100', text)
            self.assertIn('背：迅捷披风，物品等级 60，没附魔', text)
            self.assertIn('- [57] 雪怪的威胁：已杀死冰爪雪怪：3/10', text)
            self.assertIn('没有记录：附魔。', text)

    def test_stacks_merge_in_bags_and_bank(self):
        text = copied('enUS')
        self.assertEqual(section(text, 'Bags'),
                         'Swift Cloak of the Monkey ×1, Healing Potion ×5, Runecloth ×27, Broken Tooth ×3')
        self.assertEqual(section(text, 'Bank (captured 2026-12-04 16:00)'), 'Arcane Crystal ×6, Runecloth ×40')

    def test_cash_on_delivery_items_are_not_the_players(self):
        self.assertEqual(section(copied('enUS'), 'Mailbox').splitlines(), [
            'Healing Potion ×6', 'gold to collect 5g 0s 0c', '1 cash on delivery, 3g 0s 0c to pay'])

    def test_uncaptured_data_says_how_to_capture_it(self):
        text = copied('enUS', 'fresh')
        self.assertEqual(section(text, 'Bank'), 'not captured. Open the bank once.')
        self.assertEqual(section(text, 'Mailbox'), 'not captured. Open a mailbox once.')
        self.assertEqual(section(text, 'Known recipes'),
                         'not captured for Alchemy, Enchanting. Open that profession window once.')
        text = copied('zhCN', 'fresh')
        self.assertEqual(section(text, '银行'), '没有记录。打开一次银行就有了。')

    def test_missing_refused_and_hidden_values_are_unknown_never_zero(self):
        for scenario in ('missing', 'restricted', 'secret'):
            with self.subTest(scenario=scenario):
                text = copied('enUS', scenario)
                self.assertIn('level unknown, race unknown, class unknown, faction unknown', text)
                self.assertIn('Location: unknown\nGold: unknown', text)
                self.assertNotIn('Empty slots', text)
                live = text.split('## Bank')[0].split('## Character')[1]
                self.assertNotRegex(live, r'(?<![\d×])0(?!\d)')
                for heading in ('Professions', 'Reputation'):
                    self.assertEqual(section(text, heading), 'unknown')
        self.assertIn('Runecloth ×?', copied('enUS', 'secret'))
        self.assertIn('some slots could not be read', copied('enUS', 'restricted'))

    def test_long_text_is_cut_from_the_least_useful_end(self):
        for locale, more, ask in (('enUS', r'(\d+) more not listed', 'question: '),
                                        ('zhCN', r'还有 (\d+) 项没列出', '问题：')):
            with self.subTest(locale=locale):
                text = copied(locale, 'large')
                self.assertLessEqual(len(text), 11800)
                self.assertGreater(len(text), 9000)
                self.assertTrue(text.endswith(ask))
                recipes = section(text, 'Known recipes Alchemy' if locale == 'enUS' else '已学配方 炼金术')
                shown = re.split('、|, ', recipes)
                self.assertEqual(len(shown) - 1 + int(re.search(more, recipes)[1]), 900)
                bags = section(text, 'Bags' if locale == 'enUS' else '背包')
                self.assertIn('1036 ×1', bags)  # the better items stay
        self.assertNotIn('1436 ×1', copied('enUS', 'large'))

    def test_mac_shows_the_mac_copy_key(self):
        copied('enUS', 'mac')  # the harness compares the hint with the guide's key
        self.assertIn('ForeverLinkGuideText().copy:match', (ROOT / 'tests/copy_harness.lua').read_text())

    def test_the_addon_download_contains_only_the_addon(self):
        # Site videos once made the player download 29 MB.
        ignored = set(re.findall(r'^  - "?([^"\n]+?)"?$', (ROOT / '.pkgmeta').read_text(), re.M))
        folders = {line.split('/')[0] for line in subprocess.check_output(
            ['git', 'ls-files'], cwd=ROOT, text=True).splitlines() if '/' in line}
        self.assertEqual({name for name in folders if name[0] != '.'} - ignored, {'addon'})

    def test_toc_loads_copy_after_the_main_file(self):
        toc = (ADDON / 'ForeverLink.toc').read_text().split()
        self.assertEqual(toc.index('Copy.lua'), toc.index('ForeverLink.lua') + 1)

    def test_offline_renderer_reads_saved_variables(self):
        with tempfile.TemporaryDirectory() as folder:
            saved = Path(folder) / 'ForeverLink.lua'
            live = copied('enUS', 'full', saved)
            text = lua(ROOT / 'tests/copy_render.lua', saved, saved, 'en')
            for heading in ('Stats and resistances', 'Professions', 'Reputation', 'Known recipes Alchemy'):
                self.assertEqual(section(text, heading), section(live, heading))
            self.assertIn('Arcane Crystal ×6', text)
            for value in ('Testhero', 'Fixturerealm', 'Fixture Guild', 'Mailfriend'):
                self.assertNotIn(value, text)


if __name__ == '__main__':
    unittest.main()
