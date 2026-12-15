"""Read English names from installed addons without running addon code or reading character data."""
from collections import defaultdict
import json
import re

from character_context import stamp

_CJK = re.compile(r'[\u3400-\u9fff]')
_STRING = r'"((?:[^"\\]|\\.)*)"'
_ID_NAME = re.compile(r'\[(\d+)\]\s*=\s*' + _STRING)
_RECIPE_ROW = re.compile(r'^(?P<indent>[ \t]*)\[\d+\]\s*=\s*\{'
                         r'([^\n]*\},?[ \t]*$|[ \t]*\n.*?^(?P=indent)\},?[ \t]*$)', re.M | re.S)

# Item-use SpellEffect rows for the Classic scope and Forever armor kit. Profession
# exports have the crafting recipes but omit the enchant IDs applied by the products.
_ITEM_ENCHANTS = {
    664: (12460, 10548, 'ranged'),
    8488: (1254768, 252463, 'armor_kit'),
}


def lua_text(value):
    return re.sub(r'\\(["\\])', r'\1', value)


def english(value):
    return bool(value and value.strip() and not _CJK.search(value))


def aliases(pairs):
    choices = defaultdict(set)
    for localized, en in pairs:
        if localized and _CJK.search(localized) and english(en):
            choices[lua_text(localized)].add(lua_text(en))
    return {key: next(iter(names)) for key, names in choices.items() if len(names) == 1}


def id_names(body):
    return {int(key): lua_text(value) for key, value in _ID_NAME.findall(body) if english(value)}


def locale_names(path):
    return profession_names(path.read_text(encoding='utf-8', errors='replace') if path.is_file() else '')


def profession_names(body):
    """Name tables shipped with DungeonsForeverProf, for enUS or zhCN."""
    result = {'spell': {}, 'item': {}, 'profession': {}}
    section = None
    for line in body.splitlines():
        match = re.match(r'^  (\w+) = ', line)
        if match:
            section = result.get(match[1])
        if section is result['profession']:
            section.update((key, lua_text(value)) for key, value in re.findall(r'\[?"?([\w-]+)"?\]? = ' + _STRING, line))
        elif section is not None:
            section.update((int(key), lua_text(value)) for key, value in _ID_NAME.findall(line))
    return result


def zone_translations(body):
    for en, block in re.findall(r'\[' + _STRING + r'\] = \{(.*?)\n    \}', body, re.S):
        name = re.search(r'\["zhCN"\] = ' + _STRING, block)
        if name:
            yield en, name[1]


def recipe_enchants(addons, load, spells, prof_en, prof_zh):
    results, slots = {}, set()

    def record(enchant, spell, slot, item=None):
        en = next((value for value in (prof_en['spell'].get(spell), spells.get(spell),
                                       prof_en['item'].get(item)) if english(value)), None)
        zh = prof_zh['spell'].get(spell) or prof_zh['item'].get(item)
        row = {'name': en, 'spell': spell, 'slot': slot}
        if zh:
            row['nameZh'] = zh
        existing = results.setdefault(enchant, row)
        if existing is not row and slot and existing['slot'] != slot:
            existing.setdefault('variants', {}).setdefault(slot, row)

    data_dir = addons / 'DungeonsForeverProf/Data'
    paths = [*(data_dir / 'Recipes').rglob('*.lua'), data_dir / 'Commerce.lua',
             *data_dir.glob('Entities*.lua'), *(data_dir / 'Entities').rglob('*.lua')]
    for path in sorted(paths):
        if not path.is_file():
            continue
        body = load(path.relative_to(addons).as_posix())
        slots.update(re.findall(r'\benchantSlot\s*=\s*' + _STRING, body))
        if 'enchant_id' not in body:
            continue
        for entry in _RECIPE_ROW.finditer(body):
            row = entry[2]
            stat = re.search(r'\bstats\s*=\s*\{[^{}]*\benchant_id\s*=\s*(\d+)', row)
            spell = re.search(r'\bspellID\s*=\s*(\d+)', row)
            slot = re.search(r'\benchantSlot\s*=\s*' + _STRING, row)
            if stat and spell and int(stat[1]) > 0:
                record(int(stat[1]), int(spell[1]), slot[1] if slot else None)
    for enchant, (spell, item, slot) in _ITEM_ENCHANTS.items():
        if enchant not in results and (spell in spells or item in prof_en['item'] or item in prof_zh['item']):
            record(enchant, spell, slot, item)
    return results, sorted(slots)


def read_names(addons):
    sources = {}

    def load(relative):
        path = addons / relative
        if not path.is_file():
            return ''
        group = relative.split('/', 1)[0]
        sources.setdefault(group, {})[relative.split('/', 1)[1]] = stamp(path)
        return path.read_text(encoding='utf-8', errors='replace')

    links = {key: id_names(body) for key, body in re.findall(
        r'^    \["(item|quest|spell|profession)"\] = \{\n(.*?)^    \},',
        load('EnglishLinks/NameData.lua'), re.M | re.S)}
    prof_path = 'DungeonsForeverProf/Data/Locales/'
    prof_en = profession_names(load(prof_path + 'enUS.lua'))
    prof_zh = profession_names(load(prof_path + 'zhCN.lua'))
    enchants, enchant_slots = recipe_enchants(addons, load, links.get('spell', {}), prof_en, prof_zh)

    # Class and localized name resolve pre-spell-ID talent captures. Drop ambiguous rows.
    talent_ids = defaultdict(lambda: defaultdict(set))
    job = None
    for line in load('DungeonsForeverClass/Core/Data/Data_TalentTrees.lua').splitlines():
        header = re.match(r'^    ([A-Z]+) = \{', line)
        if header:
            job = header[1]
        node = re.match(r'^\s+\{ n = ' + _STRING + r', [^\n]*?\bspid = (\d+)', line)
        if job and node and int(node[2]) > 0:
            talent_ids[job][lua_text(node[1])].add(int(node[2]))

    zone_body = load('Questie/Localization/lookups/lookupZones.lua')
    zones = id_names(zone_body.partition('l10n.zoneLookup = {')[2].partition('\nl10n.zoneCategoryLookup')[0])
    translations = 'Questie/Localization/Translations/Zones/'
    zone_pairs = [(zh, en) for path in sorted((addons / translations).glob('*.lua'))
                  for en, zh in zone_translations(load(translations + path.name))]
    dungeon = 'DungeonsForever/Core/Data/'
    dungeon_names = re.findall(r'\bname = ' + _STRING + r',\s*nameEn = ' + _STRING, load(dungeon + 'Data_Dungeons.lua'))
    zone_pairs.extend(dungeon_names)
    leatrix = load('Leatrix_Maps/Leatrix_Maps_Locale.lua').partition('if GameLocale == "zhCN" then')[2]
    leatrix = leatrix.partition('if GameLocale == "zhTW" then')[0]
    leatrix_pairs = [(zh, en) for en, zh in re.findall(r'^\s*L\[' + _STRING + r'\]\s*=\s*' + _STRING, leatrix, re.M)]

    support = 'QuestieDB/support/Forever/Zones/'
    # Native map relationships take priority over compatibility aliases.
    maps = {int(key): zones[int(area)] for key, area in re.findall(r'^\s*\[(\d+)\]\s*=\s*(\d+)\s*,',
            load(support + 'uiMapIdToAreaId.lua'), re.M) if int(area) in zones}
    zone_ids = dict(re.findall(r'^\s*([A-Z0-9_]+)\s*=\s*(\d+)\s*,',
                               load('QuestieDB/src/corrections/enum/zones.lua'), re.M))
    relations = re.findall(r'\[(\d+)\]\s*=\s*ZoneDB\.zoneIDs\.([A-Z0-9_]+)',
                           load(support + 'instanceIdToAreaId.lua'))
    instances = {int(key): zones[int(zone_ids[area])] for key, area in relations if area in zone_ids and int(zone_ids[area]) in zones}

    labels = dict(re.findall(r'^\s*L\[' + _STRING + r'\]\s*=\s*' + _STRING,
                            load('DungeonsForever/Locales/enUS.lua'), re.M))
    gear = load('DungeonsForeverGear/Core/Data/enUS/Data_Gear.lua').partition('ns.GearSrc = {')[2].partition('\n}')[0]
    atlas_factions = load('AtlasLootClassic_Factions/data.lua')
    faction_rows = re.findall(r'^data\["[^"]+"\] = \{(.*?)(?=^data\[|\Z)', atlas_factions, re.M | re.S)
    faction_ids = {}
    for row in faction_rows:
        header = row.split('items =', 1)[0]
        faction = re.search(r'\bFactionID\s*=\s*(\d+)', header)
        name = re.search(r'^\s*name\s*=\s*' + _STRING, header, re.M)
        if faction and name and english(name[1]):
            faction_ids[int(faction[1])] = lua_text(name[1])
    # QuestieDB's faction enum (STORMPIKE_GUARD = 730) fills IDs AtlasLoot does not name.
    small = {'of', 'the', 'and'}
    for constant, faction in re.findall(r'^\s*([A-Z][A-Z0-9_]*)\s*=\s*(\d+)\s*,', load(
            'QuestieDB/src/corrections/enum/factions.lua'), re.M):
        words = constant.lower().split('_')
        name = ' '.join(w if i and w in small else w.capitalize() for i, w in enumerate(words))
        faction_ids.setdefault(int(faction), {'Shen Dralar': "Shen'dralar"}.get(name, name))
    atlas = 'AtlasLootClassic_DungeonsAndRaids/Locales/constants.cn.lua'
    atlas_pairs = [(zh, en) for en, zh in re.findall(r'^\s*AL\[' + _STRING + r'\]\s*=\s*' + _STRING, load(atlas), re.M)]
    bosses = [(zh, en) for en, zh in re.findall(r'^\s*\{\s*' + _STRING + r',\s*' + _STRING +
              r',\s*"[^"\n]*",\s*"(?:[0-9; ]*)",\s*\{', load(dungeon + 'Data_DungeonLoot.lua'), re.M)]
    legacy = re.search(r'^local TREE_NAME\s*=\s*\{([^}]+)\}', load('DungeonsForeverClass/Core/LegacyTreePage.lua'), re.M)
    legacy_names = re.findall(r"'([^']+)'", legacy[1]) if legacy else []
    # Use addon locale strings for labels, including the legacy trees it actually localizes.
    label_names = aliases(labels.items())
    return {
        'items': links.get('item', {}), 'quests': links.get('quest', {}), 'spells': links.get('spell', {}),
        'enchants': enchants, 'enchantSlots': enchant_slots,
        'skills': links.get('profession', {}),
        'recipeAliases': aliases((zh, prof_en['spell'].get(i)) for i, zh in prof_zh['spell'].items()),
        'recipes': {i: n for i, n in prof_en['spell'].items() if english(n)},
        'professions': aliases((zh, prof_en['profession'].get(slug)) for slug, zh in prof_zh['profession'].items()),
        'classTalents': {job: {name: next(iter(ids)) for name, ids in rows.items() if len(ids) == 1}
                         for job, rows in talent_ids.items()},
        'places': {**aliases(leatrix_pairs), **aliases(zone_pairs)}, 'maps': maps, 'instances': instances,
        'factionIds': faction_ids, 'bosses': aliases([*bosses, *atlas_pairs]),
        'labels': label_names, 'gearSources': id_names(gear),
        'legacyTrees': {name: label_names[name] for name in legacy_names if name in label_names},
        'sources': sources,
    }


if __name__ == '__main__':
    from wow_paths import addons_path
    import sys
    from forever_config import DEFAULT_CONFIG, load_config

    try:
        game = load_config(sys.argv[1] if len(sys.argv) > 1 else DEFAULT_CONFIG, local=True).game
    except (OSError, ValueError):
        raise SystemExit(1)
    print(json.dumps(read_names(addons_path(game)), ensure_ascii=False, separators=(',', ':')))
