import test from 'node:test'
import assert from 'node:assert/strict'
import {buildToolResult} from '../server/evidence.mjs'
import {batchDemand} from '../server/auction-batch.mjs'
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

test('a real dip clears the cheap level below normal, including each house cut with no expiry on the first day', () => {
  for (const house of houses) {
    const {row} = screen({house})
    assert.deepEqual([row.kind, row.sellAt, row.normal, row.cash, row.units, row.stopAt], ['instant', 919, 1000, 1815, 3, 781])
    assert.equal(row.netEach, house === 'faction' ? 274 : 182)
    assert.equal(row.profitTotal, row.units * row.netEach)
    assert.equal(screen({house, totalUnits: 60}).row.sellAt, 919, 'only the last limit needs the unsaved next price')
  }
  const {row} = screen({depth: [[600, 3], [700, 3], [980, 20], [1100, 14]], rates: {salesPerDay: 20},
    days: week([1200, 1200, 1200, 1200, 980, 1000, 990])})
  assert.deepEqual([row.buyUpTo, row.units, row.sellAt, row.normal, row.profitTotal], [700, 6, 979, 990, 1686])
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
    [800, 200, 822, 120, 1822, 4020])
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

test('slow lots fund both directions and both real books once, with daily relisting costs without projecting a goal date', () => {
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
      assert.equal(r.daysToSell, 5)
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
    assert.doesNotMatch(body.followUp.how, /goal - cash|目标 - 现金/)
    assert.ok(Buffer.byteLength(body.followUp.how) < 500)
    assert.match(body.slowLots.rules, lang === 'en' ? /cancellations/ : /撤单/)
    input.snapshot.goals = {gold_target_copper: 4000000}
    const goal = slowRead(input, lang).body.goldPerDay
    assert.equal(goal.daysToGoal, null)
    assert.match(goal.say, lang === 'en' ? /Never work out the days/ : /不能用来推算/)
    console.log(lang, 'synthetic slow lot', lots[0], 'daily', g.slowLots, 'spent', spent)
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
  assert.equal(liquidity.salesPerDay, 0.2)
  assert.equal(read([slowSale])[0].daysToSell, 5)
  const quiet = slowBook({count: 1})
  quiet.auctionMarkets[0].history[700001].left[0] = 1
  assert.equal(slowRead(quiet).lots.length, 0)
})

test('slow lots only restock the units left after possible returns', () => {
  const sale = days => ({item: 700001, house: 'faction', at: now - days * day, gross: 100000, quantity: 1, status: 'sold'})
  const read = quantity => slowRead(slowBook({count: 1, results: [sale(1), sale(3),
    {item: 700001, house: 'house-unknown', at: now - 60, quantity, status: 'expired'}]})).lots
  assert.deepEqual(read(1).map(r => r.units), [1])
  assert.deepEqual(read(2), [])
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
  assert.doesNotMatch(g.why ?? '', /positive daily profit/)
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

const reference = items => ({region: 'US', doc: {updatedAt: new Date(now * 1000).toISOString(), items}})
test('slow lots reject regional sale conflicts unless this house has a paid sale near the ask', () => {
  const sale = {item: 700001, quantity: 1, gross: 97000, status: 'sold', house: 'faction', at: now - day}
  for (const lang of ['en', 'zh']) {
    for (const results of [[], [{...sale, gross: 28000}], [{...sale, house: 'neutral'}], [sale]]) {
      const f = slowBook({count: 1, results})
      f.referencePrices = reference({700001: [100000, 100000, 24000, 0.1, 9]})
      const {lots, body} = slowRead(f, lang)
      if (results[0] === sale) assert.equal(lots.length, 1)
      else {
        assert.equal(lots.length, 0)
        assert.equal(body.goldPerDay.slowLots, 0)
        assert.match(body.slowLots.why, lang === 'en' ? /region.*sale/i : /区域.*成交/)
      }
    }
  }
})

const batchInput = ({cash = 3200000, results = [], goods = []} = {}) => {
  const f = fixture({cash, results, goods})
  const input = {...assembleState(f.snapshot, f.live), auctionMarkets: f.markets, news: {market: [], checkedAt: now * 1000}}
  const quote = (item, house, price, low, usual, left = 60, units = 30) => {
    const m = f.markets[houses.indexOf(house)]
    f.snapshot.auctionItems.vendor[item] ??= [1, null, 0]
    m.current[item] = [price, price, price, units, 15]
    m.history[item] = {daily: week(Array(7).fill(usual), units), hourly: [], left: [left, day * 1000, 25],
      lows: week([low, ...Array(13).fill(usual)]).map(([d, p]) => [d, p]), usualLeft: left}
    return m.history[item]
  }
  return {input, quote, ...f}
}
const readBatch = (input, lang = 'en') => {
  const {body} = slowRead(input, lang)
  assert.ok(body.combinedPlan)
  return body
}

test('batch demand charges each possible house the full return without double counting weighted failures', () => {
  const item = 250081
  const results = houses.flatMap(house => [5, 6].map(age =>
    ({item, status: 'sold', quantity: 20, gross: 20000, at: now - age * day, house})))
  results.push({item, status: 'expired', quantity: 20, at: now - 60, possibleHouses: houses, house: 'house-unknown'},
    {item, status: 'cancelled', quantity: 3, at: now - 60, house: 'neutral'},
    {item, status: 'expired', quantity: 1, at: now - 60, house: 'faction'})
  for (const house of houses) {
    const {liquidity} = market(item, {house, listCopper: 1000, totalUnits: 10, warnings: []}, {all: {results}, now}, 1)
    assert.equal(liquidity.unassignedFailures, 10, 'sell-through keeps the split accounting')
    assert.ok(liquidity.netReturns > 0, 'recent returns outweigh older sales by recency')
    assert.equal(batchDemand({priceDays: 14}, liquidity), house === 'faction' ? 5 : 4)
    for (const sold of [20, 21]) assert.equal(batchDemand({priceDays: 14, usualLeftPerDay: 80},
      {...liquidity, sold, marketSalesPerDay: 40}), 0, 'house turnover cannot erase a net failure')
  }
})

test('a crowded dish sizes from repeat sales after returns and needs a shared oven to cover the low', () => {
  const item = 250081
  const dish = (item, cost) => ({item, cost, profession: 'Cooking', requires: [[0, 'Iron Oven']], quotes: {}, sell: 1})
  const results = Array.from({length: 7}, (_, i) => ({item, status: 'sold', house: 'faction',
    at: now - i * day - 3600, quantity: 37, gross: 37 * 1017}))
  results.push({item, status: 'expired', house: 'house-unknown', at: now - 120, quantity: 20})
  const run = (shared, days) => {
    const goods = [dish(item, 640)]
    if (shared) goods.push(dish(250071, 1470))
    const {input, quote, markets, live} = batchInput({results, goods})
    // A separate neutral listing makes both houses possible for the returned stack.
    live.characters.fixture.sections.auctions.data.houses.neutral.items.push({item, quantity: 1, buyout: 1800})
    markets[0].current[279982] = [3469, 3469, 3469, 12, 4]
    const h = quote(item, 'faction', 1017, 696, 900, 60, 3176)
    markets[0].current[item][4] = 38
    h.lows.length = days
    if (shared) quote(250071, 'neutral', 4001, 2000, 2400, 200)
    return readBatch(input)
  }
  for (const days of [14, 13]) {
    const {combinedPlan: p, batchLimits} = run(true, days)
    const row = p.rows.find(r => r.item === item)
    assert.equal(row?.units, 68, 'two days of (259 - 20) / 7')
    assert.deepEqual([row.soldInWeek, row.netSoldInWeek], [259, 239])
    assert.deepEqual([row.priceDays, row.low, row.current, row.spendCopper], [days, 696, 1017, 68 * 640])
    assert.equal(row.profitLow, 68 * (696 - 34 - 640) - row.lostDeposits)
    assert.ok(row.profitLow < 3469)
    // Ten sales per day leave 20 and then 10 units to relist.
    assert.equal(p.rows.find(r => r.item === 250071)?.units, 30)
    assert.equal(p.rows.flatMap(r => r.materials).filter(m => m.item === 279982).length, 1)
    assert.deepEqual([p.spendCopper, p.profitLow, p.profitUsual, p.profitCurrent], [91089, 4803, 28127, 76573])
    assert.ok(batchLimits.twoDays && !batchLimits.ownShare)
    assert.match(batchLimits.returns, /each possible house/)
    if (days === 14) console.log('Synthetic shared oven', JSON.stringify({plan: p, batchLimits}))
  }
  const single = run(false, 14)
  assert.equal(single.combinedPlan.funded, 0)
  assert.equal(single.goldPerDay.crafts, 0)
  assert.match(single.batchLimits.station, /station/i)
})

test('one funded batch splits dishes across houses, shares one oven and sizes a covered flip by house demand', () => {
  const dish = (item, cost) => ({item, cost, profession: 'Cooking', requires: [[0, 'Iron Oven']], quotes: {}, sell: 1, depth: 800})
  const results = Array.from({length: 6}, (_, i) => ({item: 250081, status: 'sold', house: 'faction',
    at: now - (i + 1) * day, quantity: 42, gross: 42000}))
  const {input, quote, markets} = batchInput({results, goods: [dish(250081, 640), dish(250071, 1470), dish(250068, 600)]})
  markets[0].current[279982] = [3500, 3500, 3500, 12, 4]
  quote(250081, 'faction', 1020, 700, 900, 110, 70)
  quote(250081, 'neutral', 1820, 1400, 1580, 56)
  quote(250071, 'neutral', 4000, 2000, 2400, 60)
  quote(250068, 'neutral', 1500, 1200, 1400, 24, 12)
  quote(21546, 'faction', 4600, 4400, 4500, 60, 80)
  quote(21546, 'neutral', 8200, 5500, 6800, 40, 20)
  quote(13139, 'neutral', 50000, 48000, 50000, 4, 12)
  const gun = quote(13139, 'faction', 99000, 69000, 98000, 4, 6)
  markets[0].current[13139][4] = 5
  gun.daily = week(Array(7).fill(98000), 6)
  input.referencePrices = reference({13139: [98000, 98000, 79000, 0.1, 5]})
  for (const lang of ['en', 'zh']) {
    const {combinedPlan: p, goldPerDay: g, remainingCopper, slowLots, crossHouse, batchLimits} = readBatch(input, lang)
    const dishes = p.rows.filter(r => r.item === 250081)
    assert.deepEqual(dishes.map(r => r.sellHouse).sort(), houses)
    assert.equal(dishes.reduce((sum, r) => sum + r.units, 0), 80)
    assert.equal(p.rows.find(r => r.item === 250071).units, 9)
    assert.ok(p.rows.some(r => r.item === 250068))
    assert.equal(p.rows.find(r => r.item === 21546).units, 6)
    assert.equal(p.rows.find(r => r.item === 13139).units, 1)
    assert.ok(p.rows.flatMap(r => r.materials ?? []).every(m => m.house && !m.why))
    assert.equal(slowLots.rows.length, 1)
    assert.ok(p.rows.every(r => r.daysToSell > 0))
    assert.equal(p.rows.find(r => r.kind === 'slow').daysToSell, slowLots.rows[0][9])
    assert.equal(p.rows.find(r => r.kind === 'flip').daysToSell, crossHouse.find(r => r.item === 21546).daysToSell)
    assert.ok(!batchLimits.sameEffect)
    assert.equal(batchLimits.recordedSoldUnits7d, 252)
    assert.match(batchLimits.saleTime, lang === 'en' ? /own share/ : /个人份额/)
    assert.ok(batchLimits.houseDemand && batchLimits.twoDays)
    if (lang === 'en') console.log('Synthetic batch limits', JSON.stringify(batchLimits))
    assert.equal(p.rows.flatMap(r => r.materials ?? []).filter(r => r.item === 279982).length, 1)
    for (const field of ['spendCopper', 'profitLow', 'profitUsual', 'profitCurrent'])
      assert.equal(p[field], p.rows.reduce((n, r) => n + r[field], 0))
    assert.ok(p.rows.every(r => r.profitLow >= 0))
    assert.equal(p.netPerDay, Math.round(p.rows.reduce((sum, r) => sum + r.profitUsual / Math.max(1, r.daysToSell), 0)))
    for (const r of p.rows) assert.equal(r.lostDeposits === 0, r.daysToSell <= 1 || r.depositCopper === 0)
    assert.equal(g.crossHouse, Math.round(crossHouse[0].profitTotal / crossHouse[0].daysToSell))
    assert.equal(g.total, g.crafts + g.crossHouse + g.slowLots + (g.resale ?? 0))
    assert.equal(p.spendCopper + p.depositCopper + p.reserveCopper + remainingCopper, 3200000)
    if (lang === 'en') console.log('Synthetic combined batch', JSON.stringify(p))
  }
})

test('a reset and a craft spike are one-unit bets, with the oldest daily low and lost deposits charged', () => {
  const {input, quote, markets} = batchInput({goods: [{item: 250067, cost: 1780, quotes: {}, sell: 20}]})
  const h = quote(250067, 'faction', 5300, 1600, 2000, 40, 56)
  const at = markets[0].observedAt
  h.hourly = [[at - 3600000, 1750, 1750, 1750, 630, 30, 0], [at, 5300, 5300, 5300, 56, 15, 574]]
  h.left = [614, day * 1000, 25]
  quote(7067, 'neutral', 20000, 19000, 19500, 10, 64)
  quote(7067, 'faction', 29000, 18200, 21000, 60, 54)
  for (const lang of ['en', 'zh']) {
    const {combinedPlan: p, goldPerDay: g, remainingCopper} = readBatch(input, lang)
    assert.equal(p.rows.length, 0)
    assert.equal(g.total, 0)
    assert.equal(remainingCopper, 3200000)
    assert.deepEqual(p.bets.map(r => r.item).sort((a,b) => a-b), [7067, 250067])
    assert.ok(p.bets.every(r => r.units === 1 && r.profitLow < 0 && r.profitCurrent > 0 && r.recheck && r.kind === 'bet'))
    const dish = p.bets.find(r => r.item === 250067)
    assert.equal(dish.low, 1600)
    assert.equal(dish.usualLeftPerDay, 40)
    assert.equal(dish.stockDrop, 574)
    assert.equal(dish.lostDeposits, 0)
    assert.equal(dish.profitLow, 1520 - 1780 - dish.lostDeposits)
    assert.equal(dish.profitUsual, 1900 - 1780 - dish.lostDeposits)
    assert.match(p.rules, lang === 'en' ? /cancel/i : /撤单/)
  }
})

test('a covered gap survives a thin usual margin, but a deposit can turn it into a bet', () => {
  const {input, quote, snapshot} = batchInput()
  quote(7067, 'neutral', 18000, 17000, 18000, 40, 80)
  quote(7067, 'faction', 28000, 19000, 20000, 16, 20)
  const read = () => readBatch(input).combinedPlan
  const [row] = read().rows
  assert.ok(row.gap && row.recheck && row.profitLow >= 0 && row.profitCurrent > row.profitUsual)
  snapshot.auctionItems.vendor[7067][0] = 200
  assert.equal(read().rows.length, 0)
  assert.ok(read().bets[0].profitLow < 0)
})

test('engineering uses neutral raw inputs through the intermediate, and never spends their depth twice', () => {
  const {input, quote, live, markets} = batchInput({goods: [
    {item: 18631, mat: 7067, cost: 30000, quotes: {}}, {item: 21277, mat: 18631, cost: 90000, quotes: {}}]})
  live.characters.fixture.recipes.Engineering.data.recipes[0].mats = [[7067, 2], [900001, 1]]
  markets[0].current[900001] = [20300, 20300, 20300, 100, 8]
  quote(7067, 'neutral', 19600, 19000, 19500, 30, 16)
  quote(18631, 'faction', 90000, 83000, 85000)
  quote(21277, 'faction', 152000, 148000, 150000)
  for (const item of [18631, 21277]) {
    const r = callTool('craft_plan', {item, focus: 'cost'}, input, now).structuredContent
    assert.equal(r.reagentCostCopper, 59500)
    assert.equal(r.shoppingList.items.find(r => r.item === 7067).house, 'neutral')
    assert.equal(r.shoppingList.items.find(r => r.item === 900001).house, 'faction')
  }
  const p = readBatch(input).combinedPlan
  assert.ok(p.rows.some(r => r.item === 21277))
  assert.ok(p.rows.flatMap(r => r.materials).filter(r => r.item === 7067 && r.house === 'neutral')
    .reduce((n, r) => n + r.quantity, 0) <= 4)
  assert.ok(!p.rows.some(r => r.item === 7067))
})

test('the resale ledger also excludes losing orders and counts each funded route once', () => {
  const f = book()
  const lows = f.live.priceHistory.fixture.faction
  lows[600001].unshift([today - 14, 500, 900, 80])
  const body = readBatch(f)
  assert.equal(body.resale.funded, 19)
  assert.equal(body.combinedPlan.funded, 39)
  assert.equal(body.combinedPlan.rows.length + body.combinedPlan.otherLots.length, 39)
  assert.match(body.batchLimits.saleTime, /own share/)
  assert.deepEqual(body.combinedPlan.otherColumns, ['item', 'sellHouse', 'units', 'daysToSell'])
  assert.ok(body.combinedPlan.otherLots.every(([item, house, units, days]) => item && houses.includes(house) && units > 0 && days > 0))
  assert.ok(body.combinedPlan.rows.filter(r => r.kind === 'resale').every(r => r.daysToSell === body.resale.rows[0][10]))
  assert.equal(body.combinedPlan.rows.some(r => r.item === 600001), false)
  assert.equal(body.goldPerDay.resale, Math.round(19 * body.resale.rows[0][9] / Math.max(1, body.resale.rows[0][10])))
  const next = callTool('vendor_flips', {offset: 2}, f, now)
  assert.deepEqual(next.structuredContent.combinedPlan, body.combinedPlan)
  assert.ok(size(next) <= 48 * 1024)
})

test('full demand cannot override existing stock, source disagreement, missing fees or a short removal interval', () => {
  const make = () => {
    const f = batchInput()
    f.quote(7067, 'neutral', 18000, 17000, 18000, 40, 80)
    f.quote(7067, 'faction', 28000, 19000, 20000, 40, 44)
    return f
  }
  for (const change of [
    f => { f.live.characters.fixture.sections.auctions.data.houses.faction.items.push({item: 7067, quantity: 20, buyout: 560000}) },
    f => { f.markets[1].selection = 'assumed' },
    f => { delete f.snapshot.auctionItems.vendor[7067] },
    f => { f.markets[0].history[7067].lows.length = 12 },
    f => { const h = f.markets[0].history[7067]; delete h.usualLeft; h.left = [580, 3600000, 2] },
  ]) {
    const f = make()
    change(f)
    assert.equal(readBatch(f.input).combinedPlan.rows.length, 0)
  }
})

test('a short reset without normal turnover cannot create a covered craft order', () => {
  const f = batchInput({goods: [{item: 250067, cost: 900, quotes: {}}]})
  const h = f.quote(250067, 'faction', 5300, 1600, 2000, 40, 56)
  const at = f.markets[0].observedAt
  h.hourly = [[at - 3600000, 1750, 1750, 1750, 630, 30, 0], [at, 5300, 5300, 5300, 56, 15, 574]]
  h.left = [574, 3600000, 2]
  delete h.usualLeft
  const {combinedPlan, goldPerDay} = readBatch(f.input)
  assert.equal(combinedPlan.rows.length, 0)
  assert.equal(goldPerDay.crafts, 0)
})

test('a station built from raw materials shares depth with the dish and lists the actual houses', () => {
  const f = batchInput({goods: [{item: 250071, profession: 'Cooking', requires: [[0, 'Iron Oven']],
    mat: 10284, cost: 100, quotes: {}}]})
  const [a, b] = f.markets
  a.current[10284] = [100, 100, 100, 80, 5]
  a.current[159] = [50, 50, 50, 28, 5]
  b.current[3713] = [30, 30, 30, 24, 5]
  f.quote(250071, 'neutral', 3000, 2700, 2800, 80)
  const [row] = readBatch(f.input).combinedPlan.rows
  assert.equal(row.units, 10)
  assert.equal(row.materials.filter(r => r.item === 10284).reduce((n,r) => n + r.quantity, 0), 20)
  assert.equal(row.materials.find(r => r.item === 3713).house, 'neutral')
  assert.equal(row.spendCopper, 2370)
})

test('a cheaper house with insufficient depth for one recipe does not hide a complete cart', () => {
  const f = batchInput({goods: [{item: 18631, mat: 7067, cost: 30000, quotes: {}}]})
  f.live.characters.fixture.recipes.Engineering.data.recipes[0].mats = [[7067, 2]]
  f.quote(7067, 'neutral', 19600, 19000, 19500, 30, 4)
  f.quote(18631, 'faction', 90000, 83000, 85000)
  const r = callTool('craft_plan', {item: 18631, focus: 'cost'}, f.input, now).structuredContent
  assert.equal(r.reagentCostCopper, 60000)
  assert.equal(r.shoppingList.items[0].house, 'faction')
})

test('both professions share cash with flips and keep the unsold loss separate from a covered price', () => {
  const {input, quote} = batchInput({goods: [
    {item: 250081, profession: 'Cooking', cost: 640, quotes: {}},
    {item: 18631, profession: 'Engineering', cost: 2000, quotes: {}}]})
  quote(250081, 'faction', 1020, 700, 900)
  quote(18631, 'neutral', 4200, 3500, 3900)
  quote(21546, 'faction', 4600, 4400, 4500, 60, 80)
  quote(21546, 'neutral', 8200, 5500, 6800, 40, 20)
  const {combinedPlan: p, remainingCopper} = readBatch(input)
  assert.deepEqual(p.rows.map(r => r.profession ?? r.kind).sort(), ['Cooking', 'Engineering', 'flip'])
  assert.equal(p.spendCopper + p.depositCopper + p.reserveCopper + remainingCopper, 3200000)
  const plan = callTool('craft_plan', {}, input, now).structuredContent.sellRecommendations.capitalPlan
  assert.ok(plan.rows.every(r => r.lossAtRiskCopper >= r.cashNeededCopper))
  assert.equal(plan.worstCaseLossCopper, plan.rows.reduce((s, r) => s + r.lossAtRiskCopper, 0))
})

test('a craft spike tolerates one missing daily low but still requires 13 completed days', () => {
  const f = batchInput({goods: [{item: 250067, cost: 900, quotes: {}}]})
  const h = f.quote(250067, 'faction', 5300, 1600, 2000, 40, 56)
  h.lows.pop()
  const [row] = readBatch(f.input).combinedPlan.rows
  assert.deepEqual([row?.priceDays, row?.low, row?.units], [13, 1600, 6])
  h.lows.pop()
  const {combinedPlan, goldPerDay} = readBatch(f.input)
  assert.equal(combinedPlan.funded, 0)
  assert.equal(goldPerDay.crafts, 0)
})

test('the cash-flow check counts recorded UTC days once, including spending and quiet days', () => {
  const f = slowBook()
  const total = slowRead(f).body.goldPerDay.total
  const days = [{day: today - 30, kinds: {Invoices: 999999}},
    {day: today - 4, kinds: {Invoices: 310010, Posting: -10, Looting: 7000}},
    {day: today - 3, kinds: {Invoices: total + 5, Posting: -5}},
    {day: today - 2, kinds: {Invoices: -290000}}, {day: today - 1, kinds: {Questing: 999999}},
    {day: today, kinds: {Invoices: 300001, Posting: -1}}]
  f.live.characters.fixture.sections.ledgerDays = {eventTime: now - 1, data: {from: (today - 30) * day, recorded: true, days}}
  for (const lang of ['en', 'zh']) {
    const {auctionCashFlow: flow, goldPerDay, followUp} = slowRead(f, lang).body
    assert.equal(goldPerDay.total, total)
    assert.equal(flow.recordedDays, 5)
    assert.equal(flow.daysAboveBatch, 2)
    assert.equal(flow.daysAbove30Gold, 1)
    assert.equal(flow.netCopper, 320000 + total)
    assert.match(flow.say, lang === 'en' ? /cash flow.*not profit/i : /现金流.*不是利润/)
    assert.match(flow.say, lang === 'en' ? /own use.*another day/i : /自用.*另一天/)
    assert.match(flow.say, lang === 'en' ? /never extrapolate/i : /不能外推/)
    assert.match(followUp.how, /auctionCashFlow/)
    assert.ok(Buffer.byteLength(followUp.how) < 500)
    if (lang === 'en') console.log('Synthetic cash flow', JSON.stringify(flow))
  }
  f.snapshot.characters[0].context = {saved_at: {ledger: new Date(now * 1000).toISOString()}, ledger: {entries: [
    {t: now - 31 * day, kind: 'Invoices', gold_copper: 500000},
    {t: now - 20, kind: 'Invoices', gold_copper: 350000},
    {t: now - 10, kind: 'Posting', gold_copper: -60000},
    {t: now + 10, kind: 'Posting', gold_copper: -100000}]}}
  const {auctionCashFlow: helper} = slowRead(f).body
  assert.deepEqual([helper.netCopper, helper.recordedDays, helper.daysAbove30Gold], [290000, 1, 0])
  f.snapshot.characters[0].context.ledger.unreadable_archives = 1
  assert.equal(slowRead(f).body.auctionCashFlow.recordedDays, 5)
})

test('unknown cash flow carries ledger steps and an unknown batch has no comparison count', () => {
  const input = slowBook()
  const {auctionCashFlow: flow, playerSteps} = slowRead(input).body
  assert.equal(flow.netCopper, null)
  assert.ok(flow.why && playerSteps.procedures.some(p => p.id === 'ledger'))
  const f = fixture({goods: [], cash: null, publicData: false})
  f.live.characters.fixture.sections.ledgerDays = {eventTime: now - 1, data: {from: now - day, recorded: true,
    days: [{day: today, kinds: {Posting: -20}}]}}
  const body = callTool('vendor_flips', {}, assembleState(f.snapshot, f.live), now).structuredContent
  assert.equal(body.goldPerDay.total, null)
  assert.equal(body.auctionCashFlow.netCopper, -20)
  assert.equal(body.auctionCashFlow.daysAboveBatch, null)
  assert.ok(body.auctionCashFlow.why)
})

test('batch limits distinguish active share, short supply of gold and covered house demand', () => {
  const run = (cash, full) => {
    const f = batchInput({cash})
    f.quote(610001, 'faction', 1000, 900, 950, 60, 640)
    const series = f.quote(610001, 'neutral', 2400, 1900, 2100, 240, 160)
    if (!full) series.lows = series.lows.slice(-6)
    return readBatch(f.input)
  }
  const small = run(4000000, false)
  assert.ok(small.combinedPlan.funded)
  assert.match(small.batchLimits.ownShare, /10%/)
  assert.equal(small.combinedPlan.rows[0].daysToSell, 2)
  assert.ok(!small.batchLimits.budget)
  const covered = run(4000000, true)
  assert.ok(covered.combinedPlan.rows[0].units > small.combinedPlan.rows[0].units)
  assert.ok(!covered.batchLimits.ownShare && !covered.batchLimits.twoDays)
  assert.match(covered.batchLimits.houseDemand, /house/)
  const limited = run(80000, true)
  assert.match(limited.batchLimits.budget, /budget/i)
  assert.ok(!limited.batchLimits.houseDemand)
})

test('one dish per effect is reported only when it actually excludes another dish', () => {
  const goods = [20452, 250071].map(item => ({item, cost: 200, profession: 'Cooking', quotes: {}, sell: 1}))
  const f = batchInput({goods})
  for (const {item} of goods) f.quote(item, 'faction', 1000, 800, 900, 100, 100).lows = []
  for (const lang of ['en', 'zh']) {
    const body = readBatch(f.input, lang)
    assert.match(body.batchLimits.sameEffect, lang === 'en' ? /one dish/i : /一道/)
    assert.ok(!body.batchLimits.budget)
  }
})

test('even an oversized plan can page every sale time without changing any scenario total', () => {
  const f = fixture({goods: [], publicData: false, cash: 8000000})
  for (let i = 0; i < 360; i++) {
    const item = 710000 + i
    f.snapshot.auctionItems.vendor[item] = [1, null, 0]
    f.live.characters.fixture.sections.ahScan.data.items.push([item, 600, 3, 40, 1000, [[600, 3], [920, 37]]])
    f.live.priceHistory.fixture.faction[item] = week(undefined, 400).map(([d, p, u]) => [d, p, p, u])
  }
  const input = assembleState(f.snapshot, f.live)
  const seen = new Set()
  let offset = 0, totals
  do {
    const result = callTool('vendor_flips', {lang: 'en', offset}, input, now)
    assert.ok(size(result) <= 48 * 1024)
    const p = result.structuredContent.combinedPlan
    assert.equal(p.funded, 360)
    const amounts = [p.profitLow, p.profitUsual, p.profitCurrent, p.netPerDay]
    if (totals) assert.deepEqual(amounts, totals)
    totals = amounts
    for (const [item, , , days] of p.otherLots) {
      assert.ok(days > 0 && !seen.has(item))
      seen.add(item)
    }
    assert.ok(!p.nextLotsOffset || p.nextLotsOffset > offset)
    offset = p.nextLotsOffset
  } while (offset)
  assert.equal(seen.size, 360)
})

test('a partially affordable resale names the budget only when it cuts the order', () => {
  const run = cash => {
    const limits = new Set()
    const batch = {trade: () => null, fund() {}, limit: key => limits.add(key)}
    const {row} = screen({cash, batch})
    return [row.units, limits.has('budget')]
  }
  assert.deepEqual(run(1210), [2, true])
  assert.deepEqual(run(1815), [3, false])
})

test('a cross-house order shrinks to protect the low and its daily total follows the funded size', () => {
  const run = cash => {
    const {input, snapshot, quote} = batchInput({cash})
    quote(610002, 'faction', 1000, 900, 950, 60, 640)
    quote(610002, 'neutral', 2400, 1300, 2100, 80, 60)
    snapshot.auctionItems.vendor[610002][0] = 50
    return readBatch(input)
  }
  // Four per day, 105 margin at the low and 150 per expiry. Ten units
  // lose 1200 against 1050, nine lose 900 against 945.
  for (const [cash, units, loss] of [[4000000, 9, 900], [120000, 6, 300], [60000, 3, 0]]) {
    const {combinedPlan: p, crossHouse: [flip], goldPerDay} = run(cash)
    const [row] = p.rows
    assert.deepEqual([row.units, row.lostDeposits, row.daysToSell, row.profitLow], [units, loss, units / 4, 105 * units - loss])
    assert.equal(flip.lostDeposits, loss)
    assert.equal(flip.profitTotal, 785 * units - loss)
    assert.equal(flip.profitPerDayCopper, goldPerDay.crossHouse)
    assert.equal(goldPerDay.crossHouse, Math.round(flip.profitTotal / Math.max(1, row.daysToSell)))
    assert.equal(p.netPerDay, Math.round(row.profitUsual / Math.max(1, row.daysToSell)))
  }
})
