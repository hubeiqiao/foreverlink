"""Per-encounter breakdown for members of the owner's own party or raid, reduced in memory.

Membership comes only from the combat log's unit flags, which the client writes relative to the
player who logs: affiliation bits COMBATLOG_OBJECT_AFFILIATION_MINE 0x1, _PARTY 0x2, _RAID 0x4 and
_OUTSIDER 0x8 (https://warcraft.wiki.gg/wiki/UnitFlag). A Player- unit counts only with MINE, PARTY or
RAID set and OUTSIDER clear; everyone else is skipped before anything is stored, hashed or counted.
Pets, guardians and totems with group flags are credited to their owner when the advanced block's
owner GUID (or a SPELL_SUMMON) names a group member.

Accumulators are keyed by per-encounter salted hashes, so memory and the checkpoint never hold a GUID.
Names (realm suffix removed) are kept for members only and leave this module with the encounter
summary; nothing carries across encounters.
"""
import hashlib
import math
import os

GROUP = 0x7           # AFFILIATION_MINE | AFFILIATION_PARTY | AFFILIATION_RAID
OUTSIDER = 0x8        # AFFILIATION_OUTSIDER
CONTROL_PLAYER = 0x100
TYPE_PLAYER = 0x400
TYPE_NPC = 0x800
TYPE_OWNED = 0x1000 | 0x2000 | 0x4000   # TYPE_PET, TYPE_GUARDIAN, TYPE_OBJECT (totems, traps)
ADVANCED = 19
MAX_MEMBERS = 40
MAX_PETS = 120
MEMBER_SPELLS = 32    # damage-taken and interrupted-spell entries kept per member while the pull runs
CREATURE_SPELLS = 64  # creature abilities tracked for the avoidable-damage table
TOP = 3
AVOIDABLE = 6
MAX_DEATHS = 3
MAX_SPELL_NAMES = 96
PLAYER_NAME_BYTES = 36   # WoW names are at most 12 characters
SPELL_NAME_BYTES = 40
PACE_BUCKET = 30
PACE_POINTS = 40
IDLE_GAP = 2.5
CAST_WINDOW = 10

DAMAGE = {'SWING_DAMAGE', 'RANGE_DAMAGE', 'SPELL_DAMAGE', 'SPELL_PERIODIC_DAMAGE', 'DAMAGE_SHIELD'}
HEALS = {'SPELL_HEAL', 'SPELL_PERIODIC_HEAL'}
CASTS = {'SPELL_CAST_START', 'SPELL_CAST_SUCCESS'}
ACTIVITY = CASTS | {'SWING_MISSED', 'RANGE_MISSED', 'SWING_DAMAGE', 'RANGE_DAMAGE'}
EVENTS = HEALS | {'SPELL_INTERRUPT', 'SPELL_DISPEL', 'SPELL_ABSORBED', 'SPELL_SUMMON'}


def mask(flags):
    try:
        return int(flags, 16) if flags.startswith('0x') else 0
    except ValueError:
        return 0


def is_member(guid, flags):
    m = mask(flags)
    return guid.startswith('Player-') and bool(m & GROUP) and not m & OUTSIDER and bool(m & TYPE_PLAYER)


def is_group_pet(guid, flags):
    m = mask(flags)
    return (guid.startswith(('Pet-', 'Creature-', 'Vehicle-', 'GameObject-')) and bool(m & GROUP)
            and not m & OUTSIDER and bool(m & TYPE_OWNED) and bool(m & CONTROL_PLAYER))


def is_creature(guid, flags):
    return guid.startswith(('Creature-', 'Vehicle-')) and bool(mask(flags) & TYPE_NPC)


def guid_like(value):
    return '-' in value or value in ('0000000000000000', 'nil')


def clip(text, size):
    return text.encode()[:size].decode('utf-8', 'ignore')


def player_name(name):
    """Forever has no realms, so "Name-Realm" keeps only "Name"."""
    if not name or name == 'nil':
        return None
    return clip(name.split('-', 1)[0], PLAYER_NAME_BYTES) or None


def fresh(start):
    return {'salt': None, 'start': start, 'members': {}, 'pets': {}, 'creature': {}, 'pace': {}}


def member_state(start):
    return {'name': None, 'self': False, 'damage': 0, 'healing': 0, 'overheal': 0, 'absorbs': 0, 'taken': 0, 'takenBy': {},
            'deaths': [], 'last': None, 'kicks': 0, 'kicked': {}, 'dispels': 0, 'casts': 0,
            'activity': {'last': start, 'idle': 0.0, 'pending': None, 'seen': 0}}


def pet_state():
    return {'owner': None, 'damage': 0, 'healing': 0, 'overheal': 0, 'absorbs': 0, 'kicks': 0, 'kicked': {},
            'dispels': 0}


def advanced(row, prefix):
    if len(row) < prefix + ADVANCED or not guid_like(row[prefix]) or not guid_like(row[prefix + 1]):
        return None
    return row[prefix:prefix + ADVANCED]


def heal_amounts(row):
    """SPELL_HEAL suffix: amount, overhealing, absorbed, critical; the advanced log adds baseAmount second."""
    block = advanced(row, 12)
    offset = 12 + (ADVANCED if block else 0)
    over = offset + (2 if block else 1)
    if len(row) <= over or not row[offset].isdecimal() or not row[over].lstrip('-').isdecimal():
        return None
    amount, overheal = int(row[offset]), max(0, int(row[over]))
    return max(0, amount - overheal), min(overheal, amount)


class RaidHistory:
    """One encounter's group accumulators live in encounter['raid'] (a JSON-safe dict)."""

    def __init__(self, raid, owner, owner_pet):
        self.raid = raid
        if raid['salt'] is None:
            raid['salt'] = os.urandom(8).hex()
        self.owner = owner
        self.owner_pet = owner_pet

    def key(self, guid):
        return hashlib.blake2b((self.raid['salt'] + guid).encode(), digest_size=8).hexdigest()

    def member(self, guid, name):
        members = self.raid['members']
        k = self.key(guid)
        entry = members.get(k)
        if entry is None:
            if len(members) >= MAX_MEMBERS:
                return None
            entry = members[k] = member_state(self.raid['start'])
        if entry['name'] is None:
            entry['name'] = player_name(name)
        if guid == self.owner:
            entry['self'] = True
        return entry

    def pet(self, guid):
        pets = self.raid['pets']
        k = self.key(guid)
        if k not in pets:
            if len(pets) >= MAX_PETS:
                return None
            pets[k] = pet_state()
        return pets[k]

    def link(self, pet_guid, owner_guid):
        """Record a group pet's owner (as a salted key). Summaries credit it only to an owner seen as a member."""
        pet = self.pet(pet_guid)
        if pet is not None and owner_guid.startswith('Player-'):
            pet['owner'] = self.key(owner_guid)

    def actor(self, guid, name, flags):
        """The member or group pet behind a source unit, or None for creatures and outsiders."""
        if is_member(guid, flags):
            return self.member(guid, name)
        if is_group_pet(guid, flags):
            return self.pet(guid)
        return None

    def consume(self, row, kind, at, amount=None):
        """amount is the caller's damage_amount() for damage rows (overkill excluded)."""
        if len(row) < 9:
            return
        src, src_name, src_flags = row[1], row[2], row[3]
        dst, dst_name, dst_flags = row[5], row[6], row[7]
        offset = at - self.raid['start']
        if kind == 'UNIT_DIED':
            if is_member(dst, dst_flags):
                m = self.member(dst, dst_name)
                if m is not None and len(m['deaths']) < MAX_DEATHS:
                    spell, name = m['last'] or (None, None)
                    m['deaths'].append([spell, name, round(offset, 1)])
                if m is not None:
                    m['last'] = None
            return
        prefix = 9 if kind.startswith('SWING_') or kind == 'ENVIRONMENTAL_DAMAGE' else 12
        block = advanced(row, prefix)
        # Learn pet owners: the owner's own pet from identity, summons, and the advanced block's owner GUID.
        if self.owner_pet and self.owner and self.owner_pet in (src, dst):
            self.link(self.owner_pet, self.owner)
        if kind == 'SPELL_SUMMON':
            if is_member(src, src_flags) and is_group_pet(dst, dst_flags):
                self.member(src, src_name)
                self.link(dst, src)
            return
        if block and block[1].startswith('Player-'):
            for guid, flags in ((src, src_flags), (dst, dst_flags)):
                if guid == block[0] and is_group_pet(guid, flags):
                    self.link(guid, block[1])
        if kind in DAMAGE or kind == 'ENVIRONMENTAL_DAMAGE':
            self.damage(row, kind, block, at, offset, amount)
            return
        if kind == 'SPELL_ABSORBED':  # credited to the absorbing caster, not the source
            self.absorbed(row)
            return
        actor = self.actor(src, src_name, src_flags)
        if actor is None:
            return
        if kind in HEALS:
            amounts = heal_amounts(row)
            if amounts:
                actor['healing'] += amounts[0]
                actor['overheal'] += amounts[1]
        elif kind == 'SPELL_INTERRUPT':
            o = 12 + (ADVANCED if advanced(row, 12) else 0)
            if len(row) > o + 1 and row[o].isdigit():
                actor['kicks'] += 1
                kicked = actor['kicked']
                if row[o] in kicked or len(kicked) < MEMBER_SPELLS:
                    entry = kicked.setdefault(row[o], [clip(row[o + 1], SPELL_NAME_BYTES), 0])
                    entry[1] += 1
        elif kind == 'SPELL_DISPEL':
            actor['dispels'] += 1
        if 'activity' not in actor:
            return
        if kind == 'SPELL_CAST_SUCCESS':
            actor['casts'] += 1
        if kind in ACTIVITY:
            track_activity(actor['activity'], kind, row, at)

    def absorbed(self, row):
        """SPELL_ABSORBED: base fields, an optional spell triple, then the absorbing caster and its shield."""
        c = 9 if len(row) > 9 and guid_like(row[9]) and not row[9].isdigit() else 12
        if len(row) < c + 8 or not row[c + 7].isdecimal():
            return
        actor = self.actor(row[c], row[c + 1], row[c + 2])
        if actor is not None:
            actor['absorbs'] += int(row[c + 7])

    def damage(self, row, kind, block, at, offset, amount):
        src, src_flags, dst, dst_name, dst_flags = row[1], row[3], row[5], row[6], row[7]
        if kind == 'ENVIRONMENTAL_DAMAGE':
            o = 9 + (ADVANCED if advanced(row, 9) else 0)
            if len(row) < o + 2 or not row[o + 1].isdecimal():
                return
            amount, spell, name = int(row[o + 1]), -1, clip(row[o].title(), SPELL_NAME_BYTES)
        else:
            if amount is None:
                return
            swing = kind == 'SWING_DAMAGE'
            if not swing and not row[9].isdigit():
                return
            spell, name = (0, 'Melee') if swing else (int(row[9]), clip(row[10], SPELL_NAME_BYTES))
        group_dst = is_member(dst, dst_flags) or is_group_pet(dst, dst_flags)
        if kind != 'ENVIRONMENTAL_DAMAGE' and not group_dst:
            actor = self.actor(src, row[2], src_flags)
            if actor is not None:
                actor['damage'] += amount
                bucket = str(int(offset // PACE_BUCKET))
                self.raid['pace'][bucket] = self.raid['pace'].get(bucket, 0) + amount
                if 'activity' in actor and kind in ACTIVITY:
                    track_activity(actor['activity'], kind, row, at)
        if not is_member(dst, dst_flags):
            return
        m = self.member(dst, dst_name)
        if m is None:
            return
        m['taken'] += amount
        taken = m['takenBy']
        k = str(spell)
        if k in taken or len(taken) < MEMBER_SPELLS:
            entry = taken.setdefault(k, [name, 0, 0])
            entry[1] += amount
            entry[2] += 1
        m['last'] = [spell, name]
        if spell > 0 and kind in ('SPELL_DAMAGE', 'SPELL_PERIODIC_DAMAGE') and is_creature(src, src_flags):
            creature = self.raid['creature']
            if k in creature or len(creature) < CREATURE_SPELLS:
                entry = creature.setdefault(k, [name, 0, 0, {}])
                entry[1] += amount
                entry[2] += 1
                who = self.key(dst)
                entry[3][who] = entry[3].get(who, 0) + 1


def track_activity(state, kind, row, at):
    """Idle is the part of each gap between actions beyond IDLE_GAP; a cast start until its own success is active."""
    spell = row[9] if kind in CASTS else None
    gap = at - state['last']
    pending = state['pending']
    casting = kind == 'SPELL_CAST_SUCCESS' and pending and pending[0] == spell and at - pending[1] <= CAST_WINDOW
    if not casting and gap > IDLE_GAP:
        state['idle'] += gap - IDLE_GAP
    if kind == 'SPELL_CAST_START':
        state['pending'] = [spell, at]
    elif kind == 'SPELL_CAST_SUCCESS':
        state['pending'] = None
    state['last'] = max(state['last'], at)
    state['seen'] += 1


def active_pct(state, end, duration):
    if not state['seen']:
        return None
    idle = state['idle']
    tail = end - state['last']
    if tail > IDLE_GAP:
        idle += tail - IDLE_GAP
    return round(100 * (1 - min(idle, duration) / duration), 1)


def summarize(raid, end, duration):
    """The stored raid section: members by damage, a shared spell-name table and raid-level totals."""
    members, pets = raid['members'], raid['pets']
    named = {k: m for k, m in members.items() if m['name'] or m['damage'] or m['healing'] or m['taken']}
    if len(named) < 2:  # a group needs the owner and at least one other member
        return None
    extra = {k: pet_state() for k in named}
    unattributed = 0
    for pet in pets.values():
        target = extra.get(pet['owner'])
        if target is None:
            unattributed += pet['damage']
            continue
        for field in ('damage', 'healing', 'overheal', 'absorbs', 'kicks', 'dispels'):
            target[field] += pet[field]
        for spell, (name, count) in pet['kicked'].items():
            entry = target['kicked'].setdefault(spell, [name, 0])
            entry[1] += count

    creature = raid['creature']
    common = [(int(k), v) for k, v in creature.items() if len(v[3]) >= 2]
    common.sort(key=lambda kv: (-kv[1][1], kv[0]))
    common = common[:AVOIDABLE]
    names = {}  # spell id -> name, in priority order

    def remember(spell, name):
        if spell is not None and spell not in names and name and len(names) < MAX_SPELL_NAMES:
            names[spell] = name

    for spell, (name, *_rest) in common:
        remember(spell, name)
    players = []
    for k, m in named.items():
        p = extra[k]
        kicked = {}
        for source in (m['kicked'], p['kicked']):
            for spell, (name, count) in source.items():
                entry = kicked.setdefault(spell, [name, 0])
                entry[1] += count
        taken = sorted(((int(s), v) for s, v in m['takenBy'].items()), key=lambda kv: (-kv[1][1], kv[0]))[:TOP]
        kicks = sorted(((int(s), v) for s, v in kicked.items()), key=lambda kv: (-kv[1][1], kv[0]))[:TOP]
        avoid = [[spell, entry[3][k]] for spell, entry in common if k in entry[3]]
        row = {'name': m['name'], 'self': m['self'], 'damage': m['damage'], 'petDamage': p['damage'],
               'healing': m['healing'] + p['healing'], 'overheal': m['overheal'] + p['overheal'],
               'absorbs': m['absorbs'] + p['absorbs'],
               'deaths': [[spell, at] for spell, _, at in m['deaths']],
               'taken': m['taken'], 'takenBy': [[spell, v[1], v[2]] for spell, v in taken],
               'interrupts': m['kicks'] + p['kicks'], 'interrupted': [[spell, v[1]] for spell, v in kicks],
               'dispels': m['dispels'] + p['dispels'], 'casts': m['casts'],
               'activePct': active_pct(m['activity'], end, duration), 'avoidable': avoid}
        # Zero counts and empty lists are left out to keep the row small; the server fills them back in.
        players.append({key: value for key, value in row.items()
                        if key in ('name', 'damage') or value not in (0, [], None, False)})
        for spell, name, _ in m['deaths']:
            remember(spell, name)
        for spell, v in taken:
            remember(spell, v[0])
        for spell, v in kicks:
            remember(spell, v[0])
    players.sort(key=lambda p: (-(p['damage'] + p.get('petDamage', 0)), -p.get('healing', 0), p['name'] or ''))

    count = max(map(int, raid['pace']), default=-1) + 1
    group = max(1, math.ceil(count / PACE_POINTS))
    seconds = PACE_BUCKET * group
    dps = []
    for g in range(math.ceil(count / group)):
        total = sum(raid['pace'].get(str(i), 0) for i in range(g * group, min(count, (g + 1) * group)))
        width = min(seconds, max(0.001, duration - g * seconds))
        dps.append(round(total / width))
    totals = {'damage': sum(p['damage'] + p.get('petDamage', 0) for p in players) + unattributed,
              'healing': sum(p.get('healing', 0) for p in players),
              'overheal': sum(p.get('overheal', 0) for p in players),
              'absorbs': sum(p.get('absorbs', 0) for p in players),
              'deaths': sum(len(p.get('deaths', [])) for p in players),
              'unattributedPetDamage': unattributed}
    return {'players': players, 'totals': totals,
            'abilities': [[spell, v[1], v[2], len(v[3])] for spell, v in common],
            'pace': {'bucketSeconds': seconds, 'dps': dps},
            'spells': [[spell, name] for spell, name in names.items()]}
