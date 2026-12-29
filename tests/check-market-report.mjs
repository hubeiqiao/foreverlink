import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {dispatchMcp} from '../server/worker.mjs'
import {liveQuery} from '../server/live-tools.mjs'
import {referenceLookup} from '../server/reference-prices.mjs'
import {sellQuery} from '../server/sell-recommendations.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {cachedMarketNews, clearMarketNewsCache, refreshNews} from '../server/forever-news.mjs'
import {withForeverRecipe} from '../server/forever-recipe-result.mjs'
import {assertTraceable, expandResult} from './provenance.mjs'

const DAY = 86400, now = Date.parse('2026-12-19T12:00:00Z') / 1000
const stamp = seconds => new Date(seconds * 1000).toISOString()
const day = ago => stamp(now - ago * DAY).slice(0, 10)
const capture = data => ({source: 'fixture', eventTime: now - 100, data})
const flask = 13510, herb = 8846, oil = 13423, elixir = 91001, vial = 91002
const names = {[flask]: 'Flask of the Titans', [herb]: 'Gromsblood', [oil]: 'Stonescale Oil',
  [elixir]: 'Fixture Elixir', [vial]: 'Fixture Vial'}
const lot = (id, p, n = 200) => [id, p, n, n, p, [[p, n]]]
const recipe = (item, mats) => ({item, name: names[item] ?? 'Fixture ' + item, id: item + 10000, mats, min: 1, max: 1})
const find = (rows, item, reason) => rows.find(r => r.item === item && (!reason || r.reason === reason))
const series = values => values.map((marketValue, i) => ({day: day(values.length - 1 - i), marketValue, soldPerDay: 3}))
// A vendor sell price the player's own game showed, the only kind a recommendation may rest on.
const sellsAt = (f, item, vendor) => (f.sections.prices ??= capture({prices: []})).data.prices.push({id: item, vendor})
function fixture(region = 'US') {
  const recipes = [recipe(flask, [[herb, 20], [oil, 6], [vial, 1]]), recipe(elixir, [[herb, 2]])]
  const items = [lot(flask, 6000), lot(herb, 10), lot(oil, 20), lot(elixir, 4000)]
  const vendor = {[flask]: [10, null, 0], [elixir]: [0, null, 0], [herb]: [1, null, 0], [vial]: [0, 30, 0]}
  const sections = {ahScan: capture({market: 'faction', at: now - 120, items}),
    bags: capture({items: [[herb, 8]]}), bank: capture({items: []}), auctionResults: capture({items: []})}
  const live = {currentCharacter: 'sample', characters: {sample: {sections, recipes: {Alchemy: capture({recipes})}}},
    priceHistory: {sample: {faction: {}, neutral: {}}}}
  const snapshot = {region, characters: [{id: 'sample', faction: 'Alliance', context: {}}],
    auctionItems: {vendor, itemNames: {...names}}}
  const prices = {[flask]: [6000, 5000, 5000, 0.2, 3], [elixir]: [4000, 4500, 4000, 0.1, 4], [herb]: [10, 15, 10, 0.4, 1]}
  const referencePrices = {region, doc: {region, updatedAt: stamp(now - 100), items: prices}}
  const history = new Map([[flask, series([900, 900, 900, 200, 200, 600, 600, 600, 600, 600])],
    [herb, series([20, 20, 20, 10, 10, 10, 10, 10, 10, 10])], [oil, series(Array(10).fill(20))],
    [elixir, series([100, 100, 100, 10, 10, 10, 100, 100, 100, 100])]])
  const reads = []
  referencePrices.load = async (key, ids) => {
    reads.push({key, ids})
    return Object.fromEntries(ids.flatMap(id => {
      const rows = history.get(id)
      if (!rows?.length) return []
      const first = Date.parse(rows[0].day) / 86400_000
      return [[id, JSON.stringify([first, ...rows.flatMap(r => [r.marketValue, r.soldPerDay])])]]
    }))
  }
  const base = (lang = 'zh', db = null) => liveQuery(snapshot, live, 'craft_plan', {lang}, now, db, referenceLookup(referencePrices, now)).sellRecommendations
  const report = async ({lang, db, ...options} = {}) => sellQuery(base(lang, db)).rank([], now * 1000, {referencePrices, ...options})
  const state = (news, db = null) => assembleState(snapshot, live, db, {news, referencePrices: region === 'CN' ? null : referencePrices})
  const wire = async (markets = [], news, args = {}, db = null) => {
    const input = state(news,db), result = callTool('craft_plan', args, input, now)
    let calls = 0
    const enriched = await withPublicMarket(result, 'craft_plan', args, input, null, async () => {
      calls++
      return markets
    }, now * 1000)
    assert.equal(calls, 1)
    assert.ok(Buffer.byteLength(JSON.stringify(enriched)) + 4096 <= 48 * 1024,
      'oversized ' + Buffer.byteLength(JSON.stringify(enriched)) + ' bytes, ' + enriched.structuredContent.plans?.length + ' plans')
    assert.deepEqual(JSON.parse(enriched.content[0].text), enriched.structuredContent)
    assertTraceable(enriched.structuredContent, 'craft')
    return expandResult(enriched).structuredContent
  }
  return {sections, items, prices, recipes, snapshot, live, referencePrices, history, reads, base, report, state, wire}
}

test('a staff reply on the seed topic cannot refresh the untouched first post', async () => {
  const f = fixture()
  const url = 'https://us.forums.blizzard.com/en/wow/t/2403040/1'
  const refresh = (state,number,hour) => refreshNews({region:'US',state,now:(now+3600*hour)*1000,save:()=>{},
    fetcher:async path => {
      if (path.endsWith('/robots.txt')) return new Response('')
      if (!path.endsWith('/t/2403040.json')) return Response.json({})
      const cooked = number===77 ? '<p>Unrelated staff reply</p>' :
        '<h2>December 11, 2026</h2><h3>Alchemy</h3><ul><li>Flask of the Titans now requires 20 Gromsblood (was 30) and 6 Stonescale Oil (was 10).</li></ul>'
      return Response.json({id:2403040,title:'WoW: Forever Hotfixes',post_stream:{posts:[
        {id:number,staff:true,post_number:number,created_at:stamp(now-DAY),cooked}]}})
    }})
  const reply = await refresh({},77,0)
  assert.ok(reply.checkedAt && reply.market.length===3 && reply.market.every(c=>c.url===url))
  const basis = async news => (await f.wire([],news)).sellRecommendations.changesBasis
  assert.equal(await basis(reply),'bundled_official_notes')
  assert.equal(await basis({...reply,marketCheckedAt:{2403040:now*1000}}),'bundled_official_notes')
  const original = await refresh(reply,1,1)
  assert.equal(original.marketCheckedAt[url],(now+3600)*1000)
  assert.equal(await basis(original),'cached_official_notes')
  const later = await refresh(original,77,2)
  assert.equal(later.marketCheckedAt[url],original.marketCheckedAt[url])
  assert.equal(await basis(later),'cached_official_notes')
})

test('nit an unrelated successful topic cannot promote bundled notes after a hotfix 503', async () => {
  const f = fixture()
  const refresh = (state, time, fail) => refreshNews({region:'US',state,now:time,save:()=>{},
    fetcher:async url => {
      if (url.endsWith('/robots.txt')) return new Response('')
      if (url.includes('/search.json')) return Response.json({topics:[{id:9001,title:'WoW: Forever Updates'}]})
      const id = Number(url.match(/\/t\/(\d+)\.json$/)?.[1])
      if (!id) return Response.json({})
      if (id === 2403040 && fail) return new Response(null,{status:503})
      const cooked = id === 9001 ? '<p>Unrelated raid notes</p>' :
        '<h2>December 11, 2026</h2><h3>Alchemy</h3><ul><li>Flask of the Titans now requires 15 Gromsblood (was 30).</li></ul>'
      return Response.json({id,title:'WoW: Forever Hotfixes',post_stream:{posts:[
        {id,staff:true,post_number:1,created_at:stamp(now-DAY),cooked}]}})
    }})
  const failed = await refresh({},now*1000,true)
  assert.ok(failed.checkedAt && failed.market.length === 3)
  const before = await f.report({news:failed})
  assert.equal(before.changesBasis,'bundled_official_notes')
  assert.equal(find(before.impactChains,flask).inputs[0].new,20)
  const recovered = await refresh(failed,(now+3600)*1000,false)
  const after = await f.report({news:recovered})
  assert.equal(after.changesBasis,'cached_official_notes')
  assert.equal(find(after.impactChains,flask).inputs[0].new,15)
  const retry = await refresh(recovered,(now+7200)*1000,true)
  assert.equal((await f.report({news:retry})).changesBasis,'cached_official_notes')
})

test('only five positive net days in the last week qualify, using one item-scoped history read', async () => {
  const f = fixture()
  const r = await f.report()
  assert.equal(f.reads.length, 1)
  assert.ok(f.reads[0].ids.includes(oil) && f.reads[0].ids.includes(flask) && f.reads[0].ids.length <= 64)
  const pick = find(r.stable, flask)
  assert.equal(pick.basis, '7d')
  assert.equal(pick.positiveDays, 5)
  assert.equal(pick.turnover, 'region_sold_per_day')
  assert.equal(find(r.stable, elixir), undefined, 'older profitable days must not rescue four of seven')
  f.history.set(flask, series([200, 200, 370, 600, 600, 600, 600])) // 370 - 18 cut - 6 deposit < 350
  assert.equal(find((await f.report()).stable, flask), undefined)
  f.history.set(flask, series([200, 200, 600, 600, 600, 600, 600]))
  f.history.get(oil).splice(-1)
  assert.equal(find((await f.report()).stable, flask), undefined, 'missing ingredient day cannot be backfilled')
  f.history.get(oil).push(...series([20]))
  f.prices[flask][4] = 0
  assert.equal(find((await f.report()).stable, flask), undefined)
  f.sections.auctionResults.data.items.push({item: flask, house: 'faction', quantity: 10, at: now - 8 * DAY, status: 'sold'})
  assert.equal(find((await f.report()).stable, flask), undefined)
  Object.assign(f.sections.auctionResults.data.items[0], {seenListedAt: now - 2 * DAY, at: now - DAY})
  assert.equal(find((await f.report()).items, flask).liquidity.salesBasis, 'own_sales')
  f.sections.auctionResults.data.items.push({...f.sections.auctionResults.data.items[0], at: now - DAY / 2})
  assert.equal(find((await f.report()).stable, flask).turnover, 'own_sales')
})

test('cold archive uses an explicit current vs historical screen, never replaces local prices or invents sales', async () => {
  const f = fixture()
  for (const mode of [undefined, async () => ({}), async () => { throw Error('archive unavailable') }]) {
    f.referencePrices.load = mode
    const r = await f.report()
    assert.equal(find(r.stable, flask).basis, 'current_vs_60d')
    assert.equal(find(r.items, flask).liquidity.salesPerDay, null)
    assert.equal(find(r.items, flask).unitCostCopper, 350)
    assert.ok(find(r.stable, flask).signals.some(s => s.reason === 'above_60d'))
  }
  f.prices[flask][1] = null
  assert.equal(find((await f.report()).stable, flask), undefined)
  f.sections.ahScan.data.at = now - DAY
  const stale = await f.report()
  assert.ok(find(stale.risks, elixir, 'stale_scan'))
  assert.equal(find(stale.stable, elixir), undefined)
})

test('Dec 11 reprices the entire recipe once and separates per-craft demand, expected spillovers and observations', async () => {
  const f = fixture()
  const r = await f.report()
  const cut = r.impactChains.find(c => c.kind === 'reagent_quantity')
  assert.equal(cut.date, '2026-12-11')
  assert.match(cut.url, /^https:\/\/us\.forums\.blizzard\.com\//)
  assert.equal(cut.src, 'blizzard-forums')
  assert.equal(cut.as_of, cut.date)
  assert.equal(cut.item, flask)
  assert.equal(cut.expectedPrice, 'down')
  assert.deepEqual([cut.cost.oldCopper, cut.cost.newCopper, cut.cost.changePercent], [530, 350, -33.96])
  assert.ok(cut.cost.src && cut.cost.as_of)
  const grom = find(cut.inputs, herb)
  assert.deepEqual([grom.old, grom.new, grom.demandPercent, grom.expectedDemand], [30, 20, -33.33, 'down'])
  assert.equal(find(grom.otherRecipes, elixir).expectedCost, 'down')
  assert.equal(grom.observed.direction, 'down')
  assert.equal(cut.observed.direction, 'down')
  assert.equal(cut.observed.src, 'TradeSkillMaster')
  const supply = r.impactChains.find(c => c.kind === 'supply' && c.item === herb)
  assert.deepEqual([supply.date, supply.expectedSupply, supply.perNodePercent, supply.expectedPrice],
    ['2026-12-17', 'up', 100, 'down'])
  assert.equal(supply.observed.direction, 'flat')
  assert.ok(find(r.risks, herb).signals.some(s => s.reason === 'official_change'))
  assert.ok(find(r.stable, flask).signals.some(s => s.reason === 'official_change'))
  assert.ok(find(r.opportunities, elixir).signals.some(s => s.reason === 'expected_input_drop'))
  assert.ok(r.researchHints.some(q => q.includes('Gromsblood') && q.includes('无限')))
  f.items.splice(2, 1)
  f.history.clear()
  const missing = (await f.report()).impactChains.find(c => c.item === flask)
  assert.equal(missing.cost, null)
  assert.equal(missing.observed, 'not yet measurable')
})

test('directional breaks and recent input declines have their own evidence', async () => {
  const f = fixture()
  f.history.set(elixir, series([40, 40, 40, 40, 40, 40, 40, 100, 100, 100]))
  f.history.set(herb, series([20, 20, 20, 20, 20, 20, 20, 10, 10, 10]))
  for (const id of [elixir, herb]) for (const row of f.history.get(id).slice(-3)) row.soldPerDay = 6
  const r = await f.report({news: {market: []}})
  const pick = find([...r.stable, ...r.opportunities], elixir)
  assert.ok(pick.signals.some(s => s.reason === 'upward_break'))
  assert.ok(pick.signals.some(s => s.reason === 'input_price_drop'))
  assert.ok(find(r.risks, herb, 'downward_break'))
  assert.deepEqual(r.impactChains, [])
})

test('holdings alone, including open auctions, match the cache by region and date even with no quotes', async () => {
  const f = fixture('EU')
  f.recipes.length = f.items.length = 0
  f.sections.bank.data.items.push([oil, 2])
  f.sections.auctions = capture({houses: {faction: {at: now - 80, items: [{item: elixir, quantity: 1}]}}})
  const market = [herb, oil, elixir, flask].map(item => ({region: 'EU', item: names[item], raw: 'Fixture change',
    section: 'Professions', kind: 'duration', date: day(2), old: 10, new: 20, ratio: 2, url: 'https://eu.forums.blizzard.com/fixture'}))
  market.push({...market[0], date: day(31)}, {...market[0], region: 'US'})
  const r = (await f.wire([], {market})).sellRecommendations
  assert.deepEqual(r.impactChains.map(c => c.item).sort(), [herb, oil, elixir].sort())
  assert.ok(r.impactChains.every(c => c.date === day(2) && c.url.includes('eu.forums')))
})

test('CN reuses the existing Wuxian listing medians and offers NGA searches without treating listings as sales', async () => {
  const f = fixture('CN')
  const observedAt = (now - 1200) * 1000
  const listingTrend = {source: 'Wuxian fixture', as_of: stamp(now - 1200), change7d: 12}
  const current = {[elixir]: {median: 100, quantity: 25, observedAt, fetchedAt: observedAt,
    snapshot: {day: day(0)}, listingTrend}}
  const data = await f.wire([{house: 'faction', label: 'fixture', link: 'https://wuxianwow.com/ah',
    observedAt, fetchedAt: observedAt, snapshot: {day: day(0)}, current}])
  const r = data.sellRecommendations
  assert.equal(find(r.opportunities, elixir), undefined)
  assert.equal(find(r.risks, elixir).signals.find(s => s.reason === 'listing_median_up').changePercent, 12)
  assert.equal(r.stable.length, 0)
  assert.ok(find(r.risks, elixir, 'thin_turnover'))
  assert.ok(r.researchHints.some(q => /NGA/.test(q)))
  assert.ok(!JSON.stringify(r).includes('TradeSkillMaster'))
  assert.deepEqual(r.impactChains, [])
})

test('public rerank retains bounded report and first plan, and unrelated reads never request report history', async () => {
  const f = fixture()
  const current = {[flask]: [6000, 6000, 6000, 200, 10, 3, false]}
  const at = (now - 60) * 1000
  const market = {house: 'faction', region: 'us', label: 'fixture', selection: 'detected', mapping: 'reported', observedAt: at, fetchedAt: at, current,
    history: {[flask]: {hourly: [at - 3600000, at].map(t => [t, ...current[flask]])}}}
  f.prices[flask][4] = 0
  for (let i = 0; i < 75; i++) f.recipes.push(recipe(92000 + i, [[herb, 2]]))
  const data = await f.wire([market])
  assert.equal(find(data.sellRecommendations.stable, flask).turnover, 'public_removals')
  assert.ok(data.sellRecommendations.impactChains.length && data.page.nextOffset === data.plans.length && data.plans.length)
  assert.ok(data.publicMarket.houses.length)
  // History now consumes the notes. A correction may change its events only.
  const history = news => expandResult(callTool('price_history', {item: String(herb)}, f.state(news), now)).structuredContent
  const seeded = history(null), corrected = history({market: []})
  assert.ok(seeded.marketEvents.length)
  assert.deepEqual(corrected.marketEvents, [])
  assert.deepEqual(seeded.series, corrected.series)
  assert.equal(seeded.sellRecommendations, undefined)
  assert.equal(corrected.sellRecommendations, undefined)
  for (const [name, args] of [['my_auctions', {}], ['craft_plan', {item: flask}]]) {
    const before = callTool(name, args, f.state(null), now)
    assert.deepEqual(before, callTool(name, args, f.state({market: []}), now))
    assert.equal(before.structuredContent.sellRecommendations, undefined)
  }
})

test('saved house lows can prove a week, but three losses disprove stability even in a partial archive', async () => {
  const f = fixture()
  const saved = f.live.priceHistory.sample.faction
  const lows = p => Array.from({length: 7}, (_, i) => [Math.floor(now / DAY) - i, p, p, 200 + i * 100])
  saved[flask] = lows(500)
  saved[herb] = lows(10)
  saved[oil] = lows(20)
  const data = await f.wire()
  assert.equal(find(data.sellRecommendations.stable, flask).positiveDays, 7)
  f.live.priceHistory.sample.faction = {}
  f.history.set(flask, series([100, 100, 100, 600]))
  assert.equal(find((await f.report()).stable, flask), undefined)
})

test('a long feed for unpriced holdings trims whole chains and never overflows either wire copy', async () => {
  const f = fixture()
  f.items.length = f.recipes.length = 0
  const market = []
  for (let i = 0; i < 150; i++) {
    const id = 95000 + i, item = 'Sample ' + i + ' 魔法药水'.repeat(6)
    f.snapshot.auctionItems.itemNames[id] = item
    f.sections.bags.data.items.push([id, 1])
    market.push({region: 'US', item, raw: 'Test ' + i, section: 'Alchemy', kind: 'duration', old: 10, new: 20,
      date: day(1), url: 'https://us.forums.blizzard.com/en/wow/t/fixture/' + i})
  }
  const report = (await f.wire([], {market})).sellRecommendations
  assert.equal(report.impactChains.length, 5)
  assert.equal(report.researchTruncated, undefined)
  assert.ok(report.impactChains.length > 0 && report.impactChains.every(c => c.url && c.observed))
})

const change = (item, reagent, old, next, ago = 2) => ({
  region:'US', section:'Alchemy', date:day(ago), url:'https://us.forums.blizzard.com/fixture/'+ago,
  raw:'Synthetic change', kind:'reagent_quantity', item:names[item], reagent:names[reagent], old, new:next,
})

test('B2 cached changes govern the entire craft response, shopping cart, counts and exact cost', () =>
  checkChangedIntermediate(tradingFixture()))

for (const source of ['catalog','saved spell']) for (const lang of ['en','zh']) {
  test('localized B2 validates the intermediate through the '+source+' in '+lang, async () => {
    const f = tradingFixture()
    const x = f.recipes[1]
    delete f.snapshot.auctionItems.itemNames[elixir]
    x.name = '测试药剂'
    f.snapshot.auctionItems.itemNamesZh = {[elixir]:x.name}
    const db = source==='catalog' ? {names:{recipes:{[x.id]:names[elixir]}}} : null
    if (!db) f.snapshot.characters[0].savedRecipes = {professions:{Alchemy:{name:'Alchemy',observedAt:now-DAY,
      recipes:[{spell:x.id,item:elixir,name:names[elixir],nameZh:x.name,min:1,max:1,mats:[[herb,2]]}]}}}
    await checkChangedIntermediate(f,lang,db)
  })
}

async function checkChangedIntermediate(f, lang = 'en', db = null) {
  f.recipes[0].mats = [[elixir,3],[vial,5]]
  f.items[0] = lot(flask,2600,10)
  f.items[1] = lot(herb,100)
  f.items[3] = lot(elixir,1000)
  f.sections.auctionResults.data.items.push({item:flask,house:'faction',quantity:3,seenListedAt:now-DAY,at:now-DAY/2,status:'sold'})
  const news = {market:[change(elixir,herb,2,10)]}
  let requests = 0
  const read = async args => {
    const result = await withForeverRecipe(callTool,async () => { requests++ },'craft_plan',{lang,...args},f.state(news,db),now)
    assert.equal(requests,0,'a captured recipe must not fall through to the network')
    assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent)
    return expandResult(result).structuredContent
  }
  const checkCost = p => {
    assert.equal(p.reagentCostCopper,3150)
    assert.equal(p.missingReagentCostCopper,3150)
    assert.equal(p.shoppingList.totalCopper,3150)
    assert.deepEqual(p.shoppingList.items.map(r=>[r.item,r.quantity,r.totalCopper]).sort(),[[elixir,3,3000],[vial,5,150]])
    assert.ok(!p.decisions.some(d=>d.item===elixir && d.chosen==='craft'))
    assert.ok(!p.craftSteps?.some(d=>d.item===elixir))
  }
  for (const out of [await f.wire([],news,{lang},db), await read({})]) {
    const report = out.sellRecommendations
    assert.ok(!find([...report.stable,...report.opportunities],flask),'unsafe intermediate inflated a pick')
    assert.ok(find(report.risks,elixir,'recipe_changed'))
    const chain = find(report.impactChains,elixir)
    assert.deepEqual([chain.cost.oldCopper,chain.cost.newCopper],[200,1000])
    const row = find(out.sellRecommendations.items,flask)
    assert.deepEqual([row.unitCostCopper,row.profitPerDayCopper,row.action],[3150,-666.4,'avoid'])
    const p = out.plans.find(p=>p.product.item===flask)
    checkCost(p)
    assert.deepEqual([p.copper.allReagentsCost,p.copper.bestProfitBuyingAll,p.profitPerDayCopper],[3150,-680,-666])
    assert.ok(!p.verdict?.startsWith('buy_craft'))
    const stale = out.plans.find(p=>p.product.item===elixir)
    assert.equal(stale.reagentCostCopper,null)
    assert.ok(stale.warnings.some(w=>w.code==='recipe_changed' && w.as_of===day(2)))
    assert.ok(!stale.copper && !stale.shoppingList.items.length && !stale.craftSteps.length)
    assert.deepEqual([out.counts.recipes,out.counts.priced,out.counts.profitableBuyingAll,out.counts.vendorFlips],[2,1,0,0])
  }
  checkCost((await read({recipe:names[flask]})).plans[0])
  const cost = item => read({focus:'cost',item})
  const exact = await cost(flask)
  checkCost(exact)
  assert.ok(exact.warnings.includes('intermediate_recipe_changed'))
  assert.deepEqual(exact.excludedRecipes.map(r=>[r.item,r.as_of]),[[elixir,day(2)]])
  const stale = await cost(elixir)
  assert.equal((await cost(names[elixir])).reagentCostCopper,null)
  assert.equal(stale.status,'partial')
  assert.ok(stale.warnings.includes('recipe_changed'))
  assert.equal(stale.reagentCostCopper,null)
  assert.equal(stale.shoppingList.totalCopper,null)
  assert.ok(!stale.shoppingList.items.length && !stale.decisions.length)
  f.items.pop()
  const missing = await read({})
  assert.equal(missing.counts.priced,0)
  for (const p of [missing.plans.find(p=>p.product.item===flask),await cost(flask)]) {
    assert.equal(p.reagentCostCopper,null)
    assert.equal(p.shoppingList.totalCopper,null)
    assert.equal(p.shoppingList.unpriced[0].item,elixir)
    assert.ok(!p.copper && !p.verdict?.startsWith('buy_craft'))
  }
  f.recipes[1].mats = [[herb,10]]
  const restored = await cost(flask)
  assert.equal(restored.reagentCostCopper,3150,'recapture restores crafting the intermediate')
  assert.equal(restored.shoppingList.totalCopper,2350)
  assert.ok(!restored.warnings.includes('intermediate_recipe_changed'))
  assert.equal(f.reads.length,1,'only the unfiltered enriched report reads history')
}

test('market memo retries a cold failure before giving another vendor buy recommendation', async () => {
  clearMarketNewsCache()
  const f = tradingFixture(), start = now*1000
  f.recipes.shift()
  f.recipes[0].mats = [[herb,20]]
  f.items[1] = lot(herb,100)
  sellsAt(f,elixir,3000)
  const news = {market:[change(elixir,herb,20,40)]}
  let calls = 0
  const read = async ms => {
    const notes = await cachedMarketNews('US',async () => {
      if (++calls === 1) throw Error('registry unavailable')
      return JSON.stringify(news)
    },start+ms)
    return callTool('vendor_flips',{},f.state(notes),now).structuredContent.craftAndVendor
  }
  const [estimate] = await read(0)
  assert.deepEqual([estimate.profitPerCraft,estimate.recommendBuy,estimate.warnings.map(w=>w.code)],
    [1000,false,['recipe_unverified']])
  await read(999)
  assert.equal(calls,1)
  assert.deepEqual(await read(1000),[])
  assert.equal(calls,2)
})

test('unavailable notes keep market estimates visible without endorsing a craft purchase', async () => {
  clearMarketNewsCache()
  const f = fixture(), start = now*1000
  sellsAt(f,oil,40)
  f.sections.player = capture({money: 100000})
  const missing = await cachedMarketNews('US',async () => '{invalid',start)
  const empty = await cachedMarketNews('US',async () => ({market:[]}),start+1000)
  for (const lang of ['en','zh']) {
    const report = (await f.wire([],missing,{lang})).sellRecommendations
    assert.equal(report.changesBasis,'unavailable')
    const pick = find(report.stable,flask)
    assert.ok(pick.profitPerDayCopper>0)
    assert.equal(pick.recommendBuy,false)
    assert.match(pick.verdict,lang==='en' ? /verify.*recipe/i : /核对配方/)
    const checked = (await f.wire([],empty,{lang})).sellRecommendations
    assert.equal(checked.changesBasis,'cached_official_notes')
    assert.match(find(checked.stable,flask).verdict,lang==='en' ? /comparison only/i : /仅供比较/)
    const flips = callTool('vendor_flips',{lang},f.state(missing),now).structuredContent
    assert.equal(find(flips.buyAndVendor.items,oil).recommendBuy,true,'direct vendor trades use no recipe')
  }
})

test('market memo retains warm corrections on unavailable reads but accepts an explicit empty market', async () => {
  clearMarketNewsCache()
  const start = now*1000, ttl = 300000
  const news = {market:[change(elixir,herb,20,40)],marketCheckedAt:{fixture:start}}
  const read = (n,value) => cachedMarketNews('EU',async () => value,start+n*ttl)
  assert.deepEqual(await read(0,news),news)
  for (const [i,unavailable] of ['invalid','{"market":'].entries()) {
    assert.deepEqual(await read(i+1,unavailable),{...news,marketUnavailable:true})
  }
  assert.deepEqual((await read(3,{market:[]})).market,[])
})

test('market memo bounds stalled reads and ignores completions superseded by a newer correction', async t => {
  clearMarketNewsCache()
  t.mock.timers.enable({apis:['setTimeout']})
  const start = now*1000, fresh = {market:[change(elixir,herb,20,40)]}
  let release, result, background
  const stalled = cachedMarketNews('US',() => new Promise(resolve => { release = resolve }),start,
    job => { background = 'waiting'; job.then(() => { background = 'finished' }) })
  stalled.then(value => { result = value })
  await Promise.resolve()
  assert.equal(cachedMarketNews('US',() => fresh,start+1),stalled)
  t.mock.timers.tick(2000)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(result,{marketUnavailable:true},'the original caller must also finish')
  assert.equal(background,'waiting')
  assert.equal(await cachedMarketNews('US',() => assert.fail('duplicate read during grace period'),start+2000),result)
  t.mock.timers.tick(1000)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(background,'finished','a stalled registry must not hold the worker open indefinitely')
  const next = await cachedMarketNews('US',() => fresh,start+3000)
  assert.deepEqual(next.market,fresh.market)
  release({market:[]})
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(await cachedMarketNews('US',() => null,start+3001),next)
})

function crowdedFlips(count, ingredients) {
  const f = fixture()
  f.recipes.length = f.items.length = 0
  const mats = Array.from({length:ingredients},(_,i) => [95000+i,1])
  for (const [item] of mats) {
    f.snapshot.auctionItems.itemNames[item] = 'Fixture herb ' + item
    f.items.push(lot(item,100))
  }
  for (let i=0;i<count;i++) {
    const item = 96000+i, row = recipe(item,mats)
    f.recipes.push(row)
    f.snapshot.auctionItems.itemNames[item] = row.name
    sellsAt(f,item,3000)
  }
  return f
}

async function serializedEconomy(f, news, args) {
  const response = await dispatchMcp({jsonrpc:'2.0',id:1,method:'tools/call',
    params:{name:'economy',arguments:{lang:'en',...args}}},'https://fixture.example',{}, {state:f.state(news),now})
  const body = await response.text()
  assert.ok(Buffer.byteLength(body) <= 48*1024)
  const {result} = JSON.parse(body)
  assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent)
  return result.structuredContent
}

test('serialized crowded flips retain the delayed correction warning on every page', async t => {
  clearMarketNewsCache()
  t.mock.timers.enable({apis:['setTimeout']})
  const f = crowdedFlips(10,3), start = now*1000
  f.sections.player = capture({money: 100000})
  const note = {...change(elixir,herb,1,30),item:f.recipes[0].name,reagent:'Fixture herb 95000'}
  const pending = cachedMarketNews('US',() => new Promise(resolve => setTimeout(resolve,2100,{market:[note]})),start)
  await Promise.resolve()
  t.mock.timers.tick(2000)
  const unavailable = await pending
  const read = (news,offset=0) => serializedEconomy(f,news,{view:'flips',offset})
  const first = await read(unavailable)
  assert.ok(first.page?.nextOffset > 0 && first.page.nextOffset < 10)
  assert.equal(first.craftAndVendor[0].profitPerCraft,2700)
  const seen = []
  for (let page=first;;) {
    for (const row of page.craftAndVendor) {
      assert.equal(row.recommendBuy,false)
      assert.deepEqual(row.warnings.map(w=>w.code),['recipe_unverified'])
      seen.push(row.recipe)
    }
    if (!page.page?.nextOffset) break
    assert.equal(page.page.nextOffset,seen.length)
    page = await read(unavailable,seen.length)
  }
  assert.deepEqual(seen,f.recipes.map(r=>r.name))
  t.mock.timers.tick(100)
  await new Promise(resolve => setImmediate(resolve))
  const fresh = await cachedMarketNews('US',() => assert.fail('expected the late correction'),start+2100)
  const after = await read(fresh)
  assert.ok(after.craftAndVendor.length && after.craftAndVendor.every(r=>r.recipe!==note.item && r.recommendBuy))
})

test('short flip pages retain every warning including the final code and its house', async () => {
  const f = crowdedFlips(10,9), news = {marketUnavailable:true}
  f.sections.ahScan.data.at = now-7200
  f.sections.ahScanNeutral = capture({market:'neutral',at:now-7200,items:[lot(95000,450)]})
  f.snapshot.auctionItems.vendor[95000] = [500,null,0]
  const original = liveQuery(f.snapshot,f.live,'vendor_flips',{lang:'en'},now,null,null,news)
  const out = await serializedEconomy(f,news,{view:'flips'})
  assert.ok(out.page?.truncated)
  const groups = data => [data.buyAndVendor.items,data.buyAtNeutralAndVendor.items,data.craftAndVendor]
  assert.deepEqual(out.crossHouse,[],'a gap without sales evidence is not a flip')
  assert.match(out.crossHouseResult,/complete answer/)
  for (const [i,rows] of groups(out).entries()) {
    assert.ok(rows.length)
    for (const [j,row] of rows.entries()) {
      assert.equal(row.recommendBuy,false)
      assert.deepEqual(row.warnings.map(({code,item,house})=>[code,item,house]),
        groups(original)[i][j].warnings.map(({code,item,house})=>[code,item,house]))
    }
  }
})

test('the last craft detail reductions keep the verdict and warnings beside the serialized cart', async () => {
  for (const count of [23,25]) {
    const f = crowdedFlips(1,count)
    f.sections.ahScan.data.at = now-7200
    f.items.push(lot(96000,9000))
    const out = await serializedEconomy(f,{marketUnavailable:true},{view:'craft',item:96000})
    const [plan] = out.plans
    assert.ok(plan?.trimmed && !plan.product.auction, 'keep the plan with '+count+' ingredients')
    assert.deepEqual([plan.verdict,plan.confidence,plan.shoppingList.totalCopper],['verify_recipe','low',100*count])
    assert.equal(plan.shoppingList.items.length,count)
    assert.equal(plan.decisions.length,count)
    assert.ok(plan.warnings?.some(w=>w.code==='recipe_unverified'))
    assert.equal(plan.warnings.filter(w=>w.code==='stale_price').length,count+1)
  }
})

test('craft and flips agree on corrected losses and profitable recaptures in both languages', () => {
  const f = tradingFixture()
  f.recipes.length = 1
  f.items[1] = lot(herb,100)
  sellsAt(f,flask,3000)
  f.sections.auctionResults.data.items.push({item:flask,house:'faction',quantity:3,seenListedAt:now-DAY,at:now-DAY/2,status:'sold'})
  for (const lang of ['en','zh']) for (const [have,need,profit] of [[20,40,null],[40,40,-1150],[15,15,1350]]) {
    f.recipes[0].mats[0][1] = have
    const input = f.state({market:[change(flask,herb,20,need)]})
    const read = name => {
      const r = callTool(name,{lang},input,now)
      assert.deepEqual(JSON.parse(r.content[0].text),r.structuredContent)
      assertTraceable(r.structuredContent,name)
      return expandResult(r).structuredContent
    }
    const craft = read('craft_plan'), flips = read('vendor_flips')
    const plan = craft.plans[0]
    if (profit === null) {
      assert.equal(plan.verdict,'verify_recipe')
      assert.equal(plan.shoppingList.totalCopper,null)
    } else assert.equal(plan.copper.vendorProfitBuyingAll,profit)
    assert.equal(craft.counts.vendorFlips,Number(profit>0))
    assert.deepEqual(flips.craftAndVendor.map(row=>[row.reagentCost,row.profitPerCraft,row.recommendBuy]),
      profit>0 ? [[1650,1350,true]] : [],'retain the verified vendor trade')
    for (const row of flips.craftAndVendor) {
      assert.ok(row.goldCheck)
      assert.equal(row.unitsToBuy, undefined, 'never allocate purchases without a balance')
    }
  }
})

test('professions suppresses stale localized totals until the corrected recipe is captured', () => {
  const f = tradingFixture()
  const recipe = f.recipes[1]
  delete f.snapshot.auctionItems.itemNames[elixir]
  recipe.name = '测试药剂'
  const input = f.state({market:[change(elixir,herb,2,10)]},{names:{recipes:{[recipe.id]:names[elixir]}}})
  for (const lang of ['zh','en']) for (const count of [2,10]) {
    recipe.mats[0][1] = count
    const r = callTool('professions',{lang},input,now)
    assert.deepEqual(JSON.parse(r.content[0].text),r.structuredContent)
    assertTraceable(r.structuredContent,'professions')
    const row = find(Object.values(expandResult(r).structuredContent.recipes)[0].recipes,elixir)
    assert.equal(row.reagentCostCopper,count===2 ? null : 100)
    assert.equal(row.reagentsComplete,count===10)
    if (count===2) {
      assert.equal(row.change.reason,'recipe_changed')
      assert.equal(row.change.as_of,day(2))
      assert.deepEqual(row.reagents,[])
    }
  }
})

test('B2 a stale intermediate is replaced by a real purchase or the parent is unpriced', async () => {
  const f = tradingFixture()
  f.recipes[0].mats = [[elixir,3],[vial,5]]
  f.items[0] = lot(flask,2600)
  f.items[1] = lot(herb,100)
  f.items[3] = lot(elixir,1000)
  const news = {market:[change(elixir,herb,2,10)]}
  const read = async () => (await f.wire([],news)).sellRecommendations
  const r = await read()
  assert.ok(find(r.risks,elixir,'recipe_changed'))
  assert.ok(!find([...r.stable,...r.opportunities],flask))
  const row = find(r.items,flask)
  assert.deepEqual([row.unitCostCopper,row.profitPerUnitCopper],[3150,-686])
  assert.ok(!row.intermediates?.length)
  f.items.pop()
  const missing = await read()
  assert.equal(find(missing.items,flask).unitCostCopper,null)
  assert.ok(!find([...missing.stable,...missing.opportunities],flask))
  f.items.push(lot(elixir,300))
  f.items[0] = lot(flask,6000)
  assert.equal(find((await read()).stable,flask).cost.unitCostCopper,1050)
  assert.equal(find((await f.report({news:{market:[]}})).stable,flask).cost.unitCostCopper,750)
})

test('S1 substitutions invalidate a displaced vial even when its replacement is unresolved', async () => {
  const f = tradingFixture()
  for (const reagent of ['Unresolved Test Vial',names[oil]]) {
    const news = {market:[{...change(flask,oil,names[vial],reagent),kind:'reagent_swap',reagent}]}
    const r = await f.report({news})
    assert.ok(find(r.risks,flask,'recipe_changed'))
    assert.ok(!find([...r.stable,...r.opportunities],flask))
    assert.ok(find(r.items,flask).warnings.includes('recipe_changed'))
  }
  f.recipes[0].mats.pop()
  const news = {market:[{...change(flask,oil,names[vial],names[oil]),kind:'reagent_swap'}]}
  assert.ok(find((await f.report({news})).stable,flask))
})

test('reversed cuts stay historical and cannot trigger product or downstream opportunities', async () => {
  const f = tradingFixture()
  f.prices[flask][1] = 7000
  const cut = change(flask,herb,20,10,5), reversal = change(flask,herb,10,20,2)
  for (const market of [[cut,reversal],[reversal,cut]]) {
    const out = await f.wire([],{market})
    const r = out.sellRecommendations
    assert.deepEqual(r.impactChains.map(c=>[c.date,c.expectedCost]).sort(),[[day(5),'down'],[day(2),'up']])
    assert.deepEqual(r.opportunities.map(p=>[p.item,p.reason]),[])
    for (const item of [flask,herb]) {
      assert.equal(find(r.risks,item).signals.find(s=>s.reason==='official_change').as_of,day(2))
    }
    assert.equal(out.plans.find(p=>p.product.item===flask).reagentCostCopper,350)
  }
  // A separate active cut in the same original cart still matters.
  const market = [cut,change(flask,oil,10,6,5),reversal]
  const r = (await f.wire([],{market})).sellRecommendations
  assert.ok(find(r.opportunities,flask,'reagent_cut'))
  assert.ok(!find(r.opportunities,elixir))
  assert.equal(find(r.opportunities,flask).signals.find(s=>s.reason==='official_change').as_of,day(2))
})

test('reversing a vial swap removes the old downstream demand signal', async () => {
  const f = tradingFixture()
  f.recipes[1].mats = [[vial,1]]
  const swap = (from,to,ago) => ({...change(flask,to,names[from],names[to],ago),kind:'reagent_swap'})
  const r = (await f.wire([],{market:[swap(vial,elixir,5),swap(elixir,vial,2)]})).sellRecommendations
  assert.equal(r.impactChains.length,2)
  assert.ok(!find(r.opportunities,elixir,'expected_input_drop'))
})

test('S2 latest requirement wins per ingredient without losing earlier impact chains', async () => {
  const f = tradingFixture()
  const market = [change(flask,herb,30,20,2),change(flask,herb,40,30,5),change(flask,oil,10,6,4)]
  for (const rows of [market,[...market].reverse()]) {
    const r = await f.report({news:{market:rows}})
    assert.ok(find(r.stable,flask))
    assert.deepEqual(r.impactChains.map(c=>c.date).sort(),[day(5),day(4),day(2)])
  }
  f.recipes[0].mats[1][1] = 10
  assert.equal(find((await f.report({news:{market}})).risks,flask,'recipe_changed').as_of,day(4))
})

test('a changed recipe can use older captured counts and its current prices must cover both carts', async () => {
  const f = fixture()
  f.recipes[0].mats = [[herb, 30], [oil, 10], [vial, 1]]
  const impact = () => f.base().impactChains.find(c => c.item === flask)
  assert.equal(impact().cost.changePercent, -33.96)
  assert.equal(find(f.base().stable, flask), undefined, 'reopen the profession before trusting outdated counts')
  assert.ok(find(f.base().risks, flask, 'recipe_changed'))
  f.items[1] = lot(herb, 10, 25)
  assert.equal(impact().cost, null, '25 units cannot price a 30-unit comparison')
})

test('official swaps trace the displaced and replacement inputs, and bonus nodes only increase the bonus item', async () => {
  const f = fixture()
  const common = {section: 'Alchemy', region: 'US', date: day(3), url: 'https://us.forums.blizzard.com/test'}
  const market = [{...common, raw: 'Test swap', kind: 'reagent_swap', item: names[flask], old: names[oil],
    new: names[herb], reagent: names[herb]}, {...common, raw: 'Test bonus', kind: 'supply',
    item: names[herb], bonusItem: names[vial], bonusQuantity: 1, chancePercent: [1, 3]}]
  const {impactChains} = await f.report({news: {market}})
  const swap = impactChains.find(c => c.kind === 'reagent_swap')
  assert.equal(find(swap.inputs, oil).expectedDemand, 'down')
  assert.equal(find(swap.inputs, herb).expectedDemand, 'up')
  const bonus = impactChains.find(c => c.kind === 'supply')
  assert.equal(bonus.expectedSupply, undefined)
  assert.equal(bonus.bonus.expectedSupply, 'up')
})

test('the asynchronous week reaches both MCP copies with the correct source and an honest reference note', async () => {
  const f = fixture()
  const result = callTool('craft_plan', {}, f.state(), now)
  const query = sellQuery(result)
  const final = query.render(await query.rank([], now * 1000, {referencePrices: f.referencePrices}))
  assertTraceable(final.structuredContent, 'report')
  assert.deepEqual(final.structuredContent, JSON.parse(final.content[0].text))
  const data = expandResult(final).structuredContent
  const pick = find(data.sellRecommendations.stable, flask)
  assert.equal(pick.src, 'TradeSkillMaster')
  assert.equal(pick.positiveDays, 5)
  assert.equal(pick.current.netMarginCopper, 5344)
  assert.match(pick.current.src, /full scan/)
  assert.doesNotMatch(data.regionReference.about, /Sell recommendations exclude region rates/)
})

test('a first page with several hundred crafts keeps ranked research ahead of duplicate comparisons', async () => {
  const f = fixture()
  const current = {}, history = {}
  const at = (now - 60) * 1000
  for (let i = 1; i <= 210; i++) {
    const item = 96000 + i
    f.recipes.push(recipe(item, [[herb, 2], [oil, 1], [vial, 1]]))
    f.snapshot.auctionItems.vendor[item] = [0, null, 0]
    f.snapshot.auctionItems.itemNames[item] = 'Fixture price increase ' + item
    f.prices[item] = [5000, 4000, 5000, 0.4, 300]
    current[item] = [5000, 5000, 5000, 200, 10, 20, false]
    history[item] = {hourly: [at - 3600000, at].map(t => [t, ...current[item]])}
  }
  const market = {house: 'faction', region: 'us', label: 'fixture', selection: 'detected', mapping: 'reported',
    observedAt: at, fetchedAt: at, current, history}
  const data = await f.wire([market, {...market, house: 'neutral'}])
  assert.equal(f.reads.length, 1)
  assert.equal(f.reads[0].ids.length, 64)
  assert.equal(new Set(f.reads[0].ids).size, 64)
  const r = data.sellRecommendations
  assert.ok(r.impactChains.some(c => c.kind === 'reagent_quantity'))
  assert.ok(r.items.length <= 5)
  assert.ok(r.stable.length && data.plans.length && data.page.nextOffset === data.plans.length)
  assert.ok(r.stable.some(o => o.signals.some(s => s.reason === 'above_60d')), 'retain measured signals')
})

test('a series starting on the hotfix date can show a subsequent move without a pre-hotfix price', async () => {
  const f = fixture()
  f.history.set(herb, series([16, 12, 10]))
  const supply = (await f.report()).impactChains.find(c => c.kind === 'supply')
  assert.equal(supply.observed.from, '2026-12-17')
  assert.equal(supply.observed.changePercent, -37.5)
})

test('stale input risk points to the stale scan, and old house lows do not gate a cold region archive', async () => {
  const f = fixture()
  f.live.priceHistory.sample.faction[flask] = [[Math.floor(now / DAY) - 25, 100, 100, 400]]
  assert.equal(find(f.base().stable, flask)?.basis, 'current_vs_60d')
  f.sections.ahScan.data.at = now - DAY
  const current = {[flask]: [6000, 6000, 6000, 200, 10, 3, false]}
  const at = (now - 60) * 1000
  const {sellRecommendations: r} = await f.wire([{house: 'faction', region: 'us', label: 'fixture',
    selection: 'detected', mapping: 'reported', observedAt: at, fetchedAt: at, current}])
  const risk = find(r.risks, flask).signals.find(s => s.reason === 'stale_scan')
  assert.equal(risk.as_of, stamp(now - DAY))
  assert.ok([herb, oil].includes(risk.input))
})

test('an unparsed official note can flag an exact item mention without guessing a direction or a partial name', async () => {
  const f = fixture()
  const note = {region: 'US', section: 'Alchemy', raw: 'Gromsblood can now be traded.', kind: 'other',
    date: day(2), url: 'https://us.forums.blizzard.com/fixture'}
  const r = await f.report({news: {market: [note, {...note, raw: 'FakeGromsblood is a test.'}]}})
  assert.equal(r.impactChains.length, 1)
  assert.equal(r.impactChains[0].item, herb)
  assert.equal(r.impactChains[0].expectedPrice, 'unknown')
  assert.equal(r.changesBasis, 'cached_official_notes')
  assert.equal(f.base().changesBasis, 'bundled_official_notes')
  assert.equal(fixture('CN').base().changesBasis, 'unavailable')
})

test('regional trends never turn a declining input into a priced craft without local material quotes', async () => {
  const f = fixture()
  f.items.splice(1, 1)
  const r = await f.report({news: {market: []}})
  assert.equal(find(r.items, elixir).unitCostCopper, null)
  assert.equal(find(r.stable, elixir), undefined)
  assert.equal(find(r.opportunities, elixir), undefined, 'an unpriced craft cannot be an opportunity')
})

test('old expirations cannot veto regional turnover through a 30-day deposit estimate', async () => {
  const f = fixture()
  const expired = {item: flask, status: 'expired', quantity: 90, house: 'faction', at: now - 10 * DAY}
  f.sections.auctionResults.data.items.push(expired)
  const report = await f.report()
  assert.equal(find(report.stable, flask)?.positiveDays, 5)
  assert.equal(find(report.items, flask).houses.faction.expectedDepositLossCopper, 6)
  const orders = callTool('my_auctions', {}, f.state(), now).structuredContent
  assert.equal(find(orders.sellThrough, flask).expired, 90, 'the listings view keeps its original window')
  expired.at = now - DAY
  assert.equal(find((await f.report()).stable, flask), undefined)
})

test('an unavailable public auction cache cannot hide cached hotfixes or the single regional history batch', async () => {
  const f = fixture()
  const news = {market: [{region: 'US', section: 'Alchemy', raw: 'Fixture', kind: 'duration', item: names[flask],
    date: day(2), old: 10, new: 20, url: 'https://us.forums.blizzard.com/fixture'}]}
  const input = f.state(news)
  const base = callTool('craft_plan', {}, input, now)
  const result = await withPublicMarket(base, 'craft_plan', {}, input, null,
    async () => { throw Error('public cache offline') }, now * 1000)
  const report = result.structuredContent.sellRecommendations
  assert.equal(f.reads.length, 1)
  assert.equal(report.changesBasis, 'cached_official_notes')
  assert.equal(report.impactChains[0].kind, 'duration')
  assert.equal(find(report.stable, flask).basis, '7d')
})

test('localized report labels retain English matching and name thin and stale risks', async () => {
  const f = fixture()
  f.snapshot.auctionItems.itemNamesZh = {[flask]: '泰坦合剂', [herb]: '格罗姆之血', [elixir]: '测试药剂'}
  f.sections.ahScan.data.at = now - DAY
  f.prices[elixir][4] = 0
  const input = f.state(null), args = {lang: 'zh'}
  const result = await withPublicMarket(callTool('craft_plan', args, input, now),
    'craft_plan', args, input, null, null, now * 1000)
  const r = expandResult(result).structuredContent.sellRecommendations
  assert.equal(find(r.risks, flask)?.name, '泰坦合剂')
  assert.ok(find(r.risks, flask).signals.some(s => s.reason === 'stale_scan'))
  assert.equal(find(r.risks, elixir)?.name, '测试药剂')
  assert.ok(find(r.risks, elixir).signals.some(s => s.reason === 'thin_turnover'))
  assert.equal(find(r.risks, herb, 'official_change')?.name, '格罗姆之血')
  const chain = r.impactChains.find(c => c.kind === 'reagent_quantity')
  assert.equal(chain.name, '泰坦合剂')
  assert.equal(find(chain.inputs, herb).name, '格罗姆之血')
  assert.equal(find(find(chain.inputs, herb).otherRecipes, elixir).name, '测试药剂')
  assert.equal(find(r.opportunities, elixir), undefined, 'stale scan and no turnover')
  assert.ok(r.researchHints.some(h => h.includes('格罗姆之血') && h.includes('NGA')))
})

test('a long official list keeps the matched item in its bounded excerpt', async () => {
  const f = fixture()
  const note = {region: 'US', section: 'Alchemy', kind: 'other', date: day(1),
    raw: 'Recipes now tradable: ' + 'Fixture A, '.repeat(19) + 'Gromsblood.', url: 'https://us.forums.blizzard.com/fixture'}
  const r = await f.report({news: {market: [note]}})
  assert.ok(r.impactChains[0].note.length <= 160)
  assert.match(r.impactChains[0].note, /Gromsblood/)
})

function tradingFixture() {
  const f = fixture()
  f.items[0] = lot(flask, 6000)
  f.prices[flask] = [6000, 5000, 5000, 0.2, 3]
  f.items[3] = lot(elixir, 4000)
  f.prices[elixir] = [4000, 4500, 4500, 0.2, 4]
  f.history.clear()
  f.sections.skills = capture({skills: [{name:'Alchemy', kind:'profession', rank:300}]})
  return f
}
const daily = values => values.map((low, i) => [Math.floor(now / DAY) - values.length + 1 + i, low, 99999, 400 - 30 * i])

function holding(item = herb, label = names[herb], lows = [100, 90, 80]) {
  const f = tradingFixture()
  f.recipes.length = 0
  f.sections.bags.data.items = [[item, 4]]
  f.snapshot.auctionItems.itemNames[item] = label
  f.snapshot.auctionItems.vendor[item] = [0, null, 0]
  f.items.splice(0, f.items.length, lot(item, lows.at(-1)))
  delete f.prices[item]
  f.live.priceHistory.sample.faction[item] = daily(lows)
  return f
}

test('a one-listing crash cannot create a price signal, measured hotfix impact or money at stake', async () => {
  const f = holding(herb, names[herb], [100,100,5])
  const rows = f.live.priceHistory.sample.faction[herb]
  const check = async () => {
    const r = await f.report()
    const risk = find(r.risks, herb)
    assert.ok(!risk.signals.some(s => s.reason === 'local_price_drop'))
    assert.ok(!risk.exposure.valueAtStakeCopper)
    const chain = find(r.impactChains, herb)
    assert.ok(!chain.stake)
    assert.notEqual(chain.observed.direction, 'down')
  }
  rows.at(-1)[3] = 1
  f.items[0] = lot(herb, 5, 1)
  await check()
  // A full scan can identify a bait low even when total supply is high.
  rows.at(-1)[3] = 41
  f.items[0] = [herb, 5, 1, 41, 500, [[5, 1], [100, 40]]]
  const r = await f.report()
  const signal = find(r.risks, herb).signals.find(s => s.reason === 'local_price_flat')
  assert.equal(signal.as_of, day(0))
  assert.match(signal.src, /p25/)
  assert.equal(find(r.impactChains, herb).observed.direction, 'flat')
  // Total units on an older day cannot identify a bait stack. A rebound
  // must not turn the outlier into the baseline of a fictitious rise.
  f.live.priceHistory.sample.faction[herb] = daily([100,5,100,100])
  f.items[0] = lot(herb, 100)
  assert.equal(find((await f.report()).impactChains, herb).observed.changePercent, 0)
})

test('a deep one-day crash needs another adequately stocked UTC day, and a gap cannot confirm it', async () => {
  const f = holding(herb, names[herb], [100,100,5])
  const read = async lows => {
    f.live.priceHistory.sample.faction[herb] = daily(lows)
    return find((await f.report({news:{market:[]}})).risks, herb)
  }
  assert.equal(await read([100,100,5]), undefined)
  assert.equal(await read([100,5,null,5]), undefined)
  assert.equal(await read([100,5,100]), undefined)
  const confirmed = await read([100,100,6,5])
  assert.equal(confirmed.signals[0].changePercent, -95)
  assert.equal(confirmed.exposure.valueAtStakeCopper, 380)
  f.items[0] = lot(herb, 80, 1)
  assert.equal(await read([100,100,80]), undefined, 'even a modest move needs two units')
  f.items[0] = lot(herb, 80, 2)
  assert.equal((await read([100,100,80])).signals[0].changePercent, -20)
})

test('a one-off reagent crash does not advertise a cheaper input', async () => {
  const f = tradingFixture()
  f.live.priceHistory.sample.faction[herb] = daily([100,100,10])
  const read = async () => {
    const r = await f.report({news:{market:[]}})
    return find([...r.stable,...r.opportunities], flask).signals.some(s => s.reason === 'input_price_drop')
  }
  assert.equal(await read(), false)
  f.live.priceHistory.sample.faction[herb] = daily([100,100,10,10])
  assert.equal(await read(), true)
})

test('profession tools never enter holding risks or spare stock, even when the crash is confirmed', async () => {
  for (const [item, name, catalog] of [
    [10498,'侏儒微调器'], [6219,'Arclight Spanner'], [5956,'Blacksmith Hammer'], [2901,'Mining Pick'],
    [90101,'Synthetic device',{class:'Trade Goods',subclass:'Devices'}],
    [90102,'Synthetic tool',{class:7,subclass:3}], [90103,'Synthetic wrench',{subclass:'Tools'}],
  ]) {
    const f = holding(item, name, [100,100,5,5])
    f.sections.auctions = capture({houses:{faction:{at:now-20, items:[{item,quantity:1}]}}})
    const r = await f.report({db:{items:{[item]:catalog}},news:{market:[]}})
    assert.ok(!find(r.risks, item), name)
    assert.ok(!find(r.items, item), name)
  }
})

test('equipped, bound and quest items stay out of holding advice across inventory sources', async () => {
  const item = 90104
  for (const mode of ['live','saved','readiness','equipped','bound','pickup','quest','catalog']) {
    const f = holding(item, 'Synthetic keepsake')
    const c = f.snapshot.characters[0], equip = capture({items:[[16,item]]})
    if (mode === 'live') f.sections.equip = equip
    if (mode === 'saved') c.equipment = [{slot:16,id:item}]
    if (mode === 'readiness') c.readiness = {equip}
    if (mode === 'equipped') c.context.bindings = {[item]:{equipped:{bound:1}}}
    if (mode === 'bound') c.context.bindings = {[item]:{bags:{bound:4}}}
    if (mode === 'pickup') f.snapshot.auctionItems.vendor[item][2] = 1
    if (mode === 'quest') f.snapshot.auctionItems.vendor[item][2] = 4
    const db = mode === 'catalog' ? {items:{[item]:{class:12}}} : null
    const r = await f.report({db,news:{market:[]}})
    assert.ok(!find(r.risks, item), mode)
    assert.ok(!find(r.items, item), mode)
  }
})

test('potions, action-bar items and consumables warn about moves without offering them for sale', async () => {
  for (const [item,label,kind] of [[13444,'Major Mana Potion'], [13443,'超强法力药水'],
    [90105,'Fixture Healing Potion'], [90106,'Fixture food','catalog'], [90107,'Fixture utility','bar']]) {
    const f = holding(item, label)
    f.sections.player = capture({class:'MAGE'})
    if (kind === 'bar') f.sections.actionbars = capture({slots:[{type:'item',slot:1,id:item}]})
    const db = kind === 'catalog' ? {items:{[item]:{class:0}}} : null
    for (const lang of ['zh','en']) {
      const r = await f.report({db,lang,news:{market:[]}})
      const risk = find(r.risks,item)
      assert.equal(risk.kind,'holding')
      assert.equal(risk.signals[0].changePercent,-20)
      assert.match(risk.verdict,lang === 'zh' ? /自用|留用/ : /keep|reserve/i)
      assert.doesNotMatch(risk.verdict,/sell|post|出售|卖|出手/i)
    }
  }
})

test('fresh falling and rising holdings give dated, direction-aware advice for spares in both languages', async () => {
  for (const lang of ['en','zh']) for (const up of [false,true]) {
    const f = holding(herb,names[herb],up ? [100,110,120] : [100,90,80])
    const r = (await f.wire([],{market:[]},{lang})).sellRecommendations
    const risk = find(r.risks,herb)
    assert.equal(risk.kind,'holding')
    assert.equal(risk.reason, up ? 'local_price_rise' : 'local_price_drop')
    assert.ok(risk.verdict.includes(day(2)) && risk.verdict.includes('20%'),risk.verdict)
    if (lang === 'zh') {
      assert.match(risk.verdict, up ? /上涨.*卖.*多余/ : /下跌.*自用.*卖/)
      assert.doesNotMatch(risk.verdict, /[a-z]/i)
    } else {
      assert.match(risk.verdict, up ? /up.*sell.*spare/i : /fall|fell/i)
      if (!up) assert.match(risk.verdict, /keep.*sell|sell.*keep/i)
    }
    assert.ok(!find(r.opportunities,herb))
  }
})

test('stale holding quotes override both price directions, including for a potion without a learned recipe', async () => {
  for (const lang of ['en','zh']) for (const item of [herb,13444]) {
    for (const lows of [[100,90,80],[100,110,120]]) {
      const f = holding(item,item === herb ? names[herb] : 'Major Mana Potion',lows)
      f.sections.ahScan.data.at = now - 13 * 3600
      const r = await f.report({lang,news:{market:[]}})
      const risk = find(r.risks,item)
      assert.equal(risk.reason,'stale_scan')
      assert.ok(risk.signals.some(s => s.reason === 'stale_scan' && s.as_of === stamp(now - 13 * 3600)))
      assert.match(risk.verdict,lang === 'zh' ? /重新扫描/ : /rescan before deciding/i)
      assert.doesNotMatch(risk.verdict,/sell|post|出售|卖|出手/i)
      if (item !== herb) assert.match(risk.verdict,lang === 'zh' ? /自用|留用/ : /keep/i)
    }
  }
})

test('missing quotes, unknown binding and already posted units cannot trigger a sell instruction', async () => {
  for (const mode of ['absent','unknown','listed']) {
    const f = holding()
    if (mode === 'absent') f.items.length = 0
    if (mode === 'unknown') delete f.snapshot.auctionItems.vendor[herb]
    if (mode === 'listed') {
      f.sections.bags.data.items = []
      f.sections.auctions = capture({houses:{faction:{at:now-20,items:[{item:herb,quantity:2}]}}})
    }
    const risk = find((await f.report({lang:'en',news:{market:[]}})).risks,herb)
    assert.doesNotMatch(risk.verdict,/sell|post/i)
    assert.match(risk.verdict,mode === 'absent' ? /rescan/i : mode === 'unknown' ? /unbound/i : /listing/i)
  }
})

test('Chinese verdicts cover the entire ranked report including conflicts and recipe warnings', async () => {
  const f = tradingFixture()
  f.live.priceHistory.sample.faction[herb] = daily([100,90,80])
  f.prices[herb] = [106,100,100,0.2,500]
  const r = (await f.wire([],undefined,{lang:'zh'})).sellRecommendations
  for (const key of ['stable','opportunities','risks']) {
    assert.ok(r[key].length,key)
    for (const row of r[key]) assert.doesNotMatch(row.verdict,/[a-z]/i)
  }
  assert.match(find(r.risks,herb).verdict,/本地.*区域/)
  f.recipes[0].mats[0][1] = 30
  assert.match(find((await f.report()).risks,flask).verdict,/专业.*配方/)
})

test('five saved positive days use current inputs only in missing slots, with local turnover and money', async () => {
  const f = tradingFixture()
  const local = f.live.priceHistory.sample.faction
  local[flask] = daily([100, 100, 6000, 6000, 6000, 6000, 6000])
  local[herb] = daily([10, 10, 10, 10, 10, 10, null])
  local[oil] = daily(Array(7).fill(20))
  f.history.set(flask, series(Array(7).fill(50)))
  f.prices[flask][4] = 0
  const r = await f.report({news:{market:[]}})
  const pick = find(r.stable, flask)
  assert.equal(pick.basis, '7d')
  assert.equal(pick.src, 'Saved house daily lows')
  assert.equal(pick.positiveDays, 5)
  assert.equal(pick.currentInputDays, 1)
  assert.equal(pick.kind, 'craft')
  assert.equal(pick.turnover, 'market_drops')
  assert.ok(pick.cost.src && pick.cost.as_of && pick.current.src && pick.current.as_of)
  assert.equal(pick.cost.unitCostCopper, 350)
  assert.equal(pick.current.sellPriceCopper, 6000)
  assert.equal(pick.current.netMarginCopper, 6000 - 300 - pick.current.expectedDepositLossCopper - 350)
  assert.ok(pick.levelRelevance && pick.evidence.turnoverPerDay > 0)
  assert.equal(pick.profitPerDayCopper, Math.round(pick.current.netMarginCopper * pick.evidence.turnoverPerDay))
  local[herb][2][1] = 500
  assert.ok(!find((await f.report()).stable, flask), 'three actual local losses cannot be rescued by TSM')
})

test('learned recipes only, no ingredient-only craft advice or untrained intermediate, even on hotfixes', async () => {
  const f = tradingFixture()
  f.sections.skills.data.skills = [{name:'Engineering', kind:'profession', rank:300}]
  f.live.characters.sample.recipes.Engineering = capture({recipes:[{...recipe(elixir, [[herb, 2]]), learned:false}]})
  const r = await f.report()
  assert.equal(r.stable.length + r.opportunities.length, 0)
  assert.ok(!r.items.some(row => row.source === 'craft'))
  assert.ok(!r.impactChains.flatMap(c => c.otherRecipes ?? []).length)
  assert.ok(r.risks.some(row => row.kind === 'holding' && row.item === herb))
})

test('S3 one observed day excludes stale sales and unrelated expirations', async () => {
  const f = tradingFixture()
  f.items[0] = lot(flask,6000,10)
  const results = f.sections.auctionResults.data.items
  results.push({item:flask,house:'faction',status:'sold',quantity:200,at:now-9*DAY},
    {item:flask,house:'faction',status:'sold',quantity:1,seenListedAt:now-DAY,at:now-DAY/2})
  for (const extra of [false,true]) {
    if (extra) results.push({item:elixir,house:'faction',status:'expired',quantity:1,at:now-6*DAY})
    const r = await f.report({news:{market:[]}})
    assert.equal(find(r.stable,flask),undefined, 'one receipt falls below the daily profit screen')
    const line = find(r.items,flask)
    assert.equal(line.liquidity.sold,1)
    assert.equal(line.liquidity.salesPerDay,0.46)
  }
})

test('S4 a liquid neutral craft beats an unsupported high faction listing', async () => {
  const f = tradingFixture()
  f.items[0] = lot(flask,20000)
  f.snapshot.auctionItems.vendor[vial][1] = 380
  f.prices[flask][4] = 0
  f.sections.ahScanNeutral = capture({market:'neutral',at:now-30,items:[lot(flask,12000,10)]})
  f.sections.auctionResults.data.items.push({item:flask,house:'neutral',quantity:1,status:'sold',seenListedAt:now-DAY,at:now-DAY/2})
  const read = async () => f.report({news:{market:[]}})
  assert.equal(find((await read()).items,flask).bestHouse,'neutral')
  f.sections.auctionResults.data.items.push({item:flask,house:'neutral',quantity:1,status:'sold',at:now-3600})
  const r = await read()
  const pick = find(r.stable,flask)
  assert.equal(pick?.current.house,'neutral')
  assert.deepEqual([pick.turnover,pick.profitPerDayCopper],['own_sales',Math.round(9500*pick.evidence.turnoverPerDay)])
  assert.equal(find(r.risks,flask),undefined)
  // A high-turnover but unprofitable week with falling output also loses.
  f.sections.auctionResults.data.items.push({item:flask,house:'faction',quantity:30,status:'sold',seenListedAt:now-DAY,at:now-DAY/2})
  f.live.priceHistory.sample.faction[flask] = daily([600,550,500])
  assert.equal(find((await read()).stable,flask)?.current.house,'neutral')
  f.sections.bags.data.items.push([flask,1])
  assert.equal(find((await read()).stable,flask)?.current.house,'neutral',
    'holding one unit must not attach faction declines to a neutral craft')
})

test('uniform stale TSM volume cannot displace a profitable flask from the 64-item read', async () => {
  for (const skew of [0,1]) {
    const f = fixture()
    const at = now - 55 * 3600
    f.referencePrices.doc.updatedAt = stamp(at)
    for (const [item,price] of [[flask,6000],[herb,10],[oil,20]]) {
      f.history.set(item,series(Array(7).fill(price)).slice(0,-2))
    }
    f.items[0] = lot(flask,6000,10)
    f.sections.auctionResults.data.items.push({item:flask,house:'faction',quantity:1,status:'sold',seenListedAt:now-DAY,at:now-DAY/2})
    f.sections.auctionResults.data.items.push({item:flask,house:'faction',quantity:1,status:'sold',at:now-3600})
    for (let i=0; i<90; i++) {
      const item = 95500+i
      f.recipes.push(recipe(item,[[herb,1]]))
      f.items.push(lot(item,80000))
      f.snapshot.auctionItems.vendor[item] = [0,null,0]
      f.prices[item] = [80000,70000,80000,0.2,3,...(skew ? [(at-skew)*1000] : [])]
      // Fill the five legacy comparisons so they cannot rescue the flask.
      if (i<5) f.sections.auctionResults.data.items.push({item,house:'faction',quantity:10,status:'sold',seenListedAt:now-DAY,at:now-DAY/2})
    }
    const out = await f.wire([],{market:[]})
    assert.equal(f.reads.length,1)
    assert.equal(f.reads[0].ids.length,64)
    assert.ok(f.reads[0].ids.includes(flask),'stale competitors consumed the history batch')
    const pick = find(out.sellRecommendations.stable,flask)
    assert.ok(pick,'the dated flask and its inputs must qualify from real sales')
    assert.deepEqual([pick.basis,pick.positiveDays,pick.turnover,pick.profitPerDayCopper],['7d',5,'own_sales',Math.round(5350*pick.evidence.turnoverPerDay)])
    assert.ok(!out.plans.some(p=>p.salesBasis==='region_reference'))
    const reader = referenceLookup(f.referencePrices,now)
    assert.equal(reader.regionTrend(95500).stale,true)
    for (const peek of [true,false]) assert.equal(reader.soldPerDay(95500,peek),null)
  }
})

test('S4 the 64-item shortlist accounts for regional volume before selecting a route', async () => {
  const f = tradingFixture()
  f.items[0] = lot(flask,90000)
  for (let i=0; i<90; i++) {
    const item = 95500+i
    f.recipes.push(recipe(item,[[herb,1]]))
    f.items.push(lot(item,8000))
    f.snapshot.auctionItems.vendor[item] = [0,null,0]
    f.live.priceHistory.sample.faction[item] = daily([8000,8000,8000])
  }
  const r = await f.report({news:{market:[]}})
  assert.equal(f.reads.length,1)
  assert.equal(f.reads[0].ids.length,64)
  assert.ok(f.reads[0].ids.includes(flask))
  assert.equal(r.stable[0]?.item,flask)
  assert.equal(r.stable[0].turnover,'region_sold_per_day')
})

test('a held supply shock combines local loss, region rise and official note once, ranked by exposure', async () => {
  const f = tradingFixture()
  f.recipes.length = 0
  f.sections.bags.data.items = [[herb, 40]]
  f.sections.bank.data.items = [[oil, 2]]
  f.sections.auctions = capture({houses:{faction:{at:now-20, items:[{item:herb,quantity:2}]}}})
  f.prices[herb] = [106,100,100,0.2,500]
  const local = f.live.priceHistory.sample.faction
  local[herb] = daily([100,100,34,34])
  local[oil] = daily([100,100,10,10])
  const news = {market:[herb,oil].map(id=>({region:'US',date:day(2),section:'Professions',raw:'Fixture',
    item:names[id],kind:'supply',ratio:2,url:'https://us.forums.blizzard.com/fixture'}))}
  const r = await f.report({news})
  const risk = r.risks[0]
  assert.equal(risk.kind, 'holding')
  assert.equal(risk.item, herb)
  assert.equal(risk.exposure.quantity, 42)
  assert.equal(risk.exposure.valueAtStakeCopper, 42 * 66)
  assert.equal(r.impactChains[0].item, herb)
  assert.equal(r.impactChains[0].stake.valueAtStakeCopper, 42 * 66)
  assert.equal(risk.signals.find(s=>s.reason==='above_60d').changePercent, 6)
  assert.equal(risk.signals.find(s=>s.reason==='local_price_drop').changePercent, -66)
  assert.ok(risk.signals.some(s=>s.reason==='official_change'))
  assert.match(risk.verdict, /本地/)
  assert.ok(!find(r.opportunities, herb))
  assert.equal(r.risks.filter(row=>row.item===herb).length, 1)
})

test('profit floor, turnover, scan freshness and language apply before ranking', async () => {
  const f = tradingFixture()
  f.snapshot.auctionItems.itemNamesZh = {[flask]:'泰坦合剂',[herb]:'格罗姆之血'}
  f.sections.ahScan.data.at = now - 15 * 3600
  const r = await f.report()
  assert.equal(find(r.stable, flask).basis, 'current_vs_60d')
  assert.match(find(r.stable, flask).verdict, /复核/)
  assert.ok(r.researchHints.some(h=>h.includes('NGA') && h.includes('无限') && h.includes('泰坦合剂')))
  f.prices[flask][4] = 0
  f.items[3] = lot(elixir, 100)
  const small = await f.report()
  assert.equal(small.stable.length + small.opportunities.length, 0)
  f.prices[flask][4] = 3
  f.sections.ahScan.data.at = now - DAY
  assert.ok(!find((await f.report()).stable, flask))
})

test('money-ranked top fives keep the entire report under 20 KB and never serialize dry-run diagnostics', async () => {
  const f = tradingFixture()
  for (let n=0;n<25;n++) {
    const id = 9000+n, price = 10000+n*500
    f.recipes.push(recipe(id,[[herb,1]]))
    f.items.push(lot(id,price))
    f.prices[id] = [price,n%2 ? price-100 : price+100,price,0.2,2]
    f.snapshot.auctionItems.vendor[id] = [0,null,0]
    f.snapshot.auctionItems.itemNames[id] = 'Known fixture ' + n
  }
  const r = (await f.wire()).sellRecommendations
  for (const section of [r.stable,r.opportunities,r.risks,r.impactChains,r.researchHints]) assert.ok(section.length<=5)
  for (const section of [r.stable,r.opportunities]) {
    assert.equal(section.length,5)
    for (const [i,x] of section.entries()) {
      assert.ok(x.profitPerDayCopper>=5000 && x.evidence.turnoverPerDay>0)
      assert.ok(!i || section[i-1].profitPerDayCopper>=x.profitPerDayCopper)
      assert.ok(x.cost.unitCostCopper>=0 && x.current.sellPriceCopper>0 && x.current.netMarginCopper>0)
    }
  }
  const ids = [...r.stable,...r.opportunities,...r.risks].map(x=>x.item)
  assert.equal(new Set(ids).size,ids.length)
  assert.equal(r.researchTruncated,undefined)
  const input=f.state(), wire=await withPublicMarket(callTool('craft_plan',{},input,now),'craft_plan',{},input,null,null,now*1000)
  assert.ok(Buffer.byteLength(JSON.stringify(wire.structuredContent.sellRecommendations))<=20000)
  assert.doesNotMatch(JSON.stringify(wire),/topRejected|rejectionCounts|diagnostics/)
})

test('market withdrawals do not project hundreds of daily sales for one crafter, and conflicting verdicts identify the winner', async () => {
  const f = tradingFixture()
  const drops = n => daily([1000,1200,1500]).map((r, i) => [...r.slice(0,3), 200 + (2 - i) * n])
  f.live.priceHistory.sample.faction[flask] = drops(20000)
  const extreme = await f.report({lang:'en',news:{market:[]}})
  const rate = find(extreme.items,flask).liquidity.salesPerDay
  assert.ok(rate > 0 && rate <= 3, 'extreme churn stays distinct from a measured zero')
  assert.ok(!find(extreme.opportunities,flask))
  f.live.priceHistory.sample.faction[flask] = drops(500)
  f.prices[flask][1] = 9000
  const pick = find((await f.report({lang:'en',news:{market:[]}})).opportunities,flask)
  assert.ok(pick.evidence.turnoverPerDay <= rate)
  assert.match(pick.verdict,/local/i)
  assert.match(pick.verdict,/region/i)
})

test('official observations use post-change local samples when the first saved low came later', async () => {
  const f = tradingFixture()
  f.live.priceHistory.sample.faction[flask] = daily([5000,4000,3500])
  const cut=(await f.report()).impactChains.find(c=>c.item===flask)
  assert.equal(cut.observed.changePercent,-30)
  assert.equal(cut.observed.from,day(2))
})

test('a full account keeps all five sections and Chinese searches without a research truncation flag', async () => {
  const f = tradingFixture()
  const market = []
  for (let i=0;i<30;i++) {
    const item=99000+i, low=7000+300*i
    const name='Synthetic market recipe ' + i
    f.snapshot.auctionItems.itemNames[item]=name
    f.snapshot.auctionItems.vendor[item]=[0,null,0]
    f.recipes.push({...recipe(item,[[herb,2],[oil,1],[vial,1]]),name})
    f.prices[item]=[low, i%2 ? low-100 : low+100, low, 0.2, 3]
    f.items.push(lot(item, low))
    f.live.priceHistory.sample.faction[item]=daily([low-1000,low-900,low-750])
    if (i<6) {
      f.sections.bags.data.items.push([item, i+1])
      market.push({region:'US',section:'Alchemy',item:name,kind:'reagent_quantity',reagent:'Gromsblood',
        old:3,new:2,ratio:2/3,raw:'Fixture note',date:day(1),url:'https://us.forums.blizzard.com/fixture/'+i})
    }
  }
  f.live.priceHistory.sample.faction[herb]=daily([20,17,10])
  for (let i=0;i<15;i++) {
    const name='Synthetic skill ' + i
    f.live.characters.sample.recipes[name]=capture({recipes:[]})
    f.sections.skills.data.skills.push({name,rank:20,kind:'profession'})
  }
  const data=await f.wire([],{market},{lang:'zh'})
  const r=data.sellRecommendations
  // The list of every paying craft goes first. The explanations of single items share what it leaves.
  assert.ok(r.makeList.rows.length>=12)
  assert.ok(r.makeList.total>12)
  for (const key of ['stable','opportunities','risks','impactChains','researchHints']) assert.ok(r[key].length>=3,key)
  assert.ok(data.plans.length>0 && data.plans[0].shoppingList && data.page.nextOffset===data.plans.length)
  assert.ok(r.researchHints.every(h=>h.includes('NGA') && h.includes('无限')))
  const pending = await f.wire([],{market,marketUnavailable:true},{lang:'zh'})
  assert.ok(pending.page.truncated)
  for (const key of ['stable','opportunities','risks']) {
    const rows = pending.sellRecommendations[key]
    assert.ok(rows.length && rows.every(row=>row.verdict),key)
    if (key !== 'risks') assert.ok(rows.every(row=>row.recommendBuy===false && row.verdict.includes('核对配方')),key)
  }
})

test('S7 crowded CN craft keeps listing enrichment and the unavailable neutral house', async () => {
  const f = fixture('CN')
  const observedAt = (now-120)*1000
  const snapshot = {day:day(0)}
  const current = {}
  const market = []
  for (let i=0;i<32;i++) {
    const item=98000+i, label='Synthetic crowded recipe '+i
    f.snapshot.auctionItems.itemNames[item]=label
    f.snapshot.auctionItems.vendor[item]=[0,null,0]
    f.recipes.push({...recipe(item,[[herb,2],[oil,1],[vial,1]]),name:label})
    f.items.push(lot(item,7000+i))
    f.live.priceHistory.sample.faction[item]=daily(Array(7).fill(8000))
    current[item]={median:7100,quantity:50,observedAt,fetchedAt:observedAt,snapshot,
      listingTrend:{source:'Wuxian fixture',as_of:stamp(now-120),change7d:12}}
    if(i<8) market.push(change(flask,herb,30,20,i+1))
  }
  for(const id of [flask,elixir,herb,oil,vial]) current[id]=current[98000]
  for(let i=0;i<12;i++) {
    const id=97500+i
    current[id]=current[98000]
    f.snapshot.auctionItems.vendor[id]=[0,1,0]
    f.recipes.at(-1).mats.push([id,1])
  }
  f.items[f.items.length-1] = lot(98031,90000)
  const r = await f.wire([{house:'faction',label:'Synthetic',observedAt,fetchedAt:observedAt,snapshot,
    link:'https://wuxianwow.com/ah',current}],{market},{lang:'zh'})
  assert.equal(r.publicMarket.truncated,true)
  assert.equal(r.publicMarket.houses[0].items.length,1)
  assert.equal(r.publicMarket.houses[1].status,'unavailable')
  assert.ok(r.sellRecommendations.stable.length)
})

test('mail holdings count paid, unexpired items only and never imply a learned craft', async () => {
  const f = tradingFixture()
  f.recipes.length = 0
  f.sections.bags.data.items = []
  f.sections.mail = capture({mails:[
    {items:[[herb,3]],days:10}, {items:[[herb,20]],days:10,cod:100}, {items:[[herb,50]],days:0},
  ]})
  f.live.priceHistory.sample.faction[herb] = daily([100,100,80,50])
  const r = await f.report()
  assert.equal(r.stable.length + r.opportunities.length, 0)
  const held = find(r.risks,herb)
  assert.equal(held.kind,'holding')
  assert.equal(held.exposure.quantity,3)
  assert.equal(held.exposure.valueAtStakeCopper,150)
  assert.ok(r.impactChains.some(c=>c.item===herb && !c.otherRecipes?.length))
})

test('low-level products require demonstrated personal demand, and are not resurrected by legacy comparisons', async () => {
  const f = tradingFixture()
  f.snapshot.characters[0].level = 60
  const db = {gear:{items:{[flask]:['Synthetic flask',2,20,10]}}}
  const read = async () => {
    const input=assembleState(f.snapshot,f.live,db,{referencePrices:f.referencePrices,news:{market:[]}})
    const result=await withPublicMarket(callTool('craft_plan',{},input,now),'craft_plan',{},input,null,null,now*1000)
    return result.structuredContent.sellRecommendations
  }
  const slow=await read()
  assert.ok(!find(slow.stable,flask) && !find(slow.opportunities,flask))
  assert.ok(!slow.items.some(r=>r.item===flask && ['post','test_batch'].includes(r.action)))
  f.sections.auctionResults.data.items.push({item:flask,house:'faction',quantity:20,seenListedAt:now-DAY,at:now-DAY/2,status:'sold'})
  assert.ok(!find((await read()).stable,flask))
  f.prices[flask][4] = 30
  f.sections.auctionResults.data.items.push({item:flask,house:'faction',quantity:20,at:now-60,status:'sold'})
  const pick=find((await read()).stable,flask)
  assert.equal(pick.levelRelevance,'low_level')
  assert.equal(pick.turnover,'own_sales')
  assert.equal(pick.evidence.turnoverPerDay,10, 'bounded by the available input depth')
})

test('a newer local decline overrules an optimistic cold baseline, but five proven margin days still stand', async () => {
  const f = tradingFixture()
  const local = f.live.priceHistory.sample.faction
  local[flask] = daily([15000,9000,5500])
  const r = await f.report({news:{market:[]}})
  assert.ok(!find(r.stable,flask) && !find(r.opportunities,flask))
  const risk = find(r.risks,flask)
  assert.ok(risk.signals.some(s=>s.reason==='above_60d'))
  assert.ok(risk.signals.some(s=>s.reason==='local_price_drop'))
  assert.match(risk.verdict,/本地/)
  local[flask]=daily([12000,11000,10000,9000,7500,7000,6000])
  const pick=find((await f.report({news:{market:[]}})).stable,flask)
  assert.equal(pick.basis,'7d')
  assert.equal(pick.positiveDays,7)
})

test('three losing days with falling local output are a risk even when one ingredient fell', async () => {
  const f=tradingFixture()
  const local=f.live.priceHistory.sample.faction
  local[flask]=daily([150,120,90])
  local[herb]=daily([30,25,20])
  f.items[1] = lot(herb, 20)
  const r=await f.report({news:{market:[]}})
  assert.ok(!find(r.stable,flask) && !find(r.opportunities,flask))
  assert.ok(find(r.risks,flask).signals.some(s=>s.reason==='input_price_drop'))
})
