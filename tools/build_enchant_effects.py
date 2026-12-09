#!/usr/bin/env python3
"""Build data/enchant_effects.json: the verified effect of every enchant ForeverLink can surface.

Forever changed many Classic enchants, so a name such as "Minor Agility" does not fix an amount.
Inputs:
  - DungeonsForeverProf recipe data from the installed AddOns folder (spell -> enchant_id, slot, reagents);
  - a JSON file of Wowhead WoW Forever spell pages, one entry per spell:
    {"13882": {"title": "... - Spell - WoW Forever", "desc": "...", "effects": ["Enchant Item: Agility +3 (849)"]}}
    captured from https://www.wowhead.com/forever/spell=<id> (the "Effect" rows and the meta description).
An enchant is verified only when Wowhead's Forever page names its enchant ID with a parseable effect and the
page's own description does not contradict it. Anything else ships with effect null and verified false.

Usage: python3 tools/build_enchant_effects.py <wowhead.json> [out.json]
"""
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'companion'))

import name_catalog  # noqa: E402

WOWHEAD = 'https://www.wowhead.com/forever/spell={}'
_EFFECT = re.compile(r'^Enchant Item(?: Temporary)?:\s*(.+?)\s*\((\d+)\)$')
_PART = re.compile(r"^(?:([A-Za-z][A-Za-z' ]*?)\s*\+(\d+)|\+(\d+)\s+([A-Za-z][A-Za-z' ]*))$")

# Enchants whose Forever value is disputed by a first-hand in-game record. They stay unverified.
CONFLICTS = {
    247: 'Wowhead WoW Forever lists Agility +3 for the bracer, boots and cloak recipes, but an in-game record of '
         'Enchant Cloak - Minor Agility (13419) showed +1 Agility. Check the tooltip in game.',
}

# Applied-enchant tooltip lines the game itself showed (zhCN client), used as a cross-check of Wowhead.
IN_GAME = {
    664: '附魔：瞄准镜（+7 伤害）', 849: '附魔：敏捷 +3', 904: '附魔：敏捷 +5', 928: '附魔：所有属性 +3',
    1887: '附魔：敏捷 +7', 2618: '附魔：敏捷 +15', 8204: '附魔：敏捷 +4', 8206: '附魔：敏捷 +10',
    8488: '附魔：攻击强度 +8，护甲 +32',
}


def stat_key(label):
    return re.sub(r'[^a-z0-9]+', '_', label.lower()).strip('_')


def parse_effect(label):
    """'Agility +3' -> ({'stat': 'agility', 'amount': 3}, '+3 Agility'); lists for several stats."""
    parts = [part.strip() for part in re.split(r',\s*|\s+and\s+', label) if part.strip()]
    stats = []
    for part in parts:
        match = _PART.match(part)
        if not match:
            return None, None
        label, amount = (match[1], match[2]) if match[1] else (match[4], match[3])
        stats.append(({'stat': stat_key(label), 'amount': int(amount)}, f'+{amount} {label.strip()}'))
    if not stats:
        return None, None
    effect = stats[0][0] if len(stats) == 1 else [row for row, _ in stats]
    return effect, ', '.join(text for _, text in stats)


def clean_description(desc):
    desc = html.unescape(desc or '')
    desc = re.split(r'\s+(?:In the [A-Za-z ]+ category\.|A spell from World of Warcraft)', desc)[0].strip()
    return desc or None


# zhCN tooltip stat names, for enchants the game itself showed.
ZH_STATS = {'敏捷': 'Agility', '力量': 'Strength', '耐力': 'Stamina', '智力': 'Intellect', '精神': 'Spirit',
            '所有属性': 'All Stats', '攻击强度': 'Attack Power', '护甲': 'Armor'}


def parse_in_game(line):
    body = re.sub(r'^附魔[：:]\s*', '', line)
    scope = re.fullmatch(r'瞄准镜（\+(\d+) 伤害）', body)
    if scope:
        return {'special': 'Scope', 'description': f'+{scope[1]} damage on a bow or gun'}, f'Scope: +{scope[1]} ranged weapon damage'
    parts = []
    for part in re.split(r'[，,]\s*', body):
        match = re.fullmatch(r'(\S+) \+(\d+)', part.strip())
        if not match or match[1] not in ZH_STATS:
            return None, None
        parts.append(f'{ZH_STATS[match[1]]} +{match[2]}')
    return parse_effect(', '.join(parts))


def contradicts(effect, desc):
    """True when a single-stat description names a different amount than the effect."""
    if not isinstance(effect, dict) or 'amount' not in effect or not desc:
        return False
    numbers = {int(n) for n in re.findall(r'(?:\+|by )(\d+)', desc)}
    return bool(numbers) and effect['amount'] not in numbers


def recipe_rows(addons):
    rows = []
    path = addons / 'DungeonsForeverProf/Data/Recipes/enchanting.lua'
    body = path.read_text(encoding='utf-8', errors='replace')
    for entry in name_catalog._RECIPE_ROW.finditer(body):
        row = entry[2]
        spell = re.search(r'\bspellID\s*=\s*(\d+)', row)
        enchant = re.search(r'\bstats\s*=\s*\{[^{}]*\benchant_id\s*=\s*(\d+)', row)
        if not spell or not enchant or int(enchant[1]) <= 0:
            continue
        slot = re.search(r'\benchantSlot\s*=\s*' + name_catalog._STRING, row)
        learned = re.search(r'\blearnedAt\s*=\s*(\d+)', row)
        reagents = [[int(item), int(count)] for count, item in
                    re.findall(r'\{\s*count\s*=\s*(\d+),\s*itemID\s*=\s*(\d+)\s*\}', row)]
        rows.append({'spell': int(spell[1]), 'enchant': int(enchant[1]), 'slot': slot[1] if slot else None,
                     'profession': 'enchanting', 'learnedAt': int(learned[1]) if learned else None, 'reagents': reagents})
    for enchant, (spell, _item, slot) in name_catalog._ITEM_ENCHANTS.items():
        rows.append({'spell': spell, 'enchant': enchant, 'slot': slot, 'profession': None, 'learnedAt': None, 'reagents': []})
    return rows


def build(addons, pages):
    prof_en = name_catalog.locale_names(addons / 'DungeonsForeverProf/Data/Locales/enUS.lua')
    catalog = name_catalog.read_names(addons)['enchants']
    rows = recipe_rows(addons)
    known = {row['spell'] for row in rows}
    for enchant, record in catalog.items():
        for item in [record, *record.get('variants', {}).values()]:
            if item['spell'] not in known:
                rows.append({'spell': item['spell'], 'enchant': enchant, 'slot': item.get('slot'),
                             'profession': None, 'learnedAt': None, 'reagents': []})
                known.add(item['spell'])

    spells, evidence = {}, {}
    for row in sorted(rows, key=lambda r: r['spell']):
        page = pages.get(str(row['spell'])) or {}
        title = re.sub(r'\s+-\s+Spell\s+-\s+WoW Forever$', '', page.get('title') or '') or None
        name = prof_en['spell'].get(row['spell']) or title
        spells[str(row['spell'])] = {k: v for k, v in {**row, 'name': name}.items() if k != 'spell'}
        found = [(m[1], int(m[2])) for m in (_EFFECT.match(html.unescape(e)) for e in page.get('effects', [])) if m]
        evidence.setdefault(row['enchant'], []).append((row['spell'], page, found))

    enchants = {}
    for enchant, seen in sorted(evidence.items()):
        out = {'effect': None, 'text': None, 'verified': False, 'spells': sorted(s for s, _, _ in seen)}
        labels = {label for _, _, found in seen for label, eid in found if eid == enchant}
        other = sorted({eid for _, _, found in seen for _, eid in found if eid != enchant})
        source = next((s for s, _, found in seen if any(eid == enchant for _, eid in found)), None)
        if enchant in CONFLICTS:
            out['note'] = CONFLICTS[enchant]
            out['wowhead'] = sorted(labels)
        elif not labels:
            out['note'] = ('Wowhead WoW Forever names a different enchant ID ' + ', '.join(map(str, other))
                           if other else 'No WoW Forever source with this enchant\'s effect.')
        elif len(labels) > 1:
            out['note'] = 'WoW Forever spell pages disagree: ' + '; '.join(sorted(labels))
        else:
            label = next(iter(labels))
            effect, text = parse_effect(label)
            descs = [clean_description(page.get('desc')) for s, page, _ in seen]
            if effect is None:
                desc = next((d for d in descs if d), None)
                if desc:
                    effect, text = {'special': label, 'description': desc}, desc
            if effect is None:
                out['note'] = f'Unparsed WoW Forever effect: {label}'
            elif any(contradicts(effect, d) for d in descs):
                out['note'] = 'WoW Forever effect and description disagree: ' + label
            else:
                out.update(effect=effect, text=text, verified=True, source='Wowhead WoW Forever')
            out['wowhead'] = label
        if source:
            out['url'] = WOWHEAD.format(source)
        if enchant in IN_GAME:
            out['inGame'] = IN_GAME[enchant]
            amounts = [r['amount'] for r in ([out['effect']] if isinstance(out['effect'], dict) else out['effect'] or [])
                       if 'amount' in r]
            shown = {int(n) for n in re.findall(r'\d+', IN_GAME[enchant])}
            if out['verified'] and amounts and not set(amounts) <= shown:
                out.update(effect=None, text=None, verified=False, source=None,
                           note=f"Wowhead WoW Forever lists {out['wowhead']}, the game tooltip shows {IN_GAME[enchant]}.")
            elif out['verified']:
                out['source'] = 'Wowhead WoW Forever; game tooltip'
            elif enchant not in CONFLICTS and 'wowhead' not in out:
                effect, text = parse_in_game(IN_GAME[enchant])
                if effect is not None:
                    out.update(effect=effect, text=text, verified=True, source='game tooltip')
                    out.pop('note', None)
        if not out.get('source'):
            out.pop('source', None)
        enchants[str(enchant)] = out
    return {
        'about': 'Effects of WoW Forever enchants. Built by tools/build_enchant_effects.py from Wowhead WoW Forever '
                 'spell pages (Effect: Enchant Item rows) and DungeonsForeverProf recipe data. inGame is the '
                 'tooltip line the game showed for the applied enchant. verified false means effect unknown.',
        'enchants': enchants, 'spells': spells,
    }


if __name__ == '__main__':
    from forever_config import load_config

    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    addons = load_config().game / 'Interface/AddOns'
    pages = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / 'data/enchant_effects.json'
    data = build(addons, pages)
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + '\n', encoding='utf-8')
    rows = data['enchants'].values()
    print(f"{sum(r['verified'] for r in rows)} verified, {sum(not r['verified'] for r in rows)} unknown, "
          f"{len(data['spells'])} spells")
