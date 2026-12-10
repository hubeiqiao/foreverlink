"""Reduce the official combat log to owner-only encounter summaries in memory."""
from bisect import bisect_right

DAMAGE = {'SWING_DAMAGE', 'RANGE_DAMAGE', 'SPELL_DAMAGE', 'SPELL_PERIODIC_DAMAGE', 'DAMAGE_SHIELD'}
ENCOUNTERS = {'ENCOUNTER_START', 'ENCOUNTER_END'}
COMBAT_EVENTS = DAMAGE | ENCOUNTERS | {'UNIT_DIED'}
MAX_PENDING = 64
MAX_WINDOW = 4 * 3600
AFFILIATION_MINE = 0x0001
TYPE_PET = 0x1000


def damage_amount(row):
    """Read the legacy suffix or Forever's 19-field advanced block; exclude overkill."""
    swing = row[0] == 'SWING_DAMAGE'
    prefix = 9 if swing else 12
    advanced = len(row) > prefix and ('-' in row[prefix] or row[prefix] in ('0000000000000000', 'nil'))
    offset = prefix + (19 if advanced else 0)
    end = len(row) - (row[-1] in ('ST', 'AOE'))
    suffix = end - offset
    if suffix not in (9, 10, 11):
        return None
    if advanced and suffix < 10:
        return None
    amount, overkill = row[offset], row[offset + (2 if advanced else 1)]
    if not amount.isdecimal() or not overkill.lstrip('-').isdecimal():
        return None
    return max(0, int(amount) - max(0, int(overkill)))


def own_pet_flags(source, flags):
    if not source.startswith('Pet-') or not flags.startswith('0x'):
        return False
    try:
        mask = int(flags, 16)
    except ValueError:
        return False
    required = AFFILIATION_MINE | TYPE_PET
    return mask & required == required


class CombatHistory:
    def __init__(self, reliable=False):
        self.reliable = reliable
        self.times = []
        self.identity = []
        self.active = {}
        self.pending = {}

    def checkpoint(self):
        return {'times': self.times, 'identity': self.identity, 'pending': self.pending, 'active': {
            stream.name: {**encounter, 'abilities': list(encounter['abilities'].values())}
            for stream, encounter in self.active.items()
        }}

    def restore(self, checkpoint, streams):
        self.times = checkpoint['times']
        self.identity = [tuple(mark) for mark in checkpoint['identity']]
        self.pending = checkpoint['pending']
        self.active = {
            streams[name]: {**encounter, 'abilities': {(ability['pet'], ability['id']): ability
                                                       for ability in encounter['abilities']}}
            for name, encounter in checkpoint['active'].items()
        }

    def mark(self, at, player=None, pet=None, instance=None):
        # A combat file can flush later than the general log, so match identity at event time.
        values = (player, pet, instance)
        if self.identity and values == self.identity[-1]:
            return
        i = bisect_right(self.times, at)
        self.times.insert(i, at)
        self.identity.insert(i, values)
        del self.times[:-600]
        del self.identity[:-600]

    def reset(self):
        self.times.clear()
        self.identity.clear()
        self.active.clear()

    def consume(self, row, at, stream):
        i = bisect_right(self.times, at) - 1
        if i < 0:
            return False
        player, pet, instance = self.identity[i]
        kind = row[0]
        if kind == 'ENCOUNTER_START':
            self.active.pop(stream, None)
            if player and instance and len(row) >= 5 and row[1].isdigit() and row[3].isdigit():
                self.active[stream] = {'id': int(row[1]), 'encounter': row[2][:120], 'difficulty': int(row[3]),
                                       'instance': instance[:120], 'start': at, 'damage': 0, 'petDamage': 0,
                                       'petDamageObserved': False,
                                       'deaths': 0, 'petDeaths': 0, 'abilities': {}, 'ownerEvents': 0}
            return False

        encounter = self.active.get(stream)
        if not encounter:
            return False
        if not player or instance != encounter['instance'] or at - encounter['start'] > MAX_WINDOW:
            self.active.pop(stream, None)
            return False
        if kind == 'ENCOUNTER_END':
            if len(row) < 6 or row[1] != str(encounter['id']) or row[3] != str(encounter['difficulty']):
                return False
            self.active.pop(stream)
            duration = round(at - encounter['start'], 3)
            if duration <= 0 or not encounter['ownerEvents']:
                return False
            counts = encounter.pop('abilities')
            abilities = sorted(counts.values(), key=lambda r: (-r['damage'], r['id']))[:8]
            key = f"{encounter['id']}:{encounter['difficulty']}:{round(encounter['start'] * 1000)}"
            self.pending[key] = {**encounter, 'key': key, 'eventTime': at, 'duration': duration,
                                 'success': row[5] == '1', 'abilities': abilities}
            if not self.reliable and len(self.pending) > MAX_PENDING:
                del self.pending[next(iter(self.pending))]
            return True

        if len(row) < 9 or at < encounter['start']:
            return False
        if kind == 'UNIT_DIED':
            if row[5] == player:
                encounter['deaths'] += 1
            elif pet and row[5] == pet:
                encounter['petDeaths'] += 1
            else:
                return False
        else:
            source = row[1]
            swing = kind == 'SWING_DAMAGE'
            p = 9 if swing else 12
            # The advanced block often describes the target. The source flags can still identify our pet.
            pet_source = bool(pet and source == pet) or (
                len(row) >= p + 29 and source.startswith(('Pet-', 'Creature-')) and row[p:p + 2] == [source, player]
            ) or own_pet_flags(source, row[3])
            if source != player and not pet_source:
                return False
            amount = damage_amount(row)
            if amount is None or (not swing and not row[9].isdigit()):
                return False
            encounter['petDamage' if pet_source else 'damage'] += amount
            if pet_source:
                encounter['petDamageObserved'] = True
            spell = 0 if swing else int(row[9])
            group = (pet_source, spell)
            counts = encounter['abilities']
            if group in counts or len(counts) < 256:
                ability = counts.setdefault(group, {'id': spell, 'name': 'Melee' if swing else row[10][:100],
                                                     'pet': pet_source, 'damage': 0})
                ability['damage'] += amount
        encounter['ownerEvents'] += 1
        return False
