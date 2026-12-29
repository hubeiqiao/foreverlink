import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {evidenceFor} from '../server/evidence.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {characterState} from '../server/live-tools.mjs'
import {levelingBoosts} from '../server/leveling-boosts.mjs'

const id = 'fixture', now = 1796400060, readAt = now - 60
const wrap = (data, eventTime) => ({data, eventTime, lineTime: eventTime, observedAt: eventTime, source: 'general.log'})
const iso = t => new Date(t * 1000).toISOString()
const partialBuffs = [{name: 'Cry', spellID: 1304452, remainingSeconds: 90}, {name: 'Blessing'}, {name: 'Short', remainingSeconds: 20}]
const data = {kinds: ['auras', 'stats'], readAt, partialBuffs}
function fixture(marker = data, complete, unavailable = readAt) {
  const sections = {player: wrap({name: 'Oak', class: 'WARRIOR', level: 30, faction: 'Alliance'}, now - 5),
    hiddenNow: wrap(marker, now - 5)}
  if (complete) sections.auras = wrap({buffs: []}, complete)
  return projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true},
    characters: {[id]: {sections, client: wrap({version: '0.4.81'}, now - 65), recipes: {},
      unavailable: unavailable ? {auras: {...wrap({}, unavailable), reason: 'collector_unavailable'}} : {}}}})
}
function ask(name, options, live = fixture()) {
  const args = {lang: 'en', ...options}
  return callTool(resolveTool(name, args), args, assembleState(null, live), now, {renderCard: name === 'character_card'}).structuredContent
}
const expected = [{...partialBuffs[0], remainingSeconds: 30}, {name: 'Blessing'}]
const boosts = (live, at = now) => levelingBoosts({live, id, lang: 'en', now: at}).cityBuffs

test('a stats resend cannot refresh a buff timer in either character panel', () => {
  for (const section of ['auras', 'buffs']) {
    const panel = ask('character', {view: 'detail', section}).auras
    assert.deepEqual(panel.buffs, expected)
    assert.deepEqual([panel.partial, panel.state, panel.eventTime, panel.ageSeconds], [true, 'as_of', iso(readAt), 60])
    assert.match(panel.explain, /game hid some buffs/i)
    assert.match(panel.explain, /unknown/i)
  }
})

test('raid readiness and raid card keep the partial warning beside the readable buffs', () => {
  for (const name of ['readiness', 'character_card']) {
    const raid = ask(name, {view: 'raid'})
    if (name === 'character_card') assert.ok(raid.card.raid)
    assert.deepEqual(raid.buffs, expected, name)
    assert.match(raid.buffsNote, /game hid some buffs/i)
    assert.equal(raid.buffsAsOf, iso(readAt))
    assert.doesNotMatch(JSON.stringify(raid), /not_active|buffs? (?:missing|expired|inactive)/i)
  }
})

test('leveling answers confirm only observed city buffs while their timers last', () => {
  for (const [name, view] of [['journal', 'next'], ['character', 'talents']]) {
    const city = ask(name, {view}).levelingBoosts.cityBuffs
    assert.deepEqual(city.buffs.map(row => row.state), ['active', 'unknown'])
    assert.equal(city.buffs[0].endsAt, iso(readAt + 90))
    assert.equal(city.read_as_of, iso(readAt))
    assert.match(city.note, /game hid some buffs/i)
  }
  assert.ok(boosts(fixture(), now + 31).buffs.every(row => row.state === 'unknown'))
  assert.ok(boosts(fixture({kinds: ['auras']}, now - 90, null)).buffs.every(row => row.state === 'unknown'))
})

test('a city buff seen without its remaining time is never called inactive', () => {
  const live = fixture({kinds: []}, now - 2, null)
  live.characters[id].sections.auras.data.buffs = [{name: 'Cry', spellID: 1304452}]
  assert.equal(boosts(live).buffs[0].state, 'unknown')
  assert.equal(boosts(live).buffs[1].state, 'not_active')
})

test('a newer complete or unavailable read supersedes even a later stats resend', () => {
  const live = fixture(data, now - 10)
  assert.deepEqual(live.characters[id].sections.hiddenNow.data, {kinds: ['stats']})
  const panel = characterState(live, id, now).auras
  assert.deepEqual(panel.buffs, [])
  assert.equal(panel.partial, undefined)
  assert.ok(boosts(live).buffs.every(row => row.state === 'not_active'))
  const hidden = fixture(data, null, now - 10)
  assert.equal(characterState(hidden, id, now).auras.status, 'unknown')
  assert.ok(boosts(hidden).buffs.every(row => row.state === 'unknown'))
})

test('partial rows and their capture time are projected together or dropped together', () => {
  const project = marker => fixture(marker).characters[id].sections.hiddenNow.data
  assert.deepEqual(project({...data, partialBuffs: [{name: 'Blessing', caster: 'Private'}]}),
    {...data, partialBuffs: [{name: 'Blessing'}]})
  for (const bad of [undefined, -1, 0, 1.5, '42', now]) assert.deepEqual(project({...data, readAt: bad}), {kinds: data.kinds})
  for (const rows of [null, [], Array(65).fill({name: 'a'}), [{name: '|Hitem'}], [{name: 'Player-42-abc'}],
    [{name: ' '}], [{spellID: 1}], [{name: 'x', spellID: -1}], [{name: 'x', remainingSeconds: 1.2}],
    [{name: 'x', remainingSeconds: -1}], [partialBuffs[0], {name: 'x', spellID: '1'}]]) {
    assert.deepEqual(project({...data, partialBuffs: rows}), {kinds: data.kinds})
  }
  assert.deepEqual(project({...data, kinds: ['stats']}), {kinds: ['stats']})
})

test('the panel cites the partial observation even when a previous complete read is still stored', () => {
  const live = fixture(data, now - 120)
  const evidence = evidenceFor('character', {}, {live}, id, {section: 'buffs'}, now)
  const row = evidence.observations.find(row => row.src.endsWith('/auras'))
  assert.deepEqual([row.as_of, row.state], [iso(readAt), 'as_of'])
})
