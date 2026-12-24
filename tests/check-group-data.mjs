import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {PURGE_CN_GROUP_ROWS, groupDataBlock, knownRegion} from '../server/group-data.mjs'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {expanded} from './provenance.mjs'

const callTool = expanded(compactCallTool)
const now = Math.floor(Date.now() / 1000), id = 'synthetic-owner'
const sec = data => ({data, eventTime: now - 10, source: 'general.log'})
const member = (name, damage, extra) => ({...(name ? {name} : {}), damage, petDamage: 0, healing: 0, overheal: 0, absorbs: 0, taken: 0,
  interrupts: 0, dispels: 0, casts: 9, activePct: 90, deaths: [], takenBy: [], ...extra})
const players = [member('Zedsynth', 900), member('Midsynth', 500, {self: true}), member(null, 999), member('Alphasynth', 100)]
const fight = {id: 55, key: '55:9:1', start: now - 100, eventTime: now - 60, duration: 40, success: false, encounter: 'Fixture Boss', difficulty: 9,
  damage: 500, petDamage: 0, deaths: 0, petDeaths: 0, ownerEvents: 20, abilities: [{id: 75, name: 'Auto Shot', pet: false, damage: 500}],
  rank: {rank: 2, players: 4, sharePct: 20}, raid: {players, totals: {damage: 2499}, abilities: [], spells: []}}
// Regions arrive as text in a save and live capture, and as the client's number in the player section.
const input = ({save, portal, number, encounters = [fight], addon = '0.4.67', ...rest} = {}) => assembleState(
  {...(save ? {region: save} : {}), characters: [{id, job: 'HUNTER', level: 60}]},
  {version: 1, ...(portal ? {region: portal} : {}), currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true, addonVersion: addon},
    characters: {[id]: {client: sec({version: addon}), sections: {player: sec({class: 'HUNTER', level: 60, ...(number ? {region: number} : {}), addonVersion: addon,
      group: {size: 2, members: [{name: 'Zedsynth', class: 'MAGE', level: 60}]}})}}}}, null,
  {combat: {id, encounters}, histories: {combat: {count: 1}, raid: {count: 1}}, ...rest})
const ask = async (view, state, args = {}) => (await callTool({group: 'raid_combat', encounters: 'my_combat'}[view], {id, lang: 'en', ...args}, state)).structuredContent
const others = /Zedsynth|Alphasynth/

test('one CN observation decides, and a region nobody reported is not treated as US', () => {
  for (const values of [['CN'], ['cn'], [5], ['5'], ['US', 5], [null, 'CN']]) assert.equal(groupDataBlock(knownRegion(...values)), 'cn', String(values))
  for (const values of [[], [null], [undefined, ''], ['XX'], [0], [{}]]) assert.equal(groupDataBlock(knownRegion(...values)), 'unknown', String(values))
  for (const region of ['US', 'EU', 'KR', 'TW', 1, 2, 3, 4]) assert.equal(groupDataBlock(knownRegion(region)), null, String(region))
})

for (const [label, regions, reason] of [['CN as text', {save: 'CN'}, /China realms.*operator/], ['CN as the number 5', {number: 5}, /China realms/],
  ['CN from the client portal', {portal: 'CN'}, /China realms/], ['CN beside a US default', {save: 'US', number: 5}, /China realms/],
  ['an unknown region', {}, /region of this character is not known yet/]]) {
  test(label + ' shows no other player and still reviews the player', async () => {
    const state = input(regions)
    const group = await ask('group', state)
    assert.deepEqual([group.status, group.players], ['unavailable', []])
    assert.match(group.reason, reason)
    assert.equal(group.encounterSync, undefined)
    const own = await ask('encounters', state)
    assert.equal(own.encounters.length, 1)
    assert.equal(own.encounters[0].damage, 500)
    for (const out of [group, own, (await callTool('character', {id, section: 'player'}, state)).structuredContent,
      (await callTool('whoami', {}, state)).structuredContent]) assert.doesNotMatch(JSON.stringify(out), others)
    assert.doesNotMatch(JSON.stringify(own.encounters), /sharePct|"rank"/)
    assert.equal(state.histories.raid, undefined)
  })
}

test('China and unknown realms are never told to turn on logging, update or upload logs', async () => {
  const states = [input({save: 'CN'}), input({save: 'CN', encounters: []}), input({save: 'CN', encounters: [], addon: '0.4.40'}),
    input({save: 'CN', encounters: [], addon: '0.4.68'}), input({encounters: []})]
  for (const state of states) for (const view of ['group', 'encounters']) for (const lang of ['en', 'zh']) {
    assert.equal(JSON.stringify(await ask(view, state, {lang})).match(/.{0,300}(?:combatlog|combat logging|Advanced Combat|flk settings|warcraftlogs|update the (helper|client|companion)|团长).{0,60}/i)?.[0], undefined)
  }
})

test('neither China realms nor Chinese answers offer a raid leader review', async () => {
  const menu = async (region, lang, name = 'my_combat') => (await callTool(name, {id, lang}, input({save: region}))).structuredContent.followUp.endWith.join()
  for (const name of ['my_combat', 'whoami']) {
    assert.match(await menu('US', 'en', name), /Raid leader: review a wipe/)
    for (const out of [await menu('CN', 'en', name), await menu('CN', 'zh', name), await menu('US', 'zh', name)]) assert.doesNotMatch(out, /Raid leader|团长/)
  }
})

test('other regions keep the group, ordered by name', async () => {
  const group = await ask('group', input({save: 'US'}))
  assert.deepEqual(group.players.map(p => p.name), ['Alphasynth', 'Midsynth', 'Zedsynth', undefined].map((n, i) => n ?? group.players[i].name))
  assert.equal(group.players.length, 4)
  assert.equal(group.players[1].self, true)
  const own = await ask('encounters', input({save: 'US'}))
  assert.equal(own.encounters[0].rank.rank, 2)
})

test('a local group carrier is unpacked and then dropped for China realms', async () => {
  const carrier = {eventTime: now - 10, lineTime: now - 10, observedAt: now - 10, source: 'general.log', data: {profession: '!FLK2:group'.padEnd(121, '_'), count: 1,
    recipes: [{name: JSON.stringify({group: {inGroup: true, kind: 'party', size: 2, members: [{class: 'MAGE', level: 60}]}})}]}}
  for (const [region, kept] of [['US', true], ['CN', false], [undefined, false]]) {
    const player = {eventTime: now - 10, lineTime: now - 10, source: 'general.log', data: {class: 'HUNTER', level: 60}}
    const state = assembleState({region, characters: [{id, job: 'HUNTER'}]}, {version: 1, currentCharacter: id, updatedAt: now,
      characters: {[id]: {sections: {player}, recipes: {[carrier.data.profession]: carrier}}}})
    assert.equal(JSON.stringify(state.live).includes('MAGE'), kept, String(region))
  }
})

test('local mode reads the group from the encounter under the same check', async () => {
  const live = region => ({raid: undefined, ...input({save: region})})
  assert.equal((await ask('group', live('US'))).players.length, 4)
  assert.deepEqual((await ask('group', live('CN'))).players, [])
})

test('a pause names itself and keeps saved values', async () => {
  const out = await ask('encounters', input({save: 'CN', syncPaused: true}))
  assert.match(JSON.stringify(out), /paused syncing for China realms/)
  assert.equal(out.encounters.length, 1)
})

test('stored rows are not deleted by default, and the pause switch can be deployed', () => {
  assert.equal(PURGE_CN_GROUP_ROWS, false)
  const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  assert.match(source('server/deploy.mjs'), /'CN_SYNC_PAUSED'/)
  assert.equal((source('server/live-do.mjs') + source('cloud/account.mjs') + source('cloud/worker.mjs')).match(/purgeCnGroupRows/g).length, 1)
})
