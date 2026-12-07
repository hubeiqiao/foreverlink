// node tests/check-gear.mjs: gear_upgrades on synthetic items, equipment and a quest chain.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gearUpgrades, upgradePerGold } from '../gear-tools.mjs'

// Pack fields: [zhName, quality, ilvl, reqLevel, class (2 weapon / 4 armor), subclass, slot, source, quest, classMask]
const gear = {version: 1, items: {
  100: ['旧项链', 2, 47, 40, 4, 0, 'Neck', '任务奖励|荆棘谷', 0, 0],
  101: ['新项链', 3, 61, 58, 4, 0, 'Neck', '任务奖励|海加尔山', 7, 0],
  102: ['板甲肩', 3, 63, 58, 4, 4, 'Shoulder', '首领掉落|黑石塔下层', 0, 0],
  103: ['锁甲肩', 3, 61, 58, 4, 3, 'Shoulder', '任务奖励|海加尔山', 9, 0],
  104: ['旧肩', 2, 57, 52, 4, 3, 'Shoulder', '', 0, 0],
  105: ['法师饰品', 3, 62, 55, 4, 0, 'Trinket', '任务奖励|厄运之槌', 0, 128],
  106: ['猎人饰品', 3, 59, 55, 4, 0, 'Trinket', '任务奖励|海加尔山', 0, 4],
  107: ['已做任务戒指', 3, 61, 55, 4, 0, 'Finger', '任务奖励|海加尔山', 8, 0],
  108: ['魔杖', 3, 62, 55, 2, 19, 'Ranged', '首领掉落|通灵学院', 0, 0],
  109: ['低装等BiS', 3, 45, 40, 4, 0, 'Trinket', '怪物掉落|海加尔山', 0, 0],
  111: ['部落项链', 4, 70, 55, 4, 0, 'Neck', '任务奖励|海加尔山', 20, 0],
  110: ['60级才能用', 4, 65, 60, 4, 0, 'Neck', '首领掉落|黑石塔上层', 0, 0],
}, rank: {hunter: {bm: {trinket: [[109, 1]], neck: [[100, 2]]}, mm: {trinket2: [[109, 3]]}}}}
const db = {source: 'test', quests: {
  7: {n: 'Horn', zn: '号角', l: 58, rl: 55, s: {npc: [1]}, f: {npc: [1]}, z: 'Hyjal'},
  9: {n: 'Hermit', zn: '隐士', l: 58, rl: 55, p1: [7], s: {npc: [1]}, f: {npc: [1]}, z: 'Hyjal'},
  8: {n: 'Ring', l: 58, rl: 55},
  20: {n: 'Horde Neck', l: 58, rl: 55, r: 178}}, npcs: {1: {n: 'Giver', zn: '给任务的人', at: ['Hyjal', 50, 50]}}, objects: {}, items: {}, zonesZh: {Hyjal: '海加尔山'}}
const snapshot = {savedUTC: {'aaaa1111-BagBrother': '2026-12-05T10:50:00Z'},
  characters: [{id: 'aaaa1111-h', job: 'HUNTER', race: 'NightElf', faction: 'Alliance', level: 59, questieCompleted: [8],
    equipment: [{slot: 2, id: 100}, {slot: 3, id: 104}, {slot: 13, id: 5}, {slot: 14, id: 6}]}]}

const r = gearUpgrades(gear, db, snapshot, null, {}, 1796450005, 'aaaa1111-h')
const slot = n => r.slots.find(s => s.slot === n)
assert.equal(r.maxRequiredLevel, 60)
assert.equal(slot('项链').current[0].bis.bm, 2)
assert.deepEqual(slot('项链').upgrades.map(u => u.name), ['60级才能用', '新项链']) // bigger gain first
assert.equal(slot('项链').upgrades.find(u => u.name === '60级才能用').needsLevel, 60)
assert.ok(!slot('项链').upgrades.some(u => u.name === '部落项链')) // quest closed to this race
const horn = slot('项链').upgrades.find(u => u.name === '新项链')
assert.equal(horn.gain, 14)
assert.equal(horn.chain.next.pickUpFrom[0].npc, '给任务的人')
// Plate is not usable by hunters; mail is.
assert.deepEqual(slot('肩部').upgrades.map(u => [u.name, u.armor]), [['锁甲肩', '锁甲']])
assert.equal(slot('肩部').upgrades[0].chain.steps, 2)
// Class mask skips the mage-only trinket; a BiS-ranked item sorts above a higher item level.
assert.deepEqual(slot('饰品').upgrades.map(u => u.name), ['低装等BiS', '猎人饰品'])
assert.deepEqual(slot('饰品').upgrades[0].bis, {bm: 1, mm: 3})
assert.ok(slot('饰品').upgrades.every(u => u.gain === null && u.current_unknown === true))
// Rewards of quests already turned in are left out unless asked; wands are not hunter weapons.
assert.equal(slot('戒指'), undefined)
assert.equal(gearUpgrades(gear, db, snapshot, null, {includeDoneQuests: true, slot: 'finger'}, 0, 'aaaa1111-h').slots[0].upgrades[0].name, '已做任务戒指')
assert.equal(slot('远程'), undefined)
// Filters.
const hyjal = gearUpgrades(gear, db, snapshot, null, {where: '海加尔山', source: 'quest'}, 0, 'aaaa1111-h')
assert.ok(hyjal.slots.flatMap(s => s.upgrades).every(u => u.source.includes('海加尔山') && u.sourceKind === 'quest'))
assert.equal(gearUpgrades(gear, db, snapshot, null, {maxRequiredLevel: 59}, 0, 'aaaa1111-h').slots.find(s => s.slot === '项链').upgrades.length, 1)

// Live equipment newer than the saved snapshot wins.
const live = {characters: {'aaaa1111-h': {sections: {equip: {eventTime: Date.parse('2026-12-05T12:00:00Z') / 1000, data: {items: [[2, 101]]}}}}}}
const lr = gearUpgrades(gear, db, snapshot, live, {slot: 'neck'}, 0, 'aaaa1111-h')
assert.equal(lr.sources.equipment.from, 'ForeverLink live equipment')
assert.equal(lr.slots[0].current[0].name, '新项链')
assert.deepEqual(lr.slots[0].upgrades.map(u => u.name), ['旧项链', '60级才能用'])

assert.equal(gearUpgrades(null, db, snapshot, null, {}, 0, 'aaaa1111-h').status, 'unknown')

test('Unknown equipped item levels yield null gain and a current_unknown flag', () => {
  const newer = structuredClone(live)
  newer.characters['aaaa1111-h'].sections.equip.data.items = [[2, 280010]]
  const {slots: [neck]} = gearUpgrades(gear, db, snapshot, newer, {slot: 'neck'}, 0, 'aaaa1111-h')
  assert.equal(neck.current[0].itemLevel, null)
  assert.ok(neck.upgrades.length > 0)
  assert.ok(neck.upgrades.every(u => u.gain === null && u.current_unknown === true))
})

test('A live item level supplies the baseline for an uncatalogued equipped item', () => {
  const newer = structuredClone(live)
  newer.characters['aaaa1111-h'].sections.equip.data.items = [[2, 280010, 62]]
  const {slots: [neck]} = gearUpgrades(gear, db, snapshot, newer, {slot: 'neck'}, 0, 'aaaa1111-h')
  assert.equal(neck.current[0].itemLevel, 62)
  const candidate = neck.upgrades.find(u => u.item === 110)
  assert.equal(candidate.gain, 3)
  assert.notEqual(candidate.current_unknown, true)
  assert.ok(!neck.upgrades.some(u => u.item === 101))
})

test('Upgrade per gold ranks a recent lowest faction listing only with positive gain and BoE facts', () => {
  const now = 1796450005, id = 'aaaa1111-h'
  const snap = structuredClone(snapshot)
  snap.characters[0].level = 60
  snap.auctionItems = {vendor: {101: [0, null, 2], 103: [0, null, 2], 102: [0, null, 2], 110: [0, null, 1]}}
  const sections = {equip: {eventTime: now, data: {items: [[2, 100, {enchant: 99, cur: 40, max: 40}], [3, 104]]}},
    ahScan: {data: {at: now - 15, items: [[101, 50000, 1, 1, 50000], [103, 10000, 1, 1, 10000],
      [102, 2000, 1, 1, 2000], [110, 1000, 1, 1, 1000]]}}}
  const state = {characters: {[id]: {sections}}}
  const result = upgradePerGold(gear, db, snap, state, {}, now, id)
  assert.deepEqual(result.upgrades.map(r => [r.item, r.itemLevelGain, r.gainPerGold]), [[103, 4, 4], [101, 14, 2.8]])
  assert.equal(upgradePerGold(gear, db, snap, state, {}, now + 86400, id).status, 'unknown')
})

console.log('gear_upgrades: slot comparison, class and armor filters, BiS rank, quest chains, live equipment passed.')
