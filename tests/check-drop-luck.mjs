import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'

const now = 1796400000, id = 'fixture-owner', day = 86400
const sec = data => ({data, eventTime: now - 60, source: 'general.log'})
const loot = (ago, i = 0) => ({key: `loot:${ago}:${i}`, kind: 'loot', eventTime: now - ago, source: 'general.log', data: {id: 900 + i, name: 'Fixture Robe', count: 1, instance: 'Blackrock Spire'}})
const state = (events, rows = [[1096, 34]]) => assembleState(null, {currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true}, characters: {[id]: {events,
  client: {eventTime: now, data: {version: '0.4.65'}}, sections: {player: sec({level: 60, zone: 'Winterspring'}), statistics: sec({rows})}}}})
const ask = (tool, args, input) => callTool(resolveTool(tool, args), args, input, now)
const log = (events, args = {}) => ask('activity', {view: 'dungeon', ...args}, state(events)).structuredContent

test('the dungeon log looks back 14 days by default and always states its window', () => {
  const out = log([loot(15 * day), loot(13 * day), loot(5 * 3600)])
  assert.equal(out.events.length, 2)
  assert.deepEqual([out.window.from, out.window.to, out.window.days], [new Date((now - 14 * day) * 1000).toISOString(), new Date(now * 1000).toISOString(), 14])
  assert.match(out.window.note, /older loot is not shown/i)
  const empty = log([])
  assert.match(empty.window.note, /not proof that an item never dropped/i)
})

test('a chosen window is kept and stated, up to the 14 days on record', () => {
  const out = log([loot(5 * 3600), loot(600)], {sinceMinutes: 240})
  assert.deepEqual([out.events.length, out.window.days], [1, 0.17])
  assert.equal(log([loot(20 * day)], {sinceMinutes: 10 ** 9}).window.days, 14)
})

test('two weeks of loot stay inside the response limit and say how to read on', () => {
  const out = ask('activity', {view: 'dungeon'}, state(Array.from({length: 2000}, (_, i) => loot(2000 - i, i))))
  assert.ok(Buffer.byteLength(JSON.stringify(out)) <= 48 * 1024)
  const {events, page, window} = out.structuredContent
  assert.equal(events[0].item, 2899, 'newest first')
  assert.ok(events.length >= 20 && page.nextOffset === events.length)
  assert.equal(window.events, 2000)
})

test('the cloud loads the same window as the answer states', () => {
  const source = readFileSync(new URL('../server/live-do.mjs', import.meta.url), 'utf8')
  assert.match(source, /dungeonSince\(args, /)
  assert.doesNotMatch(source, /: 240\)/)
})

test('a boss without its own counter is unknown, with the way to work out the odds', () => {
  const kills = instance => ask('combat', {view: 'encounters', instance}, state([])).structuredContent.lifetimeBossKills
  const beast = kills('The Beast')
  assert.deepEqual(beast.kills, {})
  assert.match(beast.note, /unknown, not zero/i)
  for (const {dropOdds} of [beast, kills('Drakkisath'), log([])]) {
    assert.match(dropOdds, /\(1 - rate\) \^ kills/)
    assert.match(dropOdds, /cite/i)
    assert.match(dropOdds, /do not improve the next/i)
    assert.doesNotMatch(dropOdds, /\d+(\.\d+)?%/, 'no hosted drop rate')
  }
})

test('the encounter list says where ordinary kills can be found', () => {
  const kills = [[107, 5120], [1096, 34]], input = state([], kills)
  const out = args => ask('combat', {view: 'encounters', ...args}, input).structuredContent
  assert.match(out({}).ordinaryKills, /not recorded one by one.*statistics\.Creatures/)
  assert.doesNotMatch(out({}).ordinaryKills, /section loot/)
  assert.equal(out({instance: 'Blackrock Spire'}).ordinaryKills, undefined)
  const {statistics} = ask('character', {view: 'detail', section: 'statistics.Creatures'}, input).structuredContent
  assert.deepEqual(Object.values(statistics.groups['Kills / Creatures']), [5120])
  const bare = assembleState(null, {currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true}, characters: {[id]: {events: [],
    client: {eventTime: now, data: {version: '0.4.65'}}, sections: {player: sec({level: 60, zone: 'Winterspring'})}}}})
  assert.equal(ask('combat', {view: 'encounters'}, bare).structuredContent.ordinaryKills, undefined)
})
