// node tests/check-bis.mjs: the BiS table of gear_upgrades, its response budget and biome bonuses. All data is synthetic.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {gearUpgrades} from '../server/gear-tools.mjs'
import {RAID_BIOMES, zoneBonus} from '../server/biomes.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {assertTraceable, bare, expandResult} from './provenance.mjs'

const now = Date.parse('2026-12-21T12:00:00Z') / 1000
const owner = 'fixture-hero'
const LIMIT = 48 * 1024
const at = now - 60
const SLOTS = [['head', 'Head', 1, '头盔'], ['neck', 'Neck', 2, '项链'], ['shoulder', 'Shoulder', 3, '护肩'], ['back', 'Back', 15, '披风'],
  ['chest', 'Chest', 5, '胸甲'], ['wrist', 'Wrist', 9, '护腕'], ['hands', 'Hands', 10, '手套'], ['waist', 'Waist', 6, '腰带'],
  ['legs', 'Legs', 7, '护腿'], ['feet', 'Feet', 8, '战靴'], ['finger', 'Finger', 11, '指环'], ['trinket', 'Trinket', 13, '徽章'],
  ['main', 'One-Hand', 16, '战斧'], ['off', 'Off Hand', 17, '短刃'], ['ranged', 'Ranged', 18, '长弓']]
// Raid items hold the first two ranks, so the routes a player can start today rank behind them.
const ROUTES = [['raid', '首领掉落|海加尔山之巅·测试首领'], ['raid', "首领掉落|奥妮克希亚的巢穴"], ['dungeon', '首领掉落|黑石塔上层·测试首领'],
  ['quest', '任务奖励|测试营地'], ['crafted', '专业制作'], ['vendor', '商人出售|测试商店'], ['reputation', '商人出售|测试守望者 - 崇拜'], ['market', '世界掉落']]
const armor = group => ['back', 'neck', 'finger', 'trinket'].includes(group) ? 0 : 3
const itemClass = group => ['main', 'off', 'ranged'].includes(group) ? [2, group === 'ranged' ? 2 : 0] : [4, armor(group)]
const idOf = (slot, route) => 80000 + slot * 100 + route
const stats = {agility: 24, stamina: 20, intellect: 12, attack_power: 30, crit_rating: 14, hit_rating: 10, armor: 240}

function hunter({talents = [31, 20, 0], job = 'HUNTER', specs = ['bm', 'mm'], own = true} = {}) {
  const items = {}, rank = Object.fromEntries(specs.map(spec => [spec, {}]))
  for (const [i, [group, slot, , label]] of SLOTS.entries()) {
    const [cls, sub] = itemClass(group)
    items[70000 + i] = ['破旧的' + label, 3, 58, 55, cls, sub, slot, '首领掉落|黑石深渊', 0, 0]
    ROUTES.forEach(([, source], r) => {
      items[idOf(i, r)] = ['林语之' + '甲乙丙丁戊己庚辛'[r] + label, 4, 70 - r, 60, cls, sub, slot, source, source.startsWith('任务') ? 9000 + i * 10 + 3 : 0, 0]
    })
    // The feet slot has no ranking at all. The direct routes take turns at rank 4. The second spec ranks the other way round.
    if (group === 'feet') continue
    specs.forEach((spec, s) => { rank[spec][group] = ROUTES.map((_, r) => { const place = r < 3 ? r : 3 + (r - 3 + i) % 5; return [idOf(i, r), s ? ROUTES.length - place : place + 1] }) })
  }
  const quests = Object.fromEntries(SLOTS.flatMap((_, i) => [0, 1, 2, 3].map(step => [9000 + i * 10 + step,
    {n: 'Fixture quest', zn: '测试任务' + step, l: 60, rl: 55, ...(step ? {p1: [9000 + i * 10 + step - 1]} : {}), s: {npc: [1]}, f: {npc: [1]}, z: 'Fixture'}])))
  const catalog = {source: 'fixture', quests, objects: {}, items: {}, npcs: {1: {n: 'Fixture', zn: '测试人物', at: ['Fixture', 50, 50]}},
    gear: {version: 'fixture-1', as_of: '2026-12-20T00:00:00Z', items, rank: {[job.toLowerCase()]: rank}}}
  const equip = SLOTS.map(([, , slot], i) => [slot, 70000 + i, {name: items[70000 + i][0], itemLevel: 58, stats, ...(i < 8 ? {setID: 9001, setName: '林语者护甲'} : {}),
    ...([1, 3, 9, 10, 7, 15].includes(slot) ? {enchant: null} : {enchant: 900 + i, enchantText: '敏捷 +' + (1 + i)})}])
  equip.push([12, 70010, {name: '破旧的指环', itemLevel: 58, stats, enchant: null}], [14, 270275, {name: '林地徽章', itemLevel: 51, stats: {attack_power: 14}}])
  // The head wears rank 1. A better neck waits in the bank and a chest in the bags.
  if (own) equip[0] = [1, idOf(0, 0), {name: items[idOf(0, 0)][0], itemLevel: 70, stats, enchant: null}]
  const stored = item => ({eventTime: at, data: {items: item.map(([id]) => [id, 1]), gear: item.map(([id, detail]) => [id, 1, detail])}})
  const kinds = {bracer: '护腕', gloves: '手套', boots: '靴子', cloak: '披风', chest: '胸甲', neck: '项链'}
  const recipes = Object.values(kinds).flatMap((slot, s) => Array.from({length: 6}, (_, i) => ({spell: 500000 + s * 10 + i, recipeId: 5000 + s * 10 + i,
    skillLine: 333, name: `附魔${slot} - 敏捷${i}`, effectText: '敏捷+' + (20 + i), as_of: '2026-12-20T00:00:00Z', skillLevels: {learn: 280},
    source: {name: '无限图鉴 wuxianwow.com', url: 'https://wuxianwow.com/recipe/' + (5000 + s * 10 + i), clientBuild: '1.60.1.70000'},
    product: {item: 610000 + s * 10 + i, name: '附魔卷轴'},
    reagents: [[600001, 4], [600002, 10], [600003, 2], [600004, 6]].map(([item, qty]) => ({item, qty, name: '样例材料' + item}))})))
  const sections = {
    player: {eventTime: at, data: {class: job, level: 60, faction: 'Alliance'}}, equip: {eventTime: at, data: {items: equip}},
    talents: {eventTime: at, data: {active: 1, groups: [{group: 1, trees: talents.map((points, i) => ({name: 'Fixture ' + i, points}))}]}},
    bank: stored(own ? [[idOf(1, 0), {itemLevel: 70, stats, equipLoc: 'INVTYPE_NECK'}]] : []),
    bags: stored([...(own ? [[idOf(4, 2), {itemLevel: 68, stats, equipLoc: 'INVTYPE_CHEST'}]] : []),
      [19120, {name: '队长符文', itemLevel: 51, stats: {attack_power: 14}, equipLoc: 'INVTYPE_TRINKET'}]]),
    skills: {eventTime: at, data: {skills: [{name: 'Enchanting', skillLine: 333, rank: 300}]}},
    ahScan: {eventTime: at, data: {market: 'faction', at, items: [600001, 600002, 600003, 600004].map(id => [id, 5000, 3, 90, 5200, [[5000, 90]]])}}}
  const char = {id: owner, job, level: 60, race: 'NightElf', faction: 'Alliance', questieCompleted: [9050, 9051]}
  const state = assembleState({region: 'CN', characters: [char]}, projectLive({currentCharacter: owner, characters: {[owner]: {sections}}}), catalog)
  state.enchantCatalog = {recipes, requestLimit: 3}
  return state
}
const wireBytes = result => Buffer.byteLength(JSON.stringify({jsonrpc: '2.0', id: '\0'.repeat(128), result}))
function read(state, args = {}) {
  const result = callTool('gear_upgrades', {lang: 'zh', ...args}, state, now)
  assert.ok(wireBytes(result) <= LIMIT, 'response limit')
  assertTraceable(result.structuredContent, 'gear')
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  return {result, data: expandResult(result).structuredContent}
}
const table = bis => bis.rows.map(row => Object.fromEntries(bis.columns.map((key, i) => [key, row[i]])))

test('the first page of a full level 60 character keeps the BiS table and an upgrade in every slot', () => {
  const {result, data} = read(hunter())
  const rows = table(data.bis), size = Buffer.byteLength(JSON.stringify(data.bis))
  assert.ok(data.upgradesFound >= 40)
  assert.ok(size < 6 * 1024, size + ' bytes')
  assert.equal(data.bis.spec, 'bm')
  assert.ok(!data.bis.columns.includes('spec'))
  for (const kind of ['quest', 'crafted', 'vendor', 'reputation', 'market', 'raid', 'dungeon']) assert.ok(rows.some(row => row.kind === kind), kind)
  // Raid items never fill a slot on their own.
  for (const slot of ['肩部', '披风', '腿部', '戒指', '饰品']) {
    assert.ok(rows.some(row => row.slot === slot && row.kind === 'raid'), slot)
    assert.ok(rows.some(row => row.slot === slot && ['quest', 'crafted', 'vendor', 'reputation', 'market'].includes(row.kind)), slot)
  }
  for (const slot of new Set(rows.map(row => row.slot))) assert.ok(rows.filter(row => row.slot === slot).length <= 4, slot)
  assert.deepEqual(rows.filter(row => row.have).map(row => [row.slot, row.rank, row.have]), [['头部', 1, 'equipped'], ['项链', 1, 'bank'], ['胸部', 3, 'bags']])
  assert.equal(rows.filter(row => row.slot === '头部').length, 1, 'nothing outranks a worn rank 1')
  assert.equal(rows.filter(row => row.slot === '项链').length, 1, 'nothing outranks a stored rank 1')
  assert.deepEqual(rows.filter(row => row.slot === '胸部').map(row => row.rank), [3, 1])
  assert.equal(rows.find(row => row.slot === '手腕' && row.kind === 'quest').quest, '2/4')
  assert.equal(rows.find(row => row.slot === '肩部' && row.kind === 'raid').ilvlDiff, 12)
  assert.deepEqual(data.bis.noRank, ['脚'])
  assert.equal(data.bis.addonVersion, 'fixture-1')
  assert.equal(data.bis.forever_verified, false)
  assert.match(data.bis.note, /not verified for Forever.*Cross-check/)
  for (const slot of data.slots) {
    if (slot.slot !== '衬衣') assert.ok(slot.upgrades.length >= 1, slot.slot + ' kept no upgrade')
    assert.ok(slot.current.every(row => row.name && row.stats))
  }
  const options = data.enchants.unenchanted.flatMap(row => row.options ?? [])
  assert.ok(options.length > 0)
  assert.ok(options.every(row => row.name && row.effect.amount && row.reagentCostCopper === 22 * 5000))
  assert.ok(options.every(row => row.reagents === undefined && row.reagentsOmitted === 4))
  assert.match(data.enchants.compacted, /Pass slot/)
  console.log(`bis table ${size} bytes, page 1 ${wireBytes(result)} bytes (budget ${LIMIT})`)
  if (process.env.SHOW_BIS) console.log(JSON.stringify(data.bis, null, 1))
})

test('long client sources and names still leave one upgrade per slot on the first page', () => {
  const state = hunter()
  const source = {name: '无限图鉴 wuxianwow.com', url: 'https://wuxianwow.com/item/80000', clientBuild: '1.60.1.70000', dataBuild: '2026-12-20'}
  for (const [id, row] of Object.entries(state.gear.items)) {
    row[0] += '·林语者的漫长传承之名'
    ;(state.db.foreverItems ??= {})[id] = {name: row[0], itemLevel: row[2], requiredLevel: row[3], source}
  }
  for (const row of state.live.characters[owner].sections.equip.data.items) row[2].name += '·林语者的漫长传承之名'
  const {result, data} = read(state)
  assert.ok(data.slots.every(slot => slot.upgrades.length >= 1))
  assert.ok(Buffer.byteLength(JSON.stringify(data.bis)) < 6 * 1024)
  assert.match(data.enchants.compacted, /Stats and sources of worn items are left out/)
  assert.ok(data.slots.flatMap(slot => slot.current).every(row => row.name && row.itemLevel))
  assert.ok(data.slots.find(slot => slot.slot === '饰品').current.some(row => row.zoneBonus?.inBiome === 42))
  console.log(`long names: bis ${Buffer.byteLength(JSON.stringify(data.bis))} bytes, page 1 ${wireBytes(result)} bytes`)
})

test('continuation pages return every upgrade and enchant option once, without repeating the table', () => {
  const state = hunter()
  const {data: first} = read(state)
  const upgrades = data => data.slots.flatMap(slot => slot.upgrades.map(row => slot.slot + row.item))
  const options = data => [...data.enchants.enchanted, ...data.enchants.unenchanted].flatMap(row => (row.options ?? []).map(option => row.slot + ':' + option.spell))
  const seen = upgrades(first), spells = options(first)
  let offset = first.page?.nextOffset, pages = 1
  assert.ok(offset > 0)
  while (offset != null) {
    const {data} = read(state, {offset})
    assert.equal(data.bis, undefined)
    seen.push(...upgrades(data))
    spells.push(...options(data))
    offset = data.page?.nextOffset
    assert.ok(++pages < 20)
  }
  assert.equal(new Set(seen).size, seen.length)
  assert.equal(seen.length, first.upgradesFound)
  assert.equal(new Set(spells).size, spells.length)
  assert.equal(spells.length, 6 * 6)
})

test('slot and source limit the table, and one slot keeps the full reagent rows', () => {
  const {data} = read(hunter(), {slot: 'wrist'})
  assert.deepEqual([...new Set(table(data.bis).map(row => row.slot))], ['手腕'])
  assert.deepEqual(table(data.bis).map(row => row.kind).sort(), ['crafted', 'dungeon', 'market', 'quest', 'raid', 'raid', 'reputation', 'vendor'])
  assert.equal(data.enchants.compacted, undefined)
  assert.ok(data.enchants.unenchanted[0].options.every(row => row.reagents.length === 4))
  const quests = table(read(hunter(), {source: 'quest'}).data.bis)
  assert.ok(quests.length > 5 && quests.every(row => row.have || row.kind === 'quest'))
})

test('an unknown spec names the spec behind each rank, and a feral druid is matched to both feral lists', () => {
  const {data} = read(hunter({talents: [20, 20, 0]}))
  assert.equal(data.bis.spec, null)
  assert.match(data.bis.specNote, /unknown/)
  assert.ok(table(data.bis).every(row => ['bm', 'mm'].includes(row.spec)))
  // Rank 1 of one spec does not close the slot for the other spec.
  assert.ok(table(data.bis).filter(row => row.slot === '头部').length > 1)
  const druid = {job: 'DRUID', specs: ['balance', 'cat', 'bear'], own: false}
  const state = hunter({...druid, talents: [0, 51, 0]})
  for (const row of Object.values(state.gear.items)) if (row[5] === 3) row[5] = 2
  const feral = read(state).data.bis
  assert.equal(feral.spec, null)
  assert.ok(table(feral).length > 10 && table(feral).every(row => ['cat', 'bear'].includes(row.spec)))
})

test('a mage gets a table from the mage ranking', () => {
  const state = hunter({job: 'MAGE', specs: ['arcane', 'fire', 'frost'], talents: [10, 41, 0], own: false})
  for (const row of Object.values(state.gear.items)) if (row[4] === 4 && row[5] === 3) row[5] = 1
  const {data} = read(state)
  assert.equal(data.bis.spec, 'fire')
  assert.ok(table(data.bis).filter(row => row.slot === '胸部').length >= 2)
})

test('PvP rewards of the other side are left out and unconfirmed raids are marked', () => {
  const state = hunter({own: false})
  const {items} = state.gear
  items[idOf(8, 0)][7] = '商人出售|联盟军衔奖励'
  items[idOf(8, 1)][7] = '商人出售|部落军衔奖励'
  items[idOf(8, 2)][7] = '首领掉落|祖尔格拉布'
  const rows = table(read(state, {slot: 'legs'}).data.bis)
  assert.equal(rows.find(row => row.rank === 1).kind, 'pvp')
  assert.ok(!rows.some(row => row.rank === 2))
  assert.match(rows.find(row => row.rank === 3).note, /not confirmed on Forever/)
})

test('biome items carry their bonus where worn or stored, and totals keep the base value', () => {
  const {data} = read(hunter(), {slot: 'trinket'})
  const [slot] = data.slots
  const worn = slot.current.find(row => row.item === 270275), bag = slot.owned.find(row => row.item === 19120)
  for (const row of [worn, bag]) {
    assert.deepEqual([row.zoneBonus.stat, row.zoneBonus.multiplier, row.zoneBonus.base, row.zoneBonus.inBiome], ['attack_power', 3, 14, 42])
    assert.equal(row.stats.attack_power, 14)
    const {src, as_of, ...raids} = row.zoneBonus.raids
    assert.deepEqual(raids, {'Hyjal Summit': 'yes, most of the raid', "Onyxia's Lair": 'no', 'Barrow Deeps': 'unknown'})
    assert.match(row.zoneBonus.url, /^https:/)
  }
  assert.equal(slot.current.find(row => row.item !== 270275).zoneBonus, undefined)
  // Unranked biome items stay visible on the crowded first page too.
  const zone = read(hunter()).data.bis.zoneItems
  assert.deepEqual(zone.rows.map(row => [row[0], row[2]]), [[270275, 'equipped'], [19120, 'bags']])
  assert.match(zone.rows[0][3], /14 to 42/)
  const ranked = hunter()
  ranked.gear.items[270276] = ['林地圣像', 3, 51, 50, 4, 0, 'Trinket', '任务奖励|测试营地', 0, 0]
  ranked.gear.rank.hunter.bm.trinket.unshift([270276, 1])
  const result = read(ranked, {slot: 'trinket'}).data
  assert.match(table(result.bis).find(row => row.item === 270276).note, /x3 spell_power in forest_grassland/)
  assert.equal(result.slots[0].upgrades.find(row => row.item === 270276).zoneBonus.inBiome, undefined)
  assert.equal(zoneBonus(1, {}), null)
  for (const row of RAID_BIOMES) assert.ok(row.biomes === null || /^\d{4}-\d\d-\d\d$/.test(row.as_of) && row.url)
})

test('a crowded page still asks the public market for the reagents it leaves out', async () => {
  const state = hunter()
  delete state.live.characters[owner].sections.ahScan
  const {result} = read(state)
  const asked = []
  const priced = await withPublicMarket(result, 'gear_upgrades', {lang: 'zh'}, state, null, async query => {
    asked.push(...query.items)
    return [{region: 'cn', key: 'cn/normal/alliance', house: 'faction', selection: 'detected from your scan',
      current: Object.fromEntries(query.items.map(id => [id, {median: 100, min: 90, quantity: 50, listings: 5, observedAt: at * 1000}]))}]
  }, now * 1000)
  assert.deepEqual(asked.filter(id => id < 610000).sort(), [600001, 600002, 600003, 600004])
  assert.ok(wireBytes(priced) <= LIMIT)
  const options = expandResult(priced).structuredContent.enchants.unenchanted.flatMap(row => row.options ?? [])
  assert.ok(options.length > 0 && options.every(row => row.reagentCostCopper === 2200))
})

test('the in-game shortlist fills the table when no catalog is installed', () => {
  const state = hunter({own: false})
  state.live.characters[owner].sections.gearAdvice = {eventTime: at, source: 'ForeverLink', data: {class: 'HUNTER', spec: 'bm',
    slots: {head: [[81001, 1, '首领掉落|海加尔山之巅'], [81002, 2, '任务奖励|测试营地']], neck: [[81003, 1, '专业制作']]}}}
  delete state.gear
  const {data} = read(state)
  assert.deepEqual(table(data.bis).map(row => [row.item, row.rank, row.kind]), [[81001, 1, 'raid'], [81002, 2, 'quest'], [81003, 1, 'crafted']])
  assert.equal(data.bis.spec, 'bm')
})

const sectionsOf = state => state.live.characters[owner].sections
const swap = (state, slot, row) => { const {items} = sectionsOf(state).equip.data; items[items.findIndex(item => item[0] === slot)] = [slot, ...row] }
const devilsaur = state => {
  swap(state, 7, [15062, {name: '魔暴龙皮护腿', itemLevel: 60, setID: 143}])
  swap(state, 10, [15063, {name: '魔暴龙皮手套', itemLevel: 60, setID: 143}])
  return state
}

test('the first page names the active set bonuses and marks each swap that would end one', () => {
  const {result, data} = read(devilsaur(hunter()))
  assert.deepEqual(bare(data.activeSets.find(row => row.setID === 143)), {setID: 143, name: '魔暴龙护甲', equipped: 2, bonuses: ['2: +2% chance to hit']})
  // The eight fixture pieces have no known bonuses, so the count is given and nothing is claimed.
  assert.deepEqual(data.activeSets.find(row => row.setID === 9001).bonuses, null)
  const upgrades = name => data.slots.find(row => row.slot === name).upgrades
  for (const name of ['腿部', '手']) assert.ok(upgrades(name).length && upgrades(name).every(row => row.breaksSet === '魔暴龙护甲 (2)'), name)
  assert.ok(upgrades('手腕').every(row => row.breaksSet === undefined))
  const rows = table(data.bis)
  assert.ok(rows.filter(row => row.slot === '腿部').every(row => /breaks 魔暴龙护甲 \(2\)/.test(row.note)))
  assert.ok(!rows.some(row => row.slot === '手腕' && /breaks/.test(row.note)))
  assert.ok(Buffer.byteLength(JSON.stringify(result.structuredContent.activeSets)) < 400)
})

test('a swap within the set, a spare ring position and a pre-raid piece are judged by the pieces left', () => {
  const state = devilsaur(hunter())
  state.db.itemSets = {9002: {name: 'Fixture Rings', items: [70010, idOf(10, 0)], verified: false, bonuses: [[2, 'unread']]}}
  // One ring of two belongs to the set, so the other position can take the new ring.
  swap(state, 12, [70099, {name: '无名指环', itemLevel: 58}])
  assert.ok(read(state, {slot: 'finger'}).data.slots[0].upgrades.every(row => row.breaksSet === undefined))
  swap(state, 11, [70010, {name: '甲', itemLevel: 58}])
  swap(state, 12, [idOf(10, 0), {name: '乙', itemLevel: 58}])
  const rings = read(state, {slot: 'finger'}).data
  assert.deepEqual(rings.activeSets.find(row => row.setID === 9002).bonuses, ['2: not verified for Forever'])
  assert.ok(rings.slots[0].upgrades.length && rings.slots[0].upgrades.every(row => row.breaksSet === 'Fixture Rings (2, unverified)'))
  const {data} = read(state, {where: 'pre-raid'})
  const legs = [...data.preRaid.pieces, ...data.preRaid.farmInstead].filter(row => row.slot === '腿部')
  assert.ok(legs.length && legs.every(row => row.breaksSet === '魔暴龙护甲 (2)'))
  assert.ok(data.activeSets.some(row => row.setID === 143))
})

test('a quest in the log is shown as the source of its ranked reward with what is still missing', () => {
  const item = idOf(5, 5) // 手腕, a vendor item in the catalog
  const log = (extra, id = 5001) => ({eventTime: at, data: {quests: [{id, title: '最后的样例', level: 60, zone: '铁炉堡', objectives: [
    {objectiveText: '1/1 样例之帽', done: true, have: 1, need: 1}, {objectiveText: '0/1 样例外套', done: false, have: 0, need: 1}], ...extra}]}})
  const ask = (quests, rewards = {5001: {choice_count: 0, items: [item]}}) => {
    const state = hunter()
    if (quests) sectionsOf(state).quests = quests
    state.snapshot.quest_rewards = rewards
    const {data} = read(state, {slot: 'wrist', perSlot: 8})
    return {row: table(data.bis).find(row => row.item === item), upgrade: data.slots[0].upgrades.find(row => row.item === item)}
  }
  const {row, upgrade} = ask(log())
  assert.deepEqual([row.kind, row.source], ['quest', '最后的样例'])
  assert.match(row.note, /quest in log, missing 0\/1 样例外套/)
  assert.deepEqual(upgrade.fromQuest, {quest: 5001, name: '最后的样例', state: 'in_log', missing: ['0/1 样例外套'],
    src: 'ForeverLink/quests', as_of: new Date(at * 1000).toISOString()})
  assert.equal(upgrade.questState, 'in_log')
  assert.match(ask(log({complete: true, objectives: []})).row.note, /quest ready to turn in/)
  // Progress that was not captured is not reported as nothing missing.
  const unread = ask(log({objectives: []}))
  assert.equal(unread.upgrade.fromQuest.missing, undefined)
  assert.match(unread.row.note, /quest in log(?:$|, (?!missing))/)
  for (const quests of [null, log({failed: true}), log({}, 5002)]) {
    const {row, upgrade} = ask(quests)
    assert.equal(row.kind, 'vendor')
    assert.equal(upgrade.fromQuest, undefined)
  }
  // The shipped rewards fill in when the reward addon has no row for the quest.
  const state = hunter()
  state.gear.items[226886] = ['兽王外套', 4, 71, 60, 4, 3, 'Chest', '商人|铁炉堡/奥格瑞玛', 0, 4]
  state.gear.rank.hunter.bm.chest.splice(1, 0, [226886, 2])
  sectionsOf(state).quests = log({}, 84196)
  const chest = table(read(state).data.bis).find(row => row.item === 226886)
  assert.equal(chest.kind, 'quest')
  assert.match(chest.note, /missing 0\/1 样例外套/)
})

test('better owned ammo and worn utility items are listed, and unknown ammo is skipped', () => {
  const state = hunter()
  const {bags, bank} = sectionsOf(state)
  bags.data.items.push([70098, 1])
  bags.data.gear.push([70098, 1, {name: '抗性护符', itemLevel: 60, stats: {fire_resistance: 9}, equipLoc: 'INVTYPE_TRINKET'}])
  bags.data.ammo = {id: 11285, count: 400, usesAmmo: true}
  bags.data.items.push([11285, 400], [15997, 200])
  bank.data.items.push([18042, 600], [999999, 200])
  sectionsOf(state).mail = {eventTime: at, data: {shown: 1, total: 1, mails: [{kind: 'auction_expired', items: [[18042, 200]], days: 20}]}}
  swap(state, 13, [11122, {name: '棍子上的胡萝卜', itemLevel: 50}])
  const {result, data} = read(state)
  const [ammo, carrot] = data.ownedFixes.rows
  assert.deepEqual([ammo.issue, ammo.equipped.item, ammo.equipped.dps, ammo.better.item, ammo.better.dps, bare(ammo.better.have)],
    ['weaker ammo equipped', 11285, 13, 18042, 17.5, {bank: 600, mail: 200}])
  assert.deepEqual([carrot.slot, carrot.item, carrot.issue], [13, 11122, 'no combat use: mount speed +3%'])
  assert.deepEqual(carrot.owned, ['队长符文 (bags): attack_power 14'])
  assert.deepEqual(read(state, {slot: 'head'}).data.ownedFixes, undefined)
  assert.deepEqual(read(state, {slot: 'trinket'}).data.ownedFixes.rows.map(row => row.slot), [13])
  assert.ok(Buffer.byteLength(JSON.stringify(result.structuredContent.ownedFixes)) < 700)
  // Too high a level, an unlisted arrow or the best ammo already in use: nothing to say.
  swap(state, 13, [70011, {name: '破旧的徽章', itemLevel: 58}])
  for (const id of [999999, 18042, 274387]) {
    bags.data.ammo = {id, count: 400, usesAmmo: true}
    assert.equal(read(state).data.ownedFixes, undefined)
  }
  bags.data.ammo = {id: 11285, count: 400, usesAmmo: true}
  state.snapshot.characters[0].level = 45
  sectionsOf(state).player.data.level = 45
  assert.equal(read(state).data.ownedFixes, undefined)
})

test('biome items list all their captured stats', () => {
  const state = hunter()
  swap(state, 14, [270275, {name: '林地徽章', itemLevel: 51, stats: {attack_power: 14, hit_rating: 7}}])
  const {columns, rows} = read(state).data.bis.zoneItems
  assert.equal(rows[0][columns.indexOf('stats')], 'attack_power 14, hit_rating 7')
})

test('the in-game shortlist, an Armory profile and auction upgrades carry the same marks', () => {
  const state = devilsaur(hunter({own: false}))
  sectionsOf(state).quests = {eventTime: at, data: {quests: [{id: 5001, title: '最后的样例', objectives: []}]}}
  state.snapshot.quest_rewards = {5001: {choice_count: 2, items: [81001, 81002]}}
  sectionsOf(state).gearAdvice = {eventTime: at, source: 'ForeverLink', data: {class: 'HUNTER', spec: 'bm',
    slots: {legs: [[81001, 1, '商人出售|测试商店']]}}}
  const {gear} = state
  delete state.gear
  const [upgrade] = read(state, {slot: 'legs', source: 'quest'}).data.slots[0].upgrades
  assert.deepEqual([upgrade.breaksSet, upgrade.fromQuest.quest, upgrade.fromQuest.choice], ['魔暴龙护甲 (2)', 5001, true])
  // Without an addon there is no quest log and no bag, only the worn pieces.
  const armory = {status: 'known', as_of: '2026-12-21T11:00:00Z', data: {class: 'Mage', race: 'Human', faction: 'Alliance', level: 60,
    gear: [{slot: 'legs', id: 15062, name: 'A', itemLevel: 60}, {slot: 'hands', id: 15063, name: 'B', itemLevel: 60}, {slot: 'trinket1', id: 11122, name: 'C', itemLevel: 50}]}}
  const items = Object.fromEntries(Object.entries(gear.items).map(([id, row]) => [id, row[4] === 4 && row[5] === 3 ? row.with(5, 1) : row]))
  const out = gearUpgrades({...gear, items}, {}, null, null, {lang: 'en'}, now, owner, null, null, armory)
  assert.deepEqual([out.activeSets[0].name, out.ownedFixes.rows[0].item, out.ownedFixes.rows[0].owned], ['Devilsaur Armor', 11122, undefined])
  assert.ok(out.slots.find(row => row.slot === 'legs').upgrades.every(row => row.breaksSet === 'Devilsaur Armor (2)' && !row.fromQuest))
  const legs = idOf(8, 0)
  const value = gearUpgrades({...gear, items}, {}, null, null, {lang: 'en'}, now, owner, null, {[legs]: {copper: 100, source: 'fixture'}}, armory)
  assert.deepEqual(value.upgrades.map(row => [row.item, row.breaksSet]), [[legs, 'Devilsaur Armor (2)']])
})
