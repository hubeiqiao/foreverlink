import assert from 'node:assert/strict'
import {test} from 'node:test'
import {normalizeCharacter} from '../server/armory.mjs'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {bare, expanded} from './provenance.mjs'
import {resolveTool} from '../server/tool-query.mjs'
const callTool = expanded(compactCallTool)

const id = 'fixture-owner'
const now = 1796410000
const at = new Date((now - 3600) * 1000).toISOString()
const snapshot = {characters: [{id, market: 'test'}], markets: {test: {6358: {copper: 123, scanDay: at.slice(0, 10)}}}}
const armory = {status: 'known', url: 'https://fixture.invalid/testy-fixturewood', as_of: at, source: 'armory', data: normalizeCharacter({
  class: 'Warrior', level: 42, gear: {
    mainHand: {id: 101, name: 'Fixture blade', level: {value: 40},
      weapon: {damage: {min_value: 32, max_value: 60}, attack_speed: {value: 2500}}},
    leftFinger: {id: 104, name: 'Fixture ring'},
  },
})}
const gear = {items: {
  102: ['Fixture upgrade', 3, 46, 42, 2, 7, 'Main Hand', 'Fixture dungeon'],
  103: ['Too high', 3, 51, 50, 2, 7, 'Main Hand', 'Fixture dungeon'],
}}
const read = (tool, args, input) => callTool(resolveTool(tool, args), args, input, now).structuredContent
const upgrades = (state, slot = 'weapon') => read('equipment', {view: 'upgrades', slot}, {...state, armory})

test('Armory-only gear enters the comparison with observed weapon data, class, level and age', () => {
  const out = upgrades(assembleState(null, null, {gear}))
  assert.equal(out.sources?.equipment?.src, 'armory')
  assert.equal(out.sources.equipment.ageSeconds, 3600)
  assert.equal(out.equipment[0].source, 'armory')
  assert.ok(out.evidence.some(row => row.src === 'armory' && row.as_of === at))
  const main = out.slots.find(row => row.slot === 'main')
  assert.deepEqual(bare(main.current[0].weapon), {minDamage: 32, maxDamage: 60, speedSeconds: 2.5})
  assert.equal(main.current[0].as_of, at)
  assert.deepEqual(main.upgrades.map(row => [row.item, row.gain]), [[102, 6]])
  const uncatalogued = upgrades(assembleState({characters: [{id, name: 'Testy Fixturewood'}]}, null), 'finger')
  assert.equal(uncatalogued.upgradeStatus, 'unknown')
  assert.equal(uncatalogued.slots[0].current[0].item, 104)
})

test('localized and unidentified labels allow linked Armory gear comparisons', () => {
  for (const label of ['Krieger', 'Guerrière', '未知', 'Unlisted']) {
    for (const [job, profileClass] of [[label, 'Warrior'], ['WARRIOR', label]]) {
      const input = assembleState({characters: [{id, name: 'Testy Fixturewood', job}]}, null, {gear},
        {armory: {...armory, data: {...armory.data, class: profileClass}}})
      const out = read('equipment', {view: 'upgrades', slot: 'weapon'}, input)
      assert.equal(out.equipment?.[0]?.source, 'armory', label)
      assert.equal(out.slots[0].current[0].item, 101)
    }
  }
})

test('addon gear wins and a different linked class cannot supply equipment', () => {
  const addon = {characters: [{id, name: 'Testy Fixturewood', job: 'WARRIOR', equipment: [{slot: 16, id: 105, itemLevel: 44}]}]}
  const out = upgrades(assembleState(addon, null, {gear}))
  assert.equal(out.slots[0].current[0].item, 105)
  assert.ok(!out.evidence.some(row => row.src === 'armory'))
  assert.equal(upgrades(assembleState(addon, null, {gear}), 'finger').equipment, undefined)
  const other = upgrades(assembleState({characters: [{id, name: 'Testy Fixturewood', job: 'MAGE'}]}, null, {gear}))
  assert.equal(other.status, 'unknown')
  assert.equal(other.equipment, undefined)
})

const price = (item, db, lang = 'en', snap = snapshot) =>
  read('economy', {view: 'price', item, lang}, assembleState(snap, null, db))

test('English and Chinese fishing names resolve without a profession addon or matching auction', () => {
  for (const [term, item] of [['  RAW BRILLIANT SMALLFISH ', 6291], ['美味小鱼', 6290], ['Firefin Snapper', 6359],
    ['石鳞鳗', 13422], ['Nightfin Soup', 13931], ['新鲜的夜鳞鲷鱼', 13759], ['Blackmouth Oil', 6370],
    ['Winter Squid', 13755], ['水下诱鱼器', 6533], ['Raw Greater Sagefish', 21153]]) {
    const out = price(term)
    assert.equal(out.item, item, term)
    assert.equal(out.itemRecognized, true)
    assert.equal(out.status, 'unknown')
    assert.match(out.why, /no auction observation/i)
  }
  assert.equal(price('Fixture nonfish').itemRecognized, false)
  assert.equal(price('石鳞鳗', null, 'zh', null).item, 13422)
  assert.equal(price('Oily Blackmouth', null, 'zh').name, '黑口鱼')
  assert.equal(price('黑口鱼').copper, 123)
})

test('exact lookups search all catalog IDs independently of output locale, retaining ambiguity', () => {
  const db = {items: {81: {n: 'Fixture fish', zn: '测试鱼'}}, names: {items: {82: 'Fixture fish oil'}}}
  assert.equal(price('测试鱼', db).item, 81)
  assert.equal(price('Fixture fish oil', db, 'zh').item, 82)
  assert.equal(price('Fixture fish', db, 'zh').name, '测试鱼')
  assert.equal(price('Fixture fish', {...db, names: {items: {82: 'Fixture fish'}}}).status, 'ambiguous')
})

test('a full Armory profile leaves room for slot comparisons under the MCP budget', () => {
  const slots = ['head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hand', 'waist', 'legs', 'feet',
    'leftFinger', 'rightFinger', 'leftTrinket', 'rightTrinket', 'mainHand', 'offHand', 'ranged']
  const items = Object.fromEntries(slots.map((slot, i) => [slot, {id: i + 1, name: 'Fixture item of the Emerald',
    level: {value: 35}, enchantments: [{enchantment_id: 17, display_string: 'Fixture +15'}],
    stats: [{type: 'Strength', value: 30}, {type: 'Agility', value: 18}], spells: [{description: 'Equip: fixture +20'}]}]))
  const data = normalizeCharacter({gear: items, class: 'Warrior', level: 42})
  const state = assembleState(null, null, {gear}, {armory: {...armory, data}})
  const result = callTool('gear_upgrades', {}, state, now)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 48 * 1024)
  const out = result.structuredContent
  assert.equal(out.status, 'known')
  assert.equal(out.sources.equipment.ageSeconds, 3600)
  assert.equal(out.slots.find(row => row.slot === 'main').upgrades[0].item, 102)
  assert.equal(out.equipment.length, slots.length)
})

test('resolving a saved price by name preserves the separate faction and neutral observations', () => {
  const ahScan = {eventTime: now, data: {at: now, items: [[6358, 234, 1, 1, 234]]}}
  const live = {currentCharacter: id, characters: {[id]: {sections: {ahScan}}}}
  const out = read('economy', {view: 'price', item: 'Oily Blackmouth'}, assembleState(snapshot, live))
  assert.equal(out.copper, 123)
  assert.equal(out.houses.faction.copper, 234)
  assert.equal(out.houses.neutral, null)
})

test('item names resolve from the player’s own captures, suffix variants and punctuation, with suggestions otherwise', () => {
  const ahScan = {eventTime: now, data: {at: now - 60, items: [[900001, 5000, 1, 12, 5000], [900002, 7000, 2, 11, 7000],
    [900004, 900, 1, 3, 900], [900005, 4400, 1, 10, 4400]]}}
  const bags = {eventTime: now, data: {items: [[900004, 1]], itemNames: {900003: 'Fixture Bagged Mace'},
    gear: [[900004, 1, {name: 'Fixture Sword', displayName: 'Fixture Sword of the Monkey', suffixID: 1}]]}}
  const pricesNeutral = {eventTime: now, source: 'ForeverLink', data: {source: 'Auctionator', market: 'neutral',
    prices: [{id: 900005, name: 'Fixture Forever Blade', min: 4400}]}}
  const live = {currentCharacter: id, characters: {[id]: {sections: {ahScan, bags, pricesNeutral}}}}
  const db = {items: {900002: {n: 'Grimgor\'s Warhammer'}}, gear: {items: {900001: ['Fixture Glaive', 3, 40, 35, 2, 17, 'Two-Hand', 'World drop']}}}
  const state = assembleState(snapshot, live, db)
  const lookup = (item, view = 'price') => read('economy', {view, item}, state)
  for (const [term, item, copper] of [['Fixture Glaive of the Bear', 900001, 5000], ['  grimgor’s   WARHAMMER ', 900002, 7000],
    ['Fixture Sword of the Monkey', 900004, 900], ['Fixture Forever Blade', 900005, 4400], ['Fixture Glaive', 900001, 5000]]) {
    const out = lookup(term)
    assert.equal(out.item, item, term)
    assert.equal(out.itemRecognized, true, term)
    assert.equal(out.houses.faction.copper, copper, term)
    const history = lookup(term, 'history')
    assert.equal(history.item, item, term)
    assert.equal(history.series.faction.latest.copper, copper, term)
  }
  assert.equal(lookup('Fixture Sword of the Monkey', 'inventory').item, 900004)
  const miss = lookup('Fixture Glaiv')
  assert.equal(miss.itemRecognized, false)
  assert.ok(miss.suggestions.some(row => row.item === 900001 && row.name === 'Fixture Glaive'), JSON.stringify(miss))
  assert.match(miss.why, /Fixture Glaive/)
  assert.ok(lookup('Warhammer', 'history').suggestions.some(row => row.item === 900002))
  assert.ok(lookup('Fixture Blade', 'inventory').suggestions.some(row => row.item === 900005))
})
