import assert from 'node:assert/strict'
import {day, epoch, engine, fixture, gold, lot, sum} from './engine.mjs'
import {assembleState, callTool} from '../../server/mcp-core.mjs'
import {withPublicMarket} from '../../server/public-market-results.mjs'
import {ownAuctionData, pendingAuctionSales} from '../../server/live-tools.mjs'
import {expectedSales, ownOutcomes} from '../../server/auction-economics.mjs'
import {crossHouseFlips} from '../../server/auction-flips.mjs'

const read = await engine()
const id = 500001, ago = d => epoch - d * day
const mail = (quantity, age = 1, status = 'sold', item = id, house = 'faction') => ({item, quantity, seenListedAt: ago(age + 0.5), at: ago(age), status, house})
const good = (item = id, cost = 10000, price = 20000, units = 20, left = 120, listings = 5) =>
  ({item, cost, quotes: {faction: {price, units, left, listings}}})
const make = (x = {}) => fixture({goods: [good()], publicData: false, ...x})
const report = async x => read(make(x))
const small = r => [r.capitalPlan.rows.length, gold(r.capitalPlan.totalCashCopper), r.makeList.rows.length]
const show = (tag, ...args) => console.log(tag, JSON.stringify(args))
const one = async x => (await report(x)).capitalPlan.rows[0]?.quantity ?? 0
const pending = make({results: [{...mail(1, 0.01, 'sold', id, 'neutral'), gross: 20000, cut: 3000}]})
const c = pending.live.characters.fixture
c.sections.auctionPending = {eventTime: epoch, source: 'fixture', data: {owned: [{item: id, quantity: 1, seenAt: epoch - 1800,
  house: 'faction', gross: 20000}]}}
const own = () => ownAuctionData(pending.live, 'fixture', c, pending.snapshot, pending.snapshot.characters[0], epoch)
show('cross-house', own().results.map(r => r.house), pendingAuctionSales(c, pending.snapshot, pending.snapshot.characters[0], {}, epoch, null).count)
c.sections.auctionResults.data.items = []
c.sections.auctions.data.houses.faction = {at: epoch - 3600, items: [{item: id, buyout: 20000, quantity: 1}]}
show('seen-open', own().byHouse.faction[id].open, own().byHouse.faction[id].sold)
for (const n of [1, 2, 3]) {
  const results = [mail(5, 5, 'expired'), mail(4 - n, 3), mail(n, 0.25)]
  const r = await report({goods: [good(21277, 194000, 269300, 5)], results: results.flatMap(x => Array.from({length:x.quantity}, () => ({...x, item: 21277, quantity: 1}))),
    open: [{item: 21277, house: 'faction', quantity: 2, buyout: 538600}]})
  show('toy-' + n, r.makeList.rows[0]?.slice(8), r.capitalPlan.rows[0]?.daysToSell)
}
for (const results of [[mail(18)], [mail(18), mail(1, 15, 'expired', id + 99)]]) {
  const r = await report({results})
  show('denominator', r.makeList.rows[0][8], r.capitalPlan.rows[0]?.quantity)
}
show('zero-vs-unknown', await one({}), await one({publicData: true, goods: [good(id, 10000, 20000, 20, 0)]}),
  await one({publicData: true, results: [mail(1, 1, 'expired')]}), await one({publicData: true}))
show('minimum-batch', await one({goods: [{...good(), yieldUnits: 2}]}), await one({goods: [{...good(), yieldUnits: 2}], results: [mail(5)]}))
const test = {goods: [good(id, 760000, 990000)], held: [[id + 1000000, 1]]}
show('76g-owned', await one(test), await one({...test, publicData: true, goods: [good(id, 760000, 990000, 20, 100, 5)]}))
const double = {goods: [good(20452, 140000, 300000), good(250071, 4500, 10000)], results: [mail(8, 1, 'sold', 20452), mail(12, 1, 'sold', 250071)], cash: 100000}
const sub = await report(double)
show('substitute', small(sub), sub.makeList.rows.map(r => [r[0], r[13]]), small(await report({...double, goods: double.goods.slice(1)})))
const spike = await report({results: [mail(4)], goods: [good(id, 10000, 50000)], history: {faction: {[id]: [3,2,1].map(d => [Math.floor(ago(d)/day), 20000, 20000, 20])}, neutral: {}}})
show('spike', spike.makeList.rows[0], spike.capitalPlan.rows[0])
for (const cash of [30000, 500000, 2500000, 10000000]) {
  const r = await report({cash, results: [mail(40)]})
  show('wallet', cash, small(r), r.capitalPlan.reason)
}
show('unknown-record', ownOutcomes(undefined, 'faction', id, epoch))
show('region-zero', expectedSales({regionPerDay: 0}), expectedSales({dropsPerDay: 300, regionCap: 3, listings: 4, units: 60}))
const wire = async (f, lang = 'en') => {
  const input = assembleState(f.snapshot, f.live), args = {lang, limit: 1}
  const base = callTool('craft_plan', args, input, epoch)
  const result = await withPublicMarket(base, 'craft_plan', args, input, null, async () => f.markets, epoch * 1000)
  const size = Buffer.byteLength(JSON.stringify(result))
  assert.ok(size + 4096 <= 48 * 1024, String(size))
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  return {size, body: result.structuredContent}
}
const mixed = make({publicData: true, results: [mail(5)]})
mixed.live.characters.fixture.sections.ahScan.data.items = [lot(id, 15000, 20), lot(id + 1000000, 14000, 400)]
const {size, body} = await wire(mixed)
const plan = body.plans[0]
show('mixed', size, body.sellRecommendations.capitalPlan.rows[0], plan?.copper, plan?.shoppingList?.totalCopper, plan?.profitPerUnitCopper, plan?.unitCostCopper, plan?.verdict)
const many = (n, suffix = '') => make({cash: 90000000, publicData: true, goods: Array.from({length: n}, (_, i) =>
  ({...good(id + i), name: 'Product ' + (id + i) + suffix})), results: Array.from({length: n}, (_, i) => mail(5, 1, 'sold', id + i))})
for (const suffix of ['', ' extra descriptive synthetic material and product label']) {
  const f = many(40, suffix)
  show('width', suffix.length, small(await read(f)))
}
const big = many(210)
for (const lang of ['en', 'zh']) {
  const {size, body} = await wire(big, lang)
  show('wire-210', lang, size, small(body.sellRecommendations))
}
const flips = crossHouseFlips({items: Array.from({length: 25}, (_, i) => id + i), cash: 100000, facts: {}, now: epoch,
  name: String, regionPerDay: () => null, changedOn: () => false, consumable: () => false,
  quotes: (_, house) => {
    const price = house === 'faction' ? 1000 : 2000
    const q = {low: price, copper: price, totalUnits: 60, listings: 8, accessible: 50, house}
    return {quote: q, buy: q, sell: q, day: Math.floor(epoch / day), days: [1,2,3].map(n => [Math.floor(epoch/day) - n, price, 60])}
  },
  assess: () => ({quote: {expectedDepositLossCopper: 10, depositCopper: 10}, liquidity: {salesBasis: 'own_sales', salesPerDay: 10, marketSalesPerDay: 100}})})
show('flips', flips.crossHouse.filter(r => r.recommendBuy).length, gold(sum(flips.crossHouse, r => r.buyPrice * r.unitsToBuy)), flips.rejectedCounts)
for (const f of [many(6), big]) {
  const samples = []
  for (let i = 0; i < 9; i++) {
    const start = process.cpuUsage()
    for (let j = 0; j < 5; j++) await read(f)
    const {user, system} = process.cpuUsage(start)
    if (i >= 2) samples.push((user + system) / 5000)
  }
  show('median-cpu-ms', samples.sort((a,b) => a-b)[3])
}
