import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {WuxianRecipeCache, RECIPE_TTL} from '../server/wuxian-recipes.mjs'
import {reserveWuxianRequest} from '../server/wuxian-client.mjs'
import {WuxianAuctionCache} from '../server/wuxian-auctions.mjs'
import {withForeverRecipe} from '../server/forever-recipe-result.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {assertSourceKeys} from './provenance.mjs'

const start = Date.parse('2026-12-13T12:00:00Z')
const now = start / 1000
const owner = 'fixture-owner'
const recipeRows = [
  [7376, 13419, '附魔披风 - 初级敏捷', '敏捷+3', 110, 273482, [[10998, '次级星界精华', 1]]],
  [7667, 13882, '附魔披风 - 次级敏捷', '敏捷+3', 225, 273528, [[11174, '次级虚空精华', 1]]],
  [7681, 13941, '附魔胸甲 - 状态', '所有属性+3', null, 273540,
    [[11178, '大块强光碎片', 1], [11176, '梦境之尘', 1], [11175, '强效虚空精华', 1]], '附魔胸甲 - 属性'],
  [51809, 1219587, '附魔披风 - 敏捷', '敏捷+5', 300, 273604,
    [[16203, '强效不灭精华', 3], [16204, '幻影之尘', 9], [7078, '火焰精华', 1]]],
  [11395, 20025, '附魔胸甲 - 强效属性', '所有属性+4', 300, 273558, [[16203, '强效不灭精华', 4]]],
]
const markdown = ([id, spell, name, effect, learn, scroll, mats, scrollName = name]) => [
  '# ' + name, '', '| 专业 | [附魔](https://wuxianwow.com/profession/333) |', '| 配方 ID | ' + id + ' |',
  '| 法术 ID | ' + spell + ' |', '| 效果 | ' + effect + ' |', '| 学习需求（橙） | ' + (learn ?? '客户端未填') + ' |',
  '| 技能区间 | 245 变黄 · 265 变绿 · 285 变灰 |', '', '## 材料', '',
  ...mats.map(([item, name, qty]) => `- [${name}](https://wuxianwow.com/item/${item}) · ×${qty}`),
  '', '## 教授此配方的物品', '', `- [${scrollName}](https://wuxianwow.com/item/${scroll}) · 需要等级 1`,
  '', '---', '- 来源：国服客户端 1.60.1.71346', '',
].join('\n')

const input = () => assembleState({region: 'US', characters: [{id: owner, faction: 'Alliance'}], markets: {}}, {
  currentCharacter: owner, characters: {[owner]: {sections: {
    skills: {data: {skills: [{name: 'Mining', skillLine: 186, rank: 100}]}},
    ahScan: {data: {at: now - 120, market: 'faction', items: [[11174, 225, 1, 4, 300, [[225, 1], [300, 3]]]]}},
  }}},
})
const mcp = input => ({jsonrpc: '2.0', id: 1, result: {content: [{type: 'text', text: JSON.stringify(input)}]}})
function fixture(beforeFetch = async () => {}) {
  const map = new Map()
  const kv = {get: key => map.get(key), put: (key, value) => map.set(key, value), delete: key => map.delete(key),
    list: ({prefix}) => new Map([...map].filter(([key]) => key.startsWith(prefix)))}
  const calls = []
  let time = start
  const fetchImpl = async (url, req) => {
    assert.equal(req.headers['User-Agent'], 'ForeverLink (+https://github.com/hubeiqiao/foreverlink)')
    const path = new URL(url).pathname
    await beforeFetch(path)
    calls.push(path === '/mcp' ? JSON.parse(req.body).params : path)
    if (path === '/mcp') {
      const {name, arguments: args} = calls.at(-1)
      if (name === 'search') {
        assert.equal(args.kind, 'recipe')
        return Response.json(mcp({outcome: 'empty', results: []}))
      }
      assert.equal(name, 'recipes')
      assert.deepEqual(args, {profession: '附魔', limit: 100, offset: args.offset})
      const rows = args.offset ? recipeRows.slice(2) : recipeRows.slice(0, 2)
      return Response.json(mcp({outcome: 'ok', has_more: args.offset === 0, results: rows.map(([id, , title, effect]) =>
        ({id: 'recipe:' + id, title, effect, profession: '附魔'}))}))
    }
    const id = Number(path.match(/\/(\d+)\.md$/)?.[1])
    if (path.startsWith('/item/')) {
      const row = recipeRows.find(row => row[5] === id)
      if (!row) return new Response(null, {status: 404})
      return new Response(`# ${row[2]}\n\n| 物品 ID | ${id} |\n\n## 教授配方 · 附魔\n\n- [${row[2]}](https://wuxianwow.com/recipe/${row[0]})\n\n---\n`)
    }
    const row = recipeRows.find(row => row[0] === id)
    return row ? new Response(markdown(row)) : new Response(null, {status: 404})
  }
  const make = () => new WuxianRecipeCache(kv, fetchImpl, () => time)
  const cache = make()
  const run = async (args, state = input(), resolver = cache, options = {}) => {
    const result = await withForeverRecipe(callTool, request => resolver.resolve(request), resolveTool('economy', args), args, state, now, options)
    assertSourceKeys(result)
    return result
  }
  return {cache, calls, kv, make, run, time: value => { time = value }}
}

test('craft resolves both cloak names to +3 and keeps lower and higher ranks visible', async () => {
  const f = fixture()
  for (const recipe of ['Cloak - Lesser Agility', '附魔披风 - 次级敏捷', '+3 敏捷 披风', '披风 次级敏捷']) {
    const mcpResult = await f.run({view: 'craft', recipe, lang: 'zh', quantity: 2})
    const {plans: [plan]} = mcpResult.structuredContent
    assert.equal(plan.recipeId, 7667)
    assert.equal(plan.effectText, '敏捷+3')
    assert.equal(plan.forever_verified, true)
    assert.deepEqual(plan.source, {name: '无限图鉴 wuxianwow.com', url: 'https://wuxianwow.com/recipe/7667', clientBuild: '1.60.1.71346'})
    assert.deepEqual(plan.reagents.map(({item, name, qty}) => ({item, name, qty})), [{item: 11174, name: '次级虚空精华', qty: 1}])
    assert.equal(plan.reagentCostCopper, 525)
    assert.equal(plan.canCraft, false)
    assert.equal(plan.craftNote, 'Player cannot craft: needs an enchanter.')
    assert.deepEqual(plan.skillLevels, {learn: 225, yellow: 245, green: 265, grey: 285})
    const minor = plan.siblings.find(row => row.recipeId === 7376)
    assert.match(minor.effectText, /敏捷\+1/)
    assert.equal(minor.effectVerified, false)
    assert.equal(minor.providerEffectText, '敏捷+3')
    assert.equal(plan.siblings.find(row => row.recipeId === 51809).effectText, '敏捷+5')
    assert.equal(mcpResult.content[0].text, JSON.stringify(mcpResult.structuredContent))
  }
  const ambiguous = await f.run({view: 'craft', recipe: '附魔披风'})
  assert.equal(ambiguous.structuredContent.status, 'ambiguous')
  const missingRank = await f.run({view: 'craft', recipe: 'Cloak - Greater Agility'})
  assert.equal(missingRank.structuredContent.status, 'ambiguous')
})

test('chest +3, scroll inventory and price resolve the same recipe through existing views', async () => {
  const f = fixture()
  const {structuredContent: cost} = await f.run({view: 'craft', focus: 'cost', item: '+3 全属性 胸甲'})
  assert.equal(cost.recipeId, 7681)
  assert.equal(cost.skillLevels.learn, null)
  assert.equal(cost.product.item, 273540)
  assert.deepEqual(cost.reagents.map(({item, name, qty}) => [item, name, qty]),
    [[11178, '大块强光碎片', 1], [11176, '梦境之尘', 1], [11175, '强效虚空精华', 1]])
  for (const view of ['inventory', 'price']) {
    const {structuredContent: out} = await f.run({view, item: '附魔胸甲 - 属性', lang: 'zh'})
    assert.equal(out.item, 273540)
    assert.equal(out.foreverRecipe.recipeId, 7681)
  }
  const byId = await f.run({view: 'craft', focus: 'cost', item: 273540})
  assert.equal(byId.structuredContent.recipeId, 7681)
  const notARecipe = await f.run({view: 'craft', recipe: 'Unknown English recipe'})
  assert.equal(notARecipe.structuredContent.status, 'unknown')
})

test('B1 captured costs bypass Wuxian and only current skills can exclude a market recipe', async () => {
  for (const skew of [-1, 0, 1]) {
    const f = fixture(), state = input(), c = state.live.characters[owner]
    c.sections.skills.eventTime = now - 10 + skew
    c.sections.skills.data.skills[0].kind = 'profession'
    c.sections.ahScan.data.items.push([8846,10,200,200,10,[[10,200]]],[13510,6000,20,20,6000,[[6000,20]]])
    c.recipes = {Alchemy:{eventTime:now-10,data:{recipes:[
      {item:13510,id:17626,name:'Flask of the Titans',min:1,max:1,mats:[[8846,1]]},
    ]}}}
    const cost = (await f.run({view:'craft',focus:'cost',item:13510},state)).structuredContent
    assert.deepEqual([cost.reagentCostCopper,f.calls.length,f.kv.list({prefix:''}).size],[10,0,0])
    assert.ok(cost.warnings.includes('recipe_changed'))
    assert.equal(cost.shoppingList.totalCopper,null,'a title-only match cannot authorize buying unverified inputs')
    const filtered = (await f.run({view:'craft',recipe:'Flask of the Titans'},state)).structuredContent
    assert.equal(filtered.plans[0].reagentCostCopper,10)
    assert.ok(!filtered.plans[0].copper && !filtered.plans[0].shoppingList.items.length)
    const market = (await f.run({view:'craft'},state)).structuredContent
    assert.equal(market.plans.length,skew < 0 ? 1 : 0)
    // Without a usable list, the profession that is still learned gets one guide lookup.
    assert.equal(f.calls.length,skew < 0 ? 0 : 1)
    assert.ok(f.calls.every(call => call.name === 'profession_guide' && call.arguments.profession === '采矿'),JSON.stringify(f.calls))
  }
})

test('a learned recipe uses the owner capture without an upstream request', async () => {
  const f = fixture()
  const state = input()
  state.live.characters[owner].recipes = {Enchanting: {data: {recipes: [
    {id: 13882, name: 'Enchant Cloak - Lesser Agility', item: 273528, min: 1, mats: [[11174, 1]]},
  ]}}}
  const found = await f.run({view: 'craft', recipe: 'Cloak - Lesser Agility'}, state)
  assert.equal(found.structuredContent.plans[0].recipe, 'Enchant Cloak - Lesser Agility')
  assert.deepEqual(f.calls, [])
})

test('an unlearned recipe with a schematic warns that it may not be on sale', async () => {
  const recipe = {recipeId: 9001, spell: 9002, name: '样例装置', nameEn: 'Fixture Gadget', profession: '工程学', skillLine: 202, effectText: null,
    reagents: [{item: 11174, name: '样例材料', qty: 1}], schematic: {item: 9003, name: '结构图：样例装置', url: 'https://wuxianwow.com/item/9003'},
    skillLevels: {learn: 100, yellow: null, green: null, grey: null}, product: {item: 9004, name: '样例装置'},
    source: {name: 'fixture', url: 'https://wuxianwow.com/recipe/9001', clientBuild: '1.60.1'}, forever_verified: true}
  const engineer = rank => { const state = input(); state.live.characters[owner].sections.skills.data.skills.push({name: 'Engineering', skillLine: 202, rank}); return state }
  const ask = async (row, state = engineer(300)) => (await withForeverRecipe(callTool, async () => ({recipe: row}),
    ...(args => [resolveTool('economy', args), args])({view: 'craft', focus: 'cost', item: 'Fixture Gadget', lang: 'en'}), state, now, {})).structuredContent
  const out = await ask(recipe)
  assert.equal(out.recipeId, 9001, JSON.stringify(out).slice(0, 400))
  assert.match(out.schematicNote, /does not prove.*look at the vendor first/)
  assert.match((await ask(recipe, engineer(50))).schematicNote, /does not prove/)
  assert.match(out.schematicVendors.needs, /open that vendor/)
  const {schematic, ...plain} = recipe
  assert.equal((await ask(plain)).schematicNote, undefined)
  const seller = engineer(300)
  seller.live.characters[owner].sections.vendors = {eventTime: now - 60, data: {files: [[7, now - 900, null, 0]], since: now - 900, more: [],
    rows: [[700, now - 100, 0, 1, 1, 0, -1, -1, 'Fixture Trader', '', '9003,,0,,,1,3402,40', '', 7]]}}
  assert.equal((await ask(recipe, seller)).schematicVendors.seenSelling[0].vendor.name, 'Fixture Trader')
})

test('the catalog and recipe pages coalesce, survive cache recreation and obey the shared Beijing-day limit', async () => {
  const f = fixture()
  await Promise.all(Array.from({length: 4}, () => f.run({view: 'craft', recipe: '附魔披风 - 次级敏捷'})))
  const first = f.calls.length
  assert.equal(first, 4)
  await f.run({view: 'craft', recipe: 'Cloak - Lesser Agility'}, input(), f.make())
  assert.equal(f.calls.length, first)
  const budget = f.kv.get('budget')
  f.kv.put('budget', {...budget, count: 219})
  const auction = new WuxianAuctionCache(f.kv, async () => ({outcome: 'no_data'}), () => start)
  await auction.market('cn/pvp/alliance', [], null)
  await auction.market('cn/pvp/horde', [], null)
  assert.equal(f.kv.get('budget').count, 220, 'auction reads stop while recipes can still be read')
  const permit = {remaining: 1}
  assert.equal(reserveWuxianRequest(f.kv, start, permit), true)
  f.kv.put('budget', {...budget, count: 288})
  const blocked = await f.run({view: 'craft', recipe: '+3 全属性 胸甲'})
  assert.equal(blocked.structuredContent.status, 'unknown')
  assert.equal(f.calls.length, first)
  f.time(start + 4 * 3600_000)
  assert.equal((await f.run({view: 'craft', recipe: '+3 全属性 胸甲'})).structuredContent.plans[0].recipeId, 7681)
  assert.equal(f.calls.length, first + 1)
  f.time(start + RECIPE_TTL + 1)
  await f.run({view: 'craft', recipe: 'Cloak - Lesser Agility'})
  assert.equal(f.calls.length, first + 5)
})

test('cloud recipe resolution has one foreground deadline and completes the cache in the background', async () => {
  let release, entered
  const blocked = new Promise(resolve => { release = resolve })
  const secondPage = new Promise(resolve => { entered = resolve })
  let catalogPages = 0
  const f = fixture(async path => {
    if (path !== '/mcp') return
    if (++catalogPages === 1) await new Promise(resolve => setTimeout(resolve, 1100))
    if (catalogPages === 2) { entered(); await blocked }
  })
  const jobs = []
  const resolver = {resolve: request => f.cache.resolve(request, job => jobs.push(job))}
  const args = {view: 'craft', recipe: 'Cloak - Lesser Agility'}
  const answer = f.run(args, input(), resolver)
  const deadline = new Promise(resolve => setTimeout(() => resolve(null), 2600))
  await secondPage
  try {
    const result = await Promise.race([answer, deadline])
    assert.ok(result, 'the foreground must finish before the second page returns')
    assert.equal(result.structuredContent.foreverRecipe.status, 'pending')
    assert.equal(result.structuredContent.status, 'unknown')
    assert.equal(jobs.length, 1)
  } finally { release(); await Promise.all(jobs) }
  const calls = f.calls.length
  assert.equal((await f.run(args, input(), resolver)).structuredContent.plans[0].recipeId, 7667)
  assert.equal(f.calls.length, calls, 'the complete recipe and sibling pages were cached')
})

for (const lang of ['en','zh']) for (const view of ['price','inventory','craft','cost']) {
  test(`localized effect queries use the owner scroll and captured spell for ${view} (${lang})`, async () => {
    const f = fixture(), state = input(), c = state.live.characters[owner]
    const spell = 98765
    state.db = {names:{recipes:{[spell]:'Enchant Cloak - Lesser Agility'}}}
    c.sections.bags = {eventTime:now-20,data:{items:[[273528,3]]}}
    c.sections.ahScan.data.items.push([273528,3000,10,10,3000,[[3000,10]]])
    c.recipes = {Enchanting:{eventTime:now-10,data:{recipes:[
      {id:spell,name:'测试披风附魔',item:273528,min:1,max:1,mats:[[11174,2]]},
    ]}}}
    const args = view === 'cost' ? {view:'craft',focus:'cost'} : {view}
    const result = await f.run({...args,item:'+3 敏捷 披风',lang},state)
    const out = result.structuredContent
    assert.deepEqual(JSON.parse(result.content[0].text),JSON.parse(JSON.stringify(out)))
    assert.ok(!out.foreverRecipe)
    if (view === 'price') assert.deepEqual([out.item,out.houses?.faction?.copper],[273528,3000])
    else if (view === 'inventory') assert.deepEqual([out.item,out.observedTotal],[273528,3])
    else {
      const plan = out.plans?.[0] ?? out
      assert.deepEqual([plan.recipeId,plan.recipe,plan.reagentCostCopper,plan.shoppingList?.totalCopper],
        [spell,lang === 'zh' ? '测试披风附魔' : 'Enchant Cloak - Lesser Agility',525,525])
    }
  })
}

const enchantNews = {market:[{region:'US',date:'2026-12-12',url:'https://example.invalid/1',raw:'Synthetic change',
  section:'Enchanting',kind:'reagent_quantity',item:'Enchant Cloak - Lesser Agility',
  reagent:'Lesser Nether Essence',old:1,new:2}]}

for (const lang of ['en','zh']) for (const item of ['+3 敏捷 披风','附魔披风 - 次级敏捷','Enchant Cloak - Lesser Agility']) {
  test(`itemless spell corrections without a translation catalog block the ${item} cart (${lang})`, async () => {
    const f = fixture(), state = input()
    const cloak = {id:13882,name:'附魔披风 - 次级敏捷',min:1,max:1,mats:[[11174,1]]}
    state.snapshot.auctionItems = {itemNames:{11174:'Lesser Nether Essence'}}
    state.live.characters[owner].recipes = {Enchanting:{eventTime:now-10,data:{recipes:[cloak]}}}
    state.news = enchantNews
    const read = async () => (await f.run({view:'craft',focus:'cost',item,lang},state)).structuredContent
    const stale = await read()
    assert.deepEqual([stale.recipeId,stale.reagentCostCopper,stale.shoppingList?.totalCopper,stale.change?.reason],
      [13882,null,null,'recipe_changed'])
    assert.deepEqual(stale.shoppingList.items,[])
    cloak.mats[0][1] = 2
    const current = await read()
    assert.deepEqual([current.recipeId,current.reagentCostCopper,current.shoppingList.totalCopper],[13882,525,525])
  })
}

for (const product of ['itemless','scroll']) for (const view of ['professions','craft','cost']) {
  test(`corrected ${product} enchant in ${view} stays unpriced until recapture`, async () => {
    const f = fixture(), state = input(), spell = 13882
    const cloak = {id:spell,name:'测试披风附魔',min:1,max:1,mats:[[11174,1]]}
    if (product === 'scroll') cloak.item = 273528
    state.snapshot.auctionItems = {itemNames:{11174:'Lesser Nether Essence',273528:'Scroll of Enchant Cloak - Lesser Agility'}}
    state.db = {names:{recipes:{[spell]:'Enchant Cloak - Lesser Agility'}}}
    state.live.characters[owner].recipes = {Enchanting:{eventTime:now-10,data:{recipes:[
      cloak,{id:90001,name:'Unrelated Enchant',min:1,max:1,mats:[[11174,1]]},
    ]}}}
    state.news = enchantNews
    for (const lang of ['en','zh']) for (const units of [1,2]) {
      cloak.mats[0][1] = units
      const result = view === 'professions' ? callTool(view,{lang},state,now) :
        await f.run({view:'craft',lang,...(view==='cost' ? {focus:'cost',item:'+3 敏捷 披风'} : {})},state)
      const out = result.structuredContent
      assert.deepEqual(JSON.parse(result.content[0].text),JSON.parse(JSON.stringify(out)))
      const rows = out.recipes ? Object.values(out.recipes)[0].recipes : out.plans ?? [out]
      const row = rows.find(r => r.recipeId === spell)
      // The roster shows quantity × unit quote. Craft uses the full depth.
      const cost = units === 1 ? null : view === 'professions' ? 450 : 525
      assert.deepEqual([row?.recipeId,row?.reagentCostCopper],[spell,cost])
      if (view !== 'cost') assert.equal(rows.find(r => r.recipeId === 90001).reagentCostCopper,225)
      if (view !== 'professions') assert.equal(row.shoppingList.totalCopper,cost)
      if (units === 1) {
        assert.equal((row.change ?? row.warnings[0]).reason,'recipe_changed')
        if (view === 'craft') {
          assert.equal(row.verdict,'verify_recipe')
          assert.equal(out.counts.priced,1)
          assert.equal(out.counts.profitableBuyingAll,0)
          assert.deepEqual(row.shoppingList.items,[])
        }
      }
    }
  })
}

for (const product of ['standard','missing','scroll']) test(`outdated external recipe with ${product} product cannot restore owner or public costs`, async () => {
  const f = fixture(), state = input(), news = enchantNews
  state.snapshot.auctionItems = {itemNames:{11174:'Lesser Nether Essence'}}
  if (product === 'scroll') state.snapshot.auctionItems.itemNames[273528] = 'Scroll of Enchant Cloak - Lesser Agility'
  const resolver = {resolve:async request => {
    const selected = await f.cache.resolve(request)
    return product === 'missing' ? {...selected,recipe:{...selected.recipe,product:null}} : selected
  }}
  let reads = 0
  const options = {loadMarketNotes:async () => { reads++; return news }}
  for (const view of ['price','inventory']) await f.run({view,item:'11174'},state,f.cache,options)
  assert.equal(reads,0,'ordinary price and inventory reads must skip market notes')
  for (const args of [{view:'craft',focus:'cost',item:'Cloak - Lesser Agility'},
    {view:'craft',recipe:'Cloak - Lesser Agility'}, {view:'price',item:'附魔披风 - 次级敏捷'},
    {view:'inventory',item:'附魔披风 - 次级敏捷'}]) {
    state.news = args.view==='craft' ? news : null
    const result = await f.run(args,state,resolver,options)
    const enriched = await withPublicMarket(result,resolveTool('economy',args),args,state,null,async () => [
      {region:'us',house:'faction',label:'US Alliance',selection:'detected',mapping:'fixture',observedAt:start-30000,
        fetchedAt:start,current:{11174:[250,260,300,8,5,0],273528:[500,510,520,9,5,0]},history:{}}],start)
    const out = enriched.structuredContent
    assert.deepEqual(JSON.parse(enriched.content[0].text),JSON.parse(JSON.stringify(out)))
    const detail = out.foreverRecipe ?? out.plans?.[0] ?? out
    const original = result.structuredContent
    const resolved = original.foreverRecipe ?? original.plans?.[0] ?? original
    assert.deepEqual(detail.change, resolved.change, 'public quotes must preserve external recipe evidence')
    assert.equal(detail.forever_verified,false)
    assert.equal(detail.reagentCostCopper,null)
    assert.equal(detail.missingReagentCostCopper,null)
    assert.equal(detail.change.reason,'recipe_changed')
    assert.equal(detail.change.as_of,'2026-12-12')
    assert.deepEqual(detail.reagents,[])
    assert.ok(!detail.copper && !out.publicMarket?.reagentEstimates)
  }
  assert.equal(reads,2,'only selected external recipes need a lazy read')
})

test('US public market estimates fallback reagents alongside the owner cost', async () => {
  const f = fixture()
  const args = {view: 'craft', focus: 'cost', item: 'Cloak - Lesser Agility'}
  const result = await f.run(args)
  const enriched = await withPublicMarket(result, 'craft_plan', args, input(), null, async ({items, keys}) => {
    assert.ok(keys.includes('us/normal/alliance'))
    assert.ok(items.includes(11174))
    return [{region: 'us', house: 'faction', label: 'US PvP Alliance', selection: 'detected from your scan', observedAt: start - 30_000,
      fetchedAt: start, current: {11174: [250, 260, 300, 8, 5, 0]}, history: {}}]
  }, start)
  assert.equal(enriched.structuredContent.reagentCostCopper, 225)
  assert.equal(enriched.structuredContent.publicMarket.reagentEstimates[0].reagentCostCopper, 300)
})

test('A public market block added to a full read names its own source in the source table', async () => {
  const f = fixture()
  const args = {view: 'price', item: '11174'}
  const result = await f.run(args)
  assert.ok(result.structuredContent.sourceTable, 'a full read has a source table')
  const enriched = await withPublicMarket(result, 'price', args, input(), null, async () =>
    [{region: 'us', house: 'faction', label: 'US PvP Alliance', selection: 'detected from your scan', observedAt: start - 30_000,
      fetchedAt: start, current: {11174: [250, 260, 300, 8, 5, 0]}, history: {}}], start)
  assertSourceKeys(enriched)
  const {sourceTable, publicMarket} = enriched.structuredContent
  assert.equal(sourceTable[publicMarket.src], 'ForeverLink/public market')
})

test('owner purchases survive ingest and never count toward sales', () => {
  const state = input()
  state.live.characters[owner].sections.auctionResults = {eventTime: now - 10, data: {items: [
    {status: 'bought', item: 11174, quantity: 2, pricePaid: 1234, at: now - 30, house: 'house-unknown', seller: 'PrivateSeller'},
    {status: 'bought', item: 11176, name: '梦境之尘', quantity: 1, at: now - 20, house: 'house-unknown'},
    {status: 'sold', item: 11174, quantity: 1, gross: 450, at: now - 50, house: 'faction'},
  ]}}
  state.live.characters['other-owner'] = {sections: {auctionResults: {eventTime: now, data: {items: [
    {status: 'bought', item: 7078, quantity: 10, pricePaid: 4000, at: now, house: 'house-unknown'},
  ]}}}}
  const live = projectLive({version: 1, ...state.live}, owner)
  state.live = live
  state.snapshot.characters[0].context = {ledger: {entries: [
    {kind: 'Invoices', t: now - 9, gold_copper: -1234, item: 11174, qty: 2, source: 'purchase'},
    {kind: 'Invoices', t: now - 8, gold_copper: -675, item: 11178, qty: 1, source: 'purchase'},
  ]}}
  const response = callTool('my_auctions', {view: 'listings'}, state, now)
  const {recentResults, sellThrough} = response.structuredContent
  const purchases = recentResults.filter(row => row.status === 'bought')
  assert.deepEqual(purchases.map(row => [row.item, row.quantity, row.pricePaid]),
    [[11178, 1, 675], [11176, 1, null], [11174, 2, 1234]])
  assert.match(purchases.at(-1).source, /Journalator/)
  assert.deepEqual(sellThrough.map(row => [row.item, row.sold]), [[11174, 1]])
  assert.doesNotMatch(response.content[0].text, /PrivateSeller/)
})
