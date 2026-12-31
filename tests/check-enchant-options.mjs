import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {orderEnchantOptions} from '../server/enchant-effects.mjs'
import {enchantBudget} from '../server/enchant-options.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {withForeverRecipe} from '../server/forever-recipe-result.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {WuxianRecipeCache} from '../server/wuxian-recipes.mjs'
import {assertSourceKeys, assertTraceable, expandResult} from './provenance.mjs'

const now = Date.parse('2026-12-21T12:00:00Z') / 1000
const seen = new Date((now - 300) * 1000).toISOString()
const owner = 'fixture'
const materials = [[11175, 2], [11178, 2], [11176, 6], [249410, 4], [249430, 2]]
const neck = '附魔项链 - 敏捷', scope = '安全型超级精确瞄准镜'
const pages = [
  [54422, 1249059, neck, '给一条项链永久性地附魔，使敏捷提高5点。', 210, materials, 273633, 249504],
  [58903, 1306546, scope, '在弓、枪械或弩上加装永久性的瞄准镜，使其爆击几率提高2%。', 300, [[901, 1], [902, 12]], 279272, 279321],
  [6877, 12620, '狙击瞄准镜', '使其攻击伤害提高7点。', 240, [[905, 2]], 10548, 9051],
  [9901, 99001, '附魔项链 - 初级敏捷', '敏捷+3', 100, [[903, 2]], 9052, 9053],
  [9902, 99002, '附魔项链 - 力量', '力量+5', 150, [[904, 3]], 9054, 9055],
]
function page([recipe, spell, name, effect, learn, mats, product, pattern]) {
  const scope = name.endsWith('瞄准镜')
  const link = (label, id) => '- [' + label + '](https://wuxianwow.com/item/' + id + ')'
  return ['# ' + name, '| 专业 | [' + (scope ? '工程学' : '附魔') + '](https://wuxianwow.com/profession/' + (scope ? 202 : 333) + ') |',
    '| 配方 ID | ' + recipe + ' |', '| 法术 ID | ' + spell + ' |', '| 效果 | ' + effect + ' |', '| 学习需求（橙） | ' + learn + ' |',
    '## 材料', ...mats.map(([id, count]) => link('Fixture ' + id, id) + ' · ×' + count),
    ...(scope ? ['## 产出', link(name, product)] : []), '## 教授此配方的物品',
    link((scope ? '结构图：' : '公式：') + name, pattern) + ' · 需要技能 ' + learn,
    ...(!scope ? [link(name, product) + ' · 需要等级 1'] : []),
    '---', '- 来源：国服客户端 1.60.1.70000（数据构建 2026-12-20）'].join('\n')
}

function fixture({items, recipes, region = 'CN', skill = 300, rows = pages, own = [], saved, referencePrices, level = 60, copper} = {}) {
  const calls = [], markets = []
  const cache = new WuxianRecipeCache(null, async (url, request) => {
    const path = new URL(url).pathname
    const fetch = path === '/mcp' && JSON.parse(request.body).params
    calls.push(fetch.name === 'fetch' ? fetch.arguments.id : path)
    if (path === '/mcp') {
      const {name} = JSON.parse(request.body).params
      const results = rows.filter(r => r[2].endsWith('瞄准镜') === (name === 'search')).map(([id, , title, effect]) =>
        ({id: 'recipe:' + id, title, profession: name === 'search' ? '工程学' : '附魔', [name === 'search' ? 'snippet' : 'effect']: effect}))
      return Response.json({jsonrpc: '2.0', id: 1, result: {content: [{type: 'text',
        text: JSON.stringify({outcome: 'ok', results, has_more: false})}]}})
    }
    const row = rows.find(r => path === '/recipe/' + r[0] + '.md')
    return row ? new Response(page(row)) : new Response(null, {status: 404})
  }, () => now * 1000)
  const equip = items ?? [[2, 710, {name: '食人魔的力量珠串'}],
    [18, 720, {name: 'Fixture Bow', subclass: 2, enchant: 664, enchantText: '狙击瞄准镜'}]]
  const sections = {equip: {eventTime: now - 20, data: {items: equip}},
    skills: {eventTime: now - 10, data: {skills: [{name: 'Engineering', skillLine: 202, rank: skill}]}},
    ahScan: {eventTime: now - 60, data: {market: 'faction', at: now - 60, items: own}}}
  const state = assembleState({region, characters: [{id: owner, faction: 'Alliance', job: 'HUNTER', level, copper, savedRecipes: saved}]},
    projectLive({currentCharacter: owner, characters: {[owner]: {sections, recipes}}}), {
      gear: {items: {710: ['食人魔的力量珠串', 3, 60, 60, 4, 0, 'Neck', '任务奖励|Fixture']}},
      enchantEffects: {spells: {1249059: {slot: 'neck', name: neck, profession: 'enchanting', enchant: 111, reagents: [[11178, 8], [249430, 4]]}},
        enchants: {111: {verified: true, effect: {stat: 'agility', amount: 999}, text: '+999 Agility'}}},
    }, {referencePrices})
  const run = async ({market = {}, offline = false, args = {}} = {}) => {
    const request = {view: 'upgrades', lang: 'zh', ...args}
    const result = await withForeverRecipe(callTool, offline ? null : query => cache.resolve(query), 'gear_upgrades', request, state, now)
    const priced = await withPublicMarket(result, 'gear_upgrades', request, state, null, async q => {
      markets.push(q)
      return [{region: 'cn', key: 'cn/normal/alliance', house: 'faction', label: 'Normal · Alliance', selection: 'detected from your scan',
        current: Object.fromEntries(q.items.map(id => [id, {median: id === 279272 ? 409000 : 100, min: 90,
          quantity: 50, listings: 5, observedAt: Date.parse(seen)}])), ...market}]
    }, now * 1000)
    assertSourceKeys(priced)
    assertTraceable(priced.structuredContent, 'gear')
    assert.deepEqual(JSON.parse(priced.content[0].text), priced.structuredContent)
    assert.ok(Buffer.byteLength(JSON.stringify(priced)) + 1024 <= 48 * 1024)
    const {enchants} = expandResult(priced).structuredContent
    return {enchants, neck: enchants.unenchanted.find(r => r.slot === 2)?.options?.find(r => r.spell === 1249059),
      scope: enchants.enchanted.find(r => r.slot === 18)?.options?.find(r => r.item === 279272)}
  }
  return {run, calls, markets, cache, state}
}

test('client recipe beats the old neck table, preserving the gear and scroll identities', async () => {
  const f = fixture()
  const {neck: option} = await f.run()
  assert.deepEqual(option?.reagents.map(r => [r.item, r.count]), materials)
  assert.deepEqual([option.kind, option.recipeId, option.effect.stat, option.effect.amount, option.item],
    ['enchant', 54422, 'agility', 5, 273633])
  assert.deepEqual([option.target.item, option.target.name, option.target.slot, option.target.sourceKind],
    [710, '食人魔的力量珠串', 2, 'quest'])
  assert.equal(option.recipeUrl, 'https://wuxianwow.com/recipe/54422')
  assert.equal(option.reagentCostCopper, 1600)
  assert.equal(option.reagentCost.as_of, seen)
  assert.equal(option.canCraft, false)
  const count = f.calls.length
  await f.run()
  assert.equal(f.calls.length, count)
  assert.ok(count <= 10)
})

test('equipped sniper scope offers the different crit effect with a dated detected-house price', async () => {
  const f = fixture()
  const {scope: option, enchants} = await f.run()
  assert.equal(option?.name, scope)
  assert.deepEqual([option.kind, option.spell, option.recipeId, option.target.item, option.learnedAt, option.schematic.item],
    ['scope', 1306546, 58903, 720, 300, 279321])
  assert.deepEqual([option.effect.stat, option.effect.amount, option.effect.unit], ['crit', 2, 'percent'])
  // A player was told this scope gives 2% hit and that it makes up for lost hit gear.
  assert.match(option.comparison, /2% critical strike/)
  assert.match(option.comparison, /not hit/)
  assert.match(enchants.rule, /crit is critical strike, never hit/)
  assert.deepEqual([option.productPrice.copper, option.productPrice.source, option.productPrice.as_of, option.productPrice.house],
    [409000, '无限图鉴 wuxianwow.com', seen, 'cn/normal/alliance'])
  assert.equal(option.canCraft, null)
  assert.equal(enchants.enchanted[0].options.length, 1)
  assert.match(enchants.schematicNote, /does not prove that its schematic can be bought/)
  assert.equal(f.markets.length, 1)
  assert.deepEqual(f.markets[0].keys, ['cn/pvp/alliance'])
  assert.ok(f.markets[0].items.length <= 16)
  assert.ok(f.markets[0].requestLimit + f.calls.length <= 10)
})

test('only a learned recipe at sufficient skill qualifies, captured quantities and own depth win', async () => {
  const recipes = {Engineering: {eventTime: now - 120, data: {profession: 'Engineering', skillLine: 202, recipes: [
    {id: 1306546, item: 279272, name: scope, mats: [[901, 3]]}]}}}
  const own = [[279272, 333000, 1, 1, 333000, [[333000, 1]]], [901, 80, 1, 4, 100, [[80, 1], [120, 3]]]]
  const {scope: row} = await fixture({recipes, own}).run()
  assert.equal(row?.canCraft, true)
  assert.deepEqual(row.reagents.map(r => [r.item, r.count]), [[901, 3]])
  assert.equal(row.reagentCostCopper, 320)
  assert.equal(row.productPrice.copper, 333000)
  assert.equal(row.productPrice.as_of, new Date((now - 60) * 1000).toISOString())
  assert.equal((await fixture({recipes, skill: 299}).run()).scope.canCraft, false)
  recipes.Engineering.data.recipes[0].mats = [[901, 0]]
  const unreadable = (await fixture({recipes}).run()).scope
  assert.deepEqual(unreadable.reagents, [])
  assert.equal(unreadable.reagentNote, 'reagents unknown, check in game')
  assert.equal(unreadable.reagentCostCopper, null)
})

test('fail closed without evidence and reject assumed, other-side, future or stale market data', async () => {
  const f = fixture()
  assert.equal((await f.run({offline: true})).neck, undefined)
  for (const market of [{selection: 'assumed'}, {key: 'cn/normal/horde'}, {current: {}},
    ...[now + 600, now - 8 * 86400].map(at => ({current: {279272: {median: 5, quantity: 2, observedAt: at * 1000}}}))]) {
    const {scope: option} = await f.run({market})
    assert.equal(option?.productPrice.status, 'unknown')
    assert.equal(option.reagentCostCopper, null)
  }
  const wand = fixture({items: [[18, 720, {subclass: 19, enchant: 664}]]})
  assert.equal((await wand.run({args:{slot:'ranged'}})).scope, undefined)
  assert.equal(wand.calls.length, 0)
  assert.equal((await wand.run()).scope, undefined)
  assert.deepEqual(wand.calls, ['item:710'], 'only the separate neck upgrade needs an item lookup')
})

test('no substitution across stats or equal/lower ranks on an enchanted neck', async () => {
  const read = async text => (await fixture({items: [[2, 710, {enchant: 998, enchantText: text}]]}).run()).enchants.enchanted[0]
  assert.deepEqual((await read('+3 Agility')).options?.map(row => row.spell), [1249059])
  assert.deepEqual((await read('+5 Agility')).options ?? [], [])
  assert.deepEqual((await read('Unrecognized')).options ?? [], [])
})

test('dated US region reference is labeled, never used for CN or as a listing', async () => {
  const referencePrices = {region: 'US', doc: {updatedAt: seen, items: {279272: [450000], 901: [20], 902: [10]}}}
  const f = fixture({region: 'US', referencePrices})
  const {scope: option} = await f.run()
  assert.equal(option?.productPrice.copper, 450000)
  assert.equal(option.productPrice.basis, 'region reference')
  assert.equal(option.productPrice.source, 'TradeSkillMaster')
  assert.equal(option.productPrice.as_of, seen)
  assert.equal(option.reagentCostCopper, 140)
  assert.equal(f.markets.length, 0)
  assert.equal((await fixture({referencePrices}).run({market: {current: {}}})).scope.productPrice.status, 'unknown')
})

test('old ID-only scope uploads resolve the applied product, distinct from its crafting spell', async () => {
  const {scope: option, enchants} = await fixture({items: [[18, 720, {enchant: 664}]]}).run()
  assert.equal(option?.item, 279272)
  assert.equal(enchants.enchanted[0].enchant.effect.amount, 7)
  assert.equal(enchants.enchanted[0].enchant.effectSource, 'https://wuxianwow.com/recipe/6877')
})

test('inventory name resolves a quest reward without trying to price it as an enchant', async () => {
  const {state} = fixture()
  const result = await withForeverRecipe(callTool, async () => assert.fail('unexpected recipe lookup'), 'inventory_lookup',
    {view: 'inventory', lang: 'zh', item: '食人魔的力量珠串'}, state, now)
  const row = result.structuredContent
  assert.deepEqual([row.kind, row.item, row.slot, row.sourceKind, row.equippedSlot], ['gear', 710, 'neck', 'quest', 2])
})

test('saved player roster overrides client counts and works offline, missing materials stay unknown', async () => {
  const saved = {professions: {enchanting: {name: 'Enchanting', observedAt: now - 20, skillLine: 333,
    recipes: [{spell: 1249059, name: 'Enchant Necklace - Agility', mats: [[11176, 3]]}]}}}
  for (const offline of [true, false]) {
    const {neck: row} = await fixture({saved}).run({offline})
    assert.deepEqual(row.reagents.map(m => [m.item, m.count]), [[11176, 3]])
    assert.equal(row.recipeKnown, true)
    assert.equal(row.canCraft, false, 'newer skills show the character no longer has enchanting')
    assert.equal(row.reagents[0].as_of, new Date((now - 20) * 1000).toISOString())
    assert.equal(row.effect?.amount, offline ? undefined : 5)
  }
  const withoutMats = structuredClone(pages)
  withoutMats[0][5] = []
  const {neck: row} = await fixture({rows: withoutMats}).run()
  assert.deepEqual(row.reagents, [])
  assert.equal(row.reagentNote, 'reagents unknown, check in game')
})

test('incomplete depth never becomes a total and a single option can mix dated sources', async () => {
  const f = fixture({own: [[11175, 10, 2, 2, 10, [[10, 2]]], [11178, 40, 1, 1, 40, [[40, 1]]]]})
  const {neck: row} = await f.run()
  assert.equal(row.reagentCostCopper, 1420)
  assert.match(row.reagentCost.source, /无限图鉴/)
  assert.match(row.reagentCost.basis, /own scan/)
  assert.equal(row.reagentCost.as_of, seen)
  assert.equal(row.reagents[1].cost.copper, 200)
  const missing = await f.run({market: {current: {11178: {quantity: 1, median: 10, observedAt: Date.parse(seen)}}}})
  assert.equal(missing.neck.reagents[1].cost.status, 'unknown')
  assert.equal(missing.neck.reagentCost.status, 'unknown')
})

test('a crowded capture paginates complete options without leaking partial quotes or spell rows', async () => {
  const recipes = {Enchanting: {eventTime: now - 120, data: {profession: 'Enchanting', skillLine: 333,
    recipes: Array.from({length: 30}, (_, i) => ({
      id: 500000 + i, name: 'Enchant Necklace - Fixture ' + i, mats: [[11175, 5], [11176, 6], [11178, 2]],
    }))}}}
  const f = fixture({recipes})
  const ids = new Set()
  let offset = 0
  do {
    const page = callTool('gear_upgrades', {slot: 'neck', offset}, f.state, now)
    assert.ok(Buffer.byteLength(JSON.stringify(page)) + 1024 <= 48 * 1024)
    const data = page.structuredContent
    for (const option of data.enchants.unenchanted[0].options) {
      assert.deepEqual(option.reagents.map(row => row.count), [5, 6, 2])
      assert.ok(option.reagents.every(row => row.cost.status === 'unknown'))
      assert.equal(option.reagentCostCopper, null)
      assert.ok(!ids.has(option.spell))
      ids.add(option.spell)
    }
    offset = data.page?.nextOffset
  } while (offset)
  assert.equal(ids.size, 30)
})

test('the legacy ID fallback can only join an applied enchant to a client record in its own slot', async () => {
  const rows = [
    [601, 13882, '附魔披风 - 次级敏捷', '敏捷+3', 225, [[11174, 1]], 951, 952],
    [602, 1219587, '附魔披风 - 敏捷', '敏捷+5', 300, [[11174, 2]], 953, 954],
  ]
  const f = fixture({items: [[15, 730, {enchant: 849}]], rows})
  const offline = (await f.run({offline: true})).enchants.enchanted[0]
  assert.equal(offline.enchant.effect, undefined)
  assert.equal(offline.options, undefined)
  const current = (await f.run()).enchants.enchanted[0]
  assert.equal(current.enchant.effect.amount, 3)
  assert.deepEqual(current.options.map(row => row.spell), [1219587])
  const wrongSlot = (await fixture({items: [[2, 710, {enchant: 849}]]}).run()).enchants.enchanted[0]
  assert.equal(wrongSlot.enchant.effect, undefined)
  assert.equal(wrongSlot.options, undefined)
})

test('cost moves options a character cannot reasonably pay for below the ones that fit', () => {
  const option = (spell, amount, reagents, product) => ({spell, effect: {stat: 'agility', amount},
    reagentCost: {copper: reagents ?? null}, ...(product ? {productPrice: {copper: product}} : {})})
  const options = [option(1, 9, 450000), option(2, 7, 30000), option(3, 5), option(4, 3, 900000, 10000), option(5, 1, 500)]
  const spells = budget => orderEnchantOptions(options, 'agility', budget).map(row => row.spell)
  const budget = (copper, level) => enchantBudget({owner, snapshot: {characters: [{id: owner, level, copper}]}})
  assert.equal(budget(undefined, 12), null)
  assert.deepEqual(spells(null), [1, 2, 3, 4, 5])
  assert.deepEqual(spells(budget(5000000, 60)), [1, 2, 3, 4, 5], 'nothing is out of reach')
  assert.deepEqual(spells(budget(80000, 12)), [4, 5, 3, 2, 1])
  assert.deepEqual(spells(budget(80000, 60)), [2, 4, 5, 3, 1])
  assert.deepEqual(spells(budget(80000, undefined)), [2, 4, 5, 3, 1], 'an unknown level is not a low level')
  assert.deepEqual(spells(budget(0, 12)), [3, 5, 4, 2, 1])
  const notes = orderEnchantOptions(options, 'agility', budget(80000, 12)).map(row => row.costNote)
  assert.deepEqual(notes.slice(0, 3), [undefined, undefined, undefined])
  assert.match(notes[3], /over a quarter/)
  assert.match(notes[4], /more than this character has/)
})

test('the capped market read still prices cheap options for a poor low-level character', async () => {
  const rows = Array.from({length: 9}, (_, i) => [700 + i, 70000 + i, '附魔项链 - 敏捷' + i, '敏捷+' + (9 - i), 300 - i * 30,
    [[1000 + i * 10, 1], [1001 + i * 10, 1], [1002 + i * 10, 1], [1003 + i * 10, 1]], 2000 + i, 3000 + i])
  const items = [[2, 710, {name: 'Fixture Necklace'}]]
  const current = Object.fromEntries(rows.flatMap((row, i) => row[5].map(([id]) => [id, {median: i < 5 ? 100000 : 100,
    quantity: 50, observedAt: Date.parse(seen)}])))
  const read = async extra => {
    const f = fixture({items, rows, ...extra})
    return {f, options: (await f.run({market: {current}})).enchants.unenchanted[0].options}
  }
  const poor = await read({level: 12, copper: 80000})
  assert.equal(poor.options[0].reagentCostCopper, 400)
  assert.equal(poor.options.at(-1).reagentCostCopper, 400000)
  assert.match(poor.options.at(-1).costNote, /more than this character has/)
  assert.ok(poor.f.markets[0].items.length <= 16)
  const rich = await read({level: 60, copper: 90000000}), unknown = await read({level: 12})
  for (const {options, f} of [rich, unknown]) {
    assert.deepEqual(options.map(row => row.effect.amount), options.map(row => row.effect.amount).toSorted((a, b) => b - a))
    assert.ok(options.every(row => !row.costNote))
    assert.ok(f.markets[0].items.includes(1000))
  }
})

test('a slot-limited recipe lookup includes an easy option for a small budget', async () => {
  const slots = ['项链', '披风', '胸甲', '护腕', '手套', '靴子', '戒指', '盾牌']
  const rows = slots.flatMap((slot, s) => Array.from({length: 4}, (_, i) => [800 + s * 10 + i, 80000 + s * 10 + i,
    `附魔${slot} - 敏捷${i}`, '敏捷+' + (9 - i), 300 - i * 60, [[1100 + s, 1]], 2100 + s * 10 + i, 3100 + s * 10 + i]))
  const items = [[2, 1], [15, 2], [5, 3], [9, 4], [10, 5], [8, 6], [11, 7]].map(([slot, id]) => [slot, id, {name: 'Fixture ' + id}])
  const poor = fixture({items, rows, level: 12, copper: 80000})
  const {enchants} = await poor.run()
  assert.ok(enchants.unenchanted.some(row => row.options?.some(option => option.effect.amount === 6)))
  const rich = fixture({items, rows, copper: 90000000})
  await rich.run()
  assert.ok(!rich.calls.includes('/recipe/803.md'))
  assert.ok(poor.calls.length <= 10 && rich.calls.length <= 10)
})

test('enchants with the same effect on one slot show only the cheapest, a known price first', async () => {
  const rows = [
    [701, 70001, '附魔护腕 - 极效敏捷', '敏捷+9', 300, [[1001, 1]], 2001, 3001],
    [702, 70002, '附魔护腕 - 卓越敏捷', '使敏捷提高9点。', 290, [[1002, 1]], 2002, 3002],
    [703, 70003, '附魔护腕 - 强效敏捷', '敏捷+7', 270, [[1003, 1]], 2003, 3003],
  ]
  const quote = median => ({median, quantity: 50, observedAt: Date.parse(seen)})
  const f = fixture({items: [[9, 730, {name: 'Fixture Bracers'}]], rows})
  const spells = async current => (await f.run({market: {current}})).enchants.unenchanted[0].options.map(row => row.spell)
  assert.deepEqual(await spells({1001: quote(850000), 1002: quote(120000), 1003: quote(100)}), [70002, 70003])
  assert.deepEqual(await spells({1001: quote(120000), 1002: quote(850000)}), [70001, 70003])
  assert.deepEqual(await spells({1002: quote(850000)}), [70002, 70003], 'an unknown price is not cheaper')
  for (const {items} of f.markets) assert.ok([1001, 1002].every(id => items.includes(id)), 'every version is priced before one is chosen')
})
