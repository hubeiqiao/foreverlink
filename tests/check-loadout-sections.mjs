import assert from 'node:assert/strict'
import {test} from 'node:test'
import {companionQuery} from '../server/companion-tools.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {expanded} from './provenance.mjs'
import {resolveTool} from '../server/tool-query.mjs'
const callTool = expanded(compactCallTool)

const id = 'synthetic-owner'
const now = 1796410000
const sec = data => ({data, eventTime: now - 10, source: 'general.log'})
const knowledge = {spells: [
  {ids: [75], name: 'Auto Shot', level: 1}, {ids: [5384], name: 'Feign Death', level: 30},
  {ids: [136], name: 'Mend Pet', level: 12}, {ids: [883], name: 'Call Pet', level: 10},
  {ids: [3044, 14281], name: 'Arcane Shot', level: 6},
], rotations: {bm: [3044], mm: [3044], surv: [3044]}, sources: {}}
const sections = job => ({
  player: sec({class: job, level: 60}),
  talents: sec({active: 1, groups: [{group: 1, trees: [{points: 31}, {points: 20}, {points: 0}]}]}),
  spellbook: sec({tabs: [{name: 'General', spells: [{id: 6673, name: 'Battle Shout', rank: 1}, {id: 5242, name: 'Battle Shout', rank: 2}]}]}),
  actionbars: sec({slots: [{slot: 1, type: 'spell', id: 6673, name: 'Battle Shout'}, {slot: 2, type: 'macro', id: 1}]}),
  macros: sec({items: [{id: 1, name: 'Shout', body: '/cast Battle Shout'}]}),
})
const liveFor = job => ({currentCharacter: id, heartbeat: {at: now, gameRunning: true}, characters: {[id]: {sections: sections(job)}}})
const snapshot = job => ({region: 'US', characters: [{id, job, level: 60}], knowledge})

test('a warrior loadout audit gives no Hunter specialization or Hunter training advice', () => {
  const audit = companionQuery(snapshot('WARRIOR'), liveFor('WARRIOR'), 'loadout_audit', {}, now)
  assert.equal(audit.status, 'known')
  assert.equal(audit.spec, null)
  assert.deepEqual(audit.missing, [])
  assert.deepEqual(audit.unlearned, [])
  assert.equal(audit.autoShot, undefined)
  assert.match(audit.classNote, /Hunter/)
  assert.deepEqual(audit.lowerRank.map(row => [row.used, row.highest]), [[6673, 5242]])
  assert.equal(audit.occupiedSlots, 2)
})

test('a hunter loadout audit keeps its specialization and training advice', () => {
  const audit = companionQuery(snapshot('HUNTER'), liveFor('HUNTER'), 'loadout_audit', {}, now)
  assert.equal(audit.spec, 'bm')
  assert.ok(audit.unlearned.some(row => row.id === 5384))
  assert.equal(audit.classNote, undefined)
})

test('the loadout audit names every spell slot with its rank and says what it could not check', () => {
  const live = liveFor('WARRIOR'), own = live.characters[id].sections
  own.actionbars.data.slots.push({slot: 13, type: 'spell', id: 6673, name: 'Battle Shout'}, {slot: 3, type: 'spell', id: 5242, name: 'Battle Shout'},
    {slot: 4, type: 'spell', id: 999999, name: 'Fixture Unknown'})
  own.macros.data.items = [{id: 1, spells: [{id: 5242, rank: 2}], unresolved: 1}, {id: 2, spells: [{id: 5242}]}]
  const audit = companionQuery(snapshot('WARRIOR'), live, 'loadout_audit', {}, now)
  assert.deepEqual(audit.barSpells, [
    {spell: 'Battle Shout', id: 6673, slots: [1, 13], rank: 1, state: 'lower_rank', highestRank: 2},
    {spell: 'Battle Shout', id: 5242, slots: [3], rank: 2, state: 'highest_learned'},
    {spell: 'Fixture Unknown', id: 999999, slots: [4], state: 'not_in_spellbook'}])
  assert.deepEqual(audit.barMacros, [{macro: 1, spells: [{spell: 'Battle Shout', id: 5242, rank: 2}], unresolved: 1}])
  assert.match(audit.barNote, /never leaves the computer/)
})

const read = args => {
  const live = projectLive(liveFor('WARRIOR'))
  return callTool(resolveTool('character', args), args, assembleState(null, live), now).structuredContent
}

for (const section of ['actionbars', 'macros', 'spellbook']) {
  test(`character detail answers section ${section} from the live capture`, () => {
    const result = read({view: 'detail', section})
    assert.ok(result[section], JSON.stringify(result))
    assert.equal(result.why, undefined)
    assert.equal(result.as_of, new Date((now - 10) * 1000).toISOString())
    const status = read({view: 'status'})
    assert.equal(result[section].as_of, status.sections[section].eventTime)
    assert.equal(result[section].as_of, read({view: 'sources'}).sources.live[section].as_of)
  })
}

test('detail sections carry the loadout rows themselves', () => {
  assert.equal(read({view: 'detail', section: 'actionbars'}).actionbars.slots.length, 2)
  const macro = read({view: 'detail', section: 'macros'}).macros.items[0]
  assert.equal(macro.id, 1)
  assert.equal(macro.body, undefined, 'macro text stays private')
  assert.equal(read({view: 'detail', section: 'spellbook'}).spellbook.tabs[0].spells.length, 2)
})

test('missing class never implies Hunter, even with a spec override and Hunter reference data', () => {
  const audit = companionQuery(snapshot(undefined), liveFor(undefined), 'loadout_audit', {spec: 'mm'}, now)
  assert.equal(audit.spec, null)
  assert.deepEqual(audit.unlearned, [])
  assert.deepEqual(audit.missing, [])
})

test('rank checks for a Warrior work by spell ID even without localized action names', () => {
  const live = liveFor('WARRIOR')
  delete live.characters[id].sections.actionbars.data.slots[0].name
  live.characters[id].sections.macros.data.items = [{id: 1, spells: [{id: 6673, rank: 1}]}]
  const audit = companionQuery(snapshot('WARRIOR'), live, 'loadout_audit', {}, now)
  assert.deepEqual(audit.lowerRank.map(row => row.highest), [5242, 5242])
  assert.equal(audit.learned, 1)
})

test('character detail lists key bindings and the keys of each action slot', () => {
  const live = liveFor('HUNTER')
  live.characters[id].sections.actionbars = sec({
    slots: [{slot: 1, type: 'spell', id: 75, name: 'Auto Shot'}, {slot: 62, type: 'spell', id: 3044, name: 'Arcane Shot'}],
    bindings: [['1', 'ACTIONBUTTON1'], ['SHIFT-BUTTON4', 'MULTIACTIONBAR1BUTTON2'], ['F', 'MULTIACTIONBAR1BUTTON2'],
      ['W', 'MOVEFORWARD'], ['BAD KEY', 'X'], ['G', 'A|B']],
  })
  const args = {view: 'detail', section: 'actionbars'}
  const result = callTool(resolveTool('character', args), args, assembleState(null, projectLive(live)), now).structuredContent
  assert.deepEqual(result.actionbars.slots.map(row => row.keys), [['1'], ['SHIFT-BUTTON4', 'F']])
  assert.deepEqual(result.actionbars.bindings, [['1', 'ACTIONBUTTON1'], ['SHIFT-BUTTON4', 'MULTIACTIONBAR1BUTTON2'],
    ['F', 'MULTIACTIONBAR1BUTTON2'], ['W', 'MOVEFORWARD']])
  assert.match(result.actionbars.bindingsNote, /not listed is unbound/)
  // A full client binding list is not cut to the 64-row page.
  live.characters[id].sections.actionbars.data.bindings = Array.from({length: 200}, (_, i) => ['CTRL-' + i, 'COMMAND' + i])
  const full = callTool(resolveTool('character', args), args, assembleState(null, projectLive(live)), now).structuredContent
  assert.equal(full.actionbars.bindings.length, 200)
})

test('a warlock reads each demon\'s spells and ranks in detail and talents', () => {
  const demons = [{family: 'Imp', name: 'Imp', level: 60, seenAt: now - 3600, abilities: [{spell: 11763, name: 'Firebolt', rank: 7}]},
    {family: 'Voidwalker', name: 'Voidwalker', level: 60, seenAt: now - 60, abilities: [{spell: 11775, name: 'Torment', rank: 6}]}]
  const live = {...liveFor('WARLOCK')}
  live.characters[id].sections.pet = sec({present: false, demons})
  live.characters[id].sections.talents = sec({active: 1, groups: [{group: 1, trees: [{points: 0, talents: []}]}]})
  const input = assembleState(snapshot('WARLOCK'), projectLive(live))
  const read = (tool, view, args = {}) => callTool(resolveTool(tool, {view, ...args}), {view, ...args}, input, now).structuredContent
  const pet = read('character', 'detail').live.pet
  assert.deepEqual(pet.demons.map(row => [row.family, row.abilities[0].rank, row.ageSeconds]), [['Imp', 7, 3600], ['Voidwalker', 6, 60]])
  assert.match(pet.demonsNote, /summon a demon to refresh/)
  const talents = read('character', 'talents')
  assert.equal(talents.pet.status, 'no_pet_talents')
  assert.deepEqual(talents.pet.demons.map(row => row.abilities[0].spell), [11763, 11775])
})

test('PvP shows rank points and each battleground with per-map totals', () => {
  const live = {...liveFor('HUNTER')}
  const match = (map, result, minutes, honor, points) => ({map, startedAt: now - 7200, endedAt: now - 7200 + minutes * 60,
    queueSeconds: 120, durationSeconds: minutes * 60, result, killingBlows: 3, honorableKills: 20, deaths: 2, honorGained: honor,
    rankPointsGained: points, marks: [[20558, result === 'win' ? 3 : 1]], reputation: [[890, 35]]})
  live.characters[id].sections.pvp = sec({rank: 6, honor: 900, rankPoints: {earned: 1650, threshold: 5000, level: 6},
    matches: [match('Warsong Gulch', 'win', 18, 300, 400), match('Warsong Gulch', 'loss', 38, 200, 150), match('Arathi Basin', 'win', 20, 500, 600)]})
  const input = assembleState(snapshot('HUNTER'), projectLive(live))
  const pvp = callTool(resolveTool('character', {view: 'pvp'}), {view: 'pvp'}, input, now).structuredContent
  assert.deepEqual([pvp.rankPoints.earned, pvp.rankPoints.threshold, pvp.rankPoints.level], [1650, 5000, 6])
  assert.equal(pvp.battlegrounds.matches.length, 3)
  assert.deepEqual(pvp.battlegrounds.matches[0].marks.map(({item, name, count}) => [item, name, count]), [[20558, 'Warsong Gulch Mark of Honor', 3]])
  assert.equal(pvp.battlegrounds.matches[0].reputation[0].name, 'Silverwing Sentinels')
  const wsg = pvp.battlegrounds.perMap.find(row => row.map === 'Warsong Gulch')
  assert.deepEqual([wsg.matches, wsg.wins, wsg.losses, wsg.averageMinutes, wsg.honorGained, wsg.rankPointsGained, wsg.rankPointsPerHour],
    [2, 1, 1, 28, 500, 550, 550])
  assert.equal(pvp.matches, undefined)
  delete live.characters[id].sections.pvp.data.matches
  const none = callTool(resolveTool('character', {view: 'pvp'}), {view: 'pvp'}, assembleState(snapshot('HUNTER'), projectLive(live)), now).structuredContent
  assert.match(none.battlegroundsNote, /0\.4\.41/)
})

test('PvP never reports unknown Honor as zero and dates Honor Points', () => {
  const live = {...liveFor('HUNTER')}
  const match = extra => ({map: 'Warsong Gulch', startedAt: now - 7200, endedAt: now - 6000, durationSeconds: 1200, queueSeconds: 0,
    result: 'win', honorableKills: 20, ...extra})
  const {sections} = live.characters[id]
  const read = (data, meta) => {
    sections.pvp = sec(data)
    if (meta) sections.meta = {...sec({currencies: [{id: 1792, name: 'Honor', quantity: meta.honor}]}), eventTime: meta.at}
    else delete sections.meta
    return callTool(resolveTool('character', {view: 'pvp'}), {view: 'pvp'},
      assembleState(snapshot('HUNTER'), projectLive(live)), now).structuredContent
  }
  // Addons up to 0.4.54 saved the scoreboard's 0 as the result.
  const old = read({rank: 6, honor: 900, matches: [match({honorGained: 0, rankPointsGained: 100}), match({honorGained: 0})]})
  assert.deepEqual(old.battlegrounds.matches.map(m => m.honorGained), [null, null])
  const [total] = old.battlegrounds.perMap
  assert.deepEqual([total.honorGained, total.honorPerHour, total.honorUnknownMatches], [null, null, 2])
  assert.deepEqual([total.rankPointsGained, total.rankPointsPerHour, total.rankPointsUnknownMatches], [100, null, 1])
  assert.match(old.battlegrounds.note, /not a gain of 0/)
  assert.deepEqual([old.honor, old.honorAsOf], [900, new Date((now - 10) * 1000).toISOString()])
  const measured = read({matches: [match({honorGained: 0, honorChange: 0}), match({honorGained: 400, honorChange: 400})]})
  assert.deepEqual(measured.battlegrounds.matches.map(m => m.honorGained), [0, 400])
  assert.deepEqual([measured.battlegrounds.perMap[0].honorGained, measured.battlegrounds.perMap[0].honorPerHour], [400, 600])
  assert.doesNotMatch(measured.battlegrounds.note, /not a gain of 0/)
  assert.deepEqual([measured.honor, measured.honorAsOf], [null, null])
  assert.match(measured.honorNote, /unknown, not 0/)
  // The newer capture wins in either direction.
  assert.deepEqual([read({honor: 0}, {honor: 250, at: now - 5}).honor, read({honor: 300}, {honor: 250, at: now - 500}).honor], [250, 300])
})

test('status and overview say whether the player is grouped, with member classes and levels but never names', () => {
  const live = {...liveFor('PRIEST')}
  const c = live.characters[id]
  const carrier = body => ({...sec(null), data: {profession: '!FLK2:group'.padEnd(121, '_'), count: 1, recipes: [{name: JSON.stringify(body)}]}})
  c.recipes = {['!FLK2:group'.padEnd(121, '_')]: carrier({group: {inGroup: true, kind: 'party', size: 3, leader: true, role: 'HEALER',
    members: [{class: 'MAGE', level: 57, name: 'PartyOtherguy'}, {class: 'Party Otherguy', level: 60}], guid: 'Player-1-0000BEEF'}})}
  const read = (input, view) => callTool(resolveTool('character', {view}), {view}, input, now).structuredContent
  const input = assembleState(snapshot('PRIEST'), projectLive(live))
  const status = read(input, 'status')
  const overview = read(input, 'overview')
  for (const group of [status.group, overview.characters[0].group]) {
    const {members, note, ...rest} = group
    assert.deepEqual(rest, {status: 'known', inGroup: true, kind: 'party', size: 3, leader: true, role: 'HEALER',
      src: 'general.log/player/group', as_of: new Date((now - 10) * 1000).toISOString(), ageSeconds: 10})
    assert.deepEqual(members.map(({src, as_of, ...row}) => row), [{class: 'MAGE', level: 57}, {level: 60}])
    assert.match(note, /names are not collected/)
  }
  assert.doesNotMatch(JSON.stringify([status, overview]), /Otherguy|BEEF/)
  // A carrier from another player record is stale and never revives an old group.
  c.recipes['!FLK2:group'.padEnd(121, '_')].eventTime = now - 20
  assert.equal(read(assembleState(snapshot('PRIEST'), projectLive(live)), 'status').group.status, 'unknown')
  c.sections.player = sec({class: 'PRIEST', level: 60, group: {inGroup: false}})
  const solo = read(assembleState(snapshot('PRIEST'), projectLive(live)), 'overview').characters[0].group
  assert.deepEqual([solo.status, solo.inGroup, solo.members, solo.note], ['known', false, undefined, undefined])
})
