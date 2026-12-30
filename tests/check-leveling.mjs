import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {dispatchMcp} from '../server/worker.mjs'

const now = Date.parse('2026-12-20T12:00:00Z') / 1000
const owner = 'aaaaaaaa-00000001', alt = 'aaaaaaaa-00000002'
const capture = data => ({source: 'fixture', eventTime: now - 600, data})
const stock = n => capture({items: [[2589, n]]})
function fixture(rank = 20) {
  const saved = {id: owner, faction: 'Alliance'}
  const snapshot = {region: 'US', characters: [saved], auctionItems: {itemNames: {2589: 'Linen Cloth'}}}
  const c = {sections: {bags: stock(2), bank: stock(1), skills: capture({skills: [
    {name: 'First Aid', skillLine: 129, rank, max: 75}]}),
    ahScan: capture({market: 'faction', at: now - 600, items: [[2589, 100, 10, 10, 100, [[100, 10]]]]})},
    recipes: {'First Aid': {...capture({skillLine: 129, rank, max: 75, colors: 'o', recipes: [
      {id: 3275, item: 1251, min: 1, name: 'Linen Bandage', mats: [[2589, 1]]}]}), eventTime: now - 1200}}}
  const live = {currentCharacter: owner, characters: {[owner]: c, stranger: {sections: {bags: stock(999)}}}}
  return assembleState(snapshot, live, null, {altStock: [{id: alt, bags: stock(2), bank: stock(1), region: 'US'},
    {id: owner, bags: stock(200)}, {id: 'elsewhere', region: 'EU', bags: stock(200)}]})
}
const args = {profession: 'First Aid', recipe: 'leveling 30', lang: 'en'}
const read = (state, extra = {}) => callTool('craft_plan', {...args, ...extra}, state, now)
test('cached economy craft route subtracts registered inventory once and dates its price', async () => {
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'economy', arguments: {view: 'craft', ...args}}}, 'https://fixture.example', {}, {state: fixture(), now})
  const {result} = await response.json()
  const data = result.structuredContent
  assert.deepEqual(JSON.parse(result.content[0].text), data)
  assert.equal(data.leveling?.from, 20)
  assert.equal(data.leveling.steps[0].recipeId, 3275)
  assert.equal(data.leveling.steps[0].learned, true)
  assert.equal(data.leveling.steps[0].crafts, 10)
  assert.equal(data.shoppingList.totalCopper, 400)
  const line = data.shoppingList.items[0]
  assert.equal(line.quantity, 4)
  assert.equal(line.ageSeconds, 600)
  assert.equal(data.shoppingList.stockUsed[0].alts, 3)
  assert.ok(!JSON.stringify(data).includes(alt))
})
test('an old record that may be the same character adds no stock', () => {
  const twin = (id, n, age, job = 'mage') => ({id, job, region: 'US', bags: {...stock(n), eventTime: now - age}, bank: {...stock(1), eventTime: now - age}})
  const alts = (rows, job = 'MAGE') => {
    const state = fixture()
    state.snapshot.characters[0].job = job
    state.altStock = rows
    const {shoppingList} = read(state).structuredContent
    return [shoppingList.stockUsed[0].alts ?? 0, !!shoppingList.stockIncomplete]
  }
  // The second part of an ID is the name, the first the game folder. A moved folder gives the same character a new ID.
  assert.deepEqual(alts([twin('cccccccc-00000001', 3, 9000)]), [0, true])
  assert.deepEqual(alts([twin('cccccccc-00000001', 3, 9000, 'warrior')]), [4, false])
  assert.deepEqual(alts([twin('aaaaaaaa-00000002', 1, 9000), twin('cccccccc-00000002', 3, 90)]), [4, true], 'only the newest of the two')
  assert.deepEqual(alts([twin('aaaaaaaa-00000001-n2', 3, 9000)]), [4, false], 'told apart by their tokens')
})
test('unknown rank, missing depth, capped skill and training gates stay explicit', () => {
  const state = fixture()
  delete state.live.characters[owner].sections.ahScan
  assert.equal(read(state).structuredContent.shoppingList?.totalCopper, null)
  assert.equal(read(state).structuredContent.shoppingList.unpriced[0].quantity, 4)
  assert.equal(read(state, {profession: 'Cooking'}).structuredContent.leveling.status, 'rank_unknown')
  assert.equal(read(fixture(300), {recipe: 'leveling'}).structuredContent.leveling.status, 'at_cap')
  const full = read(fixture(20), {recipe: 'leveling 300', profession: '急救'})
  assert.equal(full.structuredContent.leveling.status, 'route_incomplete')
  assert.equal(full.structuredContent.leveling.to, 75)
  assert.ok(full.structuredContent.leveling.steps.every(s => s.learned))
  assert.equal(full.structuredContent.shoppingList.totalCopper, null)
  assert.match(full.structuredContent.leveling.nextAction, /trainer/i)
  assert.equal(full.structuredContent.leveling.trainAt[0], 75)
  assert.ok(Buffer.byteLength(JSON.stringify(full)) < 48 * 1024)
})
test('one existing public lookup can fill a missing quote for the detected faction house', async () => {
  const state = fixture()
  delete state.live.characters[owner].sections.ahScan
  const result = await withPublicMarket(read(state), 'craft_plan', args, state, null, async request => {
    assert.deepEqual(request.items, [2589])
    return [{region: 'us', house: 'faction', selection: 'detected from your scan', label: 'Normal',
      observedAt: (now - 60) * 1000, fetchedAt: now * 1000, current: {2589: [90, 95, 100, 100, 10, 1, false]}}]
  }, now * 1000)
  assert.ok(result.structuredContent.leveling.steps.length, 'keep the bound leveling route')
  assert.equal(result.structuredContent.shoppingList?.totalCopper, 400)
  assert.equal(result.structuredContent.shoppingList.items[0].ageSeconds, 60)
})

const window = state => state.live.characters[owner].recipes['First Aid']
test('one public lookup compares competing green baskets after inventory', async () => {
  const state = fixture()
  delete state.live.characters[owner].sections.ahScan
  const data = window(state).data
  data.colors = 'gg'
  data.recipes.push({name: 'Alternate', id: 889900, mats: [[88890, 1]]})
  let calls = 0
  const result = await withPublicMarket(read(state), 'craft_plan', args, state, null, async request => {
    calls++
    assert.deepEqual(request.items, [2589, 88890])
    return [{region: 'us', house: 'faction', selection: 'detected from your scan',
      observedAt: (now - 60) * 1000, fetchedAt: now * 1000,
      current: {2589: [90, 95, 100, 100, 10, 1, false], 88890: [5, 5, 5, 100, 10, 1, false]}}]
  }, now * 1000)
  assert.equal(calls, 1)
  assert.equal(result.structuredContent.leveling.steps[0].recipeId, 889900)
  assert.equal(result.structuredContent.shoppingList.pricedSubtotalCopper, 75, 'five points, because nobody knows where the green ends')
  assert.equal(result.structuredContent.shoppingList.totalCopper, null)
})

test('old, missing, stale and mismatched windows request new colors and never invent a purchase', () => {
  for (const change of [
    r => { delete r.data.colors }, r => { r.eventTime = now - 86400 }, r => { r.data.rank-- },
    r => { r.eventTime = now + 600 }, r => { r.data.colors = '?' }, r => { r.data.colors = 'oo' },
  ]) {
    const state = fixture()
    change(window(state))
    const data = read(state).structuredContent
    assert.equal(data.leveling.needsFreshCapture, true)
    assert.match(data.leveling.nextAction, /profession window/i)
    assert.deepEqual(data.leveling.steps, [])
    assert.equal(data.shoppingList?.totalCopper ?? null, null)
    assert.doesNotMatch(JSON.stringify(data.leveling), /DungeonsForever|recipe_facts/)
  }
  const state = fixture()
  delete state.live.characters[owner].recipes
  assert.ok(read(state).structuredContent.leveling.needsFreshCapture)
})
test('unknown spells use only the observed color, avoid grey, take the cheaper of orange and yellow, and green only without them', () => {
  const state = fixture()
  const r = window(state).data
  r.recipes = [10, 20, 2, 1].map((n, i) => ({id: 888100 + i, name: 'Test ' + i, mats: [[2589, n]]}))
  const scan = state.live.characters[owner].sections.ahScan.data
  scan.items = [[2589, 100, 1000, 1000, 100, [[100, 1000]]]]
  for (const [colors, id, crafts, cost] of [['yogg', 0, 15, 14400], ['tygg', 1, 15, 29400], ['oogg', 0, 10, 9400], ['ytgg', 0, 15, 14400], ['gtgg', 3, 15, null]]) {
    r.colors = colors
    const {leveling, shoppingList} = read(state).structuredContent
    assert.deepEqual(leveling.steps.map(s => [s.recipeId, s.crafts]), [[888100 + id, crafts]])
    assert.equal(shoppingList.totalCopper, cost)
  }
  r.colors = 'tttt'
  const grey = read(state).structuredContent
  assert.equal(grey.leveling.status, 'route_incomplete')
  assert.match(grey.leveling.nextAction, /trainer/i)
  assert.equal(grey.shoppingList?.totalCopper ?? null, null)
  r.colors = 'gttt'
  r.recipes[0].mats[0][1] = 0
  assert.equal(read(state).structuredContent.leveling.steps.length, 0)
})
test('a runed rod is a tool to make once, never a leveling recipe', () => {
  for (const rod of [{item: 6218}, {item: 999999, name: 'Runed Test Rod'}, {item: 999999, name: 'x', nameZh: '符文测试棒'}]) {
    const state = fixture()
    const r = window(state).data
    r.recipes = [{id: 888100, name: 'Rod', ...rod, mats: [[2589, 1]]}, {id: 888101, name: 'Other', mats: [[2589, 2]]}]
    r.colors = 'oy'
    assert.equal(read(state).structuredContent.leveling.steps[0].recipeId, 888101)
    r.recipes.pop()
    r.colors = 'o'
    const only = read(state).structuredContent.leveling
    assert.equal(only.status, 'route_incomplete')
    assert.deepEqual(only.steps, [])
  }
})
test('owned intermediates, stale quotes, limited depth and training caps', () => {
  const state = fixture()
  const c = state.live.characters[owner]
  c.recipes.Tailoring = capture({rank: 25, recipes: [{id: 999123, name: 'Test bolt', item: 80080, min: 1, mats: [[2589, 2]]}]})
  window(state).data.recipes[0].mats = [[80080, 1]]
  c.sections.bags.data.items.push([80080, 2])
  c.sections.ahScan.data.at -= 5 * 86400
  const cart = read(state).structuredContent.shoppingList
  assert.equal(cart.totalCopper, 1000)
  assert.equal(cart.items[0].stale, true)
  assert.equal(cart.stockUsed.find(x => x.item === 80080).quantity, 2)
  assert.equal(read(state, {recipe: 'leveling 31'}).structuredContent.shoppingList.totalCopper, null)
  const capped = read(fixture(75), {recipe: 'leveling'}).structuredContent
  assert.equal(capped.leveling.status, 'route_incomplete')
  assert.match(capped.leveling.nextAction, /trainer/i)
})

test('long localized baskets have complete resumable lines and totals', () => {
  const state = fixture(1)
  window(state).data.recipes[0].mats = Array.from({length: 45}, (_, i) => [5000 + i, 1])
  const long = 'Fixture '.repeat(100)
  state.snapshot.auctionItems.itemNames = Object.fromEntries(Array.from({length: 45}, (_, i) => [5000 + i, long + i]))
  const seen = new Set()
  let offset = 0, pages = 0
  do {
    const result = read(state, {recipe: 'leveling 30', offset})
    const {page, shoppingList, leveling} = result.structuredContent
    assert.equal(leveling.to, 30)
    assert.equal(shoppingList.totalCopper, null)
    assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
    for (const row of shoppingList.unpriced) {
      assert.ok(row.quantity > 0 && !seen.has(row.item))
      seen.add(row.item)
    }
    offset = page?.nextOffset
    assert.ok(++pages < 20)
  } while (offset)
  assert.ok(pages > 1 && seen.size > 20)
})

import {withForeverRecipe} from '../server/forever-recipe-result.mjs'
import {WuxianRecipeCache} from '../server/wuxian-recipes.mjs'

function rangeFixture(reply = id => id) {
  const calls = []
  const cache = new WuxianRecipeCache(null, async (url, req) => {
    const {name, arguments: params} = JSON.parse(req.body).params
    calls.push({name, ...params})
    if (name === 'profession_guide') return new Response(null, {status:503})
    const id = Number(params.id.split(':')[1])
    const spell = reply(id)
    if (!spell) return new Response(null, {status: 429})
    const text = ['# Fixture', '| 专业 | [急救](https://wuxianwow.com/profession/129) |',
      '| 配方 ID | 9000 |', '| 法术 ID | ' + spell + ' |', '| 学习需求（橙） | 客户端未填 |',
      '| 技能区间 | 25 变黄 · 35 变绿 · 45 变灰 |', '## 材料',
      '- [Fixture](https://wuxianwow.com/item/2589) · ×99', '## 产出',
      '- [Fixture](https://wuxianwow.com/item/1251)', '---', '- 来源：国服客户端 1.60.1.99999'].join('\n')
    return Response.json({jsonrpc:'2.0', id:1, result:{content:[{type:'text', text}]}})
  }, () => now * 1000)
  return {calls, run: (state, extra) => withForeverRecipe(callTool, req => cache.resolve(req),
    'craft_plan', {...args, ...extra}, state, now)}
}

test('missing colors use exact Forever spell ranges, with boundaries, source and captured counts', async () => {
  const f = rangeFixture()
  for (const [rank, color] of [[20,'orange'], [25,'yellow'], [35,'green'], [45,'grey']]) {
    const state = fixture(rank)
    delete window(state).data.colors
    const {structuredContent: {leveling, shoppingList}} = await f.run(state, {recipe:'leveling ' + (rank + 5)})
    if (color === 'grey') {
      assert.equal(leveling.steps.length, 0)
      assert.equal(leveling.status, 'route_incomplete')
      continue
    }
    const step = leveling.steps[0]
    assert.equal(step?.color, color)
    assert.equal(step.colorSource, 'forever_client_range')
    assert.equal(step.range.url, 'https://wuxianwow.com/recipe/9000')
    assert.equal(step.range.clientBuild, '1.60.1.99999')
    if (rank === 20) assert.equal(shoppingList.totalCopper, 0)
  }
  assert.deepEqual(f.calls, [{name:'fetch', id:'spell:3275', format:'markdown'}])
  const observed = (await f.run(fixture())).structuredContent.leveling.steps[0]
  assert.equal(observed.colorSource, 'observed_in_game')
  assert.equal(f.calls.length, 1)
})

test('an observed green recipe never carries the plan past the skill where it turns grey', async () => {
  const state = fixture(35)
  window(state).data.colors = 'g'
  const f = rangeFixture()
  const {leveling, shoppingList} = (await f.run(state, {recipe: 'leveling 75'})).structuredContent
  const [step] = leveling.steps
  assert.deepEqual([step.color, step.colorSource, step.from, step.to, step.crafts], ['green', 'observed_in_game', 35, 45, 30])
  assert.equal(step.thresholds.grey, 45)
  assert.deepEqual([leveling.status, leveling.target, shoppingList.totalCopper], ['route_incomplete', 75, null])
  assert.ok(leveling.outline, 'the public order shows what comes next')
  assert.deepEqual(f.calls.map(call => call.id).filter(Boolean), ['spell:3275'], 'one lookup, for the recipe that matters')
  const blind = (await rangeFixture(() => null).run(state, {recipe: 'leveling 75'})).structuredContent.leveling.steps[0]
  assert.deepEqual([blind.to, blind.crafts, blind.greyAt], [40, 15, null])
  assert.match(blind.why, /turns grey/)
})

test('a list older than a day keeps its recipes, and client ranges replace its expired colors', async () => {
  const state = fixture(25)
  window(state).eventTime = now - 90 * 86400
  const {structuredContent: {leveling}} = await rangeFixture().run(state, {recipe: 'leveling 30'})
  assert.equal(leveling.status, 'estimate')
  assert.deepEqual([leveling.steps[0].color, leveling.steps[0].colorSource, leveling.steps[0].learned], ['yellow', 'forever_client_range', true])
  assert.equal(leveling.as_of, new Date((now - 90 * 86400) * 1000).toISOString())
  assert.match(leveling.recipeListNote, /from 2026-09-21/)
})

test('120 learned recipes share a bounded lookup, CN auction budget and cached rerender', async () => {
  const state = fixture()
  state.snapshot.region = 'CN'
  delete state.live.characters[owner].sections.ahScan
  const data = window(state).data
  data.colors = '?'.repeat(120)
  data.recipes = Array.from({length:120}, (_, i) => ({...data.recipes[0], id:800000+i, mats:[[2589,2]]}))
  const f = rangeFixture()
  for (const recipe of ['leveling', 'leveling 300']) {
    const before = f.calls.length
    const base = await f.run(state, {recipe})
    let requested = false
    const result = await withPublicMarket(base, 'craft_plan', {...args, recipe}, state, null, async request => {
      requested = true
      assert.equal(request.region, 'cn')
      assert.deepEqual(request.items, [2589])
      assert.equal(request.requestLimit + f.calls.length - before, 10)
      return [{region:'cn', house:'faction', label:'Fixture', selection:'detected from your scan',
        current:{2589:{median:123, quantity:50, listings:5, snapshot:'fixture', fetchedAt:now*1000, observedAt:(now-60)*1000}}}]
    }, now * 1000)
    assert.ok(requested)
    assert.equal(result.structuredContent.shoppingList.pricedSubtotalCopper, 7 * 123, 'exclude the US alt from CN stock')
    const l = result.structuredContent.leveling
    assert.equal(l.steps[0]?.color, 'orange')
    assert.ok(l.partial && l.why)
    assert.equal(l.to, 25, 'stop before the known color change')
    assert.ok(f.calls.length > 0 && f.calls.length <= 7)
  }
})

test('failed or mismatched spell lookups leave a reason, no purchase and no guessed color', async () => {
  for (const reply of [() => null, id => id + 1]) {
    const state = fixture()
    delete window(state).data.colors
    const f = rangeFixture(reply)
    const out = (await f.run(state)).structuredContent
    assert.equal(out.leveling.status, 'needs_capture')
    assert.match(out.why, /Forever client/)
    assert.equal(out.shoppingList.totalCopper, null)
    await f.run(state)
    assert.equal(f.calls.length, 1)
  }
})

test('a newer saved roster keeps a fresh in-game color for the same spell and rank only', async () => {
  const state = fixture()
  const row = window(state)
  state.snapshot.characters[0].savedRecipes = {professions: {129: {
    name: 'First Aid', skillLine: 129, observedAt: now - 5,
    recipes: [{...row.data.recipes[0], mats: [[2589, 2]]}]
  }}}
  const f = rangeFixture()
  const observed = (await f.run(state)).structuredContent
  assert.equal(observed.leveling.steps[0]?.colorSource, 'observed_in_game')
  assert.equal(observed.leveling.steps[0].colorAsOf, new Date(row.eventTime * 1000).toISOString())
  assert.equal(observed.shoppingList.unpriced[0].quantity, 14)
  assert.equal(f.calls.length, 0)
  row.data.rank--
  const fallback = (await f.run(state)).structuredContent.leveling.steps[0]
  assert.equal(fallback.colorSource, 'forever_client_range')
  assert.equal(f.calls.length, 1)
})

function engineeringFixture({region = 'US', colour = '橙色', noRange = false, noGuide = false} = {}) {
  const state = fixture(150)
  state.snapshot.region = region
  const c = state.live.characters[owner]
  c.sections.skills.data.skills = [{name:'Engineering', skillLine:202, rank:150, max:225}]
  const recipes = Array.from({length:120}, (_, i) => ({
    id: 710000 + i, item: 720000 + i, name:'Local fixture ' + i, min:1, max:1, mats:[[730000 + i, 1]],
  }))
  // The English roster has no name match. Spell 710000 also happens to
  // be the guide's recipe ID, in an unrelated namespace.
  recipes[58].mats = [[730119, 2]]
  c.recipes = {Engineering: capture({profession:'Engineering', skillLine:202, rank:150, max:225, recipes})}
  c.sections.bags = capture({items: recipes.map(row => [row.mats[0][0], 100])})
  const calls = [], shared = new Map()
  let time = now
  const kv = {get: key => shared.get(key), put: (k,v) => shared.set(k,v), delete: k => shared.delete(k), list: () => shared}
  const rpc = data => Response.json({jsonrpc:'2.0', id:1, result:{content:[{type:'text', text:JSON.stringify(data)}]}})
  const network = async (url, req) => {
    const path = new URL(url).pathname
    const params = req.body && JSON.parse(req.body).params
    calls.push(params || path)
    if (params?.name === 'profession_guide') {
      if (noGuide) return new Response(null, {status:503})
      const band = (band, recipe_id, item_id) => ({band, recipe_id, name:'Fixture ' + item_id, colour,
        materials_per_craft:[{item_id, count:99}]})
      return rpc({outcome:'ok', id:202, name:'工程学', plan_prices:{house:{key:'ignored-house'}},
        plan:[band('100–150', 11111, 730004), band('150–175', 710000, 730119), band('175–200', 22222, 730051)]})
    }
    const selected = path === '/recipe/710000.md' || path === '/recipe/22222.md'
    const spell = selected ? (path.includes('710000') ? 710119 : 710051) : Number(params?.arguments.id.split(':')[1])
    const recipe = spell === 710119 ? 710000 : spell === 710051 ? 22222 : spell + 10000
    const threshold = spell === 710119 ? 175 : 160
    const text = ['# Fixture', '| 专业 | [工程学](https://wuxianwow.com/profession/202) |',
      '| 配方 ID | ' + recipe + ' |', '| 法术 ID | ' + spell + ' |',
      noRange ? '' : '| 技能区间 | ' + threshold + ' 变黄 · 190 变绿 · 210 变灰 |',
      '## 产出', '- [Fixture](https://wuxianwow.com/item/' + (spell + 10000) + ')',
      '---', '来源：国服客户端 1.60.1.99999'].join('\n')
    if (selected) return new Response(text)
    return Response.json({jsonrpc:'2.0', id:1, result:{content:[{type:'text', text}]}})
  }
  const run = async (recipe = 'leveling 175', market) => {
    const cache = new WuxianRecipeCache(kv, network, () => time * 1000)
    const request = {...args, profession:'Engineering', recipe}
    const result = await withForeverRecipe(callTool, req => cache.resolve(req), 'craft_plan',
      request, state, time)
    if (market) return (await withPublicMarket(result, 'craft_plan', request, state, null, market, time * 1000)).structuredContent
    return result.structuredContent
  }
  return {run, calls, shared, c, advanceDay() {
    time += 86400
    c.recipes.Engineering.eventTime = time - 60
  }}
}

test('first estimate resolves the current guide band at the end of a 120-spell roster', async () => {
  const f = engineeringFixture()
  const {leveling, shoppingList} = await f.run()
  const step = leveling.steps[0]
  assert.equal(step?.recipeId, 710119)
  assert.deepEqual([step.from, step.to, step.color, step.colorSource], [150,175,'orange','forever_client_range'])
  assert.equal(leveling.status,'estimate')
  assert.ok(!leveling.partial && !leveling.needsFreshCapture)
  assert.equal(leveling.missingColors,111,'the other recipes are still unresolved alternatives')
  assert.equal(step.guideCheck.agrees, true)
  assert.equal(step.range.url, 'https://wuxianwow.com/recipe/710000')
  assert.equal(shoppingList.stockUsed[0].quantity,25)
  assert.deepEqual(f.calls[0], {name:'profession_guide', arguments:{profession:'工程学', section:'plan'}})
  assert.equal(f.calls[1], '/recipe/710000.md')
  assert.equal(f.calls[2].arguments.id, 'spell:710058', 'nearby material wins over list order')
  assert.ok(f.calls.length <= 10)
  assert.doesNotMatch(JSON.stringify([...f.shared]), /Local fixture|ignored-house|aaaaaaaa/)
  const count = f.calls.length
  await f.run()
  assert.equal(f.calls.length,count,'a new resolver shares the day and recipe cache')
  await f.run('leveling 200')
  assert.equal(f.calls[count], '/recipe/22222.md')
  assert.ok(!f.calls.includes('/recipe/11111.md'))
  f.advanceDay()
  await f.run()
  assert.equal(f.calls.filter(call => call.name === 'profession_guide').length,2)
  assert.equal(f.calls.filter(call => call === '/recipe/710000.md').length,1)
})

test('the guide checks colors but cannot supply them or change an observation', async () => {
  const f = engineeringFixture({noRange:true})
  const unavailable = await f.run()
  assert.equal(unavailable.leveling.status,'needs_capture')
  assert.deepEqual(unavailable.leveling.steps,[])
  assert.equal(unavailable.shoppingList.totalCopper,null)
  f.c.recipes.Engineering.data.colors = '?'.repeat(119) + 'y'
  const observed = (await f.run()).leveling
  const [step] = observed.steps
  assert.equal(step.color,'yellow')
  assert.equal(step.colorSource,'observed_in_game')
  assert.equal(step.guideCheck.agrees,false)
  assert.match(observed.guideWarning,/differs/)
  const mismatch = engineeringFixture({colour:'绿色'})
  mismatch.c.recipes.Engineering.data.colors = 't'.repeat(119) + '?'
  const client = (await mismatch.run()).leveling.steps[0]
  assert.equal(client.color,'orange')
  assert.equal(client.colorSource,'forever_client_range')
  assert.equal(client.guideCheck.agrees,false)
})

test('guide misses and unlearned route pages do not manufacture learned spells', async () => {
  const f = engineeringFixture()
  f.c.recipes.Engineering.data.recipes.pop()
  const first = await f.run()
  assert.notEqual(first.leveling.steps[0].recipeId,710119)
  assert.ok(first.leveling.partial)
  const offline = engineeringFixture({noGuide:true, region:'CN'})
  const fallback = await offline.run()
  assert.equal(fallback.leveling.steps[0]?.colorSource,'forever_client_range')
  assert.ok(fallback.leveling.partial && fallback.leveling.why)
  assert.equal(offline.calls.length,7)
  await offline.run()
  assert.equal(offline.calls.length,7)
})

test('CN reserves three auction requests after a successful guide and releases unused permits on a cache hit', async () => {
  const f = engineeringFixture({region:'CN'})
  f.c.sections.bags = stock(0)
  const limits = []
  for (let i = 0; i < 2; i++) {
    const result = await f.run('leveling 175', async request => {
      limits.push(request.requestLimit)
      return []
    })
    assert.equal(result.leveling.steps[0].recipeId,710119)
    assert.equal(f.calls.length,7)
  }
  assert.deepEqual(limits,[3,10])
})

// The character's captured skills decide what is learned. The guide is public and never adds a cost.
function unlearnedFixture({skills = [['First Aid', 129]], plan, reply, wait, kv = null} = {}) {
  const state = fixture()
  const c = state.live.characters[owner]
  if (skills) c.sections.skills.data.skills = skills.map(([name, skillLine]) => ({name, skillLine, rank: 20, max: 75, kind: 'profession'}))
  else delete c.sections.skills
  state.db = {items: {2320: {n: 'Coarse Thread', zn: '粗线'}}, names: {recipeAliases: {'测试绷带': 'Test Wrap'}}}
  state.snapshot.auctionItems.itemNamesZh = {2589: '亚麻布'}
  const calls = [], lines = {'裁缝': 197, '采矿': 186, '烹饪': 185}
  const row = (band, recipe_id, name, ids) => ({band, recipe_id, name, colour: '橙色', craft_count: 987, unit_price: 654321,
    materials_per_craft: ids.map(item_id => ({item_id, count: 99}))})
  const rows = plan ?? [row('45–80', 5002, '测试长袍', [2589, 2320]), row('1–45', 5001, '测试绷带', [2589]),
    row('80–300', 5003, '测试手套', [990001]), row('300–300', 5004, 'bad', [])]
  const cache = new WuxianRecipeCache(kv, async (url, req) => {
    const {name, arguments: params} = JSON.parse(req.body).params
    calls.push({name, ...params})
    if (reply) return reply()
    const data = {outcome: 'ok', id: lines[params.profession], name: params.profession, plan: rows}
    return Response.json({jsonrpc: '2.0', id: 1, result: {content: [{type: 'text', text: JSON.stringify(data)}]}})
  }, () => now * 1000)
  const run = async (profession, extra) => (await withForeverRecipe(callTool, req => cache.resolve(req, wait), 'craft_plan',
    {...args, profession, recipe: 'leveling 300', ...extra}, state, now)).structuredContent
  return {state, c, calls, run, row}
}

test('an unlearned profession gets the real steps and a public outline without a cost', async () => {
  const f = unlearnedFixture()
  const {leveling, shoppingList} = await f.run('tailoring')
  assert.equal(leveling.status, 'rank_unknown')
  assert.equal(leveling.notLearned, true)
  assert.equal(leveling.profession, 'Tailoring')
  assert.equal(leveling.skillsCapturedAt, new Date((now - 600) * 1000).toISOString())
  assert.match(leveling.why, /has not learned Tailoring/)
  assert.match(leveling.nextAction, /trainer.*open.*window once.*ask again/i)
  assert.doesNotMatch(leveling.nextAction, /unlearn/)
  assert.equal(shoppingList.totalCopper, null)
  assert.deepEqual(shoppingList.items, [])
  const {outline} = leveling
  assert.equal(outline.status, 'known')
  assert.equal(outline.url, 'https://wuxianwow.com/profession/197')
  assert.equal(outline.as_of, new Date(now * 1000).toISOString())
  assert.match(outline.note, /quantities and total cost are unknown until/)
  assert.deepEqual(outline.bands.map(b => [b.from, b.to, b.recipeId, b.name]),
    [[1, 45, 5001, 'Test Wrap'], [45, 80, 5002, '测试长袍'], [80, 300, 5003, '测试手套']])
  assert.deepEqual(outline.bands[1].materials.map(m => [m.item, m.name]), [[2589, 'Linen Cloth'], [2320, 'Coarse Thread']])
  assert.equal(outline.bands[2].materials[0].item, 990001)
  assert.doesNotMatch(JSON.stringify(outline), /987|654321|"count"|"quantity"|copper/i)
  assert.deepEqual(f.calls, [{name: 'profession_guide', profession: '裁缝', section: 'plan'}])
  const cn = (await f.run('裁缝', {lang: 'zh', recipe: '冲级 60'})).leveling
  assert.match(cn.why, /裁缝/)
  assert.deepEqual(cn.outline.bands.map(b => [b.from, b.to, b.name]), [[1, 45, '测试绷带'], [45, 60, '测试长袍']])
  assert.equal(cn.outline.bands[0].materials[0].name, '亚麻布')
  assert.equal(f.calls.length, 1, 'the second answer uses the cached guide')
})

test('a skill range such as 1-300 reads its end as the target', async () => {
  const f = unlearnedFixture({skills: [['First Aid', 129], ['Cooking', 185]]})
  for (const recipe of ['leveling 1-300', 'Leveling 1 - 300', 'levelling 1–300', 'leveling 1 to 300', '冲级 1-300', '冲级 1到300', '冲级1-300']) {
    const {leveling, shoppingList} = await f.run('Tailoring', {recipe})
    assert.deepEqual([leveling?.status, leveling?.target, leveling?.notLearned], ['rank_unknown', 300, true], recipe)
    assert.deepEqual(leveling.outline.bands.map(b => [b.from, b.to]), [[1, 45], [45, 80], [80, 300]])
    assert.equal(shoppingList.totalCopper, null)
  }
  // The captured rank, not the start of the range, is where a learned profession begins.
  const {leveling} = await f.run('Cooking', {recipe: 'leveling 1-150'})
  assert.deepEqual([leveling.from, leveling.target], [20, 150])
  for (const recipe of ['leveling 1-', 'leveling -300', 'leveling 1-300-400', 'leveling potion']) {
    assert.equal((await f.run('Tailoring', {recipe})).leveling, undefined, recipe)
  }
})

test('two learned primary professions block a third one but not a secondary skill', async () => {
  const f = unlearnedFixture({skills: [['Herbalism', 182], ['Alchemie', 171]]})
  assert.match((await f.run('Tailoring')).leveling.nextAction, /two primary professions.*Herbalism, Alchemy.*unlearn/i)
  assert.doesNotMatch((await f.run('Cooking')).leveling.nextAction, /unlearn/)
  // A localized name with a matching skill line is learned, not missing.
  assert.equal((await f.run('Alchemy')).leveling.notLearned, undefined)
})

test('missing skills, unreadable skills and unrecognised names are never reported as unlearned', async () => {
  for (const [skills, profession] of [[null, 'Tailoring'], [[], 'Tailoring'], [[['Kochkunst']], 'Cooking'],
    [undefined, 'Basket Weaving'], [undefined, 'constructor']]) {
    const f = unlearnedFixture({skills})
    const {leveling} = await f.run(profession)
    assert.equal(leveling.status, 'rank_unknown')
    assert.equal(leveling.notLearned, undefined)
    assert.equal(leveling.outline, undefined)
    assert.equal(/not a recognised profession/.test(leveling.why), skills === undefined)
    assert.equal(f.calls.length, 0)
  }
  // A window captured after the skill list proves the profession was just learned.
  const f = unlearnedFixture()
  f.c.recipes.Tailoring = {...capture({count: 0, recipes: []}), eventTime: now - 60}
  assert.equal((await f.run('Tailoring')).leveling.notLearned, undefined)
})

test('a learned profession without a captured recipe list still gets the outline from its rank', async () => {
  const f = unlearnedFixture({skills: [['Tailoring', 197], ['Mining', 186]]})
  delete f.c.recipes
  for (const recipes of [undefined, {Tailoring: {...capture({profession: 'Tailoring', rank: 20, max: 75, count: 0, recipes: []}), eventTime: now - 60}}]) {
    f.c.recipes = recipes
    const {leveling, shoppingList} = await f.run('Tailoring')
    assert.deepEqual([leveling.status, leveling.from, leveling.notLearned], ['needs_capture', 20, undefined])
    assert.equal(leveling.nextAction, 'Open the Tailoring window in game once, wait for the recipe list, then ask again.')
    assert.equal(leveling.outline.status, 'known')
    assert.deepEqual(leveling.outline.bands.map(b => [b.from, b.to]), [[1, 45], [45, 80], [80, 300]])
    assert.match(leveling.outline.note, /until the profession window is captured/)
    assert.doesNotMatch(JSON.stringify(leveling.outline), /987|654321|"count"|"quantity"|copper/i)
    assert.equal(shoppingList.totalCopper, null)
  }
  delete f.c.recipes // The newer window read would still date rank 20.
  f.c.sections.skills.data.skills[0].rank = 60
  assert.deepEqual((await f.run('Tailoring')).leveling.outline.bands.map(b => b.from), [45, 80])
  assert.match((await f.run('Mining')).leveling.nextAction, /^Open Smelting in game once/)
})

test('gathering skills have no window or crafting outline, and mining opens Smelting', async () => {
  const f = unlearnedFixture()
  for (const profession of ['Fishing', 'Herbalism', 'Skinning', '钓鱼']) {
    const {leveling} = await f.run(profession)
    assert.equal(leveling.notLearned, true)
    assert.match(leveling.nextAction, /trainer.*no recipe window/i)
    assert.equal(leveling.outline.status, 'not_applicable')
  }
  assert.equal(f.calls.length, 0)
  const {leveling} = await f.run('Mining')
  assert.match(leveling.nextAction, /open Smelting once/i)
  assert.equal(leveling.outline.status, 'known')
})

test('a learned gathering skill is never told to open a profession window', async () => {
  const f = unlearnedFixture({skills: [['Fishing', 356], ['Herbalism', 182], ['Skinning', 393], ['Lockpicking', 633]]})
  delete f.c.recipes
  const skills = f.c.sections.skills.data.skills
  for (const [profession, how] of [['Fishing', /fishing/i], ['钓鱼', /fishing/i], ['Herbalism', /herbs/i], ['Skinning', /skinning/i], ['Lockpicking', /locks/i]]) {
    const {leveling, shoppingList} = await f.run(profession)
    assert.deepEqual([leveling.status, leveling.from, leveling.max, leveling.needsFreshCapture], ['not_applicable', 20, 75, undefined], profession)
    assert.equal(leveling.rank_as_of, new Date((now - 600) * 1000).toISOString())
    assert.match(leveling.nextAction, how)
    assert.doesNotMatch(JSON.stringify(leveling), /\bopen\b/i)
    assert.equal(leveling.outline.status, 'not_applicable')
    assert.equal(shoppingList.totalCopper, null)
  }
  skills[1].rank = 75
  assert.match((await f.run('Herbalism')).leveling.nextAction, /trainer.*75/i)
  skills[1].rank = 300
  assert.equal((await f.run('Herbalism')).leveling.status, 'at_cap')
  // Without any skill list the rank is unknown, but there is still no window to open.
  delete f.c.sections.skills
  const {leveling} = await f.run('Fishing')
  assert.equal(leveling.status, 'rank_unknown')
  assert.doesNotMatch(leveling.nextAction, /\bopen\b/i)
  assert.equal(f.calls.length, 0)
})

test('an unavailable guide says whether the shared limit, the site or one request stopped it', async () => {
  const store = rows => {
    const map = new Map(rows)
    return {get: key => map.get(key), put: (key, value) => map.set(key, value), delete: key => map.delete(key), list: () => map}
  }
  const day = Math.floor((now * 1000 + 8 * 3600_000) / 86400_000)
  const spent = unlearnedFixture({kv: store([['budget', {day, count: 300}]])})
  const {outline} = (await spent.run('Tailoring')).leveling
  const reserved = unlearnedFixture({kv: store([['budget', {day, count: 288}]])})
  assert.equal((await reserved.run('Tailoring')).leveling.outline.status, 'known')
  assert.equal(outline.reason, 'daily_limit')
  assert.equal(outline.retryAt, '2026-12-20T16:00:00.000Z') // Midnight in Beijing.
  assert.equal(spent.calls.length, 0)
  const limited = unlearnedFixture({kv: store([]), reply: () => new Response(null, {status: 429})})
  const wait = (await limited.run('Tailoring')).leveling.outline
  assert.equal(wait.reason, 'rate_limited')
  assert.equal(wait.retryAt, '2026-12-20T12:15:00.000Z')
  const failed = unlearnedFixture({kv: store([]), reply: () => new Response(null, {status: 503})})
  assert.equal((await failed.run('Tailoring')).leveling.outline.reason, 'request_failed')
})

test('a failed, slow, empty or incomplete guide keeps the answer and says what is missing', async () => {
  const failed = unlearnedFixture({reply: () => new Response(null, {status: 503})})
  const slow = unlearnedFixture({reply: () => new Promise(() => {}), wait: () => {}})
  for (const [f, status] of [[failed, 'unavailable'], [unlearnedFixture({plan: []}), 'unavailable'], [slow, 'pending']]) {
    const {leveling, shoppingList} = await f.run('Tailoring')
    assert.equal(leveling.notLearned, true)
    assert.match(leveling.nextAction, /trainer/)
    assert.equal(leveling.outline.status, status)
    assert.ok(leveling.outline.why)
    assert.equal(leveling.outline.bands, undefined)
    assert.equal(shoppingList.totalCopper, null)
    assert.equal(f.calls.length, 1)
  }
  const {row} = failed
  const gap = unlearnedFixture({plan: [row('1–40', 5001, '测试绷带', [2589]), row('60–300', 5003, '测试手套', [2589])]})
  assert.equal((await gap.run('Tailoring')).leveling.outline.status, 'partial')
  const long = unlearnedFixture({plan: Array.from({length: 299}, (_, i) =>
    row((i + 1) + '–' + (i + 2), 6000 + i, '测'.repeat(110), Array.from({length: 12}, (_, n) => 990001 + n)))})
  const result = await long.run('Tailoring')
  assert.equal(result.leveling.outline.status, 'partial')
  assert.ok(result.leveling.outline.bands.length > 5)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 24 * 1024)
  assert.equal(callTool('craft_plan', {...args, profession: 'Tailoring'}, failed.state, now)
    .structuredContent.leveling.outline.status, 'unavailable')
})
