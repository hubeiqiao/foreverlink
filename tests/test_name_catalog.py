"""Synthetic installed-addon files for the offline name catalog."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from name_catalog import read_names


class NameCatalogTests(unittest.TestCase):
    def test_questie_faction_enum_fills_missing_faction_names(self):
        with TemporaryDirectory() as tmp:
            addons = Path(tmp)
            path = addons / 'QuestieDB/src/corrections/enum/factions.lua'
            path.parent.mkdir(parents=True)
            path.write_text('constants.factionIDs = {\n  STORMPIKE_GUARD = 730,\n  BROTHERHOOD_OF_THE_HORSE = 2826,\n}\n',
                            encoding='utf-8')
            ids = read_names(addons)['factionIds']
            self.assertEqual(ids[730], 'Stormpike Guard')
            self.assertEqual(ids[2826], 'Brotherhood of the Horse')

    def test_reads_typed_english_names_and_only_unambiguous_aliases(self):
        with TemporaryDirectory() as tmp:
            addons = Path(tmp)

            def put(relative, text):
                path = addons / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding='utf-8')

            put('EnglishLinks/NameData.lua', '''ns.Names = {
    ["item"] = {
        [7] = "Test Item",
        [8] = "仍未翻译",
    },
    ["quest"] = {
        [7] = "Test Quest",
    },
    ["spell"] = {
        [7] = "Test Spell",
        [9] = "Test Talent",
    },
    ["profession"] = {
        [7] = "Test Profession",
    },
}''')
            put('DungeonsForeverClass/Core/Data/Data_TalentTrees.lua', '''    HUNTER = {
            { n = "试验天赋", max = 1, row = 1, col = 1, spid = 9 },
    },''')
            put('DungeonsForeverProf/Data/Locales/enUS.lua', '''  spell = {
    [7] = "Test Recipe",
  },
  profession = {
    ["test-profession"] = "Test Profession",
  },''')
            put('DungeonsForeverProf/Data/Locales/zhCN.lua', '''  spell = {
    [7] = "试验配方",
  },
  profession = {
    ["test-profession"] = "试验专业",
  },''')
            put('Questie/Localization/lookups/lookupZones.lua', '''l10n.zoneLookup = {
    [31] = "Test Zone",
}''')
            put('QuestieDB/support/Forever/Zones/uiMapIdToAreaId.lua', '''    [701] = 31,''')
            put('Questie/Localization/Translations/Zones/test.lua', '''    ["Test Zone"] = {
        ["zhCN"] = "试验地区",
    },
    ["Conflicting Name A"] = {
        ["zhCN"] = "重名区域",
    },
    ["Conflicting Name B"] = {
        ["zhCN"] = "重名区域",
    },''')
            put('DungeonsForever/Core/Data/Data_Dungeons.lua', '''{ id = "cave", name = "试验洞穴", nameEn = "Test Cave" },''')
            put('DungeonsForeverGear/Core/Data/enUS/Data_Gear.lua', '''ns.GearSrc = {
    [7] = "Test Boss|Test Cave",
    [8] = "未知来源",
}''')
            result = read_names(addons)
            self.assertEqual(result['items'], {7: 'Test Item'})
            self.assertEqual(result['quests'], {7: 'Test Quest'})
            self.assertEqual(result['spells'][7], 'Test Spell')
            self.assertEqual(result['classTalents']['HUNTER'], {'试验天赋': 9})
            self.assertEqual(result['recipes'], {7: 'Test Recipe'})
            self.assertEqual(result['recipeAliases'], {'试验配方': 'Test Recipe'})
            self.assertEqual(result['professions'], {'试验专业': 'Test Profession'})
            self.assertEqual(result['skills'], {7: 'Test Profession'})
            self.assertEqual(result['places'], {'试验地区': 'Test Zone', '试验洞穴': 'Test Cave'})
            self.assertEqual(result['maps'], {701: 'Test Zone'})
            self.assertEqual(result['gearSources'], {7: 'Test Boss|Test Cave'})
            self.assertIn('EnglishLinks', result['sources'])
