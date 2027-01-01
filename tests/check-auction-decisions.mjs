import test from 'node:test'
import assert from 'node:assert/strict'
import {day, epoch, engine, fixture, lot, sum} from './sim/engine.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {ownAuctionData, pendingAuctionSales, withPlanRates} from '../server/live-tools.mjs'
import {crossHouseFlips} from '../server/auction-flips.mjs'

const read = await engine()
const id = 500001, ago = d => epoch - d * day
const mail = (quantity, age = 1, status = 'sold', item = id, house = 'faction') => ({item, quantity, seenListedAt: ago(age + 0.5), at: ago(age), status, house})
const good = (item = id, cost = 10000, price = 20000, units = 20, left = 120, listings = 5) =>
  ({item, cost, quotes: {faction: {price, units, left, listings}}})
const make = (x = {}) => fixture({goods: [good()], publicData: false, ...x})
const report = async x => read(make(x))
const one = async x => (await report(x)).capitalPlan.rows[0]?.quantity ?? 0

test('known houses never consume each other’s invoices', () => {
  const pending = make({results: [{...mail(1, 0.01, 'sold', id, 'neutral'), gross: 20000, cut: 3000}]})
  const c = pending.live.characters.fixture
  c.sections.auctionPending = {eventTime: epoch, source: 'fixture', data: {owned: [{item: id, quantity: 1, seenAt: epoch - 1800,
  house: 'faction', gross: 20000}]}}
  const own = () => ownAuctionData(pending.live, 'fixture', c, pending.snapshot, pending.snapshot.characters[0], epoch)
  assert.deepEqual(own().results.map(r => r.house).sort(), ['faction', 'neutral'])
  assert.equal(pendingAuctionSales(c, pending.snapshot, pending.snapshot.characters[0], {}, epoch, null).count, 1)
})
test('a tab sale closes a last-seen listing before mail arrives', () => {
  const pending = make({results: [{...mail(1, 0.01, 'sold', id, 'neutral'), gross: 20000, cut: 3000}]})
  const c = pending.live.characters.fixture
  c.sections.auctionPending = {eventTime: epoch, source: 'fixture', data: {owned: [{item: id, quantity: 1, seenAt: epoch - 1800,
  house: 'faction', gross: 20000}]}}
  const own = () => ownAuctionData(pending.live, 'fixture', c, pending.snapshot, pending.snapshot.characters[0], epoch)
  c.sections.auctionResults.data.items = []
  c.sections.auctions.data.houses.faction = {at: epoch - 3600, items: [{item: id, buyout: 20000, quantity: 1}]}
  assert.equal(own().byHouse.faction[id].open, 0)
  assert.equal(own().byHouse.faction[id].sold, 1)
})
test('exposure belongs to the product and house', async () => {
  const pace = async results => (await report({results})).makeList.rows[0][8]
  assert.equal(await pace([mail(18), mail(1, 15, 'expired', id + 99)]), await pace([mail(18)]))
})
test('a test can buy the smallest whole craft', async () => {
  assert.equal(await one({goods: [{...good(id, 5000), yieldUnits: 2}]}), 2)
})
test('an inferred market cannot consume 76 gold in owned materials', async () => {
  assert.equal(await one({publicData: true, goods: [good(id, 760000, 990000)], held: [[id + 1000000, 1]]}), 0)
})
test('an unaffordable substitute leaves its buyers to the next feasible dish', async () => {
  const double = {goods: [good(20452, 140000, 300000), good(250071, 4500, 10000)], results: [mail(8, 1, 'sold', 20452), mail(12, 1, 'sold', 250071)], cash: 100000}
  const sub = await report(double)
  assert.equal(sub.capitalPlan.rows[0]?.item, 250071)
})
const wire = async (f, lang = 'en', extra = {}) => {
  const input = assembleState(f.snapshot, f.live), args = {lang, limit: 1, ...extra}
  const base = callTool('craft_plan', args, input, epoch)
  const result = await withPublicMarket(base, 'craft_plan', args, input, null, async () => f.markets, epoch * 1000)
  const size = Buffer.byteLength(JSON.stringify(result))
  assert.ok(size + 4096 <= 48 * 1024, String(size))
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  return {size, body: result.structuredContent}
}
test('newer public inputs and sale price reach the entire recipe', async () => {
  const mixed = make({publicData: true, results: [mail(5)]})
  mixed.live.characters.fixture.sections.ahScan.data.items = [lot(id, 12000, 20), lot(id + 1000000, 14000, 400)]
  const {body} = await wire(mixed)
  const plan = body.plans[0]
  assert.equal(body.counts.profitableBuyingAll, 1)
  assert.equal(plan.shoppingList.totalCopper, 10000)
  assert.equal(plan.copper.bestProfitBuyingAll, 9000)
  assert.equal(plan.unitCostCopper, 10000)
  assert.equal(plan.profitPerUnitCopper, 9000)
})
test('exact recipes and compact cost lookups use the same newer public cart', async () => {
  const f = make({publicData: true, results: [mail(5)]})
  f.live.characters.fixture.sections.ahScan.data.items = [lot(id, 12000, 20), lot(id + 1000000, 14000, 400)]
  for (const args of [{item: id}, {item: id, focus: 'cost'}]) {
    const {body} = await wire(f, 'en', args)
    const plan = body.plans?.[0] ?? body
    assert.equal(plan.reagentCostCopper, 10000)
    assert.equal(plan.profitPerUnitCopper, 9000)
  }
})
const many = (n, suffix = '') => make({cash: 90000000, publicData: true, goods: Array.from({length: n}, (_, i) =>
  ({...good(id + i), name: 'Product ' + (id + i) + suffix})), results: Array.from({length: n}, (_, i) => mail(5, 1, 'sold', id + i))})
test('product names never spend money or reduce feasible orders', async () => {
  const count = async suffix => (await read(many(40, suffix))).capitalPlan.rows.length
  assert.equal(await count(''), 40)
  assert.equal(await count(' synthetic product label'.repeat(4)), 40)
})
test('the wire fits both languages after allocation', async () => {
  for (const lang of ['en','zh']) await wire(many(210), lang)
})
test('all approved flips, with deposits, fit the same purse', () => {
  const flips = crossHouseFlips({items: Array.from({length: 25}, (_, i) => id + i), cash: 100000, facts: {}, now: epoch,
  name: String, regionPerDay: () => null, changedOn: () => false, consumable: () => false,
  quotes: (_, house) => {
    const price = house === 'faction' ? 1000 : 2000
    const q = {low: price, copper: price, totalUnits: 60, listings: 8, accessible: 50, house}
    return {quote: q, buy: q, sell: q, day: Math.floor(epoch / day), days: [1,2,3].map(n => [Math.floor(epoch/day) - n, price, 60])}
  },
  assess: () => ({quote: {expectedDepositLossCopper: 10, depositCopper: 10}, liquidity: {salesBasis: 'own_sales', salesPerDay: 10, marketSalesPerDay: 100}})})
  assert.ok(sum(flips.crossHouse.filter(x => x.recommendBuy), x => (x.buyPrice + 10) * x.unitsToBuy) <= 100000)
})

test('after a shared input is exhausted the next recipe can still win', async () => {
  const f = make({goods: [{...good(id, 1000, 90000), depth: 1}, {...good(id + 1, 1000), mat: id + 1000000, depth: 1}],
    results: [mail(3), mail(3, 1, 'sold', id + 1)]})
  const c = f.live.characters.fixture
  c.recipes.Engineering.data.recipes.push({id: 999, item: id + 1, min: 1, max: 1, name: 'Alternate', mats: [[888, 1]]})
  c.sections.ahScan.data.items.push(lot(888, 3000, 40))
  const {rows} = (await read(f)).capitalPlan
  assert.equal(rows.find(r => r.item === id + 1)?.materialsToBuy[0].item, 888)
})

test('a house with frequent returns can give way to a feasible trial elsewhere', async () => {
  const g = good()
  g.quotes.neutral = {price: 18000, units: 10}
  const r = await report({goods: [g], results: [mail(5, 4), mail(10, 1, 'expired')]})
  assert.equal(r.capitalPlan.rows[0]?.house, 'neutral')
})

test('cash and deposits reconcile, including the cost of a proven batch from stock', async () => {
  const plan = (await report({results: [mail(5)], held: [[id + 1000000, 2]], cash: 30000})).capitalPlan
  const [row] = plan.rows
  assert.equal(row.costCopper, row.crafts * 10000)
  assert.equal(row.crafts, 1, 'two units at risk would consume most of the remaining purse')
  assert.equal(row.fromStock[0].quantity, row.crafts)
  assert.equal(row.cashNeededCopper, 0)
  assert.equal(row.expectedProfitCopper, row.quantity * 19000 - row.costCopper - row.depositCopper * (Math.ceil(row.daysToSell) - 1))
  assert.equal(plan.onHandCopper, plan.totalCashCopper + plan.depositCopper + plan.remainingCopper)
  assert.ok(plan.remainingCopper >= 0 && plan.depositCopper > 0)
})

test('only observed vendor recovery can lower the loss bound', async () => {
  const f = make({goods: [{...good(id, 24000, 50000), sell: 15000}]})
  assert.equal((await read(f)).capitalPlan.rows.length, 0)
  f.live.characters.fixture.events = [{kind: 'loot', eventTime: epoch - 60, data: {id, vendor: 15000}}]
  const plan = (await read(f)).capitalPlan
  assert.equal(plan.rows[0].lossAtRiskCopper, 24000 + plan.depositCopper - 15000)
})

test('the flips view starts after the craft order and deposits, even with no viable flip', async () => {
  const {liveQuery} = await import('../server/live-tools.mjs')
  const f = make({cash: 100000, results: [mail(4)]})
  const plan = (await read(f)).capitalPlan
  const flips = liveQuery(f.snapshot, f.live, 'vendor_flips', {lang: 'en'}, epoch)
  assert.ok(flips.craftReserveCopper > 0)
  assert.equal(flips.craftReserveCopper, plan.totalCashCopper + plan.depositCopper + plan.trialReserveCopper)
  assert.equal(flips.remainingCopper, plan.remainingCopper - plan.trialReserveCopper)
})

test('the default answer leads with the funded batch or a concrete stock action in either language', async () => {
  for (const lang of ['en', 'zh']) {
    const {body} = await wire(make({results: [mail(5)], held: [[id, 60]]}), lang)
    const plan = body.sellRecommendations.capitalPlan
    assert.equal(plan.rows.length, 0)
    assert.equal(plan.stockReview.item, id)
    assert.match(plan.next, lang === 'zh' ? /库存/ : /Stock covers/)
    assert.match(body.followUp.how, lang === 'zh' ? /制作次数/ : /whole crafts/)
    assert.doesNotMatch(body.followUp.how, /makeList|board|stable/)
  }
})

test('partial mail cannot keep an already sold stack open or retire a later relist', () => {
  const f = make({results: [{...mail(1, 0.01), gross: 20000, cut: 1000}]})
  const c = f.live.characters.fixture
  c.sections.auctionPending = {eventTime: epoch, source: 'fixture', data: {owned: [
    {item: id, quantity: 3, seenAt: epoch - 1800, house: 'faction', gross: 60000}]}}
  const view = c.sections.auctions.data.houses.faction
  view.items = [{item: id, buyout: 60000, quantity: 3}]
  const own = () => ownAuctionData(f.live, 'fixture', c, f.snapshot, f.snapshot.characters[0], epoch).byHouse.faction[id]
  view.at = epoch - 3600
  assert.equal(own().sold, 3)
  assert.equal(own().open, 0)
  assert.equal(pendingAuctionSales(c, f.snapshot, f.snapshot.characters[0], {}, epoch, null).items[0].quantity, 2)
  view.at = epoch - 1000
  assert.equal(own().open, 3)
})

test('a short answer reconciles its own cart and identifies the complete reservation', async () => {
  const {body} = await wire(many(40))
  const p = body.sellRecommendations.capitalPlan
  assert.equal(p.totalRows, 40)
  assert.equal(p.worstCaseLossCopper, sum(p.rows, r => r.lossAtRiskCopper))
  assert.ok(p.fullWorstCaseLossCopper > p.worstCaseLossCopper)
  assert.ok(p.rows.length && p.rows.length < p.totalRows)
  assert.equal(p.totalCashCopper, sum(p.rows, r => r.cashNeededCopper))
  assert.equal(p.remainingCopper, p.onHandCopper - p.totalCashCopper - p.depositCopper)
  assert.equal(p.reservedBalanceCopper, p.onHandCopper - p.fullCashCopper - p.fullDepositCopper)
  // A shortened plan still says why it stops, and names the other batches.
  assert.match(p.reason, /Limited by/)
  assert.deepEqual(Object.keys(p.more), ['columns', 'rows'])
  assert.ok(p.more.rows.length >= 8, String(p.more.rows.length))
  for (const row of p.more.rows) assert.equal(row.length, p.more.columns.length)
  assert.match((await wire(many(40), 'zh')).body.sellRecommendations.capitalPlan.reason, /限制/)
})

test('a public station quote replaces the scan in both batch and recipe', async () => {
  const f = make({publicData: true, results: [mail(5)], goods: [{...good(), requires: [[0, 'Master Forge']]}]})
  f.live.characters.fixture.sections.ahScan.data.items.push(lot(279955, 1000, 4))
  f.markets[0].current[279955] = [2500, 2500, 2500, 20, 8, 1, false]
  const {body} = await wire(f)
  const row = body.sellRecommendations.capitalPlan.rows[0]
  assert.equal(row.materialsToBuy.find(m => m.item === 279955).totalCopper, 2500)
  assert.equal(body.plans[0].stationCostCopper, 2500)
  assert.equal(row.costCopper, row.crafts * 10000 + 2500)
})

test('identical experimental margins depend on liquidity after repairs and existing exposure', async () => {
  const size = async (cash, unsold = 0, repairs = 0) => {
    const f = make({cash, goods: [good(id, 194000, 270000, 10, 10), good(id + 1, 100000, 110000)],
      publicData: true, held: [[id + 1, unsold]], results: [mail(1, 1, 'expired', id + 1)]})
    f.live.characters.fixture.sections.repair = {eventTime: epoch - 100, data: {copper: repairs}}
    return (await read(f)).capitalPlan.rows.find(r => r.item === id)?.quantity ?? 0
  }
  assert.ok(await size(6000000) > 0)
  assert.equal(await one({cash: 6000000, goods: [good(id, 194000, 270000, 20, 120)], publicData: true}), 0,
    'six rotations a day cannot justify one costly test even with 600g')
  assert.equal(await size(40000), 0)
  assert.equal(await size(6000000, 0, 5960000), 0)
  assert.ok(await size(6000000, 160) < await size(6000000))
})

test('independent equal tests reserve less than a single concentrated exposure', async () => {
  const run = async n => (await report({publicData: true, goods: Array.from({length: n}, (_, i) =>
    good(id + i, 120000 / n, 200000 / n, 5, 6, 5))})).capitalPlan
  const single = await run(1), split = await run(3)
  assert.equal(single.rows.length, 1)
  assert.equal(split.rows.length, 3)
  assert.ok(split.trialReserveCopper < single.trialReserveCopper)
  assert.ok(split.trialReserveCopper > 0)
})

test('flips preserve the loss reserve even after later funded batches', async () => {
  const {liveQuery} = await import('../server/live-tools.mjs')
  const f = make({cash: 50000, goods: [good(id, 8000, 22000), good(id + 1)], results: [mail(1, 1, 'sold', id + 1)]})
  const plan = (await read(f)).capitalPlan
  const flips = liveQuery(f.snapshot, f.live, 'vendor_flips', {lang: 'en'}, epoch)
  assert.ok(plan.trialReserveCopper > 0 && plan.trialReserveCopper <= plan.remainingCopper)
  assert.equal(flips.remainingCopper, plan.remainingCopper - plan.trialReserveCopper)
})

test('a relisted lot consumes a deposit on each expiry but adds one cohort of risk', async () => {
  const {ownOutcomes} = await import('../server/auction-economics.mjs')
  const results = [mail(2, 0.1), mail(1, 1, 'expired')]
  const week = () => ownOutcomes({results}, 'faction', id, epoch, 20000)
  const prior = week(), first = await report({results})
  results.push(mail(1, 2, 'expired'), mail(1, 3, 'expired'))
  assert.ok(week().exposure > prior.exposure)
  assert.ok(week().cohort <= 1)
  assert.equal(week().expired, 3)
  assert.ok((await report({results})).items[0].profitPerUnitCopper < first.items[0].profitPerUnitCopper)
})

test('crossing 48 hours does not switch on a different forecast, and a dearer listing lowers demand', async () => {
  const daily = async (age, price = 20000) => {
    const sold = [mail(1, 0.1), mail(1, age)].map(r => ({...r, gross: 20000}))
    return (await report({goods: [good(id, 10000, price)], results: [...sold, mail(1, 4, 'expired')]})).items[0].liquidity.salesPerDay
  }
  assert.ok(Math.abs(await daily(1.999) - await daily(2.001)) <= 0.01)
  assert.ok(await daily(2, 40000) < await daily(2))
})

test('owner exact and cost searches request indirect ingredients and the entire station route', async () => {
  const part = id + 1, raw = part + 1000000
  const f = make({publicData: true, goods: [{...good(), mat: part, requires: [[0, 'Master Forge']]}, good(part, 3000)]})
  const input = assembleState(f.snapshot, f.live)
  for (const focus of [undefined, 'cost']) {
    const args = {item: id, focus}
    const result = await withPublicMarket(callTool('craft_plan', args, input, epoch), 'craft_plan', args, input, null,
      async ({items}) => {
        for (const ingredient of [id, part, raw, 279955, 273127, 12359, 8170]) assert.ok(items.includes(ingredient), String(ingredient))
        return f.markets
      }, epoch * 1000)
    assert.equal((result.structuredContent.plans?.[0] ?? result.structuredContent).reagentCostCopper, 3000)
  }
})

test('public cost and global order survive offsets and the own-material sort', async () => {
  const goods = Array.from({length: 22}, (_, i) => good(id + i, 1000 + i, 25000 + 100 * i))
  const f = make({goods, publicData: true})
  const scan = f.live.characters.fixture.sections.ahScan.data
  scan.items = goods.flatMap(({item}, i) => [lot(item, 50000 - i * 200, 20), lot(item + 1000000, 4100, 400)])
  for (const sort of ['profit', 'own_mats']) {
    const seen = new Set()
    for (let offset = 0; offset < goods.length;) {
      const {body} = await wire(f, 'en', {sort, offset})
      assert.ok(body.plans.length)
      for (const p of body.plans) {
        assert.equal(p.reagentCostCopper, 1000 + p.product.item - id)
        assert.ok(!seen.has(p.product.item))
        seen.add(p.product.item)
      }
      offset += body.plans.length
    }
    assert.equal(seen.size, goods.length)
    assert.deepEqual([...seen], goods.map(g => g.item).reverse(), sort)
  }
})

function salesView(owned, notices, results, lang = 'en') {
  const {live, snapshot} = make({results})
  const c = live.characters.fixture, char = snapshot.characters[0]
  snapshot.auctionItems.itemNamesZh = {[id]: '雪人'}
  c.sections.auctionPending = {eventTime: epoch, data: {owned, notices}}
  return {own: ownAuctionData(live, 'fixture', c, snapshot, char, epoch),
    pending: pendingAuctionSales(c, snapshot, char, {lang}, epoch, null)}
}
const stack = quantity => ({item: id, house: 'faction', quantity, gross: quantity * 20000, seenAt: epoch - 4800})
const invoice = (quantity, deliveredAt) => ({...stack(quantity), status: 'sold', at: epoch, deliveredAt})
test('reversed tab stacks match exact invoices before a partial quantity can consume them', () => {
  const notices = [7200, 5400].map(age => ({at: epoch - age, name: 'Product ' + id}))
  const {own, pending} = salesView([stack(5), stack(20)], notices, [invoice(20, epoch - 3600), invoice(5, epoch - 1800)])
  assert.equal(pending.count, 0)
  assert.equal(own.byHouse.faction[id].sold, 25)
})
test('a late payment or legacy read closes only a matching gross and quantity', () => {
  const tab = {...stack(10), seenAt: epoch - 9000}
  assert.equal(salesView([tab], [], [invoice(10)]).pending.count, 0)
  assert.equal(salesView([tab], [], [{...invoice(10), gross: 1}]).pending.count, 1)
  assert.equal(salesView([tab], [], [invoice(10, epoch - 60)]).pending.count, 0)
  assert.equal(salesView([tab], [], [{...invoice(10, epoch - 60), gross: 1}]).pending.count, 1)
})
test('nameless tabs and invoices recognize Chinese notices in either answer language', () => {
  const notices = [{at: epoch - 5400, name: '雪人'}]
  for (const lang of ['zh', 'en']) {
    assert.equal(salesView([stack(5)], notices, [], lang).pending.count, 1)
    assert.equal(salesView([], notices, [invoice(5, epoch - 1800)], lang).pending.count, 0)
  }
})

test('sale mail gives a cautious rate and cannot alone justify a flip', async () => {
  const {turnoverFor, liveQuery} = await import('../server/live-tools.mjs')
  const sold = {...invoice(10), at: epoch - 100}
  const own = {results: [sold]}
  const rate = () => turnoverFor(own, id, 'faction', epoch).salesPerDay
  const fromMail = rate()
  assert.ok(fromMail > 0 && fromMail < 5)
  const product = good(id, 1000, 20000, 10)
  product.quotes.neutral = {price: 10000, units: 20}
  const f = make({results: [sold], goods: [product]})
  const flips = liveQuery(f.snapshot, f.live, 'vendor_flips', {lang: 'en'}, epoch)
  assert.ok(!flips.crossHouse?.some(x => x.recommendBuy && x.item === id))
  const lots = [{item: id, house: 'neutral', at: ago(5), lastSeenAt: ago(1)}]
  own.live = {characters: {fixture: {sections: {auctionPending: {data: {lots}}}}}}
  own.id = 'fixture'
  assert.equal(rate(), fromMail)
  lots[0].house = 'faction'
  assert.ok(rate() > 0 && rate() < fromMail)
  lots.length = 0
  sold.seenListedAt = ago(4)
  assert.ok(rate() > 0 && rate() < fromMail)
  own.postings = {[id]: [[ago(5), 20000, 40]]}
  const partial = rate()
  own.postings[id][0][2] = 10
  assert.equal(rate(), partial, 'a larger posting at the same unit price supports the same interval')
  const longer = rate()
  delete own.postings
  assert.ok(longer < rate())
})

test('a residual shortage is not a reason to make twenty extra units', async () => {
  const goods = [{...good(id, 2000, 10000), yieldUnits: 20}]
  const results = [{...mail(3, 0.5), seenListedAt: ago(1)}]
  assert.equal(await one({goods, results, held: [[id, 5]]}), 0)
  assert.equal(await one({goods, results, open: [{house: 'faction', item: id, quantity: 5}]}), 0)
})

test('the default next action distinguishes missing gold, zero gold, no trade and no matching recipe', async () => {
  for (const lang of ['en', 'zh']) {
    const plan = async (f, args) => (await wire(f, lang, args)).body.sellRecommendations.capitalPlan
    const none = make()
    const c = none.live.characters.fixture
    c.recipes = {}
    c.sections.skills = {eventTime: epoch, data: {skills: []}}
    assert.match((await plan(none)).next, lang === 'zh' ? /训练师/ : /trainer/)
    assert.match((await plan(make(), {profession: 'Alchemy'})).next, lang === 'zh' ? /筛选/ : /filter/)
    assert.match((await plan(make({cash: 0}))).next, lang === 'zh' ? /金币/ : /gold/i)
    const unknown = (await wire(make({cash: null}), lang)).body
    assert.match(unknown.sellRecommendations.capitalPlan.next, lang === 'zh' ? /背包/ : /bags/)
    assert.ok(unknown.playerSteps)
  }
})

test('a missing comparison cannot erase a captured price or turn an unknown limit into zero', () => {
  const captured = {recipeId: 9, product: {item: id}, reagentsComplete: true, reagentCostCopper: 225,
    copper: {allReagentsCost: 225}, dailyLimit: {profitPerUnitCopper: 25}, shoppingList: {totalCopper: 225}}
  const rate = {recipes: {9: {reagentCostCopper: null, profitPerUnitCopper: null}}}
  const [shown] = withPlanRates([captured], {faction: {[id]: rate}})
  assert.equal(shown.reagentCostCopper, 225)
  assert.equal(shown.copper.allReagentsCost, 225)
  assert.equal(shown.dailyLimit.profitPerUnitCopper, 25)
})

test('a sighting minutes before mail cannot multiply one sale into a purse-sized batch', async () => {
  for (const [quantity, minutes] of [[1, 5], [5, 20]]) {
    const sale = {...mail(quantity, 0), seenListedAt: epoch - minutes * 60}
    const plan = await report({results: [sale]})
    assert.ok(plan.makeList.rows[0][8] <= quantity, String(plan.makeList.rows[0][8]))
    assert.ok(plan.capitalPlan.rows[0].quantity <= 2)
    assert.ok(plan.capitalPlan.totalCashCopper < 110000)
  }
})

test('old single sales cannot underwrite a whole purse, even with a large margin', async () => {
  const g = good(id, 2400000, 3900000)
  for (const results of [[mail(1, 6), mail(5, 1, 'expired')], [mail(1, 0.1)]])
    assert.equal(await one({goods: [g], results}), 0)
})

test('mail, sparse sightings and partial sales keep the full history with an uncertainty range', async () => {
  for (const mode of ['mail', 'newest', 'partial', 'complete']) {
    const results = Array.from({length: 5}, (_, i) => ({...mail(20, i + 0.1), gross: 400000,
      seenListedAt: mode === 'complete' || (mode === 'newest' && !i) ? ago(i + 0.2) : undefined}))
    const f = make({results})
    if (mode === 'partial') {
      f.snapshot.characters[0].postingAccount = 'test'
      f.snapshot.auctionPostings = {test: {[id]: [[ago(5), 20000, 40]]}}
    }
    const r = await read(f), [order] = r.capitalPlan.rows
    assert.ok(order.quantity > 5 && order.quantity <= 50, mode)
    assert.equal(order.sold, 100)
    assert.ok(order.dailyRange[1] > order.dailyRange[0])
    assert.doesNotMatch(r.makeList.why ?? '', /No sales were counted/)
  }
})

test('thin supply uses a real sale ceiling, explains the risk and prices the whole order consistently', async () => {
  const results = Array.from({length: 6}, (_, i) => ({...mail(1, i + 0.1), gross: 18000}))
  const r = await report({goods: [good(id, 10000, 30000, 1)], results})
  const [order] = r.capitalPlan.rows
  assert.equal(order.priceCopper, 18000)
  assert.equal(order.expectedProfitCopper, order.quantity * 7100 - order.depositCopper * (Math.ceil(order.daysToSell) - 1))
  assert.ok(order.warnings.includes('thin_market'))
  assert.match(r.capitalPlan.reason, /thin/i)
  assert.doesNotMatch(r.capitalPlan.reason, /check the lowest price/i)
  assert.equal(r.items[0].houses.faction.unitPriceCopper, 18000)
})

test('a tiny first batch explains how to measure demand, and a cash stop never advertises flips', async () => {
  const g = good(id, 100, 190)
  const f = make({goods: [g]})
  for (const lang of ['en', 'zh']) {
    const {body} = await wire(f, lang)
    assert.equal(body.sellRecommendations.capitalPlan.rows[0].quantity, 1)
    assert.match(body.sellRecommendations.capitalPlan.next, lang === 'en' ? /another day/ : /另一天|隔天/)
    const steps = JSON.stringify(body.playerSteps)
    assert.match(steps, /Auctionator/)
    assert.match(steps, lang === 'en' ? /Full Scan/ : /完整扫描/)
    assert.match(steps, lang === 'en' ? /wait 10 seconds|window open for 5 more minutes/ : /等 10 秒|窗口再开 5 分钟/)
  }
  const plan = (await report({cash: 9999, results: [mail(20)]})).capitalPlan
  assert.match(plan.next, /gold|cash/i)
  assert.doesNotMatch(plan.next, /flips/i)
})

test('same-day receipts cannot authorize a majority of free gold', async () => {
  const goods = [good(id, 200000, 400000, 200, 480, 8)]
  const results = [mail(100, 0.01), mail(100, 0.01 + 60 / day)]
  const p = (await report({goods, results})).capitalPlan
  assert.ok(p.rows.length && p.worstCaseLossCopper <= p.onHandCopper / 2)
  const proven = (await report({goods, results: [results[0], mail(100, 1.01)]})).capitalPlan
  assert.ok(proven.worstCaseLossCopper > p.onHandCopper / 2)
})

test('goods without two sale days share one safety ceiling after repairs', async () => {
  const goods = Array.from({length: 5}, (_, i) => good(id + i, 200000, 500000, 200, 480, 5))
  const f = make({goods, publicData: true})
  f.live.characters.fixture.sections.repair = {eventTime: epoch - 60, data: {copper: 200000}}
  const p = (await read(f)).capitalPlan
  assert.ok(p.rows.length >= 2)
  assert.equal(p.worstCaseLossCopper, sum(p.rows, r => r.lossAtRiskCopper))
  assert.ok(2 * p.worstCaseLossCopper <= p.onHandCopper - p.repairCopper)
  assert.match(p.reason, /safety ceiling/i)
})

test('a first scan and empty plan explain the second scan without assuming stock or mail', async () => {
  for (const lang of ['en', 'zh']) {
    const {body} = await wire(make({cash: 300000}), lang)
    const {capitalPlan: p} = body.sellRecommendations
    assert.equal(p.rows.length, 0)
    assert.match(p.next, lang === 'zh' ? /隔天/ : /another day/)
    assert.doesNotMatch(p.next, /stock|mail|库存|邮件/i)
    assert.match(JSON.stringify(body.playerSteps), lang === 'zh' ? /完整扫描/ : /Full Scan/)
  }
})

test('untried products do not erase sales of other goods in the plan reason', async () => {
  const f = make({results: [mail(1, 1, 'sold', id + 1)]})
  for (const lang of ['en', 'zh']) {
    const {body} = await wire(f, lang)
    assert.doesNotMatch(body.sellRecommendations.capitalPlan.reason, /no personal sales history|缺少自己的成交记录/i)
  }
})

test('the profit range reaches the recent price, and one recipe reads the same history as the plan', async () => {
  const today = Math.floor(epoch / day)
  const f = make({publicData: true, results: [mail(5)], history: {faction: {[id]: [[today - 1, 11000, 11000, 20]]}, neutral: {}}})
  // The shared history knows a week near 18s. The player's own last scan saw only one low price.
  f.markets[0].history[id].daily = [4, 3, 2, 1].map(d => [today - d, 18000, 20])
  const {body} = await wire(f)
  const row = body.sellRecommendations.capitalPlan.rows[0]
  assert.equal(row.priceCopper, 20000)
  assert.equal(row.profitRangeCopper[0], row.expectedProfitCopper - row.quantity * 1900 - row.depositCopper)
  const exact = (await wire(f, 'en', {recipe: body.plans[0].recipe})).body.plans[0]
  assert.equal(exact.atRecentPrice, undefined)
})

test('a wishful price never leads a shortened plan', async () => {
  const today = Math.floor(epoch / day), wish = 500002
  const g = many(40)
  for (const m of g.markets) if (m.house === 'faction' && m.current[wish]) {
    // Usually about 1g20s, listed at 9g today. Little is left at the usual price.
    m.current[wish] = [90000, 90000, 90000, ...m.current[wish].slice(3)]
    m.history[wish].daily = [4, 3, 2, 1].map(d => [today - d, 12000, 20])
  }
  const plan = (await wire(g)).body.sellRecommendations.capitalPlan
  assert.ok(plan.rows.length < plan.totalRows)
  assert.notEqual(plan.rows[0].item, wish)
})
