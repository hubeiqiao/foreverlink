import unittest

import snapshot


class SavedRecipeReagentsTest(unittest.TestCase):
    def test_unreadable_count_is_kept_as_unknown(self):
        # DungeonsForeverProf saves mats as {itemID, count}; a missing count must not drop the reagent.
        db = {'chars': {'g1': {'name': 'Fixture', 'class': 'HUNTER'}},
              'client': {'g1': {'recipeRosters': {'enchanting': {'ids': {13637: True}, 'observedAt': 5}},
                                'recipes': {13637: {'learned': True, 'mats': {1: {1: 11083, 2: 1}, 2: {1: 11134}}}}}}}
        names = {'spell': {}, 'item': {}, 'profession': {}}
        out = snapshot.saved_recipes(db, names, ('Fixture', 'HUNTER'))
        self.assertEqual(out['professions']['enchanting']['recipes'][0]['mats'], [[11083, 1], [11134, 0]])


if __name__ == '__main__':
    unittest.main()
