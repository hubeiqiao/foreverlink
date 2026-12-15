import base64
import json
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import Mock, patch

import questdb
from sync import publish


def packed(hex_data):
    return base64.b64encode(zlib.compress(bytes.fromhex(hex_data))).decode()


class GearCatalog(unittest.TestCase):
    def test_gear_must_not_push_quest_catalog_over_cloud_limit(self):
        with tempfile.TemporaryDirectory() as tmp, patch('sync.send_upload') as send:
            doc = {'quests': {'1': {'n': '任' * 1_400_000}}, 'npcs': {},
                   'gear': {'items': {'101': ['Hat']}}}
            def upload():
                publish('https://fixture.example', Path(tmp) / 'receipt', lambda: 'x' * 32, Mock(),
                        '/questdb', lambda: doc)
                payload = send.call_args.args[1].data
                self.assertLessEqual(len(payload), 8 << 20)
                return json.loads(payload)
            self.assertIn('gear', upload())
            doc['gear']['items']['101'][0] = 'x' * (5 << 20)
            self.assertNotIn('gear', upload())
            self.assertIn('gear', doc)

    def test_static_pages_and_ranks_are_data_only(self):
        with tempfile.TemporaryDirectory() as tmp, patch('processes.run', side_effect=AssertionError('no Lua')):
            root = Path(tmp) / 'DungeonsForeverGear'
            data = root / 'Core/Data'
            data.mkdir(parents=True)
            # ids=[101], names=["Hat"], nums=[packed quality, ilvl, required level, armor and slot].
            num = 3 + (44 << 3) + (40 << 11) + (1 << 19) + (1 << 24)
            page = packed('a3 63696473 81 1865 656e616d6573 81 63486174 646e756d73 81 1a' + f'{num:08x}')
            toc = root / 'DungeonsForeverGear.toc'
            toc.write_text(f"""## X-DFG-ITEM-COUNT: 1
## X-DFG-ITEM-PAGES: 1
## X-DFG-ITEM-P1: ~2~
## X-DFG-ITEM-P1-1: {page[:12]}
## X-DFG-ITEM-P1-2: {page[12:]}
## X-DFG-GEAR-GearSlots: {packed('81 6448656164')}
## X-DFG-GEAR-GearData: {packed('a1 63766572 07')}
## X-DFG-GEAR-GearSrc.101: {packed('64 426f7373')}
""")
            rank = packed('a1 646d616765 a1 6466697265 a1 6468656164 81 82 1865 01')
            (data / 'Data_BisRank.lua').write_text(f'local B = {{ ["BisRank"] = "{rank}" }}\nerror("never run")')
            (data / 'Data_GearCls.lua').write_text(f'local B = {{ ["GearCls"] = "{packed("a1 1865 1880")}" }}')
            gear = questdb.build(addons=Path(tmp))['gear']
            self.assertEqual(gear['version'], 7)
            self.assertEqual(gear['items'][101], ['Hat', 3, 44, 40, 4, 1, 'Head', 'Boss', 0, 128])
            self.assertEqual(gear['rank']['mage']['fire']['head'], [[101, 1]])
            toc.write_text(toc.read_text().replace(page[:12], 'broken'))
            self.assertNotIn('gear', questdb.build(addons=Path(tmp)) or {})
