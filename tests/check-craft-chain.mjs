// node tests/check-craft-chain.mjs: reagents are costed through the player's own recipes (ore -> bar -> tube).
import assert from 'node:assert/strict'
import { liveQuery } from '../live-tools.mjs'

const now = 1796450000
const prices = [
  {id: 1, min: 100, ageDays: 0},   // ore
  {id: 2, min: 500, ageDays: 0},   // bar on the auction house (smelting 2 ore is cheaper)
  {id: 3, min: 5000, ageDays: 0},  // tube on the auction house
  {id: 4, min: 20000, ageDays: 0}, // product
  {id: 5, min: 50, ageDays: 0},    // flux
]
const recipe = (id, name, item, mats, min = 1) => ({id, name, item, min, max: min, mats})
const live = {currentCharacter: 'c1', heartbeat: {at: now}, characters: {c1: {
  sections: {prices: {eventTime: now, data: {prices}}, bags: {eventTime: now, data: {items: []}}},
  recipes: {
    Mining: {eventTime: now, source: 'general.log', data: {recipes: [recipe(10, 'Smelt Bar', 2, [[1, 2]])]}},
    Engineering: {eventTime: now, source: 'general.log', data: {recipes: [
      recipe(11, 'Tube', 3, [[2, 2], [5, 1]]),
      recipe(12, 'Gadget', 4, [[3, 1], [2, 1]]),
    ]}},
  }, events: [], errors: [], unavailable: {}}}}

const r = liveQuery({characters: []}, live, 'craft_plan', {recipe: 'Gadget', lang: 'en'}, now)
const g = r.plans[0]
// Bar: smelt 2 ore = 200 < 500 on AH. Tube: 2 bars (400) + flux 50 = 450 < 5000.
assert.deepEqual(g.reagents.map(m => [m.item, m.unitCost.copper, m.unitCost.source]), [[3, 450, 'craft'], [2, 200, 'craft']])
assert.equal(g.reagents[0].unitCost.craftWith, 'Tube')
assert.deepEqual(g.rawMaterials.map(m => [m.item, m.need]).sort(), [[1, 6], [5, 1]])
assert.equal(g.copper.allReagentsCost, 650)
assert.equal(g.copper.profitIfBuyingAllReagents, Math.floor(20000 * 0.95) - 650)
// A recipe bound to one place is skipped, both as a plan and as an intermediate, unless asked for.
live.characters.c1.recipes.Mining.data.recipes[0].name = 'Smelt Dark Iron'
const nb = liveQuery({characters: []}, live, 'craft_plan', {recipe: 'Gadget', lang: 'en'}, now).plans[0]
assert.equal(nb.reagents[1].unitCost.source, 'auction')
assert.ok(!liveQuery({characters: []}, live, 'craft_plan', {lang: 'en'}, now).plans.some(p => p.recipe === 'Smelt Dark Iron'))
const wb = liveQuery({characters: []}, live, 'craft_plan', {recipe: 'Smelt', includeLocationBound: true, lang: 'en'}, now).plans[0]
assert.equal(wb.onlyAt, 'the Black Forge in Blackrock Depths')
console.log('craft chain ok: gadget costs', g.copper.allReagentsCost)
