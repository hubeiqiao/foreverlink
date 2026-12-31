import assert from 'node:assert/strict'
import test from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {summarizeAuctions} from '../server/public-auctions.mjs'
import {day, epoch as now, fixture, lot} from './sim/engine.mjs'

const cloth = 14047, shard = 14344, today = Math.floor(now / day)
const levels = [[401, 110], [402, 1], [500, 240], [501, 13], [502, 37]]
const bytes = value => Buffer.byteLength(JSON.stringify(value))
function series(market, item, {stock = 7317, low = 401, usual = 550, flow = 16000, mode = 'dip'} = {}) {
  const hourly = Array.from({length: 168}, (_, i) => {
    const min = mode === 'slide' ? low + Math.min(15, 167 - i) * 8 : i === 167 || mode === 'stable' ? low : 500
    const units = mode === 'flood' && i === 167 ? 2 * stock : stock
    return [market.observedAt - (167 - i) * 3600000, min, usual, usual + 20, units, 443, Math.floor(flow / 24), true]
  })
  market.current[item] = hourly.at(-1).slice(1)
  market.history[item] = {hourly, left: [flow, day * 1000, 25], usualLeft: flow,
    lows: Array.from({length: 7}, (_, i) => [today - 7 + i, mode === 'stable' ? low : 500]),
    daily: Array.from({length: 7}, (_, i) => [today - 7 + i, usual, stock])}
}
function book(mode = 'dip', {cash = 4000000, flow, cap = 8000, depth = levels, ...extra} = {}) {
  const f = fixture({goods: [], cash, ...extra})
  const market = f.markets[0]
  series(market, cloth, {mode, flow, low: mode === 'stable' ? 500 : depth[0][0]})
  f.live.characters.fixture.sections.ahScan.data.items.push(mode === 'stable' ? lot(cloth, 500, 7317)
    : [cloth, ...depth[0], 7317, 550, depth])
  f.snapshot.auctionItems.vendor[cloth] = [10, null, 0]
  return {...assembleState(f.snapshot, f.live), auctionMarkets: f.markets,
    referencePrices: {region: 'US', doc: {updatedAt: new Date(now * 1000).toISOString(), items: {[cloth]: [500, 500, 500, 0.3, cap]}}}}
}
function read(input, lang = 'en') {
  const result = callTool('vendor_flips', {lang}, input, now)
  const b = result.structuredContent
  if (b.resale?.funded >= 30) console.log(lang, 'crowded flip response bytes', bytes(result), 'daily bytes', bytes(b.goldPerDay))
  assert.ok(bytes(result) < 48 * 1024 && bytes(b.goldPerDay) < 700 && Buffer.byteLength(b.followUp.how) < 500)
  assert.deepEqual(JSON.parse(result.content[0].text), b)
  return b
}

test('hourly backtest buys the isolated dip at observed prices and reports a losing weekly low', () => {
  const b = read(book())
  console.log('Synthetic dip', JSON.stringify({rows: b.resale.rows, rejected: b.resale.rejectedCounts, bulk: b.resale.bulk}))
  const order = b.combinedPlan.rows[0]
  assert.equal(order?.units, 111)
  assert.equal(order.spendCopper, 44512)
  assert.equal(order.depositCopper, 666)
  assert.equal(b.resale.rows[0][6], 499)
  assert.equal(b.resale.rows[0][9], 8213)
  assert.equal(b.resale.bulk[0].weekLow, 401)
  assert.equal(b.resale.bulk[0].profitAtWeekLow, -2221)
  assert.equal(b.remainingCopper, 4000000 - 45178)
  assert.equal(b.goldPerDay.resale, 8213)
  const lower = book()
  lower.auctionMarkets[0].history[cloth].lows[1][1] = 400
  assert.equal(read(lower).resale.funded, 0, 'a prior low below cost rules out the order')
})
test('stable prices, an hourly slide and a supply flood do not fund bulk orders', () => {
  for (const [mode, code] of [['stable', 'no_margin'], ['slide', 'slide'], ['flood', 'supply_flood']]) {
    const b = read(book(mode))
    assert.equal(b.resale.funded, 0)
    assert.equal(b.resale.rejectedCounts[code], 1, mode)
  }
})
test('a short book cannot invent a next price, count a region as a house or overrun the queue', () => {
  const dip = options => read(book('dip', options)).resale
  assert.equal(dip({depth: [[401, 110]]}).funded, 0)
  assert.equal(dip({flow: 0}).funded, 0)
  assert.equal(dip({flow: 2000}).funded, 0)
  assert.equal(dip({cap: 1000}).funded, 0)
  const b = dip({cash: 400000})
  assert.equal(b.rows[0]?.[4], 49)
  assert.equal(b.bulk[0].cheaperAhead, 62)
  assert.equal(b.bulk[0].dailySales, 8000)
  assert.equal(dip({flow: 4000}).bulk[0].dailySales, 2000)
  assert.equal(dip({open: [{item: cloth, house: 'faction', quantity: 2400, buyout: 1200000}]}).funded, 0)
  assert.equal(dip({results: [{status: 'expired', item: cloth, house: 'faction', at: now - 60, quantity: 50}]}).funded, 0)
})
test('a public snapshot keeps only observed buyout levels and never uses an assumed house', async () => {
  const rows = [...levels, [510, 30], [0, 6500], [401, 2]].flatMap(([p, n], i) => [i + 1, cloth, n, p, 0])
  const saved = await summarizeAuctions([[], rows], [], [], 'fixture')
  assert.deepEqual(saved.depth?.get(cloth), [[401, 112], ...levels.slice(1)])
  const f = book(), market = f.auctionMarkets[0]
  f.live.characters.fixture.sections.ahScan.data.items = []
  assert.equal(read(f).resale.noDepthByCause.public_only, 1)
  market.depth = Object.fromEntries(saved.depth)
  assert.equal(read(f).resale.rows[0]?.[4], 113)
  market.selection = 'assumed'
  assert.equal(read(f).resale.funded, 0)
})
test('a newer quick summary can confirm older real levels but cannot supply units itself', () => {
  const f = book(), scan = f.live.characters.fixture.sections.ahScan.data
  f.snapshot.characters[0].savedRecipes = {ahScan: {at: now - 1200, prices: {[cloth]: scan.items[0].slice(1)}}}
  scan.items = [[cloth, 401, 0, 7317, 401, []]]
  scan.at = now - 30
  assert.equal(read(f).resale.rows[0]?.[4], 111)
  f.snapshot.characters[0].savedRecipes.ahScan.at = now - 10800
  assert.equal(read(f).resale.funded, 0)
})

function blues() {
  const f = fixture({goods: []}), s = f.live.characters.fixture.sections
  s.player.data.class = 'MAGE'
  s.skills = {eventTime: now - 60, data: {skills: [{skillLine: 333, rank: 175}]}}
  const m = f.markets[0]
  series(m, shard, {stock: 80, low: 900, usual: 1000, flow: 40, mode: 'stable'})
  m.current[shard][1] = 1100
  m.history[shard].lows[3][1] = 700
  const db = {gear: {items: {}}}
  for (const [i, price, quality, level, cls] of [[1, 800, 3, 51, 4], [2, 850, 3, 60, 2], [3, 870, 3, 55, 4],
    [4, 750, 2, 55, 4], [5, 750, 3, 50, 2], [6, 750, 3, 60, 7], [7, 750, 3, 55, 4], [8, 960, 3, 55, 2]]) {
    const id = 700000 + i
    db.gear.items[id] = ['Gear ' + i, quality, 62, level, cls, 1, 'Head']
    f.snapshot.auctionItems.vendor[id] = [i === 7 ? 1100 : 10, null, 2]
    s.ahScan.data.items.push(lot(id, price, 1))
    m.current[id] = [price, price, price, 1, 1, 0, false]
  }
  return {...assembleState(f.snapshot, f.live, db), auctionMarkets: f.markets}
}
test('the shard cap is shared across blues, excludes greens, wrong levels, classes and vendor flips', () => {
  const f = blues()
  for (const lang of ['en', 'zh']) {
    const b = read(f, lang), d = b.disenchant
    assert.equal(d?.enchanter.class, 'mage')
    assert.equal(d.enchanter.level, 60)
    assert.equal(d.shard, shard)
    assert.equal(d.sellAt, 1000)
    assert.equal(d.weekLow, 700)
    assert.equal(d.shardCap, 2)
    assert.deepEqual(d.rows.map(r => r.item), [700001, 700002])
    assert.equal(d.rows[0].profitTotal, d.breakEven - 800)
    assert.ok(d.rows[0].profitAtWeekLow < 0)
    assert.equal(d.rejectedCounts.vendor_flip, 1)
    assert.equal(d.rejectedCounts.shard_cap, 1)
    assert.ok(b.buyAndVendor.items.some(r => r.item === 700007))
    assert.match(d.note, /279985/)
  }
  delete f.live.characters.fixture.sections.skills
  assert.equal(read(f).disenchant, undefined)
})
test('unprofitable blues have a break-even and nearest asks, missing facts never imply a blue', async () => {
  const f = blues()
  const market = f.auctionMarkets[0]
  market.current[shard][1] = 800
  market.current[shard][0] = 700
  const d = read(f).disenchant
  assert.equal(d?.rows.length, 0)
  assert.equal(d.sellAt, 800)
  assert.equal(d.nearest[0].item, 700001)
  assert.equal(d.breakEven, Math.floor(760 * 0.995))
  delete f.db.gear.items[700001]
  assert.equal(read(f).disenchant.nearest[0].item, 700002)
  const base = callTool('vendor_flips', {}, f, now)
  let requested
  await withPublicMarket(base, 'vendor_flips', {}, f, null, async args => {requested = args.items; return f.auctionMarkets}, now * 1000)
  assert.ok(requested.includes(shard))
  delete market.history[shard]
  const missing = read(f)
  assert.ok(missing.disenchant.why && missing.playerSteps)
  assert.equal(missing.disenchant.rows.length, 0)
})

test('a fresh public book can confirm a newer quick scan but never a changed low or stale book', () => {
  const f = book(), m = f.auctionMarkets[0], scan = f.live.characters.fixture.sections.ahScan.data
  m.depth = {[cloth]: levels}
  scan.at = now - 30
  scan.items = [[cloth, 401, 0, 7317, 401, []]]
  assert.equal(read(f).resale.rows[0]?.[4], 111)
  scan.items[0][1] = 300
  assert.equal(read(f).resale.funded, 0)
  scan.items[0][1] = 401
  m.observedAt = (now - 10800) * 1000
  assert.equal(read(f).resale.funded, 0)
})

test('the weekly low, realized deposit loss and typical removal rate are independent of the latest hour', () => {
  const f = book(), m = f.auctionMarkets[0]
  m.history[cloth].hourly[70][1] = 450
  m.history[cloth].usualLeft = 8000
  m.history[cloth].left[0] = 30000
  const b = read(f)
  const [detail] = b.resale.bulk
  assert.equal(detail.dailySales, 4000)
  assert.equal(detail.weekLow, 401)
  const loss = b.combinedPlan.rows[0].lostDeposits
  assert.equal(loss, 0)
  assert.equal(detail.profitAtWeekLow, 381 * 111 - 44512 - loss)
  assert.equal(b.resale.rows[0][9], 8213 - loss)
  m.history[cloth].daily.forEach(r => {r[1] = 410})
  assert.equal(read(f).resale.funded, 0)
})

test('an enchanter never gets a regional-only shard budget and open shards consume the allowance', () => {
  const f = blues()
  f.live.characters.fixture.sections.auctions.data.houses.faction.items.push({item: shard, quantity: 1, buyout: 900})
  assert.equal(read(f).disenchant.rows.length, 1)
  const h = f.auctionMarkets[0].history[shard]
  delete h.usualLeft
  h.left = [500, 3600000, 2]
  f.referencePrices = {region: 'US', doc: {updatedAt: new Date(now * 1000).toISOString(), items: {[shard]: [950, 950, 950, 0.2, 400]}}}
  const result = read(f)
  assert.ok(result.playerSteps && result.disenchant.why)
  assert.equal(result.disenchant.rows.length, 0)
  assert.ok(result.disenchant.nearest.length)
  assert.equal(result.disenchant.shardCap, 0)
})

test('a crowded bilingual flip page retains the weekly downside, shard screen and one cash ledger', () => {
  const f = blues(), m = f.auctionMarkets[0]
  m.depth = {}
  for (let i = 0; i < 120; i++) {
    const item = 800000 + i
    f.snapshot.auctionItems.vendor[item] = [i < 35 ? 10 : 1000, null, 0]
    f.snapshot.auctionItems.itemNames[item] = 'Synthetic commodity ' + i
    if (i < 35) {
      series(m, item)
      m.depth[item] = levels
    } else m.current[item] = [700, 700, 700, 1, 1, 0, false]
  }
  for (const lang of ['en', 'zh']) {
    const b = read(f, lang)
    assert.equal(b.resale.bulk?.length, 10)
    assert.equal(b.disenchant?.rows.length, 2)
    assert.equal(b.combinedPlan.otherReservedCopper, b.disenchant.spendCopper)
    assert.equal(b.remainingCopper + b.combinedPlan.spendCopper + b.combinedPlan.depositCopper + b.disenchant.spendCopper, 2500000)
  }
})

test('stacked materials qualify in the general feed while single-unit gear stays outside bulk resale', () => {
  const f = book()
  f.auctionMarkets[0].current[cloth][6] = false
  assert.equal(read(f).resale.rows[0]?.[4], 111)
  f.auctionMarkets[0].current[cloth][4] = 7317
  assert.equal(read(f).resale.bulk, undefined)
  f.auctionMarkets[0].current[cloth][4] = 443
  f.db = {gear: {items: {[cloth]: ['Synthetic gear', 3, 60, 55, 4, 1, 'Head']}}}
  assert.equal(read(f).resale.bulk, undefined)
})

test('a shard quote without a week gives only a provisional watch price and rescan steps', () => {
  const f = blues()
  delete f.auctionMarkets[0].history[shard]
  const b = read(f), d = b.disenchant
  assert.ok(b.playerSteps && d.why)
  assert.equal(d.rows.length, 0)
  assert.equal(d.breakEven, Math.floor(1045 * 0.995))
  assert.equal(d.nearest[0].item, 700001)
  assert.equal(d.rejectedCounts.no_shard_week, 4)
})

test('the regional ceiling limits house demand, is credited and never becomes a measured rate', () => {
  const f = book('dip', {flow: 24000, cap: 5100})
  const b = read(f)
  assert.equal(b.resale.bulk[0].dailySales, 5100)
  assert.equal(b.resale.bulk[0].basis, 'region_cap')
  assert.equal(b.regionReference.region, 'US')
  f.auctionMarkets[0].history[cloth].left[0] = 0
  assert.equal(read(f).resale.funded, 0)
})

test('a current dip stays in the weekly downside separately from the historical funding floor', () => {
  const f = book(), h = f.auctionMarkets[0].history[cloth]
  h.hourly = h.hourly.slice(-4)
  const b = read(f)
  assert.equal(b.combinedPlan.rows[0].low, 500)
  assert.ok(b.combinedPlan.profitLow > 0)
  assert.equal(b.resale.bulk[0].weekLow, 401)
  assert.equal(b.resale.bulk[0].profitAtWeekLow, -2221)
})

test('a shard screen without a catalog names the missing facts and never guesses from a cheap ask', () => {
  const f = blues()
  delete f.db.gear
  const b = read(f)
  assert.equal(b.disenchant.rows.length, 0)
  assert.ok(b.disenchant.rejectedCounts.missing_gear_facts)
  assert.ok(b.disenchant.why && b.playerSteps.procedures.some(p => p.id === 'gear_library'))
})

test('cheaper units ahead delay bulk sales and charge only stock left at each expiry', () => {
  const f = book('dip', {cash: 400000})
  const m = f.auctionMarkets[0]
  series(m, cloth, {stock: 1200, flow: 1000})
  m.depth = {[cloth]: levels}
  const b = read(f)
  const [order] = b.combinedPlan.rows
  const [detail] = b.resale.bulk
  // 50 per day. At the first expiry all 49 remain behind the queue of
  // 62. At the next, 38 have sold and the last 11 must be relisted.
  assert.deepEqual([order.units, detail.cheaperAhead, order.daysToSell], [49, 62, 2.22])
  assert.equal(order.lostDeposits, (49 + 11) * 6)
  assert.equal(detail.lostDeposits, order.lostDeposits)
  assert.equal(b.goldPerDay.resale, Math.round((49 * (475 - 401) - 360) / 2.22))
  assert.equal(b.combinedPlan.netPerDay, Math.round(order.profitUsual / 2.22))
  m.history[cloth].left[0] = 700
  assert.equal(read(f).resale.funded, 0, 'the queue and purchase together exceed three days')
})
