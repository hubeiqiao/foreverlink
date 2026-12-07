import unittest

import snapshot


class AuctionHouseTest(unittest.TestCase):
    def test_auctionator_history_import(self):
        self.assertEqual(snapshot.auctionator_history({b'2519': 99, 2520: 80}, {'2520': 4, 2521: 8}, 20782),
                         [[20781, 99, None, None], [20782, 80, None, 4]])
        # An empty Lua table decodes as a list; Auctionator leaves such tables in real data.
        self.assertEqual(snapshot.auctionator_history({2520: 80}, [], 20782), [[20782, 80, None, None]])
        self.assertEqual(snapshot.auctionator_history([], {2520: 4}, 20782), [])

    def test_depth_and_reference_have_distinct_fields(self):
        batch = {'c': True, 'completedAt': 1000, 'ref': {9: {'p': 500, 'q': 7}},
                 'items': {18334: {'p': 231111, 'q': 55, 'd': {1: {1: 9596, 2: 2}, 2: {1: 12000, 2: 53}}}}}
        prices = snapshot.ah_scan({'prof': {'auctionFullScans': {'test:Alliance': batch}}}, 'Alliance')['prices']
        self.assertEqual(prices[18334], [9596, 2, 55, 231111, [[9596, 2], [12000, 53]]])
        self.assertEqual(prices[9], [None, None, 7, 500])

    def test_neutral_scan_does_not_replace_faction_scan(self):
        import tempfile
        from pathlib import Path
        db = lambda at, price: {'prof': {'auctionFullScans': {'rules:Alliance': {'c': True, 'completedAt': at, 'items': {7: {'p': price, 'q': 3}}}}}}
        vs = [{'market': 'faction', 'open': 900, 'close': 1000}, {'market': 'neutral', 'open': 1900, 'close': 2100}]
        cache = {}
        fac, neu = snapshot.ah_scans(db(950, 40), 'Alliance', vs, cache, 'a-Alliance')
        self.assertEqual((fac['prices'], neu), ({7: [None, None, 3, 40]}, None))
        fac, neu = snapshot.ah_scans(db(2000, 55), 'Alliance', vs, cache, 'a-Alliance')  # scanned at Gadgetzan
        self.assertEqual((fac['prices'][7], neu['prices'][7]), ([None, None, 3, 40], [None, None, 3, 55]))
        cache['known'] = {'3000': 'neutral'}  # a scan labelled by hand, from before visits were recorded
        fac, neu = snapshot.ah_scans(db(3000, 60), 'Alliance', [], cache, 'a-Alliance')
        self.assertEqual((fac['at'], neu['at']), (950, 3000))
        path = Path(tempfile.mkdtemp()) / 'ah-scans.json'
        cache['a-Alliance']['faction']['prices'][7] = [40, 3]  # legacy cache
        snapshot.save_cache(cache, path)
        self.assertEqual(snapshot.load_cache(path)['a-Alliance']['faction']['prices'], {7: [None, None, 3, 40]})

    def test_visits_from_saved_variables(self):
        self.assertEqual(snapshot.visits({'ahVisits': {2: {'market': 'neutral'}, 1: {'market': 'faction'}}}), [{'market': 'faction'}, {'market': 'neutral'}])
        self.assertEqual(snapshot.scan_market(5000, [{'market': 'neutral', 'open': 4000}]), 'neutral')  # still open
        self.assertEqual(snapshot.scan_market(5000, []), 'house-unknown')


if __name__ == '__main__':
    unittest.main()
