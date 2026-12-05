// node tests/check-quests.mjs: quest_chain on a synthetic chain with race/class filtering.
import assert from 'node:assert/strict'
import { questChain } from '../quest-tools.mjs'

const db = {source: 'test', build: 'x',
  quests: {
    1: {n: 'Start', l: 50, rl: 48, r: 77, nx: 2, s: {npc: [10]}, f: {npc: [10]}},
    2: {n: 'Middle', zn: '中段', zo: '找到元帅。', l: 52, rl: 48, r: 77, p1: [1], s: {npc: [10]}, f: {npc: [11]}, o: 'Find the marshal.'},
    3: {n: 'Note', l: 55, rl: 50, r: 77, p1: [2], s: {item: [500]}, f: {npc: [11]}},
    4: {n: 'Finale', l: 60, rl: 58, r: 77, p1: [3]},
    5: {n: 'Horde Only', l: 52, rl: 48, r: 178, p1: [1]},
    6: {n: 'Mage Side Step', l: 52, rl: 48, c: 128, p1: [1]},
    6502: {n: 'Drakefire Amulet', l: 60, rl: 50, r: 77, p1: [4]},
  },
  zonesZh: {'Burning Steppes': '燃烧平原'},
  npcs: {10: {n: 'Marshal Maxwell', zn: '麦克斯韦尔元帅', at: ['Burning Steppes', 84.7, 69]}, 11: {n: 'Marshal Windsor', at: ['Blackrock Depths', null, null]}, 12: {n: 'Warden', at: ['Blackrock Depths', null, null]}},
  objects: {}, items: {500: {n: 'A Crumpled Up Note', d: [12]}},
}
const snapshot = {savedUTC: {'aaaa1111-Questie': '2026-12-04T23:37:00Z'},
  characters: [{id: 'aaaa1111-h', job: 'HUNTER', race: 'NightElf', faction: 'Alliance', level: 54, questieCompleted: [1]}]}
const live = {characters: {'aaaa1111-h': {sections: {quests: {eventTime: 1796450000, data: {quests: [
  {id: 2, title: 'Middle', objectives: [{text: 'Windsor found', done: false, have: 0, need: 1}]}]}}}}}}

const r = questChain(db, snapshot, live, {quest: 'finale', lang: 'en'}, 1796450005, 'aaaa1111-h')
assert.deepEqual(r.steps.map(s => [s.name, s.state]), [['Start', 'done'], ['Middle', 'in_log'], ['Note', 'locked'], ['Finale', 'locked'], ['Drakefire Amulet', 'locked']])
assert.equal(r.next[0].name, 'Middle')
assert.equal(r.next[0].turnInTo[0].npc, 'Marshal Windsor')
assert.equal(r.next[0].progress[0].need, 1)
assert.ok(!r.steps.some(s => s.name === 'Horde Only' || s.name === 'Mage Side Step'))

// Without the live log, the in-log step reads as available with where to pick it up.
const s = questChain(db, snapshot, null, {quest: 'onyxia'}, 1796450005, 'aaaa1111-h')
assert.equal(s.target.quest, 6502) // 'onyxia' resolves to the Alliance attunement's last quest
const n = questChain(db, snapshot, null, {quest: '2', lang: 'en'}, 1796450005, 'aaaa1111-h')
assert.equal(n.next[0].state, 'available')
assert.deepEqual(n.next[0].pickUpFrom[0], {npc: 'Marshal Maxwell', zone: 'Burning Steppes', x: 84.7, y: 69})
// Default is Chinese: quest, NPC, zone and objective names come from Questie's zhCN data; Chinese search works.
const z = questChain(db, snapshot, null, {quest: '中段'}, 1796450005, 'aaaa1111-h')
assert.equal(z.next[0].name, '中段')
assert.equal(z.next[0].objective, '找到元帅。')
assert.deepEqual(z.next[0].pickUpFrom[0], {npc: '麦克斯韦尔元帅', zone: '燃烧平原', x: 84.7, y: 69})
assert.equal(questChain(db, snapshot, null, {quest: '黑龙门'}, 1796450005, 'aaaa1111-h').target.quest, 6502)
// The item-started step names who drops the item; a level gate is reported, not hidden.
const done2 = {...snapshot, characters: [{...snapshot.characters[0], questieCompleted: [1, 2]}]}
const note = questChain(db, done2, null, {quest: 'note', lang: 'en'}, 1796450005, 'aaaa1111-h')
assert.equal(note.next[0].pickUpFrom[0].droppedBy[0].npc, 'Warden')
const lvl = questChain(db, {...done2, characters: [{...done2.characters[0], level: 49}]}, null, {quest: 'note'}, 1796450005, 'aaaa1111-h')
assert.equal(lvl.steps.find(x => x.name === 'Note').state, 'needs_level')
assert.equal(questChain(null, snapshot, null, {quest: 'x'}).status, 'unknown')
assert.equal(questChain(db, snapshot, null, {quest: 'nothing like this'}, 0, 'aaaa1111-h').status, 'not_found')
console.log('quest chain ok:', r.steps.length, 'steps')
