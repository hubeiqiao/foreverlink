import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import catalog from '../data/statistics.json' with {type: 'json'}
import titles from '../data/achievement-titles.json' with {type: 'json'}
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {companionQuery} from '../server/companion-tools.mjs'
import {projectLive} from '../server/live-schema.mjs'

const now = 1796400000
const id = 'fixture-owner'
const key = '!FLK2:statistics'.padEnd(121, '_')
const sample = {rows: [[1096, 12], [1095, 0], [60, 40], [328, '1,234g 5s'], [334, 1230405], [1336, 'Humanoid (45)'], [999999, 3]]}
function live(body = sample, version = '0.4.65') {
  const meta = {eventTime: now - 60, lineTime: now - 60, observedAt: now - 60, source: 'general.log'}
  const parts = body ? JSON.stringify(body).match(/.{1,500}/gs) : []
  return projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: {player: {...meta, data: {name: 'Oak', level: 60}}}, client: {...meta, data: {version}},
    recipes: body ? {[key]: {...meta, data: {profession: key, count: parts.length, recipes: parts.map(name => ({name}))}}} : {}}}})
}
const ask = (tool, args, state = live()) => callTool(resolveTool(tool, args), args, assembleState(null, state), now).structuredContent
const boss = 'General Drakkisath kills (Upper Blackrock Spire)', bossZh = '消灭达基萨斯将军（黑石塔上层）'

test('the addon reads the Statistics tab out of combat, after bosses and only sends changes', () => {
  execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'statistics'], {stdio: 'pipe'})
})

test('every statistic has a name and belongs to one group', () => {
  const ids = catalog.categories.flatMap(row => row.ids)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.every(id => titles.titles[id]?.length === 2))
})

test('a statistic answers by ID, boss, wing or group in either language', () => {
  for (const query of ['1096', 'Drakkisath', '达基萨斯']) {
    assert.deepEqual(Object.values(ask('character', {view: 'detail', section: 'statistics.' + query}).statistics.groups), [{[boss]: 12}], query)
  }
  const all = ask('character', {view: 'detail', section: 'statistics', lang: 'zh'}).statistics
  // Gold, text, zero and a statistic without a known name are all there.
  assert.equal(Object.values(all.groups).flatMap(Object.values).length, sample.rows.length)
  assert.deepEqual(all.groups['其他'], {'Statistic 999999': 3})
  assert.deepEqual(all.groups['地下城与团队副本 / 消灭首领'], {[bossZh]: 12, '消灭达格兰·索瑞森大帝（黑石深渊）': 0})
  assert.deepEqual(Object.values(all.groups['角色 / 财富']), ['1,234g 5s', '123g 4s 5c'])
  assert.deepEqual(Object.values(all.groups['杀敌 / 怪物']), ['Humanoid (45)'])
  const {evidence, sourceTable} = ask('character', {view: 'detail', section: 'statistics'})
  assert.ok(Object.values(sourceTable ?? {}).includes('general.log/statistics') || evidence.some(row => row.src === 'general.log/statistics'))
  assert.equal(ask('character', {view: 'detail', section: 'statistics.nothing'}).statistics.status, 'not_found')
  assert.equal(Object.values(ask('character', {view: 'detail', section: 'statistics.1095'}).statistics.groups)[0]['Emperor Dagran Thaurissan kills (Blackrock Depths)'], 0)
  assert.equal(ask('character', {view: 'detail', section: 'statistics.6145'}).statistics.status, 'not_found', 'never a zero for a row the tab did not list')
})

test('two statistics with one English name both show', () => {
  const state = live({rows: [[1097, 12], [15031, 0]]})
  const kills = ask('combat', {view: 'encounters', instance: 'Stratholme'}, state).lifetimeBossKills.kills
  assert.deepEqual(kills, {'Baron Rivendare kills (Stratholme)': 12, 'Baron Rivendare kills (Stratholme) [15031]': 0})
  assert.deepEqual(Object.values(ask('character', {view: 'detail', section: 'statistics.Rivendare'}, state).statistics.groups), [kills])
})

test('an untouched "most used" statistic is none, not zero', () => {
  const {groups} = ask('character', {view: 'detail', section: 'statistics'}, live({rows: [[1125, 0], [344, 0]]})).statistics
  assert.deepEqual(Object.values(groups)[0], {[titles.titles[1125][0]]: 'none', [titles.titles[344][0]]: 0})
})

test('abbreviations and names find only their own dungeon', () => {
  const rows = catalog.categories.find(row => row.id === 14821).ids.map(id => [id, 1])
  const find = instance => Object.keys(ask('combat', {view: 'encounters', instance}, live({rows})).lifetimeBossKills.kills).map(name => name.match(/\((.+?)\)/)[1])
  for (const [query, ...expected] of [['SM', 'Scarlet Monastery'], ['ST', 'Sunken Temple'], ['UBRS', 'Upper Blackrock Spire'], ['黑下', 'Lower Blackrock Spire'],
    ['ZF', "Zul'Farrak"], ['RFC', 'Ragefire Chasm'], ['Stockades', 'Stormwind Stockade'], ['Dire Maul North', 'Dire Maul'], ['DM', 'Deadmines', 'Dire Maul'],
    ['Blackrock Spire', 'Lower Blackrock Spire', 'Upper Blackrock Spire'], ['斯坦索姆', 'Stratholme'], ['Whitemane', 'Scarlet Monastery'], ['raid'], ['boss']]) {
    assert.deepEqual([...new Set(find(query))].sort(), expected, query)
  }
  assert.match(ask('combat', {view: 'encounters', instance: 'raid'}, live({rows})).lifetimeBossKills.note, /no boss under this name/)
})

test('a full tab fits one answer', () => {
  const rows = catalog.categories.flatMap(row => row.ids).map(id => [id, 123456])
  const {statistics, page} = ask('character', {view: 'detail', section: 'statistics', lang: 'zh'}, live({rows}))
  assert.equal(page, undefined)
  assert.equal(Object.values(statistics.groups).flatMap(Object.keys).length, rows.length)
  const en = ask('character', {view: 'detail', section: 'statistics', lang: 'en'}, live({rows}))
  assert.equal(Object.values(en.statistics.groups).flatMap(Object.keys).length, rows.length)
})

test('without the data the answer names the addon version, never zero', () => {
  // The addon is new enough, but has not read the tab yet.
  const waiting = ask('combat', {view: 'encounters'}, live(null)).lifetimeBossKills.needs
  assert.match(waiting, /first read/)
  assert.doesNotMatch(waiting, /update/)
  for (const state of [live(null, '0.4.64')]) {
    assert.match(ask('character', {view: 'detail', section: 'statistics'}, state).statistics.needs, /0\.4\.65/)
    assert.match(ask('combat', {view: 'encounters'}, state).lifetimeBossKills.needs, /0\.4\.65/)
    assert.match(ask('activity', {view: 'dungeon'}, state).lifetimeBossKills.needs, /0\.4\.65/)
  }
})

const fight = (i, success, more = {}) => ({id: 3069, encounter: '达基萨斯将军', instance: '黑石塔', instanceID: 229, difficulty: 1, start: now - i * 3600 - 100,
  eventTime: now - i * 3600, duration: 100, damage: 1000, petDamage: 0, deaths: 0, abilities: [], success, ...more})
const db = {names: {bosses: {'达基萨斯将军': 'General Drakkisath', '比斯巨兽': 'The Beast'}, instances: {229: 'Blackrock Spire'}}}
const fights = [...Array.from({length: 12}, (_, i) => fight(i + 1, i % 6 !== 5)), fight(20, true, {id: 3067, encounter: '比斯巨兽'})]
const combat = args => companionQuery(null, live(), 'my_combat', args, now, {owner: id, encounters: fights, db})

test('fights are counted over the whole history, not the rows on the page', () => {
  const out = combat({lang: 'en', limit: 2})
  assert.equal(out.encounters.length, 2)
  assert.deepEqual(out.measuredFights.bosses.map(({boss, kills, wipes}) => [boss, kills, wipes]), [['General Drakkisath', 10, 2], ['The Beast', 1, 0]])
  assert.deepEqual(out.olderFights, {count: 11, nextOffset: 2})
  assert.deepEqual(out.lifetimeBossKills.kills, {[boss]: 12})
})

test('an instance filter works in the other language, by wing and by boss', () => {
  for (const lang of ['en', 'zh']) for (const instance of ['Blackrock Spire', '黑石塔', 'Upper Blackrock Spire', '黑石塔上层']) {
    assert.equal(combat({lang, instance}).measuredFights?.bosses.length, 2, lang + instance)
  }
  for (const lang of ['en', 'zh']) for (const instance of ['General Drakkisath', '达基萨斯将军']) {
    assert.deepEqual(combat({lang, instance}).measuredFights.bosses.map(row => row.kills), [10], lang + instance)
  }
  // The log does not say which wing, so a wing filter says so.
  assert.match(combat({lang: 'en', instance: 'UBRS'}).wingNote, /either wing/)
  assert.equal(combat({lang: 'en', instance: 'Blackrock Spire'}).wingNote, undefined)
  // An English client, asked in Chinese.
  const english = fights.map(row => ({...row, instance: 'Blackrock Spire', encounter: 'General Drakkisath'}))
  for (const instance of ['黑石塔', '黑石塔上层', '黑上', 'UBRS']) {
    assert.equal(companionQuery(null, live(), 'my_combat', {instance}, now, {owner: id, encounters: english, db}).encounters.length, 8, instance)
  }
  assert.equal(combat({lang: 'zh', instance: 'Stratholme'}).encounters.length, 0)
  assert.equal(combat({lang: 'zh', instance: 'Molten Core'}).measuredFights, undefined)
  assert.deepEqual(combat({lang: 'zh', instance: 'UBRS'}).lifetimeBossKills.kills, {[bossZh]: 12})
})

test('the next page holds the older fights', () => {
  const state = {...assembleState(null, live()), db, combat: {id, encounters: fights}}
  const page = (offset, args = {view: 'encounters', limit: 5, offset}) => callTool(resolveTool('combat', args), args, state, now).structuredContent
  const seen = [page(0), page(5), page(10)].flatMap(out => out.encounters.map(row => row.endedAt))
  assert.equal(new Set(seen).size, 13)
})

test('a page cut by size continues from its first missing fight', () => {
  const abilities = Array.from({length: 40}, (_, i) => ({id: 10000 + i, name: 'Fixture Ability ' + i, damage: 100000 + i, hits: 100, crits: 20, casts: 50}))
  const big = Array.from({length: 40}, (_, i) => fight(i + 1, true, {abilities}))
  const state = {...assembleState(null, live()), db, combat: {id, encounters: big}}
  const seen = []
  let offset = 0, pages = 0, cut = false
  while (offset !== undefined && pages++ < 40) {
    const args = {view: 'encounters', offset}
    const out = callTool(resolveTool('combat', args), args, state, now).structuredContent
    seen.push(...out.encounters.map(row => row.endedAt))
    if (out.page?.nextOffset) cut = true
    if (out.page?.nextOffset && out.olderFights) assert.equal(out.olderFights.nextOffset, out.page.nextOffset)
    assert.equal(Boolean(out.lifetimeBossKills), offset === 0)
    offset = out.page?.nextOffset ?? out.olderFights?.nextOffset
  }
  assert.ok(cut, 'the fixture must be large enough to be cut')
  assert.deepEqual([seen.length, new Set(seen).size], [40, 40])
})

test('malformed statistics never pass', () => {
  const stored = body => live(body).characters[id].sections.statistics?.data
  assert.deepEqual(stored({rows: [[1096, 12], ['x', 1], 5, [1, 1.5], [2, 'a\nb'], [3, 'x'.repeat(97)], [4, null]], player: 'Private'}), {rows: [[1096, 12], [1, 1.5]]})
  assert.equal(stored({rows: []}), undefined)
})
