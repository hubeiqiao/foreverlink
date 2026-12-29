import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {assembleState, callTool, mergeMarket} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {lastWeeklyReset} from '../server/quest-tools.mjs'
import {fixture} from './eval/fixture.mjs'

const now = Date.parse('2026-12-21T20:00:00Z') / 1000, HOUR = 3600, DAY = 86400
const reset = lastWeeklyReset(now, 'US') + 7 * DAY
const sec = (data, ago = 60) => ({eventTime: now - ago, source: 'general.log', data})
const visit = (start, minutes) => [{key: 'in' + start, kind: 'location', eventTime: start, data: {zone: 'Fixture Halls', instance: 'Fixture Halls', instanceID: 5}},
  ...Array.from({length: minutes / 5 + 1}, (_, i) => ({key: `coin${start}:${i}`, kind: 'moneyLoot', eventTime: start + i * 300, data: {copper: 10000}}))]
function read(change, args = {}) {
  const {id, snapshot, live, db, market} = fixture(now)
  const {sections} = live.characters[id]
  Object.assign(sections, {
    lockouts: sec({lockouts: [{name: 'Barrow Deeps', resetIn: 20 * HOUR, raid: true, bosses: 8, killed: 5}, {name: 'Hyjal Summit', resetIn: 30, raid: true, bosses: 13, killed: 8}]}),
    mail: sec({mails: [{days: 1.5, items: [[2453, 4]]}, {days: 20, items: [[13457, 1]]}]}),
    auctions: sec({houses: {faction: {at: now - 600, items: [{item: 2453, quantity: 3, timeLeft: 2}, {item: 2453, quantity: 1, timeLeft: 4}]}}}),
    offers: sec({npcs: [{npc: 227853, t: now - HOUR, level: 60, q: [96076]}]}),
  })
  live.farm = {id, events: visit(now - 5 * HOUR, 40)}
  change?.({sections, live, snapshot, db, char: snapshot.characters[0]})
  const input = {view: 'next', id, ...args}
  return callTool(resolveTool('journal', input), input, assembleState(snapshot, mergeMarket(live, market), db, {farm: live.farm}), now)
}
const next = (...args) => read(...args).structuredContent
const evening = (...args) => next(...args).evening

test('everything with a clock comes first, soonest first', () => {
  const {deadlines} = evening()
  assert.deepEqual(deadlines.map(row => row.kind), ['auctions', 'weekly_quest', 'lockout', 'mail'].sort((a, b) => {
    const ends = {auctions: now - 600 + 2 * HOUR, weekly_quest: reset, lockout: now - 60 + 20 * HOUR, mail: now + 1.5 * DAY}
    return ends[a] - ends[b]
  }))
  const row = kind => deadlines.find(entry => entry.kind === kind)
  assert.deepEqual([row('lockout').name, row('lockout').killed, row('lockout').bosses], ['Barrow Deeps', 5, 8], 'a lockout that has reset is gone')
  assert.deepEqual([row('weekly_quest').name, row('weekly_quest').status, row('weekly_quest').endsAt], ['In Demand - Ancient Elven Curiosities', 'offered_this_week', new Date(reset * 1000).toISOString()])
  assert.deepEqual([row('mail').itemTypes, row('auctions').lots], [1, 1])
  for (const entry of deadlines) assert.ok(entry.hoursLeft > 0 && entry.endsAt, entry.kind)
})

test('the answer asks for the time and never estimates a duration', () => {
  const plan = evening()
  assert.match(plan.ask, /how many minutes/)
  assert.deepEqual(plan.ownDurations.map(row => [row.instance, row.averageMinutes, row.visits]), [['Fixture Halls', 40, 1]])
  assert.equal(plan.ownGoldPerHour[0].place, 'Fixture Halls')
  assert.ok(plan.ownGoldPerHour[0].ah > 0)
  assert.match(plan.durationNote, /never estimate/)
  const none = evening(({live}) => { live.farm.events = [] })
  assert.deepEqual([none.ownDurations, none.ownGoldPerHour], [[], []])
})

test('what was not read is named, and an unseen weekly is unknown', () => {
  const plan = evening(({sections}) => { for (const kind of ['lockouts', 'mail', 'auctions', 'offers']) delete sections[kind] })
  assert.deepEqual(plan.deadlines.map(row => [row.kind, row.status]), [['weekly_quest', 'unknown']])
  assert.match(plan.deadlines[0].why, /unknown/)
  for (const label of ['raid lockouts', 'mailbox', 'own auctions', 'Legacy challenges']) assert.ok(plan.notRead.includes(label), label)
  assert.equal(plan.legacy.status, 'unknown')
  assert.deepEqual(evening(({sections, char}) => { delete sections.offers; sections.player.data.level = char.level = 20 }).deadlines.filter(row => row.kind === 'weekly_quest'), [], 'not for a low level')
})

test('a weekly quest in the log says whether it can be handed in', () => {
  const [row] = evening(({sections}) => { sections.quests.data.quests.push({id: 96087, title: 'In Demand - Plague Records', complete: true}) }).deadlines.filter(entry => entry.kind === 'weekly_quest')
  assert.deepEqual([row.name, row.status], ['In Demand - Plague Records', 'ready_to_turn_in'])
})

test('an upgrade with no known place is never a step', () => {
  const out = next(({db, sections}) => {
    db.gear.items[101] = ['新项链', 3, 90, 58, 4, 0, 'Neck', '', 0, 0]
    sections.bags.data.items = sections.bags.data.items.filter(([item]) => item !== 101)
  })
  const steps = out.groups.flatMap(group => group.steps.map(step => ({...step, where: group.where})))
  assert.ok(steps.every(step => step.kind !== 'gear' || step.where))
  assert.deepEqual(steps.map(step => step.rank).sort((a, b) => a - b)[0], 1)
  assert.equal(out.gearToLocate.items[0].item.item, 101)
  assert.match(out.gearToLocate.note, /Look up/)
})

test('the cloud loads the farm history this plan needs', () => {
  assert.match(readFileSync(new URL('../server/live-do.mjs', import.meta.url), 'utf8'), /farm: name === 'farm_report' \|\| name === 'next_steps' \?/)
})

test('a default order says it is one, and the answer fits', () => {
  assert.equal(next().prioritiesNote, undefined)
  assert.match(next(({snapshot}) => { delete snapshot.goals }).prioritiesNote, /default/)
  assert.ok(Buffer.byteLength(JSON.stringify(read())) <= 24 * 1024)
})

test('a sale in the Auctions tab removes the deadline even before its letter', () => {
  const plan = evening(({sections}) => {
    sections.auctionPending = sec({owned: [{item: 2453, quantity: 3, house: 'faction', seenAt: now - 60}],
      notices: [{item: 2453, name: 'Herb', at: now - 300}]})
  })
  assert.ok(!plan.deadlines.some(row => row.kind === 'auctions'))
})
