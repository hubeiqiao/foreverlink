import test from 'node:test'
import assert from 'node:assert/strict'
import {buildToolResult} from '../server/evidence.mjs'
import {goldPerDay, sameHouseResale} from '../server/auction-resale.mjs'
import {depthPrice, market} from '../server/sell-recommendations.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {marketDeadline, withPublicMarket} from '../server/public-market-results.mjs'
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
      assert.match(body.goldPerDay.say, lang === 'zh' ? /上限/ : /upper/i)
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

// Public summaries have house-specific removals, but only the scan has real levels.
const slowBook = ({cash = 3000000, results = [], open = [], count = 4} = {}) => {
  const f = fixture({goods: [], cash, results, open})
  const sections = f.live.characters.fixture.sections
  const [faction, neutral] = f.markets
  for (let i = 0; i < count; i++) {
    const item = 700001 + i, same = i % 4 >= 2
    const [to, from] = i % 2 ? [neutral, faction] : [faction, neutral]
    f.snapshot.auctionItems.itemNames[item] = (i % 2 ? 'Schematic: ' : 'Product ') + i
    f.snapshot.auctionItems.vendor[item] = [100, null, 0]
    if (!same) from.current[item] = [60000, 60000, 60000, 12, 6]
    else sections[to === faction ? 'ahScan' : 'ahScanNeutral'].data.items.push(
      [item, 60000, 1, 6, 100000, [[60000, 1], [100000, 5]]])
    to.current[item] = [same ? 60000 : 100000, 100000, 100000, 6, 5]
    to.history[item] = {daily: week(Array(5).fill(100000), 6), hourly: [], left: [4, day * 1000, 25]}
  }
  return {...assembleState(f.snapshot, f.live), auctionMarkets: f.markets, news: {market: [], checkedAt: now * 1000}}
}
const slowRead = (input, lang = 'en') => {
  const args = {view: 'flips', lang}
  const result = callTool(resolveTool('economy', args), args, input, now)
  assert.ok(size(result) <= 48 * 1024)
  const body = result.structuredContent
  assert.deepEqual(JSON.parse(result.content[0].text), body)
  assert.ok(body.slowLots, 'slow tier is reported separately')
  const {rows, columns} = body.slowLots
  const lots = rows.map(row => Object.fromEntries(columns.map((key, i) => [key, row[i]])))
  return {body, lots}
}

test('slow lots fund both directions and both real books once, with daily relisting costs and an honest goal', () => {
  for (const lang of ['en', 'zh']) {
    const input = slowBook()
    const {body, lots} = slowRead(input, lang)
    assert.deepEqual(lots.map(r => r.buyHouse + '-' + r.sellHouse).sort(),
      ['faction-faction', 'faction-neutral', 'neutral-faction', 'neutral-neutral'])
    assert.equal(body.crossHouse.length + body.resale.funded, 0)
    let spent = 0, daily = 0
    for (const r of lots) {
      assert.equal(r.units, 1)
      assert.equal(r.salesBasis, 'public_removals')
      assert.equal(r.priceDays, 5)
      assert.equal(r.daysToSell, 4.35)
      const deposit = r.sellHouse === 'neutral' ? 300 : 60
      assert.equal(r.lostDeposits, deposit * 4)
      assert.equal(r.cash, r.buyUpTo + deposit * 5)
      assert.equal(r.profitTotal, r.sellAt - Math.floor(r.sellAt * (r.sellHouse === 'neutral' ? 15 : 5) / 100) - r.buyUpTo - r.lostDeposits)
      spent += r.cash
      daily += r.profitTotal / r.daysToSell
    }
    const g = body.goldPerDay
    assert.equal(g.slowLots, Math.round(daily))
    assert.equal(g.total, g.slowLots)
    assert.equal(g.tiedUpCopper, spent)
    assert.equal(g.slowLotsTiedUpCopper, spent)
    assert.equal(body.remainingCopper, 3000000 - spent)
    assert.equal(g.daysToGoal, undefined)
    assert.match(body.followUp.how, lang === 'en' ? /goal - cash/ : /目标.*现金/)
    assert.ok(Buffer.byteLength(body.followUp.how) < 500)
    assert.match(body.slowLots.rules, lang === 'en' ? /cancellations/ : /撤单/)
    input.snapshot.goals = {gold_target_copper: 4000000}
    const goal = slowRead(input, lang).body.goldPerDay
    assert.equal(goal.daysToGoal, Number((1000000 / g.total).toFixed(2)))
    console.log(lang, 'synthetic slow lot', lots[0], 'daily', g.slowLots, 'spent', spent, 'goal days', goal.daysToGoal)
  }
})

test('a slow label never waives the other filters or funds a regional guess', () => {
  for (const [why, change] of [
    ['stale', f => { f.auctionMarkets[0].observedAt -= 4 * 3600000 }],
    ['assumed', f => { f.auctionMarkets[0].selection = 'assumed' }],
    ['disagreement', (f, s, b) => { b[1] = 30000 }],
    ['bait', (f, s, b) => { b[0] = 20000 }],
    ['thin buy', (f, s, b) => { b[3] = 8 }],
    ['single listing', (f, s) => { s[4] = 1 }],
    ['short history', (f, s, b, h) => { h.daily = h.daily.slice(-2) }],
    ['one high day', (f, s, b, h) => { h.daily = week([50000, 50000, 100000], 6) }],
    ['falling', (f, s, b, h) => { h.daily = week([130000, 120000, 110000], 6) }],
    ['supply flood', (f, s, b, h) => { h.daily = week(Array(4).fill(100000), 3) }],
    ['oversupply', (f, s) => { s[3] = 7 }],
    ['no margin', (f, s, b) => { b[0] = b[1] = 90000 }],
    ['unsafe exit', (f, s, b) => { b[0] = b[1] = 81500 }],
    ['vendor cheaper', f => { f.snapshot.auctionItems.vendor[700001][1] = 50000 }],
    ['official change', f => { f.news.market.push({region: 'US', date: new Date((now - day) * 1000).toISOString().slice(0, 10),
      item: 'Product 0', section: 'Engineering', raw: 'Synthetic change', kind: 'duration', url: 'https://us.forums.blizzard.com/fixture'}) }],
    ['unknown deposit', f => { delete f.snapshot.auctionItems.vendor[700001] }],
    ['relisting wipes out profit', f => { f.snapshot.auctionItems.vendor[700001][0] = 20000 }],
    ['no sales', (f, s, b, h) => { delete h.left }],
    ['short removal window', (f, s, b, h) => { h.left = [1, 6 * 3600000, 7] }],
    ['regional cap', (f, s, b, h) => {
      h.left[0] = 6
      f.referencePrices = {region: 'US', doc: {updatedAt: new Date(now * 1000).toISOString(), items: {700001: [1, 1, 1, 1, 2]}}}
    }],
    ['fast market', (f, s, b, h) => { h.left[0] = 20 }],
  ]) {
    const f = slowBook({count: 1})
    const [to, from] = f.auctionMarkets
    change(f, to.current[700001], from.current[700001], to.history[700001])
    const {body, lots} = slowRead(f)
    assert.equal(lots.length, 0, why)
    assert.equal(body.goldPerDay.slowLots, 0, why)
    if (['regional cap', 'short removal window'].includes(why)) assert.equal(body.slowLots.weakEvidence, 1, why)
  }
  const f = slowBook()
  f.live.characters.fixture.sections.ahScan.data.items = []
  assert.ok(!slowRead(f).lots.some(r => r.item === 700003))
})

test('cash, outstanding stock, returns and type limits constrain the basket without spending reserves twice', () => {
  const read = options => slowRead(slowBook(options))
  assert.equal(read({cash: 50000}).lots.length, 0)
  const open = [{item: 700001, house: 'neutral', quantity: 1, buyout: 2000000}]
  const {body, lots} = read({open})
  assert.equal(body.slowLots.capacityCopper, 1000000)
  assert.equal(body.slowLots.listedCopper, 2000000)
  assert.equal(lots.length, 0)
  assert.equal(body.remainingCopper, 3000000)
  assert.ok(!read({open: [{...open[0], buyout: 60000}]}).lots.some(r => r.item === 700001))
  const results = [{at: now - day, item: 700050, status: 'expired', house: 'neutral', quantity: 4}]
  assert.equal(read({results}).lots.length, 0)
  const many = read({count: 40, cash: 1500000})
  assert.ok(many.lots.length > 1)
  for (const parity of [0, 1]) assert.ok(many.lots.filter(r => r.item % 2 === parity).reduce((s, r) => s + r.cash, 0) <= 300000)
  assert.ok(many.body.slowLots.stopLossCopper <= many.body.slowLots.lossLimitCopper)
  const unknown = read({cash: null}).body
  assert.equal(unknown.goldPerDay.slowLots, null)
  assert.match(unknown.goldPerDay.why, /slowLots/)
  assert.ok(unknown.slowLots.why && unknown.playerSteps)
})

test('only repeat personal sale days support two units and a slow lot never exceeds fourteen days', () => {
  const sale = days => ({item: 700001, house: 'faction', at: now - days * day, gross: 100000, quantity: 1, status: 'sold'})
  const read = results => slowRead(slowBook({results, count: 1})).lots
  const [repeat] = read([sale(1), sale(3)])
  assert.equal(repeat.units, 2)
  assert.equal(repeat.salesBasis, 'own_sales')
  assert.ok(repeat.daysToSell <= 14)
  assert.equal(read([{...sale(1), quantity: 2, gross: 200000}])[0].units, 1)
  const slowSale = {...sale(6), gross: 50000}
  const {liquidity} = market(700001, {house: 'faction', listCopper: 100000, totalUnits: 6, listings: 5,
    hourly: [], left: [4, day * 1000, 25], warnings: [], seen: new Date(now * 1000).toISOString()},
    {all: {results: [slowSale]}, now}, 100)
  assert.ok(liquidity.salesPerDay > 0 && 1 / liquidity.salesPerDay > 14)
  assert.equal(read([slowSale]).length, 0)
})

test('7,500 items at both houses fit the sell deadline with the slow screen enabled', () => {
  const f = slowBook({count: 7500})
  for (let id = 700001; id <= 707500; id++) for (const m of f.auctionMarkets)
    m.current[id] ??= [100000, 100000, 100000, 6, 5]
  const start = performance.now()
  const {lots} = slowRead(f)
  const elapsed = performance.now() - start
  assert.ok(lots.length > 0)
  console.log('Synthetic 7500 x 2 full flips ms', elapsed.toFixed(2))
  assert.ok(elapsed < marketDeadline({sell: true}))
})

test('cash after repairs and fast orders sets the slow limit, with no overlap between orders', () => {
  const f = slowBook({count: 2, cash: 1300000})
  const sections = f.live.characters.fixture.sections
  sections.repair = {source: 'synthetic', eventTime: now - 10, data: {copper: 200000}}
  assert.equal(slowRead(f).lots.length, 0)
  delete sections.repair
  assert.equal(slowRead(f).lots.length, 2)
  // A fast resale of the very same item on the buying side wins the cash.
  const neutral = f.auctionMarkets[1]
  neutral.current[700001] = [40000, 60000, 60000, 12, 6]
  neutral.history[700001] = {daily: week(Array(4).fill(60000), 12), hourly: [], left: [40, day * 1000, 25]}
  sections.ahScanNeutral.data.items.push([700001, 40000, 1, 12, 60000, [[40000, 1], [60000, 11]]])
  const {body, lots} = slowRead(f)
  assert.equal(body.resale.rows[0][0], 700001)
  assert.deepEqual(lots.map(r => r.item), [700002])
  assert.equal(body.slowLots.capacityCopper, 1300000 - body.resale.rows[0][5])
  assert.equal(body.goldPerDay.total, body.goldPerDay.resale + body.goldPerDay.slowLots)
  assert.equal(body.goldPerDay.tiedUpCopper, body.resale.rows[0][5] + lots[0].cash)
  assert.ok(!body.rejected.some(r => r.item === 700002))
})

test('missing inputs have reasons and steps, and zero profit does not invent a goal date', () => {
  for (const [section, procedure] of [['auctions', 'own_auctions'], ['auctionResults', 'mailbox']]) {
    const f = slowBook()
    delete f.live.characters.fixture.sections[section]
    const {body} = slowRead(f)
    assert.equal(body.goldPerDay.slowLots, null)
    assert.equal(body.slowLots.tiedUpCopper, null)
    assert.ok(body.slowLots.why)
    assert.ok(body.playerSteps.procedures.some(p => p.id === procedure))
  }
  const f = slowBook({cash: 0})
  f.snapshot.goals = {gold_target_copper: 100000}
  const {goldPerDay: g} = slowRead(f).body
  assert.equal(g.total, 0)
  assert.equal(g.daysToGoal, null)
  assert.match(g.why, /positive daily profit/)
  f.news.marketUnavailable = true
  assert.equal(slowRead(f).body.goldPerDay.slowLots, null)
})

test('the public rerank preserves slow orders, house evidence and the wire limit', async () => {
  const {auctionMarkets, ...input} = slowBook()
  const first = callTool('vendor_flips', {}, input, now)
  const result = await withPublicMarket(first, 'vendor_flips', {}, input, null, async () => auctionMarkets, now * 1000)
  assert.ok(size(result) <= 48 * 1024)
  const {slowLots, publicMarket} = result.structuredContent
  assert.equal(slowLots.rows.length, 4)
  assert.ok(publicMarket.houses.some(h => h.items.some(r => r.item === 700001 && r.daysOfSupplyBasis === 'house_removals')))
  assert.deepEqual(JSON.parse(result.content[0].text).slowLots, slowLots)
  console.log('Synthetic public answer bytes', size(result))
})

test('stress the stop through fourteen expiries and require three days at the actual asking price', () => {
  const f = slowBook()
  const to = f.auctionMarkets[0]
  to.history[700001].daily = week([90000, 100000, 100000], 6)
  to.current[700003][0] = 87500
  f.live.characters.fixture.sections.ahScan.data.items[0] = [700003, 87500, 1, 6, 100000, [[87500, 1], [100000, 5]]]
  const {lots, body} = slowRead(f)
  const cross = lots.find(r => r.item === 700001)
  assert.deepEqual([cross.sellAt, cross.priceDays], [90000, 3])
  const dip = lots.find(r => r.item === 700003)
  assert.equal(dip.stopLoss, 87500 + 14 * 60 - (dip.stopAt - Math.floor(dip.stopAt * 0.05)))
  assert.ok(dip.stopLoss > 0)
  assert.equal(body.slowLots.stopLossCopper, lots.reduce((sum, r) => sum + r.stopLoss, 0))
})
