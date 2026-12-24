import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool, mergeMarket} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {fixture} from './eval/fixture.mjs'

const now = 1796900000
const flask = 13510, elixir = 9206, potion = 13457, recipe = 9999, oil = 20748, stew = 777
function read(change, args = {}) {
  const {id, snapshot, live, db, market} = fixture(now, false, {compact: true})
  const sections = live.characters[id].sections
  delete snapshot.goals.raid_dates
  sections.bank.eventTime = now - 3 * 86400
  Object.assign(snapshot.auctionItems.itemNames, {[flask]: 'Flask of the Fixture', [elixir]: 'Elixir of Fixtures', [recipe]: 'Recipe: Elixir of Fixtures', [oil]: 'Brilliant Mana Oil', [stew]: 'Fixture Stew'})
  Object.assign(snapshot.auctionItems.itemNamesZh, {[flask]: '测试合剂', [elixir]: '测试药剂'})
  sections.bags.data.items.push([elixir, 5], [recipe, 1])
  sections.bank.data.items.push([flask, 2], [elixir, 10], [oil, 1])
  sections.equip.data.items = [[2, 100, {enchant: null}], [5, 102, {name: 'Fixture Vest', equipLoc: 'INVTYPE_CHEST', enchant: null}], [15, 103, {name: 'Fixture Cloak', equipLoc: 'INVTYPE_CLOAK', enchant: 849}]]
  sections.lockouts = {eventTime: now - 60, source: 'general.log', data: {lockouts: [{name: 'Barrow Deeps', resetIn: 86400, raid: true, bosses: 8, killed: 5}]}}
  change?.({sections, db, snapshot, char: snapshot.characters[0]})
  const input = {view: 'raid', id, ...args}
  return callTool(resolveTool('readiness', input), input, assembleState(snapshot, mergeMarket(live, market), db), now)
}
const supplies = (...args) => read(...args).structuredContent.raidSupplies

test('owned supplies are grouped with bags, dated bank and a price per item', () => {
  const {groups, read: seen, note} = supplies()
  assert.deepEqual([groups.elixir.status, groups.elixir.items[0].bags, groups.elixir.items[0].bank], ['have', 5, 10])
  assert.equal(groups.elixir.items.length, 1, 'a recipe is not an elixir')
  assert.deepEqual([groups.flask.items[0].name, groups.flask.items[0].bank], ['Flask of the Fixture', 2])
  assert.equal(groups.weapon_coat.items[0].item, oil)
  assert.equal(groups.potion.items[0].priceEach.copper, 300)
  assert.equal(groups.flask.items[0].priceEach, null, 'no price is unknown, not free')
  assert.equal(seen.bank.as_of, new Date((now - 3 * 86400) * 1000).toISOString())
  assert.match(note, /not what the raid needs/)
  assert.match(note, /cite/)
  assert.equal(supplies(null, {lang: 'zh'}).groups.flask.items[0].name, '测试合剂')
})

test('nothing found is a finding only when both bags and bank were read', () => {
  assert.equal(supplies().groups.bandage.status, 'none_found')
  const {groups, read: seen} = supplies(({sections}) => { delete sections.bank })
  assert.equal(seen.bank, null)
  assert.equal(groups.bandage.status, 'unknown')
  assert.match(groups.bandage.why, /bank/)
  assert.equal(groups.elixir.items[0].bank, null, 'an unread bank is not zero')
  const unnamed = supplies(({sections}) => { sections.bags.data.items.push([55555, 1]) }).groups.bandage
  assert.deepEqual([unnamed.status, /1 owned items? ha/.test(unnamed.why)], ['unknown', true])
})

test('food without a catalog class is unknown, never missing', () => {
  const food = change => supplies(change).groups.food
  assert.equal(food().status, 'unknown')
  assert.match(food().why, /section bags/)
})

test('enchants, resistances and lockouts come from what was observed', () => {
  const out = supplies()
  assert.deepEqual([out.enchants.status, out.enchants.missing.some(row => row.item === 'Fixture Vest'), out.enchants.missing.some(row => row.item === 'Fixture Cloak')], ['missing', true, false])
  assert.equal(out.resistances.status, 'observed')
  const barrow = data => data.lockouts.find(row => row.instance === 'Barrow Deeps')
  assert.deepEqual([barrow(out).status, barrow(out).killed, barrow(out).resetsAt], ['locked', 5, new Date((now - 60 + 86400) * 1000).toISOString()])
  assert.equal(out.lockouts.find(row => row.instance === 'Hyjal Summit').status, 'not_locked')
  assert.equal(barrow(supplies(({sections}) => { sections.lockouts.eventTime = now - 2 * 86400 })).status, 'not_locked', 'the reset has passed')
  const empty = supplies(({sections}) => { for (const kind of ['lockouts', 'stats', 'equip']) delete sections[kind] })
  assert.deepEqual([barrow(empty).status, empty.resistances.status, empty.enchants.status], ['unknown', 'unknown', 'unknown'])
  assert.deepEqual(supplies(null, {instance: 'Barrow Deeps'}).lockouts.map(row => row.instance), ['Barrow Deeps'])
})

test('a full bank stays inside the response limit', () => {
  const out = read(({sections, snapshot}) => {
    for (let i = 0; i < 400; i++) {
      snapshot.auctionItems.itemNames[40000 + i] = `Elixir of a Rather Long Fixture Name Number ${i}`
      sections.bank.data.items.push([40000 + i, 1])
    }
  })
  assert.ok(Buffer.byteLength(JSON.stringify(out)) <= 48 * 1024)
  const {items, more} = out.structuredContent.raidSupplies.groups.elixir
  assert.deepEqual([items.length, more], [8, 393])
  assert.equal(out.structuredContent.page, undefined)
})
