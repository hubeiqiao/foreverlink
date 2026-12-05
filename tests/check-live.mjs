// node tests/check-live.mjs <live-state.json>: exercises the live tools on a synthetic state.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { liveQuery, feedStatus } from '../live-tools.mjs'

const live = JSON.parse(fs.readFileSync(process.argv[2]))
const snapshot = {characters: [{id: 'x-1', market: 'm', questieCompleted: [1, 2, 3]}], markets: {m: {'2452': {copper: 70, scanDay: '2020-01-01'}, '9999': {copper: 5, scanDay: '2026-12-01'}}}}
// The harness clock is fixed in 2026-12; pretend we query 10 s after the newest record.
const now = Math.max(...Object.values(live.characters['x-1'].sections).map(s => s.observedAt)) + 10
live.heartbeat.at = now - 5

const q = liveQuery(snapshot, live, 'quests', {}, now)
assert.equal(q.feed.status, 'live')
assert.equal(q.count, 2)
assert.deepEqual(q.readyToTurnIn, ['Bloodscalp Insight'])
assert.equal(q.quests[0].objectives[0].remaining, 7)
assert.equal(q.questieCompletedCount, 3)

const p = liveQuery(snapshot, live, 'professions', {}, now)
assert.equal(p.recipes.Alchemy.recipes[0].reagents[0].count, 1)
assert.equal(p.skills.list[0].name, 'Alchemy')

const d = liveQuery(snapshot, live, 'dungeon_log', {sinceMinutes: 10 ** 9}, now)
assert.equal(d.events.filter(e => e.kind === 'loot')[0].name, 'Bruiseweed')
assert.equal(d.events.filter(e => e.kind === 'encounter')[0].name, 'Onyxia')

const c = liveQuery(snapshot, live, 'craft_plan', {recipe: 'mana', quantity: 5}, now)
const plan = c.plans[0]
assert.equal(plan.recipe, 'Mana Potion')
// 5 crafts need 5 of each reagent; bags hold 10 Bruiseweed (2453) and 4 of 2452.
assert.deepEqual(plan.reagents.map(r => [r.item, r.need, r.have, r.toBuy]), [[2453, 5, 10, 0], [2452, 5, 4, 1]])
assert.equal(plan.canCraftNow, 4)
// Live Auctionator prices (120, 85, product 900) win over the old saved snapshot (70).
assert.equal(plan.reagents[1].unitPrice.copper, 85)
assert.deepEqual(plan.copper, {buyMissingReagents: 85, sellReagentsInsteadNet: Math.floor((120 * 5 + 85 * 5) * 0.95),
  sellProductsNet: Math.floor(900 * 5 * 0.95), profitVsSellingReagents: Math.floor(900 * 5 * 0.95) - Math.floor((120 * 5 + 85 * 5) * 0.95),
  profitIfBuyingAllReagents: Math.floor(900 * 5 * 0.95) - (120 * 5 + 85 * 5)})

// Status transitions.
const c1 = live.characters['x-1']
assert.equal(feedStatus(live, c1, now + 400).status, 'companion_offline')
assert.equal(feedStatus({...live, heartbeat: {at: now + 395, gameRunning: true}}, c1, now + 400).status, 'addon_silent')
assert.equal(feedStatus({...live, heartbeat: {at: now, gameRunning: false}}, c1, now).status, 'game_closed')
assert.equal(liveQuery(snapshot, null, 'quests', {id: 'x-1'}, now).status, 'unknown')

// Game closed, no live recipes: fall back to DungeonsForeverProf recipes and BagBrother bags from the snapshot.
const saved = {savedUTC: {'aaaa1111-BagBrother': '2026-12-04T23:37:00+00:00'}, markets: {m: {'2589': {copper: 10, scanDay: '2020-01-01'}, '2581': {copper: 50, scanDay: '2020-01-01'}}},
  characters: [{id: 'aaaa1111-bbbb2222', level: 59, market: 'm', bags: {0: [{slot: 1, id: 2589, count: 7}], 1: [{slot: 1, id: 2589, count: 3}]},
    savedRecipes: {source: 'DungeonsForeverProf SavedVariables', itemNames: {2589: 'Linen Cloth', 2581: 'Heavy Linen Bandage'},
      professions: {'first-aid': {name: 'First Aid', observedAt: 1796440000, learnedCount: 1, windowCount: 3,
        recipes: [{spell: 3276, name: 'Heavy Linen Bandage', item: 2581, min: 1, max: 1, mats: [[2589, 2]]}]}}}},
    {id: 'aaaa1111-cccc3333', level: 6, bags: {}}]}
const closed = {version: 1, characters: {}, heartbeat: {at: 1796450000, gameRunning: false}, currentCharacter: null}
const sp = liveQuery(saved, closed, 'professions', {}, 1796450005)
assert.equal(sp.character, 'aaaa1111-bbbb2222')
assert.equal(sp.recipes['First Aid'].source, 'savedvariables:DungeonsForeverProf')
assert.equal(sp.recipes['First Aid'].recipes[0].reagents[0].name, 'Linen Cloth')
assert.equal(sp.skills.status, 'unknown')
const sc = liveQuery(saved, closed, 'craft_plan', {recipe: 'bandage', quantity: 6}, 1796450005)
assert.equal(sc.bags.source, 'savedvariables:BagBrother')
assert.deepEqual(sc.plans[0].reagents.map(r => [r.need, r.have, r.toBuy]), [[12, 10, 2]])
assert.equal(sc.plans[0].canCraftNow, 5)
assert.equal(sc.plans[0].recipeSource, 'savedvariables:DungeonsForeverProf')
// A newer live capture of the same profession wins over the saved one.
const withLive = {...live, characters: {...live.characters, 'aaaa1111-bbbb2222': {recipes: {'First Aid': {eventTime: 1796449999, source: 'general.log',
  data: {count: 0, recipes: []}}}}}}
assert.equal(liveQuery(saved, withLive, 'professions', {id: 'aaaa1111-bbbb2222'}, 1796450005).recipes['First Aid'].count, 0)
console.log('saved fallback ok');
console.log('live tools ok:', q.count, 'quests,', c.plans.length, 'plan, profit', plan.copper.profitVsSellingReagents)
