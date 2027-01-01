import assert from 'node:assert/strict'
import test from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {expandResult} from './provenance.mjs'
import {day, fixture, lot} from './sim/engine.mjs'

const now = Date.parse('2026-12-14T01:00:00Z') / 1000
const product = 101, reagent = 201
const date = '2026-12-14'
const prices = {[product]: 30000, [reagent]: 10000}
const table = t => t.rows.map(row => Object.fromEntries(t.columns.map((key, i) => [key, row[i]])))
const receipts = (item, house = 'faction') => Array.from({length: 10}, (_, i) => ({
  item, house, status: 'sold', quantity: 2, at: now - (i + 1) * day / 10, seenListedAt: now - (i + 6) * day / 10}))

function overnight({item, percent = 100, age = 7200, unknown = false, quick = false, held = [], levels} = {}) {
  const f = fixture({now, age, publicData: false, held, results: receipts(product),
    goods: [{item: product, mat: reagent, cost: prices[reagent], depth: 80, quotes: {faction: {price: prices[product], units: 20}}}]})
  const {sections} = f.live.characters.fixture
  const scan = sections.ahScan.data
  if (quick) scan.items = scan.items.map(([id, low, , count]) => [id, low, 0, count, low, []])
  if (levels) scan.items[0] = [reagent, levels[0][0], levels[0][1], 80, prices[reagent], levels]
  if (item) {
    const min = prices[item] * percent / 100
    if (unknown) {
      f.snapshot.characters[0].market = 'fixture'
      f.snapshot.markets = {fixture: {[item]: {copper: min, scanDay: date}}}
    } else sections.prices = {eventTime: now - 60, source: 'fixture',
      data: {market: 'faction', source: 'Auctionator', prices: [{id: item, min, ageDays: 0}]}}
  }
  return f
}
function read(f, tool = 'craft_plan', args = {}) {
  const result = callTool(tool, {lang: 'en', ...args}, assembleState(f.snapshot, f.live), now)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 48 * 1024)
  return expandResult(result).structuredContent
}

const scanDate = '2026-12-13T23:00:00.000Z'
for (const item of [product, reagent]) {
  const side = item === product ? 'product' : 'reagent'
  for (const [percent, unknown] of [[100, false], [105, false], [95, false], [110, false], [105, true]]) {
    test(side + ' minimum at ' + percent + '% keeps a recent batch and its scan date' + (unknown ? ' with unknown house' : ''), () => {
      const f = overnight({item, percent, unknown})
      const out = read(f), s = out.sellRecommendations
      const [order] = s.capitalPlan.rows, [row] = s.items
      const price = prices[item] * percent / 100
      assert.deepEqual([order.crafts, table(s.makeList)[0].make, table(s.board)[0].units], [25, 25, 25])
      assert.equal(item === product ? order.priceCopper : order.cashNeededCopper, item === product ? price : 25 * price)
      const quote = item === product ? row.houses.faction : row.reagents[0]
      assert.deepEqual([quote.ageSeconds, quote.depthAsOf], [7200, scanDate])
      assert.equal(row.warnings.includes('house_unknown'), unknown)
      assert.ok(!row.warnings.includes('unknown_depth'))
      const p = read(f, 'price', {item: String(item)}).houses.faction
      assert.deepEqual([p.copper, p.as_of, p.depthAsOf, p.totalUnits], [price, date, scanDate, item === product ? 20 : 80])
      const source = s.priceSources[0]
      assert.deepEqual([source.as_of, source.lastFullScan, source.depthAsOf], [date, scanDate, scanDate])
      assert.ok(!source.missingDepth)
    })
  }
  for (const percent of [140, 60]) test(side + ' minimum at ' + percent + '% prices a single trial only', () => {
    const f = overnight({item, percent}), out = read(f), s = out.sellRecommendations
    const [order] = s.capitalPlan.rows
    assert.deepEqual([order.crafts, table(s.board)[0].units, order.missingDepth], [1, 1, true])
    assert.equal(item === product ? order.priceCopper : order.cashNeededCopper, prices[item] * percent / 100)
    assert.equal(read(f, 'price', {item: String(item)}).houses.faction.totalUnits, null)
    assert.equal(s.priceSources[0].scanHelps, true)
  })
  test(side + ' read never refreshes quantities older than the hand-scan limit', () => {
    const f = overnight({item, age: 12 * 3600 + 1})
    // Give the other side its own new minimum so an unrelated stale price cannot block the trial.
    const other = item === product ? reagent : product
    f.live.characters.fixture.sections.prices.data.prices.push({id: other, min: prices[other], ageDays: 0})
    const s = read(f).sellRecommendations
    assert.deepEqual([s.capitalPlan.rows[0].crafts, table(s.board)[0].units], [1, 1])
    const p = read(f, 'price', {item: String(item)}).houses.faction
    assert.equal(p.missingDepth, true)
    assert.equal(p.lastFullScan.as_of, new Date((now - 43201) * 1000).toISOString())
  })
}

test('the confirmed low floors crossed levels without adding stock or mutating history', () => {
  const levels = [[10000, 10], [10200, 15], [11500, 55]]
  const f = overnight({item: reagent, percent: 105, levels})
  const h = read(f, 'price_history', {item: String(reagent)}).series.faction
  assert.deepEqual(h.quote.depth, [[10500, 25], [11500, 55]])
  assert.equal(h.quote.unitsAtLowest, 25)
  assert.deepEqual(h.latest.depth, levels)
  assert.equal(read(f).plans[0].reagentCostCopper, 10500)
})

test('stock listings keep measured batches only when the newer low agrees', () => {
  for (const [percent, action, units] of [[105, 'sell_now', 12], [140, 'list_small', 1]]) {
    const s = read(overnight({item: product, percent, held: [[product, 60]]})).sellRecommendations
    const [row] = table(s.board)
    assert.deepEqual([row.action, row.units, s.capitalPlan.stockReview.listFirst], [action, units, units])
  }
})

test('a quick summary alone still gets one unit to test and no measured levels', () => {
  const out = read(overnight({quick: true})), [row] = table(out.sellRecommendations.board)
  assert.deepEqual([row.action, row.units, row.reason], ['list_small', 1, 'unknown_depth'])
  assert.deepEqual(out.plans[0].product.auction.depth, [])
})

function trades(percent = 105, unknown = false) {
  const f = fixture({now, age: 7200, goods: [], publicData: false, results: [...receipts(301, 'neutral'), ...receipts(302)]})
  const {sections} = f.live.characters.fixture
  sections.ahScan.data.items.push(lot(301, 500, 30), [302, 600, 3, 40, 1000, [[600, 3], [920, 37]]])
  sections.ahScanNeutral.data.items.push(lot(301, 1000, 40))
  const week = Array.from({length: 7}, (_, i) => [Math.floor(now / day) - 7 + i, 1000, 1000, 400])
  f.live.priceHistory.fixture.neutral[301] = week
  f.live.priceHistory.fixture.faction[302] = week
  for (const id of [301, 302]) f.snapshot.auctionItems.vendor[id] = [1, null, 0]
  const prices = [301, 302].map((id, i) => ({id, min: (5 + i) * percent, ageDays: 0}))
  if (percent) sections[unknown ? 'pricesSaved' : 'prices'] = {eventTime: now - 60, source: 'fixture',
    data: {market: unknown ? 'saved' : 'faction', source: 'Auctionator', prices}}
  return read(f, 'vendor_flips')
}

test('flips and resale use the same dated low, even when the robust scan price is higher', () => {
  const r = trades()
  const [flip] = r.crossHouse
  assert.deepEqual([flip?.buyPrice, flip?.unitsToBuy, flip?.buy.depthAsOf], [525, 6, scanDate])
  // Cash also reserves a one-copper deposit for each of the 40 units.
  assert.deepEqual(r.resale.rows[0].slice(4, 6), [40, 3 * 630 + 37 * 920 + 40])
  const changed = trades(140)
  assert.deepEqual([changed.crossHouse.length, changed.resale.funded], [0, 0])
})

test('the warning for an untagged low survives flip and resale sizing', () => {
  const r = trades(105, true)
  assert.equal(r.crossHouse[0].unitsToBuy, 6)
  assert.ok(r.crossHouse[0].warnings.some(w => w.code === 'house_unknown'))
  assert.equal(r.resale.rows[0][4], 40)
  assert.match(r.resale.rows[0].at(-1), /house_unknown/)
})

test('a mixed book reports the scan date and asks for missing quantities', () => {
  const f = overnight({item: product})
  f.live.characters.fixture.sections.prices.data.prices.push({id: reagent, min: 14000, ageDays: 0})
  const s = read(f).sellRecommendations
  assert.equal(s.capitalPlan.rows[0].crafts, 1)
  assert.deepEqual([s.priceSources[0].depthAsOf, s.priceSources[0].missingDepth, s.priceSources[0].scanHelps], [scanDate, true, true])
})

test('a confirmed price is not a second supply observation for measuring turnover', () => {
  const f = overnight({item: product})
  f.live.priceHistory.fixture.faction[product] = [[Math.floor(now / day) - 1, 30000, 30000, 20]]
  f.live.characters.fixture.sections.auctionResults.data.items = []
  const {liquidity} = read(f).sellRecommendations.items[0]
  assert.equal(liquidity.scans, 1)
  assert.equal(liquidity.salesPerDay, null)
})

test('items held without a learned recipe follow the same listing rule', () => {
  for (const [percent, units] of [[105, 12], [60, 1]]) {
    const f = overnight({item: product, percent, held: [[product, 60]]})
    f.live.characters.fixture.recipes = {}
    const s = read(f).sellRecommendations
    assert.deepEqual([s.capitalPlan.stockReview.priceCopper, s.capitalPlan.stockReview.listFirst], [300 * percent, units])
  }
})

test('a newer minimum cannot bypass the one-hour vendor purchase check', () => {
  const f = overnight({item: reagent})
  f.live.characters.fixture.recipes = {}
  f.live.characters.fixture.sections.prices.data.prices[0].vendor = 15000
  const [row] = read(f, 'vendor_flips').buyAndVendor.items
  assert.equal(row.recommendBuy, false)
  assert.ok(row.warnings.some(w => w.code === 'stale_depth'))
  assert.deepEqual([row.seen, row.depthAsOf], [date, scanDate])
})

test('crowded confirmed books keep both dates and the wire budget in both languages', () => {
  const f = fixture({now, age: 7200, goods: [], publicData: false})
  const {sections} = f.live.characters.fixture
  const prices = []
  for (let i = 0; i < 100; i++) {
    const id = 700001 + i
    f.snapshot.auctionItems.vendor[id] = [i < 30 ? 1 : 2000, null, 0]
    sections.ahScan.data.items.push(lot(id, 500, 30))
    sections.ahScanNeutral.data.items.push(lot(id, 1000, 40))
    prices.push({id, min: 525, ageDays: 0})
    f.live.priceHistory.fixture.neutral[id] = Array.from({length: 7}, (_, n) => [Math.floor(now / day) - 7 + n, 1000, 1000, 500])
  }
  sections.prices = {eventTime: now - 60, source: 'fixture', data: {market: 'faction', source: 'Auctionator', prices}}
  for (const lang of ['en', 'zh']) {
    const result = callTool('vendor_flips', {lang}, assembleState(f.snapshot, f.live), now)
    const bytes = Buffer.byteLength(JSON.stringify(result))
    console.log(lang, 'confirmed answer bytes', bytes)
    assert.ok(bytes <= 48 * 1024)
    const {crossHouse, priceSources} = expandResult(result).structuredContent
    assert.ok(crossHouse.length > 0)
    assert.deepEqual([priceSources[0].as_of, priceSources[0].depthAsOf], [date, scanDate])
    assert.match(priceSources[0].why, lang === 'zh' ? /数量/ : /Quantities/)
  }
})

test('a confirmed untagged price warns once about the house without contradicting the known depth', () => {
  const f = overnight({item: product, percent: 105, unknown: true})
  for (const tool of ['price', 'price_history']) {
    const p = read(f, tool, {item: String(product)})
    assert.equal(p.warnings.filter(w => w.code === 'house_unknown').length, 1)
    assert.ok(!p.warnings.some(w => w.code === 'unknown_depth'))
  }
})
