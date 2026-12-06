import assert from 'node:assert/strict'
import { contextQuery, contextToolNames } from '../context-tools.mjs'
import { handleMcp } from '../worker.mjs'

const now = 1800000000
const asOf = new Date((now - 1) * 1000).toISOString()
const id = 'test-owner'
const snapshot = {
  characters: [{id, job: 'HUNTER', level: 60, race: 'Human', faction: 'Alliance', market: 'm',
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
      attune: [{id: '20', name: 'Molten Core', percent: 50,
        next: [{type: 'Item', name: 'Seal of Ascension', location: 'Depths', wowhead: 12344}]}],
      reputation: [{id: 529, name: 'Argent Dawn', standing: 4, min: 0, max: 3000, value: 1000}],
    }}, {id: 'test-alt', copper: 9999}],
  goals: {gold_target_copper: 10000, priorities: ['rep', 'gold', 'gear']},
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
  auctions: {data: {houses: {faction: {at: now-2, items: [{item: 25, quantity: 2, unitBuyout: 80}]}}}},
  quests: {eventTime: now-1, data: {quests: [{id: 42, title: 'Ready', readyForTurnIn: true, zone: 'Depths', rewardMoney: 700},
    {id: 43, title: 'Failed', readyForTurnIn: true, failed: true}]}},
  rep: {eventTime: now, data: {factions: [{id: 529, name: 'Argent Dawn', label: 'Friendly', min: 3000,
    max: 9000, value: 3300}]}},
}}}}
const db = {quests: {5: {n: 'Cloth turn-in'}, 42: {n: 'Ready'}}, npcs: {66: {n: 'Keeper', at: ['Depths', 20, 30]}}}
const gear = {items: {10: ['Old helm', 2, 10, 1, 4, 2, 'Head', ''],
  20: ['New helm', 3, 50, 60, 4, 2, 'Head', 'Depths']}}
const call = (name, args = {}) => contextQuery(snapshot, live, name, args, now, db, gear)

const worth = call('net_worth')
assert.equal(worth.character, id)
assert.equal(worth.cash_copper, 2500)
assert.equal(worth.auctions_copper, 160)
assert.equal(worth.inventory_copper, 160)
assert.equal(worth.total_copper, 2820)
assert.equal(worth.goal.remaining_copper, 7180)
assert.equal(worth.goal.eta_days, 37.23)
assert.equal(worth.inventory.find(i => i.item === 25).name, '布')
assert.equal(call('net_worth', {id: 'test-alt'}).status, 'unknown')

const income = call('income')
assert.equal(income.net_copper, 1350)
assert.equal(income.repair_cost_copper, 20)
assert.equal(income.taxi_cost_copper, 50)
assert.equal(income.by_day.length, 2)
assert.equal(income.sessions.length, 2)
assert.equal(income.runs.find(r => r.leave).copper_per_hour, 2800)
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
  item: 25, name: 'Cloth', qty: 2, owned: 12, ah_unit_copper: 50,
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
assert.ok([...contextToolNames].every(name => listed.result.tools.some(t => t.name === name && t.annotations.readOnlyHint)))
const called = await rpc('tools/call', {name: 'attunements'})
assert.equal(called.result.structuredContent.character, id)
console.log('context tools passed')
