"""Seeded invariant properties for local game data and the serialized upload boundary."""
import json
import random
import tempfile
import unittest
import unicodedata
import zlib
from pathlib import Path
from unittest.mock import patch

import live
import sync
from character_context import character_id, ledger_entry, ledger_rows, load_goals
from journalator_archive import decode_archive
from snapshot import ah_scans, parse, scan_market
from questdb import Store


class Invariants(unittest.TestCase):
    def test_owner_only_wire_projection(self):
        rng = random.Random(105)
        for i in range(12):
            peer = f'Peer{rng.randrange(10**12)}'
            with self.subTest(i=i), tempfile.TemporaryDirectory() as tmp:
                owner = 'test-owner'
                state = live.State(lambda name, realm: owner if name == 'Owner' else 'test-alt',
                                   now=lambda: 1796400000, farm_owner=owner)
                def emit(seq, kind, data, session='own'):
                    state.feed_general(f'FLK1 {session} {seq} {kind} 1/1 1796400000 {json.dumps(data)}')
                emit(1, 'player', {'name': 'Owner', 'realm': 'R', 'level': 60})
                emit(2, 'quests', {'quests': [{'id': 5, 'objectives': [{'text': peer, 'type': 'monster', 'have': 2, 'need': 5}]}]})
                emit(3, 'error', {'kind': 'quests', 'err': peer})
                emit(4, 'macros', {'items': [{'id': 1, 'name': peer, 'body': '/cast ' + peer}]})
                emit(1, 'player', {'name': peer, 'realm': 'R'}, 'alt')
                emit(2, 'bank', {'items': [[5, 3]]}, 'alt')
                upl = live.Uploader('https://synthetic.example', lambda: 'synthetic', Path(tmp) / 'market')
                with patch.object(upl, 'put') as send:
                    upl.send(state.snapshot(include_market=False), b'{}', 'digest')
                _, wire = send.call_args_list[0].args
                self.assertNotIn(peer.encode(), wire)
                self.assertNotIn(b'"Owner"', wire)
                obj = json.loads(wire)
                self.assertEqual(set(obj['characters']), {owner})
                self.assertEqual(obj['characters'][owner]['sections']['quests']['data']['quests'][0]['objectives'][0]['have'], 2)
                path = Path(tmp) / 'goals.json'
                path.write_text(json.dumps({'gold_target_copper': 9000000, 'peer': peer}))
                self.assertEqual(load_goals(path), {'gold_target_copper': 9000000})

    def test_lua_savedfile_roundtrip(self):
        rng = random.Random(402)
        for _ in range(48):
            v = rng.randint(0, 10000)
            raw = f'Root={{[1]={v}, ["1"]="second", flag=true}}'.encode()
            self.assertEqual(parse(raw)['Root'][1], v)
            self.assertEqual(parse(raw)['Root']['1'], 'second')
            with self.assertRaises(ValueError):
                parse(raw[:-1])
        with self.assertRaises(ValueError):
            parse(b'Root={[true]=1,[1]=2}')

    def test_character_identity_across_feeds(self):
        for label in ('Café', '猎人', 'Specimen'):
            for key_layout in ('traditional', 'shared'):
                with self.subTest(label=label, layout=key_layout), tempfile.TemporaryDirectory() as tmp:
                    root = Path(tmp)
                    path = root / 'WTF/Account/one/SavedVariables'
                    path.mkdir(parents=True)
                    key = label if key_layout == 'traditional' else f'{label} Realm'
                    realm = 'Realm' if key_layout == 'traditional' else 'PvP'
                    (path / 'BagBrother.lua').write_text(f'BrotherBags = {{["{realm}"] = {{["{key}"] = {{level=60}}}}}}')
                    alias, saved = live.make_alias(root)
                    self.assertEqual(saved, path)
                    self.assertEqual(alias(label, 'Realm'), character_id(path, key, realm))
                    self.assertEqual(alias(unicodedata.normalize('NFD', label), 'Realm'), character_id(path, key, realm))

    def test_logical_log_equals_tail(self):
        rng = random.Random(91)
        for trial in range(32):
            words = [f'猎{trial}–{i}'.encode() + b'\n' for i in range(9)]
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / 'General.log'
                tail = live.Tail(path)
                got = []
                raw = b''.join(words)
                with path.open('wb') as f:
                    for offset in range(0, len(raw), step := rng.randrange(1, 10)):
                        f.write(raw[offset:offset + step])
                        f.flush()
                        got.extend(tail.read())
                self.assertEqual(got, [x.decode().strip() for x in words])
                path.write_bytes(b'rewritten\n' * 20)
                self.assertEqual(tail.read(), ['rewritten'] * 20)
                path.unlink()
                self.assertEqual(tail.read(), [])
                path.write_bytes(b'discard\0\0\npast-hole\n')
                observed = []
                for _ in range(tail.NUL_PATIENCE + 3):
                    observed.extend(tail.read())
                self.assertEqual(observed, ['past-hole'])
                self.assertEqual(tail.gaps, 1)

    def test_capture_idempotence_and_bounded_partial_records(self):
        rng = random.Random(234)
        for _ in range(12):
            state = live.State(lambda n, r: 'owner', now=lambda: 2000, farm_owner='owner')
            state.feed_general('FLK1 s 1 player 1/1 2000 {"name":"Mine"}')
            for i in range(500):
                state.feed_general(f'FLK1 s {i+20} quests 1/2 2000 {{')
            self.assertLessEqual(len(state.parts), 64)
            raw = json.dumps({'quests': [{'title': 'FLKP 课程', 'id': 2}], 'count': 1}, ensure_ascii=False)
            cut = rng.randrange(1, len(raw))
            lines = [f'FLK1 s 990 quests {i}/2 2000 {piece}' for i, piece in enumerate([raw[:cut], raw[cut:]], 1)]
            rng.shuffle(lines)
            for line in lines + lines:
                state.feed_general(line)
            c = state.snapshot()['characters']['owner']
            self.assertEqual(c['sections']['quests']['data']['quests'][0]['title'], 'FLKP 课程')
            state.feed_general('FLK1 s 991 quests.unavailable 1/1 2001 {}')
            state.feed_general('FLK1 s 992 quests 1/1 1999 {"quests":[]}')
            self.assertNotIn('quests', c['sections'])

    def test_archivist_multiset_and_ledger_coverage(self):
        for copies in range(1, 9):
            row = {'source': {'character': 'Oak Testrealm', 'realm': 'PvP'}, 'money': 9, 'time': 1900}
            data = {'JOURNALATOR_ARCHIVE': {'stores': {'SometimesLocked': {
                'Logs-1800': {'data': {'Looting': dict(enumerate([row] * copies, 1))}},
                'Logs-1850': {'data': {'Looting': dict(enumerate([row] * 2, 1))}},
            }}}}
            rows = ledger_rows(data, 'PvP', 2000, name='Oak', realm_name='Testrealm')['entries']
            self.assertEqual(sum(r['gold_copper'] for r in rows), 9 * max(copies, 2))
            self.assertIsNone(ledger_entry('Looting', {}, 2000))
            self.assertEqual(ledger_entry('Repairing', {'money': 9}, 2000)['gold_copper'], -9)

    def test_archive_consumes_exact_image(self):
        alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()'
        for count in range(1, 26):
            image = b'\x01' + bytes([20 * 8, count]) + b'\x03' * count
            for suffix, tail in [(b'', b''), (b'\0', b''), (b'', b'\0')]:
                compressor = zlib.compressobj(wbits=-15)
                packed = compressor.compress(image + suffix) + compressor.flush() + tail
                bits = int.from_bytes(packed, 'little')
                source = ''.join(alphabet[(bits >> bit) & 63] for bit in range(0, len(packed) * 8, 6))
                if suffix or tail:
                    with self.assertRaises(ValueError):
                        decode_archive(source)
                else:
                    self.assertEqual(len(decode_archive(source)), count)

    def test_monotonic_commit_and_receipt(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        attempts = []

        def open_request(req, timeout):
            attempts.append((req.full_url, json.loads(req.data)))
            return nullcontext(SimpleNamespace(status=503 if len(attempts) % 2 else 204))

        with tempfile.TemporaryDirectory() as tmp:
            receipt = Path(tmp) / 'receipt'
            opener = SimpleNamespace(open=open_request)
            for i in range(12):
                origin = f'https://synthetic-{i % 3}.example'
                before = receipt.read_text() if receipt.exists() else None
                args = (origin, receipt, lambda: 't' * 40, opener)
                with patch('sync.time.time_ns', side_effect=[(2 * i + 1) * 10**6, (2 * i + 2) * 10**6, 0]):
                    with self.assertRaises(ValueError):
                        sync.publish(*args, build=lambda: {'level': 60})
                    self.assertEqual(receipt.read_text() if receipt.exists() else None, before)
                    self.assertTrue(sync.publish(*args, build=lambda: {'level': 60}))
                    self.assertFalse(sync.publish(*args, build=lambda: {'level': 60}))
                self.assertEqual(attempts[-1][0], origin + '/snapshot')
                self.assertGreater(attempts[-1][1]['generation'], attempts[-2][1]['generation'])

    def test_companion_upload_recovers_after_rotation_and_large_body(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        from urllib.error import HTTPError
        for code in (401, 403, 413):
            with self.subTest(code=code), tempfile.TemporaryDirectory() as tmp:
                statuses = iter([code, 204, 204])
                used = []

                def attempt(request, timeout):
                    used.append(request.get_header('Authorization'))
                    status = next(statuses)
                    if status != 204:
                        raise HTTPError(request.full_url, status, 'synthetic response', {}, None)
                    return nullcontext(SimpleNamespace(status=status))

                keys = iter(['first', 'rotated'])
                ack = Path(tmp) / 'market.sent'
                uploader = live.Uploader('https://synthetic.example', lambda: next(keys), ack, min_interval=0)
                with patch.object(uploader, 'open', side_effect=attempt):
                    with self.assertRaises(HTTPError) as failure:
                        uploader.send({'events': [0] * 1000}, b'{}', 'a')
                    failure.exception.close()
                    self.assertIsNone(uploader.last_body)
                    self.assertFalse(ack.exists())
                    self.assertTrue(uploader.send({'events': []}, b'{}', 'a'))
                self.assertEqual(ack.read_text(), 'a')
                self.assertEqual(used[1] == used[0], code == 413)

    def test_questdb_schema_equivalence(self):
        for n in range(2, 14):
            parts = {f'Example-{i}': 'aa' for i in range(1, n + 1)}
            self.assertEqual(Store({'Example': f'~{n}~', **parts}).raw('Example'), Store({'Example': 'aa' * n}).raw('Example'))
            del parts[f'Example-{n}']
            with self.assertRaises(ValueError):
                Store({'Example': f'~{n}~', **parts}).raw('Example')

    def test_price_provenance_and_retention(self):
        for n in range(10):
            at = (20000 + n) * 86400
            self.assertEqual(scan_market(at, []), 'house-unknown')
            self.assertEqual(scan_market(at, [{'open': at - 100, 'close': at + 10, 'market': 'neutral'}]), 'neutral')
            visits = [{'open': at - 100, 'close': at + 10, 'market': house} for house in ('faction', 'neutral')]
            self.assertEqual(scan_market(at, visits), 'house-unknown')
            self.assertEqual(ah_scans({}, 'Alliance', [], {'owner': {'faction': {'at': at}}}, 'owner'), (None, None))
            state = live.State(lambda n, r: 'owner', now=lambda: at)
            state.current = 'owner'
            state.scan('owner', {'market': 'faction', 'at': at, 'ref': [[1, 200, 3]], 'items': [[1, 120, 1, 3, 200, []]]}, {'eventTime': at})
            state.scan('owner', {'market': 'faction', 'at': at + 86400, 'ref': [[1, 500, 1]], 'items': []}, {'eventTime': at + 86400})
            history = state.market_snapshot()['priceHistory']['owner']['faction'][1]
            self.assertEqual(history, [[20000 + n, 120, 200, 3]])
