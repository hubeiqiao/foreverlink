"""Read private settings and discover a single player from local game saves."""
from dataclasses import dataclass, field
import json
import os
import re
from pathlib import Path
import sys
import unicodedata

from character_context import character_id, realm_key, table, text

DEFAULT_CONFIG = Path(__file__).resolve().with_name('forever.config.json')
REGIONS = {1: 'US', 2: 'KR', 3: 'EU', 4: 'TW', 5: 'CN'}


def default_game_dirs(platform, home, env):
    if platform == 'darwin':
        roots = [Path('/Applications'), home / 'Applications']
    elif platform == 'win32':
        roots = [Path(env.get('ProgramFiles(x86)', 'C:/Program Files (x86)')),
                 Path(env.get('ProgramFiles', 'C:/Program Files'))]
    else:
        roots = [home / 'Games/battlenet/drive_c/Program Files (x86)',
                 home / '.wine/drive_c/Program Files (x86)']
    return [root / 'World of Warcraft/_forever_' for root in roots]


def find_game(value=None, *, platform=sys.platform, home=None, env=None):
    env = os.environ if env is None else env
    override = env.get('FOREVER_WOW_DIR') or value
    if override:
        folder = Path(override).expanduser()
        candidates = [folder / '_forever_', folder]
    else:
        candidates = default_game_dirs(platform, home or Path.home(), env)
    for game in candidates:
        if (game / 'Interface/AddOns').is_dir() or (game / 'WTF/Account').is_dir():
            return game.resolve()
    raise ValueError('WoW Forever folder not found. Set FOREVER_WOW_DIR or wow_dir in forever.config.json.')


@dataclass(frozen=True)
class Config:
    game: Path
    state_dir: Path
    account: str | None = None
    name: str | None = None
    realm: str | None = None
    region: str | None = None
    origin: str | None = None
    write_token: str | None = field(default=None, repr=False)
    goals: Path | None = None


def load_config(path=DEFAULT_CONFIG, *, local=False, game=None, origin=None, legacy=False):
    path = Path(path).expanduser().resolve()
    data = json.loads(path.read_text(encoding='utf-8')) if path.is_file() else {}
    character = data.get('character') or {}
    state_dir = Path(data.get('state_dir') or '.forever-state').expanduser()
    if legacy and not path.is_file() and sys.platform == 'darwin':
        state_dir = Path.home() / 'Library/Application Support/ForeverMCP'
    mode = data.get('mode', 'local')
    if mode not in ('local', 'cloudflare'):
        raise ValueError('Set mode to local or cloudflare.')
    if mode == 'cloudflare' and not (local or origin or data.get('worker_origin')):
        raise ValueError('Set worker_origin or finish npm run deploy.')
    wow = data.get('wow_dir')
    origin = None if local else origin or (data.get('worker_origin') if data.get('mode') == 'cloudflare' else None)
    return Config(Path(game).expanduser().resolve() if game else find_game(path.parent / Path(wow).expanduser() if wow else None),
                  (path.parent / state_dir).resolve(), data.get('account'), character.get('name'),
                  character.get('realm'), data.get('region'), origin, data.get('write_token'),
                  path.with_name('goals.json'))


@dataclass(frozen=True)
class Player:
    saved: Path
    name: str
    realm: str
    key: str
    bucket: str
    region: str | None
    info: dict = field(repr=False)

    @property
    def id(self):
        return character_id(self.saved, self.key, self.bucket)

    def matches(self, name, realm):
        return unicodedata.normalize('NFC', name) == self.name and realm_key(realm) == realm_key(self.realm)


def bag_keys(saved, read):
    rows = table(read(saved / 'BagBrother.lua').get('BrotherBags'))
    return [(text(key), text(bucket), row) for bucket, chars in rows.items() for key, row in table(chars).items()
            if isinstance(key, str) and isinstance(bucket, str) and isinstance(row, dict) and 'level' in row]


def identity(saved, read):
    last = table(table(read(saved / 'ForeverLink.lua').get('ForeverLinkDB')).get('last'))
    entry = table(last.get('player'))
    try:
        data = json.loads(entry['body'].encode('latin-1').decode('utf-8'))
        if isinstance(data.get('name'), str) and isinstance(data.get('realm'), str):
            return data, int(entry['t'])
    except (KeyError, AttributeError, TypeError, ValueError):
        pass
    return {}, 0


def client_region(game):
    try:
        settings = (game / 'WTF/Config.wtf').read_text(encoding='utf-8', errors='replace')
    except OSError:
        return None
    match = re.search(r'^SET portal "(US|EU|KR|TW|CN)"', settings, flags=re.M | re.I)
    return match[1].upper() if match else None


def discover(config):
    from snapshot import read

    root = config.game / 'WTF/Account'
    candidates = []
    region_hint = config.region or client_region(config.game)
    for saved in sorted(root.glob('*/SavedVariables')):
        if config.account and saved.parent.name != config.account:
            continue
        info, last_seen = identity(saved, read)
        rows = bag_keys(saved, read)
        by_identity = {}
        for key, bucket, row in rows:
            name, _, realm = key.partition(' ')
            by_identity[(name, realm or bucket)] = (key, bucket, row.get('lastUpdate') or 0)
        for folder in saved.parent.glob('*/*/SavedVariables'):
            realm, name = folder.parent.parent.name, folder.parent.name
            explicit = folder / 'ForeverLink.lua'
            if not explicit.is_file() and (name, realm) not in by_identity:
                continue
            key, bucket, at = by_identity.get((name, realm), (name, realm, 0))
            by_identity[(name, realm)] = (key, bucket, max(at, (explicit if explicit.is_file() else folder).stat().st_mtime))
        if info:
            name, realm = info['name'], info['realm']
            matching = next((pair for pair in by_identity if pair[0] == name and realm_key(pair[1]) == realm_key(realm)), (name, realm))
            key, bucket, at = by_identity.pop(matching, (name, realm, 0))
            by_identity[(name, realm)] = (key, bucket, max(at, last_seen))
        for (name, realm), (key, bucket, at) in by_identity.items():
            name = unicodedata.normalize('NFC', name)
            if ((config.name and unicodedata.normalize('NFC', config.name) != name)
                    or (config.realm and realm_key(config.realm) != realm_key(realm))):
                continue
            region = config.region or REGIONS.get(info.get('region')) or region_hint
            player = Player(saved, name, realm, key, bucket, region,
                            info if (info.get('name'), info.get('realm')) == (name, realm) else {})
            fallback = (saved / 'BagBrother.lua').stat().st_mtime if rows else 0
            candidates.append((at, fallback, player))
    if not candidates:
        raise ValueError('No matching character save. Log in with ForeverLink enabled, then run /reload.')
    candidates.sort(key=lambda row: row[:2], reverse=True)
    if len(candidates) > 1 and candidates[0][:2] == candidates[1][:2]:
        raise ValueError('Character recency is ambiguous. Set account, character.name and character.realm in forever.config.json.')
    return candidates[0][2]
