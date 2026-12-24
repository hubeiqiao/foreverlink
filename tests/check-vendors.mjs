// What vendors sold when the player opened them. Synthetic data only.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {mergeHistories} from '../server/history-schema.mjs'
import {schematicVendors} from '../server/vendors.mjs'

const now = 1796400000, id = 'fixture-owner'
const stamp = t => new Date(t * 1000).toISOString()
const FAVOR = "159,5,25;9001,,0,1,1,1,3402,40;4306,,1200,3,2,2,2589,10,1,3402,2;3402,,100,,8;170,,,,4"
const row = (npc, at, {state = 0, total, special = 1, name = 'Fixture Trader', cells = FAVOR, names = '9001 Schematic: Fixture Gadget;4306 Fixture Silk'} = {}) =>
  [npc, at, state, total ?? cells.split(';').length, special, 1453, 549, 510, name, 'Fixture City', cells, names]
const body = (rows, more = {}) => ({file: 7, since: now - 9000, skipped: 0, rows, ...more})
function live(vendors, {version = '0.4.70', at = now - 60, meta} = {}) {
  const head = {eventTime: at, lineTime: at, observedAt: at, source: 'general.log'}
  const recipes = {}
  if (vendors) {
    const parts = JSON.stringify(vendors).match(/.{1,500}/gs), profession = '!FLK2:vendors'.padEnd(121, '_')
    recipes[profession] = {...head, data: {profession, count: parts.length, recipes: parts.map(name => ({name}))}}
  }
  return projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: {player: {...head, data: {name: 'Oak', level: 60}}, meta: {...head, data: {currencies: meta ?? [{id: 3402, name: 'Merchant\'s Favor', quantity: 60}]}}}, client: {...head, data: {version}}, recipes}}})
}
const db = {names: {bosses: {}, instances: {}}, quests: {}, npcs: {700: {n: 'Fixture Trader', zn: '样例商人'}}, items: {2589: {n: 'Fixture Cloth', zn: '样例布'}}}
const detail = (section, state, args = {}) => {
  const query = {view: 'detail', section, lang: 'en', ...args}
  const result = callTool(resolveTool('character', query), query, {...assembleState(null, state), db}, now)
  assert.ok(!result.isError, JSON.stringify(result.content))
  return result.structuredContent
}
const ask = (section, state, args) => detail(section, state, args).vendors
const stored = value => live(value).characters[id].sections.vendors?.data
const merge = (...uploads) => uploads.reduce((previous, value) => {
  const next = live(value).characters[id]
  mergeHistories(next, previous, now)
  return next
}, undefined)

test('the addon reads the open vendor window, and only that', () => {
  for (const scenario of ['vendors', 'vendors-old-api']) {
    execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', scenario], {encoding: 'utf8', timeout: 30_000})
  }
})

test('a vendor answers with items, prices, other costs, stock and what could not be read', () => {
  const out = ask('vendors.fixture trader', live(body([row(700, now - 100)])))
  assert.equal(out.status, 'known')
  const [vendor] = out.vendors
  assert.deepEqual([vendor.vendor, vendor.seenAt, vendor.list, vendor.slotsShown, vendor.zone, vendor.x, vendor.y],
    [{id: 700, name: 'Fixture Trader'}, stamp(now - 100), 'complete', 5, 'Fixture City', 54.9, 51])
  assert.deepEqual(vendor.items, [
    {id: 159, stack: 5, priceCopper: 25},
    {id: 9001, name: 'Schematic: Fixture Gadget', cost: [{currency: 3402, name: 'Merchant\'s Favor', amount: 40}], stock: 1, usable: false},
    {id: 4306, name: 'Fixture Silk', priceCopper: 1200, cost: [{item: 2589, name: 'Fixture Cloth', amount: 10}, {currency: 3402, name: 'Merchant\'s Favor', amount: 2}], stock: 3, purchasable: false},
    {currency: 3402, name: 'Merchant\'s Favor', priceCopper: 100},
    {id: 170, unread: 'price, cost, stock or usability'}])
  assert.equal(ask('vendors.样例商人', live(body([row(700, now - 100)])), {lang: 'zh'}).vendors.length, 1)
})

test('vendors can be asked by item and by currency', () => {
  const state = live(body([row(700, now - 100), row(701, now - 50, {name: 'Other Trader', special: 0, cells: '159,,30', names: ''})]))
  assert.deepEqual(ask('vendors.schematic: fixture gadget', state).soldBy.map(item => [item.id, item.vendor.id, item.seenAt, item.list]), [[9001, 700, stamp(now - 100), 'complete']])
  assert.deepEqual(ask('vendors.159', state).soldBy.map(item => [item.vendor.id, item.priceCopper]), [[701, 30], [700, 25]])
  assert.deepEqual(ask("vendors.merchant's favor", state).soldBy.map(item => item.id ?? item.currency), [9001, 4306, 3402])
  const all = ask('vendors', state)
  assert.deepEqual(all.vendors.map(item => [item.vendor.name, item.takesCurrencies?.[0].id]), [['Other Trader', undefined], ['Fixture Trader', 3402]])
  assert.ok(detail('vendors', state).evidence?.length !== 0)
})

test('a vendor that was not seen is unknown, and only complete lists count as missing something', () => {
  const state = live(body([row(700, now - 100), row(701, now - 50, {state: 1}), row(702, now - 40, {state: 2, total: 9})]))
  const out = ask('vendors.unheard of', state)
  assert.equal(out.status, 'not_found')
  assert.deepEqual(out.notOnCompleteLists.map(item => item.vendor.id), [700])
  assert.match(out.why + out.note, /unknown/)
  assert.deepEqual(ask('vendors', state).vendors.map(item => item.list), ['incomplete', 'may be filtered', 'complete'])
  assert.equal(ask('vendors', state).vendors[0].slotsRead, 5)
})

test('without the data the answer names the addon version and the step', () => {
  const old = ask('vendors', live(null, {version: '0.4.69'}))
  assert.equal(old.status, 'unknown')
  assert.match(old.needs, /^ForeverLink addon 0\.4\.70\+, then open that vendor/)
  assert.match(old.why, /does not read this/)
  assert.doesNotMatch(ask('vendors', live(null)).needs, /0\.4\.70/)
  // An uploaded list proves the newer addon, even when the saved version is older.
  assert.equal(ask('vendors', live(body([row(700, now - 100)]), {version: '0.4.69'})).status, 'known')
})

test('the favor balance points to the vendors seen taking it', () => {
  const favor = state => detail('currencies', state).currencies
  const known = favor(live(body([row(700, now - 100)])))
  assert.match(known.favorNote, /look at the vendor first/)
  const [{as_of, ...first}] = known.favorVendors.seen
  assert.deepEqual([first], [{vendor: {id: 700, name: 'Fixture Trader'}, seenAt: stamp(now - 100), list: 'complete', itemsForIt: 2}])
  assert.match(favor(live(null, {version: '0.4.69'})).favorVendors.needs, /0\.4\.70\+, then open that vendor/)
  const none = favor(live(body([row(701, now - 50, {cells: '159,,30', names: ''})]))).favorVendors
  assert.deepEqual([none.status, /unknown/.test(none.why)], ['unknown', true])
  assert.equal(favor(live(null, {meta: [{id: 1, name: 'Other', quantity: 1}]})).favorVendors, undefined)
})

test('a schematic was seen on sale, was missing from a complete list, or is unknown', () => {
  const see = (item, ...rows) => schematicVendors(live(rows.length ? body(rows) : null).characters[id], item, 'en', db)
  assert.deepEqual(see(9001, row(700, now - 100)).seenSelling, [{vendor: {id: 700, name: 'Fixture Trader'}, seenAt: stamp(now - 100), list: 'complete'}])
  // A filtered list still proves what it shows.
  assert.equal(see(9001, row(700, now - 100, {state: 1})).seenSelling[0].list, 'may be filtered')
  const missing = see(9002, row(700, now - 100), row(701, now - 50, {state: 1}), row(702, now - 40, {state: 2, total: 9}), row(703, now - 30, {special: 0, cells: '159', names: ''}))
  assert.equal(missing.status, 'unknown')
  assert.deepEqual(missing.notOnCompleteList.map(item => item.vendor.id), [700])
  assert.match(missing.why, /not opened are unknown/)
  assert.ok(see(9002).needs)
  // A currency with the same number is no item.
  assert.equal(see(3402, row(700, now - 100)).seenSelling, undefined)
})

test('malformed lists never pass, and stored ones pass again unchanged', () => {
  const doc = live(body([row(700, now - 100)], {more: [5]})), section = doc.characters[id].sections.vendors
  assert.deepEqual([section.data.files, section.data.more, section.data.rows[0].at(-1)], [[[7, now - 9000, null, 0]], [5], 7])
  assert.deepEqual(projectLive(doc).characters[id].sections.vendors, section)
  const change = (i, value) => { const out = row(700, now - 100); out[i] = value; return out }
  for (const [i, value] of [[0, 0], [0, 'x'], [1, 5], [2, 3], [3, 4], [3, 6], [4, 2], [5, -1], [6, 5000], [8, 'a|b'], [8, 'x'.repeat(200)], [9, null],
    [10, ''], [10, 'x,1'], [10, '159,-1;1;1;1;1'], [10, '159,,,,16;1;1;1;1'], [10, '159,,,,,3,5,5;1;1;1;1'], [10, '159,,,,,1,5;1;1;1;1'], [10, '159;'.repeat(2000)], [11, 'no number'], [11, 5]]) {
    assert.equal(stored(body([change(i, value)])), undefined, i + ' ' + String(value).slice(0, 40))
  }
  // An incomplete read cannot pass as the whole list, nor the other way round.
  assert.equal(stored(body([row(700, now - 100, {total: 9})])), undefined)
  assert.equal(stored(body([row(700, now - 100, {state: 2})])), undefined)
  for (const bad of [{more: 'x'}, {more: [0]}, {since: null}, {file: 0}, {skipped: -1}, {rows: 'x'}, {rows: [5]}]) {
    assert.equal(stored({...body([row(700, now - 100)]), ...bad}), undefined, JSON.stringify(bad))
  }
  assert.equal(stored(body([])), undefined)
  assert.equal(stored(body([], {skipped: 1})).files[0][3], 1)
})

test('merging keeps vendors that the newest record had no room for, and the newest complete list', () => {
  const ids = data => data.rows.map(item => [item[0], item[1], item[2]])
  const first = body([row(700, now - 900), row(701, now - 800)]), second = body([row(702, now - 100)], {more: [700, 701, 709]})
  const both = merge(first, second).sections.vendors.data
  assert.deepEqual([ids(both).map(item => item[0]), both.more], [[702, 701, 700], [709]])
  assert.deepEqual(merge(first, second, first, second).sections.vendors.data, both)
  // A partial list stays beside an older complete one and goes when a newer complete one arrives. Late uploads change nothing.
  const part = body([row(700, now - 500, {state: 1, cells: '159', names: ''})]), full = body([row(700, now - 300)])
  assert.deepEqual(ids(merge(first, part).sections.vendors.data).filter(item => item[0] === 700), [[700, now - 900, 0], [700, now - 500, 1]])
  assert.deepEqual(ids(merge(first, part, full, part).sections.vendors.data).filter(item => item[0] === 700), [[700, now - 300, 0]])
  // Two computers: the newer list wins. A wrong clock does not outlive later visits.
  assert.deepEqual(ids(merge(first, {...full, file: 8}).sections.vendors.data).filter(item => item[0] === 700), [[700, now - 300, 0]])
  assert.deepEqual(ids(merge(body([row(700, now + 9 * 86400)]), full).sections.vendors.data), [[700, now - 300, 0]])
})

test('the number and size of stored lists stay bounded, and what has no room is named', () => {
  const uploads = Array.from({length: 90}, (_, i) => body([row(1000 + i, now - 5000 + i, i < 3 ? {} : {special: 0, cells: Array.from({length: 100}, (_, j) => 20000 + j + ',,12345').join(';'), names: ''})]))
  const {data} = merge(...uploads).sections.vendors
  assert.ok(JSON.stringify(data).length < 60_000 && data.rows.length <= 60)
  assert.equal(data.rows.length + data.more.length, 90)
  assert.ok([1000, 1001, 1002, 1089].every(npc => data.rows.some(item => item[0] === npc)))
  const state = live()
  state.characters[id].sections.vendors = {...merge(...uploads).sections.vendors}
  const all = ask('vendors', projectLive(state))
  assert.deepEqual([all.vendors.length, all.moreVendors, all.leftOut.vendorIds.length], [20, data.rows.length - 20, data.more.length])
  assert.equal(ask('vendors', projectLive(state), {offset: 20}).vendors[0].vendor.id !== all.vendors[0].vendor.id, true)
  const one = ask('vendors.1089', projectLive(state)).vendors[0]
  assert.deepEqual([one.items.length, one.moreItems], [50, 50])
})
