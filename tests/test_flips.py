import unittest

import snapshot


class FlipTest(unittest.TestCase):
    def test_freshest_source_and_profit(self):
        scan = {'at': 1796441255, 'prices': {1: [90, 7], 2: [500, 3], 3: [40, 1]}}  # 2026-12-05 03:27 UTC
        prices = {'2': {'copper': 80, 'scanDay': '2026-12-06'}, '3': {'copper': 60, 'scanDay': '2026-12-01'}, 'gr:1:2': {'copper': 1, 'scanDay': '2026-12-06'}}
        facts = {1: [100, None, 0], 2: [100, None, 0], 3: [50, None, 0]}
        out = snapshot.vendor_flips(scan, prices, facts, {1: '一', 2: '二'})
        self.assertEqual([(x['item'], x['profitEach'], x['source']) for x in out['items']],
                         [(2, 20, 'Auctionator'), (1, 10, 'DungeonsForeverProf full scan'), (3, 10, 'DungeonsForeverProf full scan')])
        self.assertEqual(out['items'][1]['nameZh'], '一')
        self.assertEqual((out['compared'], out['found'], out['auctionatorLatestDay']), (3, 3, '2026-12-06'))


class AuctionHouseTest(unittest.TestCase):
    def test_neutral_scan_does_not_replace_faction_scan(self):
        import tempfile
        from pathlib import Path
        db = lambda at, price: {'prof': {'auctionFullScans': {'rules:Alliance': {'c': True, 'completedAt': at, 'items': {7: {'p': price, 'q': 3}}}}}}
        vs = [{'market': 'faction', 'open': 900, 'close': 1000}, {'market': 'neutral', 'open': 1900, 'close': 2100}]
        cache = {}
        fac, neu = snapshot.ah_scans(db(950, 40), 'Alliance', vs, cache, 'a-Alliance')
        self.assertEqual((fac['prices'], neu), ({7: [40, 3]}, None))
        fac, neu = snapshot.ah_scans(db(2000, 55), 'Alliance', vs, cache, 'a-Alliance')  # scanned at Gadgetzan
        self.assertEqual((fac['prices'][7], neu['prices'][7]), ([40, 3], [55, 3]))
        cache['known'] = {'3000': 'neutral'}  # a scan labelled by hand, from before visits were recorded
        fac, neu = snapshot.ah_scans(db(3000, 60), 'Alliance', [], cache, 'a-Alliance')
        self.assertEqual((fac['at'], neu['at']), (950, 3000))
        path = Path(tempfile.mkdtemp()) / 'ah-scans.json'
        snapshot.save_cache(cache, path)
        self.assertEqual(snapshot.load_cache(path)['a-Alliance']['faction']['prices'], {7: [40, 3]})  # ids are ints again

    def test_visits_from_saved_variables(self):
        self.assertEqual(snapshot.visits({'ahVisits': {2: {'market': 'neutral'}, 1: {'market': 'faction'}}}), [{'market': 'faction'}, {'market': 'neutral'}])
        self.assertEqual(snapshot.scan_market(5000, [{'market': 'neutral', 'open': 4000}]), 'neutral')  # still open
        self.assertEqual(snapshot.scan_market(5000, []), 'faction')


if __name__ == '__main__':
    unittest.main()
