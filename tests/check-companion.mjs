import assert from 'node:assert/strict'
import { companionQuery } from '../server/companion-tools.mjs'
import { callTool } from '../server/mcp-core.mjs'
import { resolveTool, tools } from '../server/tool-query.mjs'
import { characterState, liveQuery } from '../server/live-tools.mjs'
import { COMBAT_RECORD_BYTES, combatRecord, projectLive } from '../server/live-schema.mjs'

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

function petAbilitiesTalentsAndLastSeen() {
  const details = {family: 'Cat', level: 58,
    abilities: [{spell: 17253, name: 'Fixture Bite', rank: 3}, {spell: 4188, name: 'Fixture Stamina', rank: 2, passive: true}],
    actionBar: [{slot: 1, command: 'PET_ACTION_ATTACK', autocastAllowed: false, autocastEnabled: false},
      {slot: 2, spell: 17253, name: 'Fixture Bite', rank: 3, autocastAllowed: true, autocastEnabled: true}],
    talents: {source: 'GetTalentInfo', unspent: 1, talents: [{name: 'Fixture Cobra Reflexes', tree: 'Ferocity', tier: 1, col: 1, rank: 2, max: 2}]}}
  const withPet = data => ({...live, characters: {[id]: {sections: {...c.sections, pet: sec(data)}}}})
  const summoned = characterState(withPet({present: true, ...details}), id, now).pet
  assert.deepEqual(summoned.abilities.map(a => [a.spell, a.rank]), [[17253, 3], [4188, 2]])
  assert.equal(summoned.actionBar[1].autocastEnabled, true)
  assert.equal(summoned.talents.talents[0].rank, 2)
  const dismissed = characterState(withPet({present: false, lastSeen: {...details, seenAt: now - 3600}}), id, now).pet
  assert.equal(dismissed.present, false)
  assert.deepEqual(dismissed.lastSeen.abilities.map(a => a.rank), [3, 2])
  assert.equal(dismissed.lastSeen.ageSeconds, 3600)
  assert.equal(dismissed.lastSeen.seenAt, new Date((now - 3600) * 1000).toISOString())
  const view = liveQuery(snapshot, withPet({present: false, lastSeen: {...details, seenAt: now - 3600}}), 'talents', {}, now).pet
  assert.deepEqual(view.talents, [{talent: 'Fixture Cobra Reflexes', tree: 'Ferocity', rank: 2, maxRank: 2, row: 1, column: 1}])
  assert.deepEqual([view.unspentPoints, view.fromLastSeen, view.ageSeconds], [1, true, 3600])
  const none = liveQuery(snapshot, withPet({present: true, talents: {status: 'unavailable', reason: 'no pet talent API'}}), 'talents', {}, now).pet
  assert.equal(none.status, 'unavailable')
  assert.match(tools.find(t => t.name === 'character').description, /pet abilities with ranks.*pet talents/)
}

if (process.argv[2] === 'audit') { hunterAuditAccountsForShotsAndActivePet(); process.exit(0) }
if (process.argv[2] === 'raid') { raidReadinessUsesDatedCaptures(); process.exit(0) }
if (process.argv[2] === 'combat') { combatMarksUnobservedPetDamage(); process.exit(0) }
hunterAuditAccountsForShotsAndActivePet()
raidReadinessUsesDatedCaptures()
combatMarksUnobservedPetDamage()
petAbilitiesTalentsAndLastSeen()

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
assert.equal(combat.encounters[0].threat, null)
assert.match(combat.encounters[0].metricsNote, /older companion/)

function bossMetricsRoundTrip() {
  const metrics = {
    casts: {total: 40, perMinute: 12, petTotal: 3, activePct: 81.5, idleSeconds: 37, longestGapSeconds: 9.2, longestGapAt: 120.4,
      abilities: [{id: 3044, name: 'Arcane Shot', casts: 12, firstAt: 1.2, extra: 'drop'}]},
    mana: {bucketSeconds: 10, pct: [100, null, 41], minPct: 8, below10At: 150.1, gains: {count: 1, total: 1800}},
    taken: {total: 9000, abilities: [{id: 0, name: 'Melee', damage: 6000, hits: 12}], killedBy: [{id: 18435, name: 'Flame Breath', at: 190}]},
    split: {owner: {boss: 30000, adds: 4000}, pet: {boss: 5000, adds: 1000}},
    rank: {rank: 3, players: 38, sharePct: 4.1, others: [{name: 'Someone', damage: 1}]},
    threat: {maxPct: 87.5, aggroCount: 1, samples: 240, unit: 'boss1'},
  }
  const live = projectLive({combat: {id, encounters: [{key: '1:9:1', id: 1084, encounter: 'Onyxia', difficulty: 9, instance: 'Lair',
    start: now - 200, eventTime: now - 1, duration: 199, success: true, damage: 34000, petDamage: 6000, deaths: 1, petDeaths: 0,
    ownerEvents: 50, abilities: [], ...metrics, sourceGUID: 'Player-1-00000001'}]}})
  const packed = combatRecord(live.combat.encounters[0])
  assert.ok(new TextEncoder().encode(JSON.stringify(packed)).length < COMBAT_RECORD_BYTES)
  assert.deepEqual(packed.rank, {rank: 3, players: 38, sharePct: 4.1})
  assert.equal(packed.casts.abilities[0].extra, undefined)
  assert.ok(!JSON.stringify(packed).includes('Player-1'))
  const [fight] = call('my_combat', {lang: 'zh'}, {encounters: [packed]}).encounters
  assert.equal(fight.casts.abilities[0].name, '奥术射击')
  assert.deepEqual(fight.mana.pct, [100, null, 41])
  assert.equal(fight.taken.killedBy[0].name, 'Flame Breath')
  assert.deepEqual(fight.threat, {maxPct: 87.5, aggroCount: 1, samples: 240})
  assert.equal(fight.threatNote, undefined)
  const [noThreat] = call('my_combat', {}, {encounters: [{...packed, threat: undefined}]}).encounters
  assert.equal(noThreat.threat, null)
  assert.match(noThreat.threatNote, /UnitDetailedThreatSituation/)
  const [noMana] = call('my_combat', {}, {encounters: [{...packed, mana: undefined, manaReason: 'advanced_log_off'}]}).encounters
  assert.equal(noMana.mana, null)
  assert.match(noMana.manaNote, /Advanced Combat Logging/)
  assert.equal(noMana.manaReason, undefined)
}
bossMetricsRoundTrip()
console.log('companion tools: onboarding, loadout, raid, PvP and combat passed')
