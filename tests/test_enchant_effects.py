"""The old applied-ID fallback must not grow back into a recipe catalog."""
import json
from pathlib import Path
import unittest


class EnchantIdentityTests(unittest.TestCase):
    def test_legacy_data_only_identifies_applied_enchants(self):
        path = Path(__file__).resolve().parents[1] / 'data/enchant_effects.json'
        data = json.loads(path.read_text())
        self.assertEqual(set(data), {'spells'})
        for spell, row in data['spells'].items():
            self.assertTrue(spell.isdecimal() and int(spell) > 0)
            self.assertEqual(set(row), {'enchant', 'slot'})
            self.assertIsInstance(row['enchant'], int)
            self.assertGreater(row['enchant'], 0)
            self.assertIsInstance(row['slot'], str)
