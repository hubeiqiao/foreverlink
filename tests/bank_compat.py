"""Build synthetic current-helper documents and extract the pre-fix server for cross-version tests."""
import io
import json
from pathlib import Path
import subprocess
import sys
import zipfile

from legacy_addon import pinned_repo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'companion'))
from forever_config import Config
from snapshot import snapshot
import live

root = Path(sys.argv[1])
commit = '288412e39082c34d2d19fbccf83a8df4a5c32520'
archive = subprocess.check_output(['git', 'archive', '--format=zip', commit, 'server', 'data'],
                                  cwd=pinned_repo(commit, root))
with zipfile.ZipFile(io.BytesIO(archive)) as files:
    files.extractall(root)

saved = root / 'WTF/Account/demo/SavedVariables'
saved.mkdir(parents=True)
(saved / 'BagBrother.lua').write_text('BrotherBags={Realm={Oak={level=60,[6]={items={}},[7]={items={}}}}}')
doc = snapshot(Config(root, root / 'state', name='Oak', realm='Realm'))
owner = doc['characters'][0]['id']
state = live.State(lambda *_: owner, now=lambda: 1796400300, farm_owner=owner)
for line in ['FLK1 live 1 player 1/1 1796400000 {"name":"Oak"}',
             'FLK1 live 2 bank 1/1 1796400001 {"items":[[2589,40]]}',
             'FLK1 live 3 bank 1/1 1796400002 {"items":[]}']:
    state.feed_general(line)
def documents():
    local = state.snapshot(include_market=False)
    return json.loads(json.dumps([local, live.project_upload(local)]))


unread = documents()
state.feed_general('FLK1 live 4 bank 1/1 1796400003 {"items":[],"emptySlots":40}')
for seq, name in enumerate(('Alchemy', '!FLK2:bank'.ljust(121, '_')), 5):
    recipe = 'Fixture Potion' if name == 'Alchemy' else '{"emptySlots":40}'
    body = {'profession': name, 'count': 1, 'recipes': [{'name': recipe}]}
    state.feed_general(f'FLK1 live {seq} recipes 1/1 1796400003 {json.dumps(body)}')
print(json.dumps([doc, unread, documents()]))
