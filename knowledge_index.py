"""Extract the bounded static lookup tables used by the owner companion tools."""
from collections import defaultdict
from pathlib import Path
import re

from character_context import array, stamp, table, text

CLASS = 'DungeonsForeverClass/Core/Data/Data_ClassCombat.lua'
SPELL = 'DungeonsForeverSpell/Core/Data/Data_SpellBook.lua'
SPELL_EN = 'DungeonsForeverSpell/Core/Data/enUS/Data_SpellBook.lua'
PVP = 'DungeonsForeverPvP/Core/Data/Data_PvPRanks.lua'
ATLAS = 'AtlasLootClassic_DungeonsAndRaids'
TAMED = 'Tamed/src/data/TameableAbilities-'
INSTANCES = {
    'MoltenCore', 'Onyxia', 'OnyxiasLairNew', 'BlackwingLair', "Zul'Gurub", 'TheRuinsofAhnQiraj',
    'TheTempleofAhnQiraj', 'Naxxramas', 'BlackrockDepths', 'LowerBlackrockSpire', 'UpperBlackrockSpire',
    'Stratholme', 'Scholomance', 'DireMaulEast', 'DireMaulWest', 'DireMaulNorth', 'MountHyjal', 'BarrowDeepsRaid',
    'TheHallOfThanes', 'TheRuinsOfLordaeron', 'ExcavationSiteWetlands', 'TheDrownedCity', 'AlcazPrison', 'TheAlcazPrison',
}


def spell_ids(row):
    return list(dict.fromkeys(i for i in [*(r.get('id') for r in map(table, array(row.get('ranks')))),
                                            row.get('id')] if type(i) is int and i > 0))


def read_knowledge(addons, parse):
    sources = defaultdict(dict)

    def load(relative, marker=None):
        path = addons / relative
        if not path.is_file():
            return {} if marker else b''
        body = path.read_bytes()
        if marker:
            pos = body.find(marker)
            if pos < 0:
                return {}
            try:
                body = parse(body[pos + len(marker):], single_table=True)
            except (ValueError, StopIteration, OverflowError):
                return {}
        relative = Path(relative)
        sources[relative.parts[0]][str(Path(*relative.parts[1:]))] = stamp(path)
        return body

    guide = load(CLASS, b'ns.ClassCombat =')
    catalogs = []
    for path in (SPELL, SPELL_EN):
        catalog = load(path, b'ns.SpellBookData =')
        catalogs.append([row for tab in array(table(catalog.get('HUNTER')).get('tabs')) for row in array(tab.get('spells'))])
    cn, en = catalogs
    zh_names = {i: text(row['name']) for row in cn if isinstance(row.get('name'), str) for i in spell_ids(row)}
    spells = []
    for row in array(table(guide.get('spells')).get('HUNTER')):
        name, level, *ids = array(row)
        if isinstance(name, str) and ids:
            spells.append({'ids': ids, 'name': text(name), 'nameZh': next((zh_names[i] for i in reversed(ids) if i in zh_names), None),
                           'level': level})
    indexed = {i for row in spells for i in row['ids']}
    for row in en:
        ids = spell_ids(row)
        if ids and not indexed.intersection(ids) and isinstance(row.get('name'), str):
            spells.append({'ids': ids, 'name': text(row['name']), 'nameZh': zh_names.get(ids[-1]), 'level': row.get('learnLv')})
            indexed.update(ids)
    by_name = {r['name']: r['ids'][0] for r in spells}
    rotations = {}
    for spec, row in table(table(guide.get('rotation')).get('HUNTER')).items():
        names = [text(s['spell']) for k in ('st', 'aoe') for s in array(row.get(k)) if isinstance(s.get('spell'), str)]
        rotations[spec] = list(dict.fromkeys(by_name[name] for name in names if name in by_name))

    pvp = load(PVP, b'ns.PvPRankData =')
    ranks = {i: {'points': r.get('pts'), 'cumulative': r.get('cum')}
             for i, r in table(pvp.get('ranks')).items() if isinstance(r, dict)}
    raids = {}
    # The installed Forever TOC loads data.lua. Keep literal item rows and ignore UI placeholder IDs.
    body = load(f'{ATLAS}/data.lua').decode('utf-8', errors='replace')
    blocks = re.split(r'^[ \t]*data\["([^"]+)"\]\s*=\s*\{', body, flags=re.M)
    for key, block in zip(blocks[1::2], blocks[2::2]):
        if key not in INSTANCES:
            continue
        rows = re.findall(r'^\s*\{\s*\d+\s*,\s*([1-9]\d*)\s*[,}]', block, re.M)
        if rows:
            raids[key] = {'items': list(dict.fromkeys(map(int, rows)))[:500]}
    locale = load(f'{ATLAS}/Locales/constants.cn.lua').decode('utf-8', errors='replace')
    encounters_zh = dict(re.findall(r'^\s*AL\["([^"\n]+)"\]\s*=\s*"([^"\n]+)"', locale, re.M))

    abilities = load(TAMED + 'Vanilla.lua', b'Addon:MergeTameableAbilities(')
    for key, row in load(TAMED + 'Forever.lua', b'Addon:MergeTameableAbilities(').items():
        abilities[key] = {**table(abilities.get(key)), **row}
    pets = defaultdict(list)
    for key, row in abilities.items():
        for family in array(row.get('learned_by')):
            pets[text(family)].append({'key': key, 'name': text(row.get('name') or key),
                'ranks': [r['spell_id'] for r in array(row.get('ranks')) if type(r.get('spell_id')) is int]})
    return {'spells': spells, 'rotations': rotations, 'ranks': ranks, 'raids': raids, 'petAbilities': dict(pets),
            'encountersZh': encounters_zh,
            'sources': dict(sources)}
