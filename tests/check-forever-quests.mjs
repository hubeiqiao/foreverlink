import assert from 'node:assert/strict'
import {test} from 'node:test'
import registry from '../data/forever_quests.json' with {type: 'json'}
import {closedQuest} from '../server/forever-content.mjs'
import {executeTool, resolveTool} from '../server/tool-query.mjs'

const now = Date.parse('2026-12-25T20:00:00Z') / 1000
const id = 'synthetic'
const NAXX = 9137, AQ = 8859, OLD = 8905
const quests = {
  [NAXX]: {n: 'Savage Fronds', zn: '野性之叶', l: 60, rl: 55, rp: [[529, 200]], s: {npc: [1]}, f: {npc: [1]}},
  [AQ]: {n: 'Secrets of the Colossus - Zora', l: 60, rl: 60, rp: [[529, 200]], s: {npc: [1]}},
  [OLD]: {n: 'An Earnest Proposition', l: 60, rl: 58},
  5942: {n: 'Hidden Treasures', zn: '隐藏的宝藏', l: 60, rl: 55, rp: [[529, 200]], p1: [5721], f: {npc: [1]}},
  5721: {n: 'The Battle of Darrowshire', l: 60, rl: 55, s: {npc: [1]}, nx: 5942},
  5001: {n: 'Other branch', l: 60, rl: 55, rp: [[529, 100]], ex: [5002]},
  ...Object.fromEntries(Array.from({length: 9}, (_, i) => [5100 + i, {n: 'Open quest ' + i, l: 60, rl: 55, rp: [[529, 10]]}])),
}
const db = {source: 'QuestieDB (Forever) TOC data', quests, items: {}, npcs: {1: {n: 'Keeper', at: ['Eastern Plaguelands', 71, 48]}}}
const state = ({log = [], done = [5002], offers} = {}) => ({db, owner: id,
  snapshot: {characters: [{id, job: 'HUNTER', level: 60, race: 'Human', faction: 'Alliance', questieCompleted: done, context: {saved_at: {}}}],
    factions: {529: '银色黎明'}, factions_en: {529: 'Argent Dawn'}},
  live: {currentCharacter: id, characters: {[id]: {sections: {
    quests: {eventTime: now - 60, data: {quests: log}},
    rep: {eventTime: now - 60, data: {factions: [{id: 529, name: 'Argent Dawn', standing: 6, min: 9000, max: 21000, value: 18534}]}},
    ...(offers ? {offers: {eventTime: now - 60, data: {npcs: [{npc: 1, t: now - 60, lvl: 60, q: offers, full: true}]}}} : {}),
  }}}}})
const journal = (args, input) => executeTool(resolveTool('journal', args), args, input, now)
const reputation = (input, faction = 'Argent Dawn') => journal({view: 'reputation', faction}, input)
const ids = out => out.factions[0].quests.map(row => row.quest)

test('the list is sourced, has no duplicates and names what is closed', () => {
  assert.match(registry.verified_at, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(registry.source.every(url => new URL(url).protocol === 'https:'))
  const all = [...registry.replaced, ...registry.unused, ...registry.notOpen.flatMap(row => row.quests)]
  assert.equal(new Set(all).size, all.length)
  assert.ok(all.every(Number.isSafeInteger))
  // The six turn-ins an assistant once recommended on Forever.
  for (const quest of [9125, 9127, 9129, 9132, 9137, 9141, 9124, 9126, 9128, 9131, 9136]) assert.equal(closedQuest(quest).status, 'not_open_in_forever')
  // Questie keeps the Scourge Invasion and the war effort in lists of their own.
  for (const quest of [9085, 9153, 9341, 8492, 8811, 8530]) assert.equal(closedQuest(quest).status, 'not_open_in_forever')
  assert.equal(closedQuest(73).status, 'not_in_forever')
  assert.equal(closedQuest(5942), undefined)
})

test('a reputation plan never lists quests of content that is not open, and says so by name', () => {
  const out = reputation(state())
  assert.ok(!ids(out).includes(NAXX) && !ids(out).includes(AQ))
  assert.deepEqual(out.factions[0].notOpenInForever, {count: 2, examples: ['Secrets of the Colossus - Zora', 'Savage Fronds']})
  assert.match(out.questRule, /魔兽世界：无限.*never Classic.*Naxxramas/)
})

test('asking about one faction returns every quest left, with the step that comes first', () => {
  const out = reputation(state())
  assert.equal(ids(out).length, 10) // Hidden Treasures and nine open quests; the finished branch is left out
  assert.ok(!ids(out).includes(5001))
  assert.equal(out.factions[0].quests[0].quest, 5942)
  assert.deepEqual(out.factions[0].quests[0].first_do, [{quest: 5721, name: 'The Battle of Darrowshire'}])
  assert.equal(reputation(state({done: [5002, 5721]})).factions[0].quests[0].first_do, undefined)
  const all = journal({view: 'reputation'}, state())
  assert.deepEqual([all.factions[0].quests.length, all.factions[0].questsTotal], [5, 10])
})

test('what the game shows wins over the list', () => {
  for (const input of [state({log: [{id: NAXX, title: 'Savage Fronds', objectives: []}]}), state({offers: [NAXX]})]) {
    const row = reputation(input).factions[0].quests.find(row => row.quest === NAXX)
    assert.deepEqual([row.origin, row.forever_verified], ['live-game', true])
    assert.notEqual(journal({view: 'chain', quest: String(NAXX)}, input).status, 'not_open_in_forever')
  }
  assert.equal(reputation(state()).factions[0].quests[0].origin, 'forever-quest-data')
  assert.notEqual(journal({view: 'chain', quest: String(OLD)}, state({done: [OLD]})).status, 'replaced_in_forever')
})

test('a quest looked up by name or number says that it is not open', () => {
  for (const quest of [String(NAXX), 'Savage Fronds', '野性之叶', 'savage fro']) {
    const out = journal({view: 'chain', quest}, state())
    assert.equal(out.status, 'not_open_in_forever', quest)
    assert.match(out.reason, /Naxxramas.*not open.*Do not suggest/)
    assert.equal(out.steps, undefined)
  }
  assert.equal(journal({view: 'chain', quest: 'An Earnest Proposition'}, state()).status, 'replaced_in_forever')
  const open = journal({view: 'chain', quest: 'Hidden Treasures'}, state())
  assert.equal(open.steps.find(row => row.quest === 5942).origin, 'forever-quest-data')
})

test('next steps leave closed quests out', () => {
  const steps = journal({view: 'next', limit: 25}, state()).groups.flatMap(group => group.steps).map(row => row.quest)
  assert.ok(steps.includes(5942) && !steps.includes(NAXX) && !steps.includes(AQ))
})
