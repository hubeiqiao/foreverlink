import assert from 'node:assert/strict'
import { liveQuery } from '../server/live-tools.mjs'

const now = Date.UTC(2026, 11, 5, 1) / 1000
const day = Math.floor(now / 86400)
const faction = {at: now - 3601, market: 'faction', items: [[1, 100, 2, 6, 5000, [[100, 2], [150, 4]]]], ref: [[2, 20, 5]]}
const neutral = {at: now - 5, market: 'neutral', items: [[1, 470, 1, 1, 470, [[470, 1]]]], ref: []}
const snap = {characters: [{id: 'fixture-owner', market: 'm', savedRecipes: {itemNamesZh: {1: '矿石'}, itemNames: {1: 'Ore'},
  vendor: {1: [200, null, 0], 2: [200, null, 0], 3: [2000, null, 0]},
  ahScan: {at: now - 4000, prices: {1: [79, 50], 2: [19, 50]}}}}],
  markets: {m: {1: {copper: 450, scanDay: '2026-12-04'}}}, auctionHistory: {m: {1: [[day, 450, null, 5]]}}}
const live = {currentCharacter: 'fixture-owner', characters: {'fixture-owner': {sections: {ahScan: {data: faction}, ahScanNeutral: {data: neutral}},
  recipes: {Engineering: {data: {recipes: [{id: 1, item: 3, name: 'Craft', min: 1, mats: [[1, 3]]}, {id: 2, item: 3, name: 'Reference', min: 1, mats: [[2, 1]]}]}}}}},
  priceHistory: {'fixture-owner': {faction: {1: [[day - 7, 80, 100, 10], [day, 100, 5000, 6]]}, neutral: {1: [[day, 470, 470, 1]]}}}}
const query = (name, args) => liveQuery(snap, live, name, args, now)
const craft = () => query('craft_plan', {recipe: 'Craft'}).plans[0]
const checks = {
  depth() {
    const p = craft()
    assert.equal(p.reagents[0].auction.kind, 'lowest')
    assert.equal(p.reagents[0].auction.copper, 100)
    assert.equal(p.reagents[0].auction.unitsAtLowest, 2)
    assert.equal(p.reagents[0].costForNeed, 350)
    assert.equal(p.copper.allReagentsCost, 350)
    assert.equal(query('craft_plan', {recipe: 'Craft', quantity: 3}).plans[0].reagents[0].costForNeed, null)
  },
  reference() {
    const p = query('craft_plan', {recipe: 'Reference'}).plans[0]
    assert.equal(p.reagents[0].auction.kind, 'reference')
    assert.equal(p.reagents[0].unitCost, null)
    assert.ok(!p.copper)
    assert.ok(!query('vendor_flips', {}).buyAndVendor.items.some(x => x.item === 2))
    const fallback = structuredClone(snap)
    fallback.markets.m[2] = {copper: 21, scanDay: '2026-12-05'}
    const quote = liveQuery(fallback, live, 'craft_plan', {recipe: 'Reference'}, now).plans[0].reagents[0].auction
    assert.deepEqual([quote.kind, quote.house, quote.copper], ['lowest', 'house-unknown', 21])
  },
  history() {
    const h = query('price_history', {item: '矿石'})
    assert.equal(h.item, 1)
    assert.equal(query('price_history', {item: 'Ore'}).item, 1)
    assert.deepEqual(Object.keys(h.series), ['faction', 'neutral', 'house-unknown'])
    assert.deepEqual(h.series.faction.days.map(x => x.lowest), [80, 100])
    assert.equal(h.series.faction.change7dCopper, 20)
    assert.equal(h.series['house-unknown'].days[0].units, 5)
    assert.equal(h.series.neutral.latest.depth[0][0], 470)
    assert.ok(h.warnings.some(w => w.code === 'source_disagreement'))
  },
  guard() {
    assert.deepEqual(craft().warnings.map(w => w.code).sort(), ['insufficient_at_lowest', 'sell_through_unknown', 'source_disagreement', 'stale_price'])
    assert.equal(craft().verdict, 'verify_prices')
    const flip = query('vendor_flips', {}).buyAndVendor.items.find(x => x.item === 1)
    assert.equal(flip.recommendBuy, false)
    assert.ok(flip.warnings.some(w => w.code === 'stale_price'))
    assert.equal(query('vendor_flips', {}).crossHouse[0].recommendBuy, false)
  },
  myAuctions() {
    const own = structuredClone(live)
    const sections = own.characters['fixture-owner'].sections
    sections.auctions = {data: {houses: {faction: {at: now, items: [{item: 1, quantity: 2, unitBuyout: 150, timeLeft: 3}]}}}}
    sections.auctionResults = {data: {items: [
      {item: 1, house: 'faction', status: 'sold', quantity: 2, gross: 300, net: 290, at: now - 100, seenListedAt: now - 1000},
      {item: 1, house: 'faction', status: 'expired', quantity: 4, depositLost: 25, at: now - 50},
      {item: 1, house: 'faction', status: 'cancelled', quantity: 2, at: now - 50},
      {item: 1, house: 'house-unknown', status: 'sold', quantity: 6, net: 2000, at: now},
    ]}}
    const saved = {...snap, characters: [{...snap.characters[0], postingAccount: 'a'}],
      auctionPostings: {a: {1: [[now - 3700, 150, 2]]}}}
    const r = liveQuery(saved, own, 'my_auctions', {lang: 'en'}, now)
    assert.equal(r.listings[0].vsLowestCopper, 50)
    assert.equal(r.recentResults.length, 4)
    const m = r.sellThrough.find(x => x.house === 'faction')
    assert.deepEqual([m.listed, m.sold, m.expired, m.cancelled, m.sellThroughRate], [10, 2, 4, 2, 0.25])
    assert.deepEqual([m.medianTimeToSellSeconds, m.netCopper, m.knownDepositsLostCopper, m.marketUnitsDropped], [3600, 290, 25, 4])
    assert.equal(r.sellThrough.find(x => x.house === 'house-unknown').sellThroughRate, null)
  },
  craftSellThrough() {
    assert.ok(craft().warnings.some(w => w.code === 'sell_through_unknown'))
    const own = structuredClone(live)
    own.characters['fixture-owner'].sections.auctionResults = {data: {items: [
      {item: 3, house: 'faction', status: 'expired', quantity: 3, at: now},
      {item: 3, house: 'faction', status: 'sold', quantity: 1, net: 200, at: now},
    ]}}
    const p = liveQuery(snap, own, 'craft_plan', {recipe: 'Craft'}, now).plans[0]
    assert.equal(p.product.sellThrough.faction.sellThroughRate, 0.25)
    assert.ok(p.warnings.some(w => w.code === 'sell_through_low'))
  },
}
for (const key of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(checks)) {
  checks[key]()
  console.log('auction', key, 'passed')
}
