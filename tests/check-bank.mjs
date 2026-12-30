import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool, cleanLive} from '../server/mcp-core.mjs'
import {expanded} from './provenance.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {mergeSavedBank} from '../server/bank.mjs'
import {ownedCounter} from '../server/known.mjs'
import worker from '../server/worker.mjs'
const callTool = expanded(compactCallTool)

const id = 'fixture-owner', now = 1796450000
const at = t => new Date(t * 1000).toISOString()
const capture = (items, eventTime = now - 30) => ({source: 'general.log', eventTime, data: {items}})
const read = (name, args, snapshot, live, db) =>
  callTool(resolveTool(name, args), args, assembleState(snapshot, live, db), now).structuredContent
const fixture = () => ({
  snapshot: {
    savedUTC: {'fixture-BagBrother': at(now - 100)},
    auctionItems: {itemNames: {2589: 'Linen Cloth'}, itemNamesZh: {2589: '亚麻布'}},
    characters: [{id, level: 59, job: 'HUNTER', equipment: [{slot: 2, id: 110}],
      bank: {'-1': [{slot: 1, id: 2589, count: 2}]}}],
  },
  live: {currentCharacter: id, characters: {[id]: {sections: {
    bags: capture([[2589, 3]]), bank: capture([[2589, 10]]),
  }, recipes: {'First Aid': {source: 'general.log', eventTime: now - 15, data: {
    recipes: [{name: 'Linen Bandage', item: 1251, min: 1, max: 1, mats: [[2589, 2]]}],
  }}}}}},
})

test('a self-hosted Worker drops the character token of the saved equipment before storing', async () => {
  const token = 'a1b2c3d4e5f60718293a4b5c', items = [[1, 16465, {cur: 80, max: 100}]]
  const save = {markets: {}, savedUTC: {}, generation: now, characters: [{id, job: 'HUNTER', level: 59,
    levelSource: 'SavedVariables:ForeverLink identity', levelAt: at(now - 5),
    readiness: {equip: {eventTime: now - 10, data: {items, login: {token, since: now - 60}}}}}]}
  const stored = {}
  const LIVE = {idFromName: () => '', get: () => ({putDocument(kind, doc) { stored.object = structuredClone(doc) }})}
  const DATA = {get: async () => null, put: async (key, value) => { stored[key] = JSON.parse(value) }}
  for (const env of [{LIVE}, {DATA}]) {
    const result = await worker.fetch(new Request('https://fixture.invalid/snapshot', {
      method: 'PUT', headers: {Authorization: 'Bearer ' + 'w'.repeat(32)}, body: JSON.stringify(save),
    }), {...env, WRITE_TOKEN: 'w'.repeat(32)})
    assert.equal(result.status, 204)
  }
  for (const key of ['object', 'latest']) {
    assert.deepEqual(stored[key].characters[0].readiness.equip, {eventTime: now - 10, data: {items}}, key)
  }
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(token))
})

const detail = {view: 'detail', section: 'bank'}
const lookup = {view: 'inventory', item: '2589'}

test('self-hosted snapshot storage retains only the same owner’s bank at its original save time', async () => {
  let saved
  const env = {WRITE_TOKEN: 'w'.repeat(32), DATA: {
    get: () => saved && structuredClone(saved), put: (_, value) => { saved = JSON.parse(value) },
  }}
  const upload = async (owner, t, bank) => {
    const result = await worker.fetch(new Request('https://fixture.invalid/snapshot', {
      method: 'PUT', headers: {Authorization: 'Bearer ' + env.WRITE_TOKEN},
      body: JSON.stringify({markets: {}, savedUTC: {'fixture-BagBrother': at(t)}, characters: [{id: owner, bank}]}),
    }), env)
    assert.equal(result.status, 204)
  }
  await upload(id, now - 300, {6: [{id: 2589, count: 5}]})
  await upload(id, now - 200, {6: []})
  await upload(id, now - 100, undefined)
  const kept = read('character', detail, saved, null).bank
  assert.deepEqual([kept.items[0]?.count, kept.as_of], [5, at(now - 300)])
  assert.equal(saved.savedUTC['fixture-BagBrother'], at(now - 100))
  await upload('fixture-alt', now - 1, {6: []})
  assert.equal(read('character', detail, saved, null).bank.count, null)
})

test('unread banks are unknown in both views, even in legacy stored documents', () => {
  for (const data of [{items: []}, {items: [], emptySlots: 0}, {items: [], emptySlots: true},
    {items: [[0, 1]]}, {items: [[2589, 0]]}, {items: [['bad', 1]], emptySlots: 98}, {}]) {
    for (const saved of [undefined, {}, {6: [], 7: []}, {6: [{slot: 1, id: null, count: null}]}]) {
      const {snapshot, live} = fixture()
      snapshot.characters[0].bank = saved
      live.characters[id].sections.bank = {source: 'savedvariables', eventTime: now - 2, data}
      for (const input of [projectLive(live), live]) {
        const {bank} = read('character', detail, snapshot, input)
        assert.deepEqual([bank.status, bank.count, bank.as_of, bank.verifiedEmpty], ['unknown', null, null, undefined])
        assert.match(bank.why, /bank/i)
        const stock = read('economy', lookup, snapshot, input)
        assert.deepEqual([stock.status, stock.bank.count, stock.bank.as_of, stock.observedTotal],
          ['partial', null, null, 3])
        assert.equal(read('character', {view: 'detail'}, snapshot, input).bank.count, null)
      }
    }
  }
})

test('an empty BagBrother save cannot displace a live bank, and vice versa', () => {
  const {snapshot, live} = fixture()
  snapshot.savedUTC['fixture-BagBrother'] = at(now - 1)
  snapshot.characters[0].bank = {6: [], 7: []}
  const kept = read('character', detail, snapshot, live).bank
  assert.deepEqual([kept.items[0]?.count, kept.as_of, kept.verifiedEmpty], [10, at(now - 30), undefined])
  assert.equal(read('economy', lookup, snapshot, live).bank.count, 10)
  snapshot.characters[0].bank = {6: [{slot: 1, id: 2589, count: 2}]}
  snapshot.savedUTC['fixture-BagBrother'] = at(now - 100)
  live.characters[id].sections.bank = capture([])
  const saved = read('economy', lookup, snapshot, live).bank
  assert.deepEqual([saved.count, saved.as_of], [2, at(now - 100)])
})

test('helpers can put the reagent bag in saved bank slot 5, also beside a keyring', () => {
  const {snapshot, live} = fixture()
  const reagent = [{slot: 1, id: 2589, count: 80}]
  const bank = snapshot.characters[0].bank = {5: reagent, 6: []}
  snapshot.savedUTC['fixture-BagBrother'] = at(now - 1)
  assert.equal(read('character', detail, snapshot, null).bank.count, null)
  assert.equal(read('economy', lookup, snapshot, live).bank.count, 10)
  bank[6] = [{slot: 1, id: 2589, count: 9}]
  assert.equal(read('economy', lookup, snapshot, null).bank.count, 9)
  assert.equal(read('economy', {...lookup, item: '4306'}, snapshot, null).bank.count, null)
  assert.equal(read('character', detail, snapshot, null).bank.status, 'partial')
  // Container -1 is the keyring. It does not turn the reagent bag into a bank tab, and its keys are not in the bank.
  for (const keys of [[], [{slot: 1, id: 7146, count: 1}]]) {
    bank[-1] = keys
    assert.equal(read('economy', lookup, snapshot, null).bank.count, 9)
    assert.equal(read('character', detail, snapshot, null).bank.items.length, 1)
  }
})

test('reagents of a player with keys are counted once and go back to the bags', () => {
  const {snapshot} = fixture(), owner = snapshot.characters[0]
  const reagent = [{slot: 1, id: 2589, count: 172}]
  owner.bags = {0: []}
  owner.bank = {5: reagent, 6: [{slot: 1, id: 4306, count: 2}], '-1': [{slot: 1, id: 7146, count: 1}]}
  mergeSavedBank(snapshot, null)
  assert.deepEqual([owner.bags[5], owner.bank], [reagent, {5: [], 6: [{slot: 1, id: 4306, count: 2}]}])
  const {bags, bank, observedTotal} = read('economy', lookup, snapshot, null)
  assert.deepEqual([bags.count, bank.count ?? 0, observedTotal], [172, 0, 172])
  // Read a second time, from storage, nothing changes.
  const again = structuredClone(snapshot)
  mergeSavedBank(again, snapshot)
  assert.deepEqual([again.characters[0].bags, again.characters[0].bank], [owner.bags, owner.bank])
})

test('a confirmed empty bank survives projection and its timestamp survives a later file save', () => {
  for (const source of ['general.log', 'savedvariables']) {
    const {snapshot, live} = fixture()
    const original = structuredClone(snapshot)
    snapshot.savedUTC['fixture-BagBrother'] = at(now - 1)
    mergeSavedBank(snapshot, original)
    live.characters[id].sections.bank = {source, eventTime: now - 10, data: {items: [], emptySlots: 196}}
    const projected = projectLive(live)
    const bank = read('character', detail, snapshot, projected).bank
    assert.deepEqual([bank.items, bank.count, bank.src, bank.as_of, bank.verifiedEmpty],
      [[], 0, source + '/bank', at(now - 10), true])
    const stock = read('economy', lookup, snapshot, projected).bank
    assert.deepEqual([stock.count, stock.src, stock.as_of, stock.verifiedEmpty], [0, source + '/bank', at(now - 10), true])
  }
})

test('an unchanged file keeps its own date, but a subsequent deposit supersedes a verified empty bank', () => {
  const {live} = fixture()
  live.characters[id].sections.bank = {...capture([]), data: {items: [], emptySlots: 40}}
  const save = (bank, age, previous) => {
    const doc = {characters: [{id, bank}], savedUTC: {'fixture-BagBrother': at(now - age)}}
    mergeSavedBank(doc, previous)
    return doc
  }
  const original = save({6: [{slot: 1, id: 2589, count: 2}]}, 100)
  const rewrite = save({6: [{slot: 1, id: 2589, count: 2}]}, 20, original)
  assert.equal(read('economy', lookup, rewrite, live).bank.count, 0)
  const changed = save({6: [{slot: 1, id: 2589, count: 10}]}, 10, rewrite)
  for (const doc of [changed, save({6: [{count: 10, id: 2589, slot: 1}], 7: []}, 1, changed)]) {
    const bank = read('character', detail, doc, live).bank
    assert.deepEqual([bank.count, bank.items[0]?.count, bank.as_of], [1, 10, at(now - 10)])
    assert.equal(read('economy', lookup, doc, live).bank.count, 10)
  }
})

test('an early helper scanning only through tab 11 never erases tab 14 or overrides a complete read', () => {
  const {live, snapshot} = fixture()
  snapshot.characters[0].bank = {14: [{id: 2589, count: 3}]}
  const partial = () => ({characters: [{id, bank: {5: [{id: 2589, count: 99}], 6: [{id: 4306, count: 1}]}}],
    savedUTC: {'fixture-BagBrother': at(now - 1)}})
  const next = partial()
  mergeSavedBank(next, snapshot)
  assert.equal(read('economy', lookup, next, null).bank.count, 3)
  const first = partial()
  mergeSavedBank(first)
  for (const doc of [partial(), JSON.parse(JSON.stringify(first))]) {
    assert.equal(read('economy', lookup, doc, live).bank.count, 10)
    assert.deepEqual(read('character', detail, doc, null).bank.items.map(row => row.id), [4306])
  }
})

test('same-second moves require ordered log lines, and logout cannot restamp them', () => {
  const {snapshot, live} = fixture()
  live.characters[id].sections.bank.lineTime = now - 29.9
  const next = (source, lineTime, items) => ({characters: {[id]: {sections: {
    bank: {...capture(items), source, lineTime},
  }}}})
  const moved = cleanLive(next('general.log', now - 29.8, [[2589, 7]]), live)
  const replayed = cleanLive(next('savedvariables', null, [[2589, 10]]), moved)
  const stock = read('economy', lookup, snapshot, replayed).bank
  assert.deepEqual([stock.count, stock.as_of, stock.src], [7, at(now - 30), 'general.log/bank'])
})

test('only the matching bank log can use a released helper’s empty slot supplement', () => {
  const key = '!FLK2:bank'.padEnd(121, '_')
  for (const offset of [0, -1, 1]) {
    const {snapshot, live} = fixture()
    delete snapshot.characters[0].bank
    const c = live.characters[id]
    c.sections.bank = capture([])
    c.recipes[key] = {source: 'general.log', eventTime: now - 30 + offset,
      data: {profession: key, count: 1, recipes: [{name: '{"emptySlots":98,"items":[[2589,99]]}'}]}}
    const projected = projectLive(live)
    assert.equal(projected.characters[id].recipes[key], undefined)
    assert.equal(read('character', detail, snapshot, projected).bank.count, offset ? null : 0)
  }
})

test('craft counts observed bags and bank separately and cites the selected bank capture', () => {
  const {snapshot, live} = fixture()
  const args = {view: 'craft', recipe: 'bandage', quantity: 7}
  const result = read('economy', args, snapshot, live)
  const [plan] = result.plans
  const {bags, bank, total} = plan.reagents[0].have
  assert.deepEqual([bags, bank, total, plan.reagents[0].toBuy, plan.canCraftNow], [3, 10, 13, 1, 6])
  assert.ok(result.evidence.some(e => e.src === 'general.log/bank' && e.as_of === at(now - 30)))
  assert.ok(result.assumptions.bank.includes(at(now - 30)))
  snapshot.savedUTC['fixture-BagBrother'] = at(now - 10)
  const fallback = read('economy', args, snapshot, live)
  assert.equal(fallback.plans[0].reagents[0].have.bank, 2)
  assert.ok(fallback.evidence.some(e => e.src === 'SavedVariables:BagBrother/bank' && e.as_of === at(now - 10)))
  assert.ok(!fallback.evidence.some(e => e.src === 'general.log/bank'))
})

test('character inventory sections show names, counts, capture times and bounded results', () => {
  const {snapshot, live} = fixture()
  const args = {view: 'detail', section: 'bank'}
  const details = read('character', args, snapshot, live)
  const {items: [cloth], count, src, as_of} = details.bank
  assert.deepEqual([cloth.id, cloth.name, cloth.count, count, src, as_of], [2589, 'Linen Cloth', 10, 1, 'general.log/bank', at(now - 30)])
  assert.equal(details.equipment, undefined)
  assert.equal(read('character', {...args, lang: 'zh'}, snapshot, live).bank.items[0].name, '亚麻布')
  assert.equal(read('character', {...args, section: 'bags'}, snapshot, live).bags.items[0].count, 3)
  assert.equal(read('character', {view: 'detail'}, snapshot, live).bank.items[0].count, 10)
  assert.equal(read('character', args, snapshot, null).bank.items[0].count, 2)

  live.characters[id].sections.bank.data.items = Array.from({length: 80}, (_, i) => [i + 100, 1])
  const first = read('character', args, snapshot, live).bank
  assert.equal(first.count, 80)
  assert.equal(first.truncated, true)
  const second = read('character', {...args, offset: first.nextOffset}, snapshot, live).bank
  assert.equal(second.items[0].id, first.items.at(-1).id + 1)
})

test('upgrades put a usable owned bank item ahead of an item to buy and honor the slot cap', () => {
  const {snapshot, live} = fixture()
  live.characters[id].sections.bank.data.items = [[120, 1], [130, 1], [140, 1], [150, 1]]
  live.characters[id].sections.bags.data.items = [[160, 1]]
  const neck = (ilvl, req, mask = 0) => ['项链', 3, ilvl, req, 4, 0, 'Neck', '商人', 0, mask]
  const db = {gear: {items: {110: neck(40, 30), 120: neck(65, 59), 130: neck(75, 60),
    140: neck(80, 59, 128), 150: neck(32, 59), 160: neck(62, 58), 170: neck(56, 58)}}}
  const args = {view: 'upgrades', slot: 'neck', maxRequiredLevel: 59, perSlot: 3}
  const result = read('equipment', args, snapshot, live, db)
  const {upgrades} = result.slots[0]
  assert.deepEqual(upgrades.map(row => [row.item, row.owned, row.location]),
    [[120, true, 'bank'], [160, true, 'bags'], [170, undefined, undefined]])
  assert.deepEqual([upgrades[0].src, upgrades[0].as_of], ['general.log/bank', at(now - 30)])
  assert.ok(result.evidence.some(e => e.src === upgrades[0].src && e.as_of === upgrades[0].as_of))
  assert.deepEqual(read('equipment', {...args, perSlot: 1}, snapshot, live, db).slots[0].upgrades.map(row => row.item), [120])
})

test('bag and bank details list each container with its free slots, or say they were not captured', () => {
  const {snapshot, live} = fixture()
  const {bags, bank} = live.characters[id].sections
  const show = (section, extra) => read('character', {view: 'detail', section, ...extra}, snapshot, projectLive(structuredClone(live)))[section]
  for (const kind of ['bags', 'bank']) {
    const {slots} = show(kind)
    assert.deepEqual([slots.status, slots.total, slots.free, slots.as_of], ['unknown', undefined, undefined, null])
    assert.match(slots.why, kind === 'bank' ? /Open the bank once/ : /Log in/)
  }
  snapshot.auctionItems.itemNames[22251] = 'Fixture Herb Bag'
  bags.data.slots = [[0, 16, 16, 0, 0], [1, 20, 3, 22251, 32], [2, 14, 10, 0, 0], [5, 12, 1, 184937, 0]]
  bank.data.slots = [[6, 98, 40, 0, 0], [8, 24, 0, 14046, -1]]
  const {slots} = show('bags')
  assert.deepEqual([slots.total, slots.used, slots.free, slots.as_of], [62, 30, 32, at(now - 30)])
  assert.deepEqual([slots.ordinary.total, slots.ordinary.used, slots.ordinary.free], [30, 26, 4])
  assert.deepEqual(slots.containers.map(({slot, type, item, name, free}) => [slot, type, item, name, free]), [
    ['backpack', 'ordinary', undefined, undefined, 0], ['bag 1', 'herb bag', 22251, 'Fixture Herb Bag', 17],
    ['bag 2', 'ordinary', null, null, 4], ['reagent bag', 'reagent bag', 184937, null, 11]])
  bank.data.items = [[2589, 10], [77001, 4]]
  bank.data.itemNames = {14046: 'Fixture Runecloth Bag', 77001: 'Fixture Stored Ore'}
  assert.equal(show('bank').slots.containers[1].name, 'Fixture Runecloth Bag')
  assert.equal(show('bank').items.find(row => row.id === 77001).name, 'Fixture Stored Ore')
  const stored = show('bank').slots
  assert.deepEqual(stored.containers.map(row => [row.slot, row.type, row.size, row.used]),
    [['built-in bank', 'ordinary', 98, 40], ['bank bag 2', 'unknown', 24, 0]])
  bank.data.slots = [[-1, 24, 2, 0, 0], [5, 12, 0, 14046, 0]]
  assert.deepEqual(show('bank').slots.containers.map(row => row.slot), ['built-in bank', 'bank bag 1'])
  // One bad row would make every total wrong.
  for (const bad of [[[0, 16, 17, 0, 0]], [[0, 16, 1, 0, 0], [0, 16, 1, 0, 0]], [[0, 16, null, 0, 0]], []]) {
    bags.data.slots = bad
    assert.equal(show('bags').slots.status, 'unknown')
  }
  bags.data.slots = [[0, 16, 0, 0, 0]]
  bags.data.items = Array.from({length: 40}, (_, i) => [i + 100, 1])
  assert.equal(show('bags', {offset: 24}).slots, undefined, 'only the first page repeats the containers')
})

const carrier = (kind, text, eventTime) => {
  const profession = ('!FLK2:' + kind).padEnd(121, '_'), body = JSON.stringify({slots: text}), recipes = []
  for (let i = 0; i < body.length; i += 500) recipes.push({name: body.slice(i, i + 500)})
  return {[profession]: {source: 'general.log', eventTime, lineTime: eventTime, observedAt: eventTime, data: {profession, count: recipes.length, recipes}}}
}
// An invented character whose addon reports where each item is.
function placed({bags, bank, layouts = {}, version = '0.4.69'}) {
  const {snapshot, live} = fixture(), c = live.characters[id]
  c.client = {source: 'general.log', eventTime: now - 60, data: {version}}
  c.sections.bags = capture(bags ?? [])
  if (bank) c.sections.bank = capture(bank)
  for (const [kind, [text, at = now - 40]] of Object.entries(layouts)) Object.assign(c.recipes, carrier(kind, text, at))
  return {snapshot, live: projectLive({version: 1, ...live})}
}
const section = ({snapshot, live}, kind, extra) => read('character', {view: 'detail', section: kind, lang: 'en', ...extra}, snapshot, live)[kind]

test('bag and bank rows name the bag and slot of each item', () => {
  const doc = placed({bags: [[2589, 25], [6948, 1], [8831, 7]], bank: [[2589, 200], [77001, 1]], layouts: {
    bagLayout: ['0:2589x20,,2589x5,,,,,,,,,,,,,6948;2:;5:,8831x7'], bankLayout: ['6:2589x200;8:,,,77001', now - 500]}})
  const bags = section(doc, 'bags')
  assert.deepEqual(bags.items.map(row => [row.id, row.count, row.where]), [[2589, 25, 'backpack slot 1 (20), backpack slot 3 (5)'],
    [6948, 1, 'backpack slot 16 (1)'], [8831, 7, 'reagent bag slot 2 (7)']])
  assert.equal(bags.items[0].name, 'Linen Cloth')
  assert.deepEqual([bags.places.status, bags.places.src, bags.places.as_of], ['known', 'general.log/bagLayout', at(now - 40)])
  const bank = section(doc, 'bank')
  assert.deepEqual(bank.items.map(row => row.where), ['built-in bank slot 1 (200)', 'bank bag 2 slot 4 (1)'])
  assert.equal(bank.places.as_of, at(now - 500))
  // Classic Era numbers the bank from -1 and its bags from 5.
  const era = section(placed({bank: [[2589, 2]], layouts: {bankLayout: ['-1:2589;5:,2589']}}), 'bank')
  assert.equal(era.items[0].where, 'built-in bank slot 1 (1), bank bag 1 slot 2 (1)')
})

test('a key ring the addon listed is a place of its own, and settles that a key is missing', () => {
  const layouts = {bagLayout: ['0:2589x20;-2:,16309', now - 40]}, held = {bags: [[2589, 20], [16309, 1]], layouts}
  assert.equal(section(placed(held), 'bags').items.find(row => row.id === 16309).where, 'key ring slot 2 (1)')
  const owned = ({snapshot, live}, item) => ownedCounter(snapshot, snapshot.characters[0], live.characters[id], now)(item)
  const place = (doc, item) => owned(doc, item).missing.includes('bags')
  assert.equal(place(placed(held), 13704), false, 'the ring was read and has no such key')
  assert.equal(place(placed({...held, layouts: {bagLayout: ['0:2589x20;-2:', now - 40]}}), 13704), false, 'an empty ring was read too')
  assert.equal(place(placed({...held, layouts: {bagLayout: ['0:2589x20', now - 40]}}), 13704), true, 'an older addon never saw the ring')
})

test('looking up one item also says which bag and slot holds it', () => {
  const layouts = {bagLayout: ['0:2589x20,,2589x5;2:,,6948'], bankLayout: ['6:;8:,,,2589x200', now - 500]}
  const input = {bags: [[2589, 25], [6948, 1]], bank: [[2589, 200]]}
  const find = (options, item) => { const {snapshot, live} = placed({...input, ...options}); return read('economy', {view: 'inventory', item}, snapshot, live) }
  const linen = find({layouts}, '2589')
  assert.deepEqual([linen.bags.where, linen.bags.whereAsOf], ['backpack slot 1 (20), backpack slot 3 (5)', at(now - 40)])
  assert.deepEqual([linen.bank.where, linen.bank.whereAsOf, linen.places], ['bank bag 2 slot 4 (200)', at(now - 500), undefined])
  const stone = find({layouts}, '6948')
  assert.deepEqual([stone.bags.where, stone.bank.where, stone.places], ['bag 2 slot 3 (1)', undefined, undefined])
  assert.match(find({version: '0.4.68'}, '2589').places.needs, /^ForeverLink addon 0\.4\.69\+/)
  const moved = find({layouts, bags: [[2589, 30]], bank: []}, '2589')
  assert.deepEqual([moved.bags.where, moved.places], [undefined, {why: 'The count changed after its slot was read.'}])
})

test('an item that changed after the slots were read has no place', () => {
  const bags = section(placed({bags: [[2589, 30], [6948, 1]], layouts: {bagLayout: ['0:2589x20,6948']}}), 'bags')
  assert.deepEqual(bags.items.map(row => row.where), [undefined, 'backpack slot 2 (1)'])
  assert.equal(bags.places.status, 'partial')
  assert.match(bags.places.note, /without where changed after/)
  assert.equal(section(placed({bags: [[6948, 1]], layouts: {bagLayout: ['0:2589x20,6948']}}), 'bags').places.status, 'partial', 'an item that left')
})

test('without a slot record the answer says what is needed, never an empty place', () => {
  for (const [kind, step] of [['bags', /first read/], ['bank', /visit to the bank/]]) {
    const input = {bags: [[2589, 3]], bank: [[2589, 3]]}
    const old = section(placed({...input, version: '0.4.68'}), kind)
    assert.deepEqual([old.items[0].count, old.items[0].where, old.places.status], [3, undefined, 'unknown'])
    assert.match(old.places.needs, /^ForeverLink addon 0\.4\.69\+/)
    assert.match(section(placed(input), kind).places.needs, step)
  }
  // One bad cell would move every later slot.
  for (const bad of ['', '0:2589x20,Zedsynth', '0:2589;0:2589', '2589x20', '0:0', '0:2589x0', '0:' + ','.repeat(300), '0:2589;', 'x'.repeat(13000)]) {
    const doc = placed({bags: [[2589, 3]], layouts: {bagLayout: [bad]}})
    assert.equal(doc.live.characters[id].sections.bagLayout, undefined, bad.slice(0, 20))
    assert.equal(section(doc, 'bags').places.status, 'unknown')
  }
})

test('the bank slots outlive a helper restart, and an older read never replaces a newer one', () => {
  const input = {bank: [[2589, 4]], layouts: {bankLayout: ['6:2589x4', now - 500]}}
  const before = placed(input).live, after = placed({bank: [[2589, 4]]}).live
  cleanLive(after, before)
  assert.equal(after.characters[id].sections.bankLayout.eventTime, now - 500)
  const newer = placed({...input, layouts: {bankLayout: ['6:,2589x4', now - 20]}}).live
  assert.equal(cleanLive(structuredClone(newer), before).characters[id].sections.bankLayout.data.slots, '6:,2589x4')
  assert.equal(cleanLive(structuredClone(before), newer).characters[id].sections.bankLayout.data.slots, '6:,2589x4')
})

test('a full page with long names and many stacks stays inside the response budget and says what is not listed', () => {
  const ids = Array.from({length: 24}, (_, i) => 990001 + i), cells = Array.from({length: 864}, (_, i) => ids[i % 24] + 'x200')
  const text = Array.from({length: 9}, (_, i) => 6 + i + ':' + cells.slice(i * 96, i * 96 + 96).join(',')).join(';')
  const doc = placed({bank: ids.map(item => [item, 36 * 200]), layouts: {bankLayout: [text]}})
  doc.live.characters[id].sections.bank.data.itemNames = Object.fromEntries(ids.map(item => [item, '长"'.repeat(50)]))
  const result = compactCallTool(resolveTool('character', detail), detail, assembleState(doc.snapshot, doc.live), now)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 48 * 1024)
  const bank = section(doc, 'bank')
  assert.equal(bank.items.length, 24)
  assert.match(bank.items[0].where, /^(built-in bank slot \d+ \(200\), ){4}.*, and 30 more slots not listed$/)
  // The whole character view keeps its size: places belong to the bags and bank sections.
  const all = read('character', {view: 'detail'}, doc.snapshot, doc.live).bank
  assert.deepEqual([all.places, all.items[0].where], [undefined, undefined])
})

test('missing bags and bank say that ForeverLink records them and no other addon is needed', () => {
  const {snapshot} = fixture()
  delete snapshot.characters[0].bank
  // A saved character with no live companion data.
  for (const live of [null, {currentCharacter: id, characters: {}}]) {
    for (const [kind, step] of [['bags', /at login/], ['bank', /when you open it/]]) {
      const out = read('character', {view: 'detail', section: kind}, snapshot, live)
      assert.equal(out[kind].status, 'unknown')
      assert.equal(out[kind].count, null)
      assert.match(out[kind].why, /ForeverLink addon records/)
      assert.match(out[kind].why, step)
      assert.match(out[kind].why, /No other addon is needed/)
      assert.notEqual(out.addonHint?.action, 'install')
    }
  }
})
