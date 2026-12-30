// What every table about gold must agree on, whoever the player is: a price is not a sale, a region is not a house,
// and two tables of one answer never give opposite advice.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {expandResult} from './provenance.mjs'

const now = Date.parse('2026-12-14T12:00:00Z') / 1000, day = Math.floor(now / 86400), HOUR = 3600
const capture = (data, age = 90) => ({source: 'fixture', eventTime: now - age, data})
const lot = (item, price, units) => [item, price, units, units, price, [[price, units]]]
const recipe = item => ({id: item + 500, name: 'Recipe ' + item, item, mats: [[201, 1]], min: 1, max: 1})
const days = (price, units) => units.map((n, i) => [day - units.length + i + 1, price, price, n])
const week = prices => prices.map((price, i) => [day - prices.length + i, price, 100])
const quote = (price, units, removedPerHour, listings) => [price, price, price + 20, units, listings, removedPerHour, false]
const names = {101: 'Slow Robe', 102: 'Steady Bag', 201: 'Thread', 301: 'Rare Sword', 401: 'Herb'}
const vendor = {201: [1, 95, 0], ...Object.fromEntries([101, 102, 103, 104, 105, 106, 107, 301, 401].map(id => [id, [1, null, 0]]))}
// The region sells nine robes a day over all of its houses together.
const reference = {region: 'US', doc: {updatedAt: new Date((now - HOUR) * 1000).toISOString(),
  items: {101: [40000, 45000, 40000, .1, 9], 102: [3000, 3000, 3000, .5, 400], 201: [95, 95, 95, .5, 100]}}}

function house(name, current, daily = {}) {
  const at = (now - HOUR) * 1000
  return {house: name, region: 'us', selection: 'detected from your scan', mapping: 'reported', label: name, observedAt: at, fetchedAt: at, complete: true, current,
    history: Object.fromEntries(Object.entries(current).map(([id, row]) => [id, {hourly: [3, 2, 1, 0].map(h => [at - h * HOUR * 1000, ...row]), daily: daily[id] ?? []}]))}
}
function player({recipes = [recipe(101), recipe(102)], profession = 'Tailoring', region = 'US', faction, neutral, age = 120, series = {}, sections = {}} = {}) {
  const snapshot = {region, characters: [{id: 'fixture', context: {}, level: 60, faction: 'Alliance', copper: 5_000_000}], auctionItems: {vendor, itemNames: names}}
  const scan = (market, items) => capture({market, at: now - age, items})
  const live = {currentCharacter: 'fixture', priceHistory: {fixture: {faction: {}, neutral: {}, ...series}}, characters: {fixture: {
    sections: {player: capture({level: 60, faction: 'Alliance', money: 5_000_000}), ...(faction ? {ahScan: scan('faction', faction)} : {}), ...(neutral ? {ahScanNeutral: scan('neutral', neutral)} : {}), ...sections},
    recipes: recipes.length ? {[profession]: capture({profession, recipes})} : {}}}}
  return {snapshot, live}
}
async function ask({snapshot, live}, name, args = {}, {markets, prices = reference, ...more} = {}) {
  const input = assembleState(snapshot, live, null, {referencePrices: prices, ...more})
  const base = callTool(name, {lang: 'en', ...args}, input, now)
  const result = markets ? await withPublicMarket(base, name, {lang: 'en', ...args}, input, null, async () => markets.map(row => ({...row})), now * 1000) : base
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 48 * 1024)
  return expandResult(result).structuredContent
}
const rows = ({columns, rows}) => rows.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]])))
const makes = out => rows(out.sellRecommendations.makeList), find = (list, item) => list.find(row => row.item === item)

// 117 robes on sale and a falling price. So many are listed again and again that the count exceeds the whole region's sales.
const crowded = listings => house('faction', {101: quote(40000, 117, 3, listings), 102: quote(3000, 60, 10, 12)},
  {101: week([60000, 58000, 55000, 50000, 46000, 43000]), 102: week([3000, 3000, 3000, 3000, 3000, 3000])})
const scanned = {faction: [lot(101, 42000, 117), lot(102, 3000, 60)]}

test('the sales of the whole region are never the measured sales of one house', async () => {
  for (const listings of [4, 40]) {
    const out = await ask(player({...scanned, age: 5 * HOUR}), 'craft_plan', {}, {markets: [crowded(listings)]})
    const list = makes(out), robe = find(list, 101)
    assert.equal(list[0].item, 102)
    assert.match(robe.note, /heavy_supply/)
    assert.doesNotMatch(robe.note, /steady/)
    assert.notEqual(out.sellRecommendations.stable[0]?.item, 101)
  }
  // Few on sale, so supply looks fine, but the rate is still the region's: crowding still discounts daily profit.
  const few = price => house('faction', {101: quote(price, 24, 6, 6), 102: quote(3000, 60, 10, 12)}, {101: week(Array(6).fill(price)), 102: week(Array(6).fill(3000))})
  for (const [price, first] of [[14000, 102], [40000, 101]]) {
    const out = await ask(player({...scanned, age: 5 * HOUR}), 'craft_plan', {}, {markets: [few(price)]}), list = makes(out)
    assert.match(find(list, 101).note, /region_best_case/)
    assert.equal(list[0].item, first)
    const [robe, bag] = [101, 102].map(id => out.plans.find(plan => plan.product.item === id))
    assert.ok(robe.profitPerDayCopper > bag.profitPerDayCopper)
    assert.equal(robe.orderWeight, 9 / (9 + 24 / 3))
  }
  const flips = await ask(player({recipes: [], faction: [lot(101, 40000, 24)], neutral: [lot(101, 20000, 20)], age: 9 * HOUR}), 'vendor_flips', {},
    {markets: [few(40000), house('neutral', {101: quote(20000, 20, 1, 4)}, {101: week(Array(6).fill(20000))})], news: {checkedAt: now * 1000, changes: []}})
  const [flip] = flips.crossHouse
  assert.equal(flip?.recommendBuy ?? false, false)
  if (flip) assert.ok(flip.warnings.some(w => w.code === 'region_best_case'))
  else assert.equal(flips.rejected[0].code, 'slow_for_you')
})

test('a neutral price changes neither the house nor the order until sales were counted there', async () => {
  const faction = [lot(101, 20000, 30), lot(102, 3000, 60)], neutral = [lot(101, 45000, 6), lot(102, 7000, 6)]
  for (const series of [{}, {faction: {101: days(20000, [70, 50, 40, 30]), 102: days(3000, [100, 80, 70, 60])}}]) {
    const alone = await ask(player({faction, series}), 'craft_plan'), both = await ask(player({faction, neutral, series}), 'craft_plan')
    assert.deepEqual(makes(both).map(r => [r.item, r.house, r.profitPerDay]), makes(alone).map(r => [r.item, r.house, r.profitPerDay]))
    assert.ok(makes(both).every(r => r.otherHousePerDay === null))
    const {stable, opportunities, board} = both.sellRecommendations
    assert.ok([...stable, ...opportunities].every(r => r.current.house === 'faction'))
    assert.ok(rows(board).every(r => r.house === 'faction'))
  }
})

test('a newer scan by hand keeps the sales that were measured', async () => {
  const seen = async age => makes(await ask(player({faction: [lot(101, 40000, 117), lot(102, 3000, 60)], age}), 'craft_plan', {}, {markets: [crowded(40)]}))
    .map(r => [r.item, r.unitsPerDay, r.profitPerDay, r.make, r.note])
  assert.deepEqual(await seen(120), await seen(5 * HOUR))
  // An assumed house may be another one, so its sales are not this player's.
  const assumed = await ask(player({...scanned}), 'craft_plan', {}, {markets: [{...crowded(40), selection: 'assumed'}]})
  assert.match(find(makes(assumed), 101).note, /uncounted/)
})

test('plans sorted for the neutral house use the sales of that house, with or without an item', async () => {
  const p = player({recipes: [recipe(102)], faction: [lot(102, 3000, 60)], neutral: [lot(102, 7000, 3)],
    series: {faction: {102: days(3000, [900, 700, 500, 300])}, neutral: {102: days(7000, [3, 3, 3, 3])}}})
  const rate = ({plans: [plan]}) => [plan.salesPerDay, plan.salesBasis, plan.profitPerDayCopper]
  const list = rate(await ask(p, 'craft_plan', {sort: 'neutral'}))
  assert.deepEqual(list, [0, 'market_drops', 0])
  assert.deepEqual(rate(await ask(p, 'craft_plan', {sort: 'neutral', item: 102})), list)
})

test('plans nobody counted sales for come after measured ones', async () => {
  const p = player({faction: [lot(101, 40000, 20), lot(102, 3000, 60)], series: {faction: {102: days(3000, [900, 700, 500, 300])}}})
  const {plans} = await ask(p, 'craft_plan')
  assert.deepEqual(plans.map(plan => [plan.product.item, plan.pace]), [[102, 'steady'], [101, 'uncounted']])
  assert.ok(plans[1].profitPerDayCopper > plans[0].profitPerDayCopper)
})

test('what the board says to wait for is never on the list of crafts to make now', async () => {
  const old = player({faction: [lot(101, 20000, 30)], age: 20 * HOUR, series: {faction: {101: days(20000, [130, 90, 60, 30])}}})
  for (const out of [await ask(old, 'craft_plan'), await ask(player({...scanned, age: 5 * HOUR}), 'craft_plan', {}, {markets: [crowded(4)]}),
    await ask(player({...scanned}), 'craft_plan', {}, {markets: [crowded(40)]})]) {
    const board = rows(out.sellRecommendations.board), list = makes(out)
    assert.ok(board.some(row => row.units === 0))
    for (const row of board) {
      const craft = list.find(r => r.item === row.item && r.house === row.house)
      if (craft) assert.equal(craft.make === 0, row.units === 0, `${row.item}: board ${row.action}, make ${craft.make}`)
    }
    // Still listed, with the reason, after what can be made now.
    const waits = list.map(row => row.make === 0)
    assert.deepEqual(waits, [...waits].sort((a, b) => a - b))
    assert.ok(list.filter(row => row.make === 0).every(row => /hold|check_first|avoid/.test(row.note)))
  }
})

test('own goods that sell come before dearer ones that hardly do', async () => {
  const rares = [301, 302, 303, 304], bags = capture({items: [...rares.map(id => [id, 1]), [401, 60]]})
  const scan = [...rares.map(id => lot(id, 900_000, 60)), lot(401, 500, 300)]
  const out = await ask(player({recipes: [], faction: scan, sections: {bags}, series: {faction: {...Object.fromEntries(rares.map(id => [id, days(900_000, [63, 62, 61, 60])])), 401: days(500, [900, 700, 500, 300])}}}), 'craft_plan')
  const board = rows(out.sellRecommendations.board)
  assert.deepEqual([board[0].item, board[0].action], [401, 'sell_now'])
  assert.equal(board.filter(row => rares.includes(row.item)).length, 4)
})

test('an asking price without a buyer moves neither the best farm place nor its rate', async () => {
  const at = (offset, kind, data) => ({kind, data, eventTime: now - 20000 + offset})
  const events = [at(0, 'location', {zone: 'Rare Hills', mapID: 1}), at(0, 'loot', {origin: 'loot', id: 301, count: 1, bind: 2}),
    ...[500, 1000, 1500].map(t => at(t, 'moneyLoot', {copper: 100})), at(3000, 'location', {zone: 'Cloth Fields', mapID: 2}),
    ...[0, 500, 1000, 1500].flatMap(t => [at(3000 + t, 'loot', {origin: 'loot', id: 401, count: 5}), at(3000 + t, 'moneyLoot', {copper: 4000})])]
  const read = asking => ask(player({recipes: [], faction: [lot(301, asking, 1), lot(401, 500, 300)],
    series: {faction: {301: days(asking, [1, 1, 1, 1]), 401: days(500, [900, 700, 500, 300])}}}), 'farm_report', {}, {farm: {events}})
  const low = await read(50_000), high = await read(5_000_000)
  const proven = out => [out.zones.map(z => [z.zone, z.goldPerHour.ah]), out.vs_goal.copper_per_hour.best.ah]
  assert.deepEqual(proven(high), proven(low))
  assert.equal(high.zones[0].zone, 'Cloth Fields')
  // What does sell counts at the auction house, and the asking price stays visible beside it.
  assert.ok(high.zones[0].goldPerHour.ah > high.zones[0].goldPerHour.vendor)
  assert.ok(high.zones[1].goldPerHour.ahAsking > 100 * high.zones[1].goldPerHour.ah)
})

test('days of supply come from the house itself, or are left out', async () => {
  const supply = async removed => (await ask(player({faction: [lot(102, 3000, 9)], age: 9 * HOUR}), 'price', {item: '102'},
    {markets: [house('faction', {102: quote(3000, 9, removed, 6)})]})).publicMarket.houses[0].items[0]
  assert.ok(!('daysOfSupply' in await supply(0)))
  assert.deepEqual([(await supply(.25)).daysOfSupply, (await supply(.25)).daysOfSupplyBasis], [3, 'house_removals'])
  const robe = (await ask(player({...scanned, age: 9 * HOUR}), 'price', {item: '101'}, {markets: [crowded(40)]})).publicMarket
  assert.deepEqual([robe.houses[0].items[0].daysOfSupply, robe.houses[0].items[0].daysOfSupplyBasis], [13, 'region_cap'])
  assert.equal(robe.daysOfSupplyReference.source, 'TradeSkillMaster')
})

test('a craft without counted sales is offered as a test, and an empty list always says why', async () => {
  const once = {recipes: [101, 102, 103, 104, 105, 106, 107].map(recipe), faction: [101, 102, 103, 104, 105, 106, 107].map(id => lot(id, 3000 + id, 20))}
  for (const region of ['CN', 'EU']) {
    const {makeList} = (await ask(player({...once, region}), 'craft_plan', {}, {prices: null})).sellRecommendations
    assert.equal(makeList.rows.length, 7)
    assert.ok(rows(makeList).every(row => row.make === 1 && row.profitPerDay === '?' && row.unitsPerDay === null && /test_one/.test(row.note)))
    assert.equal(makeList.notListed?.no_turnover, undefined)
    assert.match(makeList.why, /No sales were counted/)
  }
  const auctionator = capture({market: 'faction', prices: [101, 102, 201].map(id => ({id, min: 3000, ageDays: 0}))})
  const cases = [[player({sections: {prices: auctionator}}), 'no_sell_quote'],
    [player({profession: 'Enchanting', recipes: [{id: 900, name: 'Enchant', mats: [[201, 1]]}]}), 'no_product'],
    [player({faction: [lot(101, 50, 20), lot(102, 50, 20)], sections: {auctionResults: capture({items: [{item: 101, status: 'sold', quantity: 3, house: 'faction', at: now - 86400}]})}}), 'nonpositive_margin']]
  for (const [who, code] of cases) {
    const out = await ask(who, 'craft_plan'), {makeList} = out.sellRecommendations
    assert.equal(makeList.total, 0)
    assert.ok(makeList.notListed[code] > 0, code)
    assert.ok(makeList.why)
    // What the player sold below its cost is still named.
    if (code === 'nonpositive_margin') assert.deepEqual(makeList.soldAtALoss.rows.map(row => row[0]), [101])
    if (code === 'no_sell_quote') assert.ok(out.playerSteps?.procedures.length, 'the scan is explained step by step')
  }
})

// Hundreds on sale, and still the player sells out every day.
const outcomes = (item, sold, expired = 0) => ({auctionResults: capture({items: Array.from({length: 7}, (_, i) => ({
  item, house: 'faction', at: now - (i + 0.1) * 86400, status: 'sold', quantity: Math.floor((i+1)*sold/7)-Math.floor(i*sold/7)
})).concat(expired ? [{item, house: 'faction', at: now - 60, status: 'expired', quantity: expired}] : [])})})
const packed = house('faction', {101: quote(20000, 5000, 20, 40), 102: quote(3000, 60, 10, 12)}, {101: week(Array(6).fill(20000)), 102: week(Array(6).fill(3000))})
const own = (...sales) => player({faction: [lot(101, 20000, 5000), lot(102, 3000, 60)], age: 5 * HOUR, sections: outcomes(101, ...sales)})

test('own sales do not hide heavy supply', async () => {
  const out = await ask(own(140), 'craft_plan', {}, {markets: [packed], prices: null}), [first] = makes(out)
  assert.equal(first.item, 101)
  assert.match(first.note, /heavy_supply/)
  assert.ok(first.make > 0)
  assert.equal(out.plans[0].product.item, 101)
  assert.equal(out.plans[0].pace, 'heavy_supply')
  // More of them and a falling price limit the quantity, not the row.
  const falling = {...packed, history: {...packed.history, 101: {...packed.history[101], daily: week([30000, 29000, 28000, 27000, 26000, 25000])}}}
  const still = find(makes(await ask(own(140), 'craft_plan', {}, {markets: [falling], prices: null})), 101)
  assert.ok(still.make > 0, still.note)
  // Most of the listings came back: the stock does count.
  assert.match(find(makes(await ask(own(20, 120), 'craft_plan', {}, {markets: [packed], prices: null})), 101).note, /heavy_supply/)
})

test('counted sales rank by profit a day, less what stands in the way, not by label', async () => {
  // Ten days of stock discount daily profit, which still beats a few copper.
  const markets = price => [house('faction', {101: quote(price, 960, 8, 6), 102: quote(200, 60, 3, 12)}, {101: week(Array(6).fill(price)), 102: week(Array(6).fill(200))})]
  const seen = async price => {
    const out = await ask(player({faction: [lot(101, price, 960), lot(102, 200, 60)], age: 5 * HOUR}), 'craft_plan', {}, {markets: markets(price), prices: null})
    assert.deepEqual(out.plans.map(p => p.product.item), makes(out).map(r => r.item), 'plans and table agree')
    const picks = out.sellRecommendations.stable.map(r => r.item)
    assert.deepEqual(picks, makes(out).map(r => r.item).filter(id => picks.includes(id)))
    return makes(out)
  }
  const rich = await seen(20000)
  assert.deepEqual(rich.map(r => r.item), [101, 102])
  assert.match(rich[0].note, /heavy_supply/)
  assert.deepEqual((await seen(115)).map(r => r.item), [102, 101])
})

test('a craft to wait on is not hidden behind crafts that earn a few copper', async () => {
  const small = Array.from({length: 25}, (_, i) => 501 + i), ids = [101, ...small]
  // A purse small enough for coppers to matter.
  const p = player({recipes: ids.map(recipe), sections: {player: capture({level: 60, faction: 'Alliance', money: 20_000})}})
  for (const id of ids) p.snapshot.auctionItems.vendor[id] = [1, null, 0]
  // The robe is 20% below its week, so it waits. It still earns far more than the rest.
  const market = house('faction', Object.fromEntries(ids.map(id => [id, quote(id === 101 ? 40000 : 200 + id - 500, 60, 10, 12)])),
    Object.fromEntries(ids.map(id => [id, week(Array(6).fill(id === 101 ? 50000 : 200 + id - 500))])))
  const out = await ask(p, 'craft_plan', {}, {markets: [market], prices: null}), list = makes(out), robe = find(list, 101)
  assert.equal(out.sellRecommendations.makeList.total, 26)
  assert.ok(robe && list.indexOf(robe) < 12)
  assert.equal(robe.make, 0)
  assert.match(robe.note, /hold, below_7d_median/)
  assert.ok(list[0].make > 0)
})

test('a house passed over with more a day on paper always has its reason in the row', async () => {
  const coins = text => text ? (text.startsWith('-') ? -1 : 1) * [...text.matchAll(/(\d+)([gsc])/g)].reduce((sum, [, n, unit]) => sum + n * {g: 10000, s: 100, c: 1}[unit], 0) : null
  const faction = house('faction', {102: quote(3000, 60, 10, 12)}, {102: week(Array(6).fill(3000))})
  let passed = 0
  // Few on sale, then weeks of stock at the neutral house, at a better price.
  for (const units of [20, 400, 4000]) {
    const neutral = house('neutral', {102: quote(9000, units, 3, 6)}, {102: week(Array(6).fill(9000))})
    const out = await ask(player({...scanned, neutral: [lot(102, 9000, units)]}), 'craft_plan', {}, {markets: [faction, neutral]})
    for (const row of makes(out)) if (coins(row.otherHousePerDay) > coins(row.profitPerDay)) {
      passed++
      assert.match(row.note, /other_house_\w+/)
    }
  }
  assert.ok(passed > 0, 'the case came up')
})

test('a craft that sold this morning is not called unsold because the last hours were quiet', async () => {
  const quiet = house('neutral', {101: quote(15000, 44, 0, 6)})
  const p = () => player({recipes: [recipe(101)], neutral: [lot(101, 19898, 46)], age: 2 * HOUR})
  const before = await ask(p(), 'craft_plan', {}, {markets: [quiet], prices: null})
  assert.equal(makes(before).length, 0)
  assert.equal(before.sellRecommendations.makeList.notListed.no_sales, 1)
  // 54 units left over the day, all of them before the last three snapshots.
  quiet.history[101].left = [54, 18 * HOUR * 1000, 18]
  const [row] = makes(await ask(p(), 'craft_plan', {}, {markets: [quiet], prices: null}))
  assert.equal(row.item, 101)
  assert.ok(row.make > 1 && row.unitsPerDay > 1, JSON.stringify(row))
})

test('an addon price from a later day is never hidden behind an older full scan', async () => {
  const read = (rows, house = 'faction') => capture({market: house, source: 'Auctionator', prices: rows.map(([id, min]) => ({id, min, ageDays: 0}))})
  const old = {recipes: [recipe(101)], faction: [lot(101, 9000, 40), lot(201, 90, 400)], age: 46 * HOUR}
  const state = player({...old, sections: {prices: read([[101, 20000], [201, 40]])}})
  const price = (await ask(state, 'price', {item: '101'})).houses.faction
  assert.deepEqual([price.copper, price.as_of, price.totalUnits, price.lastFullScan.copper], [20000, '2026-12-14', null, 9000])
  const out = await ask(state, 'craft_plan'), [plan] = out.plans
  // Quantities still come from the scan, and the newer price stands beside it.
  assert.deepEqual([plan.product.auction.copper, plan.product.auction.newerPrice.copper], [9000, 20000])
  assert.equal(plan.reagents[0].auction.newerPrice.copper, 40)
  const signal = out.sellRecommendations.risks[0].signals.find(s => s.reason === 'stale_scan')
  assert.deepEqual([signal.input, signal.newerPrice.copper, signal.newerPrice.as_of], [201, 40, '2026-12-14'])
  const [cost] = [await ask(state, 'craft_plan', {focus: 'cost', item: 101})]
  assert.deepEqual(cost.newerPrices.map(row => [row.item, row.copper]), [[201, 40]])
  // A read of the scan's own day cannot be ordered, and an older one is no news.
  for (const age of [2 * HOUR, 60]) {
    const same = player({...old, age, sections: {prices: read([[101, 20000], [201, 40]])}})
    assert.equal((await ask(same, 'price', {item: '101'})).houses.faction.copper, 9000)
    assert.doesNotMatch(JSON.stringify((await ask(same, 'craft_plan')).plans), /newerPrice/)
  }
  // A price without any scan of that house still answers.
  const only = player({recipes: [], sections: {pricesNeutral: read([[101, 7000]], 'neutral')}})
  assert.equal((await ask(only, 'price', {item: '101'})).houses.neutral.copper, 7000)
})
