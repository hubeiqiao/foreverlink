// Own listing prices, sale proceeds, market share and price statistics. Synthetic numbers only.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {dayOf, expectedSales, listingUnitPrice, money, ownOutcomes, weekStats} from '../server/auction-economics.mjs'
import {crossHouseFlips} from '../server/auction-flips.mjs'
import {trialUnits} from '../server/sell-recommendations.mjs'
import {contextQuery} from '../server/context-tools.mjs'
import {liveQuery} from '../server/live-tools.mjs'

const now = Date.parse('2026-12-14T12:00:00Z') / 1000
const id = 'fixture-owner'
const FISH = 501, ARROW = 502, SHOT = 503, ORE = 504
const sec = data => ({source: 'fixture', eventTime: now - 60, data})
const lot = (item, price, units = 200) => [item, price, units, units, price, [[price, units]]]
const listed = (item, quantity, buyout) => ({item, quantity, buyout, unitBuyout: Math.round(buyout / quantity), timeLeft: 3})

function auctions(items, {scan = [], posts, pending, results = [], at = now - 60} = {}) {
  const snapshot = {characters: [{id, postingAccount: 'a', context: {}, copper: 1000}], auctionPostings: {a: posts ?? {}}}
  const live = {currentCharacter: id, characters: {[id]: {sections: {
    ahScan: sec({at: now - 120, market: 'faction', items: scan}),
    ahScanNeutral: sec({at: now - 120, market: 'neutral', items: []}),
    auctions: sec({houses: {faction: {at, items}}}), auctionResults: sec({items: results}),
    ...(pending ? {auctionPending: sec(pending)} : {})}}}}
  return {snapshot, live, read: () => liveQuery(snapshot, live, 'my_auctions', {lang: 'en'}, now)}
}

test('a stack price that is already per unit is read against the house quote', () => {
  const f = auctions([listed(FISH, 59, 446), listed(ARROW, 3600, 47)], {scan: [lot(FISH, 446), lot(ARROW, 49)]})
  const {listings} = f.read()
  assert.deepEqual(listings.map(r => [r.unitBuyout, r.unitBasis, r.buyoutIs, r.vsLowestCopper, r.lotBuyoutCopper]),
    [[446, 'house_quote', 'per_unit', 0, 446 * 59], [47, 'house_quote', 'per_unit', -2, 47 * 3600]])
  const worth = contextQuery(f.snapshot, f.live, 'net_worth', {id, lang: 'en'}, now)
  assert.equal(worth.auctions_copper, 446 * 59 + 47 * 3600)
})

test('a stack price that covers the whole lot is still divided', () => {
  const [row] = auctions([listed(SHOT, 1400, 75600)], {scan: [lot(SHOT, 55)]}).read().listings
  assert.deepEqual([row.unitBuyout, row.unitBasis, row.buyoutIs, row.lotBuyoutCopper], [54, 'house_quote', 'total', 75600])
})

test('old raw, new decided and new undecided addon rows give the same unit price', () => {
  const forms = [listed(FISH, 59, 446), {item: FISH, quantity: 59, buyout: 26314, unitBuyout: 446}, {item: FISH, quantity: 59, buyout: 446}]
  for (const evidence of [{scan: [lot(FISH, 446)]}, {posts: {[FISH]: [[now - 600, 446, 59]]}}]) {
    assert.deepEqual(forms.map(row => {
      const [r] = auctions([row], evidence).read().listings
      return [r.unitBuyout, r.buyoutIs, r.lotBuyoutCopper]
    }), [[446, 'per_unit', 26314], [446, 'total', 26314], [446, 'per_unit', 26314]])
  }
  for (const row of forms) assert.equal(auctions([row]).read().listings[0].unitBasis, 'unknown')
})

test('an exact own post beats a contrary quote and attributes the post to its house', () => {
  const f = auctions([listed(ORE, 10, 900)], {scan: [lot(ORE, 95)], posts: {[ORE]: [[now - 600, 900, 10]]}})
  const out = f.read()
  assert.deepEqual([out.listings[0].unitBuyout, out.listings[0].unitBasis], [900, 'own_posting'])
  assert.equal(out.recentPostings[0].posts[0].house, 'faction')
})

test('without evidence, or with evidence that does not decide, the unit price stays unknown', () => {
  const [row] = auctions([listed(ORE, 10, 900)]).read().listings
  assert.deepEqual([row.unitBuyout, row.unitBasis, row.vsLowestCopper, row.lotBuyoutCopper], [null, 'unknown', null, null])
  assert.ok(row.why)
  // 200 each or 100 each against a quote of 141 is a coin flip.
  assert.equal(listingUnitPrice({quantity: 2, buyout: 200}, {quote: {copper: 141, ageDays: 0}}).basis, 'unknown')
  assert.equal(listingUnitPrice({quantity: 5, buyout: 100}, {quote: {copper: 100, ageDays: 30}}).basis, 'unknown', 'old quote')
  assert.equal(listingUnitPrice({quantity: 1, buyout: 100}).basis, 'single_unit')
  // An old post outside the auction's life does not identify the current listing.
  assert.equal(listingUnitPrice({quantity: 5, buyout: 100}, {at: now, posts: [[now - 9 * 86400, 100, 5]]}).basis, 'unknown')
})

test('pending sales use the cut of the selling house, a range when it is unknown, and never count overdue mail', () => {
  const sold = (item, house, seenAt, gross = 1000) => ({item, name: 'Item ' + item, quantity: 5, gross, ...(house ? {house} : {}), seenAt})
  const f = auctions([], {scan: [lot(ARROW, 40)], pending: {
    notices: [{item: ARROW, name: 'Item ' + ARROW, at: now - 300}],
    owned: [sold(FISH, 'faction', now - 600), sold(SHOT, 'neutral', now - 700), sold(ORE, null, now - 800), sold(505, 'neutral', now - 3 * 86400, 7000)],
    lots: [{item: ARROW, name: 'Item ' + ARROW, quantity: 100, buyout: 41, house: 'neutral', at: now - 4000}]}, 
    posts: {[ARROW]: [[now - 4100, 41, 100]]}})
  const p = f.read().pendingSales
  const by = Object.fromEntries(p.items.map(r => [r.item, r]))
  assert.deepEqual([by[FISH].saleCutPercent, by[FISH].estimatedProceedsCopper], [5, 950])
  assert.deepEqual([by[SHOT].saleCutPercent, by[SHOT].estimatedProceedsCopper], [15, 850])
  assert.deepEqual([by[ORE].cutBasis, by[ORE].estimatedProceedsCopper, by[ORE].highEstimateCopper], ['house_unknown', 850, 950])
  assert.deepEqual([by[ARROW].grossCopper, by[ARROW].unitBasis, by[ARROW].estimatedProceedsCopper], [4100, 'own_posting', 3485])
  assert.deepEqual([p.count, p.estimatedProceedsCopper], [4, 950 + 850 + 850 + 3485])
  assert.deepEqual([p.overdue.count, p.overdue.estimatedProceedsCopper, p.overdue.items[0].item], [1, 5950, 505])
  assert.deepEqual(contextQuery(f.snapshot, f.live, 'income', {id, lang: 'en'}, now).pendingSales, p)
})

test('a market estimate is one seller’s discounted share, and the player’s own rate wins', () => {
  // 2567 units leaving a day is not 2567 sales for one player.
  const cooking = expectedSales({dropsPerDay: 2567, scans: 4, units: 3000, listings: 60})
  assert.deepEqual([cooking.salesPerDay, cooking.sharePercent, cooking.shareBasis], [12.15, 1.64, 'listings'])
  assert.equal(expectedSales({dropsPerDay: 100, units: 500, listings: 0}).salesPerDay, 11.18, 'depth bound discounted for recycled listings')
  assert.equal(expectedSales({dropsPerDay: 100, units: 500, priceLevels: 5}).salesPerDay, 8.01, 'five competing price levels')
  assert.equal(expectedSales({dropsPerDay: 100, units: 500, listings: 0, scans: 1}).salesPerDay, 0)
  assert.equal(expectedSales({dropsPerDay: 400, units: 40, listings: 0}).salesPerDay, 3.16, 'the depth bound saturates even at ten rotations')
  const own = expectedSales({own: {sold: 14, expired: 6, cancelled: 0, days: 7}, dropsPerDay: 100, regionPerDay: 9})
  assert.deepEqual([own.salesPerDay, own.salesBasis, own.marketSalesPerDay], [2.94, 'own_sales', 9])
  assert.deepEqual(expectedSales({regionPerDay: 900}), {salesPerDay: 3, salesBasis: 'region_reference'})
  assert.deepEqual(expectedSales({}), {salesPerDay: null, salesBasis: 'none'})
})

test('one house never sells more than the whole region, and the cap is named', () => {
  const {marketSalesPerDay, salesPerDay, marketSalesCap} = expectedSales({dropsPerDay: 900, units: 400, listings: 1, regionPerDay: 60})
  assert.deepEqual([marketSalesPerDay, salesPerDay, marketSalesCap], [60, 10, 'region_reference'])
  assert.equal(expectedSales({dropsPerDay: 900, units: 400, listings: 9, regionPerDay: 5}).salesPerDay, 0.5, 'one of ten shares of five regional sales')
  const free = expectedSales({dropsPerDay: 100, units: 400, listings: 1, regionPerDay: 60})
  assert.deepEqual([free.marketSalesPerDay, free.marketSalesCap], [50, undefined])
  assert.equal(expectedSales({dropsPerDay: 100, units: 400, listings: 1, regionPerDay: 0}).marketSalesPerDay, 50, 'a region rate of zero is a gap')
})

test('the week shows gaps, a median from at least three days and measured volatility', () => {
  const today = dayOf(now), week = prices => prices.map((p, i) => [today - prices.length + i, p, 100])
  const calm = weekStats(week([100, 102, 98, 100]), {price: 110, units: 100, observedDay: today, now})
  assert.deepEqual([calm.medianCopper, calm.changePercent, calm.price, calm.supply, calm.volatile], [100, 10, 'up', 'flat', false])
  assert.match(calm.spark, /^··[▁-█]{5}$/)
  assert.equal(calm.spark.at(-1), '█')
  assert.equal(weekStats(week([100, 300, 80, 250]), {price: 90, units: 100, observedDay: today, now}).volatile, true)
  const short = weekStats(week([100, 100]), {price: 50, units: 1, observedDay: today, now})
  assert.deepEqual([short.medianCopper, short.changePercent, short.volatility], [null, null, null])
  assert.deepEqual([money(0), money(5), money(10203), money(-250), money(null)], ['0c', '5c', '1g2s3c', '-2s50c', '?'])
})

// A flip that passes every check: buy at 100, sell at 200 where ~50 units a day sell and 60 are listed.
const flat = (price, units = 60) => Array.from({length: 7}, (_, i) => [dayOf(now) - 7 + i, price, units])
const quote = (house, copper, extra = {}) => ({house, copper, low: copper, totalUnits: 60, accessible: 15, stale: false, source: 'x', seen: new Date(now * 1000).toISOString(), ageSeconds: 0, ...extra})
const flipsFor = ({buy = {}, sell = {}, days = flat(200), liquidity = {}, cash = 1e6, deposit = 1, changed = null, region = null, consumable = () => false, items = [1], disagreement = false, facts = {1: {sell: 10}, 2: {sell: 10}}} = {}) =>
  crossHouseFlips({items, now, facts, cash, changedOn: () => changed, consumable, name: item => 'Item ' + item, regionPerDay: () => region,
    quotes: (item, house) => house === 'neutral'
      ? {quote: buy && quote('neutral', 100, buy), older: quote('neutral', 100), days: []}
      : {quote: sell && quote('faction', 200, sell), older: quote('faction', 200), days, day: dayOf(now), disagreement},
    assess: (item, q) => ({quote: {expectedDepositLossCopper: 0, depositCopper: deposit},
      liquidity: q.house === 'neutral' ? {salesPerDay: null, salesBasis: 'none'} : {salesPerDay: 10, salesBasis: 'public_removals', marketSalesPerDay: 50, sharePercent: 20, ...liquidity}})})

test('a flip passes only with supply, demand, a safe exit and a bounded size', () => {
  const {crossHouse: [row], board, rejected} = flipsFor()
  assert.deepEqual([row.buyHouse, row.sellHouse, row.buyPrice, row.sellPrice, row.netProfitEach], ['neutral', 'faction', 100, 200, 90])
  // 10% of 50 daily sales for two days.
  assert.deepEqual([row.unitsToBuy, row.breakEvenCopper, row.stopCopper, row.daysToSell, row.recommendBuy], [10, 106, 170, 1, true])
  assert.deepEqual(board.rows[0].slice(0, 5), [1, 'Item 1', 'neutral > faction', '2s', 0])
  assert.deepEqual(board.rows[0].slice(6), [1.2, 10, '90c', 10, 'buy', 'passes_all_checks'])
  assert.equal(rejected.length, 0)
  assert.equal(flipsFor({cash: 10000}).crossHouse[0].unitsToBuy, 5, '5% of the gold on hand')
  assert.equal(flipsFor({sell: {copper: 250}}).crossHouse[0].sellPrice, 200, 'never above the 7-day median')
})

test('each failed check rejects the gap with its own code', () => {
  const none = {salesPerDay: null, salesBasis: 'none', marketSalesPerDay: undefined}
  for (const [code, options] of [
    ['no_units', {buy: null}], ['no_sell_price', {sell: null}], ['stale_price', {sell: {stale: true}}],
    ['source_disagreement', {disagreement: true}], ['source_disagreement', {sell: {copper: 301}}],
    ['region_rate_only', {liquidity: none, region: 40}], ['no_sales_evidence', {liquidity: none}],
    ['slow_market', {liquidity: {marketSalesPerDay: 4}}], ['oversupplied', {sell: {totalUnits: 151}}],
    ['falling_price_rising_supply', {days: flat(260, 40)}], ['watch_falling_price', {days: flat(260, 90)}],
    ['thin_margin', {days: flat(118)}], ['no_safety_margin', {days: flat(122)}], ['thin_margin', {deposit: 80, liquidity: {salesPerDay: 0.5}}],
    ['official_change', {changed: '2026-12-13'}], ['thin_buy_depth', {buy: {accessible: 2}}], ['over_budget', {cash: 1999}],
  ]) {
    const result = flipsFor(options)
    assert.deepEqual([result.crossHouse, result.rejected[0].code], [[], code])
    assert.match(result.crossHouseResult, /complete answer/)
    assert.ok(result.rejectedCodes[code])
    assert.equal(result.board.rows[0][9], 0)
  }
})

test('a selling house with under three listings is judged at its last earlier price, or only as worth a check', () => {
  // Today's two listings ask 200. The week's median is 200 too, but yesterday closed at 112.
  const days = [...flat(200).slice(0, -1), [dayOf(now) - 1, 112, 60]]
  assert.equal(flipsFor({days, sell: {listings: 9}}).crossHouse[0].sellPrice, 200)
  assert.equal(flipsFor({days, sell: {listings: 2}}).rejected[0].code, 'thin_margin')
  const fair = flipsFor({days: [...flat(200).slice(0, -1), [dayOf(now) - 1, 160, 60]], sell: {listings: 2}})
  assert.deepEqual([fair.crossHouse[0].sellPrice, fair.board.rows[0][10]], [160, 'buy'])
  const unseen = flipsFor({days: [], sell: {listings: 2}})
  assert.deepEqual([unseen.board.rows[0][10], unseen.crossHouse[0].recommendBuy], ['check_first', false])
  assert.match(unseen.board.rows[0][11], /thin_selling_house/)
})

test('a vendor the catalog knows is compared, unconfirmed, and an unknown one gets a single hint', () => {
  const known = flipsFor({facts: {1: {sell: 10, buy: 60}}})
  assert.deepEqual(known.crossHouse[0].vendorBuy, {copper: 60, status: 'unconfirmed'})
  assert.deepEqual([known.board.rows[0][10], known.board.rows[0][11], known.vendorCheck], ['check_first', 'vendor_may_be_cheaper', undefined])
  assert.equal(flipsFor({facts: {1: {sell: 10, buy: 60, buyStamp: {}}}}).crossHouse[0].vendorBuy.status, 'player_paid')
  const dearer = flipsFor({facts: {1: {sell: 10, buy: 400}}})
  assert.deepEqual([dearer.board.rows[0][10], dearer.crossHouse[0].vendorBuy], ['buy', undefined])
  assert.match(flipsFor().vendorCheck, /vendor/)
  assert.equal(flipsFor({buy: null}).vendorCheck, undefined)
})

test('herbs and potions share one budget', () => {
  const {crossHouse, rejected} = flipsFor({items: [1, 2, 3, 4, 5], cash: 4000, consumable: () => true})
  assert.deepEqual(crossHouse.map(r => r.unitsToBuy), [2, 2, 2, 2])
  assert.deepEqual(rejected.map(r => [r.item, r.code]), [[5, 'category_budget']])
})

test('existing stock follows personal pace even with millions of removals', () => {
  assert.equal(trialUnits(3, 9_000_000, 5), 3)
  assert.equal(trialUnits(0.2, 4, 5), 1)
  assert.equal(trialUnits(0, 4, 5), 0)
  assert.equal(trialUnits(null, 4, 5), 1)
})

test('the flips view says when official changes were not read, and only then', () => {
  const f = auctions([]), flips = news => liveQuery(f.snapshot, f.live, 'vendor_flips', {lang: 'en'}, now, null, null, news).officialChanges
  assert.equal(flips({market: [], marketCheckedAt: {fixture: now * 1000}}), undefined)
  assert.equal(flips({checkedAt: now * 1000}), undefined)
  assert.match(flips(null), /did not run/)
  assert.match(flips({marketCheckedAt: {fixture: now * 1000}, marketUnavailable: true}), /did not run/)
})

test('a crowded first page still prices every flip the board recommends', async () => {
  const {buildToolResult} = await import('../server/evidence.mjs')
  const ids = Array.from({length: 12}, (_, i) => i + 1), pad = '草药'.repeat(300)
  const flips = flipsFor({items: ids, consumable: () => false, facts: Object.fromEntries(ids.map(i => [i, {sell: 10, buy: 90}]))})
  assert.equal(flips.crossHouse.length, 12)
  for (const row of flips.crossHouse) row.buy.source = pad
  const evidence = {src: 'fixture', as_of: null, observations: []}
  const page = offset => buildToolResult({...flips, filler: Array.from({length: 40}, () => pad)}, evidence, offset).structuredContent
  const first = page(0)
  assert.ok(first.page.nextOffset < 8)
  assert.deepEqual(first.crossHouse.map(r => r.item), first.board.rows.map(r => r[0]))
  for (const row of first.crossHouse) {
    for (const key of ['buyPrice', 'sellPrice', 'breakEvenCopper', 'stopCopper', 'unitsToBuy']) assert.ok(row[key] > 0, key)
    assert.equal(typeof row.recommendBuy, 'boolean')
    assert.equal(row.vendorBuy.copper, 90)
  }
  const second = page(first.page.nextOffset)
  assert.equal(second.crossHouse[0].item, first.crossHouse[first.page.nextOffset].item, 'the next page has the full rows')
  assert.ok(second.crossHouse[0].buy)
})

test('flip rows use every name source in the asked language', () => {
  const f = auctions([], {scan: [lot(FISH, 100)]})
  f.snapshot.auctionItems = {vendor: {[FISH]: [500, null, 0]}, itemNames: {[FISH]: 'Fixture Fish'}}
  const db = {foreverItems: {}, items: {[FISH]: {n: 'Fixture Fish', zn: '样例鱼'}}}
  const name = lang => liveQuery(f.snapshot, f.live, 'vendor_flips', {lang}, now, db).buyAndVendor.items[0].name
  assert.deepEqual([name('zh'), name('en')], ['样例鱼', 'Fixture Fish'])
})

test('listings filters by item, by ID or by name, and says when nothing matches', () => {
  const f = auctions([listed(FISH, 5, 500), listed(ARROW, 5, 500)], {posts: {[FISH]: [[now - 500, 100, 5]], [ARROW]: [[now - 500, 100, 5]]},
    pending: {notices: [], owned: [], lots: []},
    results: [FISH, ARROW].map(item => ({item, status: 'sold', quantity: 1, gross: 100, at: now - 600, house: 'faction'}))})
  f.snapshot.auctionItems = {itemNames: {[FISH]: 'Fixture Fish: Large', [ARROW]: 'Fixture Arrow'}, itemNamesZh: {[FISH]: '样例：大鱼'}}
  const read = item => liveQuery(f.snapshot, f.live, 'my_auctions', {lang: 'en', item}, now)
  for (const item of [FISH, String(FISH), 'fixture fish: large', '样例:大鱼']) {
    const out = read(item)
    assert.deepEqual([out.listings, out.recentResults, out.sellThrough, out.recentPostings].map(rows => rows.map(r => r.item)), [[FISH], [FISH], [FISH], [FISH]], String(item))
    assert.deepEqual(Object.keys(out.accountPostingUnits), [String(FISH)])
    assert.deepEqual(out.itemFilter, {items: [FISH]})
  }
  assert.deepEqual([read('no such item').listings, read('no such item').itemFilter.items], [[], []])
  assert.match(read('no such item').itemFilter.why, /No item/)
  const {auctionPending, ...others} = f.live.characters[id].sections
  f.live.characters[id].sections = others
  assert.deepEqual(read(FISH).listings.map(r => r.item), [FISH], 'a section that was never read stays absent')
  f.live.characters[id].sections = {...others, auctionPending}
  // The mail notice of a sale carries a name only.
  f.live.characters[id].sections.auctionPending.data.notices.push({name: 'Fixture Fish: Large', at: now - 300}, {name: 'Fixture Arrow', at: now - 300})
  assert.deepEqual(read(FISH).pendingSales.items.map(r => r.name), ['Fixture Fish: Large'])
  for (const item of [undefined, '', '0', 0]) assert.deepEqual([read(item).listings.length, read(item).itemFilter], [2, undefined])
})

test('each direction has its own list, passes first, then the near misses with the reason', () => {
  const pass = flipsFor().byDirection
  assert.equal(pass.columns.length, pass.neutral_to_faction[0].length)
  assert.deepEqual(pass.neutral_to_faction, [[1, 'Item 1', '1s', '2s', '90c', 10, 1.2, 10, 'passes']])
  assert.deepEqual(pass.faction_to_neutral, [])
  const full = flipsFor({sell: {totalUnits: 151}})
  assert.deepEqual(full.byDirection.neutral_to_faction, [[1, 'Item 1', '1s', '2s', '90c', 10, 3.02, 0, 'oversupplied']])
  assert.ok(full.rejected.every(row => !('near' in row)))
  // A gap without sales, or one that hardly pays, is not a near miss.
  for (const options of [{disagreement: true}, {liquidity: {salesPerDay: null, salesBasis: 'none'}}, {days: flat(108)}]) {
    assert.deepEqual(flipsFor(options).byDirection.neutral_to_faction, [])
  }
})

// One pile of 100 fish: in the bags at the last logout, then posted, then sold and collected.
const iso = at => new Date(at * 1000).toISOString()
const at = (data, eventTime = now - 60) => ({...sec(data), eventTime})
function worth({cash = 5000, bags = [], bagsAt = now - 60, listings, listedAt = now - 200, results = [], saved = {[FISH]: {bags: {unbound: 100}}}, scan = [lot(FISH, 100)],
  vendor = {}, goal, sections = {}, history} = {}) {
  const snapshot = {characters: [{id, postingAccount: 'a', faction: 'Alliance', context: {saved_at: {bindings: iso(now - 7200)}, money: 5000, bindings: saved}}],
    auctionPostings: {a: {[FISH]: [[now - 300, 100, 100]]}}, auctionItems: {vendor}, ...(goal ? {goals: {gold_target_copper: goal}} : {})}
  const live = {currentCharacter: id, characters: {[id]: {sections: {player: at({money: cash}, bagsAt), bags: at({money: cash, items: bags}, bagsAt),
    ahScan: sec({at: now - 120, market: 'faction', items: scan}), auctions: at({houses: {faction: {at: listedAt, items: listings ?? []}}}, listedAt),
    auctionResults: sec({items: results}), ...sections}}}, ...(history ? {priceHistory: {[id]: {faction: history}}} : {})}
  return {net: contextQuery(snapshot, live, 'net_worth', {id, lang: 'en'}, now), mine: liveQuery(snapshot, live, 'my_auctions', {lang: 'en'}, now)}
}
const pile = listed(FISH, 100, 10000)
const sale = {status: 'sold', item: FISH, name: 'Fish', quantity: 100, gross: 10000, net: 9500, house: 'faction', at: now - 100, seenListedAt: now - 200}

test('a pile counts once in net worth, wherever its newest read finds it', () => {
  const parts = options => { const {net} = worth(options); return [net.cash_copper, net.auctions_copper, net.inventory_copper, net.total_copper] }
  assert.deepEqual(parts({bags: [[FISH, 100]], bagsAt: now - 7200}), [5000, 0, 10000, 15000], 'in the bags')
  assert.deepEqual(parts({listings: [pile]}), [5000, 10000, 0, 15000], 'posted')
  assert.deepEqual(parts({cash: 14500}), [14500, 0, 0, 14500], 'sold and collected, listing gone')
  assert.deepEqual(parts({cash: 14500, listings: [pile], results: [sale]}), [14500, 0, 0, 14500], 'sold, listing read before the sale')
  assert.deepEqual(parts({listings: [pile], results: [sale], sections: {mail: sec({mails: [{kind: 'auction', money: 9500, days: 29, items: []}]})}}),
    [5000, 0, 0, 14500], 'the gold is still in the mailbox')
  // A place that was not read again keeps its saved count.
  assert.deepEqual(parts({saved: {[FISH]: {bags: {unbound: 60}, bank: {unbound: 40}}}}), [5000, 0, 4000, 9000])
  // Bound units stay out of a newer count, and an item only seen live needs a known binding.
  assert.equal(parts({bags: [[FISH, 30]], saved: {[FISH]: {bags: {bound: 10, unbound: 20}}}})[2], 2000)
  assert.equal(parts({bags: [[ARROW, 10]], scan: [lot(ARROW, 50)], saved: {}, vendor: {[ARROW]: [1, 5, 0]}})[2], 500)
  assert.equal(parts({bags: [[ARROW, 10]], scan: [lot(ARROW, 50)], saved: {}, vendor: {[ARROW]: [1, 5, 1]}})[2], 0)
})

test('a listing with a later result is not open any more', () => {
  const rows = options => { const {mine} = worth(options), [m] = mine.sellThrough; return [mine.listings.length, m.listed, m.open, m.sold, m.expired + m.cancelled] }
  assert.deepEqual(rows({listings: [pile], results: [sale]}), [0, 100, 0, 100, 0])
  assert.deepEqual(rows({listings: [pile, pile], results: [sale]}), [1, 200, 100, 100, 0], 'one result ends one listing')
  assert.deepEqual(rows({listings: [pile], results: [{...sale, status: 'expired', gross: undefined, net: undefined}]}), [0, 100, 0, 0, 100])
  // Not this listing: an older sale, another price, another size, the other house, a purchase.
  for (const other of [{deliveredAt: now - 300}, {seenListedAt: now - 9000}, {gross: 9000}, {quantity: 50, gross: 5000}, {house: 'neutral'}, {status: 'bought'}]) {
    assert.equal(rows({listings: [pile], results: [{...sale, ...other}]})[0], 1, JSON.stringify(other))
  }
})

test('a goal is reached only by cash, vendor value and what recent sales support', () => {
  const SWORD = 505, swords = {saved: {[SWORD]: {bags: {unbound: 2}}}, bags: [[SWORD, 2]], listings: [listed(SWORD, 1, 5000000)], cash: 50000,
    scan: [lot(SWORD, 5000000, 1)], vendor: {[SWORD]: [1000, null, 2]}, goal: 15000000}
  const {net} = worth(swords)
  assert.equal(net.total_copper, 15050000)
  assert.equal(net.proven.copper, 53000)
  assert.deepEqual([net.goal.percent, net.goal.remaining_copper, net.goal.lower_bound], [0.4, 14947000, true])
  assert.notEqual(net.goal.eta_days, 0)
  // Two sold in the last day support what the window holds, at the lower price and after the cut.
  const sold = {status: 'sold', item: FISH, name: 'Fish', quantity: 1, gross: 100, net: 95, house: 'faction', seenListedAt: now - 86400, at: now - 43200}
  const some = worth({listings: [pile], results: [sold, sold], goal: 100000}).net
  assert.equal(some.proven.auction_copper, 6 * 95)
  assert.equal(some.proven.copper, 5000 + 6 * 95)
  const oneReceipt = worth({listings: [pile], results: Array(60).fill(sold), goal: 14500}).net
  assert.ok(oneReceipt.goal.remaining_copper > 0)
  const distinct = Array.from({length: 60}, (_, i) => ({...sold, at: sold.at - i * 60}))
  const plenty = worth({listings: [pile], results: distinct, goal: 14500}).net
  assert.deepEqual([plenty.proven.copper, plenty.goal.percent, plenty.goal.remaining_copper], [14500, 100, 0])
})

test('the Syndicator file date never dates cash that a character record also holds', () => {
  const cash = (sections, more = {}) => contextQuery({characters: [{id, context: {money: 777, saved_at: {bindings: iso(now - 100)}, bindings: {}}, ...more}]},
    {currentCharacter: id, characters: {[id]: {sections}}}, 'net_worth', {id, lang: 'en'}, now)
  assert.equal(cash({player: at({money: 50000}, now - 5000)}).cash_copper, 50000)
  assert.equal(cash({}, {copper: 600, cashSource: 'SavedVariables:ForeverLink identity', cashAt: iso(now - 9000)}).cash_copper, 600)
  assert.equal(cash({}).cash_copper, 777)
})

test('region caps speculative volume without overriding covered personal sales', () => {
  const own = {sold: 120, sales: 80, days: 6, exposure: 4, receipts: 4, repeat: 60}
  const estimate = regionPerDay => expectedSales({own, regionPerDay, dropsPerDay: 480, scans: 8, units: 200, listings: 8})
  assert.equal(estimate(1).salesPerDay, estimate(null).salesPerDay)
  assert.equal(expectedSales({own: {...own, exposure: 3}, regionPerDay: 1}).salesPerDay, 20)
  assert.equal(estimate(1).marketSalesPerDay, 1)
  assert.ok(estimate(0).salesPerDay > 0)
  assert.ok(estimate(null).salesPerDay > 0)
  assert.equal(expectedSales({own: {...own, sold: 3, sales: 3}, regionCap: 0.71, dropsPerDay: 100}).salesPerDay, 0.71)
})

test('future delivery timestamps never give mail more weight than a sale just now', () => {
  const sale = deliveredAt => ownOutcomes({results: [{item: 1, house: 'faction', status: 'sold', quantity: 1,
    at: now, deliveredAt}]}, 'faction', 1, now)
  assert.deepEqual(sale(now + 3600), sale(now))
})

test('removal churn widens uncertainty', () => {
  let rate = 0, width = 0
  for (const dropsPerDay of [120, 1000, 5000]) {
    const r = expectedSales({dropsPerDay, units: 20, listings: 5})
    assert.ok(r.salesPerDay >= rate && r.salesPerDay > 0)
    assert.ok(r.dailyRange[1] - r.dailyRange[0] > width)
    rate = r.salesPerDay
    width = r.dailyRange[1] - r.dailyRange[0]
  }
})
