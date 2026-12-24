"""Group (party/raid) breakdown from synthetic combat log rows. Every name and GUID here is made up."""
import json
import time
import unittest
from pathlib import Path

import live
import live_schema
import raid_history
from combat_history import CombatHistory
from .test_combat_history import (BOSS, BOSS_UNIT, NOBODY, OWNER, PET, START, Stream, block, cast, damage_suffix,
                                 feed, spell_damage, swing, unit)

HEALER = 'Player-1-00000101'
TANK = 'Player-1-00000102'
LOCK = 'Player-1-00000103'
FELHUNTER = 'Pet-0-1-2-417-00000104'
STRANGER = 'Player-1-00000105'
STRANGER_PET = 'Pet-0-1-2-416-00000106'
LOST_PET = 'Pet-0-1-2-416-00000107'
MINE, PARTY, RAID, OUTSIDER = '0x511', '0x512', '0x514', '0x518'
PARTY_PET, OUTSIDER_PET = '0x1112', '0x1118'

OWNER_UNIT = [OWNER, 'Own-Fixturerealm', MINE, '0x0']
HEALER_UNIT = [HEALER, 'Healer-Fixturerealm', RAID, '0x0']
TANK_UNIT = [TANK, 'Tank', PARTY, '0x0']
LOCK_UNIT = [LOCK, 'Lock-Fixturerealm', RAID, '0x0']
STRANGER_UNIT = [STRANGER, 'Stranger-Elsewhere', OUTSIDER, '0x0']
BOSS_SRC = (BOSS, 'Onyxia')


def heal(src, dst, spell, name, amount, overheal, kind='SPELL_HEAL', advanced=True):
    suffix = [str(amount), str(amount), str(overheal), '0', 'nil'] if advanced else [str(amount), str(overheal), '0', 'nil']
    return [kind, *src, *dst, str(spell), name, '0x2', *(block(src[0]) if advanced else []), *suffix]


def cast_by(src, spell, name):
    return ['SPELL_CAST_SUCCESS', *src, NOBODY, 'nil', '0x80000000', '0x80000000', str(spell), name, '0x4']


def boss_hit(dst, spell, name, amount, overkill=0):
    return spell_damage(BOSS_SRC, dst, spell, name, amount, overkill=overkill, src_flags='0xa48')


def died(dst):
    return ['UNIT_DIED', NOBODY, 'nil', '0x80000000', '0x80000000', *dst, '0']


def raid_rows():
    return [
        (0, ['ENCOUNTER_START', '1084', 'Onyxia', '9', '40']),
        (1, cast('SPELL_CAST_SUCCESS', 116, 'Frostbolt', src=(OWNER, 'Own-Fixturerealm'))),
        (1.1, spell_damage((OWNER, 'Own-Fixturerealm'), BOSS_UNIT, 116, 'Frostbolt', 1000)),
        (2, spell_damage((TANK, 'Tank'), BOSS_UNIT, 23922, 'Shield Slam', 800, src_flags=PARTY)),
        (2.5, swing((TANK, 'Tank'), BOSS_UNIT, 300, src_flags=PARTY)),
        (3, cast_by(HEALER_UNIT, 10329, 'Heal')),
        # 1000 healed with 300 overheal (advanced block adds baseAmount), then a plain 500 periodic tick.
        (3.1, heal(HEALER_UNIT, TANK_UNIT, 10329, 'Heal', 1000, 300)),
        (4, heal(HEALER_UNIT, TANK_UNIT, 10929, 'Renew', 500, 0, kind='SPELL_PERIODIC_HEAL', advanced=False)),
        # The warlock's pet: its owner is the advanced block's ownerGUID.
        (5, spell_damage((FELHUNTER, 'Felhunter'), BOSS_UNIT, 19505, 'Devour Magic', 0, src_flags=PARTY_PET)[:12]
         + block(FELHUNTER, LOCK) + damage_suffix(400)),
        (5.5, ['SPELL_INTERRUPT', *unit(FELHUNTER, 'Felhunter', PARTY_PET), *BOSS_UNIT, '19647', 'Spell Lock', '0x20',
               '18392', 'Fireball', '0x4']),
        (6, ['SPELL_INTERRUPT', *TANK_UNIT, *BOSS_UNIT, '6554', 'Pummel', '0x1', '18431', 'Bellowing Roar', '0x1']),
        (6.5, ['SPELL_INTERRUPT', *TANK_UNIT, *BOSS_UNIT, '6554', 'Pummel', '0x1', '18431', 'Bellowing Roar', '0x1']),
        (7, ['SPELL_DISPEL', *HEALER_UNIT, *TANK_UNIT, '988', 'Dispel Magic', '0x2', '20800', 'Immolate', '0x4', 'DEBUFF']),
        (7.5, ['SPELL_ABSORBED', *unit(BOSS, 'Onyxia', '0xa48'), *TANK_UNIT, '18435', 'Flame Breath', '0x4',
               *HEALER_UNIT, '10901', 'Power Word: Shield', '0x2', '200', '0']),
        (8, spell_damage((LOCK, 'Lock-Fixturerealm'), BOSS_UNIT, 11661, 'Shadow Bolt', 2000, src_flags=RAID)),
        # A raid-wide breath hits four members (the healer twice) and the outsider; a sweep hits only the tank.
        (9, boss_hit(OWNER_UNIT, 18435, 'Flame Breath', 700)),
        (9, boss_hit(TANK_UNIT, 18435, 'Flame Breath', 900)),
        (9, boss_hit(HEALER_UNIT, 18435, 'Flame Breath', 600)),
        (9.5, boss_hit(HEALER_UNIT, 18435, 'Flame Breath', 600)),
        (9.6, boss_hit(STRANGER_UNIT, 18435, 'Flame Breath', 999)),
        (10, boss_hit(TANK_UNIT, 15847, 'Tail Sweep', 5000, overkill=1200)),
        (10, died(TANK_UNIT)),
        # Outsiders: their damage, heals, pet, interrupts and death must leave no trace in the raid section.
        (11, spell_damage((STRANGER, 'Stranger-Elsewhere'), BOSS_UNIT, 11366, 'Pyroblast', 7777, src_flags=OUTSIDER)),
        (11, heal(STRANGER_UNIT, STRANGER_UNIT, 10329, 'Heal', 4444, 0)),
        (11, ['SPELL_INTERRUPT', *STRANGER_UNIT, *BOSS_UNIT, '2139', 'Counterspell', '0x40', '18392', 'Fireball', '0x4']),
        (11.5, spell_damage((STRANGER_PET, 'Strangerpet'), BOSS_UNIT, 17253, 'Bite', 0, src_flags=OUTSIDER_PET)[:12]
         + block(STRANGER_PET, STRANGER) + damage_suffix(333)),
        (12, died(STRANGER_UNIT)),
        # A group pet whose owner never shows up stays out of every member's numbers.
        (12.5, swing((LOST_PET, 'Lostpet'), BOSS_UNIT, 55, src_flags=PARTY_PET)),
        (39.9, cast('SPELL_CAST_SUCCESS', 116, 'Frostbolt', src=(OWNER, 'Own-Fixturerealm'))),
        (40, spell_damage((OWNER, 'Own-Fixturerealm'), BOSS_UNIT, 116, 'Frostbolt', 1500)),
        (60, ['ENCOUNTER_END', '1084', 'Onyxia', '9', '40', '1']),
    ]


def history():
    combat = CombatHistory()
    combat.group = True
    combat.mark(START - 5, OWNER, PET, 'Onyxia’s Lair')
    return combat


def report(rows=None):
    combat = history()
    feed(combat, rows or raid_rows())
    record, = combat.pending.values()
    return record


def by_name(raid):
    return {p['name']: p for p in raid['players']}


class RaidSectionTest(unittest.TestCase):
    def test_group_flags(self):
        for flags in (MINE, PARTY, RAID, '0x514'):
            self.assertTrue(raid_history.is_member(HEALER, flags), flags)
        for flags in (OUTSIDER, '0x51c', '0x510', '0x111', 'nil', '0xzz'):
            self.assertFalse(raid_history.is_member(HEALER, flags), flags)
        self.assertFalse(raid_history.is_member(BOSS, '0xa44'))
        self.assertTrue(raid_history.is_group_pet(FELHUNTER, PARTY_PET))
        self.assertFalse(raid_history.is_group_pet(STRANGER_PET, OUTSIDER_PET))
        self.assertFalse(raid_history.is_group_pet(BOSS, '0xa48'))

    def test_members_named_without_realm(self):
        raid = report()['raid']
        self.assertEqual([p['name'] for p in raid['players']], ['Own', 'Lock', 'Tank', 'Healer'])
        self.assertEqual([p.get('self', False) for p in raid['players']], [True, False, False, False])
        self.assertEqual(raid_history.player_name('Name-Realm-Extra'), 'Name')
        self.assertEqual(raid_history.player_name('nil'), None)
        self.assertEqual(raid_history.player_name('雪' * 20), '雪' * 12)

    def test_outsiders_never_stored(self):
        record = report()
        text = json.dumps(record, ensure_ascii=False)
        for secret in ('Stranger', 'Elsewhere', 'Strangerpet', 'Fixturerealm', '7777', '4444', '333', '999',
                       'Counterspell', 'Pyroblast', 'Player-', 'Pet-', 'Creature-'):
            self.assertNotIn(secret, text)
        raid = record['raid']
        self.assertEqual(len(raid['players']), 4)
        self.assertEqual(raid['totals']['deaths'], 1)
        self.assertEqual(raid['abilities'][0][3], 3, 'the outsider is not counted among those hit')

    def test_checkpoint_holds_no_outsider_or_guid(self):
        rows = raid_rows()
        whole = report(rows)
        cut = next(i for i, (t, _) in enumerate(rows) if t >= 12.5)
        combat = history()
        feed(combat, rows[:cut])
        saved = json.dumps(combat.checkpoint(), ensure_ascii=False)
        raid = combat.checkpoint()['active'][Stream.name]['raid']
        self.assertEqual(sorted(m['name'] for m in raid['members'].values()), ['Healer', 'Lock', 'Own', 'Tank'])
        for secret in ('Stranger', 'Elsewhere', HEALER, TANK, LOCK, FELHUNTER, STRANGER, STRANGER_PET, '7777', '4444'):
            self.assertNotIn(secret, saved)
        resumed = CombatHistory()
        resumed.group = True
        resumed.restore(json.loads(saved), {Stream.name: Stream})
        feed(resumed, rows[cut:])
        record, = resumed.pending.values()
        self.assertEqual(record['raid'], whole['raid'])
        self.assertEqual(record, whole)

    def test_pet_attribution(self):
        players = by_name(report()['raid'])
        self.assertEqual((players['Lock']['damage'], players['Lock']['petDamage']), (2000, 400))
        self.assertEqual(players['Lock']['interrupts'], 1)
        self.assertEqual(players['Lock']['interrupted'], [[18392, 1]])
        self.assertEqual(report()['raid']['totals']['unattributedPetDamage'], 55)

    def test_owner_pet_by_identity(self):
        rows = raid_rows()
        rows.insert(2, (1.2, swing((PET, 'Wolf'), BOSS_UNIT, 200, src_flags='0x1111')))
        self.assertEqual(by_name(report(rows)['raid'])['Own']['petDamage'], 200)

    def test_heal_overheal_absorb(self):
        healer = by_name(report()['raid'])['Healer']
        self.assertEqual((healer['healing'], healer['overheal'], healer['absorbs']), (700 + 500, 300, 200))
        self.assertEqual((healer['dispels'], healer['casts']), (1, 1))
        totals = report()['raid']['totals']
        self.assertEqual((totals['healing'], totals['overheal'], totals['absorbs']), (1200, 300, 200))

    def test_deaths_and_killing_blow(self):
        raid = report()['raid']
        tank = by_name(raid)['Tank']
        self.assertEqual(tank['deaths'], [[15847, 10.0]])
        self.assertEqual(tank['taken'], 900 + 3800)
        self.assertEqual(tank['takenBy'], [[15847, 3800, 1], [18435, 900, 1]])
        self.assertIn([15847, 'Tail Sweep'], raid['spells'])

    def test_interrupts(self):
        tank = by_name(report()['raid'])['Tank']
        self.assertEqual((tank['interrupts'], tank['interrupted']), (2, [[18431, 2]]))
        self.assertNotIn('interrupts', by_name(report()['raid'])['Own'])

    def test_avoidable_counts(self):
        raid = report()['raid']
        self.assertEqual(raid['abilities'], [[18435, 2800, 4, 3]])
        players = by_name(raid)
        self.assertEqual(players['Healer']['avoidable'], [[18435, 2]])
        self.assertEqual(players['Tank']['avoidable'], [[18435, 1]])
        self.assertNotIn('avoidable', players['Lock'])

    def test_activity_and_pace(self):
        raid = report()['raid']
        own = by_name(raid)['Own']
        # Own casts at 1 and 39.9 (spell damage is not an action): idle is 38.9 - 2.5 plus the 20.1 s tail - 2.5.
        self.assertEqual((own['activePct'], own['casts']), (10.0, 2))
        self.assertEqual(raid['pace']['bucketSeconds'], 30)
        first = 1000 + 800 + 300 + 400 + 2000 + 55
        self.assertEqual(raid['pace']['dps'], [round(first / 30), round(1500 / 30)])
        self.assertEqual(raid['totals']['damage'], first + 1500)

    def test_solo_has_no_raid_section(self):
        rows = [(t, r) for t, r in raid_rows() if OWNER in r[1:6] or r[0].startswith('ENCOUNTER')]
        self.assertNotIn('raid', report(rows))

    def test_schema_keeps_raid_section(self):
        record = report()
        clean = live_schema.project(record, live_schema.COMBAT)
        self.assertEqual(clean['raid'], record['raid'])

    def test_companion_uploads_the_group_section(self):
        self.assertNotIn('raid', self.uploaded('')[0])  # an unknown region may be China
        self.assertNotIn('raid', self.uploaded(',"region":5')[0])
        record, upload = self.uploaded(',"region":1')
        players = by_name(record['raid'])
        self.assertEqual(sorted(players), ['Healer', 'Lock', 'Own', 'Tank'])
        self.assertEqual((players['Healer']['healing'], players['Tank']['interrupts']), (1200, 2))
        text = json.dumps(upload, ensure_ascii=False)
        for secret in ('Stranger', 'Elsewhere', HEALER, TANK, LOCK, FELHUNTER, 'Fixturerealm'):
            self.assertNotIn(secret, text)

    def uploaded(self, region):
        at = 1796400000
        st = live.State(lambda name, realm: 'id-' + name, now=lambda: at + 120, farm_owner='id-Fixture')
        st.feed_general('FLK1 fake 1 player 1/1 %s {"name":"Fixture","realm":"R"%s}' % (at, region))
        st.feed_general('FLK1 fake 2 combatIdentity 1/1 %s {"player":"%s","pet":"%s","instance":"Lair"}' % (at, OWNER, PET))
        for offset, row in raid_rows():
            stamp = time.strftime('%-m/%-d/%Y %H:%M:%S.000', time.localtime(at + 1 + int(offset)))
            text = ','.join(f'"{v}"' if ' ' in v or not v or v in ('Onyxia', 'Tank') or '-' in v and not v[0].isdigit()
                            and not v.startswith(('Player-', 'Pet-', 'Creature-')) else v for v in row)
            st.feed_combat(f'{stamp}  {text}')
        upload = live_schema.project_upload(st.snapshot(include_market=False))
        record, = upload['combat']['encounters']
        self.assertEqual(record['damage'], 2500)
        return record, upload

    def test_worst_case_size(self):
        """40 members with 12-character 3-byte names, every list full: the packed raid section stays under its cap."""
        members = [f'Player-1-{i:08X}' for i in range(45)]
        rows = [(0, ['ENCOUNTER_START', '1084', 'Onyxia', '9', '40'])]
        t = 0.0
        for i, guid in enumerate(members):
            name = '雪' * 11 + chr(0x4e00 + i) + '-Fixturerealm'
            unit_ = [guid, name, RAID, '0x0']
            t += 0.01
            rows.append((t, spell_damage((guid, name), BOSS_UNIT, 100 + i, 'x', 999999999, src_flags=RAID)))
            rows.append((t, heal(unit_, unit_, 200 + i, 'h', 999999999, 99999999)))
            rows.append((t, ['SPELL_DISPEL', *unit_, *unit_, '988', 'Dispel', '0x2', '1', 'y', '0x4', 'DEBUFF']))
            for j in range(40):
                t += 0.001
                rows.append((t, boss_hit(unit_, 1000000 + i * 100 + j, '霜' * 30, 99999999)))
                rows.append((t, ['SPELL_INTERRUPT', *unit_, *BOSS_UNIT, '6554', 'Pummel', '0x1',
                                 str(2000000 + i * 100 + j), '火' * 30, '0x1']))
                rows.append((t, cast_by(unit_, 1, 'c')))
            for j in range(raid_history.AVOIDABLE + 2):
                rows.append((t, boss_hit(unit_, 3000000 + j, '冰' * 30, 99999999)))
            for _ in range(4):
                rows.append((t, boss_hit(unit_, 4000000 + i, '死' * 30, 99999999)))
                rows.append((t, died(unit_)))
        for second in range(30, 4 * 3600 - 30, 30):
            rows.append((second, spell_damage((members[0], 'x'), BOSS_UNIT, 100, 'x', 999999999, src_flags=RAID)))
        rows.append((4 * 3600 - 1, ['ENCOUNTER_END', '1084', 'Onyxia', '9', '40', '1']))
        raid = report(rows)['raid']
        self.assertEqual(len(raid['players']), raid_history.MAX_MEMBERS)
        self.assertEqual(len(raid['spells']), raid_history.MAX_SPELL_NAMES)
        self.assertEqual(len(raid['pace']['dps']), raid_history.PACE_POINTS)
        self.assertTrue(all(len(p['deaths']) == raid_history.MAX_DEATHS and len(p['takenBy']) == 3 and
                            len(p['interrupted']) == 3 and len(p['avoidable']) == raid_history.AVOIDABLE
                            for p in raid['players']))
        clean = live_schema.project(raid, live_schema.COMBAT['raid'])
        size = len(json.dumps(clean, ensure_ascii=False, separators=(',', ':')).encode())
        limit = int(next(line for line in (Path(__file__).parents[1] / 'server/live-schema.mjs').read_text().splitlines()
                         if line.startswith('export const RAID_RECORD_BYTES')).split('=')[1])
        # The stored row also carries the encounter header (key, names, times), well under 1 KB.
        self.assertLessEqual(size + 1024, limit, size)
        print(f'\nworst-case raid section: {size} bytes (row cap {limit})')


if __name__ == '__main__':
    unittest.main()
