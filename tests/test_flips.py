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


if __name__ == '__main__':
    unittest.main()
