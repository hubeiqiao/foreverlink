import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {dispatchMcp} from '../server/worker.mjs'

const now = Date.parse('2026-12-20T12:00:00Z') / 1000
const owner = 'aaaaaaaa-00000001', alt = 'aaaaaaaa-00000002'
const capture = data => ({source: 'fixture', eventTime: now - 600, data})
const stock = n => capture({items: [[2589, n]]})
function fixture(rank = 20) {
  const saved = {id: owner, faction: 'Alliance'}
  const snapshot = {region: 'US', characters: [saved], auctionItems: {itemNames: {2589: 'Linen Cloth'}}}
  const c = {sections: {bags: stock(2), bank: stock(1), skills: capture({skills: [
    {name: 'First Aid', skillLine: 129, rank, max: 75}]}),
    ahScan: capture({market: 'faction', at: now - 600, items: [[2589, 100, 10, 10, 100, [[100, 10]]]]})},
    recipes: {'First Aid': {...capture({skillLine: 129, rank, max: 75, colors: 'o', recipes: [
      {id: 3275, item: 1251, min: 1, name: 'Linen Bandage', mats: [[2589, 1]]}]}), eventTime: now - 1200}}}
  const live = {currentCharacter: owner, characters: {[owner]: c, stranger: {sections: {bags: stock(999)}}}}
  return assembleState(snapshot, live, null, {altStock: [{id: alt, bags: stock(2), bank: stock(1), region: 'US'},
    {id: owner, bags: stock(200)}, {id: 'elsewhere', region: 'EU', bags: stock(200)}]})
}
const args = {profession: 'First Aid', recipe: 'leveling 30', lang: 'en'}
const read = (state, extra = {}) => callTool('craft_plan', {...args, ...extra}, state, now)
test('cached economy craft route subtracts registered inventory once and dates its price', async () => {
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'economy', arguments: {view: 'craft', ...args}}}, 'https://fixture.example', {}, {state: fixture(), now})
  const {result} = await response.json()
  const data = result.structuredContent
  assert.deepEqual(JSON.parse(result.content[0].text), data)
  assert.equal(data.leveling?.from, 20)
  assert.equal(data.leveling.steps[0].recipeId, 3275)
  assert.equal(data.leveling.steps[0].learned, true)
  assert.equal(data.leveling.steps[0].crafts, 10)
  assert.equal(data.shoppingList.totalCopper, 400)
  const line = data.shoppingList.items[0]
  assert.equal(line.quantity, 4)
  assert.equal(line.ageSeconds, 600)
  assert.equal(data.shoppingList.stockUsed[0].alts, 3)
  assert.ok(!JSON.stringify(data).includes(alt))
})
test('unknown rank, missing depth, capped skill and training gates stay explicit', () => {
  const state = fixture()
  delete state.live.characters[owner].sections.ahScan
  assert.equal(read(state).structuredContent.shoppingList?.totalCopper, null)
  assert.equal(read(state).structuredContent.shoppingList.unpriced[0].quantity, 4)
  assert.equal(read(state, {profession: 'Cooking'}).structuredContent.leveling.status, 'rank_unknown')
  assert.equal(read(fixture(300), {recipe: 'leveling'}).structuredContent.leveling.status, 'at_cap')
  const full = read(fixture(20), {recipe: 'leveling 300', profession: '急救'})
  assert.equal(full.structuredContent.leveling.status, 'route_incomplete')
  assert.equal(full.structuredContent.leveling.to, 75)
  assert.ok(full.structuredContent.leveling.steps.every(s => s.learned))
  assert.equal(full.structuredContent.shoppingList.totalCopper, null)
  assert.match(full.structuredContent.leveling.nextAction, /trainer/i)
  assert.equal(full.structuredContent.leveling.trainAt[0], 75)
  assert.ok(Buffer.byteLength(JSON.stringify(full)) < 48 * 1024)
})
test('one existing public lookup can fill a missing quote for the detected faction house', async () => {
  const state = fixture()
  delete state.live.characters[owner].sections.ahScan
  const result = await withPublicMarket(read(state), 'craft_plan', args, state, null, async request => {
    assert.deepEqual(request.items, [2589])
    return [{region: 'us', house: 'faction', selection: 'detected from your scan', label: 'Normal',
      observedAt: (now - 60) * 1000, fetchedAt: now * 1000, current: {2589: [90, 95, 100, 100, 10, 1, false]}}]
  }, now * 1000)
  assert.equal(result.structuredContent.shoppingList?.totalCopper, 400)
  assert.equal(result.structuredContent.shoppingList.items[0].ageSeconds, 60)
})

const window = state => state.live.characters[owner].recipes['First Aid']
test('one public lookup compares competing green baskets after inventory', async () => {
  const state = fixture()
  delete state.live.characters[owner].sections.ahScan
  const data = window(state).data
  data.colors = 'gg'
  data.recipes.push({name: 'Alternate', id: 889900, mats: [[88890, 1]]})
  let calls = 0
  const result = await withPublicMarket(read(state), 'craft_plan', args, state, null, async request => {
    calls++
    assert.deepEqual(request.items, [2589, 88890])
    return [{region: 'us', house: 'faction', selection: 'detected from your scan',
      observedAt: (now - 60) * 1000, fetchedAt: now * 1000,
      current: {2589: [90, 95, 100, 100, 10, 1, false], 88890: [5, 5, 5, 100, 10, 1, false]}}]
  }, now * 1000)
  assert.equal(calls, 1)
  assert.equal(result.structuredContent.leveling.steps[0].recipeId, 889900)
  assert.equal(result.structuredContent.shoppingList.totalCopper, 150)
})

test('old, missing, stale and mismatched windows request new colors and never invent a purchase', () => {
  for (const change of [
    r => { delete r.data.colors }, r => { r.eventTime = now - 86400 }, r => { r.data.rank-- },
    r => { r.eventTime = now + 600 }, r => { r.data.colors = '?' }, r => { r.data.colors = 'oo' },
  ]) {
    const state = fixture()
    change(window(state))
    const data = read(state).structuredContent
    assert.equal(data.leveling.needsFreshCapture, true)
    assert.match(data.leveling.nextAction, /profession window/i)
    assert.deepEqual(data.leveling.steps, [])
    assert.equal(data.shoppingList?.totalCopper ?? null, null)
    assert.doesNotMatch(JSON.stringify(data.leveling), /DungeonsForever|recipe_facts/)
  }
  const state = fixture()
  delete state.live.characters[owner].recipes
  assert.ok(read(state).structuredContent.leveling.needsFreshCapture)
})
test('unknown spells use only the observed color, avoid grey and prefer orange then yellow then cheapest green', () => {
  const state = fixture()
  const r = window(state).data
  r.recipes = [10, 20, 2, 1].map((n, i) => ({id: 888100 + i, name: 'Test ' + i, mats: [[2589, n]]}))
  const scan = state.live.characters[owner].sections.ahScan.data
  scan.items = [[2589, 100, 1000, 1000, 100, [[100, 1000]]]]
  for (const [colors, id, crafts, cost] of [['yogg', 1, 10, 19400], ['ytgg', 0, 15, 14400], ['gtgg', 3, 30, 2400]]) {
    r.colors = colors
    const {leveling, shoppingList} = read(state).structuredContent
    assert.deepEqual(leveling.steps.map(s => [s.recipeId, s.crafts]), [[888100 + id, crafts]])
    assert.equal(shoppingList.totalCopper, cost)
  }
  r.colors = 'tttt'
  const grey = read(state).structuredContent
  assert.equal(grey.leveling.status, 'route_incomplete')
  assert.match(grey.leveling.nextAction, /trainer/i)
  assert.equal(grey.shoppingList?.totalCopper ?? null, null)
  r.colors = 'gttt'
  r.recipes[0].mats[0][1] = 0
  assert.equal(read(state).structuredContent.leveling.steps.length, 0)
})
test('owned intermediates, stale quotes, limited depth and training caps', () => {
  const state = fixture()
  const c = state.live.characters[owner]
  c.recipes.Tailoring = capture({rank: 25, recipes: [{id: 999123, name: 'Test bolt', item: 80080, min: 1, mats: [[2589, 2]]}]})
  window(state).data.recipes[0].mats = [[80080, 1]]
  c.sections.bags.data.items.push([80080, 2])
  c.sections.ahScan.data.at -= 5 * 86400
  const cart = read(state).structuredContent.shoppingList
  assert.equal(cart.totalCopper, 1000)
  assert.equal(cart.items[0].stale, true)
  assert.equal(cart.stockUsed.find(x => x.item === 80080).quantity, 2)
  assert.equal(read(state, {recipe: 'leveling 31'}).structuredContent.shoppingList.totalCopper, null)
  const capped = read(fixture(75), {recipe: 'leveling'}).structuredContent
  assert.equal(capped.leveling.status, 'route_incomplete')
  assert.match(capped.leveling.nextAction, /trainer/i)
})

test('long localized baskets have complete resumable lines and totals', () => {
  const state = fixture(1)
  window(state).data.recipes[0].mats = Array.from({length: 45}, (_, i) => [5000 + i, 1])
  const long = 'Fixture '.repeat(100)
  state.snapshot.auctionItems.itemNames = Object.fromEntries(Array.from({length: 45}, (_, i) => [5000 + i, long + i]))
  const seen = new Set()
  let offset = 0, pages = 0
  do {
    const result = read(state, {recipe: 'leveling 30', offset})
    const {page, shoppingList, leveling} = result.structuredContent
    assert.equal(leveling.to, 30)
    assert.equal(shoppingList.totalCopper, null)
    assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
    for (const row of shoppingList.unpriced) {
      assert.ok(row.quantity > 0 && !seen.has(row.item))
      seen.add(row.item)
    }
    offset = page?.nextOffset
    assert.ok(++pages < 20)
  } while (offset)
  assert.ok(pages > 1 && seen.size > 20)
})
