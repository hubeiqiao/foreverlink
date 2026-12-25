import assert from 'node:assert/strict'
import {beforeEach, test} from 'node:test'
import {execFileSync} from 'node:child_process'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {projectLive, restoreCraftCooldowns} from '../server/live-schema.mjs'
import {dispatchMcp, normalizeUpload} from '../server/worker.mjs'
import {pythonWithInput} from './python-input.mjs'
import {expandResult} from './provenance.mjs'

const at = 1796400000
let received
beforeEach(t => {
  received = at
  t.mock.method(Date, 'now', () => received * 1000)
})
const iso = t => new Date(t * 1000).toISOString()
const key = '!FLK2:craftCooldowns'.padEnd(121, '_')
const record = (data, eventTime = at) => ({source: 'general.log', eventTime, data})
const alchemy = [
  {id: 17187, name: 'Transmute: Arcanite'}, {id: 17562, name: '转化：点水成气'},
  {id: 1317279, name: 'Legionite'}, {id: 3171, name: 'Mana Potion'},
  {id: 990112, name: 'Fixture Study'}, {id: 11479, name: 'Transmute: Iron to Gold'},
  {id: 11480, name: 'Transmute: Mithril to Truesilver'}, {id: 990111, name: 'Transmute: Fixture'},
  {name: 'Transmute: Arcanite'}, {name: '转化：点水成气'}, {name: 'Transmute: Iron to Gold'},
]
const roster = (profession, recipes) => record({profession, recipes, count: recipes.length}, at - 200)
const transmute = {spell: 17187, profession: 'Alchemy', name: alchemy[0].name, remainingSeconds: 120}
const study = {spell: 990112, profession: 'Alchemy', name: 'Fixture Study', remainingSeconds: 7200}
const salt = {item: 15846, remainingSeconds: 259200}
const snapshot = (rows, sequence = 1) => ({complete:true, sequence, rows})
function fixture(rows, sequence = 1) {
  const recipes = {Alchemy: roster('Alchemy', alchemy), Tailoring: roster('Tailoring', [{id: 18560, name: 'Mooncloth'}])}
  if (rows) recipes[key] = record({profession: key, count: 1, recipes: [{name: JSON.stringify(snapshot(rows, sequence))}]})
  return {currentCharacter: 'owner', characters: {owner: {recipes, sections: {
    bags: record({items: [[15846, 1]]}), skills: record({skills: [{name: 'Alchemy'}, {name: 'Tailoring'}]}),
  }}}}
}
function read(live, now = at + 30, args = {}, saved) {
  const response = callTool('professions', {view: 'recipes', lang: 'en', ...args}, assembleState(saved, live), now)
  assert.deepEqual(JSON.parse(response.content[0].text), response.structuredContent)
  assert.doesNotMatch(response.content[0].text, /!FLK2:|PrivatePlayer/)
  return expandResult(response).structuredContent
}
const harness = (scenario, mode = '') => execFileSync('luajit',
  ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', scenario, mode], {encoding:'utf8'})
  .split('\n').filter(line => /^FLK1 \S+ \d+ /.test(line))
const replay = (inputs, tag = 'current') => Object.fromEntries(pythonWithInput(['tests/legacy_addon.py', tag], inputs)
  .trim().split('\n').map(line => JSON.parse(line)))
const paths = [projectLive, raw => raw]
const times = row => {
  assert.ok(!('ready' in row || 'readyAt' in row || 'remainingSeconds' in row))
  return [row.estimatedReadyAt, row.remainingSecondsNow, row.status, row.lastSeen?.capturedAt ?? null]
}

test('owner cooldowns survive both ingestion paths, use the read clock and share one transmute timer', () => {
  for (const ingest of paths) {
    const live = ingest(fixture([transmute, {...transmute, spell: 17562, remainingSeconds: 0}, study, salt]))
    const first = read(live, at + 30.2)
    assert.match(first.cooldownGuidance, /as of <capturedAt>/)
    const job = first.recipes.Alchemy
    assert.equal(job.cooldown.lastSeen.remainingSeconds, 120)
    assert.equal(read(live, at + 120).cooldowns.find(c => c.group).note, "verify in game; a craft after capturedAt isn't seen")
    assert.deepEqual(times(job.cooldown), [iso(at + 120), 90, 'cooling', iso(at)])
    for (const {cooldown} of job.recipes.slice(0, 3)) {
      assert.deepEqual(times(cooldown), times(job.cooldown))
      assert.equal(cooldown.group, 'transmute')
      assert.equal(cooldown.src, 'general.log/craftCooldowns')
    }
    assert.equal(job.recipes[3].cooldown.status, 'unknown')
    assert.equal(job.recipes[4].cooldown.remainingSecondsNow, 7170)
    assert.equal(first.cooldowns.filter(c => c.group === 'transmute').length, 1)
    assert.deepEqual(times(first.cooldowns.find(c => c.item === 15846)), [iso(at + 259200), 259170, 'cooling', iso(at)])
    assert.ok(first.evidence.some(row => row.src === 'general.log/craftCooldowns' && row.as_of === iso(at)))
    assert.deepEqual(times(read(live, at + 119).recipes.Alchemy.recipes[1].cooldown), [iso(at + 120), 1, 'cooling', iso(at)])
    assert.deepEqual(times(read(live, at + 120).recipes.Alchemy.recipes[0].cooldown), [iso(at + 120), 0, 'likely_ready', iso(at)])
    assert.equal(read(live, at + 123, {offset: 4}).cooldowns.length, 3)
  }
})

test('only complete snapshots provide estimates, with one age for all rows', () => {
  for (const live of [fixture(), fixture([]), fixture([{...transmute,remainingSeconds:-1}]),
    fixture([{...transmute,remainingSeconds:3.5}]), fixture([{...transmute,spell:undefined}]), fixture([{...transmute,remainingSeconds:undefined}])]) {
    const job = read(projectLive(live)).recipes.Alchemy
    for (const cd of [job.cooldown, job.recipes[0].cooldown]) {
      assert.equal(cd.status, 'unknown')
      assert.deepEqual(times(cd), [null,null,'unknown',null])
    }
  }
  const live = projectLive(fixture([transmute, salt, study]))
  assert.equal(read(live, at+86399).cooldowns[0].status, 'cooling')
  const result = read(live, at+86400)
  assert.deepEqual(times(result.recipes.Alchemy.recipes[0].cooldown), [iso(at+120),0,'unknown',iso(at)])
  assert.ok(result.cooldowns.every(r => r.status === 'unknown' && !('ready' in r) && r.as_of === iso(at)))
})

test('a newer saved roster uses spell ids across locales, preserves cooldowns on oversized rows and isolates owners', () => {
  const live = projectLive(fixture([transmute, salt]))
  const saved = {characters: [{id: 'owner', savedRecipes: {professions: {a: {name: '炼金术', observedAt: at + 10,
    recipes: [{spell: 17187, name: '转化：奥金', mats: Array.from({length: 300}, (_, i) => [i + 1, 1])}]}}}}]}
  const result = read(live, at + 30, {lang: 'zh'}, saved)
  const row = result.recipes.炼金术.recipes[0]
  assert.match(row.warning, /budget/)
  assert.deepEqual(times(row.cooldown), [iso(at + 120), 90, 'cooling', iso(at)])
  assert.equal(result.recipes.炼金术.as_of, iso(at + 10))
  saved.characters[0].id = 'alt'
  assert.equal(read(live, at + 30, {}, saved).recipes.Alchemy.recipes[0].cooldown.status, 'unknown')
})

test('tools are bag uses only, older owner captures cannot override removal, and carriers reject extra data', () => {
  const live = fixture([{...salt, private: 'PrivatePlayer'}])
  const projected = projectLive(live)
  assert.deepEqual(projected.characters.owner.sections.craftCooldowns.data.rows, [salt])
  delete projected.characters.owner.recipes
  const tool = read(projected).cooldowns[0]
  assert.equal(tool.name, 'Salt Shaker')
  assert.equal(tool.profession, 'Leatherworking')
  projected.characters.owner.sections.bags = record({items: []}, at + 1)
  assert.deepEqual(read(projected).cooldowns, [])
})

test('newer owner evidence suppresses unlearned spells', () => {
  const live = projectLive(fixture([transmute]))
  const owner = live.characters.owner
  owner.sections.skills = record({skills: [{kind: 'profession', name: 'Tailoring', rank: 300}]}, at + 1)
  const report = read(live)
  assert.equal(report.recipes.Alchemy.cooldown.status, 'unknown')
  assert.deepEqual(report.cooldowns.map(row => [row.item, row.status]), [])
})

test('a learned spell keeps its own timer and a large summary cannot break continuation', () => {
  const live = fixture()
  const timers = Array.from({length: 30}, (_, i) => ({
    spell: 700000 + i, profession: 'Tailoring', name: 'Study ' + i, remainingSeconds: 300 + i,
  }))
  const owner = live.characters.owner
  owner.sections.craftCooldowns = record(snapshot(timers))
  owner.recipes.Tailoring = roster('Tailoring', timers.map(({name,spell}) => ({name, id:spell, mats: [[1000, 1]]})))
  const result = read(projectLive(live), at + 10, {offset: alchemy.length + 20})
  assert.equal(result.cooldowns.length, 12)
  assert.equal(result.cooldownsTruncated, true)
  assert.equal(result.recipes.Tailoring.recipes[0].cooldown.remainingSecondsNow, 310)
})

test('addon exercises login, reload, ownership, modern APIs, event coalescing and clearing', () => {
  harness('craft-cooldowns')
})

test('only category 310 spell IDs share a cooldown', () => {
  const entries = [transmute, {...transmute, spell: 11479, name: alchemy[5].name, remainingSeconds: 0},
    {...transmute, spell: 11480, name: alchemy[6].name, remainingSeconds: 300}]
  for (const ingest of paths) {
    const report = read(ingest(fixture(entries)), at)
    const rows = report.recipes.Alchemy.recipes.map(x => x.cooldown)
    assert.deepEqual(rows.map(x => x.remainingSecondsNow), [120,120,120,null,null,0,300,null,null,null,null])
    assert.equal(rows[5].status, 'was_ready_at_capture')
    assert.equal(rows[6].group, undefined)
    assert.equal(report.cooldowns.length, 3)
    const masked = read(ingest(fixture([{...transmute, spell: 11479}])))
    assert.equal(masked.recipes.Alchemy.recipes[0].cooldown.status, 'unknown', 'IDs override conflicting names')
  }
})

test('shared timers use the active member regardless of row order', () => {
  const b = {...transmute,spell:17562,remainingSeconds:0}
  for (const rows of [[transmute,b],[b,transmute]]) {
    const [cd] = read(projectLive(fixture(rows)), at).cooldowns
    assert.deepEqual(times(cd), [iso(at+120),120,'cooling',iso(at)])
  }
})

for (const [label, body] of Object.entries({
  'reload marker with readings': {...snapshot([transmute]),coverage:{Alchemy:[1,171,'unknown']}},
  'unrecognized cooldown marker': {...snapshot([transmute]),coverage:{Alchemy:[1,171,'stale']}},
  'self-referencing carry': {...snapshot([transmute]),coverage:{Alchemy:[1,171,1]}},
  'identifying installation': {...snapshot([transmute]),installationId:'PrivatePlayer'},
  'array installation': {...snapshot([transmute]),installationId:['a'.repeat(24)]},
  undated: {rows:[transmute]}, incomplete: {...snapshot([transmute]),complete:false}, unsequenced: snapshot([transmute],0), 'legacy absolute time': {complete:true,capturedAt:at,rows:[{...transmute,remainingSeconds:undefined,readyAt:at+120}]},
  mixed: snapshot([transmute,null]), 'malformed sibling': snapshot([{...transmute,remainingSeconds:0}, {...transmute,spell:17562,remainingSeconds:-1}]),
  'non-array': snapshot({}), 'null row': snapshot([null]), '129 rows': snapshot(Array(129).fill(transmute)),
  'wrong item': snapshot([{...salt,item:42}]), 'more than 30 days': snapshot([{...transmute,remainingSeconds:30*86400+1}]),
})) {
  test('both projections reject the entire snapshot for ' + label, () => {
    for (const ingest of paths) {
      const native = fixture(), carrier = fixture([])
      native.characters.owner.sections.craftCooldowns = record(body)
      carrier.characters.owner.recipes[key].data.recipes[0].name = JSON.stringify(body)
      for (const live of [native,carrier]) assert.deepEqual(read(ingest(live)).cooldowns, [])
    }
  })
}

test('both projections accept 128 rows and a 30-day timer, and filter native rows before merging', () => {
  for (const ingest of paths) {
    const live = fixture()
    live.characters.owner.sections.craftCooldowns = record(snapshot(Array(128).fill({...transmute, remainingSeconds: 30 * 86400})))
    assert.equal(read(ingest(live)).cooldowns[0].remainingSecondsNow, 30 * 86400 - 30)
    const mixed = fixture([transmute])
    mixed.characters.owner.sections.craftCooldowns = record(snapshot('invalid'))
    assert.equal(read(ingest(mixed)).cooldowns[0].remainingSecondsNow, 90)
  }
})

for (const mode of ['early-bags', 'early-skills', 'clock-wrap', 'invalid-clock', 'missing-bags',
  'logout', 'logout-unavailable', 'logout-combat', 'cast-after-window', 'sinks', 'discovery', 'unit-event', 'unit-fallback', 'legionite']) {
  test('addon regression: ' + mode, () => harness('craft-cooldowns', mode))
}

for (const mode of ['limit', 'over-count', 'over-bytes']) {
  test('addon carrier boundary: ' + mode, () => {
    const output = harness('craft-scale', mode)
    if (mode !== 'limit') return assert.deepEqual(output, [], 'overflow must leave the last capture intact')
    const body = output.map(line => line.split(' ').slice(6).join(' ')).join('')
    assert.ok(Buffer.byteLength(body) <= 16384)
    const carrier = JSON.parse(body)
    assert.equal(carrier.profession, key)
    const decoded = JSON.parse(carrier.recipes.map(row => row.name).join(''))
    const live = fixture()
    live.characters.owner.recipes[key] = record(carrier)
    const c = projectLive(live).characters.owner
    assert.equal(decoded.complete, true)
    assert.ok(decoded.sequence > 0)
    assert.equal(decoded.rows.length, 128)
    assert.equal(c.sections.craftCooldowns.data.rows.length, 128)
  })
}

test('the raw Python snapshot cannot bypass local cooldown projection', () => {
  const lines = harness('basic')
  const session = lines[0].split(' ')[1]
  lines.push('FLK1 ' + session + ' 90001 craftCooldowns 1/1 ' + at + ' {"sequence":1,"complete":true,"rows":[null]}')
  const {malformed} = replay({malformed:lines})
  assert.deepEqual(malformed.raw.sections.craftCooldowns.data.rows, [null])
  assert.deepEqual(read({currentCharacter:'owner', characters:{owner:malformed.raw}}).cooldowns, [])
})

test('the oldest uploader preserves the offline example, near-limit multilingual list and silence on overflow', () => {
  const example = harness('craft-cooldowns', 'evidence')
  const inputs = {example}
  const session = example[0].split(' ')[1]
  for (const mode of ['near', 'over-count', 'over-bytes']) {
    inputs[mode] = [...example.filter(line => mode !== 'near' || !line.includes(' recipes ')), ...harness('craft-scale', mode).map(line =>
      line.replace(/^FLK1 \S+ \d+ /, 'FLK1 ' + session + ' 90001 '))]
  }
  const replies = replay(inputs, 'v0.4.2')
  const live = mode => normalizeUpload('/live', replies[mode]['/live'], {hosted:true}).doc
  for (const mode of ['over-count', 'over-bytes']) {
    assert.deepEqual(live(mode).characters.fixture.sections.craftCooldowns, live('example').characters.fixture.sections.craftCooldowns)
  }
  const rows = live('near').characters.fixture.sections.craftCooldowns.data.rows
  assert.equal(rows.length, 128)
  assert.ok(rows.every(r => r.name.startsWith('精')))
  const exampleLive = live('example')
  delete exampleLive.heartbeat // omit the heartbeat injected by the replay driver to model an offline helper
  const view = read(exampleLive, at + 4010)
  assert.equal(view.feed.status, 'companion_offline')
  assert.equal(view.cooldowns.length, 4)
  assert.equal(view.cooldowns.find(row => row.item === 15846).remainingSecondsNow, 251580)
  assert.deepEqual(view.recipes.Alchemy.recipes.map(x => x.cooldown.remainingSecondsNow), [165185,165185,0,165185])
  assert.deepEqual(view.cooldowns.map(x => [x.recipeId ?? x.item, x.status]), [[17187,'cooling'],[15846,'cooling'],[18560,'cooling'],[11479,'was_ready_at_capture']])
  const later = read(exampleLive, at + 338809)
  assert.ok(later.cooldowns.every(r => r.status === 'unknown' && !('ready' in r)))
  const mooncloth = later.cooldowns.find(r => r.recipeId === 18560)
  assert.equal(mooncloth.remainingSecondsNow, 3190)
  assert.equal(mooncloth.name, 'Mooncloth')
})

for (const profession of ['煉金術', 'Alchimie']) {
  test('verified transmute IDs survive ' + profession + ' while names alone never establish membership', () => {
    for (const ingest of paths) {
      const names = ['轉化：奧金','轉化：點水成氣','轉化：軍團鋼']
      const rows = [17187,17562,1317279].map((id,i) => ({id, name:names[i]}))
      const live = fixture([{...transmute, profession, name:names[0]},
        {...transmute, profession, spell:17562, name:names[1], remainingSeconds:0}])
      const c = live.characters.owner
      c.recipes = {[profession]:roster(profession, [...rows, {name:names[0]}]), [key]:c.recipes[key]}
      c.recipes[profession].data.skillLine = 171
      c.sections.skills = record({skills:[{name:profession, kind:'profession', rank:300, skillLine:171}]}, at + 1)
      const view = read(ingest(live))
      // The skill line names the profession, whatever the client calls it.
      const [job] = Object.values(view.recipes)
      assert.deepEqual(job.recipes.map(x => x.cooldown.remainingSecondsNow), [90,90,90,null])
      assert.equal(view.cooldowns.length, 1)
    }
  })
}

for (const change of ['newer timer', 'newer marker', 'older timer', 'older marker']) {
  test('Python native and standalone carrier use capture order: ' + change, () => {
    const lines = harness('basic')
    const prefix = 'FLK1 ' + lines[0].split(' ')[1]
    const newer = change.startsWith('newer')
    const when = at + (newer ? 10 : -10)
    const body = change.endsWith('marker') ? false : snapshot([{...transmute,remainingSeconds:169200}],newer ? 3 : 1)
    const carrier = {profession:key, count:1, recipes:[{name:JSON.stringify(body)}]}
    lines.push(prefix + ' 90001 craftCooldowns 1/1 ' + at + ' ' + JSON.stringify(snapshot([{...transmute,remainingSeconds:0}],2)),
      prefix + ' 90002 recipes 1/1 ' + when + ' ' + JSON.stringify(carrier))
    received = at + 10
    const raw = replay({session:lines}).session.raw
    assert.equal(raw.sections.craftCooldowns.eventTime, at)
    assert.equal(raw.recipes[key].eventTime, when)
    for (const ingest of paths) {
      const live = ingest({currentCharacter:'fixture', characters:{fixture:structuredClone(raw)}})
      const timers = read(live, at + 10).cooldowns
      assert.deepEqual(timers.map(x => x.remainingSecondsNow), newer && body ? [169200] : [0])
    }
  })
}

for (const [mode, elapsed, seconds] of [
  ['group-refresh',900,168360], ['group-slices',1,169199], ['alternate',120,169080], ['alternate-reversed',120,169080],
  ['removed',180000,null], ['relearn',180000,null], ['drop',90,null], ['ordinary-cast',0,null], ['sold',90,null],
  ['last-profession',901,null], ['clock-conflict',0,169200], ['roster-recover',1000,168260], ['linked-close',1000,168260],
  ['long-wrap',0,432000], ['closed-40',0,3600], ['closed-41',0,3600],
  ['closed-zero',901,3600], ['closed-500',0,3600], ['interrupted',0,3600], ['unlearned',30,null], ['unlearned-window',90,null],
  ['zero-slots',90,null], ['reload-recover',30,169200], ['linked',30,169170],
]) {
  test('addon through parser and both MCP paths: ' + mode, () => {
    const raw = replay({session:harness('craft-sequence', mode)}).session.raw
    received = at + ({'closed-zero':901,'group-refresh':60,'roster-recover':1000,'linked-close':1000,'reload-recover':30}[mode] ?? 0)
    for (const ingest of paths) {
      const live = ingest({currentCharacter:'fixture', characters:{fixture:structuredClone(raw)}})
      const view = read(live, at + elapsed)
      assert.deepEqual(view.cooldowns.map(r => r.remainingSecondsNow), seconds === null ? [] : [seconds])
      if (seconds === null) assert.deepEqual(JSON.parse(raw.recipes[key].data.recipes.map(r => r.name).join('')).rows, [])
      if (/^(group|alternate)/.test(mode)) {
        assert.equal(view.cooldowns[0].group, 'transmute')
        assert.equal(view.cooldowns[0].status, 'cooling')
        assert.deepEqual(view.recipes.Alchemy.recipes.slice(0,2).map(r => r.cooldown.remainingSecondsNow), [seconds,seconds])
      }
      if (mode.startsWith('alternate')) assert.equal(view.cooldowns[0].as_of, iso(at))
    }
  })
}
for (const mode of ['updates','drop-pending','sold-unreadable','unreadable-roster','missing-skills',
  'logout-slice','logout-foreign','logout-unlearned','logout-close-first','logout-after-close','logout-before-roster',
  'logout-cast-slice','logout-41','logout-128','logout-pending-skill','logout-pending-spells','partial','empty','invalid-trade',
  'reload-zero','reload-global','reload-filtered']) test('bounded capture: ' + mode, () => harness('craft-sequence', mode))

for (const reverse of [false,true]) test('newest localized roster wins, reverse=' + reverse, () => {
  const pairs = [['煉金術', roster('煉金術', alchemy.slice(0,1))], ['Alchemy', record({profession:'Alchemy', recipes:alchemy.slice(0,2), count:2})]]
  const live = fixture()
  live.characters.owner.recipes = Object.fromEntries(reverse ? pairs.reverse() : pairs)
  for (const ingest of paths) {
    const job = read(ingest(live)).recipes.Alchemy
    assert.deepEqual(job.recipes.map(r => r.recipeId), [17187,17562])
  }
})

for (const [name, skillLine] of [['Alchimie',171],['煉金術',171],['裁縫',197],['裁缝',197]]) {
  test('rank changes match skill line in ' + name, () => {
    const row = skillLine === 171 ? transmute : {spell:18560, profession:'Tailoring',name:'Mooncloth',remainingSeconds:120}
    const live = fixture([row])
    live.characters.owner.sections.skills = record({skills:[{name,kind:'profession',skillLine,rank:301}]}, at+1)
    for (const ingest of paths) assert.deepEqual(read(ingest(live)).cooldowns.map(r => r.remainingSecondsNow), [90])
  })
}

test('a readable positive wins even when a shared sibling is unreadable through logout', () => {
  const lines = harness('craft-sequence','cast-unreadable')
  const batch = replay({'cast-before':beforeLast(lines), 'cast-unreadable':lines},'v0.4.2')
  for (const ingest of paths) {
    received = batch['cast-before']['/live'].updatedAt
    const prior = ingest(structuredClone(batch['cast-before']['/live'])).characters.fixture
    restoreCraftCooldowns(prior)
    received = batch['cast-unreadable']['/live'].updatedAt
    assert.equal(received,at+60)
    const doc = ingest(structuredClone(batch['cast-unreadable']['/live']))
    restoreCraftCooldowns(doc.characters.fixture,prior)
    const view = read(doc,received)
    assert.equal(view.cooldowns.length, 1)
    for (const row of [...view.cooldowns, view.recipes.Alchemy.cooldown, ...view.recipes.Alchemy.recipes.map(r => r.cooldown)]) {
      assert.deepEqual(times(row), [iso(at+60+169200),169200,'cooling',iso(at+60)])
      assert.equal(row.lastSeen.remainingSeconds, 169200)
    }
  }
})

test('an unresolved id cannot match a character name prefix', () => {
  const live = fixture([transmute])
  live.characters.owner.sections.player = record({name:'Deadbeef'})
  for (const ingest of paths) {
    for (const id of ['deadbeef-12345678','DEADBEEF-12345678','']) {
      assert.throws(() => read(ingest(structuredClone(live)), at, {id}), /Unknown character id/)
    }
  }
})

for (const reverse of [false,true]) test('equal-second localized rosters preserve public keys and prefer later lines, reverse='+reverse, () => {
  const make = (prof,n,lineTime) => [prof,{...roster(prof,alchemy.slice(0,n)),lineTime}]
  const pairs = [make('煉金術',1,at-2),make('炼金术',1,at-1),make('Alchemy',2,at)]
  const live = fixture()
  live.characters.owner.recipes = Object.fromEntries(reverse ? pairs.reverse() : pairs)
  for (const ingest of paths) for (const lang of ['en','zh']) {
    const {recipes} = read(ingest(structuredClone(live)),at,{lang})
    assert.equal(recipes['煉金術'].recipes.length,1)
    assert.equal(recipes[lang==='en'?'Alchemy':'炼金术'].recipes.length,2)
  }
})

test('Worker argument normalization cannot turn an invalid id into an implicit owner', async () => {
  const live = fixture([transmute])
  live.characters.owner.sections.player = record({name:'Deadbeef'})
  const state = assembleState(null,live)
  for (const id of ['deadbeef-12345678',123,'123',false,'']) {
    const rpc = {jsonrpc:'2.0', id:1, method:'tools/call',params:{name:'professions',arguments:{id,view:'recipes'}}}
    const answer = await (await dispatchMcp(rpc,'https://fixture.example',{}, {state,now:at})).json()
    assert.equal(answer.error?.code,-32602,JSON.stringify(id))
    assert.equal(answer.result,undefined)
  }
})

test('a higher sequence clears the same second and cannot be undone by replay', () => {
  const observed = projectLive(fixture([transmute])).characters.owner
  const removed = projectLive(fixture([],2)).characters.owner
  restoreCraftCooldowns(removed,observed)
  assert.deepEqual(removed.sections.craftCooldowns.data.rows,[])
  restoreCraftCooldowns(observed,removed)
  assert.deepEqual(observed.sections.craftCooldowns.data.rows,[])
})


for (const mode of ['second-profession','fishing','herbalism','skinning','tool-fishing','modernPair']) {
  test('independent owner windows through both helpers: '+mode, () => {
    const session = harness('craft-sequence',mode)
    for (const tag of ['current','v0.4.2']) {
      const doc = replay({session},tag).session['/live']
      const first = mode === 'modernPair' && replay({first:session.slice(0,session.findLastIndex(l=>l.includes('!FLK2:craftCooldowns')))},tag).first['/live']
      for (const ingest of paths) {
        received = at
        const prior = first && ingest(structuredClone(first)).characters.fixture
        if (prior) restoreCraftCooldowns(prior)
        if (mode !== 'tool-fishing') received += 60
        const live = ingest(structuredClone(doc))
        if (prior) restoreCraftCooldowns(live.characters.fixture,prior)
        const view = read(live,at+60)
        const timers = view.cooldowns.map(r=>[r.name,r.lastSeen.capturedAt,r.remainingSecondsNow])
        assert.deepEqual(timers,mode === 'tool-fishing' ? [['Salt Shaker',iso(at),255540]]
          : mode.endsWith('Pair') ? [['Transmute: Arcanite',iso(at),169140],['Mooncloth',iso(at+60),342000]]
          : [['Transmute: Arcanite',iso(at+60),169200]])
      }
    }
  })
}

test('an uncovered profession keeps its own age until affirmative removal', () => {
  const earlier = projectLive(fixture([transmute])).characters.owner
  const moon = {profession:'Tailoring',spell:18560,name:'Mooncloth',remainingSeconds:300}
  received += 86401
  const fresh = fixture()
  fresh.characters.owner.sections.craftCooldowns = record({...snapshot([moon],2),coverage:{Tailoring:[2,197]}},at+86401)
  const owner = projectLive(fresh).characters.owner
  restoreCraftCooldowns(owner,earlier)
  const live = {currentCharacter:'owner',characters:{owner}}
  assert.deepEqual(read(live,at+86402).cooldowns.map(r=>[r.status,r.lastSeen.capturedAt]),
    [['cooling',iso(at+86401)],['unknown',iso(at)]])
  owner.sections.skills = record({skills:[{kind:'profession',name:'Tailoring',rank:10,skillLine:197}]},at+86403)
  assert.deepEqual(read(live,at+86403).cooldowns.map(r=>r.recipeId),[18560])
})

test('replaying an identical sequence never refreshes its age', () => {
  for (const ingest of paths) {
    let previous
    for (const age of [0,60,121,90000,172800]) {
      received = at+age
      const raw = fixture([transmute])
      raw.updatedAt = at+age
      const doc = ingest(raw)
      const owner = doc.characters.owner
      restoreCraftCooldowns(owner,previous)
      const [timer] = read(doc,at+age).cooldowns
      assert.equal(timer.lastSeen.capturedAt,iso(at))
      assert.equal(timer.remainingSecondsNow,Math.max(0,120-age))
      if (age>=86400) assert.equal(timer.status,'unknown')
      previous = structuredClone(owner)
    }
  }
})

test('a null id has the same meaning as an omitted id for recipes', async () => {
  const state=assembleState(null,fixture([transmute]))
  const ask=async args=>(await dispatchMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'professions',
    arguments:{view:'recipes',...args}}},'https://fixture.example',{}, {state,now:at})).json()
  const expected=await ask({})
  assert.equal(expected.result.structuredContent.cooldowns.length,1)
  assert.deepEqual(await ask({id:null}),expected)
  assert.deepEqual(read(fixture([transmute]),at,{id:null}),read(fixture([transmute]),at))
})


test('an older removal cannot move the cutoff back or hide a later verified craft', () => {
  let owner = projectLive(fixture([transmute,salt])).characters.owner
  for (const [age,removed] of [[20,30],[21,22],[25,null],[31,null]]) {
    const next = fixture([transmute,salt],age)
    next.characters.owner.recipes[key].lineTime = at+age
    const row = next.characters.owner
    if (removed) {
      row.sections.bags=record({items:[]},at+removed)
      row.sections.skills=record({skills:[{kind:'profession',name:'Tailoring',rank:50}]},at+removed)
    }
    restoreCraftCooldowns(row,owner)
    assert.equal(read(next,at+35).cooldowns.length,age===31 ? 2 : 0)
    owner = row
  }
})

test('a second profession discovered in the same second adds its own observation', () => {
  const prior = {sections:{craftCooldowns:record({...snapshot([transmute]),coverage:{Alchemy:[1,171]}})}}
  const moon = {profession:'Tailoring',spell:18560,remainingSeconds:342000}
  const next = {sections:{craftCooldowns:record({...snapshot([transmute,moon],2),coverage:{Alchemy:[1,171],Tailoring:[2,197]}})}}
  restoreCraftCooldowns(next,prior)
  assert.deepEqual(next.sections.craftCooldowns.data.rows.map(r=>r.spell).sort(),[17187,18560])
})

for (const mode of ['legacy-first-filtered','legacy-identity','tool-no-trade','tool-no-skills','tool-no-container']) {
  test('modern cooldown APIs only: ' + mode, () => harness('craft-sequence',mode))
}

test('an off-window trade zero cannot replace a positive observation', () => {
  const owner = replay({pair:harness('craft-sequence','modern-off-zero')}).pair.raw
  const view = read({currentCharacter:'fixture',characters:{fixture:owner}},at+60)
  assert.equal(view.cooldowns.find(t=>t.recipeId===17187).lastSeen.remainingSeconds,169200)
  assert.equal(view.cooldowns.find(t=>t.recipeId===18560).lastSeen.remainingSeconds,342000)
})

test('clock rollback reaches old and current helpers in sequence order', () => {
  const session = harness('craft-sequence','rollback')
  for (const tag of ['v0.4.2','current']) {
    const row = replay({session},tag).session['/live'].characters.fixture.recipes[key]
    const data = JSON.parse(row.data.recipes.map(p=>p.name).join(''))
    assert.equal(data.rows.find(r=>r.spell===17187).remainingSeconds,169200)
    assert.ok(data.sequence > 1)
    assert.ok(!('capturedAt' in data) && data.rows.every(r=>!('readyAt' in r)))
  }
})

test('receipt order rejects A → B → A, including a stale sequence in a newer envelope', () => {
  for (const ingest of paths) {
    let prior
    for (const [age, sequence, value] of [[0,1,0],[4,2,169200],[5,1,0],[6,2,0],[7,3,0]]) {
      received = at + age
      const live = fixture()
      const data = {complete:true,sequence,coverage:{Alchemy:[Math.min(sequence,2),171]},
        rows:[{spell:17187,profession:'Alchemy',remainingSeconds:value}]}
      live.characters.owner.recipes[key]=record({profession:key,count:1,recipes:[{name:JSON.stringify(data)}]},at+(sequence===1?12:16))
      const doc = ingest(live)
      const c = doc.characters.owner
      restoreCraftCooldowns(c,prior)
      const [timer] = read(doc,received).cooldowns
      assert.equal(timer.lastSeen.capturedAt,iso(at+(age?4:0)))
      assert.equal(timer.remainingSecondsNow,age ? 169204-age : 0)
      prior = structuredClone(c)
    }
  }
})

test('slow game and helper clocks plus buffering can only delay the estimate', () => {
  received = at + 30.75
  for (const ingest of paths) {
    const live = fixture()
    live.updatedAt = at - 300
    live.characters.owner.sections.craftCooldowns = record({complete:true,sequence:1,coverage:{Alchemy:[1,171],'@tools':[1]},
      rows:[{spell:17187,profession:'Alchemy',remainingSeconds:120},{item:15846,remainingSeconds:240}]},at-300)
    const doc = ingest(live)
    const timers = read(doc,received).cooldowns
    assert.deepEqual(timers.map(t=>[t.status,t.remainingSecondsNow]),[['cooling',120],['cooling',240]])
    assert.ok(timers.every(t=>Date.parse(t.estimatedReadyAt)/1000 >= received+t.lastSeen.remainingSeconds))
    assert.equal(read(doc,received+119.99).cooldowns[0].status,'cooling')
  }
})

test('a closed profession keeps its ownership order as well as its receipt', () => {
  const first = projectLive(fixture([transmute])).characters.owner
  const next = fixture()
  received = at+30
  const owner = next.characters.owner
  owner.sections.skills = record({skills:[{kind:'profession',name:'Tailoring',skillLine:197,rank:50}]},at+10)
  owner.sections.craftCooldowns = record({...snapshot([],2),coverage:{Tailoring:[2,197]}},at+20)
  restoreCraftCooldowns(owner,first)
  assert.deepEqual(read(next,received).cooldowns,[])
})

test('v0.4.2 returns unknown until a matching modern roster supplies the first clock', () => {
  const full = harness('craft-sequence','legacy-first-filtered')
  const filtered = full.slice(0,full.findIndex(line => line.includes('"profession":"Alchemy"'))+1)
  assert.ok(filtered.length && filtered.length < full.length)
  const batch = replay({'legacy-filtered':filtered,'modern-full':full},'v0.4.2')
  const saved = {characters:[{id:'fixture',savedRecipes:{professions:{alchemy:{name:'Alchemy',
    observedAt:at,recipes:[{spell:17187,name:'Transmute: Arcanite'}]}}}}]}
  for (const [name,seconds] of [['legacy-filtered',null],['modern-full',169199]]) {
    received = batch[name]['/live'].updatedAt
    assert.equal(received, at + (name==='modern-full' ? 61 : 60))
    const live = projectLive(batch[name]['/live'])
    const {name:recipe,recipeId,cooldown:cd} = read(live,received,{},saved).recipes.Alchemy.recipes[0]
    assert.deepEqual([recipe,recipeId],seconds==null ? ['Transmute: Water to Air',null] : ['Transmute: Arcanite',17187])
    assert.equal(cd.status,seconds==null?'unknown':'cooling')
    assert.equal(cd.remainingSecondsNow,seconds)
  }
})

const unpack = doc => JSON.parse(doc.characters.fixture.recipes[key].data.recipes.map(r=>r.name).join(''))
const beforeLast = lines => lines.slice(0,lines.findLastIndex(line=>line.includes(key)))
for (const mode of ['install-reset','install-overflow','install-invalid','install-reload']) {
  test('installation ordering through both released and current helpers: '+mode, () => {
    const reset = harness('craft-sequence',mode)
    for (const tag of ['v0.4.2','current']) {
      const batch = replay({'old-pc':through(reset,1),reset},tag)
      const old = batch['old-pc']['/live'], fresh = batch.reset['/live']
      const first = unpack(old), next = unpack(fresh)
      assert.deepEqual([first.sequence,first.rows[0].remainingSeconds],[42,0])
      assert.equal(next.rows[0].remainingSeconds,169200)
      assert.match(next.installationId,/^[a-f0-9]{24}$/)
      assert.equal(next.installationId===first.installationId,mode==='install-reload')
      assert.equal(next.sequence,mode==='install-reload'?44:1)
      for (const ingest of paths) {
        let prior
        for (const [age,raw,value] of [[0,old,0],[5,fresh,169200],[6,old,169199]]) {
          received = at+age
          const doc = ingest(structuredClone(raw))
          restoreCraftCooldowns(doc.characters.fixture,prior)
          const view = read(doc,received)
          assert.equal(view.cooldowns[0].remainingSecondsNow,value)
          assert.ok(!JSON.stringify(view).includes(next.installationId))
          prior = structuredClone(doc.characters.fixture)
        }
      }
    }
  })
}

test('a tool refresh carries the cast across a skipped pull without redating a received cast', () => {
  const tool = harness('craft-sequence','tool-refresh')
  const cast = beforeLast(tool)
  for (const tag of ['v0.4.2','current']) {
    const batch = replay({initial:beforeLast(cast),cast,tool},tag)
    const latest = unpack(batch.tool['/live'])
    assert.equal(latest.sequence,4)
    assert.deepEqual(latest.coverage.Alchemy,[3,171])
    assert.deepEqual(latest.coverage['@tools'],[4])
    for (const ingest of paths) for (const skip of [true,false]) {
      let prior
      for (const [name,age] of [['initial',0],['cast',11],['tool',12]]) {
        if (skip && name==='cast') continue
        received = at+age
        const live = ingest(structuredClone(batch[name]['/live']))
        restoreCraftCooldowns(live.characters.fixture,prior)
        prior = structuredClone(live.characters.fixture)
        if (name!=='tool') continue
        const view = read(live,received)
        const arc = view.cooldowns.find(t=>t.group)
        assert.equal(arc.status,'cooling')
        assert.equal(arc.lastSeen.capturedAt,iso(at+(skip?12:11)))
        assert.equal(arc.remainingSecondsNow,skip?169200:169199)
        assert.equal(view.cooldowns.find(t=>t.item).lastSeen.capturedAt,iso(at+12))
      }
    }
  }
})

for (const mode of ['independent','tool-unreadable']) test('readable clocks survive a missing clock: '+mode, () => {
  const session = harness('craft-sequence',mode)
  for (const tag of ['current','v0.4.2']) for (const ingest of paths) {
    received = at+11
    const live = ingest(replay({session},tag).session['/live'])
    const view = read(live,at+72)
    if (mode==='independent') {
      assert.deepEqual(view.cooldowns.map(t=>[t.recipeId,t.status,t.remainingSecondsNow]),[[11479,'cooling',3539]])
      assert.equal(view.recipes.Alchemy.recipes.find(r=>r.recipeId===17187).cooldown.status,'unknown')
    } else {
      assert.equal(view.cooldowns.find(t=>t.group).lastSeen.remainingSeconds,169200)
      assert.ok(view.cooldowns.some(t=>t.item===15846))
    }
  }
})

test('a confirmed craft without a readable clock invalidates the affected estimate', () => {
  const session = harness('craft-sequence','unreadable-cast')
  const view = read(replay({session}).session['/live'],at+72)
  assert.deepEqual(view.cooldowns,[])
  assert.equal(view.recipes.Alchemy.recipes[0].cooldown.status,'unknown')
})

test('a returning PC cannot redate its closed profession inside a new tools envelope', () => {
  let previous
  for (const [age,pc,seq,alchemy,seconds,expected] of [
    [0,'a',42,42,0,0], [1,'b',1,1,120,120], [2,'a',43,42,0,119], [3,'b',2,2,300,300],
  ]) {
    received = at+age
    const doc = fixture()
    doc.characters.owner.sections.craftCooldowns = record({...snapshot([{...transmute,remainingSeconds:seconds},salt],seq),
      installationId:pc.repeat(24),coverage:{Alchemy:[alchemy,171],'@tools':[seq]}})
    const live = projectLive(doc)
    restoreCraftCooldowns(live.characters.owner,previous)
    const timers = read(live,received).cooldowns
    assert.equal(timers.find(t=>t.group).remainingSecondsNow,expected)
    assert.equal(timers.find(t=>t.item).lastSeen.capturedAt,iso(received))
    previous = structuredClone(live.characters.owner)
  }
})

// Stop at the last part of the nth carrier, before the next callback or login.
function through(lines,n) {
  const start = lines.map((l,i)=>l.includes(key)?i:-1).filter(i=>i>=0)[n-1]
  assert.ok(start != null, 'missing carrier '+n)
  return lines.slice(0,start+Number(lines[start].split(' ')[4].split('/')[1]))
}
function receive(raw,ingest,age,prior) {
  received = at+age
  const live = ingest(structuredClone(raw['/live']))
  restoreCraftCooldowns(live.characters.fixture,prior)
  return live
}

for (const mode of ['cast-close','cast-close-write','cast-close-logout','cast-close-reload','cast-close-tailor','cast-close-reopen']) {
  test('a cast followed by immediate window close: '+mode, () => {
    const end = harness('craft-sequence',mode)
    for (const tag of ['v0.4.2','current']) {
      const batch = replay({initial:through(end,1),invalidated:through(end,2),end},tag)
      for (const ingest of paths) {
        const first = receive(batch.initial,ingest,0)
        const middle = receive(batch.invalidated,ingest,11,first.characters.fixture)
        const live = receive(batch.end,ingest,mode==='cast-close-tailor'?65:mode==='cast-close-reopen'?21:11,
          mode==='cast-close-reload'?middle.characters.fixture:first.characters.fixture)
        const view = read(live,at+72)
        const rows = view.recipes.Alchemy.recipes
        for (const {cooldown} of rows.filter(r=>r.recipeId!==11479)) {
          assert.equal(cooldown.status,mode==='cast-close-reopen'?'cooling':'unknown')
          assert.equal(cooldown.remainingSecondsNow,mode==='cast-close-reopen'?169139:null)
        }
        if (mode!=='cast-close-reopen') {
          const iron = rows.find(r=>r.recipeId===11479).cooldown
          assert.equal(iron.lastSeen.capturedAt,iso(at))
          assert.equal(iron.remainingSecondsNow,3528)
        }
        if (mode==='cast-close-tailor') assert.equal(view.recipes.Tailoring.cooldown.status,'cooling')
      }
    }
  })
}

for (const mode of ['dedupe','failed-write']) test('only published rows advance the profession sequence: '+mode, () => {
  const end = harness('craft-sequence',mode)
  const batch = replay({initial:through(end,1),end})
  const first = unpack(batch.initial['/live']), last = unpack(batch.end['/live'])
  assert.deepEqual(last.coverage.Alchemy,first.coverage.Alchemy)
  assert.deepEqual(last.rows.filter(r=>r.profession==='Alchemy'),first.rows)
  assert.equal(last.sequence,first.sequence+1)
})

for (const mode of ['tool-missed','tool-missed-unreadable','missed-tailor','missed-alone','missed-reopen']) test('reload between helper pulls: '+mode, () => {
  const end = harness('craft-sequence',mode)
  const n = mode.startsWith('tool-')?2:1
  for (const tag of ['v0.4.2','current']) {
    const batch = replay({initial:through(end,n),cast:through(end,n+1),end},tag)
    const measured = unpack(batch.cast['/live'])
    if (mode!=='missed-reopen') assert.deepEqual(unpack(batch.end['/live']).coverage.Alchemy,[measured.sequence,171,'unknown'])
    assert.equal(measured.rows.find(r=>r.spell===17187).remainingSeconds,169200)
    for (const ingest of paths) for (const skip of [true,false]) {
      let prior = receive(batch.initial,ingest,0).characters.fixture
      if (!skip) prior = receive(batch.cast,ingest,11,prior).characters.fixture
      const live = receive(batch.end,ingest,20,prior)
      const view = read(live,at+72)
      if (mode==='tool-missed-unreadable') {
        const tool = view.cooldowns.find(t=>t.item===15846)
        assert.equal(tool.lastSeen.capturedAt,iso(at+(skip?0:11)))
        assert.equal(tool.remainingSecondsNow,255528)
      }
      const cd = view.recipes.Alchemy.recipes.find(r=>r.recipeId===17187).cooldown
      if (mode==='missed-reopen' || !skip) {
        assert.equal(cd.status,'cooling')
        assert.equal(cd.remainingSecondsNow,169139)
        assert.equal(cd.lastSeen.capturedAt,iso(at+(mode==='missed-reopen'?20:11)))
      } else {
        assert.equal(cd.status,'unknown')
        assert.equal(cd.unknownSince,iso(at+20))
        assert.equal(cd.remainingSecondsNow,null)
        assert.ok(!view.cooldowns.some(t=>t.group==='transmute'))
      }
    }
  }
})

for (const startup of ['healthy','empty','spells','partial','line','bags','tailor','slow']) {
  test('reload startup preserves the missed profession sequence: '+startup, () => {
    const n = startup==='tailor' ? 1 : 2
    const end = harness('craft-sequence',(n===1?'missed-':'tool-missed-')+'startup-'+startup)
    // The helper might pull any earlier tool update while the book is loading.
    const updates = end.filter(line=>line.includes(key)).length
    for (let i=n+2; i<updates; i++) {
      const early = unpack(replay({early:through(end,i)}).early['/live'])
      // Before the player record arrives the parser may still have the actual cast.
      if (early.sequence===n+1) assert.equal(early.rows.find(r=>r.spell===17187).remainingSeconds,169200)
      else assert.deepEqual(early.coverage.Alchemy,[n+1,171,'unknown'])
    }
    for (const tag of ['v0.4.2','current']) {
      const batch = replay({initial:through(end,n),cast:through(end,n+1),startup:end},tag)
      assert.equal(batch.startup['/live'].updatedAt,at+38)
      for (const ingest of paths) for (const skip of [true,false]) {
        let prior = receive(batch.initial,ingest,0).characters.fixture
        if (!skip) prior = receive(batch.cast,ingest,11,prior).characters.fixture
        const view = read(receive(batch.startup,ingest,38,prior),at+72)
        const cd = view.recipes.Alchemy.recipes.find(r=>r.recipeId===17187).cooldown
        assert.equal(cd.status,skip?'unknown':'cooling')
        assert.equal(cd.remainingSecondsNow,skip?null:169139)
        assert.equal(skip?cd.unknownSince:cd.lastSeen.capturedAt,iso(at+(skip?38:11)))
      }
      assert.deepEqual(unpack(batch.startup['/live']).coverage.Alchemy,[n+1,171,'unknown'])
    }
  })
}

test('a window with no readable recipe clocks does not send an empty replacement', () => {
  const lines = harness('heavy','normal')
  assert.ok(lines.some(line=>line.includes('Mana Potion')))
  assert.ok(!lines.some(line=>line.includes(key)))
})

for (const [mode,age,seconds] of [['potion',5024,164187],['delay',13,null],['delay-recover',14,169197]]) {
  test('a verified cast is isolated from failed or delayed recipe clocks: '+mode, () => {
    const end = harness('craft-sequence','tool-missed-'+mode)
    for (const tag of ['v0.4.2','current']) {
      const batch = replay({initial:through(end,2),end},tag)
      for (const ingest of paths) {
        const prior = receive(batch.initial,ingest,0).characters.fixture
        const view = read(receive(batch.end,ingest,age,prior),at+age)
        for (const id of [17187,17562]) {
          const cd = view.recipes.Alchemy.recipes.find(r=>r.recipeId===id).cooldown
          assert.equal(cd.status,seconds===null?'unknown':'cooling')
          assert.equal(cd.remainingSecondsNow,seconds)
        }
      }
    }
  })
}

test('legacy-only recipe lists preserve main IDs and reagents without reading a cooldown', () => {
  const session = harness('craft-sequence','legacy-list')
  for (const tag of ['v0.4.2','current']) {
    const doc = replay({session},tag).session['/live']
    const job = read(projectLive(doc)).recipes.Alchemy
    assert.deepEqual(job.recipes.map(r=>r.recipeId),[17187,17562])
    assert.equal(job.recipes[0].reagents[0].item,12359)
    assert.ok(job.recipes.every(r=>r.cooldown.status==='unknown'))
  }
})

test('reload with no modern APIs keeps the original server receipt when already seen', () => {
  const end = harness('craft-sequence','reload-no-api')
  const batch = replay({initial:through(end,1),end})
  for (const ingest of paths) {
    const first = receive(batch.initial,ingest,0)
    const live = receive(batch.end,ingest,30,first.characters.fixture)
    assert.deepEqual(times(read(live,at+30).cooldowns[0]),[iso(at+169200),169170,'cooling',iso(at)])
  }
})

for (const n of [41,128]) test('large logout invalidates only the cast within the bounded read: '+n, () => {
  const session = harness('craft-sequence','logout-'+n)
  const data = unpack(replay({session}).session['/live'])
  assert.equal(data.rows.length,n-1)
  assert.ok(data.rows.every(r=>r.spell!==800001))
})

test('a cast before the reopened roster callback invalidates an already received old timer', () => {
  const end = harness('craft-sequence','missed-before-roster')
  const batch = replay({initial:through(end,1),end})
  const prior = receive(batch.initial,projectLive,0)
  const live = receive(batch.end,projectLive,11,prior.characters.fixture)
  assert.equal(read(live,at+72).recipes.Alchemy.cooldown.status,'unknown')
})

test('a tool upload preceding profession discovery cannot acknowledge a skipped recipe sequence', () => {
  let prior
  for (const [seq,coverage,rows] of [[1,{Alchemy:[1,171]},[transmute]],[3,{'@tools':[3]},[salt]],
    [4,{Alchemy:[2,171,'unknown']},[]]]) {
    const live = fixture()
    live.characters.owner.sections.craftCooldowns = record({...snapshot(rows,seq),coverage})
    const owner = projectLive(live).characters.owner
    restoreCraftCooldowns(owner,prior)
    prior = owner
  }
  assert.deepEqual(prior.sections.craftCooldowns.data.rows,[salt])
})

for (const mode of ['removed','relearn','last-profession']) test('confirmed membership change clears archived timers: '+mode, () => {
  const end = harness('craft-sequence',mode)
  const batch = replay({initial:through(end,1),end})
  for (const ingest of paths) {
    const prior = receive(batch.initial,ingest,0).characters.fixture
    assert.deepEqual(read(receive(batch.end,ingest,901,prior),at+901).cooldowns,[])
  }
})
