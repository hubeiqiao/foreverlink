#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
python3 companion/snapshot.py > latest.tmp
mv latest.tmp latest.json
python3 - <<'PY'
import json
d=json.load(open('latest.json'))
for c in d['characters']:
 prices=d['markets'].get(c['market'],{})
 c['cachedBagPrices']={str(i['id']):prices[str(i['id'])] for bag in c['bags'].values() for i in bag if str(i['id']) in prices}
del d['markets']
d['notes']='Forever. Copper. File timestamps are not scan times. Cached minimum listings, not sales. Questie true flags only. Missing means unknown. Item IDs omit modifiers.'
json.dump(d,open('profile.json','w'),indent=2)
PY
