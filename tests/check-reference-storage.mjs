// Exercise both reference RPC implementations and the actual LiveState tool path in workerd.
// All account data and market samples in this test are synthetic.
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {Miniflare, convertV4MiniflareOptions} from 'miniflare'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const source = String.raw`
import {DurableObject} from 'cloudflare:workers'
import {CloudRegistry} from './cloud/registry.mjs'
import {LiveState} from './server/live-do.mjs'
import {clearMarketNewsCache} from './server/forever-news.mjs'
import {sellQuery} from './server/sell-recommendations.mjs'
import {clearReferenceCache, refreshReferencePrices, saveReferenceDay, readReferenceHistory,
  withReferenceHistory, referenceLookup} from './server/reference-prices.mjs'

export class Probe extends DurableObject {
  async initialCraft() {
    clearReferenceCache()
    const now = Math.floor(Date.now()/1000)
    const capture = data => ({eventTime:now-60,source:'fixture',data})
    const live = {currentCharacter:'fixture',characters:{fixture:{sections:{
      ahScan:capture({market:'faction',at:now-60,items:[[1,9000,10,10,9000,[[9000,10]]],[2,100,100,100,100,[[100,100]]]]}),
      bags:capture({items:[]}), auctionResults:capture({items:[{item:1,house:'faction',quantity:3,at:now-86400,status:'sold'}]})
    },recipes:{Alchemy:capture({recipes:[{id:123,item:1,name:'Fixture Brew',min:1,max:1,mats:[[2,2]]}]})}}}}
    const results = []
    for (const raw of [JSON.stringify({checkedAt:Date.now(),posts:[]}),null,'',JSON.stringify({market:[]})]) {
      clearMarketNewsCache()
      const registry = {ctx:{storage:{kv:{get:() => raw}}}}
      const player = new LiveState(this.ctx,{hosted:true,
        officialNews:async region => CloudRegistry.prototype.officialNews.call(registry,region),
        referencePrices:async (region,ids) => ids ? {} : JSON.stringify({region,updatedAt:new Date().toISOString(),
          items:{1:[9000,9000,9000,0.2,3]}})})
      player.documents.set('snapshot',{region:'US',characters:[{id:'fixture',faction:'Alliance'}],
        auctionItems:{itemNames:{1:'Fixture Brew',2:'Fixture Herb'},vendor:{1:[10,null,0],2:[1,null,0]}}})
      player.liveCache.set(false,live)
      results.push(await player.callTool('craft_plan',{lang:'zh'}))
    }
    return results
  }

  async filteredReads() {
    clearMarketNewsCache()
    clearReferenceCache()
    const calls = [], gets = [], history = []
    let checkedAt = Date.now() - 60000
    const registry = {ctx:{storage:{kv:{get(key) {
      gets.push(key)
      const region = key.split(':')[1]
      return JSON.stringify({checkedAt,posts:[],market:[{region,section:'Alchemy',kind:'reagent_quantity',
        date:new Date(checkedAt).toISOString().slice(0,10),url:'https://example.invalid/1',raw:'Synthetic change',
        item:'Fixture Brew',reagent:'Fixture Herb',old:10,new:region==='US'?40:20}]})
    }}}}}
    const env = {hosted:true,officialNews:async region => {
      calls.push(region)
      await Promise.resolve()
      return CloudRegistry.prototype.officialNews.call(registry,region)
    },referencePrices:async (region,ids) => {
      if (ids) history.push(region)
      return JSON.stringify({region,updatedAt:new Date().toISOString(),items:{}})
    }}
    const args = [{item:1},{recipe:'Fixture Brew'},{profession:'Alchemy'},{sort:'profit'},{offset:1},{focus:'cost',item:1}]
    const read = region => {
      const player = new LiveState(this.ctx,env)
      const savedRecipes = {itemNames:{1:'Fixture Brew',2:'Fixture Herb'},vendor:{1:[3000,null,0],2:[1,100,0]},
        professions:{Alchemy:{name:'Alchemy',observedAt:Date.now()/1000,learnedCount:1,recipes:[
          {spell:123,item:1,name:'Fixture Brew',min:1,max:1,mats:[[2,20]]}]}}}
      player.documents.set('snapshot',{region,characters:[{id:'fixture',savedRecipes}],markets:{}})
      return async (name,args={}) => (await player.callTool(name,args)).structuredContent
    }
    const rows = []
    for (const region of ['US','EU','CN']) {
      const ask = read(region)
      const before = [calls.length,gets.length]
      const batch = await Promise.all(args.map(a => ask('craft_plan',a)))
      const cold = [calls.length-before[0],gets.length-before[1]]
      // The same isolate can serve another account. Only regional notes are shared.
      const second = read(region)
      for (const a of args) await second('craft_plan',a)
      const flips = await second('vendor_flips')
      const roster = await second('professions',{lang:'en'})
      rows.push({region,cold,total:[calls.length-before[0],gets.length-before[1]],
        costs:[batch.at(-1).reagentCostCopper,roster.recipes.Alchemy.recipes[0].reagentCostCopper],
        flips:flips.craftAndVendor.length})
    }
    const journal = read('US')
    const stamps = []
    for (let i=0;i<2;i++) {
      checkedAt += 1000
      const result = await journal('official_news')
      stamps.push(result.feed_as_of===new Date(checkedAt).toISOString())
    }
    const memo = {rows,calls:[...calls],gets:[...gets],history,stamps}
    clearMarketNewsCache()
    const load = env.officialNews
    env.officialNews = async region => {
      const result = await load(region)
      await new Promise(resolve => setTimeout(resolve,2100))
      return result
    }
    const ask = read('US')
    const [craft,flips,cost] = await Promise.all([ask('craft_plan',{sort:'vendor'}),ask('vendor_flips'),
      ask('craft_plan',{focus:'cost',item:1})])
    const plan = craft.plans[0], flip = flips.craftAndVendor[0]
    await new Promise(resolve => setTimeout(resolve,200))
    const after = await ask('vendor_flips')
    return {...memo,slow:{calls:calls.length-memo.calls.length,gets:gets.length-memo.gets.length,
      plan:[plan.reagentCostCopper,plan.shoppingList.totalCopper,plan.verdict,plan.confidence],
      counts:[craft.counts.priced,craft.counts.profitableBuyingAll,craft.counts.vendorFlips],
      flip:[flip?.reagentCost,flip?.profitPerCraft,flip?.recommendBuy,flip?.warnings.map(w=>w.code)],
      cost:[cost.reagentCostCopper,cost.warnings.includes('recipe_unverified')],after:after.craftAndVendor.length}}
  }

  async craft(player) {
    const recipes = Array.from({length:50}, (_,i) => ({id:i+101,name:'Fixture ' + i,item:i+1,min:1,max:1,mats:[[501,1]]}))
    const savedRecipes = {vendor:{501:[0,10,0]},professions:{Alchemy:{name:'Alchemy',
      observedAt:Date.now()/1000,learnedCount:50,recipes}}}
    player.documents.set('snapshot', {region:'US',characters:[{id:'test',savedRecipes}],markets:{},auctionItems:{itemNames:{2:'Fixture Ore'}}})
    const result = await player.callTool('craft_plan', {})
    return sellQuery(result).ids
  }

  async run(hosted) {
    clearMarketNewsCache()
    const updatedAt = new Date().toISOString()
    const json = JSON.stringify({region:'US', updatedAt, items:{2:[120,100,90,0.2,5]}})
    const counts = {current:0, archive:0}
    const kv = {get: () => { counts.current++; return json }, list: () => { counts.archive++; return [] }}
    const calls = []
    const sql = {exec: (statement, ...args) => {
      counts.archive++
      calls.push(args)
      return [{item:2, samples:JSON.stringify([Math.floor(Date.now()/86400000),120,5])}]
    }}
    const fixture = {ctx:{storage:{kv,sql}}, read: () => { counts.current++; return json }}
    const object = hosted ? CloudRegistry.prototype : LiveState.prototype
    const load = (...args) => object.referencePrices.call(fixture, ...args)
    const newsCalls = []
    const news = async region => {
      newsCalls.push(region)
      const date = new Date(Date.now() - 86400000).toISOString().slice(0,10)
      const base = {region, date, section:'Alchemy', url:'https://us.forums.blizzard.com/en/wow/t/1234567/1'}
      return JSON.stringify({market:[
        {...base, kind:'reagent_quantity', raw:'Test hotfix', item:'Fixture 0', reagent:'Gromsblood', old:30, new:20, ratio:2/3},
        {...base, kind:'supply', raw:'More herbs', item:'herbs', ratio:2},
      ]})
    }
    const env = hosted ? {hosted:true, referencePrices:load, officialNews:news} : {LIVE:{
      idFromName: name => name, get: name => ({referencePrices:load, officialNews: () => news(name.slice(-2))})}}
    const player = new LiveState(this.ctx, env)
    player.documents.set('snapshot', {region:'US',characters:[{id:'test'}],markets:{},auctionItems:{itemNames:{2:'Fixture Ore'}}})
    clearReferenceCache()
    const ask = async (name, args = {}) => (await player.callTool(name,args)).structuredContent
    await ask('character', {section:'stats'})
    await ask('quests')
    if (hosted) await ask('whoami')
    const unrelated = {...counts}
    const price = await ask('price', {item:'2'})
    await ask('price_history', {item:'2', days:1})
    await ask('professions')
    await ask('vendor_flips')
    await ask('inventory_lookup', {item:'2'})
    const ordinary = {...counts}
    clearReferenceCache()
    await ask('price', {item:'2'})
    const evicted = {...counts}
    const candidates = await this.craft(player)
    const craftCalls = calls.splice(0)
    const snap = player.documents.get('snapshot')
    snap.auctionItems.itemNames[501] = 'Gromsblood'
    for (const args of [{item:1},{recipe:'Fixture 0'},{profession:'Alchemy'},{sort:'profit'},{offset:1}]) {
      await ask('craft_plan',args)
    }
    const cost = await ask('craft_plan',{focus:'cost',item:1})
    const filtered = {history:calls.length, news:newsCalls.length,
      cost:[cost.status,cost.reagentCostCopper,cost.warnings.includes('recipe_changed')]}
    const report = (await ask('craft_plan')).sellRecommendations
    const reportCalls = calls.splice(0)
    await ask('price_history', {item:'unknown', days:7})
    const named = await ask('price_history', {item:'Fixture Ore', days:7})
    const numbered = await ask('price_history', {item:'2', days:30})
    return {unrelated,ordinary,evicted,craftCalls,filtered,reportCalls,newsCalls,report,candidates:candidates.length,comparison:price.regionReference?.trend?.vsHistoricalPercent,
      named:named.regionReference?.history?.[0]?.marketValue, numbered:numbered.regionReference?.history?.[0]?.marketValue, calls}
  }

  async measure(size) {
    const {storage} = this.ctx
    const {sql, kv} = storage
    let cost
    const measured = {exec(statement, ...params) {
      const cursor = sql.exec(statement, ...params)
      const rows = cursor.toArray()
      cost.reads += cursor.rowsRead
      cost.writes += cursor.rowsWritten
      cost.statements++
      return Object.assign(rows, {toArray: () => rows})
    }}
    const store = {
      meta: region => kv.get('reference-meta:' + region),
      mark: () => { throw Error('unexpected failed or duplicate scan') },
      save: (region, json, meta, daily) => storage.transactionSync(() => {
        cost.transactions++
        kv.put('reference:' + region, json)
        kv.put('reference-meta:' + region, meta)
        saveReferenceDay(measured, region, daily)
      }),
    }
    const reset = () => cost = {reads:0,writes:0,statements:0,transactions:0}
    const totals = []
    const player = new LiveState(this.ctx, {hosted:true})
    const ids = (await this.craft(player)).filter(id => id <= 50) // the archive fixture holds the products only
    const start = sql.databaseSize
    for (const region of ['US','EU']) {
      const n = region === 'US' ? size : size - 2
      const base = Date.UTC(2026, 9, 1, 8)
      let now
      for (let d = 0; d < 36; d++) {
        reset()
        now = base + d * 86400000
        const asOf = new Date(now).toISOString()
        const csv = ['itemId,marketValue,historical,avgSalePrice,saleRate,soldPerDay,updatedAt']
        for (let i = 1; i <= n; i++) csv.push([i,10000+i+d,9900+i,9800+i,0.25,12.375,asOf].join(','))
        const result = await refreshReferencePrices({store, regions:[region], now,
          fetchImpl: async () => new Response(csv.join('\n'))})
        if (result[region] !== 'stored') throw Error('Archive write failed')
      }
      const steadyDay = cost
      const snapshot = kv.get('reference:' + region)
      const doc = JSON.parse(snapshot)
      const stored = sql.exec('SELECT count(*) AS items, sum(length(samples)) AS bytes FROM reference_history WHERE region=?',region).one()
      reset()
      let payload
      const source = await withReferenceHistory({region, doc, load:(key,items) => {
        payload = readReferenceHistory(measured,key,items)
        return payload
      }},ids)
      const reference = referenceLookup(source, now / 1000, 64)
      for (const id of ids) {
        if (reference.regionHistory(id,35).length !== 35 || reference.regionTrend(id).change30d === null) throw Error('Missing candidate')
      }
      totals.push({region, ...stored, current:snapshot.length, steadyDay, candidates:cost,
        samplesRead: Object.values(payload).reduce((n,text) => n + text.length, 0),
        jsonBytes: JSON.stringify(payload).length, databaseBytes:sql.databaseSize - start})
    }
    // Measure the self-hosted snapshot separately, after taking the hosted database sizes.
    // Its text primary key can incur index reads in addition to the returned chunk rows.
    const self = {ctx:{storage:{sql:measured}},read:LiveState.prototype.read}
    for (const total of totals) {
      const snapshot = kv.get('reference:' + total.region)
      player.replace('t' + total.region, snapshot)
      reset()
      const value = LiveState.prototype.referencePrices.call(self, total.region)
      if (value !== snapshot) throw Error('Self-hosted snapshot did not round trip')
      total.selfCold = {...cost, chunks:Math.ceil(value.length / 32768)}
    }
    return totals
  }
}
export default {async fetch(req,env) {
  const url = new URL(req.url)
  if (url.pathname === '/measure') {
    const probe = env.PROBE.get(env.PROBE.idFromName('measure'))
    return Response.json(await probe.measure(Number(url.searchParams.get('size'))))
  }
  const id = env.PROBE.idFromName('synthetic')
  if (url.pathname === '/initial') return Response.json(await env.PROBE.get(id).initialCraft())
  if (url.pathname === '/filtered') return Response.json(await env.PROBE.get(id).filteredReads())
  return Response.json(await env.PROBE.get(id).run(req.url.endsWith('/hosted')))
}}
`
const bundle = await build({stdin:{contents:source,resolveDir:root}, bundle:true, write:false, format:'esm',
  external:['cloudflare:workers'], logLevel:'error'})
const mf = new Miniflare(convertV4MiniflareOptions({script:bundle.outputFiles[0].text, modules:true,
  compatibilityDate:'2025-06-01', durableObjects:{PROBE:{className:'Probe',useSQLite:true}},
  outboundService: () => { throw Error('unexpected upstream request') }}))
try {
  const initial = await (await mf.dispatchFetch('https://fixture.invalid/initial')).json()
  assert.deepEqual(initial.map(({content,structuredContent:craft}) => {
    assert.deepEqual(JSON.parse(content[0].text),craft)
    const {changesBasis,stable} = craft.sellRecommendations
    const pick = stable.find(row => row.item===1)
    return [changesBasis,pick?.verdict,pick?.recommendBuy!==false,craft.plans[0].verdict,craft.counts.profitableBuyingAll]
  }), ['bundled_official_notes','bundled_official_notes','bundled_official_notes','cached_official_notes']
    .map(basis => [basis,'仅供比较。',false,'buy_craft_auction',1]),
    'legacy, null and empty hosted registries should keep priced comparisons without authorizing purchases with an unknown balance alongside an explicit empty market')
  const memo = await (await mf.dispatchFetch('https://fixture.invalid/filtered')).json()
  assert.deepEqual(memo.rows, [
    {region:'US',cold:[1,1],total:[1,1],costs:[null,null],flips:0},
    {region:'EU',cold:[1,1],total:[1,1],costs:[2000,2000],flips:1},
    {region:'CN',cold:[0,0],total:[0,0],costs:[2000,2000],flips:1},
  ],'six concurrent filtered reads and their repeats must share a single regional registry read')
  assert.deepEqual(memo.history,[])
  assert.deepEqual(memo.stamps,[true,true],'journal checks stay independent of the market memo')
  assert.deepEqual(memo.calls,['US','EU','US','US'])
  assert.deepEqual(memo.gets,memo.calls.map(region=>'official-news:'+region))
  console.log('Filtered craft, flips and professions share one market read per US/EU region and none for CN.')
  assert.deepEqual(memo.slow,{calls:1,gets:1,plan:[2000,2000,'verify_recipe','low'],counts:[1,0,0],
    flip:[2000,1000,false,['recipe_unverified','vendor_price_unconfirmed']],cost:[2000,true],after:0},
    'a 2100ms hosted correction must keep estimates unverified until the late success suppresses the losing flip')
  for (const kind of ['hosted','self-hosted']) {
    const response = await mf.dispatchFetch('https://fixture.invalid/' + kind)
    const result = await response.json()
    assert.equal(result.comparison, 20)
    assert.equal(result.candidates, 51, 'fifty items and the vendor reagent, whose catalog price is checked against the auction house')
    assert.equal(result.craftCalls.length, 1, kind + ' loads one indexed batch')
    assert.ok(result.craftCalls[0].length <= 65)
    assert.deepEqual(result.filtered.cost, ['partial',null,true],kind+' B2 exact costs use the cached hotfix')
    assert.equal(result.filtered.history,0)
    assert.equal(result.filtered.news,1)
    assert.deepEqual(result.newsCalls,['US'])
    assert.equal(result.reportCalls.length, 1)
    assert.equal(result.report.changesBasis, 'cached_official_notes')
    assert.deepEqual(result.report.impactChains.map(c => c.kind), ['reagent_quantity','supply'])
    assert.ok(result.report.impactChains.every(c => c.url.endsWith('/1234567/1')))
    assert.deepEqual(result.unrelated, {current:0, archive:0})
    assert.deepEqual(result.ordinary, {current:1, archive:0}, kind + ' ordinary reads must not touch history')
    assert.deepEqual(result.evicted, {current:2, archive:0})
    assert.deepEqual(result.calls, [[2,'US'],[2,'US']])
    assert.equal(result.named, 120)
    assert.equal(result.numbered, 120)
  }
  console.log('Ordinary and evicted hosted/self-hosted reads skip reference history.')
  const size = process.argv.includes('--measure') ? 8025 : 300
  const response = await mf.dispatchFetch('https://fixture.invalid/measure?size=' + size)
  const results = await response.json()
  console.log(JSON.stringify(results))
  for (const sample of results) {
    assert.equal(sample.steadyDay.transactions, 1)
    assert.equal(sample.steadyDay.writes, sample.items)
    assert.equal(sample.candidates.statements, 1)
    assert.equal(sample.candidates.reads, 50)
    assert.equal(sample.candidates.writes, 0)
    assert.equal(sample.selfCold.statements, 1)
    assert.equal(sample.selfCold.writes, 0)
    assert.equal(sample.selfCold.chunks, Math.ceil(sample.current / 32768))
    assert.ok(sample.samplesRead < 50 * 500, 'avoid repeating a calendar date for every price in the series')
  }
} finally { await mf.dispose() }
