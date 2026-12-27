import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {bare, expanded, expandResult} from './provenance.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {liveQuery} from '../server/live-tools.mjs'
import {dispatchMcp} from '../server/worker.mjs'
const callTool = expanded(compactCallTool)

const now = Date.parse('2026-12-14T12:00:00Z') / 1000
const day = Math.floor(now / 86400)
const stamp = at => new Date(at * 1000).toISOString()
const capture = data => ({source: 'fixture', eventTime: now - 90, data})
const lot = (item, price, units = 20) => [item, price, units, units, price, [[price, units]]]
const bait = (item, price) => [item, 1, 1, 21, price, [[1, 1], [price, 20]]]
const recipe = (item, mats = [[201, 1]], min = 1) => ({id: item + 500, name: 'Recipe ' + item, item, mats, min, max: min})
const history = (price, units = [80, 60, 40, 20]) =>
  units.map((n, i) => [day - units.length + i + 1, price, price, n])
const outcome = (item, status, quantity, house = 'faction') =>
  ({item, status, quantity, house, at: now - 86400, bidder: 'SyntheticBidder'})
function fixture() {
  const vendor = {101: [0, null, 0], 102: [0, null, 0], 103: [0, null, 0], 201: [1, 95, 0]}
  const char = {id: 'fixture', context: {}}
  const snapshot = {characters: [char], auctionItems: {vendor, itemNames: {101: 'Orchard Tart', 102: 'Berry Bun'}}}
  const faction = [lot(101, 200)], neutral = [], sales = [], nodes = [], recipes = [recipe(101)]
  const sections = {ahScan: capture({market: 'faction', at: now - 120, items: faction}),
    ahScanNeutral: capture({market: 'neutral', at: now - 180, items: neutral}),
    auctionResults: capture({items: sales}), legacy: capture({trees: [{id: 1187, nodes}]})}
  const professions = {Cooking: capture({profession: 'Cooking', recipes})}
  const series = {faction: {101: history(180)}, neutral: {}}
  const live = {currentCharacter: char.id, characters: {fixture: {sections, recipes: professions}},
    priceHistory: {fixture: series}}
  const read = (args = {}) => liveQuery(snapshot, live, 'craft_plan', {lang: 'en', ...args}, now)
  const ranked = () => {
    const block = read().sellRecommendations
    assert.ok(Array.isArray(block?.items), 'unfiltered craft must return sellRecommendations.items')
    return block.items
  }
  return {vendor, snapshot, char, faction, neutral, sales, nodes, sections, recipes, professions, series, live, read, ranked}
}

test('a one-unit bait price changes neither the target price nor the ingredient cost', () => {
  const f = fixture()
  f.recipes[0].mats = [[202, 2], [201, 1]]
  f.faction.splice(0, 1, bait(101, 600), bait(202, 100), lot(201, 250))
  const [row] = f.ranked()
  assert.equal(row.houses.faction.unitPriceCopper, 600)
  assert.equal(row.unitCostCopper, 295)
  assert.ok(row.warnings.includes('bait_listing'))
  assert.ok(row.reagents.find(r => r.item === 202).bait)
  assert.equal(row.reagents.find(r => r.item === 201).source, 'vendor')
  assert.equal(f.read().plans[0].product.auction.copper, 1, 'original observed minimum is preserved')
})

test('a higher neutral price must cover the extra cut and expected deposit losses', () => {
  const f = fixture()
  f.faction[0] = lot(101, 1000)
  f.neutral.push(lot(101, 1100))
  f.series.neutral[101] = history(1100)
  f.vendor[101][0] = 100
  for (const house of ['neutral', 'faction']) f.sales.push(outcome(101, 'sold', 10, house), outcome(101, 'expired', 10, house))
  const [small] = f.ranked()
  assert.equal(small.bestHouse, 'faction')
  assert.equal(small.houses.faction.cutPercent, 5)
  assert.equal(small.houses.neutral.cutPercent, 15)
  assert.ok(small.houses.neutral.expectedDepositLossCopper > small.houses.faction.expectedDepositLossCopper)
  f.neutral[0] = lot(101, 1200)
  assert.equal(f.ranked()[0].bestHouse, 'faction', 'neutral leads after cut alone, loses after deposits')
  f.neutral[0] = lot(101, 1600)
  const [large] = f.ranked()
  assert.equal(large.bestHouse, 'neutral')
  assert.equal(large.netPerUnitCopper, 1360 - large.houses.neutral.expectedDepositLossCopper)
  assert.equal(large.profitPerUnitCopper, large.netPerUnitCopper - large.unitCostCopper)
})

test('only purchased Master Chef ranks add expected single items, including multi-output recipes', () => {
  const f = fixture()
  f.faction[0] = lot(101, 100)
  f.sales.push(outcome(101, 'sold', 8))
  f.nodes.push({id: 110289, rank: 0, max: 5, name: '厨师长'}, {name: 'Gourmand', rank: 3})
  f.sections.legacyChallenges = capture({items: [{completed: true, id: 110289}]})
  assert.equal(f.ranked()[0].profitPerUnitCopper, 0)
  f.nodes[0].rank = 1
  const [row] = f.ranked()
  assert.equal(row.masterChef.chancePercent, 10)
  assert.equal(row.masterChef.as_of, stamp(now - 90))
  assert.equal(row.expectedYield, 1.1)
  assert.ok(row.profitPerDayCopper > 0)
  assert.ok(f.read({item: 101}).plans[0].copper.bestProfitBuyingAll > 0)
  f.recipes[0] = recipe(101, [[201, 1]], 2)
  f.nodes[0] = {name: 'Master Chef', rank: 5, max: 5}
  assert.equal(f.ranked()[0].expectedYield, 2.5)
  f.professions.Alchemy = capture({profession: 'Alchemy', recipes: f.recipes})
  delete f.professions.Cooking
  assert.equal(f.ranked()[0].expectedYield, 2)
})

test('same-house prior 14-day medians exclude today, old observations, future days and other houses', () => {
  const f = fixture()
  f.recipes[0].mats = [[202, 1]]
  f.faction.push(lot(202, 50))
  f.series.faction[202] = history(100)
  f.series.faction[202].at(-2)[1] = 50 // today's half-price input confirms yesterday's drop
  f.series.faction[101] = [[day - 15, 500, 500, 100], ...history(100), [day + 1, 800, 800, 1]]
  f.series.faction[101][3][1] = 900
  f.series.neutral[101] = history(1000)
  const [row] = f.ranked()
  assert.equal(row.trend.direction, 'up')
  assert.equal(row.trend.medianCopper, 100)
  assert.equal(row.trend.samples, 3)
  assert.equal(row.reagents[0].trend.direction, 'down')
  assert.equal(row.reagents[0].trend.changePercent, -50)
})

test('new liquid crafts beat higher-margin thin, flooded and previously sold weak products', () => {
  const f = fixture()
  f.recipes.push(recipe(102), recipe(103), recipe(104))
  f.vendor[104] = [0, null, 0]
  f.faction.push(lot(102, 110), lot(103, 500, 1), lot(104, 500, 2000))
  f.sales.push(outcome(102, 'sold', 1), outcome(102, 'expired', 6))
  f.series.faction[103] = history(500, [61, 41, 21, 1])
  f.series.faction[104] = history(500, [2060, 2040, 2020, 2000])
  const rows = f.ranked()
  assert.equal(rows[0].item, 101)
  assert.equal(rows[0].source, 'craft')
  assert.equal(rows[0].liquidity.salesBasis, 'market_drops')
  assert.equal(rows[0].previouslySold, false)
  assert.equal(rows.find(r => r.item === 102).previouslySold, true)
  for (const [item, warning] of [[103, 'thin_market'], [104, 'flooded_market']]) {
    const row = rows.find(r => r.item === item)
    assert.ok(row.warnings.includes(warning))
    assert.ok(row.profitPerUnitCopper > rows[0].profitPerUnitCopper)
    assert.ok(row.profitPerDayCopper < rows[0].profitPerDayCopper)
  }
})

test('stale output and input scans carry their own ages and cannot be actionable', () => {
  const f = fixture()
  f.sections.ahScan.data.at = now - 90000
  const [stale] = f.ranked()
  assert.equal(stale.houses.faction.ageSeconds, 90000)
  assert.equal(stale.houses.faction.as_of, stamp(now - 90000))
  assert.ok(stale.warnings.includes('stale_scan'))
  assert.equal(stale.action, 'verify')
  assert.ok(Number.isFinite(stale.profitPerDayCopper), 'stale rows still rank by daily profit')
  f.neutral.push(lot(101, 300))
  f.series.neutral[101] = history(300)
  f.recipes[0].mats = [[202, 1]]
  f.faction.push(lot(202, 20))
  const [input] = f.ranked()
  assert.equal(input.bestHouse, 'neutral')
  assert.equal(input.reagents[0].ageSeconds, 90000)
  assert.equal(input.action, 'verify')
  assert.ok(input.warnings.includes('stale_scan'))
})

test('missing reagent or turnover evidence stays unknown, with no fabricated returns', () => {
  const f = fixture()
  f.recipes[0].mats = [[202, 1]]
  f.series.faction = {}
  const [row] = f.ranked()
  assert.ok(row.warnings.includes('unpriced_reagent'))
  assert.equal(row.unitCostCopper, null)
  assert.equal(row.profitPerUnitCopper, null)
  assert.equal(row.profitPerDayCopper, null)
  assert.equal(row.action, 'verify')
  f.faction.push(lot(202, 80))
  const [trial] = f.ranked()
  assert.equal(trial.action, 'compare', 'no turnover evidence')
  assert.equal(trial.liquidity.salesPerDay, null)
})

test('stock excludes bound, expired and COD items, caps sales, and competes with cross-house flips', () => {
  const f = fixture()
  f.recipes.length = 0
  f.sections.bags = capture({items: [[101, 2], [102, 1]]})
  f.sections.bank = capture({items: [[101, 1], [103, 1]]})
  f.sections.mail = capture({mails: [{days: 1, items: [[101, 3]]}, {days: 1, cod: 10, items: [[101, 5]]},
    {days: 0, items: [[101, 6]]}]})
  f.char.context.bindings = {102: {bags: {bound: 1, unbound: 0, unknown: 0}}}
  f.vendor[103][2] = 1
  f.faction.push(lot(102, 500), lot(103, 500), bait(104, 100))
  f.neutral.push(lot(104, 200))
  f.vendor[104] = [1, null, 0]
  f.series.neutral[104] = history(150)
  const rows = f.ranked()
  assert.deepEqual(rows.map(r => r.item).sort(), [101, 104])
  const stock = rows.find(r => r.item === 101), flip = rows.find(r => r.item === 104)
  assert.equal(stock.source, 'own_stock')
  assert.equal(stock.availableUnits, 6)
  assert.ok(stock.liquidity.salesPerDay <= 6)
  assert.deepEqual([flip.source, flip.buyHouse, flip.bestHouse, flip.unitCostCopper], ['flip', 'faction', 'neutral', 100])
})

test('MCP keeps both representations, provenance, first-page bounds and filtered craft behaviour', async () => {
  const f = fixture()
  f.sales.push(outcome(101, 'sold', 3))
  for (let item = 102; item <= 142; item++) {
    f.vendor[item] = [1, null, 0]
    f.faction.push(lot(item, 500))
    f.series.faction[item] = history(400)
    f.recipes.push(recipe(item))
  }
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'economy', arguments: {view: 'craft'}}}, 'https://fixture.example', {},
  {state: assembleState(f.snapshot, f.live), now})
  const body = await response.text()
  assert.ok(Buffer.byteLength(body) <= 48 * 1024)
  assert.doesNotMatch(body, /SyntheticBidder/)
  const result = expandResult(JSON.parse(body).result)
  const data = result.structuredContent
  assert.deepEqual(JSON.parse(result.content[0].text), data)
  assert.ok(data.plans.length && data.page.nextOffset === data.plans.length)
  const rows = data.sellRecommendations.items
  assert.ok(rows.length > 0 && rows.length <= 5)
  for (const row of rows) {
    assert.ok(row.src && row.as_of && row.reason && row.liquidity.src && row.liquidity.as_of)
    assert.ok(row.houses.faction.src && row.houses.faction.as_of)
  }
  for (const args of [{offset: 1}, {recipe: 'Recipe 101'}, {item: 101}, {focus: 'cost', item: 101}]) {
    assert.equal(f.read(args).sellRecommendations, undefined)
  }
})

test('a large comparison shrinks by whole rows without hiding a recipe or breaking the wire limit', async () => {
  const f = fixture()
  f.recipes.length = f.faction.length = 0
  const mats = Array.from({length: 6}, (_, i) => [301 + i, 1])
  for (const [item] of mats) {
    f.faction.push(lot(item, 30))
    f.series.faction[item] = history(60)
    f.snapshot.auctionItems.itemNames[item] = 'Synthetic ingredient ' + item
  }
  for (let item = 101; item <= 110; item++) {
    f.vendor[item] = [0, null, 0]
    f.faction.push(lot(item, 500))
    f.neutral.push(lot(item, 800))
    f.series.faction[item] = history(400)
    f.series.neutral[item] = history(600)
    f.recipes.push(recipe(item, mats))
  }
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'economy', arguments: {view: 'craft'}}}, 'https://fixture.example', {},
  {state: assembleState(f.snapshot, f.live), now})
  const body = await response.text()
  const result = expandResult(JSON.parse(body).result)
  const data = result.structuredContent
  assert.ok(Buffer.byteLength(body) <= 48 * 1024, 'oversized reply ' + Buffer.byteLength(body))
  assert.ok(data.plans.length && data.plans[0].shoppingList.items.length === mats.length)
  assert.ok(data.sellRecommendations.items.length > 0)
  assert.equal(data.sellRecommendations.items[0].reagents.length, mats.length)
  const original = f.ranked()
  for (const row of data.sellRecommendations.items) {
    const before = original.find(r => r.item === row.item)
    assert.deepEqual([row.action,row.warnings,row.reason],[before.action,before.warnings,before.reason])
  }
  assert.deepEqual(JSON.parse(result.content[0].text), data)
})

test('a learned intermediate competes with buying it, and known vendor discounts use the purchased rank', () => {
  const f = fixture()
  f.nodes.push({id: 110286, rank: 1, max: 2, name: 'Bartering'})
  f.vendor[201][1] = 100
  f.recipes[0].mats = [[202, 2]]
  f.recipes.push(recipe(202, [[201, 1]], 2))
  f.faction.push(lot(202, 80))
  const row = () => f.ranked().find(r => r.item === 101)
  assert.equal(row().unitCostCopper, 95)
  assert.equal(row().intermediates[0].item, 202)
  f.faction[1] = lot(202, 30)
  assert.equal(row().unitCostCopper, 60)
  assert.equal(row().reagents[0].source, 'auction')
})

test('a fresh house wins over a stale high quote and single-interval flat listings cannot certify a sale', () => {
  const f = fixture()
  f.neutral.push(lot(101, 800))
  f.sections.ahScanNeutral.data.at = now - 50000
  f.series.neutral[101] = history(800)
  const [row] = f.ranked()
  assert.equal(row.bestHouse, 'faction')
  assert.equal(row.houses.neutral.stale, true)
  f.series.faction[101] = history(200, [20, 20])
  f.neutral.length = 0
  const [flat] = f.ranked()
  assert.notEqual(flat.action, 'post')
  assert.equal(flat.liquidity.salesPerDay, 0)
})

test('flat total supply cannot erase actual sales, and repeatable volume respects ingredient depth', () => {
  const f = fixture()
  f.series.faction[101] = history(200, [20, 20, 20])
  f.sales.push(outcome(101, 'sold', 20))
  f.faction.push(lot(202, 40, 6))
  f.recipes[0].mats = [[202, 2]]
  const [row] = f.ranked()
  assert.equal(row.action, 'compare', 'a price comparison below the profit floor is not posting advice')
  assert.equal(row.liquidity.salesBasis, 'own_sales')
  assert.equal(row.liquidity.salesPerDay, 3)
  assert.equal(row.profitPerDayCopper, 330)
})

test('two price snapshots alone do not crowd out a learned recipe with speculative flips', () => {
  const f = fixture()
  f.series.faction = {}
  for (let item = 400; item < 450; item++) {
    f.vendor[item] = [5, null, 0]
    f.faction.push(lot(item, 40))
    f.neutral.push(lot(item, 10000))
  }
  assert.deepEqual(f.ranked().map(row => row.item), [101])
})

test('a saved recipe with Chinese profession and Legacy names uses the manual scan time and expected yield', () => {
  const f = fixture()
  f.nodes.push({name: '厨师长', rank: 2, max: 5})
  f.live.characters.fixture.recipes = {}
  f.char.savedRecipes = {professions: {185: {name: '烹饪', recipes: [recipe(101)], observedAt: now - 600}}}
  f.char.auctionMarket = 'fixture-market'
  f.snapshot.auctionScans = {'fixture-market': {faction: {at: now - 15, prices: {101: lot(101, 150).slice(1)}}}}
  const [row] = f.ranked()
  assert.equal(row.recipe.as_of, stamp(now - 600))
  assert.equal(row.as_of, stamp(now - 15))
  assert.equal(row.expectedYield, 1.2)
  assert.equal(row.masterChef.chancePercent, 20)
})

test('a new product can lead at the neutral house on steady churn without any prior owner sale', () => {
  const f = fixture()
  f.neutral.push(lot(101, 380))
  f.series.neutral[101] = history(350)
  const [row] = f.ranked()
  assert.deepEqual([row.item, row.source, row.bestHouse, row.previouslySold], [101, 'craft', 'neutral', false])
  assert.equal(row.netPerUnitCopper, 322)
  assert.equal(row.profitPerDayCopper, 454) // one seller's 20% of the market
  if (process.argv.includes('--example')) console.log(JSON.stringify(row))
})

test('do not recommend a posting whose net is below the immediate vendor sale', () => {
  const f = fixture()
  f.sales.push(outcome(101, 'sold', 6))
  f.sections.prices = capture({prices: [{id: 101, vendor: 195}]})
  const [row] = f.ranked()
  assert.equal(row.action, 'avoid')
  assert.ok(row.warnings.includes('vendor_pays_more'))
  assert.equal(row.vendor.sellCopper, 195)
  assert.equal(row.vendor.as_of, stamp(now - 90))
})

test('the ranking rejects future, house-unknown, reference-only and untradeable offers', () => {
  const f = fixture()
  f.sections.ahScan.data.at = now + 100
  f.sections.ahScanNeutral.data.ref = [[101, 200, 10]]
  f.sections.prices = capture({prices: [{id: 101, min: 350, ageDays: 0}]})
  assert.deepEqual(f.ranked(), [])
  f.sections.ahScan.data.at = now - 60
  f.vendor[101][2] = 1
  assert.deepEqual(f.ranked(), [])
})

const publicLot = (p25, units = 40, removed = 2, low = p25) => [low, p25, p25 + 20, units, 5, removed, false]
function publicHouse(house, current, age = 3600) {
  const observedAt = (now - age) * 1000
  const history = Object.fromEntries(Object.entries(current).map(([id, row]) => [id, {
    hourly: [3, 2, 1, 0].map(hours => [observedAt - hours * 3600000, ...row]), daily: [],
  }]))
  return {house, region: 'eu', selection: 'detected from your scan', mapping: 'reported', label: house,
    observedAt, fetchedAt: observedAt + 1000, current, history}
}

async function publicCraft(f, markets, referencePrices) {
  f.snapshot.region = 'EU'
  f.char.faction = 'Alliance'
  const input = assembleState(f.snapshot, f.live, null, {referencePrices})
  const args = {limit: 1}
  // The sell ranking is bound to the exact result object, so expand only the final response.
  const base = compactCallTool('craft_plan', args, input, now)
  const result = expandResult(await withPublicMarket(base, 'craft_plan', args, input, null, async request => {
    return Object.assign(markets.map(market => ({...market, ...Object.fromEntries(['current', 'history'].map(field =>
      [field, Object.fromEntries(Object.entries(market[field]).filter(([id]) => request.items.includes(+id)))]))})), {late: markets.late})
  }, now * 1000))
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
  return result.structuredContent
}

test('new public quartiles reverse an old flip, using discounted timed removals at the destination', async () => {
  const f = fixture()
  f.recipes.length = 0
  f.sections.ahScan.data.at = now - 15 * 3600
  f.sections.ahScanNeutral.data.at = now - 20 * 3600
  f.faction[0] = lot(101, 800)
  f.neutral.push(lot(101, 350))
  assert.equal(f.ranked()[0].buyHouse, 'neutral')
  const data = await publicCraft(f, [publicHouse('faction', {101: publicLot(400, 12, 1, 5)}),
    publicHouse('neutral', {101: publicLot(990)})])
  const [row] = data.sellRecommendations.items
  assert.deepEqual([row.source, row.buyHouse, row.bestHouse, row.unitCostCopper], ['flip', 'faction', 'neutral', 400])
  assert.equal(row.action, 'compare', 'a price comparison below the profit floor is not posting advice')
  assert.ok(row.warnings.includes('bait_listing'))
  assert.equal(row.houses.neutral.totalUnits, 40)
  assert.equal(row.houses.neutral.unitPriceCopper, 990)
  assert.equal(row.liquidity.salesBasis, 'public_removals')
  assert.equal(row.liquidity.dropsPerDay, 48)
  assert.equal(row.liquidity.salesPerDay, 3, 'limited to the first quartile on the buy side')
  for (const quote of Object.values(bare(row.houses))) {
    assert.equal(quote.src, 'Blizzard Game Data API')
    assert.equal(quote.ageSeconds, 3600)
    assert.equal(quote.as_of, stamp(now - 3600))
    assert.equal(quote.stale, false)
  }
  assert.equal(data.publicMarket.houses.length, 2)
})

test('an assumed public house never outranks the player’s own scan of that side, however old', async () => {
  const f = fixture()
  f.recipes.length = 0
  f.sections.ahScan.data.at = now - 15 * 3600
  f.sections.ahScanNeutral.data.at = now - 20 * 3600
  f.faction[0] = lot(101, 800)
  f.neutral.push(lot(101, 350))
  const assumed = {...publicHouse('faction', {101: publicLot(400, 12, 1, 5)}), selection: 'assumed'}
  const data = await publicCraft(f, [assumed, publicHouse('neutral', {101: publicLot(990)})])
  const [row] = data.sellRecommendations.items
  assert.match(row.houses.faction.src, /full scan/)
  assert.equal(row.houses.neutral.unitPriceCopper, 990)
})

test('houses select independently, a mixed-age flip requires verification, and zero supply invalidates a buy', async () => {
  const f = fixture()
  f.recipes.length = 0
  f.sections.ahScanNeutral.data.at = now - 22 * 3600
  f.neutral.push(lot(101, 800))
  f.series.neutral[101] = history(800)
  const fresh = publicHouse('faction', {101: publicLot(600)})
  const stale = publicHouse('neutral', {101: publicLot(590)}, 5 * 3600)
  const [row] = (await publicCraft(f, [fresh, stale])).sellRecommendations.items
  assert.equal(row.unitCostCopper, 200)
  assert.match(row.houses.faction.src, /full scan/)
  assert.equal(row.houses.neutral.unitPriceCopper, 590)
  assert.equal(row.houses.neutral.stale, true)
  assert.ok(row.warnings.includes('mixed_age'))
  assert.equal(row.action, 'verify')
  assert.ok(row.profitPerDayCopper > 0)
  const gone = publicHouse('neutral', {101: [null, null, null, 0, 0, 12, false]})
  assert.deepEqual((await publicCraft(f, [fresh, gone])).sellRecommendations.items, [])
})

test('first page keeps twenty paying crafts, public prices and a plan across 210 learned recipes', async () => {
  const f = fixture()
  f.live.updatedAt = now - 30
  f.nodes.push({id: 110289, rank: 1})
  f.sections.bags = capture({items: [[301, 1]]})
  f.sections.bank = capture({items: []})
  f.sections.mail = capture({mails: []})
  for (let i = 0; i < 36; i++) f.sections['fixture' + i] = capture({})
  f.sections.ahScan.data.at = f.sections.ahScanNeutral.data.at = now - 7200
  f.recipes.length = f.faction.length = 0
  const mats = [[301, 2], [302, 1]]
  const faction = {}, neutral = {}
  for (let item = 301; item <= 330; item++) {
    f.faction.push(lot(item, 80))
    f.series.faction[item] = history(70)
    faction[item] = publicLot(40)
    f.snapshot.auctionItems.itemNames[item] = 'Synthetic ingredient ' + item
  }
  for (let item = 1001; item <= 1210; item++) {
    f.vendor[item] = [0, null, 0]
    f.faction.push(lot(item, 2000 - item))
    f.neutral.push(lot(item, 2100 - item))
    f.series.faction[item] = history(800)
    f.series.neutral[item] = history(900)
    f.recipes.push(recipe(item, [...mats, [303 + item % 28, 1]]))
    f.snapshot.auctionItems.itemNames[item] = 'Synthetic baked product ' + item
    faction[item] = publicLot(600)
    neutral[item] = publicLot(2 * item - 1200)
  }
  for (const profession of ['Alchemy', 'Tailoring', 'Leatherworking']) {
    f.professions[profession] = capture({profession, recipes: f.recipes.splice(0, 50)})
  }
  const references = Object.fromEntries(Object.keys(faction).map(item => [item, [340, 345, 320, 0.4, 8300]]))
  const data = await publicCraft(f, [publicHouse('faction', faction), publicHouse('neutral', neutral)],
    {region: 'EU', doc: {updatedAt: stamp(now - 3600), items: references}})
  assert.equal(data.counts.recipes, 210)
  assert.ok(data.sellRecommendations.makeList.rows.length >= 12 && data.sellRecommendations.makeList.total === 210)
  // The bars are the first rows of the table.
  const [bars] = data.visual.charts
  assert.deepEqual([bars.as, bars.rows.length, bars.rows.map(row => row[0])], ['bar', 12, data.sellRecommendations.makeList.rows.slice(0, 12).map(row => row[1])])
  assert.ok(bars.rows.every(row => row[1] > 0 && row[2] > 0 && row[3] > 0) && bars.rows.every((row, i) => !i || bars.rows[i - 1][1] >= row[1]))
  // ChatGPT draws a chart it reads before the values. Asked to print the whole table, it named three.
  const keys = Object.keys(data), at = key => keys.indexOf(key)
  assert.ok(at('visual') >= 0 && at('visual') < at('sellRecommendations') && at('sellRecommendations') < at('plans'), keys.join())
  assert.ok(data.sellRecommendations.items.length >= 1)
  assert.ok(data.plans[0].shoppingList.items.length === 3 && data.page.nextOffset === data.plans.length)
  assert.deepEqual(data.sellRecommendations.makeList.rows.slice(0, 5).map(row => row[0]), [1210, 1209, 1208, 1207, 1206])
  const [top] = data.sellRecommendations.items
  assert.equal(top.unitCostCopper, 145.45)
  assert.equal(top.masterChef.rank, 1)
  assert.equal(top.item, 1210)
  assert.ok(top.reagents.every(r => r.unitCopper === 40))
  assert.equal(top.liquidity.salesPerDay, 4) // 48 leaving a day, half sold, one of six sellers
  assert.equal(data.regionReference.source, 'TradeSkillMaster')
  assert.equal(top.reagents[0].ageSeconds, 3600)
  assert.equal(top.reagents[0].src, 'Blizzard Game Data API')
  assert.ok(data.publicMarket.houses.some(h => h.items.some(row => row.item === top.item)))
})

test('unknown and zero public movement stay distinct, and no supply is inferred across sources', async () => {
  const f = fixture()
  f.sections.ahScan.data.at = now - 7200
  f.series.faction[101] = [[day - 1, 170, 170, 200]]
  const single = publicHouse('faction', {101: publicLot(230, 10, 2)})
  single.history[101].hourly = single.history[101].hourly.slice(-1)
  const [unknown] = (await publicCraft(f, [single])).sellRecommendations.items
  assert.equal(unknown.liquidity.salesPerDay, null)
  assert.equal(unknown.action, 'compare', 'no turnover evidence')
  const zero = publicHouse('faction', {101: publicLot(230, 10, 0)})
  const [flat] = (await publicCraft(f, [zero])).sellRecommendations.items
  assert.equal(flat.liquidity.salesPerDay, 0)
  assert.equal(flat.action, 'avoid')
  const old = publicHouse('faction', {101: publicLot(300)}, 50 * 3600)
  const [local] = (await publicCraft(f, [old])).sellRecommendations.items
  assert.equal(local.houses.faction.unitPriceCopper, 200)
})

test('a more recent full scan with no listing supersedes the old public quote', async () => {
  const f = fixture()
  f.faction.length = 0
  const data = await publicCraft(f, [publicHouse('faction', {101: publicLot(420)})])
  assert.deepEqual(data.sellRecommendations.items, [])
})

test('public removals alone can establish turnover for an observed cross-house item', async () => {
  const f = fixture()
  f.recipes.length = 0
  delete f.series.faction[101]
  f.sections.ahScan.data.at = f.sections.ahScanNeutral.data.at = now - 8000
  f.neutral.push(lot(101, 350))
  const data = await publicCraft(f, [publicHouse('faction', {101: publicLot(200, 160)}),
    publicHouse('neutral', {101: publicLot(350)})])
  const [row] = data.sellRecommendations.items
  assert.equal(row.source, 'flip')
  assert.equal(row.liquidity.salesPerDay, 4)
  assert.equal(row.liquidity.salesBasis, 'public_removals')
})

const daily = (price, units = 40) => Array.from({length: 7}, (_, i) => [day - 7 + i, price, units])

test('a newer snapshot of an assumed house replaces the own scan once most prices match it', async () => {
  const f = fixture()
  f.sections.ahScan.data.at = now - 2 * 3600
  const current = {101: publicLot(300, 40)}
  for (let item = 700; item < 720; item++) {
    f.faction.push(lot(item, 50))
    f.series.faction[item] = history(50)
    current[item] = publicLot(50)
  }
  const assumed = {...publicHouse('faction', current), selection: 'assumed'}
  assumed.history[101].daily = daily(250)
  const data = await publicCraft(f, [assumed])
  const [row] = data.sellRecommendations.items
  assert.equal(row.houses.faction.src, 'Blizzard Game Data API')
  const [source] = data.sellRecommendations.priceSources
  assert.deepEqual([source.used, source.ageHours, source.selection, source.scanHelps], ['public_snapshot', 1, 'matched to your scan', false])
  // The plan and the report quote one rate, and the board prints it.
  const plan = data.plans.find(p => p.product.item === 101)
  assert.deepEqual([plan.salesPerDay, plan.salesBasis], [row.liquidity.salesPerDay, 'public_removals'])
  const cells = data.sellRecommendations.board.rows.find(r => r[0] === 101)
  assert.deepEqual(cells.slice(2, 6), ['faction', '3s', 20, '▁▁▁▁▁▁█'])
  assert.equal(cells[7], plan.salesPerDay)
  // Different prices mean a different house: the own scan stays.
  for (const [item, values] of Object.entries(current)) if (+item >= 700) values[0] = values[1] = 90
  const other = await publicCraft(f, [assumed])
  assert.match(other.sellRecommendations.items[0].houses.faction.src, /full scan/)
  const [kept] = other.sellRecommendations.priceSources
  assert.deepEqual([kept.used, kept.scanHelps], ['own_scan', true])
})

test('a late snapshot is reported as late, not as a reason to scan', async () => {
  const f = fixture()
  f.sections.ahScan.data.at = now - 5 * 3600
  const [source] = (await publicCraft(f, Object.assign([], {late: true}))).sellRecommendations.priceSources
  assert.deepEqual([source.used, source.scanHelps], ['own_scan', false])
  assert.match(source.why, /Ask again/)
  // The read finished and the house has no snapshot yet. Asking again in a minute cannot change that.
  const [absent] = (await publicCraft(f, [])).sellRecommendations.priceSources
  assert.deepEqual([absent.used, absent.scanHelps], ['own_scan', true])
  assert.match(absent.why, /no hourly snapshot of this house yet/i)
})

test('flips are checked again with the public snapshots of both houses', async () => {
  const f = fixture()
  f.recipes.length = 0
  f.snapshot.region = 'EU'
  f.char.faction = 'Alliance'
  f.sections.player = capture({money: 5_000_000})
  f.sections.ahScan.data.at = f.sections.ahScanNeutral.data.at = now - 9 * 3600
  // 101 is sound, 102 has gone since the scan, 103 has no buyers, 104 is falling into rising supply.
  f.faction.length = 0
  for (const item of [101, 102, 103, 104]) {
    f.vendor[item] = [10, null, 0]
    f.faction.push(lot(item, 400))
    f.neutral.push(lot(item, 200))
  }
  f.vendor[105] = [90, null, 0]
  f.faction.push(lot(105, 50))
  const faction = publicHouse('faction', {101: publicLot(400, 40), 102: publicLot(400), 103: publicLot(400, 40, 0), 104: publicLot(400, 40)})
  for (const [item, rows] of [[101, daily(420)], [102, daily(400)], [103, daily(400)], [104, daily(600, 20)]]) faction.history[item].daily = rows
  const neutral = publicHouse('neutral', {101: publicLot(200), 103: publicLot(200), 104: publicLot(200)})
  let request
  const input = assembleState(f.snapshot, f.live, null, {news: {checkedAt: now * 1000, changes: []}})
  const base = compactCallTool('vendor_flips', {}, input, now)
  assert.ok(base.structuredContent.buyAndVendor.items.some(r => r.item === 105))
  const result = expandResult(await withPublicMarket(base, 'vendor_flips', {}, input, null, async r => {
    request = r
    return [faction, neutral].map(h => ({...h, complete: true}))
  }, now * 1000))
  const out = result.structuredContent
  assert.ok(request.sell && [101, 102, 103, 104].every(item => request.items.includes(item)))
  assert.deepEqual(out.crossHouse.map(r => [r.item, r.buyHouse, r.buyPrice, r.sellPrice, r.salesBasis]), [[101, 'neutral', 200, 400, 'public_removals']])
  assert.deepEqual(Object.fromEntries(out.rejected.map(r => [r.item, r.code])),
    {102: 'no_units', 103: 'no_sales_evidence', 104: 'falling_price_rising_supply'})
  assert.ok(!out.buyAndVendor.items.some(r => r.item === 105), 'the cheap lot is no longer listed')
  assert.equal(out.buyAndVendor.goneSinceScan, 1)
  assert.deepEqual(out.priceSources.map(s => [s.used, s.scanHelps]), [['public_snapshot', false], ['public_snapshot', false]])
  assert.deepEqual(out.board.rows.map(r => [r[0], r[10]]), [[101, 'buy'], [104, 'avoid'], [102, 'avoid'], [103, 'avoid']])
  assert.ok(!out.publicMarket.houses.some(h => h.items.some(r => r.history)))
  assert.deepEqual(JSON.parse(result.content[0].text), out)
  if (process.argv.includes('--example')) console.log(JSON.stringify(out.board), JSON.stringify(out.crossHouse[0]))
})

// A catalog says a vendor sells 201 for 135c. The auction house asks 1704c, so the profit must not rest on the vendor.
function doubtfulVendor() {
  const f = fixture()
  f.vendor[201][1] = 135
  f.recipes[0].mats = [[201, 8]]
  f.faction.splice(0, 1, lot(101, 30000), lot(201, 1704, 5))
  f.series.faction[101] = history(30000, [80, 70, 60, 50, 40, 30, 20])
  f.sales.push(outcome(101, 'sold', 7))
  return f
}

test('an unverified vendor price far under the auction price is only an upside, never the cost', () => {
  const f = doubtfulVendor()
  const [row] = f.ranked()
  assert.equal(row.unitCostCopper, 8 * 1704)
  assert.equal(row.reagents[0].source, 'auction')
  assert.deepEqual([row.unconfirmedVendor.items, row.unconfirmedVendor.costCopper], [[{item: 201, vendorCopper: 135}], 8 * 135])
  const [pick] = f.read().sellRecommendations.stable
  assert.deepEqual([pick.cost.unitCostCopper, pick.cost.unconfirmedVendor.netMarginCopper - pick.current.netMarginCopper], [8 * 1704, 8 * (1704 - 135)])
  const [plan] = f.read({item: 101}).plans
  assert.equal(plan.reagentCostCopper, 8 * 1704, 'units past the observed depth cost the dearest observed price')
  assert.equal(plan.profitPerUnitCopper, 28500 - 8 * 1704)
  assert.deepEqual([plan.unconfirmedVendor.costCopper, plan.unconfirmedVendor.profitPerUnitCopper], [8 * 135, 28500 - 8 * 135])
  const cost = f.read({item: 101, focus: 'cost'})
  assert.deepEqual([cost.reagentCostCopper, cost.unconfirmedVendor.costCopper], [8 * 1704, 8 * 135])
  assert.doesNotMatch(JSON.stringify(plan), /Infinity|\[1704,null\]/)
})

test('a vendor price within three times, or one the player paid, still sets the cost', () => {
  const near = doubtfulVendor()
  near.faction[1] = lot(201, 405, 5)
  assert.equal(near.ranked()[0].unitCostCopper, 8 * 135)
  const paid = doubtfulVendor()
  paid.char.context = {ledger: {entries: [
    {kind: 'Vendoring', source: 'purchase', item: 201, qty: 5, gold_copper: -700, t: now - 3600},
    {kind: 'Vendoring', source: 'sell', item: 201, qty: 5, gold_copper: 50, t: now - 60}]}}
  const [row] = paid.ranked()
  assert.equal(row.unitCostCopper, 8 * 140)
  assert.equal(row.unconfirmedVendor, undefined)
  assert.deepEqual([row.reagents[0].source, row.reagents[0].src, row.reagents[0].as_of], ['vendor', 'Journalator vendor purchase', stamp(now - 3600)])
  assert.equal(paid.read({item: 101}).plans[0].reagentCostCopper, 8 * 140)
})

// 101 costs 95c. Its week of lows sits at `usual` and today's listing asks 30000c.
function spiked(usual) {
  const f = fixture()
  f.vendor[201][1] = 9500
  f.faction[0] = lot(101, 30000)
  f.series.faction[101] = [...history(usual, [80, 70, 60, 50, 40, 30]).map(([d, ...row]) => [d - 1, ...row]), [day, 30000, 30000, 20]]
  f.sales.push(outcome(101, 'sold', 7))
  // The region's week would call it stable, so only this house's own prices can stop it.
  return f
}
const picks = ({stable, opportunities}) => [...stable, ...opportunities]

test('a craft that only pays at a price spike is a risk, not a pick', () => {
  const f = spiked(9000)
  const report = f.read().sellRecommendations
  assert.deepEqual(picks(report).map(r => r.item), [])
  const risk = report.risks.find(r => r.item === 101)
  assert.equal(risk.reason, 'loses_at_recent_price')
  assert.deepEqual([risk.signals[0].priceCopper, risk.signals[0].profitPerUnitCopper], [9000, 28500 - 9500 - 21000 * 0.95])
  const [row] = report.items
  assert.deepEqual([row.action, row.atRecentPrice.basis], ['avoid', 'median_7d'])
  assert.deepEqual(report.board.rows.find(r => r[0] === 101).slice(9, 12), [0, 'avoid', 'loses_at_recent_price, volatile, daily_lows'])
  assert.equal(f.read({item: 101}).plans[0].atRecentPrice.profitPerUnitCopper, 28500 - 9500 - 21000 * 0.95)
})

test('a craft that still pays at the recent price says how much is left, and a steady one says nothing', () => {
  const [pick] = picks(spiked(15000).read().sellRecommendations)
  assert.deepEqual([pick.item, pick.atRecentPrice.priceCopper, pick.atRecentPrice.profitPerUnitCopper], [101, 15000, 4750])
  assert.match(pick.verdict, /recent price/)
  const [steady] = picks(spiked(29000).read().sellRecommendations)
  assert.deepEqual([steady.item, steady.atRecentPrice], [101, undefined])
  assert.doesNotMatch(steady.verdict, /recent price/)
})

test('one earlier day stands in for a missing week, and own stock may be sold into a spike', () => {
  const f = spiked(9000)
  f.series.faction[101] = f.series.faction[101].slice(-2)
  const [row] = f.ranked()
  assert.deepEqual([row.action, row.atRecentPrice.basis], ['avoid', 'last_day'])
  f.sections.bags = capture({items: [[101, 5]]})
  assert.equal(f.ranked()[0].source, 'own_stock')
  assert.equal(f.ranked()[0].atRecentPrice, undefined)
})

test('a filtered plan says why its rate is lower than the report’s', () => {
  const f = fixture()
  f.series.faction[101] = history(200, [8000, 6000, 4000, 2000])
  f.faction[0] = lot(101, 200, 2000)
  const filtered = f.read({recipe: 'Recipe 101'})
  assert.equal(filtered.plans[0].salesPerDay, 3)
  assert.match(filtered.salesPerDayNote, /no count of competing listings.*unfiltered craft report/)
  assert.equal(f.read().salesPerDayNote, undefined)
  f.sales.push(outcome(101, 'sold', 21))
  assert.equal(f.read({recipe: 'Recipe 101'}).salesPerDayNote, undefined, 'own sales need no cap')
})

test('a recipe filter also matches the product name, Chinese and full-width colon included', () => {
  const f = fixture()
  f.snapshot.auctionItems.itemNames[101] = 'Smoked Fixture'
  f.snapshot.auctionItems.itemNamesZh = {101: '配方产物：熏样例'}
  for (const recipe of ['Smoked Fixture', '配方产物：熏样例', '配方产物:熏样例', 'recipe 101', 'Recipe 101']) {
    assert.deepEqual(f.read({recipe}).plans.map(p => p.product.item), [101], recipe)
  }
})

test('the list of paying crafts keeps small earners, says why, and never ranks on a lone asking price', () => {
  const f = fixture()
  const {makeList: list} = f.read().sellRecommendations
  assert.ok(list.total >= 1 && list.rows.length === Math.min(list.total, 20))
  const cell = (row, name) => row[list.columns.indexOf(name)]
  for (const row of list.rows) {
    assert.equal(row.length, list.columns.length)
    assert.doesNotMatch(cell(row, 'netPerUnit'), /^-|^\?$|^0c$/)
    assert.ok(cell(row, 'make') >= 0 && cell(row, 'materialsPerCraft'))
  }
  assert.equal(list.rows.some(row => cell(row, 'item') === 101), true)
})

test('a profession question gets its own list, with the same numbers as the whole report', () => {
  const f = fixture()
  const whole = f.read().sellRecommendations.makeList
  const f2 = fixture()
  const plans = f2.read().plans
  const one = f2.read({profession: plans[0].profession}).sellRecommendations
  assert.deepEqual(one.makeList.rows.map(r => r[0]), whole.rows.filter(r => r[2] === plans[0].profession).map(r => r[0]))
  assert.deepEqual([one.stable, one.items, one.board], [[], [], undefined])
  assert.equal(f2.read({profession: plans[0].profession, item: 101}).sellRecommendations, undefined)
})

test('a price seen at one house only, far above the other, is marked and ranked last', () => {
  const f = fixture()
  f.series.neutral[101] = []
  f.neutral.length = 0
  f.neutral.push(lot(101, 90_000, 500))
  const {makeList: list, stable, opportunities} = f.read().sellRecommendations
  const row = list.rows.find(r => r[0] === 101)
  if (row && row[3] === 'neutral') {
    assert.match(row.at(-1), /^unproven_price/)
    assert.equal(row[9], '?')
    assert.equal(list.rows.at(-1), row)
  }
  assert.ok(![...stable, ...opportunities].some(r => r.item === 101 && r.current.house === 'neutral'))
})

test('shells that can be swapped for arrows are priced as arrows, for the side and level that can do it', () => {
  const build = (side, level) => {
    const f = fixture()
    f.recipes.length = f.faction.length = f.neutral.length = 0
    f.recipes.push({...recipe(15997, [[301, 2]]), min: 200, max: 200})
    f.vendor[15997] = f.vendor[18042] = [1, null, 0]
    f.faction.push(lot(301, 1000), lot(15997, 5, 90_000), lot(18042, 40, 90_000))
    f.series.faction[18042] = history(40, [90_000, 60_000, 90_000, 60_000])
    f.series.faction[301] = history(1000)
    f.sections.player = capture({faction: side, level})
    f.char.level = level
    return f.read().sellRecommendations.makeList
  }
  const list = build('Alliance', 60)
  const row = list.rows.find(r => r[0] === 18042)
  assert.ok(row, 'the arrows are listed')
  assert.match(row.at(-1), /Artilleryman Sheldonore/)
  assert.equal(build('Horde', 60).rows.find(r => r[0] === 18042), undefined)
})

test('sorting by profit still returns the table of paying crafts', () => {
  const f = fixture()
  const ids = f.read().sellRecommendations.makeList.rows.map(r => r[0])
  for (const sort of ['profit', 'neutral', 'turnover']) {
    assert.deepEqual(f.read({sort}).sellRecommendations.makeList.rows.map(r => r[0]), ids, sort)
    assert.deepEqual(f.read({sort, profession: 'Cooking'}).sellRecommendations.makeList.rows.map(r => r[0]), ids, sort)
  }
  for (const sort of ['own_mats', 'vendor']) assert.equal(f.read({sort}).sellRecommendations, undefined, sort)
})

test('a price spike at one house does not hide a craft that pays at the other', () => {
  const f = fixture()
  f.faction[0] = lot(101, 400)
  f.series.faction[101] = history(400)
  // Neutral asks far more today than on any day before, when it paid nothing.
  f.neutral.push(lot(101, 1100))
  f.series.neutral[101] = [[day - 3, 60, 60, 80], [day - 2, 60, 60, 40], [day - 1, 60, 60, 20], [day, 1100, 1100, 20]]
  const {makeList: list} = f.read().sellRecommendations
  const row = list.rows.find(r => r[0] === 101)
  assert.ok(row, 'the craft stays on the list')
  assert.equal(row[3], 'faction')
})

test('what hardly sells never comes before a steady seller, whatever it earns apiece', () => {
  const f = fixture()
  f.recipes.push(recipe(130))
  f.vendor[130] = [1, null, 0]
  // One or two leave the house on a day: a fortune apiece, but nobody to sell to.
  f.faction.push(lot(130, 900_000, 8))
  f.series.faction[130] = history(900_000, [10, 9, 8, 8])
  const {makeList: list, stable, opportunities} = f.read().sellRecommendations
  const at = name => list.columns.indexOf(name), row = list.rows.find(r => r[0] === 130), steady = list.rows.find(r => r[0] === 101)
  assert.match(row.at(-1), /slow_market/)
  assert.doesNotMatch(row.at(-1), /steady/)
  assert.doesNotMatch(steady.at(-1), /slow_market/)
  assert.equal(row[at('make')], 1)
  assert.ok(list.rows.indexOf(steady) < list.rows.indexOf(row))
  for (const ranked of [stable, opportunities]) {
    const ids = ranked.map(r => r.item)
    if (ids.includes(130) && ids.includes(101)) assert.ok(ids.indexOf(101) < ids.indexOf(130))
  }
})
