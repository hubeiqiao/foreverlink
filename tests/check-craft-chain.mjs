// node tests/check-craft-chain.mjs: reagents are costed through the player's own recipes (ore -> bar -> tube).
import assert from 'node:assert/strict'
import { liveQuery } from '../server/live-tools.mjs'

const now = 1796450000
const knownBinding = {4: [null, null, 0]}
const prices = [
  {id: 1, min: 100, ageDays: 0},   // ore
  {id: 2, min: 500, ageDays: 0},   // bar on the auction house (smelting 2 ore is cheaper)
  {id: 3, min: 5000, ageDays: 0},  // tube on the auction house
  {id: 4, min: 20000, ageDays: 0}, // product
  {id: 5, min: 50, ageDays: 0},    // flux
]
const recipe = (id, name, item, mats, min = 1) => ({id, name, item, min, max: min, mats})
const live = {currentCharacter: 'c1', heartbeat: {at: now}, characters: {c1: {
  sections: {ahScan: {data: {at: now, market: 'faction', items: prices.map(p => [p.id, p.min, 100, 100, p.min, [[p.min, 100]]])}}, bags: {eventTime: now, data: {items: []}}},
  recipes: {
    Mining: {eventTime: now, source: 'general.log', data: {recipes: [recipe(10, 'Smelt Bar', 2, [[1, 2]])]}},
    Engineering: {eventTime: now, source: 'general.log', data: {recipes: [
      recipe(11, 'Tube', 3, [[2, 2], [5, 1]]),
      recipe(12, 'Gadget', 4, [[3, 1], [2, 1]]),
    ]}},
  }, events: [], errors: [], unavailable: {}}}}

const r = liveQuery({characters: [], auctionItems: {vendor: knownBinding}}, live, 'craft_plan', {recipe: 'Gadget', lang: 'en'}, now)
const g = r.plans[0]
// Bar: smelt 2 ore = 200 < 500 on AH. Tube: 2 bars (400) + flux 50 = 450 < 5000.
assert.deepEqual(g.reagents.map(m => [m.item, m.unitCost.copper, m.unitCost.source]), [[3, 450, 'craft'], [2, 200, 'craft']])
assert.equal(g.reagents[0].unitCost.craftWith, 'Tube')
assert.deepEqual(g.rawMaterials.map(m => [m.item, m.need]).sort(), [[1, 6], [5, 1]])
assert.equal(g.copper.allReagentsCost, 650)
assert.equal(g.copper.profitIfBuyingAllReagents, Math.floor(20000 * 0.95) - 650)
// A recipe bound to one place is skipped, both as a plan and as an intermediate, unless asked for.
live.characters.c1.recipes.Mining.data.recipes[0].name = 'Smelt Dark Iron'
const nb = liveQuery({characters: [], auctionItems: {vendor: knownBinding}}, live, 'craft_plan', {recipe: 'Gadget', lang: 'en'}, now).plans[0]
assert.equal(nb.reagents[1].unitCost.source, 'auction')
assert.ok(!liveQuery({characters: [], auctionItems: {vendor: knownBinding}}, live, 'craft_plan', {lang: 'en'}, now).plans.some(p => p.recipe === 'Smelt Dark Iron'))
const wb = liveQuery({characters: [], auctionItems: {vendor: knownBinding}}, live, 'craft_plan', {recipe: 'Smelt', includeLocationBound: true, lang: 'en'}, now).plans[0]
assert.equal(wb.onlyAt, 'the Black Forge in Blackrock Depths')
// Legacy merchant discount lowers vendor-bought reagent costs.
{
  const v = structuredClone(live)
  v.characters.c1.recipes = {Engineering: {eventTime: now, source: 'general.log', data: {recipes: [recipe(20, 'Bolt', 4, [[6, 1]])]}}}
  v.characters.c1.sections.legacy = {eventTime: now, data: {trees: [{name: '专业', nodes: [{name: '以物易物', rank: 2, max: 2, desc: '使所有商人出售物品的金币价格降低10%。'}]}]}}
  const snap = {characters: [{id: 'c1', market: null, savedRecipes: {vendor: {6: [10, 1000, 0]}, professions: {}}}]}
  const bolt = liveQuery(snap, v, 'craft_plan', {id: 'c1', recipe: 'Bolt', lang: 'en'}, now)
  assert.deepEqual(bolt.plans[0].reagents[0].unitCost, {copper: 900, source: 'vendor'})
  assert.match(bolt.assumptions.merchantDiscount, /^10% off/)
}
// Neutral auction house: its own scan and live reads, 15% cut, faction-priced reagents; saved Auctionator fills gaps only.
{
  const n = structuredClone(live)
  n.characters.c1.recipes.Mining.data.recipes[0].name = 'Smelt Bar'
  n.characters.c1.sections.ahScan.data.items = n.characters.c1.sections.ahScan.data.items.filter(x => x[0] !== 4)  // product priced by the faction full scan only
  n.characters.c1.sections.pricesNeutral = {eventTime: now, data: {market: 'neutral', prices: [{id: 4, min: 30000, ageDays: 0}, {id: 2, min: 1}]}}
  const snap = {auctionItems: {vendor: knownBinding}, markets: {m1: {4: {copper: 1, scanDay: '2026-12-05'}, 9: {copper: 77, scanDay: '2026-12-05'}}},
    characters: [{id: 'c1', market: 'm1', savedRecipes: {vendor: {}, professions: {}, ahScan: {at: now + 1, prices: Object.fromEntries(prices.map(p => [p.id, [p.min, 100, 100, p.min, [[p.min, 100]]]]))}, ahScanNeutral: {at: now - 864, prices: {3: [9999, 2, 2, 9999, [[9999, 2]]]}}}}]}
  const p = liveQuery(snap, n, 'craft_plan', {id: 'c1', recipe: 'Gadget', lang: 'en', sort: 'neutral'}, now)
  const x = p.plans[0]
  assert.equal(x.product.auction.copper, 20000)  // saved Auctionator's same-day 1c (maybe a neutral price) did not beat the full scan
  assert.equal(x.product.neutralAuction.copper, 30000)
  assert.equal(x.copper.allReagentsCost, 650)  // neutral bar price (1c) is not used for buying
  assert.equal(x.copper.neutralProfitBuyingAll, Math.floor(30000 * 0.85) - 650)
  assert.match(p.assumptions.neutralAuctionHouse, /15%/)
}
// Reads made before any auction house was opened this session may hold neutral prices: they only fill gaps.
{
  const s = structuredClone(live)
  s.characters.c1.recipes.Mining.data.recipes[0].name = 'Smelt Bar'
  s.characters.c1.sections.pricesSaved = {eventTime: now, data: {market: 'saved', prices: [{id: 4, min: 1, ageDays: 0}, {id: 7, min: 33, ageDays: 0}]}}
  s.characters.c1.sections.ahScan.data.items = s.characters.c1.sections.ahScan.data.items.filter(x => x[0] !== 4)
  const snap = {characters: [{id: 'c1', market: null, savedRecipes: {vendor: {}, professions: {}, ahScan: {at: now + 1, prices: Object.fromEntries(prices.map(p => [p.id, [p.min, 100, 100, p.min, [[p.min, 100]]]]))}}}]}
  const x = liveQuery(snap, s, 'craft_plan', {id: 'c1', recipe: 'Gadget', lang: 'en'}, now).plans[0]
  assert.equal(x.product.auction.copper, 20000)
  // A 'prices' section not labelled as read at the faction house (older addons) does not count as faction prices either.
  const o = structuredClone(s)
  delete o.characters.c1.sections.pricesSaved
  o.characters.c1.sections.prices = {eventTime: now, data: {prices: [{id: 4, min: 1, ageDays: 0}]}}
  assert.equal(liveQuery(snap, o, 'craft_plan', {id: 'c1', recipe: 'Gadget', lang: 'en'}, now).plans[0].product.auction.copper, 20000)
}
console.log('craft chain ok: gadget costs', g.copper.allReagentsCost)
