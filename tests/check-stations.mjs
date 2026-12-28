import assert from 'node:assert/strict'
import {test} from 'node:test'
import {liveQuery} from '../server/live-tools.mjs'
import {stationOf} from '../server/stations.mjs'

const now = Date.parse('2026-12-14T12:00:00Z') / 1000, day = Math.floor(now / 86400)
const ARROW = 274387, BAR = 251291, ORE = 248815, FEATHER = 17056, AIR = 7069, BENCH = 279989, FOUNDRY = 279952
const capture = data => ({source: 'fixture', eventTime: now - 90, data})
const lot = (item, price, units) => [item, price, units, units, price, [[price, units]]]
const arrow = {id: 1293849, name: 'Swiftfeather Arrow', item: ARROW, min: 200, max: 200, mats: [[BAR, 8], [FEATHER, 5], [AIR, 1]]}
const smelt = {id: 1306126, name: 'Smelt Heavy Thorium', item: BAR, min: 1, max: 1, mats: [[ORE, 1]]}

// Arrows sell for 4 copper each. One craft costs 400 copper with bought bars and returns 760.
function ask(args = {}, {recipes = [arrow], smelting = false, bench = 3000, sold = 0, prices = {}} = {}) {
  const p = {[ARROW]: 4, [BAR]: 40, [FEATHER]: 10, [AIR]: 30, ...(bench ? {[BENCH]: bench} : {}), ...prices}
  const items = Object.entries(p).map(([id, price]) => lot(Number(id), price, 4000))
  const vendor = Object.fromEntries(Object.keys(p).map(id => [id, [0, null, 0]]))
  const sections = {ahScan: capture({market: 'faction', at: now - 120, items}),
    auctionResults: capture({items: sold ? Array.from({length: 7}, (_, i) => ({item: ARROW, house: 'faction', status: 'sold', quantity: sold, seenListedAt: now - (i + 1) * 86400, at: now - i * 86400 - 60})) : []})}
  const live = {currentCharacter: 'fixture', characters: {fixture: {sections, recipes: {Engineering: capture({profession: 'Engineering', recipes}),
    ...(smelting ? {Smelting: capture({profession: 'Smelting', recipes: [smelt]})} : {})}}},
    priceHistory: {fixture: {faction: {[ARROW]: [4, 3, 2, 1].map((n, i) => [day - n, 4, 4000 + i])}, neutral: {}}}}
  const snapshot = {characters: [{id: 'fixture', context: {}}], auctionItems: {vendor, itemNames: {[ARROW]: 'Swiftfeather Arrow', [BAR]: 'Heavy Thorium Bar'}}}
  return liveQuery(snapshot, live, 'craft_plan', {lang: 'en', ...args}, now)
}

test('a recipe that needs a placed object says so, with its cost, the batch that pays it back and how to use it', () => {
  const out = ask({recipe: 'Swiftfeather Arrow'}), [plan] = out.plans
  assert.deepEqual(plan.stations, [{name: "Anarchist's Workbench", item: BENCH, costCopper: 3000, usedUp: true, lastsMinutes: 15, placingNeedsSkill: 300}])
  assert.equal(plan.copper.allReagentsCost, 400)
  assert.equal(plan.breakEvenCrafts, 9)
  assert.deepEqual(plan.batches, [{crafts: 1, profitCopper: -2640}, {crafts: 5, profitCopper: -1200}, {crafts: 10, profitCopper: 600}, {crafts: 20, profitCopper: 4200}])
  assert.match(out.stationNote, /campfire.*used up.*15 minutes.*whole batch at once/)
  assert.match(ask({recipe: 'Swiftfeather Arrow', lang: 'zh'}).stationNote, /营火.*消耗.*15 分钟.*一次做完/)
  assert.equal(ask({recipe: 'Swiftfeather Arrow', lang: 'zh'}).plans[0].stations[0].name, '无政府主义者的工作台')
  // Nobody knows how many arrows would sell, so no profit is promised.
  assert.ok(plan.warnings.some(w => w.code === 'station_batch_unproven'))
})

test('the short cost answer names the object too', () => {
  const out = ask({item: ARROW, focus: 'cost'})
  assert.equal(out.stationCostCopper, 3000)
  assert.match(out.stationNote, /fixed cost/)
})

test('own sales spread the object over a week, and too few sales make the craft a loss', () => {
  const busy = ask({recipe: 'Swiftfeather Arrow'}, {sold: 2000}).plans[0]
  assert.ok(busy.salesPerDay === 1988.5)
  assert.ok(!busy.warnings.some(w => w.code.startsWith('station')), JSON.stringify(busy.warnings))
  const free = ask({recipe: 'Swiftfeather Arrow'}, {sold: 2000, recipes: [{...arrow, requires: []}]}).plans[0]
  assert.equal(free.stations, undefined, 'the game listed no requirement')
  const tooled = ask({recipe: 'Swiftfeather Arrow'}, {recipes: [{...arrow, requires: [[0, "Anarchist's Workbench"], [1, 'Arclight Spanner']]}]}).plans[0]
  assert.deepEqual(tooled.requires, [{name: "Anarchist's Workbench", kind: 'station'}, {name: 'Arclight Spanner', kind: 'tool'}])
  assert.ok(free.profitPerDayCopper > busy.profitPerDayCopper && busy.profitPerDayCopper > 0, `${free.profitPerDayCopper} ${busy.profitPerDayCopper}`)
  const slow = ask({recipe: 'Swiftfeather Arrow'}, {sold: 20}).plans[0]
  assert.ok(slow.profitPerUnitCopper < 0)
  assert.ok(slow.warnings.some(w => w.code === 'station_not_paid_back'))
})

test('self-made bars bring their own object, and selling them as they are can win', () => {
  const [plan] = ask({recipe: 'Swiftfeather Arrow'}, {smelting: true, prices: {[ORE]: 5, [FOUNDRY]: 1000}}).plans
  assert.deepEqual(plan.stations.map(s => s.name), ["Anarchist's Workbench", 'Molten Foundry'])
  assert.equal(plan.stationCostCopper, 4000)
  assert.equal(plan.craftSteps.find(s => s.item === BAR).station, 'Molten Foundry')
  const rows = ask({}, {smelting: true, sold: 2000, prices: {[ORE]: 5, [FOUNDRY]: 1000, [BAR]: 100}}).sellRecommendations.items
  const row = rows.find(r => r.item === ARROW)
  assert.deepEqual(row.sellInstead, [BAR])
  assert.ok(row.warnings.includes('materials_sell_better'))
})

test('the sell report takes the object off the profit and never recommends an unpaid one', () => {
  const find = options => ask({}, options).sellRecommendations.items.find(r => r.item === ARROW)
  const good = find({sold: 2000})
  assert.equal(good.stationCostCopper, 3000)
  assert.equal(good.breakEvenCrafts, 8, 'the report floors the cut of each single sale')
  assert.ok(good.stationPerUnitCopper > 0)
  const poor = find({sold: 20})
  assert.equal(poor.action, 'avoid')
  assert.match(poor.reason, /week of expected sales does not pay for the Anarchist's Workbench/)
  const unknown = find({sold: 2000, bench: 0})
  assert.equal(unknown.stationCostCopper, null)
  assert.ok(unknown.warnings.includes('station_cost_unknown'))
  assert.equal(ask({}, {sold: 2000}).sellRecommendations.stationNote.includes('campfire'), true)
})

test('the game decides when it lists the requirements, and the table answers for older addons', () => {
  assert.equal(stationOf({id: 1250158}, true).name, '铁炉')
  assert.equal(stationOf({id: 1250158, requires: [[1, 'Pan']]}), null)
  assert.equal(stationOf({id: 5, requires: [[0, '织布机']]}).item, 279959)
  assert.equal(stationOf({id: 5, requires: [[0, 'Anvil'], [1, 'Hammer']]}), null)
  assert.equal(stationOf({spell: 18560}).name, 'moonwell')
  assert.equal(stationOf({id: 5}), null)
})
