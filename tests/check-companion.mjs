import assert from 'node:assert/strict'
import { companionQuery } from '../companion-tools.mjs'

const now = 1796410000
const id = 'synthetic-owner'
const sec = data => ({data, eventTime: now - 10, source: 'general.log'})
const char = {id, job: 'HUNTER', level: 60, copper: 12345, questieCompleted: [],
  context: {saved_at: {attune: new Date((now - 100) * 1000).toISOString()}}}
const snapshot = {characters: [char], goals: {raid_dates: [{date: '2026-12-09', instance: 'Barrow Deeps'}]}, knowledge: {
  spells: [
    {ids: [75], name: 'Auto Shot', nameZh: '自动射击'},
    {ids: [3044, 14281], name: 'Arcane Shot', nameZh: '奥术射击'},
    {ids: [1499], name: 'Freezing Trap', nameZh: '冰冻陷阱'},
  ], rotations: {mm: [75, 3044, 1499]}, ranks: {4: {points: 1200}}, sources: {},
  raids: {MoltenCore: {items: [16665, 220001]}},
}}
const c = {sections: {
  player: sec({class: 'HUNTER', level: 60}),
  spellbook: sec({tabs: [{name: 'Marks', spells: [{id: 75, name: 'Auto Shot'}, {id: 14281, name: 'Arcane Shot', rank: 2}, {id: 1499, name: 'Freezing Trap'}]}]}),
  actionbars: sec({slots: [{slot: 1, type: 'spell', id: 3044}, {slot: 2, type: 'macro', id: 1}]}),
  macros: sec({items: [{id: 1, name: 'Test', body: '/cast Auto Shot\n/cast Unknown Shot'}]}),
  bags: sec({items: [[13457, 1]], ammo: {id: 3030, count: 400}}),
  equip: sec({items: [[2, 10, {cur: 5, max: 40}]]}),
  stats: sec({resistances: {fire: 50}}), pet: sec({present: true, happiness: 2, loyalty: 'Loyal'}),
  auras: sec({buffs: [{spellID: 22888, name: 'Rallying Cry', remainingSeconds: 3600}]}),
  pvp: sec({rank: 3, rankProgress: 0.4}),
  ahScan: sec({at: now, items: [[13457, 300, 4, 4, 300, [[300, 4]]]]}),
}}
const live = {currentCharacter: id, heartbeat: {at: now, gameRunning: true}, characters: {[id]: c}}
const call = (name, args = {}, options = {}) => companionQuery(snapshot, live, name, args, now, options)
const who = call('whoami', {}, {tools: [{name: 'raid_ready', description: 'Prepare for a raid'}]})
assert.equal(who.character.id, id)
assert.ok(who.sources.live.spellbook.as_of)
assert.ok(who.tools.find(x => x.name === 'raid_ready'))
const audit = call('loadout_audit', {spec: 'mm'})
assert.deepEqual(audit.missing.map(x => x.id), [1499])
assert.deepEqual(audit.lowerRank.map(x => [x.used, x.highest]), [[3044, 14281]])
assert.deepEqual(audit.unknownMacroSpells.map(x => x.spell), ['Unknown Shot'])
assert.equal(audit.ammo.count, 400)
const {goals, ...withoutGoals} = snapshot
const unscheduled = companionQuery(withoutGoals, live, 'raid_ready', {}, now)
assert.deepEqual(unscheduled.upcoming, [])
assert.match(unscheduled.scheduleHint, /raid_dates.*goals\.json/)
const raid = call('raid_ready', {instance: 'Barrow Deeps'})
assert.equal(raid.scheduleHint, undefined)
assert.equal(raid.attunement.status, 'not_required')
assert.equal(raid.resistances.fire, 50)
assert.equal(raid.durability.low[0].slot, 2)
assert.equal(raid.pet.happiness, 2)
assert.equal(raid.buffs[0].spellID, 22888)
assert.equal(raid.raids[0].gates[0].gate_status, 'not_yet_available')
assert.equal(call('raid_ready', {instance: 'MC'}).status, 'not_in_forever')
assert.equal(call('pvp_status').rankProgress, 0.4)
const combat = call('my_combat', {}, {encounters: [{id: 1, eventTime: now - 1, duration: 10, damage: 1000, petDamage: 300, deaths: 1, abilities: []}]})
assert.equal(combat.encounters[0].dps, 100)
assert.equal(combat.encounters[0].petDps, 30)
console.log('companion tools: onboarding, loadout, raid, PvP and combat passed')
