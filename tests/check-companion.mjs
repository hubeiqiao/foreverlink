import assert from 'node:assert/strict'
import { companionQuery } from '../server/companion-tools.mjs'
import { callTool } from '../server/mcp-core.mjs'
import { resolveTool } from '../server/tool-query.mjs'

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

function hunterAuditAccountsForShotsAndActivePet() {
  const spells = [75, 14281, 5384, 136, 883].map(id => ({id, name: String(id)}))
  const auditSnapshot = {...snapshot, knowledge: undefined}
  const auditLive = (slot, present) => ({...live, characters: {[id]: {sections: {...c.sections,
    spellbook: sec({tabs: [{spells}]}), actionbars: sec({slots: [{slot: 1, type: 'spell', id: slot}]}),
    pet: sec({present}),
  }}}})
  const audit = (slot, present) => companionQuery(auditSnapshot, auditLive(slot, present), 'loadout_audit', {}, now)
  assert.deepEqual(audit(14281, true).missing.map(s => s.id), [5384, 136])
  assert.deepEqual(audit(14281, true).autoShot, {bound: false, triggeredByBoundShot: true})
  assert.deepEqual(audit(1499, false).missing.map(s => s.id), [75, 5384, 136, 883])
  assert.deepEqual(audit(883, false).missing.map(s => s.id), [75, 5384, 136])
}

function raidReadinessUsesDatedCaptures() {
  const stamp = t => new Date(t * 1000).toISOString()
  const saved = (data, age) => ({data, eventTime: now - age})
  const offline = {...snapshot, characters: [{...char, readiness: {
    equip: saved({items: [[2, 10, {cur: 30, max: 40}]]}, 5),
    pet: saved({present: false}, 5),
    stats: saved({hitModifier: 0, ratingBonus: {rangedHit: 1}, resistances: {fire: 20}}, 20),
  }}]}
  const raid = (snapshot, live) => companionQuery(snapshot, live, 'raid_ready', {}, now)
  const savedOnly = raid(offline, null)
  assert.deepEqual([savedOnly.durability.lowestPercent, savedOnly.durability.source, savedOnly.durability.asOf], [75, 'snapshot', stamp(now - 5)])
  assert.deepEqual([savedOnly.pet.present, savedOnly.pet.source, savedOnly.pet.asOf], [false, 'snapshot', stamp(now - 5)])
  assert.deepEqual([savedOnly.hit.hitModifier, savedOnly.hit.source, savedOnly.hit.asOf], [0, 'snapshot', stamp(now - 20)])
  assert.equal(savedOnly.resistances.fire, 20)
  const running = {...live, characters: {[id]: {sections: {...c.sections, stats: sec({hitModifier: 4})}}}}
  assert.deepEqual([raid(snapshot, running).hit.hitModifier, raid(snapshot, running).hit.source], [4, 'live'])
  const closed = raid(offline, {...running, heartbeat: {at: now, gameRunning: false}})
  assert.deepEqual([closed.durability.lowestPercent, closed.pet.present], [75, false])
  assert.deepEqual([closed.hit.hitModifier, closed.hit.source, closed.hit.asOf], [4, 'snapshot', stamp(now - 10)])
  const ratingOnly = {...live, characters: {[id]: {sections: {...c.sections, stats: sec({ratingBonus: {rangedHit: 1}})}}}}
  assert.equal(raid(offline, ratingOnly).hit.hitModifier, 0)
  assert.equal(raid(snapshot, ratingOnly).hit.rangedHitRatingBonus, 1)
  assert.equal(raid(snapshot, ratingOnly).hit.totalPercent, 1)
  assert.equal(raid(snapshot, {...live, characters: {[id]: {sections: {...c.sections, stats: sec({hitModifier: 2, ratingBonus: {rangedHit: 1.8999999761581}, itemHitPercent: 1})}}}}).hit.totalPercent, 4.9)
  assert.equal(raid(snapshot, null).hit, null)
  const equipment = {...snapshot, savedUTC: {'synthetic-BagBrother': stamp(now - 100)},
    characters: [{...char, equipment: [{slot: 3, id: 12, cur: 4, max: 20}]}]}
  assert.equal(raid(equipment, null).durability.lowestPercent, 20)
  const args = {view: 'raid'}
  const {structuredContent} = callTool(resolveTool('readiness', args), args, {owner: id, snapshot: offline}, now)
  assert.equal(structuredContent.hit.src, 'Owner snapshot/ForeverLink/stats')
  assert.equal(structuredContent.hit.as_of, stamp(now - 20))
}

function combatMarksUnobservedPetDamage() {
  const row = {id: 1, eventTime: now - 2, duration: 10, damage: 1000, deaths: 0, abilities: []}
  const {encounters: [observed, unobserved]} = call('my_combat', {}, {encounters: [
    {...row, petDamage: 0}, {...row, eventTime: now - 1, petDamage: 300},
  ]})
  assert.equal(observed.petDamageObserved, true)
  assert.equal(unobserved.petDamageObserved, false)
  assert.match(unobserved.petDamageNote, /no attributable pet damage/i)
}

if (process.argv[2] === 'audit') { hunterAuditAccountsForShotsAndActivePet(); process.exit(0) }
if (process.argv[2] === 'raid') { raidReadinessUsesDatedCaptures(); process.exit(0) }
if (process.argv[2] === 'combat') { combatMarksUnobservedPetDamage(); process.exit(0) }
hunterAuditAccountsForShotsAndActivePet()
raidReadinessUsesDatedCaptures()
combatMarksUnobservedPetDamage()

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
