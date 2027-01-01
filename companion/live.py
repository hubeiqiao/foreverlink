"""Follow the WoW Forever log files while the game runs and publish live state.

Sources, all written by the game client itself:
  Logs/General.log      ForeverLink records (C_Log.LogMessage) and native skill-up lines
  Logs/WoWCombatLog*.txt ENCOUNTER_START / ENCOUNTER_END (only when combat logging is on)
  SavedVariables/ForeverLink.lua  last record of each kind, written at /reload or logout

Nothing here reads process memory or sends input to the game.
"""
import argparse
import csv
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import unicodedata
import zlib
from dataclasses import replace
from pathlib import Path
from wow_paths import save_info, UnsafeLink
from combat_history import COMBAT_EVENTS, DAMAGE, ENCOUNTERS, RECENT_SECONDS, CombatHistory

from character_context import character_matches, number, split_character_key
from forever_config import (DEFAULT_CONFIG, REGIONS, bag_keys, discover, discover_live, identity, load_config,
                            player_body, saved_body, saved_records)
import cloud_route
import processes
from live_schema import DROP, FARM_DAYS, NATIVE_SUPPLEMENTS, OWNER_RECORD, SECTIONS, THREAT, project, project_market, project_upload
from state_files import NoRedirect, log_fault, read_json, retry_sharing, write_json
RECORD = re.compile(r'FLK1 (\S+) (\d+) (\S+) (\d+)/(\d+) (\d+) (.*)$')
PROBE = re.compile(r'FLK1 PROBE (\S+) sink=(\S+) t=(\d+)')
SKILL = re.compile(r'\[Console\] Skill (\d+) increased from (\d+) to (\d+)')
STAMP = re.compile(r'^(\d{1,2})/(\d{1,2})(?:/(\d{4}))? (\d{2}):(\d{2}):(\d{2})\.(\d+)')
EVENT_KINDS = {'loot', 'encounter', 'bosskill', 'moneyLoot', 'death'}
SCAN_SECTIONS = {'faction': 'ahScan', 'neutral': 'ahScanNeutral'}
MAX_EVENTS = 300
MAX_LOGINS = 12  # as many as Cloud keeps per character
MARKET_PUSH_SECONDS = 60
MAX_LINE = 1 << 20
CHECKPOINT_VERSION = 3  # Bump when a change makes old parser state unsafe to resume.
HELPER_RELEASE = Path(__file__).resolve().parents[1] / 'data' / 'helper-release.json'
COMPANION_VERSION = json.loads(HELPER_RELEASE.read_text(encoding='utf-8'))['version']
FARM_BATCH = 1200
COMPANION_SECTIONS = {'actionbars', 'macros', 'spellbook', 'pvp', 'achievements', 'collections'}
OWNER_SECTIONS = {'equip', 'repair', 'stats', 'pet', 'auras', 'played', 'meta', 'auctions', 'auctionResults', 'auctionPending'} | COMPANION_SECTIONS
# Storage seen only while its window is open: the last capture survives sessions and restarts.
OPENED_STORAGE = {'bank': 'items', 'mail': 'mails', 'guildbank': 'tabs'}


def readable_bank(record):
    """An unmarked empty list from a legacy log or save can mean zero readable containers."""
    if not isinstance(record, dict) or type(record.get('eventTime')) not in (int, float) or not 0 < record['eventTime'] < 1e11:
        return False
    data = record.get('data')
    items = data.get('items') if isinstance(data, dict) else None
    if not isinstance(items, list):
        return False
    if not items:
        return type(data.get('emptySlots')) is int and 0 < data['emptySlots'] < 2**53 and not data.get('gear')
    return all(isinstance(row, list) and len(row) == 2 and all(type(n) is int and 0 < n < 2**53 for n in row)
               for row in items)


def line_time(line, now):
    """Epoch seconds of a log line's local timestamp, or None. The year is assumed current."""
    m = STAMP.match(line)
    if not m:
        return None
    mon, day, year, hh, mm, ss, frac = m.groups()
    year = int(year) if year else time.localtime(now).tm_year
    try:
        t = time.mktime((year, int(mon), int(day), int(hh), int(mm), int(ss), 0, 0, -1))
    except (OverflowError, ValueError):
        return None
    if t > now + 86400:  # a December line read in January
        t = time.mktime((year - 1, int(mon), int(day), int(hh), int(mm), int(ss), 0, 0, -1))
    return round(t + int(frac) / 10 ** len(frac), 3)


class Tail:
    """Reads complete new lines from a file that may be truncated, replaced or hold NUL holes.

    Follows the pattern of Warcraft Recorder's CombatLogWatcher and Witchcraft's log carrier:
    poll the size, parse only up to the last newline, restart when the file shrinks or is
    replaced, and stop at a NUL byte (a region the client has not written yet).
    """

    NUL_PATIENCE = 20  # polls (~10 s) before a NUL run that never fills is skipped

    def __init__(self, path, from_end=False):
        self.path = Path(path)
        self.offset = None
        self.ident = None
        self.from_end = from_end
        self.resets = 0        # bumps when the file is replaced or truncated
        self.nul_at, self.nul_polls = None, 0
        self.gaps = 0
        self.anchor = b''
        self.started = False
        self.has_more = False

    def read(self):
        before = dict(vars(self))
        try:
            with self.path.open('rb') as f:
                return self._read(f)
        except FileNotFoundError:
            self.has_more = False
            if self.ident is not None:
                self.offset, self.ident = None, None
                self.resets += 1
            return []
        except OSError:
            vars(self).update(before)  # Never move past lines that were not returned.
            raise

    def matches(self, f, stat):
        if self.offset is None or (stat.st_ino, stat.st_dev) != self.ident or stat.st_size < self.offset:
            return False
        if self.anchor:
            f.seek(self.offset - len(self.anchor))
            return f.read(len(self.anchor)) == self.anchor
        return True

    def checkpoint(self):
        return {'identity': list(self.ident), 'offset': self.offset, 'anchor': self.anchor.hex(),
                'gaps': self.gaps, 'nulAt': self.nul_at, 'nulPolls': self.nul_polls}

    @classmethod
    def resume(cls, path, cursor):
        tail = cls(path)
        tail.ident, tail.offset = tuple(cursor['identity']), cursor['offset']
        tail.anchor = bytes.fromhex(cursor['anchor'])
        if type(tail.offset) is not int or tail.offset < 0 or len(tail.anchor) != min(tail.offset, 256):
            raise ValueError('invalid tail cursor')
        with path.open('rb') as f:
            if not tail.matches(f, os.fstat(f.fileno())):
                raise ValueError('log has changed')
        tail.started = True
        tail.gaps, tail.nul_at, tail.nul_polls = cursor['gaps'], cursor['nulAt'], cursor['nulPolls']
        return tail

    def _read(self, f):
        st = os.fstat(f.fileno())
        if not self.matches(f, st):
            if self.started and self.ident is not None:
                self.resets += 1
            self.offset = st.st_size if self.from_end and not self.started else 0
            self.started = True
            self.ident, self.nul_at, self.nul_polls = (st.st_ino, st.st_dev), None, 0
        while True:
            f.seek(self.offset)
            remaining = max(st.st_size - self.offset, 0)
            data = f.read(min(remaining, 8 << 20))
            self.has_more = remaining > len(data)
            nul = data.find(b'\0')
            readable = data if nul < 0 else data[:nul]
            cut = readable.rfind(b'\n') + 1
            if cut or nul < 0:
                if not cut and len(data) > MAX_LINE:
                    self.offset += len(data)
                    self.gaps += 1
                else:
                    self.offset += cut
                break
            hole = self.offset + nul
            if self.nul_at != hole:
                self.nul_at, self.nul_polls = hole, 0
            self.nul_polls += 1
            if self.nul_polls < self.NUL_PATIENCE:
                break
            self.offset = hole
            chunk = data[nul:]
            while chunk:
                zeros = len(chunk) - len(chunk.lstrip(b'\0'))
                self.offset += zeros
                if zeros < len(chunk):
                    break
                chunk = f.read(min(max(st.st_size - self.offset, 0), 8 << 20))
            self.gaps += 1
            self.nul_at, self.nul_polls = None, 0
        start = max(0, self.offset - 256)
        f.seek(start)
        self.anchor = f.read(self.offset - start)
        return [x.decode('utf-8', 'replace').rstrip('\r') for x in readable[:cut].split(b'\n') if x]


class State:
    def __init__(self, alias_fn, now=time.time, history_path=None, farm_owner=None, saved_state=None,
                 checkpoint=None, combat_streams=None, reliable_history=False):
        self.now = now
        self.alias_fn = alias_fn          # (name, realm) -> character id
        self.data = {'version': 1, 'region': None, 'characters': {}, 'probe': {}, 'sources': {}}
        self.parts = {}                   # (session, seq) -> {part: text}
        self.session_char = {}            # session -> character id
        self.pending = {}                 # session -> [record] waiting for a player record
        self.seen = {}                 # (session, seq) already applied
        self.rebuild_banks = set()     # owners whose legacy checkpoint lost a readable bank
        self.current = None               # character id of the newest session
        self.active_at = float("-inf")
        self.active_session = None
        self.live_identity = None
        self.logins = []                  # [session, character id, token, start, last record], oldest first
        self.log_session = None           # the session of the newest record, and its latest time
        self.log_at = self.ended_at = 0   # ended_at: the latest time of any session before it
        self.farm_owner = farm_owner
        self.region_override = None
        self.farm_events = {}
        self.reliable_history = reliable_history
        self.combat = CombatHistory(reliable_history)
        self.farm_location = None
        self.players = []                # recent live identity/instance changes, for combat-log attribution
        self.changed = False
        self.history_path = history_path
        self.history = {}
        self.history_dirty = False
        self.history_expires = None
        self.history_coverage = {}
        self.market = self.market_inputs = self.history_digest = None
        if checkpoint is not None:
            self.restore(checkpoint, combat_streams)
            return
        characters = saved_state.get('characters') if isinstance(saved_state, dict) else None
        if isinstance(characters, dict):
            for cid, character in characters.items():
                if farm_owner and cid != farm_owner:
                    continue
                sections = character.get('sections') if isinstance(character, dict) else None
                for kind, rows in OPENED_STORAGE.items():
                    sec = sections.get(kind) if isinstance(sections, dict) else None
                    if (isinstance(sec, dict) and type(sec.get('eventTime')) in (int, float)
                            and isinstance(sec.get('data'), dict) and isinstance(sec['data'].get(rows), list)
                            and (kind != 'bank' or readable_bank(sec))):
                        self.char(cid)['sections'][kind] = sec
                        if saved_state.get('currentCharacter') == cid:
                            self.current = cid
        self.read_history()
        newest = 0
        for cid, houses in self.history.items():
            self.char(cid)
            for slot in houses.values():
                sec = slot['latest']
                if sec['eventTime'] > newest:
                    newest, self.current = sec['eventTime'], cid

    def read_history(self):
        if not self.history_path:
            return False
        try:
            with gzip.open(self.history_path, 'rt') as f:
                picture = json.load(f)
                if not isinstance(picture, dict):
                    raise ValueError('invalid history')
                self.history = {
                    cid: {house: slot for house, slot in houses.items()
                          if house in SCAN_SECTIONS and isinstance(slot, dict)
                          and isinstance(slot.get('days'), dict) and isinstance(slot.get('latest'), dict)
                          and isinstance(slot['latest'].get('eventTime'), (int, float))}
                    for cid, houses in picture.items() if isinstance(houses, dict)
                    and (not self.farm_owner or cid == self.farm_owner)
                }
                for houses in self.history.values():
                    for slot in houses.values():
                        slot['days'] = {
                            day: {i: row for i, row in rows.items() if i.isascii() and i.isdigit()
                                  and isinstance(row, list) and len(row) == 4
                                  and type(row[0]) is int and type(row[3]) is int}
                            for day, rows in slot['days'].items() if day.isascii() and day.isdigit()
                            and isinstance(rows, dict)
                        }
            return True
        except FileNotFoundError:
            pass
        except (OSError, EOFError, ValueError):
            print('could not read local auction history', file=sys.stderr)
        return False

    def checkpoint(self):
        # The auction history has its own file. Do not write up to 60 days of it again with every new log line.
        saved = self.history and self.history_path and not self.history_dirty
        # Without the key, a helper before 0.4.77 starts over from the logs. It cannot run on an empty value.
        history = {} if saved else {'history': self.history, 'historyDirty': self.history_dirty}
        return {
            'data': {key: value for key, value in self.data.items() if key != 'probe'}, 'current': self.current, 'activeSession': self.active_session,
            'activeAt': None if self.active_at == float('-inf') else self.active_at,
            'parts': [[*key, started, header, list(parts.items())]
                      for key, (started, header, parts) in self.parts.items()],
            'seen': list(self.seen), 'sessionCharacters': self.session_char, 'pending': self.pending,
            'farmEvents': self.farm_events, 'farmLocation': self.farm_location, 'players': self.players,
            'combat': self.combat.checkpoint(), 'logins': self.logins, 'logSession': self.log_session,
            'logAt': self.log_at, 'endedAt': self.ended_at, **history,
        }

    def restore(self, checkpoint, combat_streams):
        self.data = {**checkpoint['data'], 'probe': {}}
        for cid, character in self.data['characters'].items():
            for key in NATIVE_SUPPLEMENTS:
                character.get('recipes', {}).pop(key, None)
            sections = character.get('sections', {})
            if 'bank' in sections and not readable_bank(sections['bank']):
                del sections['bank']
                self.rebuild_banks.add(cid)
        self.current, self.active_session = checkpoint['current'], checkpoint['activeSession']
        at = checkpoint['activeAt']
        self.active_at = float('-inf') if at is None else at
        self.parts = {(session, seq): (started, tuple(header), dict(parts))
                      for session, seq, started, header, parts in checkpoint['parts']}
        self.seen = dict.fromkeys(tuple(key) for key in checkpoint['seen'])
        self.session_char, self.pending = checkpoint['sessionCharacters'], checkpoint['pending']
        self.farm_events, self.farm_location = checkpoint['farmEvents'], checkpoint['farmLocation']
        self.players = [tuple(player) for player in checkpoint['players']]
        self.combat.restore(checkpoint['combat'], combat_streams)
        self.logins, self.log_session = checkpoint.get('logins', []), checkpoint.get('logSession')  # absent up to 0.4.84
        self.log_at, self.ended_at = checkpoint.get('logAt', 0), checkpoint.get('endedAt', 0)
        if checkpoint.get('history') is not None:  # 0.4.77 and 0.4.78 saved an empty value
            self.history, self.history_dirty = checkpoint['history'], checkpoint['historyDirty']
        elif not self.read_history():
            raise ValueError('the auction history file is gone')  # start over from the logs, which still hold recent scans

    def scan(self, cid, body, meta):
        house, at = body.get('market'), body.get('at')
        if house not in SCAN_SECTIONS or type(at) is not int or at <= 0:
            return
        if at > self.now() + 60:
            return
        slot = self.history.setdefault(cid, {}).setdefault(house, {'days': {}})
        sec = {'data': body, **meta}
        if at > slot.get('latest', {}).get('data', {}).get('at', 0):
            slot['latest'] = sec
            self.history_dirty = True
            self.market_inputs = self.history_digest = None
        if not int(self.now()) // 86400 - 59 <= at // 86400 <= int(self.now()) // 86400:
            return
        rows = slot['days'].setdefault(str(at // 86400), {})
        quotes = [(i, None, p, q) for i, p, q in body['ref']]
        quotes.extend((i, low, p, q) for i, low, _, q, p, _ in body['items'])
        for i, low, ref, units in quotes:
            k = str(i)
            old = rows.get(k, [0, None])
            if at > old[0] or (at == old[0] and low is not None and old[1] is None):
                rows[k] = [at, low, ref, units]  # last observation per item per UTC day
                self.history_dirty = True
                self.market_inputs = self.history_digest = None

    def price_history(self, wanted, day_now):
        cutoff = day_now - 59
        self.history_expires = None
        self.history_coverage = {}
        for houses in self.history.values():
            for slot in houses.values():
                for key in list(slot['days']):
                    day = int(key)
                    if day < cutoff or day > day_now:
                        del slot['days'][key]
                        self.history_dirty = True
                        self.history_digest = None
                    elif self.history_expires is None or day + 60 < self.history_expires:
                        self.history_expires = day + 60
        out = {}
        for house, slot in self.history.get(self.current, {}).items():
            eligible = {int(i) for rows in slot['days'].values() for i, row in rows.items() if row[3] > 0}
            series = {}
            limit = min(512, max(128, len(eligible & wanted)))
            selected = sorted(eligible, key=lambda i: (i not in wanted, i))[:limit]
            self.history_coverage[house] = {'limit': limit, 'wanted': len(eligible & wanted),
                                            'missingWanted': len((eligible & wanted) - set(selected))}
            for i in selected:
                series[i] = [[int(d), *rows[str(i)][1:]] for d, rows in sorted(slot['days'].items()) if str(i) in rows]
            if series:
                out[house] = series
        return {self.current: out} if out else {}

    def market_snapshot(self):
        c = self.data['characters'].get(self.current, {})
        sections = c.get('sections', {})
        wanted = {i for i, _ in sections.get('bags', {}).get('data', {}).get('items', [])}
        for house in sections.get('auctions', {}).get('data', {}).get('houses', {}).values():
            wanted.update(row['item'] for row in house['items'])
        wanted.update(row.get('item') for row in sections.get('auctionResults', {}).get('data', {}).get('items', []))
        for prof in c.get('recipes', {}).values():
            for recipe in prof['data'].get('recipes', []):
                wanted.update(m[0] for m in recipe.get('mats', []) if isinstance(m, list) and m)
                wanted.add(recipe.get('item'))
        day = int(self.now()) // 86400
        # Character and bag/recipe inputs determine which items fit the history limit.
        inputs = (self.current, wanted)
        if self.market_inputs != inputs or (self.history_expires is not None and day >= self.history_expires):
            market = {'version': 1, 'scans': {
                cid: {SCAN_SECTIONS[house]: slot['latest'] for house, slot in houses.items()}
                for cid, houses in self.history.items()
            }, 'priceHistory': self.price_history(wanted, day)}
            if self.history_coverage:
                market['historyCoverage'] = {self.current: self.history_coverage}
            if market != {k: v for k, v in (self.market or {}).items() if k != 'generation'}:
                self.market = {**market, 'generation': time.time_ns() // 1_000_000}
            self.market_inputs = inputs
        write = self.history_dirty and self.history_path
        if write or self.history_digest is None:
            history = json.dumps(self.history, separators=(',', ':'))
            self.history_digest = hashlib.sha256(history.encode()).hexdigest()
        if write:
            tmp = self.history_path.with_suffix('.tmp')
            try:
                with gzip.open(tmp, 'wt', compresslevel=3) as f:
                    f.write(history)
                retry_sharing(tmp.replace, self.history_path)
                self.history_dirty = False
            except OSError as error:
                log_fault(error)
        return self.market

    def reset_sessions(self):
        """The client restarted (General.log emptied): forget per-session bookkeeping."""
        self.parts.clear()
        self.session_char.clear()
        self.pending.clear()
        self.seen.clear()
        self.players.clear()
        self.combat.reset()
        self.current = self.active_session = None
        self.live_identity = None
        self.active_at = float('-inf')
        self.farm_location = None

    def char(self, cid):
        return self.data['characters'].setdefault(cid, {'sections': {}, 'recipes': {}, 'events': [], 'errors': [], 'unavailable': {}})

    def touch_source(self, name, when):
        self.data['sources'].setdefault(name, {})['lastLineAt'] = when

    def feed_general(self, line):
        now = self.now()
        lt = line_time(line, now)
        m = PROBE.search(line)
        if m:
            self.probe_seen('general.log', m, lt, now)
            return
        m = RECORD.search(line)
        if m:
            self.touch_source('general.log', lt or now)
            self.record_part(m, 'general.log', lt, now)
            return
        m = SKILL.search(line)
        if m and self.current:
            skill, before, after = map(int, m.groups())
            self.add_event(self.current, {'kind': 'skillup', 'data': {'skillId': skill, 'from': before, 'to': after},
                                          'eventTime': lt, 'observedAt': now, 'source': 'general.log:console',
                                          'key': f'skill:{skill}:{after}:{lt}'})

    def feed_combat(self, line, stream=None):
        now = self.now()
        parts = line.split('  ', 1)
        if len(parts) != 2:
            return
        kind = parts[1].partition(',')[0]
        encounter = kind in ENCOUNTERS or stream in self.combat.active
        if kind not in COMBAT_EVENTS or (not encounter and (kind not in DAMAGE or not self.farm_owner or self.current != self.farm_owner)):
            return
        lt = line_time(line, now)
        if not encounter and (lt is None or not now - RECENT_SECONDS < lt <= now):
            return
        f = next(csv_reader(parts[1]))
        # China's operator bans players for storing other players' data. An unknown region may be China.
        self.combat.group = self.data['region'] not in (None, 'CN')
        if lt and now - FARM_DAYS * 86400 <= lt <= now + 60:
            if not encounter:
                if self.combat.record_recent_hit(f, lt, now, stream):
                    self.touch_source('combatlog', lt)
                    self.changed = True
            elif self.combat.consume(f, lt, stream):
                self.changed = True
        if kind not in ENCOUNTERS:
            return
        self.touch_source('combatlog', lt or now)
        if len(f) < 5:
            return
        phase = 'start' if f[0] == 'ENCOUNTER_START' else 'end'
        data = {'phase': phase, 'id': int(f[1]), 'name': f[2], 'difficulty': int(f[3]), 'size': int(f[4])}
        if phase == 'end' and len(f) > 5:
            data['success'] = f[5] == '1'
        player = next((p for p in reversed(self.players) if lt and p[0] <= lt), None)
        if player and player[2]:
            data['instance'] = player[2]
        cid = player[1] if player else self.current
        if cid is None:
            return
        self.add_event(cid, {'kind': 'encounter', 'data': data, 'eventTime': lt, 'observedAt': now,
                             'source': 'combatlog', 'key': f'enc:{phase}:{data["id"]}:{int(lt or now)}'},
                       farm=bool(data.get('instance')))

    def probe_seen(self, source, m, lt, now):
        token, sink, sent = m.group(1), m.group(2), int(m.group(3))
        p = self.data['probe']
        if p.get('token') != token:
            p.clear()
            p.update({'token': token, 'sentAt': sent, 'seen': {}})
        p['seen'][f'{sink}@{source}'] = {'lineTime': lt, 'observedAt': round(now, 3),
                                          'secondsToDisk': round(now - sent, 1)}
        self.changed = True

    def record_part(self, m, source, lt, now):
        session, seq, kind, part, total, t, chunk = m.groups()
        part, total = int(part), int(total)
        max_parts = 4096 if kind == 'ahScan' else 768
        if not 1 <= part <= total <= max_parts or len(chunk) > 1600 or len(session) > 64 or len(kind) > 40:
            return
        key = (session, int(seq))
        if key in self.seen and not (kind == 'bank' and self.session_char.get(session) in self.rebuild_banks):
            return
        cutoff = now - 60
        self.parts = {k: r for k, r in self.parts.items() if r[0] >= cutoff}
        # Bound simultaneous claims on the input buffer, including interrupted scan batches.
        reserved = sum(r[1][1] * 1600 for r in self.parts.values())
        while key not in self.parts and (len(self.parts) >= 64 or reserved + total * 1600 > 8 << 20):
            _, old, _ = self.parts.pop(next(iter(self.parts)))
            reserved -= old[1] * 1600
        _, header, parts = self.parts.setdefault(key, (now, (kind, total, t), {}))
        if header != (kind, total, t) or (part in parts and parts[part] != chunk):
            self.parts.pop(key)
            self.seen[key] = None
            if len(self.seen) > 16384:
                del self.seen[next(iter(self.seen))]
            return
        parts[part] = chunk
        if len(parts) < total:
            return
        del self.parts[key]
        self.seen[key] = None
        if len(self.seen) > 16384:
            del self.seen[next(iter(self.seen))]
        try:
            body = json.loads(''.join(parts[i] for i in range(1, int(total) + 1)))
        except (ValueError, KeyError):
            return
        rec = {'session': session, 'seq': int(seq), 'kind': kind, 'eventTime': int(t), 'lineTime': lt,
               'observedAt': round(now, 3), 'source': source, 'data': body}
        self.apply(rec)
        self.note_login(rec)

    def note_login(self, rec):
        """Remember how long each login lasted, by the token that the addon sends beside its player record.

        Characters with one first name can share an ID, and this state holds only the latest value of each kind. An
        addon session is one login of one character, so its first and last record prove whose every value between
        them is, even if lines in the middle were lost. Anything that another session overlaps is left out.
        """
        session, at, body = rec['session'], rec['eventTime'], rec['data']
        if session != self.log_session:
            self.ended_at = max(self.ended_at, self.log_at)
            self.log_session, self.log_at = session, 0
        self.log_at = max(self.log_at, at)
        for login in self.logins:
            if login[0] != session:
                login[4] = min(login[4], at - 1)
        if rec['kind'] == 'recipes' and isinstance(body, dict) and body.get('profession') == OWNER_RECORD:
            try:
                owner = json.loads(''.join(row['name'] for row in body['recipes']))
                token, since = owner['token'], owner['since']
            except (ValueError, KeyError, TypeError):
                token = since = None
            # An older session with a later time means two game clients, a changed clock or a log that is read again.
            if isinstance(token, str) and type(since) is int and self.ended_at < since <= at:
                self.logins = [login for login in self.logins if login[0] != session]
                self.logins.append([session, self.session_char.get(session), token, since, at])
        # Only the session that is still writing can go on. One that returns after another one has ended for good.
        if self.logins and self.logins[-1][0] == session and self.logins[-1][3] > self.ended_at:
            self.logins[-1][4] = max(self.logins[-1][4], at)
        self.logins = [login for login in self.logins if login[3] <= login[4]][-MAX_LOGINS:]

    def apply(self, rec):
        session, kind, body = rec['session'], rec['kind'], rec['data']
        if not isinstance(body, dict):
            return
        at = rec['eventTime']
        if kind == 'player' and isinstance(body.get('name'), str) and body['name']:
            name, realm = body['name'], body.get('realm') or ''
            if not isinstance(realm, str):
                return
            cid = self.alias_fn(name, realm)
            live = rec['source'] == 'general.log'
            newest = (at >= self.active_at or live and self.active_session is None) and (
                live or self.active_session is None)
            if newest and live:
                self.active_session = session
                self.live_identity = (name, realm)
            self.session_char[session] = cid
            if len(self.session_char) > 128:
                del self.session_char[next(iter(self.session_char))]
            if self.farm_owner and cid != self.farm_owner:
                self.pending.pop(session, None)
                if newest and live:
                    self.active_at, self.current = at, None
                    self.combat.mark(at)
                    self.players.append((at, None, None))
                    del self.players[:-MAX_EVENTS]
                    self.changed = True
                return
            if newest:
                self.active_at, self.current = at, cid
            self.data['region'] = self.region_override or REGIONS.get(body.get('region')) or self.data['region']
            body = {k: v for k, v in body.items() if k not in ('realm', 'guid')}
            if rec['source'] != 'savedvariables':
                if cid != self.farm_owner:
                    self.combat.mark(rec['eventTime'])
                inst = body.get('instance', {})
                identity = (cid, inst.get('name') if inst.get('type') in ('party', 'raid') else None)
                if not self.players or self.players[-1][1:] != identity:
                    self.players.append((rec['eventTime'], *identity))
                    del self.players[:-MAX_EVENTS]
            for queued in self.pending.pop(session, []):
                self.apply(queued)
        cid = self.session_char.get(session)
        if cid is None:
            queue = self.pending.setdefault(session, [])
            queue.append(rec)
            del queue[:-200]
            if len(self.pending) > 32:
                del self.pending[next(iter(self.pending))]
            return
        if kind == 'combatIdentity':
            if cid == self.farm_owner and rec['source'] != 'savedvariables':
                self.combat.mark(rec['eventTime'], body.get('player'), body.get('pet'), body.get('instance'))
            return
        if kind == 'threat':
            # The addon's own threat summary for one encounter; it joins that encounter's combat-log record.
            if cid == self.farm_owner and rec['source'] != 'savedvariables':
                summary = project(body, THREAT)
                if summary is not DROP and all(k in summary for k in THREAT):
                    self.combat.add_threat(summary)
                    self.changed = True
            return
        if self.farm_owner and cid != self.farm_owner:
            return
        c = self.char(cid)
        if kind in ('bank.unavailable', 'mail.unavailable', 'guildbank.unavailable'):
            return
        if kind == 'bank' and not readable_bank(rec):
            return
        if kind == 'guildbank':
            body = project(body, SECTIONS[kind])
            if body is DROP:
                return
        if kind == 'mail':
            if not isinstance(body.get('mails'), list):
                return
            body = project(body, SECTIONS['mail'])  # the upload allowlist also governs local state
        if kind in OPENED_STORAGE:
            if not isinstance(body.get(OPENED_STORAGE[kind]), list):
                return
            previous = c['sections'].get(kind)
            if previous:
                # Log timestamps can distinguish changes within the same addon second.
                recorded = previous['eventTime']
                before, after = previous.get('lineTime'), rec['lineTime']
                # A guild permission change can follow a slot update in the same log tick.
                # Keep log order on that tie. A saved replay still cannot replace the log.
                tied_log = (kind == 'guildbank' and previous.get('source') == rec['source'] == 'general.log'
                            and before == after)
                if at < recorded or (at == recorded and not tied_log and
                                     (before is None or after is None or after <= before)):
                    return
        if kind == 'quests':
            for quest in body.get('quests', []):
                for obj in quest.get('objectives', []):
                    obj.pop('text', None)  # Only objectiveText comes from the addon quest APIs.
                    if obj.get('type') not in ('monster', 'item', 'object', 'event', 'log', 'spell', 'player', 'money', 'progressbar', 'reputation'):
                        obj.pop('type', None)
        if kind == 'macros' and self.farm_owner:
            body = {'items': [{k: m[k] for k in ('id', 'scope', 'icon', 'spells', 'unresolved') if k in m and
                              (k not in ('icon',) or type(m[k]) is int)} for m in body.get('items', [])]}
        if kind == 'actionbars' and self.farm_owner:
            for slot in body.get('slots', []):
                if slot.get('type') == 'macro':
                    slot.pop('name', None)
        meta = {k: rec[k] for k in ('eventTime', 'lineTime', 'observedAt', 'source')}
        def newer(previous):
            if not previous:
                return False
            recorded = previous.get('eventTime', 0)
            return recorded > at or (recorded == at and rec['source'] == 'savedvariables'
                                     and previous.get('source') != 'savedvariables')

        if kind in EVENT_KINDS:
            self.add_event(cid, {'kind': kind, 'data': body, **meta, 'key': f'{session}:{rec["seq"]}'})
        elif kind == 'error':
            c['errors'] = (c['errors'] + [{'data': {'err': 'collector_failed'}, **meta}])[-20:]
        elif kind.endswith('.unavailable'):
            section = kind[:-12]
            if newer(c['sections'].get(section)) or newer(c['unavailable'].get(section)):
                return
            c['sections'].pop(section, None)
            c['unavailable'][section] = {'reason': 'collector_unavailable', **meta}
        elif kind == 'recipes' and body.get('profession'):
            key = str(body['profession'])
            if key.startswith('!FLK1:') or key in NATIVE_SUPPLEMENTS:  # This helper reads the native record.
                return
            if newer(c['recipes'].get(key)):
                return
            c['recipes'][key] = {'data': body, **meta}
        elif kind == 'hello':
            if newer(c.get('client')):
                return
            c['client'] = {'data': body, **meta}
        elif kind == 'ahScan':
            self.scan(cid, body, meta)
        else:
            if kind == 'prices' and body.get('market') != 'faction':
                # Neutral house reads stay apart from the faction house; reads made before any auction house
                # was opened (or by addons older than 0.2.1) may mix both houses.
                kind = 'pricesNeutral' if body.get('market') == 'neutral' else 'pricesSaved'
            prev = c['sections'].get(kind)
            if newer(prev) or newer(c['unavailable'].get(kind)):
                return
            # Keep the complete equip details for character tools in both capture paths.
            c['sections'][kind] = {'data': body, **meta}
            c['unavailable'].pop(kind, None)
            if kind in ('player', 'pos', 'equip', 'repair') and rec['source'] != 'savedvariables':
                self.add_farm_event(cid, kind, body, rec['eventTime'], f'{session}:{rec["seq"]}')
        self.changed = True

    def add_event(self, cid, ev, farm=True):
        events = self.char(cid)['events']
        if any(e.get('key') == ev['key'] for e in events):
            return
        # The combat log and the addon can both report one encounter: keep the first.
        if ev['kind'] == 'encounter':
            for e in events:
                if (e['kind'] == 'encounter' and e['data'].get('id') == ev['data'].get('id')
                        and e['data'].get('phase') == ev['data'].get('phase')
                        and abs((e.get('eventTime') or 0) - (ev.get('eventTime') or 0)) < 30):
                    if ev['source'] == e['source']:
                        continue
                    seen = e.setdefault('alsoSeenIn', [])
                    if ev['source'] not in seen:
                        seen.append(ev['source'])
                    self.changed = True
                    return
        events.append(ev)
        del events[:-MAX_EVENTS]
        if farm:
            self.add_farm_event(cid, ev['kind'], ev['data'], ev['eventTime'], ev['key'])
        if self.reliable_history and cid == self.farm_owner:
            row = self.farm_events.setdefault(ev['key'], {'kind': 'timeline', 'key': ev['key'],
                                                           'eventTime': ev['eventTime'], 'data': {}})
            row['recent'] = ev
        self.changed = True

    def add_farm_event(self, cid, kind, body, at, key):
        if cid != self.farm_owner or not at or not self.now() - FARM_DAYS * 86400 <= at <= self.now() + 60:
            return
        if kind in ('player', 'pos'):
            prior = self.farm_location or {}
            zone = body.get('zone') or body.get('map')
            if not zone:
                return
            loc = {'zone': zone}
            if kind == 'pos':
                loc['mapID'] = body.get('mapID')
                if body.get('instanceType') in ('party', 'raid'):
                    loc.update(instance=body.get('instance'), instanceID=body.get('instanceID'))
                elif 'instanceType' not in body and zone == prior.get('zone'):
                    loc.update({k: prior[k] for k in ('instance', 'instanceID') if k in prior})
            else:
                inst = body.get('instance', {})
                if inst.get('type') in ('party', 'raid'):
                    loc.update(instance=inst.get('name'), instanceID=inst.get('instanceID'))
                if zone == prior.get('zone') and loc.get('instance') == prior.get('instance') and loc.get('instanceID') == prior.get('instanceID'):
                    loc['mapID'] = prior.get('mapID')
            loc = {k: v for k, v in loc.items() if v is not None}
            if loc == prior:
                return
            self.farm_location = loc
            kind, body = 'location', loc
        elif kind == 'equip':
            # The farm timeline needs only durability samples. The equipment section keeps names and enchant text.
            items = []
            for slot, item, *extra in body.get('items', []):
                detail = extra[0] if extra else None
                if isinstance(detail, dict) and 'cur' in detail and 'max' in detail:
                    items.append([slot, item, detail.get('enchant'), detail['cur'], detail['max']])
            body = {'items': items}
        elif kind == 'loot':
            if body.get('origin', 'loot') != 'loot':
                return
            body = {k: body[k] for k in ('id', 'count', 'name', 'instance', 'vendor', 'bind') if k in body}
        elif kind in ('encounter', 'bosskill'):
            kind = 'encounter'
            body = {k: body[k] for k in ('instance',) if k in body}
        elif kind in ('moneyLoot', 'repair', 'death'):
            body = {k: body[k] for k in ('copper', 'missing') if k in body}
        else:
            return
        self.farm_events[key] = {'key': key, 'kind': kind, 'eventTime': at, 'data': body}
        if not self.reliable_history and len(self.farm_events) > FARM_BATCH:
            del self.farm_events[next(iter(self.farm_events))]

    def trim(self):
        """Shrink an upload the server refused as too large: drop the oldest history first."""
        for c in self.data['characters'].values():
            del c['events'][:-100]
            del c['errors'][:-5]
        for key in list(self.farm_events)[:-100]:
            del self.farm_events[key]
        self.changed = True

    def snapshot(self, include_market=True):
        now = self.now()
        self.data['updatedAt'] = round(now, 3)
        self.data['currentCharacter'] = self.current
        snap = {key: value for key, value in self.data.items() if key != 'probe'}
        if self.farm_events:
            snap = {**snap, 'farm': {'id': self.farm_owner, 'events': list(self.farm_events.values())}}
        if self.combat.pending:
            snap = {**snap, 'combat': {'id': self.farm_owner, 'encounters': list(self.combat.pending.values())}}
        if self.farm_owner and self.current == self.farm_owner and (taken := self.combat.recent_damage_taken(now)):
            owner = snap['characters'][self.current]
            snap['characters'] = {**snap['characters'], self.current: {**owner,
                'sections': {**owner['sections'], 'recentDamageTaken': taken}}}
        # The current login proves itself. These are the ones before it.
        ended = [login[2:] for login in self.logins if login[1] == self.current and login[0] != self.log_session]
        if ended and self.current in snap['characters']:
            snap['characters'] = {**snap['characters'], self.current: {**snap['characters'][self.current], 'logins': ended}}
        if not include_market:
            return snap
        market = self.market_snapshot()
        characters = snap['characters'].copy()
        for cid, scans in market['scans'].items():
            c = characters[cid]
            characters[cid] = {**c, 'sections': {**c['sections'], **scans}}
        return {**snap, 'characters': characters, 'priceHistory': market['priceHistory'],
                'historyCoverage': market.get('historyCoverage', {})}


def apply_saved(state, path):
    """Fallback when the live channel is not reaching disk: ForeverLink keeps the newest record
    of each kind in SavedVariables, which the client writes at /reload, logout or exit."""
    from snapshot import read_saved
    last = saved_records(read_saved(path))
    session = 'sv-%d' % int(save_info(path).st_mtime)
    player = player_body(last.get('player'))
    if not player:
        return
    name = unicodedata.normalize('NFC', player['name'])
    kinds = sorted(last, key=lambda k: (k != 'player', k))  # player first: it names the character
    for seq, kind in enumerate(kinds, 1):
        if kind in EVENT_KINDS or kind == 'combatIdentity':
            continue
        entry = last[kind]
        if kind != 'player' and (not isinstance(entry, dict) or
                                 not character_matches(entry.get('owner'), name, player['realm'])):
            continue
        body = player if kind == 'player' else saved_body(entry)
        if body is None:
            continue
        t = number(entry.get('t'))
        state.apply({'session': session, 'seq': seq, 'kind': kind, 'eventTime': int(t), 'lineTime': None,
                     'observedAt': round(state.now(), 3), 'source': 'savedvariables', 'data': body})


def csv_reader(text):
    return csv.reader([text])


def make_alias(game, player=None):
    """Use the same key as snapshot.py across live logs and addon save formats."""
    from snapshot import read_saved
    from character_context import character_id, realm_key
    from forever_config import Config

    player = player or discover(Config(game, game))
    saved = player.saved
    keys = bag_keys(saved, read_saved)

    def alias(name, realm):
        if player.matches(name, realm):
            return player.id
        name = unicodedata.normalize('NFC', name)
        for key, bucket, _ in keys:
            char, member = split_character_key(unicodedata.normalize('NFC', key))
            if char == name and realm_key(realm) == realm_key(member or bucket):
                return character_id(saved, key, bucket)
        return character_id(saved, name, realm)

    return alias, saved


class Uploader:
    def __init__(self, origin, get_token, market_ack, min_interval=2.0, *, attempts=1, pause=None):
        from sync import UploadFailure
        self.quiet_until = None
        self.live_failure = UploadFailure(pause, 'live')
        self.market_failure = UploadFailure(pause, 'market')
        if not re.fullmatch(r'https://[a-z0-9.-]+', origin):
            raise ValueError('Use the canonical HTTPS origin without a trailing slash')
        self.origin, self.get_token, self.min_interval = origin, get_token, min_interval
        self.last_sent, self.last_body, self.token = 0.0, None, None
        self.attempts = attempts
        self.market_ack = market_ack
        self.open = urllib.request.build_opener(NoRedirect).open
        self.reopen = False
        self.while_waiting = None  # called again and again while the network keeps a request waiting
        self.answered = False      # Cloud got a newer capture during the last upload
        try:
            self.last_market_digest = market_ack.read_text().strip()
        except OSError:
            self.last_market_digest = None

    def request(self, request, timeout):
        """Only the network call leaves the capture thread, so all state still belongs to that one thread."""
        if self.reopen:
            # urllib reads the system proxy when it builds an opener, and that setting may have changed since.
            self.open, self.reopen = urllib.request.build_opener(NoRedirect).open, False
        done, result, failure = threading.Event(), None, None

        def call():
            nonlocal result, failure
            try:
                result = self.open(request, timeout=timeout)
            except BaseException as error:
                failure = error
            finally:
                done.set()

        if self.while_waiting:
            threading.Thread(target=call, daemon=True).start()
            try:
                while not done.wait(0.05):
                    self.while_waiting()
            except Exception:
                done.wait()  # Never leave this upload behind for a second one to overtake.
                raise
        else:
            call()
        if failure:
            self.reopen = not isinstance(failure, urllib.error.HTTPError)
            raise failure
        return result

    def market_changed(self, digest):
        return digest != self.last_market_digest and digest != self.market_failure.rejected

    def send(self, state, market_body, market_digest):
        from sync import UPLOAD_ERRORS

        doc = project_upload(state)

        def fingerprint():
            # Cloud retries must ignore local-only fields as well as ticking timestamps.
            return hashlib.sha256(without_clock(doc if self.live_failure.path else state).encode()).hexdigest()

        market_changed = self.market_changed(market_digest)
        if self.live_failure.rejected and self.live_failure.rejected == fingerprint():
            if market_changed:
                self.send_market(market_body, market_digest)
            return None
        body = json.dumps(doc, sort_keys=True, separators=(',', ':')).encode()
        if body == self.last_body and not market_changed:
            return True
        if time.time() - self.last_sent < self.min_interval:
            return False
        if body != self.last_body:
            sent = fingerprint()  # The state can move on while the upload waits.
            try:
                self.put('/live', body)
            except (*UPLOAD_ERRORS, OSError, ValueError) as error:
                self.live_failure.record(error, sent, self.quiet_until)
                raise
            self.live_failure.clear()
            self.last_sent, self.last_body = time.time(), body
        if market_changed:
            self.send_market(market_body, market_digest)
        return True

    def send_market(self, market_body, market_digest):
        from sync import UPLOAD_ERRORS

        if self.market_changed(market_digest):
            clean_market = project_market(json.loads(market_body))
            try:
                self.put('/live/market', json.dumps(clean_market, separators=(',', ':')).encode())
            except (*UPLOAD_ERRORS, OSError, ValueError) as error:
                self.market_failure.record(error, market_digest, self.quiet_until)
                raise
            self.market_failure.clear()
            self.last_market_digest = market_digest
            self.last_market_sent = time.monotonic()
            tmp = self.market_ack.with_suffix('.sent.tmp')
            try:
                tmp.write_text(market_digest)
                retry_sharing(tmp.replace, self.market_ack)
            except OSError:
                print('could not save local market upload receipt', file=sys.stderr, flush=True)

    def put(self, path, body, *, on_success=None, headers=None, pause=None):
        from sync import send_upload

        self.answered = False
        if not self.token:
            self.token = self.get_token()
        req = urllib.request.Request(self.origin + path, body, {
            'Authorization': 'Bearer ' + self.token, 'Content-Type': 'application/json',
            'User-Agent': 'ForeverLink-live/1.0', **(headers or {})}, method='PUT')
        try:
            send_upload(self.request, req, timeout=15, attempts=self.attempts, on_success=on_success, pause=pause)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                self.token = None  # rotated token: read the Keychain again next time
            raise


HEARTBEAT_UPLOAD = 90  # Compatibility with older Workers before they advertise the fallback policy.
# Last-resort loop guards. A 153 KiB market every minute alone can use 216 MiB per day.
# The server enforces account-wide burst and byte limits across devices and transports.
LIVE_SOFT_BYTES = 512 << 20
LIVE_HARD_BYTES = 1 << 30
SLOW_INTERVAL = 120
COMBAT_PUSH_SECONDS = 30


def without_clock(state):
    """The live document without the fields that change on every heartbeat."""
    heartbeat = {k: v for k, v in (state.get('heartbeat') or {}).items() if k != 'at'}
    return json.dumps({**state, 'heartbeat': heartbeat, 'updatedAt': None}, sort_keys=True, separators=(',', ':'))


class CloudUploader(Uploader):
    def __init__(self, origin, get_token, market_ack, interval, *, usage=None, gzip_marker=None, pause=None, socket=None, renew=None, force_checkpoint=False):
        super().__init__(origin, get_token, market_ack, min_interval=0, pause=pause)
        self.interval = interval
        self.socket, self.renew = socket, renew
        self.adaptive = False
        self.closing = False
        self.force_checkpoint = force_checkpoint
        self.checkpoint_due = False
        self.checkpoint_by = 0
        self.status_poll_at = 0
        self.status_supported = True
        self.status_forbidden = 0
        self.status_degraded = False
        self.fallback_upload_at = None
        self.live_receipt = 0
        self.history_excluded = 0
        self.combat_supported = False
        self.next_combat = 0
        self.next_attempt = 0
        self.live_retry_at = 0
        self.retry_at = 0
        self.was_active = False
        self.usage_path, self.gzip_marker, self.pause = usage, gzip_marker, pause
        self.gzip = bool(gzip_marker and gzip_marker.exists())
        self.last_content, self.last_upload = None, float('-inf')
        self.stopped_day = None
        self.last_market_sent = float('-inf')
        try:
            saved = json.loads(usage.read_text()) if usage else None
        except (OSError, ValueError):
            saved = None
        self.usage = saved if isinstance(saved, dict) and type(saved.get('day')) is int and \
            type(saved.get('bytes')) is int else {'day': 0, 'bytes': 0}

    def used_today(self):
        day = int(time.time() // 86400)
        if self.usage['day'] != day:
            self.usage = {'day': day, 'bytes': 0}
        return self.usage['bytes']

    def poll_due(self, now):
        from sync import retry_after

        if self.fallback_upload_at is not None and now >= self.fallback_upload_at:
            self.fallback_upload_at = None
            return True
        if not self.socket or not self.status_supported or now < self.status_poll_at:
            return False
        self.status_poll_at = now + 120
        token = self.get_token()
        # Cloudflare's Browser Integrity Check blocks urllib's default User-Agent, so name the companion.
        request = urllib.request.Request(self.origin + '/live/status', headers={
            'Authorization': 'Bearer ' + token, 'User-Agent': 'ForeverLink-live/1.0', 'Accept': 'application/json'})
        try:
            with cloud_route.send(self.request, request, timeout=4) as response:
                status = json.loads(response.read(512))
            self.status_forbidden = 0
            if not isinstance(status, dict):
                return False
            if self.status_degraded:
                self.status_degraded = False
                print('ForeverLink Cloud fallback sync restored.', file=sys.stderr, flush=True)
            retry = status.get('retry')
            self.fallback_upload_at = now + retry + 0.25 if type(retry) is int and 0 < retry <= 30 else None
            return status.get('due') is True
        except urllib.error.HTTPError as error:
            if error.code == 403:
                self.status_forbidden = min(2, self.status_forbidden + 1)
                if self.status_forbidden == 2:
                    self.status_poll_at = now + 600
                    if not self.status_degraded:
                        self.status_degraded = True
                        print('ForeverLink Cloud fallback sync degraded: status checks returned HTTP 403. '
                              'Background uploads continue, but answers may use an older capture.',
                              file=sys.stderr, flush=True)
            else:
                self.status_forbidden = 0
            wait = retry_after(error)
            error.close()
            if error.code in (404, 405):
                self.status_supported = False
                return False
            if wait:
                self.status_poll_at = max(self.status_poll_at, now + wait)
        except (OSError, ValueError):
            self.status_forbidden = 0
        return False

    def send(self, state, market_body, market_digest):
        from sync import http_detail, paused_for, retry_after

        running = state.get('heartbeat', {}).get('gameRunning')
        active = running is True
        history_pending = any(state.get(key, {}).get(rows) for key, rows in (
            ('farm', 'events'), ('combat', 'encounters')))
        if not (active or self.was_active or history_pending):
            return None
        # Unknown process status can happen during a handoff or when detection is unavailable.
        # Cloud only accepts the expedited close path when the body explicitly says false.
        self.closing = running is False and (self.was_active or history_pending)
        self.was_active = self.was_active or active
        now = time.monotonic()
        if now < max(self.live_retry_at, self.retry_at) or paused_for(self.pause):
            return False
        connected = bool(active and self.socket and self.socket.connected)
        if connected:
            self.fallback_upload_at = None
        self.checkpoint_due = self.force_checkpoint or (self.socket is not None and (
            self.checkpoint_by == 0 or not connected and now >= self.checkpoint_by))
        requested = active and not connected and not self.checkpoint_due and self.poll_due(now)
        urgent = requested or self.checkpoint_due or (self.closing and (history_pending or self.adaptive or self.socket))
        # A finished auction scan is what the player asks about next: send it without waiting for the
        # pull interval (up to 10 minutes), at most once a minute while prices keep changing.
        if (connected and self.market_changed(market_digest) and market_body
                and now - self.last_market_sent >= MARKET_PUSH_SECONDS):
            urgent = True
        if now < self.next_attempt and not urgent:
            return False
        used = self.used_today()
        if used >= LIVE_HARD_BYTES:
            if self.stopped_day != self.usage['day']:
                self.stopped_day = self.usage['day']
                print(f'Live uploads paused until 00:00 UTC: {used >> 20} MiB sent to ForeverLink Cloud today.',
                      file=sys.stderr, flush=True)
            return None
        market_changed = self.market_changed(market_digest)
        slow = used >= LIVE_SOFT_BYTES
        try:
            if connected and not self.checkpoint_due:
                self.next_attempt = now + self.interval
                if market_changed:
                    self.send_market(market_body, market_digest)
                return None
            content = without_clock(state)
            if not (requested or self.closing) and content == self.last_content and not market_changed and (
                    self.adaptive or time.time() - self.last_upload < HEARTBEAT_UPLOAD):
                if self.checkpoint_due:
                    self.checkpoint_by = now + 60
                return None
            self.next_attempt = now + (max(self.interval, SLOW_INTERVAL) if slow else self.interval)
            if urgent or not self.adaptive or content != self.last_content:
                sent = super().send(state, market_body, market_digest)
            else:
                self.send_market(market_body, market_digest)
                return None
        except urllib.error.HTTPError as error:
            if (self.closing or self.answered) and error.code == 409 and error.url == self.origin + '/live':
                http_detail(error)
                if error.cloud_code == 'outdated_upload':
                    error.close()
                    if not self.closing:
                        self.live_failure.clear()  # The answer sent meanwhile is newer. The next capture follows it.
                        return None
                    print('Cloud skipped an outdated game-close capture. Pending history is kept locally.',
                          file=sys.stderr, flush=True)
                    return None
            if error.code in (400, 415) and self.gzip:
                self.gzip = False
                if self.gzip_marker:
                    self.gzip_marker.unlink(missing_ok=True)
            if error.code == 429 and error.url == self.origin + '/live' and getattr(error, 'cloud_code', '') == 'live_interval':
                self.live_retry_at = time.monotonic() + (retry_after(error) or 2)
                self.next_attempt = 0
                raise
            wait = paused_for(self.pause)
            if wait or error.code in (429, 503):
                # The persisted deadline uses wall time, which keeps advancing during sleep.
                # A second monotonic wait would delay recovery after the machine wakes.
                self.next_attempt = self.retry_at = 0
                if not wait:
                    self.retry_at = time.monotonic() + (retry_after(error) or 2)
            raise
        self.next_attempt = now + (max(self.interval, SLOW_INTERVAL) if slow else self.interval)
        if sent:
            if running is not None:
                self.was_active = active
            self.last_content = content
        return sent

    def push_combat(self, outbox, current):
        """Send only unacknowledged fights, even when Cloud is waiting for a socket question."""
        from sync import paused_for, permanent, retry_after

        now = time.monotonic()
        if (not self.combat_supported or current != outbox.owner or now < max(self.next_combat, self.retry_at)
                or not outbox.check_combat or paused_for(self.pause) or self.used_today() >= LIVE_HARD_BYTES):
            return
        batch = outbox.combat_batch()
        if not batch:
            return
        combat, sequences = batch
        doc = project_upload({'version': 1, 'currentCharacter': current,
                              'characters': {current: {'sections': {}}}, 'combat': combat})
        self.next_combat = now + COMBAT_PUSH_SECONDS
        try:
            self.put('/live/combat', json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode())
        except urllib.error.HTTPError as error:
            if permanent(error):
                # A rollback or refused compact payload must leave the normal /live path intact.
                self.combat_supported = False
            elif error.code in (429, 503) and not paused_for(self.pause):
                self.retry_at = now + (retry_after(error) or 2)
            raise
        outbox.acknowledge_combat(sequences, self.history_excluded)

    def put(self, path, body):
        # Confirm the stop in the actual projected body before setting the header.
        closing = path == '/live' and self.closing and json.loads(body).get('heartbeat', {}).get('gameRunning') is False

        def from_server(headers):
            value = headers.get('X-ForeverLink-Live-Interval', '')
            if path == '/live':
                self.combat_supported = headers.get('X-ForeverLink-Combat') == '1'
                if value.isascii() and value.isdigit() and len(value) <= 3 and 30 <= int(value) <= 600:
                    self.interval = int(value)
                self.adaptive = headers.get('X-ForeverLink-Pull') == '1'
                if headers.get('X-ForeverLink-Live-Checkpoint') == '1' or self.checkpoint_due:
                    self.checkpoint_by = time.monotonic() + 595
                self.force_checkpoint = False
                self.live_receipt += 1
                if closing:
                    self.was_active = False  # A later /live/market error cannot undo this receipt.
            if path in ('/live', '/live/combat'):
                excluded = headers.get('X-ForeverLink-History-Excluded') or '0'
                self.history_excluded = int(excluded) if excluded.isascii() and excluded.isdigit() and len(excluded) < 6 else 0
            if self.renew:
                self.renew(self.token, headers.get('X-ForeverLink-Upload-Token'))
                self.token = self.get_token()
            if headers.get('X-ForeverLink-Accept-Encoding') == 'gzip' and not self.gzip:
                self.gzip = True
                if self.gzip_marker:
                    try:
                        self.gzip_marker.touch()
                    except OSError:
                        pass

        data, headers = body, {}
        if self.renew:
            headers['X-ForeverLink-Key-Renewal'] = '1'
        if closing:
            headers['X-ForeverLink-Game-Closed'] = '1'
        if path == '/live' and self.checkpoint_due:
            headers['X-ForeverLink-Live-Checkpoint'] = '1'
        if self.gzip:
            data = gzip.compress(body, 6)
            headers['Content-Encoding'] = 'gzip'
        super().put(path, data, on_success=from_server, headers=headers, pause=self.pause)
        if path == '/live':
            self.last_upload = time.time()
        self.used_today()
        self.usage['bytes'] += len(data)
        if self.usage_path:
            temporary = self.usage_path.with_name(self.usage_path.name + '.tmp')
            try:
                temporary.write_text(json.dumps(self.usage))
                retry_sharing(temporary.replace, self.usage_path)
            except OSError:
                print('could not save the Cloud upload tally', file=sys.stderr, flush=True)


WINDOWS_CLIENTS = {'wow.exe', 'wowclassic.exe', 'wowforever.exe', 'wowclassicforever.exe'}
RECENT_RECORD = 120  # seconds: an addon record this fresh shows the client is running


def windows_clients(game):
    """Image names that run the client: the known names plus the executables in the game folder."""
    try:
        found = {path.name.lower() for path in Path(game).glob('*.exe')}
    except OSError:
        found = set()
    return WINDOWS_CLIENTS | found


def game_running(game, observed_at=None):
    """Use the client process when visible, and allow unknown when detection is unavailable."""
    recent = bool(observed_at) and time.time() - observed_at < RECENT_RECORD
    try:
        if sys.platform == 'win32':
            # tasklist writes in the OEM code page; image names of interest are ASCII.
            response = processes.run([processes.windows_utility('tasklist'), '/NH', '/FO', 'CSV'], capture_output=True, text=True,
                                     errors='replace', timeout=5)
            if response.returncode == 0:
                clients = windows_clients(game)
                return recent or any(row and row[0].lower() in clients
                                     for row in csv.reader(response.stdout.splitlines()))
        else:
            response = processes.run(['ps', '-ax', '-o', 'command='], capture_output=True, text=True, timeout=5)
            if response.returncode == 0 and any(line.lstrip().startswith(str(game) + os.sep)
                                                 for line in response.stdout.splitlines()):
                return True
            if sys.platform == 'darwin' and response.returncode == 0:
                return False
    except (OSError, subprocess.SubprocessError):
        pass
    return True if recent else None


def local_history(snap, prior, owner, now):
    """Keep the same owner, time window and record caps as the Worker."""
    for field, rows, limit in [('farm', 'events', 8192), ('combat', 'encounters', 256)]:
        merged = {}
        for doc in (prior, snap):
            history = (doc or {}).get(field) or {}
            if history.get('id') == owner:
                for row in history.get(rows, []):
                    if now - FARM_DAYS * 86400 <= row['eventTime'] <= now + 60:
                        known = merged.get(row['key'])
                        # A re-read encounter that gained its group breakdown replaces the copy without one.
                        if known is None or ('raid' in row and 'raid' not in known):
                            merged[row['key']] = row
        if merged:
            snap[field] = {'id': owner, rows: sorted(merged.values(), key=lambda row: row['eventTime'])[-limit:]}
        else:
            snap.pop(field, None)
    return snap


def feed(fn, lines):
    for line in lines:
        try:
            fn(line)
        except Exception as e:  # one malformed line must not stop the follower
            print(f'skipped a log line ({type(e).__name__})', file=sys.stderr, flush=True)


def restore_checkpoint(path, scope, logs, alias, options):
    try:
        checkpoint = read_json(path, compressed=True)
        if checkpoint is None or checkpoint['version'] != CHECKPOINT_VERSION or checkpoint['scope'] != scope:
            return None
        tails, combat = {}, {}
        for name, cursor in checkpoint['tails'].items():
            is_combat = name.startswith('WoWCombatLog') and name.endswith('.txt')
            if name != Path(name).name or not (is_combat or name == 'General.log'):
                return None
            tails[name] = Tail.resume(logs / name, cursor)
            if is_combat:
                combat[name] = tails[name].path
        if not isinstance(checkpoint['state'], dict):
            return None
        owner = options.get('farm_owner')
        state = State(alias, **options, checkpoint=checkpoint['state'], combat_streams=combat)
        if owner in state.rebuild_banks:
            # A legacy empty overwrote a readable bank before the saved cursor. Rebuild just
            # this owner's bank with fresh deduplication keys, leaving all other streams intact.
            replay = State(alias, farm_owner=owner, saved_state=options.get('saved_state'))
            general = tails.get('General.log')
            if general:
                history = Tail(general.path)
                while (history.offset or 0) < general.offset:
                    lines = history.read()
                    feed(replay.feed_general, (line for line in lines if ' player ' in line or ' bank ' in line))
                    if not history.has_more:
                        break
            bank = replay.char(owner)['sections'].get('bank')
            if bank:
                state.char(owner)['sections']['bank'] = bank
            state.rebuild_banks.discard(owner)
            checkpoint['savedMtime'] = None  # also reconsider the addon's owner-matched fallback
        if checkpoint.get('companionVersion') != COMPANION_VERSION:
            # A different companion parsed the combat logs so far, possibly without newer sections such as the
            # group breakdown. Read the newest combat log again (the run loop's usual first-read rule) so its
            # encounters are rebuilt. Encounter keys are stable, so the outbox and the Worker deduplicate them.
            for name in combat:
                tails.pop(name)
            state.combat.active.clear()
            state.combat.boss_streams.clear()
            state.combat.recent_hits.clear()
        return state, tails, checkpoint['tails'], checkpoint['savedMtime']
    except (OSError, EOFError, ValueError, KeyError, TypeError, AttributeError, zlib.error):
        return None  # Missing/invalid checkpoint or a log that was rotated, truncated or rewritten.


def run(game, origin, state_file, interval=0.5, once=False, *, player=None, token=None, region=None,
        cloud_interval=None, config=None, config_path=None, stop_capture=None, startup=None):
    from forever_config import Config
    from snapshot import read_saved
    from sync import NetworkStartup, StartupRetry, UPLOAD_ERRORS, http_detail, network_error, permanent, upload_token

    retry = StartupRetry(startup or NetworkStartup()) if not once else None

    player = player or discover(Config(game, state_file.parent, origin=origin))
    if config and not once:
        saved = player.saved
        config = replace(config, account=config.account or saved.parent.name)

        def alias(name, realm):
            return player.id if player.matches(name, realm) else ''
    else:
        config = None
        alias, saved = make_alias(game, player)
    try:
        saved_state = read_json(state_file)
    except (OSError, ValueError):
        print('could not read prior live state', file=sys.stderr)
        saved_state = None
    logs = game / 'Logs'
    scope = [str(logs.resolve()), str(saved.resolve()), player.id, origin, region, player.region,
             player.realm if config else None]
    checkpoint_path = state_file.with_name(state_file.name + '.checkpoint.gz')
    options = {'history_path': state_file.with_name('ah-history.json.gz'), 'farm_owner': player.id,
               'saved_state': saved_state, 'reliable_history': cloud_interval is not None}
    restored = restore_checkpoint(checkpoint_path, scope, logs, alias, options) if isinstance(saved_state, dict) else None
    if restored:
        state, tails, last_cursors, saved_mtime = restored
    else:
        state, tails, last_cursors, saved_mtime = State(alias, **options), {}, None, None
        state.data['region'] = region or player.region
    state.region_override = region
    general = tails.pop('General.log', None) or Tail(logs / 'General.log')
    combat = {tail.path: tail for tail in tails.values()}
    market_file = state_file.with_name(state_file.stem.removesuffix('-state') + '-market.json')
    uploader = Uploader(origin, lambda: upload_token(origin, token), market_file.with_suffix('.sent'),
                        attempts=3 if once else 1) if origin and cloud_interval is None else None
    live_socket = None
    outbox = None
    if origin and cloud_interval is not None:
        from cloud_client import cloud_token_reader, store_renewed_token
        from live_socket import LiveSocket
        from history_outbox import HistoryOutbox
        from sync import cloud_files, cloud_target

        target = cloud_target(origin, token)
        files = cloud_files(state_file.parent, target)
        outbox = HistoryOutbox(state_file.with_name(f'cloud-history.{target}.{player.id}.sqlite3'), player.id)
        def get_token():
            return cloud_token_reader(config_path, token)

        renew = (lambda old, new: store_renewed_token(config_path, old, new)) if config_path else None
        if not once:
            live_socket = LiveSocket(origin, get_token, state_file.with_name(f'cloud-socket-pause.{target}'), renew)
        uploader = CloudUploader(origin, get_token, market_file.with_suffix(f'.{target}-market.sent'), cloud_interval,
                                 usage=state_file.with_name(f'cloud-usage.{target}.json'),
                                 socket=live_socket, renew=renew, force_checkpoint=once, **files)
    last_market = None
    local_picture = saved_state if not uploader and isinstance(saved_state, dict) else None
    try:
        market_body = market_file.read_bytes()
    except OSError:
        market_body = None
    backoff = 0.0
    next_beat = 0.0
    saved_file = saved / 'ForeverLink.lua'
    last_save_error = None
    selected_mtime = None
    saved_player_at = 0
    checked_identity = None
    apply_error = None
    upload_due = unsaved = market_unsaved = False
    save_delay = save_at = 0

    def read_tail(tail):
        try:
            return tail.read()
        except OSError as error:
            if once:
                raise
            log_fault(error, tail.path)
            return []  # The cursor did not move, so the next pass reads the same lines.

    def read_general():
        nonlocal checked_identity
        resets = general.resets
        lines = read_tail(general)
        if general.resets != resets:
            state.reset_sessions()
            checked_identity = None
        if general.gaps:
            state.data['sources'].setdefault('general.log', {})['gaps'] = general.gaps
        feed(state.feed_general, lines)
        return lines

    def read_combat():
        initial = not combat
        fresh = []
        for p in logs.glob('WoWCombatLog*.txt'):
            if p not in combat:
                try:
                    fresh.append((p.stat().st_mtime, p))
                except OSError:
                    continue
        for i, (modified, p) in enumerate(sorted(fresh, reverse=True)):
            combat[p] = Tail(p, from_end=(initial and i > 0) or time.time() - modified > 3600)
        for p, tail in list(combat.items()):
            resets = tail.resets
            lines = read_tail(tail)
            if tail.resets != resets:
                state.combat.active.pop(p, None)
                state.combat.boss_streams.pop(p, None)
            feed(lambda line: state.feed_combat(line, p), lines)
        if outbox:
            outbox.capture(state.farm_events, state.combat.pending)

    def answer_pull():
        while not live_socket.acks.empty():
            watermark, checkpoint, excluded = live_socket.acks.get_nowait()
            outbox.acknowledge(watermark, excluded)
            uploader.live_failure.clear()
            if checkpoint:
                uploader.checkpoint_by = time.monotonic() + 595
        capture_id = live_socket.requested()
        if capture_id is not None:
            capture, watermark = outbox.attach(state.snapshot(include_market=False))
            # The event outbox carries history deltas. Only the checkpoint needs the full recent ring.
            capture['characters'] = {cid: {k: v for k, v in rows.items() if k != 'events'}
                                     for cid, rows in capture['characters'].items()}
            live_socket.respond(capture_id, project_upload(capture), watermark)
            uploader.answered = True
            if capture.get('combat'):
                # Give this receipt a chance to arrive before spending another upload.
                uploader.next_combat = time.monotonic() + COMBAT_PUSH_SECONDS

    def while_waiting():
        """Cloud waits about 2.5 s for an answer, and an upload can hang for much longer."""
        if live_socket.requests.empty() or stop_capture and stop_capture():
            return
        read_general()
        if general.has_more or state.current != player.id:
            return  # A backlog or another character: the main loop decides who is playing.
        read_combat()
        answer_pull()

    if live_socket:
        uploader.while_waiting = while_waiting

    try:
        while True:
            if stop_capture and stop_capture():
                return None
            lines = read_general()
            try:
                saved_stat = save_info(saved_file)
                last_save_error = None
            except OSError as error:
                saved_stat = None
                if not isinstance(error, FileNotFoundError):
                    reason = str(error) if isinstance(error, UnsafeLink) else type(error).__name__
                    if reason != last_save_error:
                        print(f'Could not check ForeverLink SavedVariables ({reason})', file=sys.stderr, flush=True)
                        last_save_error = reason
            if config:
                # Choose after reaching the end of the backlog, or replay could bounce between old logins.
                if general.has_more:
                    if not lines:
                        time.sleep(interval)
                    continue
                try:
                    modified = saved_stat.st_mtime_ns if saved_stat else None
                    save_changed = modified != selected_mtime
                    if save_changed:
                        saved_player_at = identity(saved, read_saved)[1] if modified is not None else 0
                    selected = None
                    # Compare two player records. BagBrother and folder mtimes only rank the disk fallback.
                    if state.active_session is not None and state.active_at >= saved_player_at:
                        claim = (state.active_session, state.live_identity, modified)
                        if state.current is None and state.live_identity and claim != checked_identity:
                            selected = discover_live(config, *state.live_identity)
                            checked_identity = claim
                    elif save_changed and modified is not None:
                        selected = discover(config)
                    if selected and (selected.id, selected.realm) != (player.id, player.realm):
                        return selected
                    selected_mtime = modified
                except (OSError, ValueError):
                    pass  # A save can briefly disappear while the game replaces it.
            # Heartbeat: lets the server tell "game closed" from "companion offline". Check again as soon as
            # addon records arrive while the game is not known to be running: Cloud uploads wait for it.
            heartbeat = time.time() >= next_beat or bool(lines) and state.data.get('heartbeat', {}).get('gameRunning') is not True
            if heartbeat:
                last_line = state.data['sources'].get('general.log', {}).get('lastLineAt')
                state.data['heartbeat'] = {'at': round(time.time(), 3), 'gameRunning': game_running(game, last_line),
                                           'companionVersion': COMPANION_VERSION}
                state.changed = True
                next_beat = time.time() + 60
            previous_mtime = saved_mtime
            try:
                if saved_stat and saved_stat.st_mtime != saved_mtime:
                    apply_saved(state, saved_file)
                    saved_mtime = saved_stat.st_mtime
                    apply_error = None
            except FileNotFoundError:
                pass
            except Exception as e:
                reason = str(e) if isinstance(e, UnsafeLink) else type(e).__name__
                if reason != apply_error:
                    print(f'could not read ForeverLink SavedVariables ({reason})', file=sys.stderr, flush=True)
                    apply_error = reason
            read_combat()
            if live_socket:
                live_socket.set_running(state.data.get('heartbeat', {}).get('gameRunning') is True)
                answer_pull()
            if state.changed:
                # An upload that is not due yet must not rewrite unchanged files on every pass.
                state.changed = False
                upload_due = unsaved = True
                snap = state.snapshot(include_market=False)
                market = state.market_snapshot()
                if market is not last_market:
                    body = json.dumps(market, ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode()
                    if last_market is None and market_body:
                        try:
                            prior = json.loads(market_body)
                            current = json.loads(body)
                            if isinstance(prior, dict) and 'generation' in prior and {
                                k: v for k, v in prior.items() if k != 'generation'
                            } == {k: v for k, v in current.items() if k != 'generation'}:
                                market['generation'] = prior['generation']
                                body = market_body
                        except (ValueError, UnicodeError):
                            pass
                    if body != market_body:
                        market_body, market_unsaved = body, True
                    # New bags, recipes or auctions only choose which past prices fit. The local file follows them at
                    # once. Cloud gets that choice with the next scan, not with this one again.
                    market_digest = hashlib.sha256('\0'.join(
                        (origin or '', state.current or '', state.history_digest)).encode()).hexdigest()
                    last_market = market
                if not uploader:
                    snap = local_history(dict(snap), local_picture, player.id, state.now())
                    local_picture = snap
                    state.farm_events.clear()
                    state.combat.pending.clear()
            cursors = {tail.path.name: tail.checkpoint() for tail in (general, *combat.values())
                       if tail.ident is not None}
            moved = cursors != last_cursors or saved_mtime != previous_mtime or heartbeat
            if (unsaved or moved) and time.monotonic() >= save_at:
                try:
                    if market_unsaved:
                        tmp = market_file.with_suffix('.tmp')
                        tmp.write_bytes(market_body)
                        retry_sharing(tmp.replace, market_file)
                        market_unsaved = False
                    if unsaved:
                        write_json(state_file, {**snap, 'cloudTarget': target} if outbox else snap)
                        unsaved = False
                    if moved:
                        # Store parser state with its cursors before uploading. A retry can resend unacknowledged
                        # farm/combat rows because the Worker deduplicates them by owner and event key.
                        write_json(checkpoint_path, {'version': CHECKPOINT_VERSION, 'companionVersion': COMPANION_VERSION,
                                                     'scope': scope, 'tails': cursors, 'state': state.checkpoint(),
                                                     'savedMtime': saved_mtime}, compressed=True)
                        last_cursors = cursors
                    save_delay = 0
                except OSError as error:
                    if once:
                        raise
                    # Memory stays ahead of the files. A restart reads the older cursors and repeats
                    # rows the Worker already deduplicates, so uploads can continue meanwhile.
                    log_fault(error)
                    last_cursors = None
                    save_delay = min(60, 2 * save_delay or 1)
                    save_at = time.monotonic() + save_delay
            if upload_due or (outbox and not once):
                if uploader and time.monotonic() >= backoff:
                    backoff = 0
                    uploader.quiet_until = retry.until if retry else None
                    try:
                        if outbox:
                            receipt = uploader.live_receipt
                            capture, watermark = outbox.attach(state.snapshot(include_market=False))
                            try:
                                sent = uploader.send(capture, market_body, market_digest)
                            except urllib.error.HTTPError as error:
                                if permanent(error) and error.url == origin + '/live' and error.code not in (401, 403):
                                    # A rejected batch must not sit at the head of the queue forever.
                                    # Keep history for a different credential or a newer capture on an owner conflict.
                                    http_detail(error)
                                    if error.cloud_code != 'outdated_upload':
                                        outbox.quarantine(watermark)
                                raise
                            finally:
                                if uploader.live_receipt != receipt:
                                    outbox.acknowledge(watermark, uploader.history_excluded)
                            if not once:
                                uploader.push_combat(outbox, state.current)
                        else:
                            sent = uploader.send(snap, market_body, market_digest)
                        if sent:
                            if retry:
                                retry.reset()
                            state.farm_events.clear()
                            state.combat.pending.clear()
                        if sent or (cloud_interval is not None and sent is None):
                            upload_due = False
                    except (*UPLOAD_ERRORS, OSError, ValueError, subprocess.CalledProcessError) as e:
                        if once:
                            raise
                        quiet = False
                        if network_error(e):
                            quiet = retry.defer()
                            if retry.delay and outbox and uploader.live_receipt == receipt:
                                # A failed connection spent no Cloud interval. Keep all server deadlines intact.
                                uploader.next_attempt = 0
                        else:
                            retry.reset()
                        code = getattr(e, 'code', None)
                        detail = http_detail(e)
                        action = '' if ', retry in ' in detail else '. Retrying.'
                        if permanent(e):
                            action = '. Skipping this payload.'
                        if not quiet:
                            print(f'Live upload failed ({detail}){action}', file=sys.stderr, flush=True)
                        if code == 413 and e.url == origin + '/live':
                            state.trim()
                        if cloud_interval is not None and isinstance(e, urllib.error.HTTPError):
                            e.close()
                        if permanent(e):
                            upload_due = code == 413
                        elif cloud_interval is None or code not in (429, 503):
                            backoff = time.monotonic() + (retry.delay or 15)
                elif not uploader:
                    upload_due = False
            if once:
                return state
            if live_socket:
                live_socket.wait_for_capture(interval)
            else:
                time.sleep(interval)
    finally:
        if live_socket:
            live_socket.stop()
        if outbox:
            outbox.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('origin', nargs='?', help='Legacy override for the HTTPS Worker origin')
    ap.add_argument('--config', type=Path, default=DEFAULT_CONFIG)
    ap.add_argument('--game', type=Path)
    ap.add_argument('--state', type=Path)
    ap.add_argument('--local', action='store_true')
    ap.add_argument('--once', action='store_true')
    args = ap.parse_args()
    os.umask(0o077)
    config = load_config(args.config, local=args.local, game=args.game, origin=args.origin, legacy=bool(args.origin))
    path = args.state or config.state_dir / 'live-state.json'
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    from sync import UPLOAD_ERRORS, upload_status

    try:
        cloud = {'cloud_interval': config.cloud_live_interval, 'config_path': config.config_path} if config.cloud else {}
        player = discover(config)
        while player is not None:
            player = run(config.game, config.origin, path, once=args.once, player=player, token=config.write_token,
                         region=config.region, config=config, **cloud)
            if args.once:
                break
    except (*UPLOAD_ERRORS, OSError, ValueError, subprocess.SubprocessError) as error:
        print(f'Live capture failed ({upload_status(error)})', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
