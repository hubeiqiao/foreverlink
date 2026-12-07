import assert from 'node:assert/strict'
import { farmReport } from '../farm-tools.mjs'

const t = 1796400000
const now = t + 5000
const event = (offset, kind, data = {}) => ({kind, data, eventTime: t + offset})
const loot = (offset, id, count = 1, data = {}) => event(offset, 'loot', {id, count, ...data})
const place = (offset, zone, mapID) => event(offset, 'location', {zone, mapID})
const entry = (offset, kind, gold_copper, extra) => ({t: t + offset, kind, gold_copper, ...extra})
const events = [
  place(0, 'North', 11), loot(0, 10, 2, {bind: 2}),
  event(600, 'moneyLoot', {copper: 10000}), loot(1200, 20, 1, {bind: 1}),
  loot(1901, 10), event(2201, 'death'),
  place(2300, 'South', 22), loot(2400, 30, 2),
  event(2700, 'moneyLoot', {copper: 2000}), event(3000, 'encounter'),
  event(3100, 'location', {zone: 'Cavern', instance: 'Cavern', instanceID: 33}),
  event(3200, 'equip', {items: [[2, 999, 1, 35, 40]]}),
  loot(3300, 10, 3), event(3800, 'encounter'), event(4100, 'death'),
  event(4100, 'equip', {items: [[2, 999, 1, 30, 40]]}),
  place(4300, 'South', 22), event(4400, 'repair', {copper: 2000, missing: 10}),
  place(4500, 'North', 11), place(4800, 'East', 44),
]
const char = {id: 'owner', copper: 1000000, context: {
  ledger: {entries: [
    entry(601, 'Looting', 10000), entry(600, 'Questing', 5000),
    entry(900, 'Vendoring', -500, {source: 'purchase', item: 13446}),
    entry(1200, 'Repairing', -1000), entry(1500, 'Invoices', 500000),
    entry(4000, 'Looting', 10000),
  ]},
  runs: {entries: [{instance: 'Cavern', enter: t + 3100, leave: t + 4300}]},
}, savedRecipes: {vendor: {10: [1000, null, 2], 20: [2000, null, 1], 30: [1000, null, null]},
  itemNamesZh: {10: '测试草药'}}}
const snapshot = {characters: [char], goals: {gold_target_copper: 9000000}}
const c = {sections: {ahScan: {data: {at: now, items: [10, 20, 30].map(id => [id, 5000, 2, 4, 5000])}}}}
const live = {currentCharacter: 'owner', characters: {owner: c}}

const report = farmReport(snapshot, live, events, {}, now)
assert.equal(report.status, 'known')
assert.equal(report.sample.sessions, 4)
assert.equal(report.sample.minutes, 55)
assert.equal(report.sample.lowConfidence, false)
const [north, northAgain, south, dungeon] = [...report.sessions].sort((a, b) => a.start.localeCompare(b.start))
assert.deepEqual([north.minutes, northAgain.minutes, south.minutes, dungeon.minutes], [20, 5, 10, 20])
assert.deepEqual(north.copper, {rawLoot: 10000, quest: 5000, repairs: 1000, consumables: 500, vendor: 17500, ah: 25000})
assert.equal(north.goldPerHour.vendor, 5.25)
assert.equal(north.goldPerHour.ah, 7.5)
assert.equal(north.topItems[0].name, '测试草药')
assert.equal(north.topItems[0].sellThrough, 'limited_history')
assert.equal(north.topItems.find(item => item.id === 20).ahCopper, 2000)
assert.equal(south.copper.ah, 4000) // unknown binding falls back to vendor
assert.equal(dungeon.instance, 'Cavern')
assert.equal(dungeon.deaths, 1)
assert.equal(dungeon.copper.repairs, 1000)
assert.equal(dungeon.copper.ah, 23250)
assert.equal(report.zones.find(z => z.zone === 'North').sessions, 2)
assert.equal(report.vs_goal.remaining_copper, 8000000)
assert.equal(report.vs_goal.hours_at_best_rate.ah, 112.04)
assert.equal(report.vs_goal.hours_at_7_day_average.ah, 128.65)

const noLedger = {characters: [{...char, context: {}}]}
const small = farmReport(noLedger, live, events.slice(0, 4), {}, now)
assert.equal(small.sample.lowConfidence, true)
assert.equal(small.sessions[0].copper.rawLoot, 10000)
assert.equal(small.sessions[0].copper.quest, 0)
assert.equal(farmReport(noLedger, live, [], {}, now).status, 'unknown')

// A zone excursion breaks a visit even when the next activity is back in the same field.
const excursion = farmReport(noLedger, live, [place(0, 'North', 11), loot(10, 10),
  place(20, 'South', 22), place(30, 'North', 11), loot(40, 10)], {}, now)
assert.equal(excursion.sample.sessions, 2)
assert.equal(excursion.sample.measuredSessions, 0)
assert.equal(excursion.vs_goal.hours_at_best_rate.ah, null)

// Older activity affects the best measured rate but stays out of the weighted seven-day rate.
const older = events.slice(0, 4).map(e => ({...e, eventTime: e.eventTime - 8 * 86400}))
const extended = farmReport(snapshot, live, [...events, ...older], {}, now)
assert.equal(extended.sample.minutes, 75)
assert.equal(extended.vs_goal.hours_at_7_day_average.ah, report.vs_goal.hours_at_7_day_average.ah)

const savedRun = farmReport(snapshot, null, [], {}, now)
assert.equal(savedRun.sessions[0].instance, 'Cavern')
assert.equal(savedRun.sessions[0].copper.rawLoot, 10000)
assert.equal(savedRun.sessions[0].goldPerHour.ah, null) // one ledger observation 15 minutes after entry
console.log('farm report: zones, dungeon, idle split, valuation, confidence and goal verified')
