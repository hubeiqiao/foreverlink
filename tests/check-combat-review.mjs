import assert from 'node:assert/strict'
import {test} from 'node:test'
import {companionQuery} from '../server/companion-tools.mjs'
import {callTool} from '../server/mcp-core.mjs'
import {assertTraceable} from './provenance.mjs'

// Invented fights: the numbers have the shape of a real case, never its values.
const id = 'synthetic-owner'
const now = 1796410000
const stamp = t => new Date(t * 1000).toISOString()
const sec = data => ({data, eventTime: now - 10, source: 'general.log'})
const knowledge = {spells: [
  {ids: [75], name: 'Auto Shot'}, {ids: [3044, 14281], name: 'Arcane Shot', nameZh: '奥术射击'},
  {ids: [1978, 13549], name: 'Serpent Sting'}, {ids: [2643, 14288], name: 'Multi-Shot'}, {ids: [19434], name: 'Aimed Shot'},
  {ids: [136], name: 'Mend Pet'},
], rotations: {bm: [3044, 1978, 2643, 19434]}, sources: {}}
const snapshot = {characters: [{id, job: 'HUNTER', level: 60}], knowledge}
const liveWith = (sections = {}, extra = {}) => ({currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true},
  characters: {[id]: {sections: {player: sec({class: 'HUNTER', level: 60}), ...sections}, ...extra}}})
const read = (encounters, args = {}, live = liveWith()) => companionQuery(snapshot, live, 'my_combat', {lang: 'en', ...args}, now, {encounters})
const finding = (out, code) => out.review.findings.find(f => f.code === code)

const shots = (arcane, sting, extra = []) => [{id: 75, name: 'Auto Shot', casts: 180, firstAt: 1}, {id: 14281, name: 'Arcane Shot', casts: arcane, firstAt: 3},
  {id: 13549, name: 'Serpent Sting', casts: sting, firstAt: 5}, ...extra]
const damage = (auto, arcane, sting, pet) => [{id: 75, name: 'Auto Shot', pet: false, damage: auto}, {id: 14281, name: 'Arcane Shot', pet: false, damage: arcane},
  {id: 13549, name: 'Serpent Sting', pet: false, damage: sting}, ...(pet ? [{id: 0, name: 'Melee', pet: true, damage: pet}] : [])]
const pull = (ago, duration, over = {}) => ({id: 700, encounter: 'Fixture Boss', difficulty: 9, instance: 'Fixture Raid', start: now - ago - duration,
  eventTime: now - ago, duration, success: false, damage: 90000, petDamage: 60000, petDamageObserved: true, deaths: 0, petDeaths: 0, ownerEvents: 400,
  abilities: damage(50000, 25000, 15000, 60000),
  casts: {total: 260, perMinute: 26, petTotal: 90, activePct: 95, idleSeconds: 15, longestGapSeconds: 5, longestGapAt: 40, abilities: shots(50, 30)},
  mana: {bucketSeconds: 10, pct: Array(60).fill(60), minPct: 55, below10At: null, gains: {count: 0, total: 0}},
  taken: {total: 4000, abilities: [{id: 0, name: 'Melee', damage: 1000, hits: 2}, {id: 9001, name: 'Fixture Wave', damage: 3000, hits: 6}], killedBy: []},
  split: {owner: {boss: 90000, adds: 0}, pet: {boss: 60000, adds: 0}}, rank: {rank: 5, players: 20, sharePct: 5}, threat: null, ...over})
const kill = pull(100, 596, {success: true, petDeaths: 2, damage: 103480,
  casts: {total: 250, perMinute: 25.2, petTotal: 80, activePct: 86.8, idleSeconds: 78.6, longestGapSeconds: 14, longestGapAt: 300,
    abilities: shots(40, 30, [{id: 982, name: 'Revive Pet', casts: 2, firstAt: 210}])},
  mana: {bucketSeconds: 10, pct: [...Array(19).fill(50), ...Array(20).fill(6), ...Array(21).fill(15)], minPct: 2, below10At: 192, gains: {count: 3, total: 5400}}})
const otherBuild = ago => pull(ago, 300, {petDamage: 0, petDamageObserved: false, abilities: [{id: 19434, name: 'Aimed Shot', pet: false, damage: 60000},
  {id: 75, name: 'Auto Shot', pet: false, damage: 30000}], casts: {...pull(1, 300).casts, petTotal: 0, abilities: [{id: 19434, name: 'Aimed Shot', casts: 40, firstAt: 2},
  {id: 75, name: 'Auto Shot', casts: 90, firstAt: 1}]}})

test('a kill after pulls with another build is reviewed on its own numbers', () => {
  const out = read([kill, otherBuild(2000), otherBuild(3000)])
  const {review} = out
  assert.deepEqual(review.findings.map(f => f.code), ['low_mana', 'idle_time', 'pet_died', 'repeated_hits'])
  assert.deepEqual(review.compared.pulls.map(p => p.build), ['different', 'different'])
  assert.deepEqual(review.compared.pulls[0].onlyInReviewed, ['pet damage', 'Arcane Shot', 'Serpent Sting'])
  assert.deepEqual(review.compared.pulls[0].onlyInThisPull, ['Aimed Shot'])
  assert.match(review.compared.basis, /would mislead/)
  const mana = finding(out, 'low_mana')
  assert.deepEqual([mana.firstUnder10AtSeconds, mana.secondsUnder10, mana.secondsUnder20, mana.manaGains.count], [192, 198, 406, 3])
  const idle = finding(out, 'idle_time')
  // 103480 damage in 596 - 78.6 = 517.4 active seconds is 200 a second.
  assert.deepEqual([idle.idleSeconds, idle.ownDamagePerActiveSecond, idle.estimatedDamage, idle.longestGapAtSeconds], [78.6, 200, 15720, 300])
  const pet = finding(out, 'pet_died')
  assert.deepEqual([pet.petDeaths, pet.revives, pet.firstReviveAtSeconds, pet.petDamageSharePct, pet.estimatedDamage], [2, 2, 210, 36.7, undefined])
})

test('casts are compared with the best earlier pull of a similar build, across ranks', () => {
  const best = pull(2000, 600, {damage: 120000, petDamage: 90000, casts: {...pull(1, 600).casts,
    abilities: [...shots(80, 30).map(a => a.id === 14281 ? {...a, id: 3044} : a), {id: 2643, name: 'Multi-Shot', casts: 20, firstAt: 8}]}})
  const today = pull(100, 600, {casts: {...pull(1, 600).casts, abilities: [{id: 75, name: 'Auto Shot', casts: 180, firstAt: 1},
    {id: 14281, name: 'Arcane Shot', casts: 50, firstAt: 63}, {id: 13549, name: 'Serpent Sting', casts: 30, firstAt: 5}]}})
  const out = read([today, best, pull(4000, 600), pull(5000, 20)])
  assert.equal(out.review.compared.bestPullEndedAt, stamp(now - 2000))
  assert.deepEqual(out.review.compared.pulls.map(p => p.build), ['similar', 'similar', 'not_comparable'])
  const fewer = finding(out, 'fewer_casts')
  // Eight a minute became five: 30 casts at 500 damage each.
  assert.deepEqual([fewer.ability, fewer.castsPerMinute, fewer.bestPullCastsPerMinute, fewer.estimatedMissingCasts, fewer.estimatedDamage],
    ['Arcane Shot', 5, 8, 30, 15000])
  assert.equal(finding(out, 'late_first_use').delaySeconds, 60)
  assert.deepEqual(finding(out, 'ability_not_used').abilities.map(a => [a.ability, a.usedInPulls]), [['Multi-Shot', 1]])
  assert.equal(finding(out, 'lower_pet_damage').estimatedDamage, 30000)
  assert.equal(out.review.findings.length, 5)
  const sizes = out.review.findings.map(f => f.estimatedSeconds ?? f.secondsAffected ?? 0)
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a), 'largest first')
})

test('an ability outside a full cast list is not called unused', () => {
  const filler = Array.from({length: 11}, (_, i) => ({id: 5000 + i, name: 'Filler ' + i, casts: 9, firstAt: 9}))
  const casts = extra => ({...pull(1, 600).casts, abilities: [{id: 75, name: 'Auto Shot', casts: 180, firstAt: 1}, ...filler, ...extra]})
  const out = read([pull(100, 600, {casts: casts([])}), pull(900, 600, {casts: casts([{id: 2643, name: 'Multi-Shot', casts: 10, firstAt: 8}])})])
  assert.equal(finding(out, 'ability_not_used'), undefined)
})

test('time dead is measured only when a gap follows the death', () => {
  const died = {deaths: 1, taken: {total: 4000, abilities: [], killedBy: [{id: 9002, name: 'Fixture Slam', at: 400}]}}
  const known = read([pull(100, 500, {...died, casts: {...kill.casts, idleSeconds: 107.5, longestGapSeconds: 100, longestGapAt: 400}})])
  assert.deepEqual([finding(known, 'died').secondsAffected, finding(known, 'died').untilEnd, finding(known, 'died').killedBy], [100, true, ['Fixture Slam']])
  assert.equal(finding(known, 'idle_time').idleSeconds, 10, 'time dead is not counted again as idle')
  const unknown = read([pull(100, 500, {...died, casts: {...kill.casts, longestGapAt: 100}})])
  assert.match(finding(unknown, 'died').timeDead, /not measurable/)
  assert.equal(finding(unknown, 'died').estimatedDamage, undefined)
  assert.equal(finding(unknown, 'idle_time').timeDeadIncluded, true)
})

// 340 s long, dead from second 88 to the end: the case where the time dead was read as missing shots.
const early = (over = {}) => pull(100, 340, {deaths: 1, damage: 22000, petDamage: 13000, abilities: damage(12000, 6000, 4000, 13000),
  taken: {total: 9000, abilities: [{id: 9001, name: 'Fixture Wave', damage: 6000, hits: 8}], killedBy: [{id: 9001, name: 'Fixture Wave', at: 88}]},
  casts: {total: 40, perMinute: 7, petTotal: 10, activePct: 25, idleSeconds: 255, longestGapSeconds: 253, longestGapAt: 87, abilities: shots(7, 5)},
  mana: {bucketSeconds: 10, pct: [...Array(8).fill(60), ...Array(26).fill(5)], minPct: 5, below10At: null, gains: {count: 0, total: 0}}, ...over})

test('time dead never lowers a cast rate, a hit rate or the pet, and adds no mana finding', () => {
  const out = read([early({casts: {...early().casts, abilities: shots(7, 5).map(a => a.id === 75 ? {...a, casts: 26} : a)}}), pull(2000, 600)])
  assert.equal(out.review.compared.pulls[0].build, 'similar')
  // Arcane Shot: 7 in 88 s is 4.8 a minute alive against 5. Over the whole fight it read as 1.2.
  for (const code of ['fewer_casts', 'ability_not_used', 'lower_pet_damage', 'low_mana', 'idle_time']) assert.equal(finding(out, code), undefined, code)
  assert.equal(out.review.findings[0].code, 'died')
  assert.deepEqual([out.review.fight.aliveSeconds, out.review.fight.ownDpsWhileAlive, out.review.fight.ownDps], [88, 250, 64.7])
  const hits = finding(out, 'repeated_hits')
  assert.deepEqual([hits.hitsPerMinute, hits.earlierHitsPerMinute], [5.45, 0.6])
})

test('casts really missing while alive are still found after a death', () => {
  const fewer = finding(read([early({casts: {...early().casts, abilities: shots(1, 5)}}), pull(2000, 600)]), 'fewer_casts')
  assert.deepEqual([fewer.ability, fewer.casts, fewer.castsPerMinute, fewer.bestPullCastsPerMinute, fewer.timeDeadExcluded], ['Arcane Shot', 1, 0.68, 5, true])
})

test('a best pull that ended in a death is compared by its time alive too', () => {
  const best = pull(2000, 300, {deaths: 1, taken: {total: 1, abilities: [], killedBy: [{id: 1, name: 'Slam', at: 150}]},
    casts: {...pull(1, 300).casts, idleSeconds: 152, longestGapSeconds: 150, longestGapAt: 150, abilities: shots(25, 15).map(a => a.id === 75 ? {...a, casts: 45} : a)}})
  const fewer = finding(read([pull(100, 600, {casts: {...pull(1, 600).casts, abilities: shots(50, 30)}}), best]), 'fewer_casts')
  assert.deepEqual([fewer.castsPerMinute, fewer.bestPullCastsPerMinute, fewer.ability], [5, 10, 'Arcane Shot'])
})

test('an unknown time dead gives no cast comparison and says so', () => {
  const twice = early({deaths: 2, casts: {...early().casts, abilities: shots(1, 1)}})
  const out = read([twice, pull(2000, 600)])
  assert.equal(finding(out, 'fewer_casts'), undefined)
  assert.match(finding(out, 'died').castRates, /Not compared/)
  assert.equal(out.review.fight.aliveSeconds, 'not measurable')
})

test('a review works for a healer, for an old record and for a fight asked for by key', () => {
  const healer = pull(100, 300, {damage: 0, petDamage: 0, abilities: [], threat: {maxPct: 100, aggroCount: 2, samples: 90},
    casts: {...kill.casts, abilities: [{id: 8000, name: 'Fixture Heal', casts: 90, firstAt: 2}]}})
  const priest = {...liveWith({player: sec({class: 'PRIEST', level: 60})})}
  const out = read([healer], {}, priest)
  assert.equal(finding(out, 'idle_time').estimatedDamage, undefined)
  assert.equal(finding(out, 'aggro_gained').times, 2)
  assert.equal(finding(out, 'no_pet_damage'), undefined)
  const {casts, mana, taken, ...old} = pull(100, 300)
  assert.match(read([old]).review.limited, /older companion/)
  const target = pull(5000, 300)
  assert.equal(read([kill, target], {encounter: `700:9:${Math.round(target.start * 1000)}`}).review.fight.endedAt, stamp(now - 5000))
  assert.equal(read([kill], {encounter: 'nope'}).review.status, 'unknown')
  assert.equal(read([]).review, undefined)
  // Another difficulty or boss is never a comparison.
  assert.deepEqual(read([kill, pull(900, 300, {difficulty: 3}), pull(950, 300, {id: 701})]).review.compared.pulls, [])
})

test('one death read twice is shown once and a second death survives', () => {
  const hits = [{before: 0, id: 9002, spell: 'Fixture Slam', by: 'Fixture Boss', amount: 900, overkill: 120, hp: 780},
    {before: 2.5, spell: 'Melee', by: 'Fixture Boss', amount: 300, hp: 1080}]
  const deaths = list => read([], {}, liveWith({deaths: sec({list})})).recentDeaths.map(d => [d.diedAt, d.hits.length])
  assert.deepEqual(deaths([{at: now - 99, hits}, {at: now - 100, hits}]), [[stamp(now - 100), 2]])
  assert.deepEqual(deaths([{at: now - 86, hits: hits.slice(0, 1)}, {at: now - 100, hits}]), [[stamp(now - 100), 2]])
  const other = [{...hits[0], amount: 950, hp: 830}, hits[1]]
  assert.deepEqual(deaths([{at: now - 86, hits: other}, {at: now - 100, hits}]), [[stamp(now - 86), 2], [stamp(now - 100), 2]])
  assert.equal(deaths([{at: now - 50, hits}, {at: now - 400, hits}]).length, 2, 'the same hits minutes apart are two deaths')
})

test('boss fights without combat log data are listed', () => {
  const event = (kind, ago, data, extra = {}) => ({key: kind + ago, kind, eventTime: now - ago, source: 'general.log', data, ...extra})
  const boss = {id: 710, name: 'Fixture Lord', instance: 'Fixture Raid'}
  const live = extra => liveWith({}, {events: [event('encounter', 600, {...boss, phase: 'end', success: true}), event('bosskill', 599, boss),
    event('encounter', 900, {...boss, phase: 'start'}), event('encounter', 5000, {id: 700, name: 'Fixture Boss', phase: 'end', instance: 'Fixture Raid'})], ...extra})
  const measured = pull(5001, 300)
  const out = read([measured], {}, live())
  assert.equal(out.unrecorded.length, 1)
  const [row] = out.unrecorded
  assert.deepEqual([row.boss, row.instance, row.endedAt, row.success, row.newerThanLastMeasured, row.reasonCode],
    ['Fixture Lord', 'Fixture Raid', stamp(now - 600), true, true, 'combat_logging_off'])
  assert.match(out.unrecordedNote, /not the last one played/)
  assert.equal(read([measured], {instance: 'Elsewhere'}, live()).unrecorded, undefined)
  assert.equal(read([measured], {}, live({client: {eventTime: now - 4000, data: {combatLogging: true}}})).unrecorded[0].reasonCode, 'log_incomplete')
  assert.equal(read([measured, pull(601, 200, {id: 710})], {}, live()).unrecorded, undefined)
  // A bare end marker from an older helper still counts.
  assert.equal(read([measured], {}, liveWith({}, {encounterEnd: {id: 712, at: now - 300}})).unrecorded[0].endedAt, stamp(now - 300))
  // A fight that ended seconds ago is still syncing, which the sync notice says.
  const fresh = read([measured], {}, liveWith({}, {events: [event('encounter', 20, {...boss, phase: 'end'})]}))
  assert.equal(fresh.encounterSync.status, 'syncing')
  assert.equal(fresh.unrecorded, undefined)
  const group = companionQuery(snapshot, live(), 'raid_combat', {}, now, {raid: {id, latestCombatAt: now - 5001, encounters: []}})
  assert.equal(group.unrecorded[0].boss, 'Fixture Lord')
  assert.equal(companionQuery(snapshot, live(), 'raid_combat', {}, now, {raid: {id, latestCombatAt: now - 100, encounters: []}}).unrecorded, undefined)
})

// The helper reads the combat log from the start after a character switch. It cannot tell who fought before the
// first login it saw, so it files those fights under the character playing now, without an instance.
test('a fight the helper could not place is not listed under the character playing now', () => {
  const logged = (ago, phase, over = {}) => ({key: phase + ago, kind: 'encounter', eventTime: now - ago, source: 'combatlog',
    data: {id: 720, name: 'Other Lord', phase, ...(phase === 'end' ? {success: true} : {})}, ...over})
  const events = [logged(3000, 'start'), logged(2700, 'end'), logged(2000, 'start')]
  const out = read([], {}, liveWith({}, {events}))
  assert.equal(out.unrecorded, undefined)
  assert.equal(out.encounterSync, undefined)
  const recent = [logged(200, 'end')]
  const outside = {player: sec({class: 'DRUID', level: 12, instance: {type: 'none'}})}
  assert.equal(read([], {}, liveWith(outside, {events: recent})).encounterSync, undefined)
  const group = companionQuery(snapshot, liveWith({}, {events}), 'raid_combat', {}, now, {raid: {id, latestCombatAt: 0, encounters: []}})
  assert.equal(group.unrecorded, undefined)
  // The addon saw it too, or the helper knew the instance: the fight belongs to this character.
  const seen = [logged(2700, 'end', {alsoSeenIn: ['general.log']})]
  assert.equal(read([], {}, liveWith({}, {events: seen})).unrecorded.length, 1)
  const placed = [logged(2700, 'end')].map(e => ({...e, data: {...e.data, instance: 'Fixture Raid'}}))
  assert.equal(read([], {}, liveWith({}, {events: placed})).unrecorded.length, 1)
})

test('a fight without an end is listed from its start or a boss death', () => {
  const start = ago => ({key: 's' + ago, kind: 'encounter', eventTime: now - ago, source: 'general.log', data: {id: 710, name: 'Fixture Lord', instance: 'Fixture Raid', phase: 'start'}})
  const end = ago => ({...start(ago), key: 'e' + ago, data: {...start(ago).data, phase: 'end', success: true}})
  const rows = (events, list = [], encounters = []) => (read(encounters, {}, liveWith({deaths: sec({list})}, {events})).unrecorded ?? [])
    .map(r => [r.boss, r.startedAt ?? r.diedAt ?? r.endedAt, r.reasonCode])
  // Two wipes the player left early, then a kill with both markers.
  assert.deepEqual(rows([start(9000), start(7000), start(3000), end(2200)]), [['Fixture Lord', stamp(now - 2200), 'combat_logging_off'],
    ['Fixture Lord', stamp(now - 7000), 'cut_short'], ['Fixture Lord', stamp(now - 9000), 'cut_short']])
  assert.deepEqual(rows([start(300)]), [], 'a fight that may still be running')
  assert.deepEqual(rows([start(7000)], [], [pull(6500, 500, {id: 710})]), [], 'a measured fight')
  const death = {at: now - 6500, boss: true, instance: 'Fixture Raid', hits: [{before: 0, id: 9002, spell: 'Fixture Slam', by: 'Fixture Lord', amount: 900}]}
  assert.deepEqual(rows([start(7000)], [death]), [['Fixture Lord', stamp(now - 7000), 'cut_short']], 'the death belongs to that fight')
  assert.deepEqual(rows([], [death]), [['Fixture Lord', stamp(now - 6500), 'cut_short']])
  assert.deepEqual(rows([], [{...death, boss: false}]), [])
  assert.deepEqual(rows([], [death], [pull(6400, 300)]), [], 'a death inside a measured fight')
})

// What the last pull went wrong on is measured again in the next one.
const since = (list, code, ability) => read(list).review.sinceLastPull?.checks?.find(c => c.code === code && (!ability || c.ability === ability))
const withCasts = (arcane, extra = {}) => ({casts: {...pull(1, 600).casts, abilities: shots(arcane, 30), ...extra}})

test('a problem of the last pull is checked in this one', () => {
  const best = pull(9000, 600, {damage: 120000, ...withCasts(80)}), last = pull(3000, 600, withCasts(50))
  const fixed = since([pull(100, 300, withCasts(38)), last, best], 'fewer_casts')
  assert.deepEqual([fixed.ability, fixed.last, fixed.now, fixed.result], ['Arcane Shot', 5, 7.6, 'improved'])
  assert.equal(since([pull(100, 600, withCasts(52)), last, best], 'fewer_casts').result, 'unchanged')
  assert.equal(since([pull(100, 600, withCasts(20)), last, best], 'fewer_casts').result, 'worse')
  const out = read([pull(100, 600, withCasts(52)), pull(500, 12), last, best]).review.sinceLastPull
  assert.equal(out.lastPullEndedAt, stamp(now - 3000), 'a reset in between is not the last pull')
})

test('a death counts as fixed only when the fight went past it', () => {
  const last = early({eventTime: now - 3000, start: now - 3340})
  const wave = hits => ({taken: {total: 4000, abilities: hits ? [{id: 9001, name: 'Fixture Wave', damage: 3000, hits}] : [], killedBy: []}})
  const longer = [pull(100, 600, wave(6)), last]
  assert.deepEqual([since(longer, 'died').last, since(longer, 'died').now, since(longer, 'died').result], [1, 0, 'improved'])
  assert.deepEqual([since(longer, 'repeated_hits').last, since(longer, 'repeated_hits').now, since(longer, 'repeated_hits').result], [5.45, 0.6, 'improved'])
  const shorter = [pull(100, 60, wave(0)), last]
  assert.equal(since(shorter, 'died').result, 'not_tested')
  assert.equal(since(shorter, 'repeated_hits').result, 'not_tested')
  assert.equal(since([pull(100, 60, {...wave(0), success: true}), last], 'died').result, 'improved')
  assert.deepEqual(since([early(), last], 'died').nowDeathAtSeconds, [88])
  assert.equal(since([early(), last], 'died').result, 'unchanged')
})

test('mana and idle time compare shares of the time alive', () => {
  const last = {...kill, eventTime: now - 3000, start: now - 3596}
  const better = [pull(100, 600), last]
  assert.deepEqual([since(better, 'low_mana').last, since(better, 'low_mana').now, since(better, 'low_mana').result], [68.12, 0, 'improved'])
  assert.deepEqual([since(better, 'idle_time').now, since(better, 'idle_time').result], [2.5, 'improved'])
  assert.deepEqual([since(better, 'pet_died').last, since(better, 'pet_died').now], [2, 0])
  assert.equal(since([pull(100, 120), last], 'low_mana').result, 'not_tested', 'mana first ran low after 190 s')
  assert.equal(since([pull(100, 120), last], 'pet_died').result, 'not_tested')
  assert.equal(since([pull(100, 600, {mana: null}), last], 'low_mana').result, 'not_measured')
})

test('another build limits the check, and a first pull or a reset has none', () => {
  const last = early({eventTime: now - 3000, start: now - 3340})
  const {sinceLastPull} = read([otherBuild(100), last]).review
  assert.deepEqual(sinceLastPull.checks.map(c => c.code).sort(), ['died', 'repeated_hits'])
  assert.match(sinceLastPull.buildNote, /only deaths/)
  assert.equal(read([kill]).review.sinceLastPull, undefined)
  assert.equal(read([pull(100, 5), kill]).review.sinceLastPull, undefined)
  assert.equal(read([kill, pull(900, 300, {difficulty: 3})]).review.sinceLastPull, undefined)
})

const member = (name, over = {}) => ({name, damage: 1000, ...over})
const group = (ago, duration, players, over = {}) => ({key: 'k' + ago, id: 700, encounter: 'Fixture Boss', difficulty: 9, instance: 'Fixture Raid',
  start: now - ago - duration, eventTime: now - ago, duration, success: false, raid: {players, spells: [[9001, 'Fixture Wave'], [9002, 'Fixture Slam'], [9003, 'Fixture Bolt']],
    totals: {damage: 5000, healing: 3000, overheal: 1000, absorbs: 200, deaths: 3, unattributedPetDamage: 0},
    abilities: [[9001, 5000, 10, 5], [9002, 4000, 7, 2]], pace: {bucketSeconds: 30, dps: [100, 100, 80, 40, 20]}}, ...over})

test('a wipe is summarized from its first death, and attempts name nobody', () => {
  const wave = [9001, 2]
  const wipe = group(100, 150, [member('Anna', {deaths: [[9002, 70]], avoidable: [wave, [9002, 6]], interrupts: 2, interrupted: [[9003, 2]]}),
    member('Bela', {deaths: [[9001, 95]], avoidable: [wave, [9002, 1]], interrupts: 1, interrupted: [[9003, 1]]}),
    member('Cira', {deaths: [[null, 140]], avoidable: [wave]}), member('Dora', {avoidable: [wave]}), member('Enid', {avoidable: [wave]})])
  const rows = [wipe, group(1000, 90, [member('Anna'), member('Bela', {deaths: [[9002, 40]]})]), group(2000, 200, [member('Anna'), member('Bela')], {success: true}),
    group(3000, 60, [member('Zed')], {id: 701})]
  const view = args => companionQuery(snapshot, liveWith(), 'raid_combat', args, now, {raid: {id, encounters: rows}})
  const {review} = view({})
  assert.deepEqual(review.firstDeath, {atSeconds: 70, member: 'Anna', cause: 'Fixture Slam', secondsToEnd: 80, deathsAfter: 2, deathsAfterSharePct: 66.7, deathsInNext30Seconds: 1})
  // The 60 to 90 s window holds the death and belongs to neither side.
  assert.deepEqual(review.aroundFirstDeath, {before: {groupDps: 100, seconds: 60}, after: {groupDps: 30, seconds: 60}})
  assert.deepEqual(review.damageSources.map(s => [s.spell, s.spread, s.membersHit, s.hitsPerMember.max]), [['Fixture Wave', 'raid_wide', 5, 2], ['Fixture Slam', 'uneven', 2, 6]])
  assert.deepEqual(review.interrupts.bySpell, [{spellId: 9003, spell: 'Fixture Bolt', interrupts: 3}])
  assert.equal(review.interrupts.total, 3)
  assert.deepEqual([review.healing.effective, review.healing.overhealPct], [3000, 25])
  assert.deepEqual(review.attempts.map(a => [a.endedAt, a.success, a.firstDeathAtSeconds, a.firstDeathCause]), [[stamp(now - 2000), true, undefined, undefined],
    [stamp(now - 1000), false, 40, 'Fixture Slam'], [stamp(now - 100), false, 70, 'Fixture Slam']])
  assert.deepEqual(review.commonFirstDeathCause, {cause: 'Fixture Slam', attempts: 2, ofAttemptsWithKnownCause: 2})
  assert.ok(!/Anna|Bela|Cira/.test(JSON.stringify(review.attempts)))
  assert.match(review.notRecorded, /Boss health/)
  assert.match(view({anonymous: true}).review.firstDeath.member, /^Player \d$/)
  assert.match(view({encounter: 'k2000'}).review.noDeaths, /No member death/)
})

test('an ability cast in recent fights is not reported as missing from the bars', () => {
  const book = [[14281, 'Arcane Shot'], [13549, 'Serpent Sting'], [14288, 'Multi-Shot'], [19434, 'Aimed Shot'], [136, 'Mend Pet']]
  const live = liveWith({spellbook: sec({tabs: [{name: 'All', spells: book.map(([spell, name]) => ({id: spell, name, rank: 2}))}]}),
    actionbars: sec({slots: [{slot: 1, type: 'macro', id: 1}, {slot: 2, type: 'macro', id: 2}]}), macros: sec({items: [{id: 1, unresolved: 1}, {id: 2, unresolved: 1}]}),
    talents: sec({active: 1, groups: [{group: 1, trees: [{points: 31}, {points: 10}, {points: 0}]}]})})
  const encounters = [pull(100, 300, {casts: {...kill.casts, abilities: [{id: 3044, name: 'Arcane Shot', casts: 5, firstAt: 1}, {id: 77777, name: 'Serpent Sting', casts: 5, firstAt: 1}]},
    abilities: [{id: 14288, name: 'Multi-Shot', pet: false, damage: 10}, {id: 19434, name: 'Aimed Shot', pet: true, damage: 10}]}), pull(9000, 300)]
  const audit = companionQuery(snapshot, live, 'loadout_audit', {lang: 'en'}, now, {encounters})
  assert.deepEqual(audit.missing.map(s => s.name), ['Mend Pet', 'Aimed Shot'])
  assert.deepEqual(audit.castRecentlyButNotSeenOnBars.map(s => [s.name, s.lastCastAt]),
    [['Arcane Shot', stamp(now - 100)], ['Serpent Sting', stamp(now - 100)], ['Multi-Shot', stamp(now - 100)]])
  assert.equal(companionQuery(snapshot, live, 'loadout_audit', {lang: 'en'}, now).castRecentlyButNotSeenOnBars, undefined)
})

// The client reports the spell a macro shows as the slot's ID, not the macro index.
test('a macro slot that carries a spell ID puts that spell on the bars', () => {
  const book = [[14281, 'Arcane Shot'], [13549, 'Serpent Sting'], [14288, 'Multi-Shot'], [19434, 'Aimed Shot'], [136, 'Mend Pet']]
  const live = liveWith({spellbook: sec({tabs: [{name: 'All', spells: book.map(([spell, name]) => ({id: spell, name, rank: 2}))}]}),
    actionbars: sec({slots: [{slot: 2, type: 'macro', id: 19434}, {slot: 61, type: 'macro', id: 3044}, {slot: 3, type: 'macro', id: 136}, {slot: 4, type: 'macro', id: 99999}]}),
    macros: sec({items: [{id: 121, spells: [{id: 19434}, {id: 13549}], unresolved: 0}, {id: 122, spells: [{id: 14281, rank: 1}], unresolved: 0},
      {id: 136, spells: [], unresolved: 0}, {id: 137, spells: [{id: 14288}], unresolved: 0}]}),
    talents: sec({active: 1, groups: [{group: 1, trees: [{points: 31}, {points: 10}, {points: 0}]}]})})
  const audit = companionQuery(snapshot, live, 'loadout_audit', {lang: 'en'}, now, {encounters: [kill]})
  // Slot 3 is the macro with index 136, so Mend Pet, spell 136, is still missing.
  assert.deepEqual(audit.missing.map(s => s.name), ['Mend Pet', 'Multi-Shot'])
  assert.equal(audit.castRecentlyButNotSeenOnBars, undefined)
  assert.deepEqual(audit.lowerRank, [{macro: 122, usedRank: 1, highest: 14281, name: 'Arcane Shot'}])
})

test('a failed pull of seconds without a death is a false start, not a wipe', () => {
  const calm = [member('Anna', {avoidable: [[9001, 3]]}), member('Bela', {avoidable: [[9001, 3]]})]
  const none = {totals: {damage: 5000, deaths: 0}}
  const start = group(300, 1.2, calm, {raid: {...group(1, 1, calm).raid, ...none}})
  const killed = group(100, 170, calm, {success: true, raid: {...group(1, 1, calm).raid, ...none}})
  const view = (encounters, args = {}) => companionQuery(snapshot, liveWith(), 'raid_combat', args, now, {raid: {id, encounters}})
  const kept = view([killed, start])
  assert.deepEqual(kept.review.attempts.map(a => a.falseStart), [true, undefined])
  assert.deepEqual(kept.otherEncounters.map(r => [r.success, r.falseStart]), [[false, true]])
  assert.equal(kept.lastWipe.status, 'none')
  assert.match(kept.lastWipe.note, /Trash wipes are not recorded/)
  assert.ok(kept.review.damageSources.length)
  const shown = view([killed, start], {encounter: 'k300'})
  assert.equal(shown.encounter.falseStart, true)
  assert.match(shown.review.falseStartNote, /not a wipe/)
  assert.deepEqual(shown.review.damageSources, [])
  // People die in a real wipe, however short. A longer failure has something to review.
  const short = group(500, 6, [member('Anna', {deaths: [[9002, 3]]}), member('Bela')])
  const long = group(700, 10, calm, {raid: {...group(1, 1, calm).raid, ...none}})
  const counted = group(900, 6, calm)
  const out = view([killed, start, short, long, counted])
  assert.deepEqual(out.otherEncounters.map(r => r.falseStart), [true, undefined, undefined, undefined])
  assert.deepEqual(out.lastWipe, {key: 'k500', name: 'Fixture Boss', endedAt: stamp(now - 500)})
  assert.equal(view([short, killed]).lastWipe.key, 'k500')
  assert.equal(view([short, killed], {encounter: 'k500'}).lastWipe, undefined, 'the wipe itself is shown')
  assert.ok(!/Anna|Bela/.test(JSON.stringify([out.lastWipe, out.otherEncounters])))
  const own = read([pull(100, 1.2, {mana: {...kill.mana, below10At: 0.5}})])
  assert.deepEqual(own.review.findings, [])
  assert.match(own.review.noFindings, /false start/)
})

test('time under 10% mana never exceeds the fight left after it began', () => {
  const pct = [...Array(8).fill(50), 4, 5, 6, 9, 4, 5]
  const mana = finding(read([pull(100, 136.4, {mana: {bucketSeconds: 10, pct, minPct: 2, below10At: 87.1, gains: {count: 0, total: 0}}})]), 'low_mana')
  assert.deepEqual([mana.secondsUnder10, mana.secondsUnder20, mana.secondsAffected], [49.3, 56.4, 49.3])
})

test('casts missed without mana are not counted as a loss', () => {
  const best = pull(2000, 600, {casts: {...pull(1, 600).casts, abilities: shots(80, 30, [{id: 2643, name: 'Multi-Shot', casts: 20, firstAt: 8}])},
    abilities: [...damage(50000, 25000, 15000, 60000), {id: 2643, name: 'Multi-Shot', pet: false, damage: 8000}]})
  const rich = read([pull(100, 600), best])
  const poor = read([pull(100, 600, {mana: {...kill.mana, below10At: 192}}), best])
  assert.ok(finding(rich, 'ability_not_used').estimatedDamage > 0)
  assert.equal(finding(rich, 'ability_not_used').note, undefined)
  const unused = finding(poor, 'ability_not_used')
  assert.deepEqual([unused.estimatedDamage, unused.estimatedSeconds, unused.estimate], [undefined, undefined, undefined])
  assert.match(unused.note, /mana/)
  assert.match(finding(poor, 'fewer_casts').note, /mana/)
})

test('a revive explains a pet death the log did not count', () => {
  const casts = {...kill.casts, abilities: shots(40, 30, [{id: 982, name: 'Revive Pet', casts: 1, firstAt: 84}])}
  const missed = read([pull(100, 300, {casts})])
  assert.equal(missed.encounters[0].petDeaths, 0)
  assert.match(missed.encounters[0].petDeathsNote, /time .*unknown/)
  assert.equal(finding(missed, 'pet_died').note, missed.encounters[0].petDeathsNote)
  assert.equal(read([kill]).encounters[0].petDeathsNote, undefined)
  assert.equal(read([pull(100, 300)]).encounters[0].petDeathsNote, undefined)
})

test('own, pet and total damage per second are told apart', () => {
  const {encounters: [row], fieldGuide, review} = read([pull(100, 300), pull(900, 200)])
  assert.deepEqual([row.dps, row.petDps, row.totalDps], [300, 200, 500])
  assert.match(fieldGuide, /totalDps/)
  assert.deepEqual([review.fight.dps, review.fight.ownDps, review.fight.petDps], [500, 300, 200])
  assert.deepEqual(review.compared.pulls.map(p => [p.dps, p.ownDps, p.petDps]), [[750, 450, 300]])
  const {petDamage, ...old} = pull(100, 300)
  assert.equal(read([old]).encounters[0].totalDps, 300)
})

test('the review reaches the answer whole, inside the response budget', () => {
  const long = i => '霜'.repeat(19) + i
  const full = i => pull(100 + i * 900, 590 + i, {encounter: '雪'.repeat(20), petDeaths: 1, deaths: 3, damage: 123456789, petDamage: 98765432,
    abilities: Array.from({length: 8}, (_, j) => ({id: 1000000 + j, name: long(j), pet: j > 5, damage: 12345678})),
    casts: {...kill.casts, abilities: Array.from({length: 12}, (_, j) => ({id: 1000000 + j, name: long(j), casts: 100 - i, firstAt: i ? 1 : 100.5}))},
    mana: {...kill.mana, pct: Array(60).fill(8)}, threat: {maxPct: 100, aggroCount: 3, samples: 900},
    taken: {total: 99999, abilities: Array.from({length: 8}, (_, j) => ({id: 2000000 + j, name: long(j), damage: 50000, hits: 99})),
      killedBy: [1, 2, 3].map(j => ({id: 2000000 + j, name: long(j), at: 100.1 * j}))}})
  const encounters = Array.from({length: 12}, (_, i) => full(i))
  const input = {snapshot, live: liveWith(), owner: id, combat: {id, encounters}}
  const result = callTool('my_combat', {lang: 'zh'}, input, now)
  const bytes = new TextEncoder().encode(JSON.stringify(result)).length
  assert.ok(bytes <= 48 * 1024, bytes)
  const {review, encounters: shown} = result.structuredContent
  assert.equal(review.findings.length, 5)
  assert.equal(review.compared.pulls.length, 8)
  assert.ok(review.compared.pulls.every(p => p.build && p.dps))
  assert.ok(shown.every(e => e.damage && e.dps && e.casts && e.taken), 'every fight shown keeps its measurements')
  const {nextOffset} = result.structuredContent.page
  assert.equal(nextOffset, shown.length)
  const older = callTool('my_combat', {lang: 'zh', offset: nextOffset}, input, now).structuredContent
  assert.ok(older.encounters[0].endedAt < shown.at(-1).endedAt, 'the next page continues with older fights')
  assertTraceable(result.structuredContent, 'my_combat')
  console.log(`my_combat worst case: ${bytes} bytes, ${shown.length} fights, review ${JSON.stringify(review).length} chars`)
  const typicalResult = callTool('my_combat', {}, {...input, combat: {id, encounters: [kill, ...Array.from({length: 9}, (_, i) => otherBuild(1000 + i * 700))]}}, now)
  console.log(`my_combat typical: ${new TextEncoder().encode(JSON.stringify(typicalResult)).length} bytes, page ${JSON.stringify(typicalResult.structuredContent.page)}`)
})

test('a wipe is compared with the attempt before it, without names', () => {
  const at = (ago, duration, died, hits, over) => group(ago, duration, [member('Anna', died ? {deaths: [[9002, died]]} : {}), member('Bela')],
    {raid: {...group(1, 1, []).raid, players: [member('Anna', died ? {deaths: [[9002, died]]} : {}), member('Bela')], abilities: hits ? [[9001, 5000, hits, 2]] : []}, ...over})
  const review = rows => companionQuery(snapshot, liveWith(), 'raid_combat', {}, now, {raid: {id, encounters: rows}}).review.sinceLastAttempt
  const out = review([at(100, 240, 180, 8), at(900, 120, 40, 12)])
  assert.deepEqual([out.lastFirstDeathAtSeconds, out.firstDeathAtSeconds, out.firstDeathResult], [40, 180, 'improved'])
  assert.deepEqual(out.damage, [[9001, null, 3, 1, 'improved']])
  assert.doesNotMatch(JSON.stringify(out), /Anna|Bela/)
  assert.equal(review([at(100, 35, null, 0), at(900, 120, 40, 12)]).firstDeathResult, 'not_tested')
  assert.deepEqual(review([at(100, 35, null, 0), at(900, 120, 40, 12)]).damage[0].slice(1), ['Fixture Wave', 3, null, 'not_recorded'])
  assert.equal(review([at(100, 240, 180, 8)]), undefined)
})

test('death summaries count recorded damage in the last five seconds only', () => {
  const hits = [{before: 0, id: 3044, amount: 400, overkill: 80}, {before: 2, id: 3044, amount: 350},
    {before: 5, spell: 'Bolt', amount: 50}, {before: 5.01, spell: 'Wave', amount: 900}]
  const out = read([], {}, liveWith({deaths: sec({list: [{at: now - 10, maxHealth: 1000, hits},
    {at: now - 60, hits: [{before: 0, id: 99999, amount: 20}]}, {at: now - 120, hits: []}]})}))
  const [first, unnamed, empty] = out.recentDeaths.map(d => d.summary)
  assert.deepEqual(first, {seconds: 5, damage: 800, percentOfMaxHealth: 80, hits: 3,
    mostRepeated: {what: 'Arcane Shot', hits: 2}, killingBlow: {what: 'Arcane Shot', amount: 400, overkill: 80}})
  assert.equal(unnamed.percentOfMaxHealth, null)
  assert.equal(unnamed.mostRepeated, null)
  assert.deepEqual(unnamed.killingBlow, {what: null, amount: 20, overkill: null})
  assert.equal(empty.killingBlow, null)
  assert.equal(empty.damage, null)
  assert.match(out.recentDeathsGuide, /recorded hits only/i)
  assert.match(out.recentDeathsGuide, /healing and unused defensives are unknown/i)
})

test('five full death recaps keep their summaries under the wire limit', () => {
  const list = Array.from({length: 5}, (_, i) => ({at: now - 60 * (i + 1), maxHealth: 2000,
    hits: Array.from({length: 8}, (_, j) => ({before: j / 2, amount: 300, spell: 'Fixture Wave', by: 'Fixture Boss'}))}))
  const input = {snapshot, live: liveWith({deaths: sec({list})}), owner: id, combat: {id, encounters: [kill]}}
  const result = callTool('my_combat', {lang: 'en'}, input, now)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 48 * 1024)
  assert.deepEqual(result.structuredContent.recentDeaths.map(d => d.summary.percentOfMaxHealth), Array(5).fill(120))
})

test('crowded encounters limit 1 and older pages keep every dated death headline ahead of optional detail', async () => {
  const {resolveTool} = await import('../server/tool-query.mjs')
  const {default: table} = await import('../data/spell-damage.json', {with: {type: 'json'}})
  const spell = j => '暗影烈焰冲击波（强化）' + j
  const abilities = Array.from({length: 12}, (_, i) => ({id: 8000 + i, name: spell(i), damage: 8000, hits: 10, casts: 10, firstAt: 1}))
  const encounters = Array.from({length: 35}, (_, i) => pull(100 + i * 800, 590, {abilities: abilities.slice(0, 8),
    taken: {total: 90000, abilities: abilities.slice(0, 8), killedBy: abilities.slice(0, 3)}, casts: {...kill.casts, abilities}}))
  const list = Array.from({length: 5}, (_, i) => ({at: now - 60 * (i + 1), zone: '黑石塔', instance: '黑石塔', boss: true,
    maxHealth: 2000, hits: Array.from({length: 8}, (_, j) => ({before: j / 2, id: 5000 + j, hp: 200 * j,
      amount: 300 + i, overkill: j ? 0 : 55, spell: spell(j), by: '烈焰守卫队长'}))}))
  const spells = Object.keys(table.spells).slice(0, 20).map(n => ({id: Number(n), name: spell(n)}))
  const fights = Array.from({length: 24}, (_, i) => ({start: now - 45 * (i + 1), secs: 40, foe: '烈焰守卫队长',
    level: 60, foeLevel: 61, taken: 1200, done: {total: 8000, spells: spells.slice(i % 6, i % 6 + 6).map(s => [s.id, 1500])},
    casts: spells.slice(0, 6).map(s => [s.id, 3])}))
  const live = liveWith({deaths: sec({list}), mobfights: sec({fights}), spellbook: sec({tabs: [{spells}]}),
    stats: sec({spellPower: {fire: 200, shadow: 100, nature: 100, holy: 200, frost: 200, arcane: 200}})})
  const input = {snapshot, live, owner: id, combat: {id, encounters}}
  for (const offset of [0, 2]) {
    const args = {view: 'encounters', limit: 1, lang: 'zh', offset}
    const result = callTool(resolveTool('combat', args), args, input, now)
    const out = result.structuredContent
    const bytes = Buffer.byteLength(JSON.stringify(result))
    assert.ok(bytes + 1024 <= 48 * 1024)
    assert.equal(out.page.truncated, true)
    assert.equal(out.recentDeaths.length, 5)
    assert.deepEqual(JSON.parse(result.content[0].text).recentDeaths, out.recentDeaths)
    for (const [i, d] of out.recentDeaths.entries()) {
      assert.equal(d.diedAt, stamp(list[i].at))
      assert.equal(d.summary.seconds, 5)
      assert.equal(d.summary.damage, (300 + i) * 8)
      assert.equal(d.summary.hits, 8)
      assert.equal(d.summary.percentOfMaxHealth, 120 + i * 0.4)
      assert.equal(d.summary.killingBlow.what, spell(0))
      assert.equal(d.summary.killingBlow.overkill, 55)
    }
    assert.ok(out.encounters[0].damage && out.review.fight)
    assertTraceable(out, 'my_combat')
    console.log('Death headlines, offset, bytes', out.recentDeaths.length, offset, bytes)
  }
})
