import assert from 'node:assert/strict'
import { farmReport } from '../server/farm-tools.mjs'
import { executeTool, resolveTool, tools } from '../server/tool-query.mjs'

const t = 1796400000
const now = t + 5000
const event = (offset, kind, data = {}) => ({kind, data, eventTime: t + offset})
const loot = (offset, id, count = 1, data = {}) => event(offset, 'loot', {id, count, origin: 'loot', ...data})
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

function farmWindowThroughActivity() {
  const day = 86400
  const input = {snapshot: {characters: [{...char, context: {}}]}, live, farm: {events: [
    place(-8 * day, 'Old Field', 99), loot(-8 * day, 20), place(4999 - 7 * day, 'New Field', 98), loot(5000 - 7 * day, 20),
  ]}}
  const args = {view: 'farm', days: 7}
  const out = executeTool(resolveTool('activity', args), args, input, now)
  assert.equal(out.sample.days, 7)
  assert.deepEqual(out.shortSessions.map(s => s.zone), ['New Field'])
  assert.equal(out.totals.copper.vendor, 2000)
  const full = executeTool('farm_report', {}, input, now)
  assert.equal(full.sample.days, 14)
  assert.equal(full.totals.copper.vendor, 4000)
  const schema = tools.find(t => t.name === 'activity').inputSchema.properties.days
  assert.deepEqual([schema.type, schema.minimum, schema.maximum, schema.default], ['integer', 1, 14, 14])
}

function shortFarmSessionsDoNotRank() {
  const noLedger = {characters: [{...char, context: {}}]}
  const out = farmReport(noLedger, live, [place(0, 'Field', 91),
    event(0, 'moneyLoot', {copper: 20000}), event(600, 'moneyLoot', {copper: 20000}),
    place(610, 'Road', 92), place(620, 'Field', 91),
    event(630, 'moneyLoot', {copper: 100000}), event(648, 'moneyLoot', {copper: 100000}),
    place(660, 'Road', 92), event(670, 'moneyLoot', {copper: 5000})], {}, now)
  assert.equal(out.sessions.length, 1)
  assert.equal(out.sessions[0].minutes, 10)
  assert.deepEqual(out.shortSessions.map(s => [s.tooShort, s.minutes, s.goldPerHour.ah]), [[true, 0, null], [true, 0.3, null]])
  assert.deepEqual(out.zones.map(z => [z.zone, z.sessions, z.goldPerHour.ah]), [['Field', 1, 24]])
  assert.equal(out.totals.copper.rawLoot, 245000)
}

if (process.argv[2] === 'window') { farmWindowThroughActivity(); process.exit(0) }
if (process.argv[2] === 'short') { shortFarmSessionsDoNotRank(); process.exit(0) }
farmWindowThroughActivity()
shortFarmSessionsDoNotRank()

const report = farmReport(snapshot, live, events, {}, now)
assert.equal(report.status, 'known')
assert.equal(report.sample.sessions, 4)
assert.equal(report.sample.minutes, 50)
assert.equal(report.sample.lowConfidence, false)
const [north, northAgain, south, dungeon] = [...report.sessions, ...report.shortSessions].sort((a, b) => a.start.localeCompare(b.start))
assert.deepEqual([north.minutes, northAgain.minutes, south.minutes, dungeon.minutes], [20, 5, 10, 20])
assert.deepEqual(north.copper, {rawLoot: 10000, quest: 5000, repairs: 1000, consumables: 500, vendor: 17500, ah: 17500, ahAsking: 25000})
assert.equal(north.goldPerHour.vendor, 5.25)
assert.deepEqual([north.goldPerHour.ah, north.goldPerHour.ahAsking], [5.25, 7.5])
assert.equal(north.topItems[0].name, '测试草药')
assert.equal(north.topItems[0].sellThrough, 'limited_history')
assert.equal(north.topItems.find(item => item.id === 20).ahCopper, 2000)
assert.equal(south.copper.ah, 4000) // unknown binding falls back to vendor
assert.equal(dungeon.instance, 'Cavern')
assert.equal(dungeon.deaths, 1)
assert.equal(dungeon.copper.repairs, 1000)
assert.equal(dungeon.copper.ahAsking, 23250)
assert.equal(report.zones.find(z => z.zone === 'North').sessions, 1)
assert.equal(report.vs_goal.remaining_copper, 8000000)
assert.equal(report.vs_goal.hours_at_best_rate.ah, 152.38)
assert.equal(report.vs_goal.hours_at_7_day_average.ah, 199)
// Without a goal of their own the player gets rates and a question, never an invented target.
const aimless = farmReport({...snapshot, goals: undefined}, live, events, {}, now).vs_goal
assert.equal(aimless.status, 'no_goal')
assert.equal(aimless.target_copper, undefined)
assert.equal(aimless.remaining_copper, undefined)
assert.equal(aimless.cash_copper, report.vs_goal.cash_copper)
assert.ok(aimless.copper_per_hour.best.ah > 0)
assert.match(aimless.ask, /how much gold/i)

const noLedger = {characters: [{...char, context: {}}]}
const small = farmReport(noLedger, live, events.slice(0, 4), {}, now)
assert.equal(small.sample.lowConfidence, true)
assert.equal(small.sessions[0].copper.rawLoot, 10000)
assert.deepEqual(small.sessions[0].copper, {rawLoot: 10000, quest: null, repairs: null, consumables: null, vendor: 14000, ah: 14000, ahAsking: 21500})
assert.deepEqual(small.sessions[0].missing, ['quest', 'repairs', 'consumables'])
// Gear wear and a repair quote give a repair cost without a ledger.
const worn = farmReport(noLedger, live, events, {}, now).sessions.find(s => s.instance === 'Cavern')
assert.deepEqual([worn.copper.repairs, worn.repairSource, worn.missing], [1000, 'durability_estimate', ['quest', 'consumables']])
assert.equal(farmReport(noLedger, live, [], {}, now).status, 'unknown')

// A zone excursion breaks a visit even when the next activity is back in the same field.
const excursion = farmReport(noLedger, live, [place(0, 'North', 11), loot(10, 10),
  place(20, 'South', 22), place(30, 'North', 11), loot(40, 10)], {}, now)
assert.equal(excursion.sample.sessions, 2)
assert.equal(excursion.sample.measuredSessions, 0)
assert.equal(excursion.vs_goal.copper_per_hour.best.ah, null)

// Older activity affects the best measured rate but stays out of the weighted seven-day rate.
const older = events.slice(0, 4).map(e => ({...e, eventTime: e.eventTime - 8 * 86400}))
const extended = farmReport(snapshot, live, [...events, ...older], {}, now)
assert.equal(extended.sample.minutes, 70)
assert.equal(extended.vs_goal.hours_at_7_day_average.ah, report.vs_goal.hours_at_7_day_average.ah)

const savedRun = farmReport(snapshot, null, [], {}, now)
assert.equal(savedRun.shortSessions[0].instance, 'Cavern')
assert.equal(savedRun.shortSessions[0].copper.rawLoot, 10000)
assert.equal(savedRun.shortSessions[0].goldPerHour.ah, null) // one ledger observation 15 minutes after entry
console.log('farm report: zones, dungeon, idle split, valuation, confidence and goal verified')
