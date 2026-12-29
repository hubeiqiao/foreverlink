import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {expanded} from './provenance.mjs'
const callTool = expanded(compactCallTool)

const now = 1796450000
const id = 'fixture-owner'
const section = data => ({data, source: 'general.log', eventTime: now - 60})
const snapshot = {
  characters: [{id, job: 'HUNTER', level: 55, equipment: [{slot: 2, id: 101}], context: {
    reputation: [{id: 41, name: '测试声望'}, {id: 42, name: '未知声望'}],
    ledger: {entries: [{t: now - 500, kind: 'Looting', gold_copper: 300}, {t: now - 60, kind: 'Looting', gold_copper: 200}]},
    runs: {entries: [{instance: '试验洞穴', enter: now - 600, leave: now - 120},
      {instance: '未知洞穴', enter: now - 119, leave: now - 1}]},
  }}],
  factions: {41: '测试声望', 43: '测试阵营'}, factions_en: {41: 'Test Faction', 43: 'Test Group'},
  auctionItems: {itemNamesZh: {102: '未知装备'}, vendor: {101: [40, null, 2], 102: [100, null, 2], 201: [1, 10, 2]}},
}
const live = {currentCharacter: id, characters: {[id]: {sections: {
  player: section({class: 'HUNTER', level: 55, zone: '试验洞穴',
    instance: {name: '试验洞穴', instanceID: 701, type: 'party'}}),
  pos: section({zone: '试验洞穴', instance: '试验洞穴', instanceID: 701, mapID: 901, map: '试验地图', subzone: '秘密房间'}),
  quests: section({quests: [{id: 51, title: '试验任务', zone: '试验地区', complete: true},
    {id: 52, title: '未知任务', zone: '未知地区', complete: true}]}),
  rep: section({factions: [{id: 41, groupID: 43, name: '测试声望', group: '测试阵营', label: '友善', standing: 5},
    {id: 42, name: '未知声望', group: '未知阵营', label: '未知等级', standing: 9}], collapsed: ['测试阵营', '未知阵营']}),
  talents: section({groups: [{group: 1, trees: [{name: '野兽控制', points: 4,
    talents: [{spell: 61, name: '试验天赋', rank: 2}, {name: '旧版天赋', rank: 1}, {name: '未知天赋', rank: 1}]}]}]}),
  legacy: section({trees: [{name: '未知传承', nodes: [{name: '试验交易', spell: 63, rank: 1, max: 1, x: 0, y: 0,
    desc: '商人出售物品的金币价格降低10%'}, {name: '未知传承天赋', spell: 64, desc: '未知效果', rank: 1, x: 1, y: 0}]}]}),
  skills: section({skills: [{name: '试验专业', skillLine: 71}, {name: '未知技能', skillLine: 72}]}),
  prices: section({prices: [{id: 101, name: '试验物品'}, {id: 103, name: '未知物品'}]}),
  auctionResults: section({items: [{item: 101, house: 'faction', name: '试验物品', quantity: 1, status: 'sold', at: now - 1},
    {item: 103, house: 'faction', name: '未知物品', quantity: 1, status: 'sold', at: now - 2}]}),
}, recipes: {
  '工程学': section({rank: 20, count: 3, recipes: [
    {id: 81, item: 102, name: '试验配方', min: 1, max: 1, mats: [[201, 1]]},
    {id: 82, item: 102, name: '未知配方', min: 1, max: 1, mats: [[201, 1]]},
    {item: 102, name: '旧版配方', min: 1, max: 1, mats: [[201, 1]]},
  ]}),
}, events: [
  {kind: 'loot', eventTime: now - 20, data: {id: 101, name: '试验物品', count: 1, instance: '试验洞穴'}},
  {kind: 'bosskill', eventTime: now - 10, data: {id: 991, name: '试验首领', instance: '试验洞穴'}},
]}}}
const db = {
  quests: {51: {n: 'Test Quest', zn: '试验任务', z: 'Test Zone'}},
  zonesZh: {'Test Zone': '试验地区'},
  gear: {items: {
    101: ['试验物品', 2, 30, 20, 4, 0, 'Neck', '试验来源', 0, 0],
    102: ['未知装备', 2, 40, 20, 4, 0, 'Neck', '未知来源', 0, 0],
  }},
  names: {
    items: {101: 'Test Item'}, spells: {61: 'Test Talent', 62: 'Older Talent', 63: 'Test Barter'},
    classTalents: {HUNTER: {'旧版天赋': 62}}, skills: {71: 'Test Profession'}, recipes: {81: 'Test Recipe'}, recipeAliases: {'旧版配方': 'Older Recipe'},
    places: {'试验地区': 'Test Zone', '试验洞穴': 'Test Cave', '秘密房间': 'Secret Room'},
    maps: {901: 'Test Map'}, instances: {701: 'Test Cave'},
    gearSources: {101: 'Test Source'}, bosses: {'试验首领': 'Test Boss'},
  },
}
const input = assembleState(snapshot, live, db)
const read = (name, lang, args = {}, state = input) => callTool(name, {lang, ...args}, state, now).structuredContent
const pair = (name, select, english, chinese) => {
  assert.deepEqual(select(read(name, 'zh')), chinese, 'Chinese display')
  assert.deepEqual(select(read(name, 'en')), english, 'English display with client fallback')
}

test('quest title, ready list, quest zone and next step', () => {
  pair('quests', r => [r.readyToTurnIn, r.quests.map(q => q.zone)],
    [['Test Quest', '未知任务'], ['Test Zone', '未知地区']], [['试验任务', '未知任务'], ['试验地区', '未知地区']])
  pair('next_steps', r => r.groups.flatMap(g => g.steps.filter(s => s.kind === 'turn_in').map(s => [g.where, s.name])),
    [['Test Zone', 'Test Quest'], ['未知地区', '未知任务']], [['试验地区', '试验任务'], ['未知地区', '未知任务']])
})

test('faction, reputation group and standing', () => {
  pair('reputation', r => [r.factions.map(f => [f.faction, f.group, f.standing]), r.collapsedGroups],
    [[['Test Faction', 'Test Group', 'Friendly'], ['未知声望', '未知阵营', '未知等级']], ['Test Group', '未知阵营']],
    [[['测试声望', '测试阵营', '友善'], ['未知声望', '未知阵营', '未知等级']], ['测试阵营', '未知阵营']])
  assert.equal(read('reputation', 'en', {faction: 'Test Faction'}).factions.length, 1)
})

test('class talents by spell and old client name, class tree and legacy fallback', () => {
  pair('talents', r => [r.groups[0].trees[0].tree, r.groups[0].trees[0].talents.map(t => t.talent),
    r.legacy.trees[0].tree, r.legacy.trees[0].nodes.map(n => [n.name, n.effect])],
  ['Beast Mastery', ['Test Talent', 'Older Talent', '未知天赋'], '未知传承',
    [['Test Barter', '商人出售物品的金币价格降低10%'], ['未知传承天赋', '未知效果']]],
  ['野兽控制', ['试验天赋', '旧版天赋', '未知天赋'], '未知传承',
    [['试验交易', '商人出售物品的金币价格降低10%'], ['未知传承天赋', '未知效果']]])
})

test('legacy tree names are English by default even without a catalog entry', () => {
  const state = structuredClone(live)
  state.characters[id].sections.legacy = section({trees: ['专业', '冒险', '充裕', '未知传承'].map(name => ({name, nodes: []}))})
  const trees = lang => callTool('talents', lang ? {lang} : {}, assembleState(snapshot, state, db), now).structuredContent.legacy.trees
  const english = [['Professions', '专业'], ['Adventure', '冒险'], ['Abundance', '充裕'], ['未知传承', undefined]]
  assert.deepEqual(trees().map(t => [t.tree, t.treeZh]), english)
  assert.deepEqual(trees('en').map(t => [t.tree, t.treeZh]), english)
  assert.deepEqual(trees('zh').map(t => [t.tree, t.treeZh]), [['专业', undefined], ['冒险', undefined], ['充裕', undefined], ['未知传承', undefined]])
})

test('recipe, profession and discount names in profession and economy views', () => {
  pair('professions', r => r.recipes.Engineering
    ? [r.skills.list.map(s => s.name), r.recipes.Engineering.recipes.map(x => x.name)]
    : [r.skills.list.map(s => s.name), r.recipes['工程学'].recipes.map(x => x.name)],
  [['Test Profession', '未知技能'], ['Test Recipe', '未知配方', 'Older Recipe']], [['试验专业', '未知技能'], ['试验配方', '未知配方', '旧版配方']])
  pair('craft_plan', r => [r.plans.map(x => x.recipe), r.assumptions.merchantDiscount.includes('Test Barter')],
    [['Test Recipe', '未知配方', 'Older Recipe'], true], [['试验配方', '未知配方', '旧版配方'], false])
  pair('vendor_flips', r => r.craftAndVendor.map(x => x.recipe), ['Test Recipe', '未知配方', 'Older Recipe'], ['试验配方', '未知配方', '旧版配方'])
  const plans = read('craft_plan', 'en', {recipe: 'Test Recipe'}).plans
  assert.equal(plans.length, 1)
  assert.equal(plans[0].product.name, '未知装备', 'localized snapshot item name survives without an English source')
  assert.equal(read('professions', 'en').recipes.Engineering.recipes[0].itemName, '未知装备')
  assert.ok(read('professions', 'en').evidence.some(x => x.src.endsWith('/Engineering')))
})

test('gear sources and names preserve missing translations; auction and dungeon items use ID', () => {
  pair('gear_upgrades', r => [...r.slots[0].current, ...r.slots[0].upgrades].map(x => [x.name, x.source]),
    [['Test Item', 'Test Cave'], ['未知装备', '未知来源']], [['试验物品', '试验洞穴'], ['未知装备', '未知来源']])
  const noDrop = structuredClone(input)
  noDrop.live.characters[id].events[0].data.origin = 'created'
  assert.equal(read('gear_upgrades', 'en', {}, noDrop).slots[0].current[0].source, 'Test Source')
  pair('my_auctions', r => [...r.recentResults].sort((a, b) => a.item - b.item).map(x => x.name), ['Test Item', '未知物品'], ['试验物品', '未知物品'])
})

test('locations, dungeon events, saved detail and income', () => {
  pair('dungeon_log', r => [r.location.name, r.location.zone, r.position.map, r.position.subzone, r.events.map(e => e.name)],
    ['Test Cave', 'Test Cave', 'Test Map', 'Secret Room', ['Test Boss', 'Test Item']],
    ['试验洞穴', '试验洞穴', '试验地图', '秘密房间', ['试验首领', '试验物品']])
  pair('whoami', r => r.character.zone, 'Test Cave', '试验洞穴')
  pair('income', r => r.runs.map(x => x.instance), ['未知洞穴', 'Test Cave'], ['未知洞穴', '试验洞穴'])
  pair('character', r => [r.context.reputation.map(f => f.name), r.context.runs.entries.map(x => x.instance)],
    [['Test Faction', '未知声望'], ['Test Cave', '未知洞穴']], [['测试声望', '未知声望'], ['试验洞穴', '未知洞穴']])
  pair('farm_report', r => r.shortSessions.map(s => s.instance).sort(), ['Test Cave', '未知洞穴'], ['未知洞穴', '试验洞穴'])
})

test('catalog item and spell IDs reach prices, farm loot and expanded loadouts', () => {
  const fixture = structuredClone(input)
  const c = fixture.live.characters[id]
  c.sections.actionbars = section({slots: [{type: 'spell', id: 61, name: '试验天赋'},
    {type: 'spell', id: 64, name: '未知技能'}, {type: 'item', id: 101, name: '试验物品'}]})
  c.sections.spellbook = section({tabs: [{name: '野兽控制', spells: [{id: 61, name: '试验天赋'}, {id: 64, name: '未知技能'}]}]})
  c.sections.auras = section({buffs: [{spellID: 61, name: '试验天赋'}]})
  fixture.farm = {id, events: [
    {eventTime: now - 580, kind: 'loot', data: {origin: 'loot', id: 101, name: '试验物品', count: 1}},
    {eventTime: now - 569, kind: 'loot', data: {origin: 'loot', id: 103, name: '未知物品', count: 1, vendor: 10}},
  ]}
  const forLang = lang => {
    const state = read('character', lang, {includeLoadout: true}, fixture).live
    const farm = read('farm_report', lang, {}, fixture)
    return [state.actionbars.slots.map(s => s.name), state.spellbook.tabs[0].spells.map(s => s.name),
      state.auras.buffs[0].name, farm.shortSessions.find(s => s.topItems.length).topItems.map(s => s.name),
      read('price_history', lang, {item: '101'}, fixture).name]
  }
  assert.deepEqual(forLang('zh'), [['试验天赋', '未知技能', '试验物品'], ['试验天赋', '未知技能'], '试验天赋',
    ['试验物品', '未知物品'], '试验物品'])
  assert.deepEqual(forLang('en'), [['Test Talent', '未知技能', 'Test Item'], ['Test Talent', '未知技能'], 'Test Talent',
    ['Test Item', '未知物品'], 'Test Item'])
})
