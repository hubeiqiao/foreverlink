// Synthetic Wuxian per-house responses. No network or character data.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {WuxianAuctionCache, CN_AUCTION_SOURCE} from '../server/wuxian-auctions.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'

const DAY = 86400_000
const base = Date.parse('2026-12-01T00:00:00Z')
const day = i => new Date(base + i * DAY).toISOString().slice(0, 10)
const key = 'cn/pvp/horde', item = 42
const rows = Array.from({length: 45}, (_, i) => ({day: day(-i), guidance: 150 - i, quantity: 240, listings: 15,
  outliers: ['DO NOT STORE'], smoothed: 9000}))

function fixture() {
  const map = new Map(), writes = [], calls = []
  const kv = {get: k => map.get(k), put(k, value) { writes.push(k); map.set(k, structuredClone(value)) }}
  const state = {offset: 0, days: rows, reliable: true}
  const clock = () => base + state.offset * DAY
  const cache = new WuxianAuctionCache(kv, async args => {
    calls.push(args)
    const date = day(state.offset)
    const stamp = {outcome: 'ok', view: args.view, house: {key: args.house, day: date}, reliable: state.reliable,
      snapshot: {day: date, collected_at: '北京时间 ' + date + ' 00:20'}}
    const today = {item_id: item, guidance: 150 + state.offset, q1: 120, min: 100, q3: 180, listings: 18, quantity: 60}
    return args.view === 'prices' ? {...stamp, results: state.top ? [today] : []}
      : {...stamp, item_id: item, today, days: state.days, sell: {days_of_supply: 1.2}}
  }, clock)
  return {cache, calls, map, writes, state}
}

test('CN consumes existing item days, keeps 35 Beijing dates, and never presents listing quantities as sales', async () => {
  const f = fixture()
  const {market} = await f.cache.market(key, [item])
  const trend = market.current[item].listingTrend
  assert.equal(trend.source, CN_AUCTION_SOURCE)
  assert.match(trend.basis, /listing median.*percent.*coefficient of variation/i)
  assert.equal(trend.as_of, '2026-11-30T16:20:00.000Z')
  assert.deepEqual(trend.columns, ['day', 'medianCopper'])
  assert.equal(trend.daily.length, 35)
  assert.deepEqual(trend.daily[0], [day(-34), 116])
  assert.deepEqual(trend.daily.at(-1), [day(0), 150])
  assert.equal(trend.change7d, 4.9)
  assert.equal(trend.change30d, 25)
  assert.equal(trend.positiveDays, 7)
  assert.equal(trend.soldPerDay, undefined)
  assert.equal(trend.structuralBreak, undefined)
  assert.deepEqual(f.calls, [{house: 'pvp-horde', view: 'prices', limit: 1}, {house: 'pvp-horde', view: 'item', item_id: item}])
  assert.equal(f.map.get('budget').count, 2)
  assert.equal(f.writes.filter(k => k.startsWith('quote:')).length, 1)
  assert.doesNotMatch(JSON.stringify([...f.map.values()]), /DO NOT STORE|smoothed/)
  const before = f.writes.length
  assert.deepEqual(f.cache.cachedMarket(key, [item]).current[item].listingTrend, trend)
  assert.equal(f.cache.cachedMarket(key, [item, 99]).current[item].listingTrend.daily, undefined)
  assert.equal(f.cache.cachedMarket('cn/normal/horde', [item]).current[item], undefined)
  assert.equal(f.writes.length, before)
  const data = {item}
  const response = await withPublicMarket({structuredContent: data, content: [{type: 'text', text: JSON.stringify(data)}]},
    'price_history', {item: String(item), days: 35}, {snapshot: {region: 'CN', characters: [{faction: 'Horde'}]}}, null,
    async () => [market], base)
  assert.deepEqual(response.structuredContent.publicMarket.houses[0].items[0].listingTrend, trend)
  assert.equal(response.structuredContent.publicMarket.eventsBasis, 'unavailable')
  assert.deepEqual(response.structuredContent.publicMarket.marketEvents, [])
  assert.deepEqual(JSON.parse(response.content[0].text), response.structuredContent)
})

test('invalid or missing market days stay gaps and unreliable updates cannot add a point', async () => {
  const f = fixture()
  f.state.days = [null, ...[day(-35), day(1), '2026-11-31', 'bad'].map(day => ({day, guidance: 200})),
    {day: day(-1), guidance: 0}, {day: day(-2), guidance: 40, reliable: false}, {day: day(-3), guidance: '10'},
    {day: day(-5), guidance: 85}, {day: day(-5), guidance: 85}, {day: day(0), guidance: 2000}]
  const first = (await f.cache.market(key, [item])).market.current[item].listingTrend
  assert.deepEqual(first.daily, [[day(-5), 85], [day(0), 150]])
  assert.equal(first.change7d, null)
  assert.equal(first.volatility7d, null)
  f.state.offset++
  f.state.reliable = false
  const stale = (await f.cache.market(key, [item])).market.current[item]
  assert.deepEqual(stale.listingTrend, first)
  assert.equal(f.calls.length, 3)
})

test('price-only snapshots accumulate a bounded curve with no extra fetches or writes', async () => {
  const f = fixture()
  f.state.top = true
  for (let i = 0; i < 38; i++) {
    f.state.offset = i
    await f.cache.market(key, [item])
  }
  const trend = f.cache.cachedMarket(key, [item]).current[item].listingTrend
  assert.deepEqual(trend.daily, Array.from({length: 35}, (_, i) => [day(i + 3), 153 + i]))
  assert.equal(f.calls.length, 38)
  assert.equal(f.writes.filter(k => k.startsWith('quote:')).length, 38)
})

test('a rejected collection cannot reappear in a later vendor curve after the live quote expires', async () => {
  const f = fixture()
  f.state.reliable = false
  await f.cache.market(key, [item])
  f.state.offset = 9
  f.state.reliable = true
  f.state.days = [{day: day(0), guidance: 2000}, {day: day(1), guidance: 155}]
  const {market} = await f.cache.market(key, [item])
  assert.deepEqual(market.current[item].listingTrend.daily, [[day(1), 155], [day(9), 159]])
})
