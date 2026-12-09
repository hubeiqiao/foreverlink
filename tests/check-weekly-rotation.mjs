// node tests/check-weekly-rotation.mjs: Pix Xizzix offers one "In Demand" weekly per week.
// Only a dialog record from after the last weekly reset decides which one; never suggest the others.
import assert from 'node:assert/strict'
import { lastWeeklyReset, questChain } from '../server/quest-tools.mjs'

const PIX = 227853
const giver = {s: {npc: [PIX]}, f: {npc: [PIX]}, l: 60, rl: 60, z: 'Stranglethorn Vale'}
const db = {source: 'test', build: 'x', quests: {
  96075: {...giver, n: 'In Demand - Blackrock Legal Records'},
  96076: {...giver, n: 'In Demand - Ancient Elven Curiosities'},
  96088: {...giver, n: 'In Demand - Titan Relics'},
}, npcs: {[PIX]: {n: 'Pix Xizzix', at: ['Stranglethorn Vale', 28.5, 75.9]}}, objects: {}, items: {}}
const owner = 'aaaa1111-h'
const snapshot = {region: 'US', characters: [{id: owner, job: 'HUNTER', race: 'NightElf', faction: 'Alliance', level: 60, questieCompleted: []}]}
// Wednesday 2026-12-09 20:00 UTC; the US weekly reset was Tuesday 2026-12-08 15:00 UTC.
const now = Date.UTC(2026, 11, 9, 20) / 1000
const reset = Date.UTC(2026, 11, 8, 15) / 1000
const dialog = (t, q, full = true, extra = {}) => ({characters: {[owner]: {sections: {offers: {eventTime: t,
  data: {npcs: [{npc: PIX, t, lvl: 60, q, full}], ...extra}}}}}})
const chain = (live, quest = '96076') => questChain(db, snapshot, live, {quest, lang: 'en'}, now, owner)
const state = (live, quest) => chain(live, quest).steps.find(s => s.quest === Number(quest)).state

assert.equal(lastWeeklyReset(now, 'US'), reset)
assert.equal(lastWeeklyReset(reset, 'US'), reset)
assert.equal(lastWeeklyReset(reset - 1, 'US'), reset - 7 * 86400)
assert.equal(lastWeeklyReset(now, 'EU'), Date.UTC(2026, 11, 9, 4) / 1000)
// The game's own next-reset time wins over the region rule, even weeks later.
assert.equal(lastWeeklyReset(now, 'US', reset + 3600 - 14 * 86400), reset + 3600)

// This week's dialog listed Blackrock only: Dire Maul is not offered and is never suggested.
const thisWeek = dialog(reset + 3600, [83934, 96075])
const dm = chain(thisWeek)
assert.equal(dm.steps[0].state, 'not_offered_this_week')
assert.deepEqual(dm.next, [])
assert.deepEqual(dm.weeklyRotation.quests.map(q => [q.quest, q.status]),
  [[96075, 'offered_this_week'], [96076, 'not_offered_this_week'], [96087, 'not_offered_this_week'], [96088, 'not_offered_this_week']])
assert.equal(dm.weeklyRotation.weekStart, new Date(reset * 1000).toISOString())
assert.equal(state(thisWeek, '96075'), 'available')
assert.equal(chain(thisWeek, '96075').next[0].quest, 96075)

// A dialog from before the reset says nothing about this week, even when it offered the quest.
const lastWeek = dialog(reset - 3600, [96076])
assert.equal(state(lastWeek, '96076'), 'offer_unknown')
assert.deepEqual(chain(lastWeek).next, [])
assert.ok(chain(lastWeek).weeklyRotation.quests.every(q => q.status === 'unknown'))
// No dialog at all: unknown, not available.
assert.equal(state(null, '96076'), 'offer_unknown')
assert.deepEqual(chain(null).next, [])

// A quest-detail window after the reset proves that one quest is this week's.
assert.equal(state(dialog(reset + 60, [96076], false), '96076'), 'available')
// A detail list merged onto last week's list (older addon) cannot say which ids are this week's.
const merged = dialog(reset + 60, [96075, 96076], false)
merged.characters[owner].sections.offers.data.npcs[0].since = reset - 3600
assert.equal(state(merged, '96076'), 'offer_unknown')
// The quest in this week's log is this week's offer.
const logged = {characters: {[owner]: {sections: {quests: {eventTime: reset + 60, data: {quests: [{id: 96088, objectives: []}]}}}}}}
assert.equal(state(logged, '96088'), 'in_log')
assert.equal(state(logged, '96076'), 'not_offered_this_week')

// Plague Records (96087) is missing from QuestieDB but is still part of the rotation.
const plague = chain(thisWeek, '96087')
assert.equal(plague.target.name, 'In Demand - Plague Records')
assert.equal(plague.steps[0].state, 'not_offered_this_week')
console.log('weekly rotation ok')
