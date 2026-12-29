import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {liveQuery, ownAuctionData} from '../server/live-tools.mjs'
import {money, salesPace} from '../server/auction-economics.mjs'
import boosts from '../data/leveling-boosts.json' with {type: 'json'}

const day = 86400, now = 1797854400
const food = 20452, steak = 250071, meat = 501, venison = 502, forge = 279955
const capture = data => ({source: 'fixture', eventTime: now - 60, data})
const lot = (item, price, units) => [item, price, units, units, price, [[price, units]]]
const mail = (item, status, quantity, house = 'faction') => ({item, status, quantity, house, ...(status === 'sold' && {seenListedAt: now - day}), at: now - day / 2})
// A busy seller needs independent receipts. A single stack is tested separately.
const receipts = (item, units, house, age = 0.5) => {
  const n = Math.min(units, 10)
  return Array.from({length:n}, (_, i) => ({...mail(item, 'sold', Math.floor((i+1)*units/n)-Math.floor(i*units/n), house),
    seenListedAt: now - (age + 0.5) * day, at: now - age * day - i * 600}))
}
const names = {[food]: 'Smoked Desert Dumplings', [steak]: 'Steaming Stag Steak', [meat]: 'Fixture Meat', [venison]: 'Fixture Venison'}
function kitchen({gold = 240, sold = 20, depth = 80, stock = [], listed = 0, pair = false, station = false, failures = []} = {}) {
  const products = pair ? [food, steak] : [food]
  const recipes = products.map((item, i) => ({id: 9000 + i, name: names[item], item, min: 1, max: 1,
    requires: station ? [[0, 'Master Forge']] : [], mats: [[i ? venison : meat, 1]]}))
  const sections = {player: capture(gold == null ? {} : {money: gold * 10000}), bags: capture({items: stock}),
    legacy: capture({trees: [{id: 1187, nodes: [{id: 110289, rank: 5}]}]}),
    auctions: capture({houses: {faction: {at: now - 60, items: listed ? [{item: food, quantity: listed, buyout: 30000}] : []}}}),
    ahScan: capture({at: now - 60, market: 'faction', items: [...products.map((id,i) => lot(id, 30000 - i * 5000, 20)),
      lot(meat, 12000, depth), lot(venison, 15000, depth), lot(forge, 3000, 10)]}),
    auctionResults: capture({items: [...(sold ? products.flatMap(id => receipts(id, sold)) : []), ...failures]})}
  const snapshot = {characters: [{id: 'fixture'}], auctionItems: {itemNames: names, vendor: Object.fromEntries(products.map(id => [id, [100, null, 0]]))}}
  const live = {currentCharacter: 'fixture', characters: {fixture: {sections, recipes: {Cooking: capture({profession: 'Cooking', recipes})}}}}
  const read = (args = {}) => liveQuery(snapshot, live, 'craft_plan', {lang: 'en', ...args}, now)
  const wire = (lang = 'en') => callTool('craft_plan', {lang}, assembleState(snapshot, live), now)
  return {sections, snapshot, live, read, wire}
}
const table = t => t.rows.map(row => Object.fromEntries(t.columns.map((c,i) => [c,row[i]])))

test('match a return once, keep ambiguous returns separate, and penalize only plausible houses', () => {
  const {sections, live} = kitchen()
  const expiry = mail(food, 'expired', 40, 'house-unknown')
  sections.auctions.data.houses = {faction: {at: expiry.at - 600, items: [{item: food, quantity: 40, buyout: 30000}]}}
  sections.auctionResults.data.items.push(expiry)
  const read = () => ownAuctionData(live, 'fixture', {sections}, null, null, now)
  assert.equal(read().results.at(-1).house, 'faction')
  assert.equal(read().houses.faction.items.length, 0)
  sections.auctions.data.houses.neutral = structuredClone(sections.auctions.data.houses.faction)
  const {results, byHouse} = read()
  assert.equal(results.at(-1).house, 'house-unknown')
  assert.equal(byHouse['house-unknown'][food].expired, 40)
  assert.equal(byHouse.faction[food].expired + byHouse.neutral[food].expired, 0)
  assert.equal(byHouse.faction[food].unassignedFailures + byHouse.neutral[food].unassignedFailures, 40)
  assert.ok(byHouse.faction[food].sellThroughRate < 1)
})

test('one large receipt alone never funds a bulk restock', () => {
  for (const quantity of [1, 5, 20, 90, 255]) {
    const f = kitchen({sold: 0})
    f.sections.auctionResults.data.items.push(mail(food, 'sold', quantity))
    assert.ok(f.read().sellRecommendations.capitalPlan.rows[0].crafts <= 2)
  }
})

test('202 held and 140 listed cover two days of demand', () => {
  const r = kitchen({stock: [[food, 202]], listed: 140}).read().sellRecommendations
  const [row] = table(r.makeList)
  assert.equal(row.make, 0)
  assert.match(row.note, /sell_stock_first/)
  assert.equal(r.capitalPlan.totalCashCopper, 0)
})

test('the same market gives different plans for proven, overstocked, poor and new sellers', () => {
  const plan = options => {
    const f = kitchen(options)
    // Keep ten two-unit receipts, spread evenly across today and yesterday.
    f.sections.auctionResults.data.items.forEach((r, i) => {
      r.at = now - (i + 1) * day / 10
      r.seenListedAt = r.at - day / 2
    })
    f.sections.ahScan.data.items[1] = lot(meat, 8000, 80)
    return f.read().sellRecommendations.capitalPlan
  }
  const rich = plan({stock: [[meat, 2]]}), poor = plan({gold: 3}), newSeller = plan({sold: 0})
  const stocked = plan({stock: [[food, 202]], listed: 140})
  assert.equal(rich.onHandCopper, 2400000)
  assert.equal(rich.as_of, new Date((now - 60) * 1000).toISOString())
  const [row] = rich.rows
  assert.equal(row.materialsToBuy[0].quantity, row.crafts - 2)
  assert.equal(rich.totalCashCopper, (row.crafts - 2) * 8000)
  assert.equal(row.sold, 20)
  assert.ok(row.quantity > 20 && row.quantity <= 40 && row.expectedProfitCopper > 0 && row.daysToSell <= 2 + 1 / row.crafts)
  assert.ok(poor.totalCashCopper < 30000 && poor.totalCashCopper < rich.totalCashCopper)
  assert.ok(newSeller.totalCashCopper < poor.totalCashCopper && newSeller.rows.length === 1)
  assert.ok(stocked.tiedUpCopper > 0 && !stocked.rows.length)
  assert.match(rich.reason, /sold|sales|demand/i)
  assert.match(poor.reason, /gold/i)
  assert.match(stocked.reason, /stock/i)
  assert.match(newSeller.reason, /no .*sales|uncounted/i)
  for (const p of [rich, poor, stocked, newSeller]) assert.doesNotMatch(JSON.stringify(p), /target|10%/i)
})

test('low demand, limited depth, repairs and missing cash never inflate a plan', () => {
  const rich = kitchen().read().sellRecommendations.capitalPlan
  for (const options of [{sold: 2}, {depth: 2}]) {
    const plan = kitchen(options).read().sellRecommendations.capitalPlan
    assert.ok(plan.totalCashCopper > 0 && plan.totalCashCopper < rich.totalCashCopper)
    assert.match(plan.reason, /demand|material/i)
  }
  const poor = kitchen({gold: 3})
  poor.sections.repair = capture({copper: 25000})
  assert.equal(poor.read().sellRecommendations.capitalPlan.totalCashCopper, 0)
  const plan = kitchen({gold: null}).read().sellRecommendations.capitalPlan
  assert.equal(plan.onHandCopper, null)
  assert.equal(plan.totalCashCopper, null)
  assert.equal(plan.rows.length, 0)
  const beginner = kitchen()
  beginner.live.characters.fixture.recipes = {}
  const empty = beginner.read().sellRecommendations.capitalPlan
  assert.equal(empty.rows.length, 0)
  assert.match(empty.reason, /no learned recipes/)
})

test('two learned +20 Strength foods share a single demand allowance', () => {
  const f = kitchen({pair: true}), r = f.read().sellRecommendations
  const [group] = r.effectGroups
  assert.deepEqual(group.stats, {strength: 20})
  assert.equal(group.bestItem, food)
  assert.deepEqual(group.members.map(m => m.item).sort((a,b) => a-b), [food, steak])
  assert.ok(r.capitalPlan.rows.reduce((n,row) => n + row.quantity, 0) <= 40)
  const stocked = kitchen({pair: true, stock: [[steak, 50]]}).read().sellRecommendations
  assert.equal(stocked.capitalPlan.rows.length, 0)
  for (const lang of ['en','zh']) assert.ok(Buffer.byteLength(JSON.stringify(f.wire(lang))) < 48 * 1024)
})

test('board, makeList, plan and cost focus agree on yield, station and net per unit', () => {
  const f = kitchen({station: true})
  const one = f.read({item: food, focus: 'cost', quantity: 1})
  for (const quantity of [1, 3]) {
    const result = f.read({quantity}), [plan] = result.plans, r = result.sellRecommendations
    const cost = f.read({item: food, focus: 'cost', quantity})
    assert.equal(cost.expectedYield, 1.5)
    assert.equal(cost.unitCostCopper, 8000 + Math.round(300000 / Math.min(120, 7 * plan.salesPerDay)) / 100)
    assert.equal(cost.unitCostCopper, one.unitCostCopper)
    assert.equal(cost.profitPerUnitCopper, one.profitPerUnitCopper)
    assert.equal(cost.unitCostCopper, plan.unitCostCopper)
    assert.equal(cost.profitPerUnitCopper, plan.profitPerUnitCopper)
    const [make] = table(r.makeList), [board] = table(r.board)
    assert.equal(make.cost, money(cost.unitCostCopper))
    assert.equal(board.cost, make.cost)
    assert.equal(board.netPerUnit, make.netPerUnit)
    assert.equal(make.netPerUnit, money(cost.profitPerUnitCopper))
  }
})

test('crowding reduces the batch even after successful sales', () => {
  const f = kitchen({sold: 5})
  f.sections.ahScan.data.items[1] = lot(meat, 34000, 80)
  const before = table(f.read().sellRecommendations.makeList)[0]
  f.sections.ahScan.data.items[0] = lot(food, 30000, 200)
  const [after] = table(f.read().sellRecommendations.makeList)
  assert.match(after.note, /heavy_supply/)
  assert.ok(after.make < before.make)
})

test('returns without a house lower weekly confidence, quantity and net even after many sales', () => {
  const f = kitchen({gold: 5000, sold: 255, depth: 1000}), before = f.read()
  f.sections.auctionResults.data.items.push(mail(food, 'expired', 40, 'house-unknown'))
  const {plans: [plan], sellRecommendations: report} = f.read()
  assert.equal(plan.confidence, 'low')
  assert.equal(plan.product.sellThrough.faction.sellThroughRate, 255 / 295)
  assert.equal(report.unknownReturns, undefined, 'only the faction house ever sold it')
  assert.equal(report.items[0].liquidity.unassignedFailures, 40)
  assert.ok(report.items[0].liquidity.orderWeight < 1)
  assert.ok(plan.profitPerUnitCopper < before.plans[0].profitPerUnitCopper)
  assert.ok(table(report.makeList)[0].make < table(before.sellRecommendations.makeList)[0].make)
})

test('an exact post price can distinguish equal stacks while old and later sightings cannot', () => {
  const {sections, live} = kitchen()
  const result = mail(food, 'expired', 5, 'house-unknown')
  sections.auctionResults.data.items = [result]
  const lot = (house, price, at) => ({house, item: food, quantity: 5, buyout: 5 * price, at})
  sections.auctionPending = capture({lots: [lot('neutral', 300, result.at - 30), lot('faction', 400, result.at - 30)]})
  const read = () => ownAuctionData(live, 'fixture', {sections}, {auctionPostings: {a: {[food]: [[result.at - 60, 300, 5]]}}}, {postingAccount: 'a'}, now)
  assert.equal(read().results[0].house, 'neutral')
  sections.auctionPending.data.lots = [lot('neutral', 300, result.at - 5 * day), lot('faction', 400, result.at + 30)]
  assert.equal(read().results[0].house, 'house-unknown')
})

test('bank, paid mail and house-specific listings reduce the neutral batch', () => {
  const f = kitchen({listed: 140})
  f.sections.bank = capture({items: [[food, 3]]})
  f.sections.mail = capture({mails: [{days: 4, items: [[food, 5]]}, {days: 4, cod: 1, items: [[food, 42]]}]})
  f.sections.ahScanNeutral = capture({at: now - 60, market: 'neutral', items: [lot(food, 40000, 12)]})
  f.sections.auctionResults.data.items = receipts(food, 10, 'neutral')
  f.sections.auctions.data.houses.neutral = {at: now - 60, items: [{item: food, quantity: 5}]}
  const out = f.read({sort: 'neutral'}), [row] = table(out.sellRecommendations.makeList)
  assert.equal(row.house, 'neutral')
  assert.ok(row.make > 0 && row.make <= 7)
  assert.equal(out.plans[0].profitPerUnitCopper, f.read({item: food, focus: 'cost', sort: 'neutral'}).profitPerUnitCopper)
})

test('a full faction listing leaves room only at the neutral house', () => {
  const f = kitchen({listed: 45})
  f.sections.ahScanNeutral = capture({at: now - 60, market: 'neutral', items: [lot(food, 25000, 10)]})
  f.sections.auctionResults.data.items.push(mail(food, 'sold', 6, 'neutral'))
  const r = f.read().sellRecommendations
  assert.equal(table(r.makeList)[0].house, 'neutral')
  assert.equal(r.capitalPlan.rows[0].house, 'neutral')
  assert.ok(r.capitalPlan.rows[0].quantity <= 12)
})

test('two products cannot spend the same stock or the same material listings twice', () => {
  const f = kitchen({stock: [[meat, 1]], depth: 6})
  f.live.characters.fixture.recipes.Cooking.data.recipes.push({id: 9003, item: 999, min: 1, name: 'Pie', mats: [[meat, 1]]})
  f.sections.ahScan.data.items.push(lot(999, 35000, 6))
  f.sections.auctionResults.data.items.push(mail(999, 'sold', 10))
  f.snapshot.auctionItems.vendor[999] = [100, null, 0]
  const plan = f.read().sellRecommendations.capitalPlan
  assert.ok(plan.rows.length > 0)
  assert.ok(plan.rows.reduce((sum, r) => sum + r.crafts, 0) <= 7)
  assert.equal(plan.totalCashCopper, plan.rows.reduce((sum, row) => sum + row.cashNeededCopper, 0))
  assert.ok(plan.totalCashCopper <= 6 * 12000)
})

test('all learned substitute groups fit the bilingual MCP answer alongside a reconciled plan', () => {
  const f = kitchen({gold: 2000, depth: 5000})
  const roster = f.live.characters.fixture.recipes.Cooking.data.recipes
  roster.length = 0
  f.sections.auctionResults.data.items.length = 0
  assert.ok(boosts.sameEffect?.length)
  for (const item of boosts.sameEffect.flat()) {
    const name = boosts.items.find(row => row[0] === item)[5]
    roster.push({id: item + 500000, item, name, min: 1, mats: [[meat, 1]]})
    f.snapshot.auctionItems.vendor[item] = [100, null, 0]
    f.sections.ahScan.data.items.push(lot(item, 30000, 20))
    f.sections.auctionResults.data.items.push(mail(item, 'sold', 20))
  }
  for (const lang of ['zh', 'en']) {
    const wire = f.wire(lang)
    const bytes = Buffer.byteLength(JSON.stringify(wire))
    const {effectGroups, capitalPlan} = wire.structuredContent.sellRecommendations
    assert.ok(bytes < 48 * 1024, String(bytes))
    assert.equal(effectGroups.length, 8)
    assert.equal(wire.structuredContent.sellRecommendations.effectGroupsTotal, boosts.sameEffect.length)
    assert.equal(capitalPlan.totalCashCopper, capitalPlan.rows.reduce((sum, row) => sum + row.cashNeededCopper, 0))
  }
})

test('one blind test must leave enough liquid gold to absorb its loss', () => {
  const spend = gold => {
    const f = kitchen({gold, sold: 0})
    f.sections.ahScan.data.items[0] = lot(food, 90000, 20)
    f.sections.ahScan.data.items[1] = lot(meat, 40000, 80)
    return f.read().sellRecommendations.capitalPlan
  }
  assert.equal(spend(240).rows.length, 1)
  assert.equal(spend(240).trialReserveCopper, spend(240).trialLossCopper)
  assert.equal(spend(9).rows.length, 0)
  assert.match(spend(9).reason, /loss limit/)
})

test('a few sales a week with no returns are not a slow market when the house is busy', () => {
  const rates = {salesBasis: 'own_sales', salesPerDay: 0.7, marketSalesPerDay: 12, sold: 5}
  assert.equal(salesPace(rates, 20).pace, 'steady')
  assert.equal(salesPace({...rates, expired: 5}, 20).pace, 'steady')
  assert.equal(salesPace({...rates, unassignedFailures: 6}, 20).pace, 'steady')
})

test('the fee on a sale tells which house sold it, and its returns follow', () => {
  const {sections, live} = kitchen()
  const sale = (gross, cut, house = 'house-unknown') => ({...mail(food, 'sold', 33, house), gross, cut})
  const read = (...items) => {
    sections.auctionResults.data.items = items
    return ownAuctionData(live, 'fixture', {sections}, null, null, now)
  }
  const {results, byHouse} = read(sale(59334, 2966), mail(food, 'expired', 20, 'house-unknown'))
  assert.equal(results[0].house, 'faction')
  assert.equal(byHouse.faction[food].sold, 33)
  assert.equal(byHouse.faction[food].unassignedFailures, 20, 'only one house ever sold it, so the return counts there in full')
  assert.equal(read(sale(59334, 8900)).results[0].house, 'neutral')
  assert.equal(read(sale(59334, 8900, 'faction')).results[0].house, 'neutral', 'the fee outranks a guessed match')
  assert.equal(read(sale(59334, undefined)).results[0].house, 'house-unknown')
  assert.equal(read(sale(59334, 5933)).results[0].house, 'house-unknown', 'a fee of 10% fits neither house')
})

test('unsold goods tie up what they bring in, not a far higher cost', () => {
  const f = kitchen({listed: 100})
  f.sections.ahScan.data.items[0] = lot(food, 5000, 20)
  f.sections.ahScan.data.items[1] = lot(meat, 900000, 80)
  assert.equal(f.read().sellRecommendations.capitalPlan.tiedUpCopper, 500000)
})

test('positive small batches face the same decision at both balances', () => {
  const plan = gold => {
    const f = kitchen({gold, sold: 5})
    f.sections.ahScan.data.items[0] = lot(food, 400, 20)
    f.sections.ahScan.data.items[1] = lot(meat, 100, 80)
    return f.read().sellRecommendations.capitalPlan
  }
  assert.deepEqual(plan(240).rows, plan(1).rows)
  assert.equal(plan(1).rows.length, 1)
})

test('the plan names at most three deciding facts', () => {
  for (const options of [{}, {stock: [[food, 202]], listed: 140}, {sold: 2, gold: 3}, {pair: true, station: true}]) {
    const {reason} = kitchen(options).read().sellRecommendations.capitalPlan
    assert.ok(reason.split('Limited by ')[1].split(', ').length <= 3, reason)
  }
})

test('foods the player trades come first, and the material margin shows without sales', () => {
  const f = kitchen({pair: true})
  const roster = f.live.characters.fixture.recipes.Cooking.data.recipes
  for (const ids of boosts.sameEffect) for (const item of ids) if (![food, steak].includes(item)) {
    roster.push({id: item + 500000, item, name: String(item), min: 1, mats: [[meat, 1]]})
    f.snapshot.auctionItems.vendor[item] = [100, null, 0]
    f.sections.ahScan.data.items.push(lot(item, 90000, 20))
  }
  const {effectGroups} = f.wire().structuredContent.sellRecommendations
  assert.ok(effectGroups.length <= 8)
  assert.deepEqual(effectGroups[0].stats, {strength: 20})
})

test('own sales in a crowded house still fill a batch that pays for the forge', () => {
  const f = kitchen({sold: 90, station: true, failures: [mail(food, 'expired', 40)]})
  f.sections.auctionResults.data.items = [...receipts(food, 90, 'faction', 6), mail(food, 'expired', 40)]
  f.sections.ahScan.data.items[0] = lot(food, 30000, 900)
  const {capitalPlan: plan, makeList} = f.read().sellRecommendations, [row] = table(makeList)
  assert.match(row.note, /heavy_supply/)
  assert.ok(row.make >= 7 && row.make <= Math.ceil(2 * row.unitsPerDay))
  assert.ok(plan.rows[0].expectedProfitCopper > 0)
  assert.equal(plan.rows.length, 1)
})

test('two dishes cooked together pay for one forge', () => {
  const f = kitchen({station: true})
  f.live.characters.fixture.recipes.Cooking.data.recipes.push({id: 9003, item: 999, min: 1, name: 'Pie', requires: [[0, 'Master Forge']], mats: [[venison, 1]]})
  f.sections.ahScan.data.items.push(lot(999, 35000, 20))
  f.sections.auctionResults.data.items.push(mail(999, 'sold', 20))
  f.snapshot.auctionItems.vendor[999] = [100, null, 0]
  const {rows} = f.read().sellRecommendations.capitalPlan
  assert.equal(rows.length, 2)
  assert.equal(rows.flatMap(r => r.materialsToBuy).filter(m => m.item === forge).length, 1)
  assert.equal(rows.filter(r => r.sharesStation).length, 1)
})

test('effect groups, makeList and the plan give the same quantity', () => {
  for (const options of [{pair: true}, {pair: true, stock: [[steak, 50]]}, {pair: true, gold: 1}]) {
    const {effectGroups: [group], makeList, capitalPlan: plan} = kitchen(options).read().sellRecommendations
    assert.equal(group.make, table(makeList).find(r => r.item === group.bestItem)?.make ?? 0)
    assert.equal(group.make, plan.rows.find(r => r.item === group.bestItem)?.quantity ?? 0)
  }
})

test('a purse that never ran short is not named as the limit', () => {
  assert.match(kitchen({sold: 2}).read().sellRecommendations.capitalPlan.reason, /gold enough/)
  assert.doesNotMatch(kitchen({gold: 3}).read().sellRecommendations.capitalPlan.reason, /gold enough/)
})

test('unproven goods share a loss allowance independent of response size', () => {
  const f = kitchen({sold: 20})
  f.live.priceHistory = {fixture: {faction: {}, neutral: {}}}
  const others = Array.from({length: 40}, (_, i) => 3000 + i)
  for (const id of others) {
    f.live.characters.fixture.recipes.Cooking.data.recipes.push({id: 20000 + id, item: id, min: 1, name: 'Pie ' + id, mats: [[venison, 1]]})
    f.sections.ahScan.data.items.push(lot(id, 90000, 20))
    f.snapshot.auctionItems.vendor[id] = [100, null, 0]
    f.live.priceHistory.fixture.faction[id] = [3, 2, 1].map((ago, i) => [Math.floor(now / day) - ago, 90000, 90000, 60 - 10 * i])
  }
  const {capitalPlan: plan, makeList} = f.read().sellRecommendations
  assert.ok(plan.rows.some(row => row.item === food))
  assert.ok(plan.trialLossCopper > 0 && plan.trialReserveCopper <= plan.remainingCopper)
  assert.ok(plan.rows.length > 5 && plan.trialReserveCopper > 0)
  assert.doesNotMatch(JSON.stringify(makeList), /answer_size/)
})

// One gadget sold one at a time. Its part is cheaper to make than to buy.
function gadget({results = [], owned = []} = {}) {
  const f = kitchen({sold: 0, gold: 250})
  const toy = 601, part = 602, ore = 603
  const book = f.live.characters.fixture.recipes
  book.Cooking.data.recipes = []
  book.Engineering = capture({profession: 'Engineering', recipes: [
    {id: 9601, name: 'Toy', item: toy, min: 1, max: 1, mats: [[part, 2]]}, {id: 9602, name: 'Part', item: part, min: 1, max: 1, mats: [[ore, 2]]}]})
  f.sections.ahScan.data.items = [lot(toy, 270000, 5), lot(part, 90000, 90), lot(ore, 20000, 200)]
  f.sections.auctionResults.data.items = results
  f.sections.auctionPending = capture({notices: [], owned, lots: []})
  f.snapshot.auctionItems.vendor = {[toy]: [100, null, 0], [part]: [1, null, 0], [ore]: [1, null, 0]}
  const row = args => table(f.read(args).sellRecommendations.makeList).find(r => r.item === toy)
  return {...f, toy, row}
}
const hour = 3600
const outcome = (status, ago, extra = {}) => ({item: 601, status, quantity: 1, house: 'faction', seenListedAt: now - (ago + 12) * hour, at: now - ago * hour, ...extra})
const seenSold = (ago, gross = 270000) => ({item: 601, name: 'Toy', quantity: 1, gross, house: 'faction', seenAt: now - ago * hour})
const returned = [150, 140, 130, 120, 110, 100].map(ago => outcome('expired', ago))

test('recent sales outweigh older ones and later returns still stop a craft', () => {
  const selling = gadget({results: [...returned, outcome('sold', 30), outcome('sold', 5)]})
  assert.ok(selling.row().make >= 1, JSON.stringify(selling.row()))
  assert.match(selling.row().note, /you_sold_2_in_7d/)
  assert.equal(selling.read().sellRecommendations.capitalPlan.rows[0].item, selling.toy)
  const old = gadget({results: [...returned, outcome('sold', 90), outcome('sold', 80)]})
  assert.ok(selling.row().unitsPerDay > old.row().unitsPerDay)
  assert.match(old.row().note, /you_sold_2_in_7d/)
  const turned = gadget({results: [outcome('sold', 40), outcome('sold', 38), ...[20, 15, 10].map(ago => outcome('expired', ago))]})
  const clean = gadget({results: [outcome('sold', 40), outcome('sold', 38)]})
  assert.ok(turned.read().plans[0].profitPerUnitCopper < clean.read().plans[0].profitPerUnitCopper)
  assert.ok(clean.row().make > 0)
  assert.equal(turned.row().make, 0)
  assert.equal(old.row().make, 0)
})

test('a sale seen in the Auctions tab counts without its mail, and once with it', () => {
  const sold = options => ownAuctionData(gadget(options).live, 'fixture', gadget(options).live.characters.fixture, null, null, now).byHouse.faction[601]
  assert.equal(sold({owned: [seenSold(3), seenSold(1)]}).sold, 2)
  assert.equal(sold({owned: [seenSold(3)]}).netCopper, 256500)
  const mailed = outcome('sold', 2, {gross: 270000, cut: 13500, net: 256500, deliveredAt: now - 2 * hour})
  assert.equal(sold({owned: [seenSold(3)], results: [mailed]}).sold, 1)
  assert.equal(sold({owned: [seenSold(3), seenSold(2.5)], results: [mailed]}).sold, 2)
  // A mail that reports another amount is still the same sale.
  assert.equal(sold({owned: [seenSold(3)], results: [{...mailed, gross: 260000}]}).sold, 1)
  assert.ok(gadget({results: returned, owned: [seenSold(5), seenSold(2)]}).row().make >= 1)
})

test('one recipe alone costs the same as in the full list when its part is made', () => {
  const f = gadget({results: [outcome('sold', 30), outcome('sold', 5)]})
  const cost = args => f.read(args).plans.find(p => p.product.item === f.toy).unitCostCopper
  assert.equal(cost({recipe: 'Toy'}), cost({}))
  assert.equal(cost({}), 80000)
})

test('a test craft never uses up a costly item the player owns, and the plan names what it takes from stock', () => {
  const costly = gadget()
  costly.sections.bags.data.items = [[602, 2]]
  // Nobody was seen buying the toy. The two owned parts alone exceed the maximum loss.
  costly.sections.ahScan.data.items[2] = lot(603, 60000, 200)
  assert.ok(!costly.read().sellRecommendations.capitalPlan.rows.some(r => r.item === costly.toy))
  const cheap = gadget({results: [outcome('sold', 30), outcome('sold', 5)]})
  cheap.sections.bags.data.items = [[603, 4]]
  const [row] = cheap.read().sellRecommendations.capitalPlan.rows
  assert.equal(row.item, cheap.toy)
  assert.deepEqual(row.fromStock.map(r => [r.item, r.quantity]), [[603, 4]])
})
