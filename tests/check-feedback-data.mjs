import assert from 'node:assert/strict'
import {test} from 'node:test'
import {normalizeCharacter} from '../server/armory.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'

const id = 'fixture-owner'
const now = 1796410000
const at = new Date((now - 3600) * 1000).toISOString()
const snapshot = {characters: [{id, market: 'test'}], markets: {test: {6358: {copper: 123, scanDay: at.slice(0, 10)}}}}
const armory = {status: 'known', as_of: at, source: 'armory', data: normalizeCharacter({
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
  assert.deepEqual(main.current[0].weapon, {minDamage: 32, maxDamage: 60, speedSeconds: 2.5})
  assert.equal(main.current[0].as_of, at)
  assert.deepEqual(main.upgrades.map(row => [row.item, row.gain]), [[102, 6]])
  const uncatalogued = upgrades(assembleState(snapshot, null), 'finger')
  assert.equal(uncatalogued.upgradeStatus, 'unknown')
  assert.equal(uncatalogued.slots[0].current[0].item, 104)
})

test('addon gear wins and a different linked class cannot supply equipment', () => {
  const addon = {characters: [{id, job: 'WARRIOR', equipment: [{slot: 16, id: 105, itemLevel: 44}]}]}
  const out = upgrades(assembleState(addon, null, {gear}))
  assert.equal(out.slots[0].current[0].item, 105)
  assert.ok(!out.evidence.some(row => row.src === 'armory'))
  assert.equal(upgrades(assembleState(addon, null, {gear}), 'finger').equipment, undefined)
  const other = upgrades(assembleState({characters: [{id, job: 'MAGE'}]}, null, {gear}))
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
