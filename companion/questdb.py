"""Compact quest-chain database for the quest_chain tool, decoded from the local QuestieDB addon.

QuestieDB (GPL-3.0, bundled with Questie for Forever) stores CBOR rows as base64 in its TOC
metadata. This reads them offline; nothing is sent to Blizzard or Questie.
"""
import base64
from datetime import datetime, timezone
import hashlib
import json
import shutil
import subprocess
import re
import zlib
from pathlib import Path

from optional_cbor import cbor2
from name_catalog import read_names, zone_translations

ALLIANCE, HORDE = 77, 178  # Questie raceKeys.ALL_ALLIANCE / ALL_HORDE (classic races)


def load_toc(path):
    kv = {}
    with open(path, encoding='utf-8', errors='replace') as f:
        for line in f:
            if line.startswith('## X-'):
                k, _, v = line[5:].partition(': ')
                kv[k] = v.strip()
    return kv


class Store:
    def __init__(self, kv):
        self.kv = kv

    def raw(self, key):
        v = self.kv.get(key)
        if v and v.startswith('~') and re.fullmatch(r'~\d+~', v):
            count = int(v.strip('~'))
            if not 1 <= count <= len(self.kv):
                raise ValueError('Incomplete QuestieDB shard set')
            parts = [self.kv.get(f'{key}-{i}') for i in range(1, count + 1)]
            if any(not isinstance(part, str) for part in parts):
                raise ValueError('Incomplete QuestieDB shard set')
            v = ''.join(parts)
        return v

    def get(self, key):
        v = self.raw(key)
        return None if v is None else text(cbor2.loads(base64.b64decode(v)))

    def row(self, key):
        # Scalar rows decode as a map {field: value}, or as a list when every slot is filled.
        v = self.get(key)
        if isinstance(v, list):
            return {i + 1: x for i, x in enumerate(v)}
        return v if isinstance(v, dict) else {}

    def packed(self, key):
        # C_EncodingUtil.DecompressString method 1 (deflate), then CBOR.
        data = base64.b64decode(self.raw(key))
        for wbits in (-15, 15, 31):
            try:
                return text(cbor2.loads(zlib.decompress(data, wbits)))
            except zlib.error:
                pass
        raise ValueError('Cannot read ' + key)

    def ids(self, entity):
        return self.packed(f'{entity}-IDS')

    def names(self, entity, locale='zhCN'):
        # Localized names: block[0] is aligned with the entity's ID list.
        if self.raw(f'l10n-{locale}-{entity}') is None:
            return {}
        block = self.packed(f'l10n-{locale}-{entity}')
        return {i: n for i, n in zip(self.ids(entity), block[0]) if isinstance(n, str) and n}


def text(v):
    if isinstance(v, bytes):
        return v.decode('utf-8', 'replace')
    if isinstance(v, list):
        return [text(x) for x in v]
    if isinstance(v, dict):
        return {text(k): text(x) for k, x in v.items()}
    return v


def zone_names(path):
    names = {}
    if path and path.exists():
        for k, n in re.findall(r'\[(\d+)\]\s*=\s*"((?:[^"\\]|\\.)*)"', path.read_text(encoding='utf-8', errors='replace')):
            names.setdefault(int(k), n)
    return names


def zone_names_zh(addons):
    # Questie zone translations: {"English name": "中文名"}.
    out = {}
    for f in (addons / 'Questie/Localization/Translations/Zones').glob('*.lua'):
        body = f.read_text(encoding='utf-8', errors='replace')
        out.update(zone_translations(body))
    return out


def flat_ids(v):
    out = []
    if isinstance(v, list):
        for x in v:
            out += flat_ids(x)
    elif isinstance(v, int):
        out.append(v)
    return out


def item_catalog_names(item_ids, kv=None, *, addons=None):
    """Resolve only the requested item IDs from QuestieDB's localized catalog."""
    toc = addons / 'QuestieDB/QuestieDB_Forever.toc' if addons else None
    if not cbor2 or not item_ids or (kv is None and (not toc or not toc.is_file())):
        return {}, {}
    st = Store(load_toc(toc) if kv is None else kv)
    localized = st.names('Item')
    english = {}
    chinese = {}
    for item in sorted(set(item_ids)):
        name = st.row(f'Item-{item}-S').get(1)
        if isinstance(name, str) and name:
            english[item] = name
        if item in localized:
            chinese[item] = localized[item]
    return english, chinese


def gear(data):
    """DungeonsForeverGear item data (item level, slot, source, BiS rank), exported by its own Lua."""
    luajit = shutil.which('luajit')
    if not (data / 'Data_Gear.lua').exists() or not luajit:
        return None
    out = subprocess.run([luajit, str(Path(__file__).with_name('gear_export.lua')), str(data)],
                         check=True, capture_output=True, timeout=60).stdout
    result = json.loads(out)
    result['as_of'] = datetime.fromtimestamp(max(p.stat().st_mtime for p in data.glob('*.lua')), timezone.utc).isoformat()
    return result


def build(kv=None, *, addons=None):
    toc = addons / 'QuestieDB/QuestieDB_Forever.toc' if addons else None
    gear_data = gear(addons / 'DungeonsForeverGear/Core/Data') if addons else None
    names = read_names(addons) if addons else {}
    names = names if names.get('sources') else None
    if not cbor2 or (kv is None and (not toc or not toc.is_file())):
        return {'quests': {}, 'npcs': {}, 'gear': gear_data, **({'names': names} if names else {})} if gear_data or names else None
    st = Store(load_toc(toc) if kv is None else kv)
    zones = zone_names(addons / 'Questie/Localization/lookups/lookupZones.lua' if addons else None)
    quests, npcs, objects, items = {}, {}, {}, {}

    def place(spawns):
        # First spawn: {zoneId: [[x, y], ...]} -> [zoneName, x, y]
        if isinstance(spawns, dict):
            for z, pts in spawns.items():
                if isinstance(pts, list) and pts and isinstance(pts[0], list) and len(pts[0]) >= 2 and pts[0][0] >= 0:
                    return [zones.get(z, f'zone {z}'), round(pts[0][0], 1), round(pts[0][1], 1)]
                return [zones.get(z, f'zone {z}'), None, None]
        return None

    for qid in st.ids('Quest'):
        s = st.row(f'Quest-{qid}-S')
        races = (s.get(6) or 0) & 0xFFFFFFFF
        if races and not races & ALLIANCE and not races & HORDE:
            continue
        q = {'n': s.get(1), 'rl': s.get(4), 'l': s.get(5), 'r': races or None, 'c': s.get(7) or None,
             'z': zones.get(s.get(17)) if isinstance(s.get(17), int) and s.get(17) > 0 else None,
             'nx': s.get(22) or None}
        # Questie uses specialFlags bit 1 for repeatable quests.
        if (s.get(24) or 0) & 1:
            q['repeatable'] = True
        if s.get(32):
            q['maxl'] = s[32]
        rep = st.get(f'Quest-{qid}-26')  # reputationReward
        if rep:
            q['rp'] = rep
        pre1, preg = st.get(f'Quest-{qid}-13'), st.get(f'Quest-{qid}-12')
        if pre1: q['p1'] = flat_ids(pre1)
        if preg: q['pg'] = flat_ids(preg)
        ex = st.get(f'Quest-{qid}-16')
        if ex: q['ex'] = flat_ids(ex)
        obj = st.get(f'Quest-{qid}-8')
        if isinstance(obj, list):
            q['o'] = ' '.join(x for x in obj if isinstance(x, str))[:240] or None
        for field, key in ((2, 's'), (3, 'f')):
            v = st.get(f'Quest-{qid}-{field}')
            if isinstance(v, list):
                v = {i + 1: x for i, x in enumerate(v)}
            if isinstance(v, dict):
                ref = {}
                for kind, bucket, prefix in ((1, npcs, 'Npc'), (2, objects, 'Object'), (3, items, 'Item')):
                    ids = flat_ids(v.get(kind))
                    if ids:
                        ref[{1: 'npc', 2: 'obj', 3: 'item'}[kind]] = ids
                        for i in ids:
                            bucket.setdefault(i, prefix)
                if ref:
                    q[key] = ref
        quests[qid] = {k: v for k, v in q.items() if v is not None}

    def entity(prefix, i, spawn_field):
        s = st.row(f'{prefix}-{i}-S')
        e = {'n': s.get(1)}
        p = place(st.get(f'{prefix}-{i}-{spawn_field}'))
        if p:
            e['at'] = p
        if prefix == 'Npc' and s.get(14):
            e['t'] = s.get(14)
        return e
    out_items = {}
    for i in items:
        s = st.row(f'Item-{i}-S')
        drops = flat_ids(st.get(f'Item-{i}-2'))[:3]  # npcDrops: who drops a quest-starting item
        out_items[i] = {'n': s.get(1), **({'d': drops} if drops else {})}
        for n in drops:
            npcs.setdefault(n, 'Npc')
    out_npcs = {i: entity('Npc', i, 7) for i in npcs}
    out_objs = {i: entity('Object', i, 4) for i in objects}
    # Chinese names (Questie's zhCN localization) next to the English ones.
    zq = st.names('Quest')
    zo = {}
    if st.raw('l10n-zhCN-Quest') is not None:
        block = st.packed('l10n-zhCN-Quest')
        if len(block) > 1:
            for i, lines in zip(st.ids('Quest'), block[1]):
                if isinstance(lines, list):
                    zo[i] = ' '.join(x for x in lines if isinstance(x, str))[:240]
    for qid, q in quests.items():
        if zq.get(qid):
            q['zn'] = zq[qid]
        if zo.get(qid):
            q['zo'] = zo[qid]
    for entity, table in (('Npc', out_npcs), ('Item', out_items), ('Object', out_objs)):
        zn = st.names(entity)
        for i, e in table.items():
            if zn.get(i):
                e['zn'] = zn[i]
    used = {q.get('z') for q in quests.values()} | {e['at'][0] for t in (out_npcs, out_objs) for e in t.values() if e.get('at')}
    zz = zone_names_zh(addons) if addons else {}
    build_id = st.kv.get('BUILD-COMMIT') or st.kv.get('BUILD-TIME')
    as_of = datetime.fromtimestamp(toc.stat().st_mtime, timezone.utc).isoformat() if kv is None else None
    return {'source': 'QuestieDB (Forever) TOC data', 'build': build_id, 'as_of': as_of, 'quests': quests,
            'npcs': out_npcs, 'objects': out_objs, 'items': out_items,
            'zonesZh': {z: zz[z] for z in sorted(x for x in used if x) if z in zz},
            'gear': gear_data, **({'names': names} if names else {})}


if __name__ == '__main__':
    from forever_config import load_config
    d = build(addons=load_config().game / 'Interface/AddOns')
    if d is None:
        raise SystemExit('No optional catalog data available. See docs/ADDONS.md.')
    raw = json.dumps(d, separators=(',', ':'), ensure_ascii=False)
    print(len(d['quests']), 'quests', len(d['npcs']), 'npcs', len(raw), 'bytes', hashlib.sha256(raw.encode()).hexdigest()[:8])
