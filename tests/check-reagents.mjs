// node tests/check-reagents.mjs: every reagent states its quantity, an unreadable count is never shown
// as one, and reagent cost is the sum of quantity times unit price (enchants have no product item).
// Enchant recipes carry their verified effect, never one inferred from the name.
import assert from 'node:assert/strict'
import { liveQuery } from '../server/live-tools.mjs'
import { UNKNOWN_EFFECT } from '../server/enchant-effects.mjs'

const now = Date.UTC(2026, 11, 9, 20) / 1000
const SOUL_DUST = 11083, MYSTIC = 11134, LRS = 11178, DREAM = 11176, GNE = 11175, LAE = 10998, LNE = 11174
const listed = [[SOUL_DUST, 300], [MYSTIC, 450], [LRS, 1200], [DREAM, 400], [GNE, 900]]
const live = {currentCharacter: 'c1', heartbeat: {at: now}, characters: {c1: {
  sections: {ahScan: {data: {at: now - 60, market: 'faction', items: listed.map(([id, p]) => [id, p, 50, 50, p, [[p, 50]]])}},
    bags: {eventTime: now, data: {items: []}}},
  recipes: {Enchanting: {eventTime: now, source: 'general.log', data: {recipes: [
    // Enchant recipes have no product item. The second boots reagent count was unreadable (0 or missing).
    {id: 13637, name: 'Enchant Boots - Lesser Agility', mats: [[SOUL_DUST, 1], [MYSTIC, 0]]},
    {id: 13419, name: 'Enchant Cloak - Minor Agility', mats: [[SOUL_DUST], [MYSTIC, 2]]},
    {id: 13882, name: 'Enchant Cloak - Lesser Agility', mats: [[LNE, 1]]},
    {id: 13941, name: 'Enchant Chest - Stats', mats: [[LRS, 1], [DREAM, 3], [GNE, 2]]},
  ]}}}, events: [], errors: [], unavailable: {}}}}
const snap = {characters: []}

// professions: quantity on every reagent, null when unreadable, and the recipe says so.
const prof = liveQuery(snap, live, 'professions', {lang: 'en'}, now).recipes.Enchanting.recipes
const boots = prof.find(r => r.name === 'Enchant Boots - Lesser Agility')
assert.deepEqual(boots.reagents.map(m => [m.item, m.quantity]), [[SOUL_DUST, 1], [MYSTIC, null]])
assert.ok(boots.reagents.every(m => Object.hasOwn(m, 'quantity')))
assert.equal(boots.reagentsComplete, false)
assert.equal(boots.reagentCostCopper, null)
assert.equal(prof.find(r => r.name === 'Enchant Cloak - Minor Agility').reagents[0].quantity, null)
const chest = prof.find(r => r.name === 'Enchant Chest - Stats')
assert.deepEqual(chest.reagents.map(m => [m.item, m.quantity, m.unitCopper, m.lineCopper]),
  [[LRS, 1, 1200, 1200], [DREAM, 3, 400, 1200], [GNE, 2, 900, 1800]])
assert.equal(chest.reagentCostCopper, 1200 + 3 * 400 + 2 * 900)
assert.equal(chest.reagentsComplete, true)

// craft_plan: the unreadable reagent stays in the list with an unknown need, and no total is given.
const plan = name => liveQuery(snap, live, 'craft_plan', {recipe: name, lang: 'en'}, now).plans[0]
const b = plan('Boots - Lesser Agility')
assert.deepEqual(b.reagents.map(m => [m.item, m.need]), [[SOUL_DUST, 1], [MYSTIC, null]])
assert.equal(b.reagentCostCopper, null)
assert.equal(b.reagentsComplete, false)
const c = plan('Chest - Stats')
assert.deepEqual(c.reagents.map(m => [m.item, m.need, m.costForNeed]), [[LRS, 1, 1200], [DREAM, 3, 1200], [GNE, 2, 1800]])
assert.equal(c.reagentCostCopper, 4200)
assert.equal(liveQuery(snap, live, 'craft_plan', {recipe: 'Chest - Stats', quantity: 2}, now).plans[0].reagentCostCopper, 8400)

// Synthetic effect table: the names say Minor and Lesser, the amounts do not follow them.
const agility = amount => ({verified: true, effect: {stat: 'agility', amount}, text: `+${amount} Agility`, source: 'fixture'})
const db = {enchantEffects: {
  enchants: {247: agility(1), 849: agility(3), 8204: agility(4), 928: {verified: false, effect: null, text: null}},
  spells: {13419: {enchant: 247, slot: 'cloak', profession: 'enchanting'}, 13882: {enchant: 849, slot: 'cloak', profession: 'enchanting'},
    13637: {enchant: 8204, slot: 'boots', profession: 'enchanting'}, 13941: {enchant: 928, slot: 'chest', profession: 'enchanting'}}}}
const effects = rows => Object.fromEntries(rows.map(r => [r.name, [r.enchantId, r.effect ?? null, r.effectText]]))
assert.deepEqual(effects(liveQuery(snap, live, 'professions', {lang: 'en'}, now, db).recipes.Enchanting.recipes), {
  'Enchant Cloak - Minor Agility': [247, {stat: 'agility', amount: 1}, '+1 Agility'],
  'Enchant Cloak - Lesser Agility': [849, {stat: 'agility', amount: 3}, '+3 Agility'],
  'Enchant Boots - Lesser Agility': [8204, {stat: 'agility', amount: 4}, '+4 Agility'],
  'Enchant Chest - Stats': [928, null, UNKNOWN_EFFECT],
})
const plans = liveQuery(snap, live, 'craft_plan', {recipe: 'Cloak', lang: 'en'}, now, db).plans
assert.deepEqual(effects(plans.map(p => ({...p, name: p.recipe}))), {
  'Enchant Cloak - Minor Agility': [247, {stat: 'agility', amount: 1}, '+1 Agility'],
  'Enchant Cloak - Lesser Agility': [849, {stat: 'agility', amount: 3}, '+3 Agility'],
})
assert.deepEqual(plans.find(p => p.enchantId === 849).reagents.map(m => [m.item, m.need]), [[LNE, 1]])

// Shipped Forever data: verified values for 13882, 13637 and 13941; 13419 is disputed and stays unknown.
const shipped = effects(liveQuery(snap, live, 'professions', {lang: 'en'}, now).recipes.Enchanting.recipes)
assert.deepEqual(shipped['Enchant Cloak - Lesser Agility'], [849, {stat: 'agility', amount: 3}, '+3 Agility'])
assert.deepEqual(shipped['Enchant Boots - Lesser Agility'], [8204, {stat: 'agility', amount: 4}, '+4 Agility'])
assert.deepEqual(shipped['Enchant Chest - Stats'], [928, {stat: 'all_stats', amount: 3}, '+3 All Stats'])
assert.deepEqual(shipped['Enchant Cloak - Minor Agility'], [247, null, UNKNOWN_EFFECT])
console.log('reagents ok')
