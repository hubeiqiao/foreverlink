"""Synthetic recipe data and Wowhead pages for tools/build_enchant_effects.py."""
import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

_PATH = Path(__file__).resolve().parents[1] / 'tools/build_enchant_effects.py'
_SPEC = importlib.util.spec_from_file_location('build_enchant_effects', _PATH)
effects = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(effects)

RECIPES = '''ns.Data._recipeLoaders["enchanting"] = function()
  return {
    recipes = {
      [13419] = {
        enchantSlot = "cloak",
        learnedAt = 110,
        reagents = {
          { count = 1, itemID = 10998 },
        },
        spellID = 13419,
        stats = { enchant_id = 247 },
      },
      [13882] = {
        enchantSlot = "cloak",
        learnedAt = 225,
        reagents = {
          { count = 1, itemID = 11174 },
        },
        spellID = 13882,
        stats = { enchant_id = 849 },
      },
      [13637] = {
        enchantSlot = "boots",
        spellID = 13637,
        stats = { enchant_id = 8204 },
      },
      [13941] = {
        enchantSlot = "chest",
        spellID = 13941,
        stats = { enchant_id = 928 },
      },
      [90001] = {
        enchantSlot = "bracer",
        spellID = 90001,
        stats = { enchant_id = 90001 },
      },
      [90002] = {
        enchantSlot = "bracer",
        spellID = 90002,
        stats = { enchant_id = 90002 },
      },
    },
  }
end
'''

PAGES = {
    '13419': {'title': 'Enchant Cloak - Minor Agility - Spell - WoW Forever', 'desc': 'Permanently enchant a cloak to grant +3 Agility.',
              'effects': ['Enchant Item: Agility +3 (247)']},
    '13882': {'title': 'Enchant Cloak - Lesser Agility - Spell - WoW Forever', 'desc': '', 'effects': ['Enchant Item: Agility +3 (849)']},
    '13637': {'title': 'Enchant Boots - Lesser Agility - Spell - WoW Forever', 'desc': 'Permanently enchant boots to give +4 Agility.',
              'effects': ['Enchant Item: Agility +4 (8204)']},
    '90001': {'title': 'Fixture - Spell - WoW Forever', 'desc': 'Permanently enchant bracers to give +9 Strength.',
              'effects': ['Enchant Item: Strength +5 (90001)']},
}


class EnchantEffectTests(unittest.TestCase):
    def build(self):
        with TemporaryDirectory() as tmp:
            addons = Path(tmp)
            for relative, content in [('DungeonsForeverProf/Data/Recipes/enchanting.lua', RECIPES),
                                      ('DungeonsForeverProf/Data/Locales/enUS.lua', '  spell = {\n    [13419] = "Enchant Cloak - Minor Agility",\n  },\n')]:
                path = addons / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding='utf-8')
            return effects.build(addons, PAGES)

    def test_parse_effect_handles_both_label_orders_and_multi_stat(self):
        self.assertEqual(effects.parse_effect('Agility +1'), ({'stat': 'agility', 'amount': 1}, '+1 Agility'))
        self.assertEqual(effects.parse_effect('+10 Fire Resistance'), ({'stat': 'fire_resistance', 'amount': 10}, '+10 Fire Resistance'))
        self.assertEqual(effects.parse_effect('Attack Power +8, Armor +32'),
                         ([{'stat': 'attack_power', 'amount': 8}, {'stat': 'armor', 'amount': 32}], '+8 Attack Power, +32 Armor'))
        self.assertEqual(effects.parse_effect('Crusader'), (None, None))

    def test_amounts_come_from_sources_not_names(self):
        data = self.build()
        rows = data['enchants']
        # 13882 Lesser Agility is +3 (Wowhead and the game tooltip agree); 13637 Lesser Agility on boots is +4.
        self.assertEqual((rows['849']['effect'], rows['849']['text'], rows['849']['verified']), ({'stat': 'agility', 'amount': 3}, '+3 Agility', True))
        self.assertEqual(rows['849']['source'], 'Wowhead WoW Forever; game tooltip')
        self.assertEqual(rows['8204']['effect'], {'stat': 'agility', 'amount': 4})
        # 13941 has no Wowhead page here; the game tooltip names +3 All Stats.
        self.assertEqual((rows['928']['text'], rows['928']['source']), ('+3 All Stats', 'game tooltip'))
        # 13419 is disputed (Wowhead +3, in-game record +1): never verified.
        self.assertEqual((rows['247']['effect'], rows['247']['verified']), (None, False))
        self.assertIn('+1 Agility', rows['247']['note'])
        # A description that contradicts the effect, and an enchant with no source, stay unknown.
        self.assertEqual((rows['90001']['effect'], rows['90001']['verified']), (None, False))
        self.assertEqual((rows['90002']['effect'], rows['90002']['verified']), (None, False))
        spells = data['spells']
        self.assertEqual(spells['13419'], {'enchant': 247, 'slot': 'cloak', 'profession': 'enchanting', 'learnedAt': 110,
                                           'reagents': [[10998, 1]], 'name': 'Enchant Cloak - Minor Agility'})
        self.assertEqual(spells['13882']['reagents'], [[11174, 1]])
        self.assertEqual(spells['13882']['name'], 'Enchant Cloak - Lesser Agility')

    def test_wowhead_value_that_disagrees_with_the_game_is_dropped(self):
        pages = {**PAGES, '13941': {'title': 'Enchant Chest - Stats', 'desc': '', 'effects': ['Enchant Item: All Stats +4 (928)']}}
        with TemporaryDirectory() as tmp:
            addons = Path(tmp)
            path = addons / 'DungeonsForeverProf/Data/Recipes/enchanting.lua'
            path.parent.mkdir(parents=True)
            path.write_text(RECIPES, encoding='utf-8')
            row = effects.build(addons, pages)['enchants']['928']
        self.assertEqual((row['effect'], row['verified']), (None, False))
        self.assertIn('附魔：所有属性 +3', row['note'])


if __name__ == '__main__':
    unittest.main()
