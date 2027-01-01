"""Run a released parser and uploader in isolation. Intercept only the HTTP transport."""
from contextlib import nullcontext
import gzip
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from unittest.mock import Mock
import zipfile


# Pin the public tags, including the pre-directory 0.4.2 uploader. A shallow
# Actions checkout has no release objects. Fetch only the pinned commit into
# its disposable directory in that case, never import the working helper instead.
RELEASES = {
    'v0.4.2': '7cfa39fbae188eca0929227cfc869e84d9ace172',
    'v0.4.4': '17b5aa7619f1acacacdc8f872498da4b24b32a0b',
    'v0.4.9': '0ec7a2c674765871a0ada7ce1d8e32f274f58e30',
    'v0.4.10': 'a50775ef5c6427c0ed351efcddcea400564b5d17',
    'v0.4.13': 'a718d6426ecb22476edc308e5d776be4ac672edc',
    'v0.4.20': 'b6e44130e2915f7ebaa03a98c31f19b8f0838628',
    'v0.4.25': '6834311ad832be7b575783c74166fc6b1850d21e',
    'v0.4.31': 'e4e23a7dd80c5ee73f403a85a255520aa945483a',
    'v0.4.32': 'fcfb55e704e283f46de52b041304d0d681e02f06',
    'v0.4.34': '9183ed97a4051b54417dcf22811358995ab145fd',
    'v0.4.35': '4235d3ab17fc8bed28718df4828e4e3d254088f6',
    'v0.4.36': 'cdfbf96bcf47aabbc3f28589e845fcbaa3a61a61',
    'v0.4.38': '5b3fee53a2b8a29ec5116339fbf4fa60982b715f',
    'v0.4.44': '26ac576f64c68e1d8ba739d1c026585b451ef327',
    'v0.4.45': '2e8833b6cd4e758937d68e67240d7da08c55ac2c',
    'v0.4.47': '1152d6f4d4cd6697dfddf67c9d2096ac187d3096',
    'v0.4.50': '63bbc17eedb6bab048e31b689ad5b5674a7bd9b5',
    'v0.4.67': '0a4b5ba9956a507aaf17f8caa3df8186ad2b464d',
    'v0.4.79': '4b823369de86681833a70065d3664f5561cd0ac0',
    'v0.4.84': 'a5863f77f6ab27f55be145c48c0caf995aeeab6d',
}


def pinned_repo(commit, temp):
    repo = Path.cwd()
    if subprocess.run(['git', 'cat-file', '-e', commit], stderr=subprocess.DEVNULL).returncode:
        assert subprocess.check_output(['git', 'rev-parse', '--is-shallow-repository']).strip() == b'true'
        repo = temp / 'releases.git'
        subprocess.run(['git', 'init', '--bare', '-q', repo], check=True)
        subprocess.run(['git', 'fetch', '-q', '--no-tags', '--depth=1',
                        'https://github.com/hubeiqiao/foreverlink.git', commit], cwd=repo, check=True)
    return repo


def extract(tag, temp):
    commit = RELEASES[tag]
    repo = pinned_repo(commit, temp)
    paths = ['*.py'] if tag == 'v0.4.2' else ['companion', 'data']
    archive = subprocess.check_output(['git', 'archive', '--format=zip', commit, *paths], cwd=repo)
    with zipfile.ZipFile(io.BytesIO(archive)) as files:
        files.extractall(temp, [name for name in files.namelist()
                                if name.endswith('.py') or name == 'data/helper-release.json'])


def field_paths(value, prefix=''):
    # Normalize repeated rows and tuple indexes so schema and actual observation paths compare.
    if isinstance(value, dict):
        for key, child in value.items():
            path = f'{prefix}.{key}' if prefix else key
            yield path
            yield from field_paths(child, path)
    elif isinstance(value, (list, tuple)):
        for child in value:
            yield from field_paths(child, prefix)


def replay(root, temp, scenarios):
    sys.path.insert(0, str(root / 'companion' if (root / 'companion').exists() else root))
    import live
    assert Path(live.__file__).resolve().is_relative_to(root.resolve())
    observed = set()
    for scenario, lines in scenarios.items():
        uploaded = {'old-pc': 1796400000, 'reset': 1796400005, 'cast': 1796400011, 'tool': 1796400012,
                    'cast-unreadable': 1796400060, 'legacy-filtered': 1796400060,
                    'cast-close': 1796400060, 'tailoring': 1796400065, 'reloaded': 1796400020,
                    'startup': 1796400038,
                    'modern-full': 1796400061, 'cast-before': 1796400000}.get(scenario, 1796404000)
        state = live.State(lambda name, realm: 'fixture', now=lambda: uploaded, farm_owner='fixture')
        if scenario == 'threat':
            # Supply the separately parsed combat-log encounter to the addon's threat join.
            state.combat.pending['boss'] = dict(key='boss', id=1084, eventTime=1796400000, duration=20, abilities=[])
        stamp = (time.strftime('%m/%d/%Y %H:%M:%S', time.localtime(1796400000))
                 if uploaded < 1796404000 else '12/04/2026 12:00:00')
        for line in lines:
            state.feed_general(stamp + '.123  [N][Lua] ' + line)
        snap = state.snapshot(include_market=False)
        snap['heartbeat'] = {'at': state.now(), 'gameRunning': True}
        if hasattr(live, 'COMPANION_VERSION'):
            snap['heartbeat']['companionVersion'] = live.COMPANION_VERSION
        market = state.market_snapshot()
        requests = {}

        def send(request, **kwargs):
            assert request.method == 'PUT'
            data = request.data
            requests[request.selector] = json.loads(gzip.decompress(data) if data.startswith(b'\x1f\x8b') else data)
            return nullcontext(Mock(status=204, headers={}))

        uploader = getattr(live, 'CloudUploader', live.Uploader)(
            'https://fixture.invalid', lambda: 'fixture', temp / scenario, 30)
        uploader.open = send
        uploader.send(snap, json.dumps(market).encode(), 'fixture')
        assert requests.keys() == {'/live', '/live/market'}, requests.keys()
        if release == 'v0.4.47' and scenario.startswith('guildbank'):
            requests['local'] = snap
        if release == 'current':
            requests['raw'] = snap['characters']['fixture']
            requests['scans'] = market['scans']
            c = requests['raw']
            for key, row in {**c['sections'], **market['scans'].get('fixture', {}), 'hello': c['client']}.items():
                observed.add(key)
                observed.update(field_paths(row['data'], key))
            for row in c['recipes'].values():
                observed.update(field_paths(row['data'], 'recipes'))
            for row in c['events']:
                observed.update(field_paths(row['data'], row['kind']))
        print(json.dumps([scenario, requests], ensure_ascii=False))
    if release in ('current', 'v0.4.34'):
        import live_schema as schema
        rules = {**schema.SECTIONS, **schema.EVENTS, 'hello': schema.CLIENT, 'recipes': schema.RECIPE,
                 'equip': {'items': [schema.EQUIP_DETAIL]},
                 'achievements': {**schema.ACHIEVEMENTS, 'open': [
                     {**schema.OPEN_ACHIEVEMENT, 'criteria': [schema.ACHIEVEMENT_CRITERION]}]}}
        if release == 'current':
            rules['guildbank'] = schema.GUILD_BANK  # SECTIONS uses a whole-record validator.
        print(json.dumps(['unexercised', sorted(set(field_paths(rules)) - observed)]))


if __name__ == '__main__':
    release = sys.argv[1]
    if len(sys.argv) == 3:
        output = subprocess.check_output(['luajit', 'tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua',
                                          sys.argv[2]], text=True)
        scenarios = {sys.argv[2]: output.splitlines()}
    else:
        # A file, not stdin: a pipe that never reports end of file hung this read under the test runner.
        scenarios = json.loads(Path(os.environ['FORLINK_TEST_INPUT']).read_text(encoding='utf-8'))
    with tempfile.TemporaryDirectory() as directory:
        temp = Path(directory)
        if release != 'current':
            extract(release, temp)
        replay(Path.cwd() if release == 'current' else temp, temp, scenarios)
