import test from 'node:test'
import assert from 'node:assert/strict'
import {buildToolResult} from '../server/evidence.mjs'
import {goldPerDay, sameHouseResale} from '../server/auction-resale.mjs'
import {depthPrice, market} from '../server/sell-recommendations.mjs'
import {PUBLIC_AUCTION_SOURCE} from '../server/public-auctions.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {day, epoch as now, fixture, houses, lot} from './sim/engine.mjs'

const today = Math.floor(now / day)
const week = (prices = Array(7).fill(1000), supply = 40) => prices.map((p, i) => [today - prices.length + i, p, supply])
const size = data => Buffer.byteLength(JSON.stringify(data))
const book = () => {
  const f = fixture({goods: [], publicData: false})
  const {sections} = f.live.characters.fixture
  for (let i = 0; i < 100; i++) {
    const item = 600001 + i
    f.snapshot.auctionItems.itemNames[item] = 'Material ' + i
    f.snapshot.auctionItems.vendor[item] = [i < 40 ? 1 : 2000, null, 0]
    sections.ahScan.data.items.push(i < 20 ? [item, 600, 3, 40, 1000, [[600, 3], [920, 37]]] : lot(item, 500, 30))
    sections.ahScanNeutral.data.items.push(lot(item, i < 20 ? 920 : i < 40 ? 1000 : 500, 40))
    if (i >= 20 && i < 40) f.live.priceHistory.fixture.neutral[item] = week(undefined, 500).map(([d, p, u]) => [d, p, p, u])
    if (i < 20) f.live.priceHistory.fixture.faction[item] = week(undefined, 400).map(([d, p, u]) => [d, p, p, u])
  }
  return assembleState(f.snapshot, f.live)
}

test('both languages keep the actual low below p25, funded lots and totals even on short vendor pages', () => {
  for (const lang of ['en', 'zh']) {
    const input = book()
    const read = offset => {
      const result = callTool('vendor_flips', {lang, offset}, input, now)
      const body = result.structuredContent
      assert.ok(size(result) <= 48 * 1024)
      assert.deepEqual(JSON.parse(result.content[0].text), body)
      assert.equal(Object.keys(body)[0], 'goldPerDay')
      assert.ok(size(body.goldPerDay) < 700)
      assert.equal(body.resale.funded, 20)
      for (const r of body.crossHouse) assert.equal(r.profitTotal, Number((r.netProfitEach * r.unitsToBuy).toFixed(2)))
      assert.equal(body.goldPerDay.resale, body.resale.profitPerDay)
      assert.equal(body.goldPerDay.resale, Math.round(20 * body.resale.rows[0][9] / Math.max(1, body.resale.rows[0][10])))
      assert.equal(body.resale.rows.length, 10)
      assert.equal(body.resale.rows[0][3], 600)
      assert.ok(body.resale.rows.every(r => r.length === body.resale.columns.length))
      assert.match(body.followUp.how, /goldPerDay.total/)
      assert.ok(Buffer.byteLength(body.followUp.how) < 500)
      // The batches are sized with caution, so their sum bounds neither the market nor the player.
      assert.match(body.goldPerDay.say, lang === 'zh' ? /不是市场上限/ : /not the most/)
      assert.doesNotMatch(body.goldPerDay.say, lang === 'zh' ? /没有数据支持/ : /upper|no support/i)
      assert.match(body.followUp.how, lang === 'zh' ? /不是最多能赚/ : /never the most/)
      assert.equal(body.goldPerDay.tiedUpCopper, 2500000 - body.remainingCopper)
      console.log(lang, 'offset', offset, 'answer bytes', size(result), 'goldPerDay bytes', size(body.goldPerDay))
      return body
    }
    const first = read(0)
    assert.ok(first.page.nextOffset > 0)
    const next = read(first.page.nextOffset)
    assert.deepEqual(next.goldPerDay, first.goldPerDay)
    assert.deepEqual(next.resale, first.resale)
  }
})

test('an empty book preserves unknowns and the player steps', () => {
  const f = fixture({goods: [], cash: null, publicData: false})
  const body = callTool('vendor_flips', {}, assembleState(f.snapshot, f.live), now).structuredContent
  assert.match(body.crossHouseResult, /Unknown/)
  assert.deepEqual(Object.keys(body).slice(0, 2), ['goldPerDay', 'playerSteps'])
  for (const key of ['crafts', 'crossHouse', 'resale', 'vendorOneOff', 'total']) assert.equal(body.goldPerDay[key], null)
  assert.equal(body.goldPerDay.tiedUpCopper, null)
  assert.deepEqual(body.resale.rows, [])
})

const screen = ({depth = [[600, 3], [920, 37]], totalUnits = depth.reduce((a, [, n]) => a + n, 0), days = week(),
  house = 'faction', q, view, rates, loss = 2, deposit = 5, cash = 50000, facts = {}, ...extra} = {}) => {
  const result = sameHouseResale({items: [1], now, name: String, facts: {1: facts}, cash,
    quotes: (_, h) => h !== house ? {} : {quote: {house, low: depth[0][0], copper: 920, totalUnits, depth, ...q},
      levels: depth, days, day: today, dailyLows: true, ...view},
    assess: () => ({quote: {depositCopper: deposit, expectedDepositLossCopper: loss},
      liquidity: {salesPerDay: 5, marketSalesPerDay: 20, salesBasis: 'public_removals', ...rates}}),
    changedOn: () => false, ...extra})
  const {rows, columns} = result.resale
  return {...result, row: rows.length ? Object.fromEntries(columns.map((k, i) => [k, rows[0][i]])) : null}
}

test('a real dip clears the cheap level below normal, including each house cut and deposit loss', () => {
  for (const house of houses) {
    const {row} = screen({house})
    assert.deepEqual([row.kind, row.sellAt, row.normal, row.cash, row.units, row.stopAt], ['instant', 919, 1000, 1815, 3, 781])
    assert.equal(row.netEach, house === 'faction' ? 272 : 180)
    assert.equal(row.profitTotal, row.units * row.netEach)
    assert.equal(screen({house, totalUnits: 60}).row.sellAt, 919, 'only the last limit needs the unsaved next price')
  }
  const {row} = screen({depth: [[600, 3], [700, 3], [980, 20], [1100, 14]], rates: {salesPerDay: 20},
    days: week([1200, 1200, 1200, 1200, 980, 1000, 990])})
  assert.deepEqual([row.buyUpTo, row.units, row.sellAt, row.normal, row.profitTotal], [700, 6, 979, 990, 1674])
})

test('filters reject risky or unpriced lots before sizing', () => {
  for (const [code, opts] of [
    ['slide', {days: week([1200, 1100, 900])}], ['supply_flood', {days: week(undefined, 26)}],
    ['unknown_next_price', {depth: [[600, 5]], totalUnits: 20}], ['no_week_of_prices', {days: week([800, 900])}],
    ['stale_price', {q: {stale: true}}], ['bait_listing', {q: {bait: true}}], ['source_disagreement', {view: {disagreement: true}}],
    ['thin_market', {depth: [[600, 4]]}], ['official_change', {changedOn: () => true}], ['vendor_cheaper', {facts: {buy: 500}}],
    ['no_sales_evidence', {rates: {salesPerDay: null, salesBasis: 'none'}}], ['slow_market', {rates: {marketSalesPerDay: 4}}],
    ['slow_for_you', {rates: {salesPerDay: 0.3}}], ['gold_unknown', {cash: null}], ['unknown_deposit', {loss: null}],
  ]) {
    const {row, resale} = screen(opts)
    assert.equal(row, null, code)
    assert.equal(resale.rejectedCounts[code], 1, code)
  }
  assert.equal(screen({view: {dailyLows: false}, days: week([1200, 1100, 900])}).row.sellAt, 919)
  assert.equal(screen({reserved: new Set([1])}).row, null)
  assert.equal(screen({depth: [[900, 40]], days: week([1200, 1100, 890]), cash: 1000}).resale.nearest.length, 0)
  assert.equal(screen({depth: [[600, 40]], q: {estimate: 'lowest_price_only'}, assess: assert.fail}).row, null)
  const summary = screen({q: {source: PUBLIC_AUCTION_SOURCE}, assess: assert.fail})
  assert.match(summary.resale.unavailable.faction, /depth/)
  assert.equal(summary.row, null)
})

test('size respects loss, three days of personal demand, deposits and the remaining balance', () => {
  const {row} = screen({depth: [[900, 40]], cash: 5000})
  assert.deepEqual([row.units, row.sellAt, row.kind], [2, 1000, 'recovery'])
  assert.equal(screen({depth: [[600, 40]], rates: {salesPerDay: 1.2}}).row.units, 3)
  assert.equal(screen({depth: [[900, 40]], cash: 5000, facts: {sell: 890, sellObserved: true}}).row.units, 5)
  assert.equal(screen({depth: [[600, 40]], cash: 1200}).row.units, 1)
  assert.equal(screen({rates: {pace: 'region_best_case'}}).row.check, 'region_best_case')
  const {resale} = screen({depth: [[900, 40]], cash: 1000, items: [1, 2, 3, 4, 5, 6]})
  assert.equal(resale.nearest.length, 5)
  const {watchAt} = resale.nearest[0]
  assert.ok(screen({depth: [[watchAt, 40]], cash: 1000}).row)
  assert.equal(screen({depth: [[watchAt + 1, 40]], cash: 1000}).row, null)
})

test('funded lots contribute once at their own pace, one-off vendor sales stay separate', () => {
  const budget = {totalCashCopper: 100, depositCopper: 20, remainingCopper: 10000, trialReserveCopper: 100,
    rows: [{expectedProfitCopper: 1200, daysToSell: 2}, {expectedProfitCopper: 600, daysToSell: 3}]}
  const crossHouse = [{recommendBuy: true, profitTotal: 400, daysToSell: 2}, {recommendBuy: false, profitTotal: 40000, daysToSell: 1}]
  const summary = goldPerDay({budget, crossHouse, resale: screen().resale,
    vendor: [{recommendBuy: true, unitsToBuy: 1, profitEach: 120}], remainingCopper: 6000})
  assert.deepEqual([summary.crafts, summary.crossHouse, summary.resale, summary.vendorOneOff, summary.total, summary.tiedUpCopper],
    [800, 200, 816, 120, 1816, 4020])
  // Nothing worth doing is 0. Not checked is null and says why.
  const none = goldPerDay({budget: {...budget, rows: []}, crossHouse: [], resale: screen({depth: [[1000, 40]]}).resale, vendor: [], remainingCopper: 6000})
  assert.deepEqual([none.crafts, none.crossHouse, none.resale, none.total], [0, 0, 0, 0])
  const partly = goldPerDay({budget, crossHouse: null, resale: screen().resale, vendor: [], remainingCopper: 6000})
  assert.equal(partly.crossHouse, null)
  assert.match(partly.why, /crossHouse.*leaves them out/)
  assert.ok(size(summary) < 700)
})

test('one oversized vendor recipe cannot evict the funded screen', () => {
  const {resale} = screen()
  const goldPerDay = {total: resale.profitPerDay}
  const recipe = Object.fromEntries(Array.from({length: 100}, (_, i) => ['field' + i, 'x'.repeat(500)]))
  const result = buildToolResult({goldPerDay, resale, craftAndVendor: [recipe]}, {src: 'fixture', as_of: null, observations: []})
  assert.ok(size(result) <= 48 * 1024)
  const {why, ...daily} = result.structuredContent.goldPerDay
  assert.deepEqual(daily, goldPerDay)
  assert.deepEqual(result.structuredContent.resale.rows, resale.rows)
  assert.ok(result.structuredContent.page.truncated)
})

test('only real depth from the newest source can fund a purchase', () => {
  const input = book()
  const current = {}, history = {}
  for (let item = 600001; item < 600021; item++) {
    current[item] = [600, 920, 1000, 40, 8]
    history[item] = {daily: week(), hourly: [], left: [100, day * 1000, 25]}
  }
  const read = age => callTool('vendor_flips', {}, {...input, auctionMarkets: [
    {house: 'faction', current, history, observedAt: (now - age) * 1000, complete: true},
  ]}, now).structuredContent
  // A newer hourly snapshot has no levels. It confirms the levels of a recent scan.
  const newer = read(60)
  assert.equal(newer.resale.unavailable.faction, undefined)
  assert.equal(newer.resale.rows[0][3], 600)
  assert.match(newer.resale.rows[0].at(-1), /recheck_price/)
  assert.equal(read(3600).resale.rows[0][3], 600)
})

test('a snapshot newer than the scan drops sold levels, stops at a falling price and never stretches an old scan', () => {
  const later = (low, extra = {}) => {
    const depth = [[600, 3], [700, 5], [980, 32]]
    const older = {house: 'faction', source: 'full scan', low: 600, copper: 700, totalUnits: 40, ageSeconds: 1800, warnings: [], ...extra}
    return screen({depth, view: {quote: {house: 'faction', source: PUBLIC_AUCTION_SOURCE, low, copper: 980, totalUnits: 40, listings: 8, warnings: []}, older}})
  }
  assert.equal(later(600).row.buyUpTo, 700)
  // One copper less is an ordinary undercut. The scanned levels stay, at the scanned prices.
  for (const low of [599, 570]) assert.deepEqual([later(low).row.buyUpTo, later(low).row.cash], [700, later(600).row.cash])
  assert.deepEqual([later(700).row.units, later(700).row.cash], [5, 3525])
  assert.equal(later(700).row.check, 'recheck_price')
  for (const [low, code] of [[569, 'price_still_falling'], [990, 'cheap_listings_gone']]) {
    const {row, resale} = later(low)
    assert.equal(row, null)
    assert.equal(resale.rejectedCounts[code], 1)
    assert.equal(resale.unavailable.faction, undefined)
  }
  const old = later(600, {ageSeconds: 4 * 3600})
  assert.equal(old.row, null)
  assert.match(old.resale.unavailable.faction, /depth/)
})

test('evidence weights decide who gets scarce gold and reserves exclude both houses', () => {
  const {resale, remainingCopper} = screen({items: [1, 2, 3], cash: 1815, reserved: new Set([3]),
    assess: item => ({quote: {depositCopper: 5, expectedDepositLossCopper: item === 1 ? 0 : 10},
      liquidity: {salesPerDay: 5, marketSalesPerDay: 30, salesBasis: item === 1 ? 'market_drops' : 'own_sales'}})})
  assert.deepEqual(resale.rows.map(r => r[0]), [2])
  assert.equal(remainingCopper, 0)
  assert.equal(resale.screened, 2)
  assert.equal(resale.rejectedCounts.over_budget, 1)
})

test('7,500 cached scan items at both houses only assess viable dips', () => {
  const items = Array.from({length: 7500}, (_, i) => i + 1)
  const days = week(), own = {now, all: {results: []}}
  const data = new Map()
  let calls = 0
  for (const item of items) for (const house of houses) {
    const levels = [[item % 20 ? 990 : 600, 3], [1020, 37]]
    const quote = depthPrice({house, kind: 'lowest', depth: levels, totalUnits: 40, ageSeconds: 60, seen: new Date(now * 1000).toISOString()}, house)
    data.set(house + item, {quote: {...quote, hourly: [], left: [100, day * 1000, 25]}, levels, days: item <= 4096 ? days : [], day: today})
  }
  const run = () => {
    calls = 0
    return sameHouseResale({items, now, name: String, facts: {}, cash: 2500000,
      quotes: (item, house) => data.get(house + item), changedOn: () => false,
      assess: (item, q) => { calls++; return market(item, q, own, 1) }})
  }
  const {resale} = run()
  assert.deepEqual([resale.screened, resale.withWeek, resale.withSales, calls], [7500, 4096, 204, 408])
  assert.equal(resale.rows.length, 10)
  const elapsed = Array.from({length: 7}, () => {
    const start = performance.now()
    run()
    return performance.now() - start
  }).sort((a, b) => a - b)
  console.log('Synthetic 7500 x 2, cached quotes, 4096 histories per house,', calls, 'assess calls, median added ms', elapsed[3].toFixed(2))
})
