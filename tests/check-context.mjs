import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contextQuery, contextToolNames } from '../server/context-tools.mjs'
import { handleMcp } from '../server/worker.mjs'
import { assembleState, callTool } from '../server/mcp-core.mjs'
import { expanded } from './provenance.mjs'

const now = 1800000000
const asOf = new Date((now - 1) * 1000).toISOString()
const id = 'test-owner'
const snapshot = {
  characters: [{id, job: 'HUNTER', level: 60, race: 'Human', faction: 'Alliance', market: 'm', postingAccount: 'posts',
    equipment: [{slot: 1, id: 10}], copper: 1000, questieCompleted: [7], context: {
      saved_at: {ledger: asOf, bindings: asOf, attune: asOf, runs: asOf},
      money: 2500,
      bindings: {12219: {bags: {bound: 1}}, 25: {bags: {unbound: 3, bound: 9}}, 26: {bank: {unbound: 2}},
        27: {mail: {unknown: 8}}},
      ledger: {entries: [{t: now-1200, kind: 'Looting', item: 25, gold_copper: 720},
        {t: now-900, kind: 'VendorRepairs', gold_copper: -20}, {t: now-400, kind: 'Taxis', gold_copper: -50},
        {t: now-31000, kind: 'Questing', quest: 42, gold_copper: 700}], daily: {}},
      runs: {entries: [{instance: 'Depths', enter: now-1500, leave: now-600},
        {instance: 'Depths', enter: now-450}], window: {entries: 2, minutes_until_next_slot: 0, complete: true}},
      attune: [{id: '20', name: 'Seal of Ascension', group: 'KEYS', percent: 50,
        next: [{type: 'Item', name: 'Seal of Ascension', location: 'Depths', wowhead: 12344}]}],
      reputation: [{id: 529, name: 'Argent Dawn', standing: 4, min: 0, max: 3000, value: 1000}],
    }}, {id: 'test-alt', copper: 9999}],
  goals: {gold_target_copper: 10000, priorities: ['rep', 'gold', 'gear']},
  // The client may report a stack per unit or in total. The own post settles it.
  auctionPostings: {posts: {25: [[now-600, 80, 2]]}},
  auctionItems: {itemNames: {25: 'Cloth', 26: 'Vendor trash', 12219: 'Unadorned Seal of Ascension'},
    itemNamesZh: {25: '布'}, vendor: {26: [5]}},
  markets: {m: {25: {copper: 50, scanDay: new Date(now * 1000).toISOString().slice(0, 10)}}},
  factions: {529: '银色黎明'},
  rep_quests: [
    {ids: [5], side: 'both', level: 1, rep: {529: 200, 92: -300}, finish: [66], requirements: [{item: 25, qty: 2}]},
    {ids: [6], level: 61, rep: {529: 300}},
    {ids: [7], level: 1, rep: {529: 300}},
    {ids: [8], level: 1, rep: {529: 300}, side: 'horde'},
  ],
  quest_rewards: {42: {choice_count: 0, items: [20]}},
}
const live = {currentCharacter: 'test-alt', characters: {[id]: {sections: {
  auctions: {data: {houses: {faction: {at: now-2, items: [{item: 25, quantity: 2, buyout: 160, unitBuyout: 80}]}}}},
  quests: {eventTime: now-1, data: {quests: [{id: 42, title: 'Ready', readyForTurnIn: true, zone: 'Depths', rewardMoney: 700},
    {id: 43, title: 'Failed', readyForTurnIn: true, failed: true}]}},
  rep: {eventTime: now, data: {factions: [{id: 529, name: 'Argent Dawn', label: 'Friendly', min: 3000,
    max: 9000, value: 3300}]}},
}}}}
const db = {source: 'QuestieDB (Forever) TOC data', items: {12344: {n: 'Seal of Ascension'}},
  quests: {5: {n: 'Cloth turn-in'}, 42: {n: 'Ready'}}, npcs: {66: {n: 'Keeper', at: ['Depths', 20, 30]}}}
const gear = {items: {10: ['Old helm', 2, 10, 1, 4, 2, 'Head', ''],
  20: ['New helm', 3, 50, 60, 4, 2, 'Head', 'Depths']}}
const call = (name, args = {}) => contextQuery(snapshot, live, name, args, now, db, gear)

test('Questie reputation merges turn-ins, filters eligibility and prefers the quest log', () => {
  const save = structuredClone(snapshot)
  const state = structuredClone(live)
  save.characters[0].questieCompleted.push(5402, 6001)
  save.rep_quests = [{ids: [5402], side: 'both', faction: 529, rep: {}, requirements: [{item: 25, qty: 2}]}]
  state.characters[id].sections.quests.data.quests.push({id: 5402, title: 'Scourgestones'})
  state.characters[id].sections.rep.data.factions.push({id: 576, name: 'Timbermaw Hold', standing: 4},
    {id: 59, name: 'Thorium Brotherhood', standing: 4})
  const quests = {...db.quests,
    5402: {n: 'Scourgestones', rl: 50, repeatable: true, rp: [[529, 25], [92, -10]]},
    8466: {n: 'Feathers', rl: 45, repeatable: true, rp: [[576, 50]]},
    6005: {n: 'Dark Iron', rl: 60, repeatable: true, rp: [[59, 50]]},
    6001: {n: 'Completed', rp: [[529, 5000]]},
    6002: {n: 'High level', rl: 61, rp: [[529, 5000]]},
    6003: {n: 'Wrong race', r: 178, rp: [[529, 5000]]},
    6004: {n: 'Wrong class', c: 128, rp: [[529, 5000]]},
  }
  for (let i = 1; i <= 6; i++) quests[6100 + i] = {n: 'Eligible', rp: [[529, i * 100]]}
  const result = contextQuery(save, state, 'reputation_plan', {lang: 'en'}, now, {...db, quests})
  const dawn = result.factions.find(f => f.id === 529).quests
  assert.deepEqual(dawn.map(q => q.quest), [5402, 6106, 6105, 6104, 6103])
  assert.equal(dawn[0].repeatable, true)
  assert.equal(dawn[0].in_log, true)
  assert.equal(dawn[0].rep[92], -10)
  assert.equal(dawn[0].requirements[0].owned, 12)
  assert.equal(result.factions.find(f => f.id === 576).quests[0].quest, 8466)
  assert.equal(result.factions.find(f => f.id === 59).quests[0].quest, 6005)
  const onlyRepeatable = contextQuery(save, state, 'reputation_plan',
    {faction: '529', repeatable_only: true}, now, {...db, quests})
  assert.deepEqual(onlyRepeatable.factions[0].quests.map(q => q.quest), [5402])
})

test('Reputation faction aliases accept ally and exclude Horde rows', () => {
  const save = structuredClone(snapshot)
  save.rep_quests = [{ids: [51], side: 'ally', rep: {529: 100}},
    {ids: [52], side: 'horde', rep: {529: 300}}]
  const result = contextQuery(save, live, 'reputation_plan', {lang: 'en'}, now, db)
  assert.deepEqual(result.factions[0].quests.map(q => q.quest), [51])
})

test('Ready turn-ins use known benefits and show the 5089 to 5102 unlock', () => {
  const save = structuredClone(snapshot)
  const state = structuredClone(live)
  const quests = {...db.quests,
    5089: {n: 'General Drakkisath’s Command', nx: 5102},
    5102: {n: 'General Drakkisath’s Demise', zn: '达基萨斯将军之死', zo: '杀死达基萨斯将军。'.repeat(40)},
    5001: {n: 'Reputation only', rp: [[529, 50]]},
    5002: {n: 'Item only'},
    5003: {n: 'Unknown reward'},
  }
  save.quest_rewards[5102] = {choice_count: 3, items: [13966, 13968, 13965]}
  save.quest_rewards[5002] = {choice_count: 0, items: [20]}
  Object.assign(save.auctionItems.itemNamesZh, {13966: '暴君印记', 13968: '比斯巨兽之眼', 13965: '黑手饰物'})
  state.characters[id].sections.quests.data.quests.push(...[5089, 5001, 5002, 5003].map(id => ({id, complete: true})))
  const result = contextQuery(save, state, 'next_steps', {}, now, {...db, quests}, gear)
  const steps = result.groups.flatMap(g => g.steps)
  const ready = quest => steps.find(s => s.kind === 'turn_in' && s.quest === quest)
  assert.equal(ready(5089).priority, 'gear')
  assert.equal(ready(5089).value.gold_copper, null)
  assert.equal(ready(5001).priority, 'rep')
  assert.equal(ready(5002).priority, 'gear')
  assert.equal(ready(5003).priority, 'unknown')
  assert.ok(ready(42).rank < ready(5089).rank)
  assert.equal(ready(5089).unlocks.quest, 5102)
  assert.equal(ready(5089).unlocks.name, '达基萨斯将军之死')
  assert.ok(ready(5089).unlocks.objective.startsWith('杀死达基萨斯将军。'))
  assert.ok(ready(5089).unlocks.objective.length <= 160)
  assert.deepEqual(ready(5089).unlocks.rewards,
    [13966, 13968, 13965].map(item => ({item, name: save.auctionItems.itemNamesZh[item], choice: true})))
})

test('A ready turn-in with an unlocked BiS upgrade ranks in the top five', () => {
  const save = structuredClone(snapshot)
  const state = structuredClone(live)
  save.goals.priorities = ['gold', 'gear', 'rep']
  save.characters[0].equipment.push({slot: 13, id: 100}, {slot: 14, id: 101})
  save.quest_rewards[5102] = {choice_count: 3, items: [13966, 13968, 13965]}
  for (let quest = 5200; quest < 5206; quest++) {
    save.quest_rewards[quest] = {choice_count: 0, items: [20]}
    state.characters[id].sections.quests.data.quests.push({id: quest, title: 'Other gear turn-in', complete: true})
  }
  state.characters[id].sections.quests.data.quests.push({id: 5089, complete: true})
  // The live log establishes readiness even when the recommendation eligibility filter excludes this quest.
  const quests = {...db.quests, 5089: {n: 'Command', nx: 5102, rl: 61, rp: [[72, 100]]},
    5102: {n: 'Demise', p1: [5089], r: 77}, 4974: {n: 'Horde turn-in', r: 178}}
  const catalog = {items: {...gear.items,
    100: ['First trinket', 3, 42, 60, 4, 0, 'Trinket', 'Depths'],
    101: ['Second trinket', 3, 45, 60, 4, 0, 'Trinket', 'Depths'],
    13965: ['Blackhand’s Breadth', 3, 63, 60, 4, 0, 'Trinket', '任务奖励', 4974]},
  rank: {hunter: {bm: {trinket: [[13965, 1]]}}}}
  const result = contextQuery(save, state, 'next_steps', {limit: 5, lang: 'en'}, now, {...db, quests}, catalog)
  const step = result.groups.flatMap(g => g.steps).find(s => s.quest === 5089)
  assert.ok(step?.rank <= 5, '5089 should appear in the first five steps')
  assert.equal(step.priority, 'gear')
  assert.deepEqual(step.value.items, [])
  assert.deepEqual(step.value.rep, {72: 100})
  assert.deepEqual(step.unlocks.rewards.find(r => r.item === 13965),
    {item: 13965, name: 'Blackhand’s Breadth', choice: true, item_level_gain: 21, bis: {bm: 1}})
})

test('Direct quest rewards use localized item names from the shared sources', () => {
  const save = structuredClone(snapshot)
  save.quest_rewards[42] = {choice_count: 3, items: [15824, 15825, 15827, 10455]}
  const names = {15824: '测试物品甲', 15825: '测试物品乙', 15827: '测试物品丙', 10455: '测试物品丁'}
  const catalog = {...gear.items}
  for (const [id, name] of Object.entries(names)) catalog[id] = [name, 3, 50, 60, 4, 2, 'Head', '', 0, 0]
  const result = contextQuery(save, live, 'next_steps', {}, now, db, {items: catalog})
  const turnIn = result.groups.flatMap(g => g.steps).find(s => s.quest === 42)
  assert.deepEqual(turnIn.value.items.map(({item, name}) => [item, name]),
    [15824, 15825, 15827, 10455].map(item => [item, names[item]]))
})

test('Next steps ranks measured gear gains ahead of unknown comparisons', () => {
  const state = structuredClone(live)
  state.characters[id].sections.equip = {eventTime: now, data: {items: [[1, 10], [2, 280010]]}}
  const catalog = {...gear.items, 21: ['Known gain', 3, 20, 60, 4, 2, 'Head', 'Depths'],
    22: ['Unknown gain', 3, 63, 60, 4, 0, 'Neck', 'Depths']}
  const result = contextQuery(snapshot, state, 'next_steps', {lang: 'en'}, now, db, {items: catalog})
  const steps = result.groups.flatMap(g => g.steps)
  const item = id => steps.find(s => s.kind === 'gear' && s.value.item.item === id)
  assert.equal(item(22).value.item.item_level_gain, null)
  assert.equal(item(22).value.item.current_unknown, true)
  assert.ok(item(21).rank < item(22).rank)
})

const worth = call('net_worth')
assert.equal(worth.character, id)
assert.equal(worth.cash_copper, 2500)
assert.equal(worth.auctions_copper, 160)
assert.equal(worth.inventory_copper, 160)
assert.equal(worth.total_copper, 2820)
// Nothing sold here lately, so only cash and vendor value count toward the goal.
assert.deepEqual(worth.proven && [worth.proven.copper, worth.proven.vendor_copper, worth.proven.auction_copper], [2510, 10, 0])
assert.equal(worth.goal.remaining_copper, 7490)
assert.equal(worth.goal.eta_days, 38.84)
assert.equal(worth.inventory.find(i => i.item === 25).name, '布')
assert.equal(call('net_worth', {id: 'test-alt'}).status, 'unknown')

const income = call('income')
assert.equal(income.net_copper, 1350)
assert.equal(income.repair_cost_copper, 20)
assert.equal(income.taxi_cost_copper, 50)
assert.equal(income.by_day.length, 2)
assert.equal(income.sessions.length, 2)
assert.equal(income.runs.find(r => r.leave).copper_per_hour, null) // no observed_from coverage in this fixture
assert.equal(income.runs.find(r => !r.leave).copper_per_hour, null)
assert.equal(contextQuery(snapshot, live, 'income', {}, now + 3600).window.entries, 0)

const attune = call('attunements').attunements[0]
assert.equal(attune.percent, 50)
assert.equal(attune.next[0].owned, 0)
assert.equal(call('attunements').key_items.find(i => i.item === 12219).owned, 1)

const plan = call('reputation_plan', {lang: 'en'})
assert.equal(plan.factions[0].to_next, 5700)
assert.deepEqual(plan.factions[0].quests.map(q => q.quest), [5])
assert.deepEqual(plan.factions[0].quests[0].requirements[0], {
  item: 25, name: 'Cloth', qty: 2, owned: 12, ah_unit_copper: 50, origin: 'classic-addon-data', forever_verified: false,
})
assert.equal(plan.factions[0].quests[0].rep_per_turn_in, 200)
assert.equal(plan.factions[0].quests[0].rep[92], -300)
assert.equal(contextQuery(snapshot, null, 'reputation_plan', {}, now).factions[0].to_next, 2000)

const steps = call('next_steps', {lang: 'en'}).groups.find(g => g.where === 'Depths').steps
assert.deepEqual(steps.map(s => s.kind), ['reputation', 'turn_in', 'gear', 'attunement'])
assert.equal(steps[1].value.gold_copper, 700)
assert.equal(steps[1].value.items[0].item, 20)
assert.equal(steps[2].value.item.item, 20)

for (const name of contextToolNames) {
  assert.ok(call(name).feed)
  assert.ok(call(name).as_of)
}
const rpc = async (method, params) => (await handleMcp(new Request('https://example.test/mcp', {
  method: 'POST', body: JSON.stringify({id: 1, method, params}),
}), {DATA: {get: async key => ({latest: snapshot, questdb: db, gear})[key]}})).json()
const listed = await rpc('tools/list')
assert.ok(listed.result.tools.some(t => t.name === 'readiness' && t.annotations.readOnlyHint))
assert.ok([...contextToolNames].every(name => !listed.result.tools.some(t => t.name === name)))
const called = await rpc('tools/call', {name: 'attunements'})
assert.equal(called.result.structuredContent.character, id)
console.log('context tools passed')

test('next steps without a quest log still give dated, level-based zones', () => {
  const quest = (l, z, extra = {}) => ({n: `Quest ${l} ${z}`, l, rl: l - 3, z, ...extra})
  const quests = {101: quest(24, 'Duskwood'), 102: quest(25, 'Duskwood'), 103: quest(26, 'Wetlands'), 104: quest(24, 'Duskwood'),
    105: quest(40, 'Duskwood'), 106: quest(25, 'Horde Land', {r: 2}), 107: quest(25, 'Mage Tower', {c: 128}),
    108: quest(25, 'Wetlands', {repeatable: true}), 109: quest(25, 'The Stockade'), 110: quest(26, 'Wetlands', {rl: 30}), 111: {n: 'No zone', l: 25, rl: 20}}
  const catalog = {...db, quests, zonesZh: {Duskwood: '暮色森林', Wetlands: '湿地'}}
  const saved = {id, job: 'HUNTER', level: 25, levelAt: asOf, race: 'Human', faction: 'Alliance', questieCompleted: [104], equipment: []}
  const savedUTC = {'test-BagBrother': new Date((now - 500) * 1000).toISOString()}
  const zones = r => r.byLevel.zones.map(z => [z.zone, z.quests, z.levels])
  const at = t => new Date(t * 1000).toISOString()
  for (const context of [undefined, {saved_at: {}}]) {
    const char = {...saved, ...(context ? {context} : {})}
    const r = contextQuery({characters: [char], savedUTC}, {characters: {}}, 'next_steps', {id, lang: 'en'}, now, catalog)
    assert.notEqual(r.status, 'unknown')
    assert.equal(r.character, id)
    assert.deepEqual([r.byLevel.level, r.byLevel.level_as_of], [25, asOf])
    assert.deepEqual(zones(r), [['Duskwood', 2, [24, 25]], ['Wetlands', 1, [26, 26]]])
    assert.deepEqual([r.byLevel.race.value, r.byLevel.class.value, r.byLevel.faction.value], ['Human', 'HUNTER', 'Alliance'])
    assert.equal(r.byLevel.race.as_of, at(now - 500))
    assert.equal(r.byLevel.forever_verified, false)
    assert.match(r.byLevel.basis, /quest log/)
    assert.match(r.byLevel.nextAction, /Log in on this character/)
  }
  // Each attribute keeps its own capture time. A newer live level wins, and the last location is dated.
  const live = {currentCharacter: id, characters: {[id]: {sections: {
    player: {eventTime: now - 90, source: 'general.log', data: {level: 26, class: 'HUNTER', zone: 'Duskwood'}}}}}}
  const r = contextQuery({characters: [{...saved, levelAt: at(now - 900)}], savedUTC}, live, 'next_steps', {lang: 'zh'}, now, catalog)
  assert.deepEqual([r.byLevel.level, r.byLevel.level_as_of], [26, at(now - 90)])
  assert.deepEqual([r.byLevel.class.as_of, r.byLevel.race.as_of], [at(now - 90), at(now - 500)])
  assert.deepEqual([r.byLevel.lastLocation.zone, r.byLevel.lastLocation.as_of], ['Duskwood', at(now - 90)])
  assert.equal(r.byLevel.zones[0].zone, '暮色森林')
  // A missing level is unknown, never guessed, and a missing quest catalog names no zone.
  const none = contextQuery({characters: [{...saved, level: undefined}]}, {characters: {}}, 'next_steps', {id}, now, catalog)
  assert.equal(none.status, 'unknown')
  assert.equal(none.byLevel, undefined)
  assert.match(none.nextAction, /Log in on this character/)
  const bare = contextQuery({characters: [saved], savedUTC}, {characters: {}}, 'next_steps', {id}, now, null)
  assert.deepEqual([bare.byLevel.level, bare.byLevel.zones], [25, null])
  // The final result keeps every date and stays small.
  const out = expanded(callTool)('next_steps', {lang: 'en'}, {...assembleState({characters: [{...saved, levelAt: at(now - 900)}], savedUTC}, live), db: catalog}, now, {}).structuredContent
  assert.deepEqual([out.byLevel.level_as_of, out.byLevel.race.as_of, out.byLevel.class.as_of], [at(now - 90), at(now - 500), at(now - 90)])
  assert.match(out.byLevel.basis, /No quest log was captured/)
  assert.match(out.grounding, /Forever/)
  assert.ok(out.levelingBoosts.cityBuffs)
  // Its missing prices bring the steps of an auction house scan.
  const {levelingBoosts, playerSteps, ...rest} = out
  assert.ok(JSON.stringify(rest).length < 6000, String(JSON.stringify(rest).length))
  assert.ok(JSON.stringify(levelingBoosts).length < 2700, String(JSON.stringify(levelingBoosts).length))
  // A captured quest log needs no fallback.
  assert.equal(call('next_steps').byLevel, undefined)
})
