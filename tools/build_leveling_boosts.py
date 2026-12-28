"""Build data/leveling-boosts.json from WoW Forever client tables (CSV exports of wago.tools).

usage: python3 tools/build_leveling_boosts.py <folder with the CSV files> <client build>
Tables: Item, ItemSparse, ItemSparse_zh (zhCN), ItemEffect, ItemXItemEffect, SpellEffect, SpellMisc, SpellDuration.
Only facts are kept: item ID, names, required level, what it raises, by how much and for how long.
"""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

folder, build = Path(sys.argv[1]), sys.argv[2]
STATS = {'0': 'strength', '1': 'agility', '2': 'stamina', '3': 'intellect', '4': 'spirit'}
SCHOOLS = {'126': 'spellDamage', '4': 'fireDamage', '16': 'frostDamage', '32': 'shadowDamage', '2': 'holyDamage', '8': 'natureDamage'}
FOOD_XP_SPELL = '1243969'


def rows(name):
    with open(folder / f'{name}.csv', encoding='utf-8-sig', newline='') as file:
        yield from csv.DictReader(file)


def raised(effect):
    aura, misc = effect['EffectAura'], effect['EffectMiscValue_0']
    if aura == '29':
        return STATS.get(misc)
    if aura == '13':
        return SCHOOLS.get(misc)
    return {'34': 'health', '85': 'manaPer5', '99': 'attackPower', '135': 'healing', '290': 'critPercent'}.get(aura)


kinds = {row['ID']: row['SubclassID'] for row in rows('Item') if row['ClassID'] == '0'}
item_effects = {row['ID']: row['SpellID'] for row in rows('ItemEffect')}
spells = defaultdict(list)
for row in rows('ItemXItemEffect'):
    spells[row['ItemID']].append(item_effects.get(row['ItemEffectID']))
effects = defaultdict(list)
for row in rows('SpellEffect'):
    effects[row['SpellID']].append(row)
durations = {row['ID']: int(row['Duration']) // 1000 for row in rows('SpellDuration')}
seconds = {row['SpellID']: durations.get(row['DurationIndex']) for row in rows('SpellMisc')}
chinese = {row['ID']: row['Display_lang'] for row in rows('ItemSparse_zh')}


def elixir(spell):
    found = {raised(row): float(row['EffectBasePointsF']) for row in effects[spell] if raised(row)}
    return found, seconds.get(spell)


def food(spell):
    # Eating for 10 seconds triggers Well Fed. The amount is on the eating effect, not on the buff.
    ticks = [row for row in effects[spell] if row['EffectAura'] == '227']
    if not ticks:
        return {}, None
    buff = ticks[0]['EffectTriggerSpell']
    amount = float(ticks[0]['EffectBasePointsF'])
    return {raised(row): amount for row in effects[buff] if raised(row)}, seconds.get(buff)


def find(ids, read):
    for spell in ids:
        todo, seen = [spell], set()
        while todo:
            one = todo.pop()
            if not one or one in seen or len(seen) > 6:
                continue
            seen.add(one)
            stats, length = read(one)
            if stats and length:
                return stats, length
            todo += [row['EffectTriggerSpell'] for row in effects[one] if row['EffectTriggerSpell'] != '0']
    return {}, None


# A shared stat alone can hide another aura on one elixir. Compare the whole buff,
# ignoring its duration and required level, which are shown beside each item.
groups = defaultdict(list)
items = []
for row in rows('ItemSparse'):
    kind = {'2': 'elixir', '5': 'food'}.get(kinds.get(row['ID']))
    level = int(row['RequiredLevel'] or 0)
    # Bound items can't be bought.
    if not kind or level >= 60 or row['Bonding'] != '0':
        continue
    stats, length = find(spells[row['ID']], elixir if kind == 'elixir' else food)
    if not length or length < 600 or 'Endless' in row['Display_lang'] or 'Expiring' in row['Display_lang']:
        continue
    stats = {key: int(value) if value == int(value) else value for key, value in stats.items() if value > 0}
    if stats:
        signatures = []
        for spell in spells[row['ID']]:
            if kind == 'food':
                signatures.extend(effect['EffectTriggerSpell'] for effect in effects[spell] if effect['EffectAura'] == '227')
            else:
                signatures.extend(tuple(effect[key] for key in ('Effect', 'EffectAura', 'EffectMiscValue_0',
                                  'EffectMiscValue_1', 'EffectBasePointsF', 'EffectTriggerSpell')) for effect in effects[spell])
        if signatures:
            groups[kind, tuple(sorted(stats.items())), tuple(sorted(signatures))].append(int(row['ID']))
        items.append([int(row['ID']), kind, level, length // 60, stats, row['Display_lang'], chinese.get(row['ID']) or row['Display_lang']])
items.sort(key=lambda row: (row[1], row[2], row[0]))
xp = float(effects[FOOD_XP_SPELL][0]['EffectBasePointsF'])
out = Path(__file__).resolve().parent.parent / 'data/leveling-boosts.json'
head = json.dumps({'source': f'WoW Forever client {build} (wago.tools)', 'foodXpPercent': xp}, ensure_ascii=False)[:-1]
same = [sorted(ids) for ids in groups.values() if len(ids) > 1]
head += ',\n"sameEffect": ' + json.dumps(sorted(same), separators=(',', ':'))
out.write_text(head + ',\n"items": [\n' + ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':')) for row in items) + '\n]}\n', encoding='utf-8')
print(len(items), 'items, food experience', xp)
