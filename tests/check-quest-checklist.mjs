// Named lists of completed and open quests for one place, or for every dungeon.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'

const id = 'aaaa1111-h', now = 1796450005
const quest = (n, z, over = {}) => ({n, z, l: 58, rl: 50, r: 77, s: {npc: [10]}, f: {npc: [10]}, ...over})
const db = {source: 'test', build: 'x', npcs: {}, objects: {}, items: {}, zonesZh: {Stratholme: '斯坦索姆', Tanaris: '塔纳利斯', Scholomance: '通灵学院'},
  quests: {
    901: quest('Fixture Flesh', 'Stratholme', {zn: '测试血肉'}), 902: quest('Fixture Relics', 'Stratholme'), 903: quest('Fixture Baron', 'Stratholme', {p1: [902]}),
    904: quest('Fixture Horde', 'Stratholme', {r: 178}), 905: quest('Fixture Later', 'Stratholme', {rl: 60, l: 60}), 906: quest('Fixture Other Branch', 'Stratholme', {ex: [901]}),
    911: quest('Fixture Students', 'Scholomance'), 921: quest('Fixture Water', 'Tanaris'), 931: quest('Stockade Riots', 'Tanaris'), 941: quest('Tanaris', 'Scholomance'),
  }}
const snapshot = {savedUTC: {'aaaa1111-Questie': '2026-12-04T23:37:00Z'},
  characters: [{id, job: 'HUNTER', race: 'NightElf', faction: 'Alliance', level: 58, questieCompleted: [901, 921]}]}
const live = {currentCharacter: id, characters: {[id]: {sections: {quests: {eventTime: now - 60, data: {quests: [{id: 911, title: 'Fixture Students', complete: true}]}}}}}}
const ask = (args, snap = snapshot, catalog = db) => callTool(resolveTool('journal', args), args, assembleState(structuredClone(snap), structuredClone(live), catalog), now).structuredContent
const chain = (quest, lang = 'en', ...rest) => ask({view: 'chain', quest, lang}, ...rest)
const names = rows => rows.map(q => q.name)

test('one dungeon lists what is done, in the log and left for this character', () => {
  for (const query of ['Stratholme', 'stratholme quests', 'strat quests', '斯坦索姆副本任务', '斯坦索姆任务', '斯坦索姆']) {
    const out = chain(query)
    assert.equal(out.places.length, 1, query)
    const [place] = out.places
    assert.deepEqual([place.place, names(place.completed), names(place.notDone)], ['Stratholme', ['Fixture Flesh'], ['Fixture Relics', 'Fixture Baron', 'Fixture Later']], query)
    assert.deepEqual([place.completedCount, place.notDoneCount], [1, 3])
    assert.deepEqual([place.notDone[1].after, place.notDone[2].needsLevel], [[{quest: 902, name: 'Fixture Relics'}], 60])
  }
  const zh = chain('斯坦索姆任务', 'zh').places[0]
  assert.deepEqual([zh.place, zh.completed[0].name], ['斯坦索姆', '测试血肉'])
})

test('every dungeon at once, and a zone', () => {
  const all = chain('dungeon quests')
  assert.deepEqual(all.places.map(p => p.place).sort(), ['Scholomance', 'Stratholme'])
  assert.deepEqual(all.places.find(p => p.place === 'Scholomance').inLog, [{quest: 911, name: 'Fixture Students', state: 'ready_to_turn_in'}])
  assert.deepEqual(chain('副本任务', 'zh').places.length, 2)
  assert.deepEqual(names(chain('Tanaris quests').places[0].completed), ['Fixture Water'])
})

test('the catalog’s own spellings of dungeons are found', () => {
  const quests = {951: quest('Fixture Miner', 'The Deadmines'), 952: quest('Fixture Orc', 'Blackrock Spire'), 953: quest('Fixture Ogre', 'Dire Maul'), 954: quest('Fixture Sand', 'Tanaris'), 955: quest('Fixture Riot', 'The Stockade')}
  const at = text => chain(text, 'en', snapshot, {...db, quests}).places.map(p => p.place).sort()
  assert.deepEqual(at('dungeon quests'), ['Blackrock Spire', 'Dire Maul', 'The Deadmines', 'The Stockade'])
  assert.deepEqual([at('dm quests'), at('ubrs quests')], [['Dire Maul', 'The Deadmines'], ['Blackrock Spire']])
  assert.deepEqual([at('stockades quests'), at('The Stockade')], [['The Stockade'], ['The Stockade']])
})

test('names of attunement chains keep their chain unless the player asks for quests', () => {
  const quests = {...db.quests, 5505: quest('The Key to Scholomance', 'Western Plaguelands', {zn: '通灵学院的钥匙'}), 6502: quest('Drakefire Amulet', "Onyxia's Lair"), 6503: quest('Fixture Dragon', "Onyxia's Lair")}
  const at = text => chain(text, 'en', snapshot, {...db, quests})
  for (const name of ['Scholomance', '通灵学院', 'scholo']) assert.equal(at(name).target.quest, 5505, name)
  for (const name of ['onyxia', 'onyxia quests']) assert.equal(at(name).target.quest, 6502, name)
  assert.deepEqual(at('Scholomance quests').places.map(p => p.place), ['Scholomance'])
})

test('a quest name still finds the quest', () => {
  assert.equal(chain('Fixture Baron').target.quest, 903)
  assert.equal(chain('Tanaris').target.quest, 941, 'a quest named like a zone wins')
  assert.equal(chain('no such thing').status, 'not_found')
})

test('unread history is never shown as open quests', () => {
  const {questieCompleted, ...char} = snapshot.characters[0]
  const out = chain('Stratholme quests', 'en', {...snapshot, characters: [char]})
  const [place] = out.places
  assert.deepEqual([out.status, place.notDone, place.completed, place.notDoneCount], ['unknown', undefined, undefined, null])
  assert.equal(place.questsHere.length, 5)
})

test('the quest log answer names the way to the lists', () => {
  assert.match(ask({view: 'quests', lang: 'en'}).completedQuests.names, /dungeon quests/)
})

test('a full catalog of dungeon quests fits in one answer', () => {
  const zones = ['Stratholme', 'Scholomance', 'Blackrock Depths', 'Dire Maul', 'Maraudon', 'Uldaman', 'Gnomeregan', 'Razorfen Downs', 'Scarlet Monastery', 'Deadmines']
  const quests = Object.fromEntries(Array.from({length: 250}, (_, i) => [10000 + i, quest(`Fixture quest with a usual title ${i}`, zones[i % zones.length])]))
  const out = chain('dungeon quests', 'en', {...snapshot, characters: [{...snapshot.characters[0], questieCompleted: Array.from({length: 125}, (_, i) => 10000 + i)}]}, {...db, quests})
  assert.equal(out.status, 'known')
  assert.equal(out.places.reduce((sum, p) => sum + p.completed.length + p.notDone.length, 0), 250)
})
