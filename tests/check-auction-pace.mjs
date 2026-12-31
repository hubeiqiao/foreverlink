import assert from 'node:assert/strict'
import test from 'node:test'
import {bestSize, lotTiming} from '../server/auction-batch.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {day, epoch as now, fixture} from './sim/engine.mjs'

const today = Math.floor(now / day)
function plan(goods, options = {}) {
  const f = fixture({cash: 20000000, goods, ...options})
  const market = f.markets[1]
  for (const {item, low = 1600, usual = 2000} of goods) {
    const h = market.history[item]
    h.daily = Array.from({length: 14}, (_, i) => [today - 14 + i, usual, market.current[item][3]])
    h.lows = h.daily.map(([d], i) => [d, i ? usual : low])
    h.usualLeft = h.left[0]
  }
  f.live.characters.fixture.sections.legacy = {eventTime: now - 60, source: 'synthetic',
    data: {trees: [{id: 1187, nodes: [{id: 110289, rank: 5}]}]}}
  const input = {...assembleState(f.snapshot, f.live), auctionMarkets: f.markets}
  return callTool('vendor_flips', {lang: 'en'}, input, now).structuredContent
}
const product = (item, sell, left, units, listings, depth = 1200, profession = 'Engineering') =>
  ({item, sell, cost: 800, depth, profession, quotes: {neutral: {price: 2000, left, units, listings}}})

test('synthetic neutral craft replay', () => {
  const {combinedPlan: p} = plan([
    product(6533, 62, 297.6, 98, 6, 492),
    product(13931, 12, 352, 162, 7, 1200, 'Cooking'),
    product(13932, 12, 238, 108, 7, 1200, 'Cooking'),
    product(250081, 10, 128, 63, 3, 192),
  ], {held: [[6533, 20]]})
  const replay = p.rows.map(({item, units, depositCopper, daysToSell, lostDeposits, profitLow, profitUsual}) =>
    [item, units, depositCopper, daysToSell, lostDeposits, profitLow, profitUsual]).sort((a, b) => a[0] - b[0])
  console.log('Neutral replay', JSON.stringify(replay))
  assert.deepEqual(replay, [
    [6533, 24, 4464, 1.62, 1860, 11580, 19740],
    [13931, 51, 1836, 2.9, 1800, 40360, 57700],
    [13932, 34, 1260, 2.86, 1224, 26616, 38176],
    [250081, 19, 570, 2.97, 600, 10040, 16500],
  ])
  for (const r of p.rows) assert.ok(r.daysToSell <= 3 && r.profitLow >= 0)
})

test('a funded order forfeits deposits exactly when stock remains after a day', () => {
  const rows = []
  for (let k = 0; k < 12; k++) {
    const goods = Array.from({length: 8}, (_, i) => product(800000 + i, 1 + k * 3, 20 * (i + 1) + k, 10 + i, 6, 4 * (k + 1)))
    rows.push(...plan(goods).combinedPlan.rows)
  }
  const bad = rows.filter(r => (r.lostDeposits === 0) !== (r.daysToSell <= 1 || r.depositCopper === 0))
  assert.equal(bad.length, 0, JSON.stringify(bad[0]))
  assert.ok(rows.length === 96 && rows.some(r => r.daysToSell > 2) && rows.some(r => r.daysToSell <= 1))
})

test('a smaller order can beat both a profitable full cart and a cart that loses at the low', () => {
  // Four sales per day, 600 copper per expiry. Units 5–8 earn 300 each
  // at the usual price, units 9–12 each lose 300 more than they earn.
  const good = product(800100, 200, 80, 40, 10)
  const read = low => plan([{...good, low}]).combinedPlan.rows[0]
  const best = read(2000)
  assert.deepEqual([best.units, best.daysToSell, best.lostDeposits, best.profitUsual], [8, 2, 2400, 4800])
  // At 1200 the net margin before deposits is 220. Only six units
  // cover the low (6 * 220 - 2 * 600).
  const safe = read(1200)
  assert.deepEqual([safe.units, safe.lostDeposits, safe.profitLow], [6, 1200, 120])
})

test('repeat sales belong only to their selling house and do not add to its active share', () => {
  const item = 800110, good = product(item, 10, 80, 40, 10)
  const read = (house, quantity) => plan([good], {results: [1, 3].map(age =>
    ({item, house, quantity, status: 'sold', gross: 2000 * quantity, at: now - age * day}))}).combinedPlan.rows[0]
  const other = read('faction', 35)
  assert.deepEqual([other.units, other.daysToSell, other.soldInWeek], [12, 3, 0])
  const faster = read('neutral', 35)
  assert.deepEqual([faster.units, faster.daysToSell, faster.lostDeposits], [20, 2, 300])
  const slower = read('neutral', 7)
  assert.deepEqual([slower.units, slower.daysToSell, slower.lostDeposits], [4, 1, 0])
})

test('the best return may be at the second expiry even if a single day beats the demand cap', () => {
  const evaluate = units => {
    const timing = lotTiming(units, 10, 100)
    return {units, ...timing, profitTotal: units * 120 - timing.lostDeposits}
  }
  assert.equal(bestSize(30, 10, evaluate).units, 20)
})

test('fractional rates charge the deposit on whole units still listed at each boundary', () => {
  for (const pace of [0.07, 0.5, 2 / 7, 1, 2.5, 9.99, 10, 33.33, 99.99, 1000]) {
    for (let units = 1; units <= 100; units++) for (const deposit of [0, 3, 100]) {
      const timing = lotTiming(units, pace, deposit)
      let expected = 0
      for (let i = 1; i <= units; i++) expected += deposit * (Math.ceil(i / pace - 1e-9) - 1)
      assert.equal(timing.lostDeposits, expected)
      assert.equal(timing.lostDeposits === 0, timing.daysToSell <= 1 || deposit === 0)
    }
  }
})
