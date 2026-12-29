// node tests/check-tsm.mjs: optional TradeSkillMaster region reference prices. Synthetic data only.
// The file is parsed compactly, downloaded at most once per daily update, looked up one item at a time,
// credited wherever it appears, never replaces the player's own quote, and its absence breaks nothing.
import assert from 'node:assert/strict'
import {assembleState, callTool as compactCallTool, instructions} from '../server/mcp-core.mjs'
import {expanded} from './provenance.mjs'
import {resolveTool, tools} from '../server/tool-query.mjs'
import {liveTools} from '../server/live-tools.mjs'
import {
  MAX_REFERENCES_PER_CALL, REFERENCE_CREDIT, REFERENCE_LINK, USER_AGENT, cachedReference, clearReferenceCache,
  parseReferenceCsv, referenceLookup, referenceRegion, referenceUrl, refreshReferencePrices,
} from '../server/reference-prices.mjs'
const callTool = expanded(compactCallTool)

const HOUR = 3600_000
const header = 'itemId,name,marketValue,historical,avgSalePrice,saleRate,soldPerDay,updatedAt'
const csv = (at, rows) => [header, ...rows.map(r => [...r, at].join(','))].join('\n') + '\n'
const ORE = 2, BOOK = 18361, ONLY_TSM = 70001, ZERO = 70002
const day1 = '2026-12-08T08:00:00Z', day2 = '2026-12-09T08:00:00Z'
const sample = csv(day1, [
  [ORE, 'Fixture Ore', 120, 110, 100, 0.5, 40.25],
  [BOOK, '"Fixture ""Quoted"", Book"', 31000, 30000, 29000, 0.04, 0.3],
  [ONLY_TSM, '', 5000, 4800, 4500, 0.2, 1.5],
  [ZERO, 'Never Sold', 0, 0, 0, 0, 0],
  ['bad', 'Broken Row', 1, 1, 1, 1, 1],
])

// --- Parsing: quoted names with commas and doubled quotes, empty names, junk rows; unknown formats are rejected.
const parsed = parseReferenceCsv(sample)
assert.equal(parsed.updatedAt, new Date(day1).toISOString())
assert.deepEqual(parsed.items[ORE], [120, 110, 100, 0.5, 40.25])
assert.deepEqual(parsed.items[BOOK], [31000, 30000, 29000, 0.04, 0.3])
assert.deepEqual(parsed.items[ONLY_TSM], [5000, 4800, 4500, 0.2, 1.5])
assert.ok(!Object.hasOwn(parsed.items, ZERO) && !Object.hasOwn(parsed.items, 'bad'))
assert.ok(!JSON.stringify(parsed).includes('Fixture'), 'names are not stored')
assert.equal(parseReferenceCsv('itemId,price\n1,2\n'), null)
assert.equal(parseReferenceCsv(''), null)
assert.equal(parseReferenceCsv(header + '\n'), null)
const invalidStamp = parseReferenceCsv(sample + '9001,Undated,200,190,180,0.5,4,invalid\n')
assert.equal(invalidStamp.items[9001], undefined, 'an undated price cannot inherit another item’s scan time')
const missingSales = parseReferenceCsv(csv(day1, [[1, '', 200, 190, 180, ' ', ' ']]))
assert.deepEqual(missingSales.items[1].slice(3), [null, null])

// Trends work immediately, even on a pre-history cached file. No inferred prices or sales.
const clock = Date.parse(day1) / 1000
const reader = referenceLookup({region: 'EU', doc: parsed}, clock, 1)
const trend = reader.regionTrend(ORE)
assert.deepEqual([trend.source, trend.as_of, trend.region, trend.marketValue, trend.historical, trend.vsHistoricalPercent,
  trend.soldPerDay, trend.saleRate], ['TradeSkillMaster', parsed.updatedAt, 'EU', 120, 110, 9.09, 40.25, 0.5])
assert.equal(trend.change7d, null)
assert.equal(reader.regionTrend(BOOK), null, 'trends share the per-call item cap')
assert.equal(reader.full(ORE).marketValue, 120)
assert.equal(referenceLookup({region: 'EU', doc: parsed}, clock + 15 * 86400).regionTrend(ORE), null)
assert.equal(referenceLookup({region: 'CN', doc: parsed}, clock).regionTrend(ORE), null)
const sparse = referenceLookup({doc: parseReferenceCsv(csv(day1, [
  [1, '', 150, 0, 10, '', ''], [2, '', 0, 100, 10, 0, 0], [3, '', 100, 200, 10, 0, 0],
]))}, clock)
assert.equal(sparse.regionTrend(1).vsHistoricalPercent, null)
assert.equal(sparse.regionTrend(1).soldPerDay, null)
assert.equal(sparse.regionTrend(2).vsHistoricalPercent, null)
assert.equal(sparse.regionTrend(3).vsHistoricalPercent, -50)
assert.equal(sparse.regionTrend(3).soldPerDay, 0)

// --- Region: the uploaded region decides, then the Armory link; US by default.
assert.equal(referenceRegion(undefined, null), 'US')
assert.equal(referenceRegion('EU'), 'EU')
assert.equal(referenceRegion(null, 'eu'), 'EU')
assert.equal(referenceRegion('US', 'EU'), 'US')
assert.equal(referenceRegion(null, 'cn'), 'CN')
assert.equal(referenceUrl('EU'), 'https://public-data.tradeskillmaster.com/forever/eu/region/items.csv')

// --- Download gating with a counting mock fetch and an in-memory store.
function memoryStore() {
  const metas = new Map(), docs = new Map()
  return {metas, docs, saves: 0,
    meta: region => metas.get(region) ?? null,
    mark(region, meta) { metas.set(region, meta) },
    save(region, json, meta) { this.saves++; docs.set(region, json); metas.set(region, meta) }}
}
const calls = []
let upstream = {US: sample, EU: sample}, failing = false
const fetchImpl = async (url, init) => {
  calls.push([url, init?.headers?.['User-Agent']])
  if (failing) throw Error('synthetic network failure')
  const region = url.includes('/eu/') ? 'EU' : 'US'
  return new Response(upstream[region], {headers: {'Content-Type': 'text/csv'}})
}
const logs = []
const log = message => logs.push(message)
const store = memoryStore()
const t0 = Date.parse('2026-12-09T09:00:00Z')
assert.deepEqual(await refreshReferencePrices({store, fetchImpl, now: t0, log}), {US: 'stored', EU: 'stored'})
assert.equal(calls.length, 2)
assert.ok(calls.every(([, agent]) => agent === USER_AGENT), 'polite User-Agent on every download')
assert.deepEqual(calls.map(([url]) => url), [referenceUrl('US'), referenceUrl('EU')])
const stored = JSON.parse(store.docs.get('US'))
assert.deepEqual([stored.region, stored.updatedAt, stored.items[ORE]], ['US', parsed.updatedAt, [120, 110, 100, 0.5, 40.25]])
// Every 30-minute cron in the next 20 hours does nothing.
for (let i = 1; i <= 39; i++) await refreshReferencePrices({store, fetchImpl, now: t0 + i * HOUR / 2, log})
assert.equal(calls.length, 2, 'at most one download per region per day')
// After a day the file is checked again; the same upstream scan is not stored again.
assert.deepEqual(await refreshReferencePrices({store, fetchImpl, now: t0 + 21 * HOUR, log}), {US: 'unchanged', EU: 'unchanged'})
assert.deepEqual([calls.length, store.saves], [4, 2])
// The check came before the day's file. It is repeated after an hour, not after another 20.
await refreshReferencePrices({store, fetchImpl, now: t0 + 23 * HOUR, log})
assert.equal(calls.length, 4)
{
  const early = memoryStore(), sent = []
  let body = sample, modified = 'Wed, 09 Dec 2026 08:54:00 GMT'
  const dated = async (url, init) => {
    sent.push(init.headers['If-Modified-Since'] ?? null)
    return init.headers['If-Modified-Since'] === modified ? new Response(null, {status: 304})
      : new Response(body, {headers: {'Last-Modified': modified}})
  }
  const run = hours => refreshReferencePrices({store: early, fetchImpl: dated, now: t0 + hours * HOUR, regions: ['US'], log})
  assert.deepEqual(await run(0), {US: 'stored'})
  assert.deepEqual(await run(20), {US: 'unchanged'})
  assert.deepEqual(await run(20.5), {US: 'fresh'})
  body = csv(day2, [[ORE, 'Fixture Ore', 130, 115, 105, 0.5, 41]]); modified = 'Thu, 10 Dec 2026 08:54:00 GMT'
  assert.deepEqual(await run(21), {US: 'stored'}, 'a file published after the first check is read an hour later')
  assert.deepEqual(sent, [null, 'Wed, 09 Dec 2026 08:54:00 GMT', 'Wed, 09 Dec 2026 08:54:00 GMT'])
  assert.deepEqual(await run(40), {US: 'fresh'}, 'a new file starts the daily wait again')
}
{
  // The source publishes each file a day after its own timestamp, up to an hour or two early or late.
  // The newest file that exists is never called stale, whatever minute the hourly job runs.
  const published = [0, 24.2, 49.5, 72.3, 96, 121.4].map(hours => t0 + hours * HOUR)
  const daily = memoryStore(), requests = []
  const source = at => async (url, init) => {
    const file = published.findLast(time => time <= at), modified = new Date(file).toUTCString()
    requests.push(at)
    return init.headers['If-Modified-Since'] === modified ? new Response(null, {status: 304})
      : new Response(csv(new Date(file - 24 * HOUR).toISOString(), [[ORE, 'Fixture Ore', 130, 115, 105, 0.5, 41]]), {headers: {'Last-Modified': modified}})
  }
  for (let at = t0 + 0.6 * HOUR; at < t0 + 130 * HOUR; at += HOUR) {
    await refreshReferencePrices({store: daily, fetchImpl: source(at), now: at, regions: ['US'], log})
    const row = referenceLookup({region: 'US', doc: JSON.parse(daily.docs.get('US'))}, at / 1000).regionTrend(ORE)
    assert.equal(row.stale, undefined, `stale ${((at - t0) / HOUR).toFixed(1)} hours in`)
  }
  assert.ok(requests.length < 6 * 9, 'a few conditional requests a day: ' + requests.length)
}
// A new upstream scan the next day replaces the copy.
upstream = {US: csv(day2, [[ORE, 'Fixture Ore', 130, 115, 105, 0.5, 41]]), EU: sample}
assert.deepEqual(await refreshReferencePrices({store, fetchImpl, now: t0 + 42 * HOUR, log}), {US: 'stored', EU: 'unchanged'})
assert.equal(JSON.parse(store.docs.get('US')).items[ORE][0], 130)
// A failure is logged, keeps the previous copy and waits before retrying.
failing = true
const before = store.docs.get('US')
assert.deepEqual(await refreshReferencePrices({store, fetchImpl, now: t0 + 63 * HOUR, log}), {US: 'failed', EU: 'failed'})
assert.ok(logs.some(line => /download failed/.test(line)))
assert.equal(store.docs.get('US'), before)
const attempts = calls.length
await refreshReferencePrices({store, fetchImpl, now: t0 + 64 * HOUR, log})
assert.equal(calls.length, attempts, 'no retry storm after a failure')
// An unexpected format or HTTP error is a failure too, never stored.
failing = false
const broken = memoryStore()
await refreshReferencePrices({store: broken, fetchImpl: async () => new Response('<html>moved</html>'), now: t0, log})
await refreshReferencePrices({store: memoryStore(), fetchImpl: async () => new Response('', {status: 503}), now: t0, log})
assert.equal(broken.docs.size, 0)
// A store that throws does not escape the scheduled job.
await refreshReferencePrices({store: {meta: () => { throw Error('storage offline') }}, fetchImpl, now: t0, log})

// --- Per-isolate memory: storage is read once per hour per region, not on every call.
clearReferenceCache()
let loads = 0
const loader = async () => { loads++; return before }
for (let i = 0; i < 5; i++) await cachedReference('US', loader, t0 + i * 60_000)
assert.equal(loads, 1)
await cachedReference('US', loader, t0 + 2 * HOUR)
assert.equal(loads, 2)
assert.equal((await cachedReference('EU', async () => { throw Error('offline') }, t0)), null)
clearReferenceCache()

// Concurrent cold reads share one storage load per region.
const coldReads = []
let releaseCold
const blocked = new Promise(resolve => { releaseCold = resolve })
const coldLoader = async region => { coldReads.push(region); await blocked; return before }
const parallel = ['US', 'US', 'EU', 'EU'].map(region => cachedReference(region, coldLoader, t0))
await Promise.resolve()
try { assert.deepEqual(coldReads, ['US', 'EU']) }
finally { releaseCold(); await Promise.all(parallel) }
clearReferenceCache()

// A timeout keeps the old document and the existing retry window. Shorten the real abort signal for the fixture.
const originalTimeout = AbortSignal.timeout
let timeoutMs, sawAbort = false
AbortSignal.timeout = ms => { timeoutMs = ms; return originalTimeout(5) }
const storedBeforeTimeout = store.docs.get('US')
const keepAlive = setTimeout(() => {}, 100)
try {
  assert.deepEqual(await refreshReferencePrices({store, now: t0 + 70 * HOUR, regions: ['US'], log,
    fetchImpl: async (url, init) => {
      assert.ok(init.signal instanceof AbortSignal)
      await new Promise((resolve, reject) => init.signal.addEventListener('abort', () => {
        sawAbort = true; reject(init.signal.reason)
      }, {once: true}))
    }}), {US: 'failed'})
  assert.ok(timeoutMs > 0 && timeoutMs <= 30_000)
  assert.equal(sawAbort, true)
  assert.equal(store.docs.get('US'), storedBeforeTimeout)
  assert.equal(store.metas.get('US').ok, false)
} finally { AbortSignal.timeout = originalTimeout; clearTimeout(keepAlive) }

// --- Tools: the reference sits beside the player's own quote, never replaces it, and always carries the credit.
const DAY = 86400
const now = Date.parse('2026-12-09T20:00:00Z') / 1000
const owner = 'fixture-owner'
const twoDaysAgo = new Date((now - 2 * DAY) * 1000).toISOString().slice(0, 10)
const scan = {at: now - 600, market: 'faction', items: [[ORE, 100, 4, 4, 100, [[100, 4]]]], ref: []}
const snapshot = {region: 'US', characters: [{id: owner, market: 'm', savedRecipes: {vendor: {}}}], markets: {m: {[BOOK]: {copper: 29400, scanDay: twoDaysAgo}}}}
const many = Array.from({length: 60}, (_, i) => 80000 + i)
const live = {currentCharacter: owner, heartbeat: {at: now}, characters: {[owner]: {
  sections: {ahScan: {data: scan}, bags: {eventTime: now, data: {items: []}}},
  recipes: {Tailoring: {eventTime: now, source: 'general.log', data: {recipes: [
    {id: 1, name: 'Fixture Cloak', item: 90001, min: 1, max: 1, mats: [[ORE, 2], [BOOK, 1], [ONLY_TSM, 1]]},
    // A synthetic recipe with far more distinct reagents than any answer may price from the reference table.
    ...many.map((id, i) => ({id: 100 + i, name: 'Fixture Bolt ' + i, item: 91000 + i, min: 1, max: 1, mats: [[id, 1]]})),
  ]}}}, events: [], errors: [], unavailable: {}}}}
const bigDoc = {...stored, updatedAt: '2026-12-09T08:00:00.000Z',
  items: {...stored.items, ...Object.fromEntries(many.map(id => [id, [700, 700, 650, 0.3, 2]]))}}
const withReference = (doc = bigDoc, region = 'US') => assembleState(snapshot, live, null, {referencePrices: {region, doc}})
const run = (name, args, input = withReference()) => callTool(name, args, input, now).structuredContent
const credited = ref => {
  assert.equal(ref.source, 'TradeSkillMaster')
  assert.equal(ref.credit, REFERENCE_CREDIT)
  assert.equal(ref.link, REFERENCE_LINK)
  assert.equal(REFERENCE_CREDIT, 'Pricing data from TradeSkillMaster')
}

// price_history: a current player quote stays the quote; the reference is separate and has no stale note.
const fresh = run('price_history', {item: String(ORE)})
assert.equal(fresh.series.faction.quote.copper, 100)
assert.equal(fresh.series.faction.quote.kind, 'lowest')
credited(fresh.regionReference)
assert.equal(fresh.regionReference.trend.vsHistoricalPercent, 9.09)
assert.match(fresh.regionReference.trend.basis, /60-day.*percent.*coefficient of variation.*seven/i)
assert.equal(fresh.regionReference.trend.as_of, bigDoc.updatedAt)
assert.equal(fresh.regionReference.trend.src, 'TradeSkillMaster')
assert.deepEqual([fresh.regionReference.region, fresh.regionReference.marketValue, fresh.regionReference.soldPerDay], ['US', 120, 40.25])
assert.equal(fresh.regionReference.note, undefined)
assert.ok(fresh.regionReference.ageHours >= 0)
assert.ok(fresh.evidence.some(row => row.src === 'TradeSkillMaster region prices'))
// A stale last_seen quote keeps its stale label, and the reference says it is not a current listing.
const stale = run('price_history', {item: String(BOOK)})
assert.equal(stale.series.faction.quote.kind, 'last_seen')
assert.equal(stale.series.faction.quote.copper, 29400)
credited(stale.regionReference)
assert.match(stale.regionReference.note, /region-wide.*not a current listing/i)

// price: Auctionator's saved minimum stays the answer; the reference sits beside it.
const saved = run('price', {item: String(BOOK)})
assert.equal(saved.copper, 29400)
credited(saved.regionReference)
assert.match(saved.regionReference.note, /not a current listing/)
// An item the player never saw: no quote, the reference with the note.
const unseen = run('price', {item: String(ONLY_TSM)})
assert.equal(unseen.status, 'unknown')
credited(unseen.regionReference)
assert.equal(unseen.regionReference.marketValue, 5000)
assert.match(unseen.regionReference.note, /not a current listing/)
const current = run('price', {item: String(ORE)})
assert.equal(current.houses.faction.copper, 100)
assert.equal(current.regionReference.note, undefined)

// EU players get the EU copy.
assert.equal(run('price_history', {item: String(ORE)}, withReference(bigDoc, 'EU')).regionReference.region, 'EU')

// professions and craft_plan: per-reagent lines beside the observed price, costs unchanged, one credited summary.
const prof = run('professions', {lang: 'en'})
const cloak = prof.recipes.Tailoring.recipes.find(r => r.name === 'Fixture Cloak')
const oreLine = cloak.reagents.find(m => m.item === ORE)
assert.deepEqual([oreLine.unitCopper, oreLine.unitSource, oreLine.lineCopper], [100, 'auction', 200])
assert.equal(oreLine.regionReference.marketValue, 120)
assert.match(oreLine.regionReference.scope, /Forever US region/)
assert.equal(oreLine.regionReference.as_of, prof.regionReference.as_of)
assert.match(prof.regionReference.scope, /Forever US region/)
assert.match(run('price_history', {item: String(ORE)}, withReference(bigDoc, 'EU')).regionReference.scope, /Forever EU region/)
assert.equal(oreLine.regionReference.note, undefined)
assert.match(cloak.reagents.find(m => m.item === ONLY_TSM).regionReference.note, /not a current listing/)
assert.equal(cloak.reagents.find(m => m.item === ONLY_TSM).unitCopper, null, 'a reference price is never a unit cost')
assert.equal(cloak.reagentCostCopper, null)
credited(prof.regionReference)
const plan = run('craft_plan', {recipe: 'Fixture Cloak'}).plans[0]
const planOre = plan.reagents.find(m => m.item === ORE)
assert.equal(planOre.auction.copper, 100)
assert.equal(planOre.regionReference.marketValue, 120)
assert.ok(plan.missingPrices.includes(ONLY_TSM), 'reference prices never fill a missing price')
credited(run('craft_plan', {recipe: 'Fixture Cloak'}).regionReference)

// No bulk output: no answer lists more than the per-call cap of reference prices, whatever the view.
const countReferences = value => JSON.stringify(value).split('"marketValue"').length - 1
assert.ok(countReferences(prof) <= MAX_REFERENCES_PER_CALL, 'professions caps reference lines')
assert.ok(countReferences(prof) > 3)
const lastBolt = run('professions', {offset: many.length})
assert.equal(lastBolt.recipes.Tailoring.recipes[0].reagents[0].regionReference?.marketValue, 700)
assert.equal(lastBolt.regionReference.items, 1)
credited(lastBolt.regionReference)
for (const group of tools) {
  for (const view of group.inputSchema.properties.view.enum ?? []) {
    const name = resolveTool(group.name, {view})
    let out
    try { out = run(name, {}) } catch { continue }
    assert.ok(countReferences(out) <= MAX_REFERENCES_PER_CALL, `${group.name}/${view} stays a per-item lookup`)
  }
}

// Missing, failed or stopped data: no reference, and every price tool still answers from the player's data.
for (const input of [assembleState(snapshot, live, null), withReference(null),
  withReference({...bigDoc, updatedAt: '2026-11-01T00:00:00Z'})]) {
  const h = run('price_history', {item: String(ORE)}, input)
  assert.equal(h.regionReference, undefined)
  assert.equal(h.series.faction.quote.copper, 100)
  assert.equal(run('price', {item: String(BOOK)}, input).copper, 29400)
  const p = run('professions', {lang: 'en'}, input)
  assert.ok(!JSON.stringify(p).includes('TradeSkillMaster'))
  assert.equal(p.recipes.Tailoring.recipes.find(r => r.name === 'Fixture Cloak').reagents[0].unitCopper, 100)
  assert.ok(run('craft_plan', {recipe: 'Fixture Cloak'}, input).plans.length)
}
// Two days without an update: still shown, marked stale.
assert.equal(run('price_history', {item: String(ORE)}, withReference({...bigDoc, updatedAt: '2026-12-06T00:00:00Z'})).regionReference.stale, true)

// Turnover: with no own sales or market drops, the region soldPerDay is the labelled, credited fallback for profit per day.
const RING = 90002
const ringSnapshot = structuredClone(snapshot)
ringSnapshot.characters[0].savedRecipes.vendor = {[RING]: [1, null, 0]}
const ringLive = structuredClone(live)
ringLive.characters[owner].sections.ahScan.data.items.push([RING, 1000, 3, 3, 1000, [[1000, 3]]])
ringLive.characters[owner].recipes.Tailoring.data.recipes = [{id: 2, name: 'Fixture Ring', item: RING, min: 1, max: 1, mats: [[ORE, 1]]}]
const ringDoc = {...bigDoc, items: {...bigDoc.items, [RING]: [900, 900, 850, 0.2, 2.5]}}
const ringRun = doc => callTool('craft_plan', {recipe: 'Fixture Ring'}, assembleState(ringSnapshot, ringLive, null,
  doc ? {referencePrices: {region: 'US', doc}} : {}), now).structuredContent
const ring = ringRun(ringDoc)
assert.deepEqual([ring.plans[0].salesBasis, ring.plans[0].salesPerDay, ring.plans[0].profitPerUnitCopper, ring.plans[0].profitPerDayCopper],
  ['region_reference', 2.5, 849, 2123]) // 1 copper of deposit risk per unit, as in the sell report
credited(ring.regionReference)
const busyDoc = {...ringDoc, items: {...ringDoc.items, [RING]: [900, 900, 850, 0.2, 8300]}}
const busyRing = callTool('craft_plan', {}, assembleState(ringSnapshot, ringLive, null,
  {referencePrices: {region: 'US', doc: busyDoc}}), now).structuredContent
assert.deepEqual([busyRing.plans[0].salesBasis, busyRing.plans[0].salesPerDay, busyRing.plans[0].profitPerDayCopper],
  ['region_reference', 3, 2547])
assert.match(busyRing.regionReference.about, /cap.*3 units.*day/i)
assert.equal(busyRing.sellRecommendations.items[0].liquidity.salesPerDay, null)
assert.equal(busyRing.sellRecommendations.items[0].profitPerDayCopper, null)
const noRing = ringRun(null)
assert.deepEqual([noRing.plans[0].salesBasis, noRing.plans[0].salesPerDay, noRing.plans[0].profitPerDayCopper], ['none', null, null])
assert.equal(noRing.regionReference, undefined)

// The descriptions and server instructions tell the assistant about the reference and its credit.
for (const name of ['price_history', 'professions', 'craft_plan']) {
  assert.match(liveTools.find(t => t.name === name).description, /TradeSkillMaster/)
}
assert.match(tools.find(t => t.name === 'economy').description, /TradeSkillMaster/)
assert.match(instructions, /Pricing data from TradeSkillMaster/)
assert.match(instructions, /tradeskillmaster\.com/)
assert.match(instructions, /turnover first/)
assert.match(instructions, /Never ask for a realm/)
assert.ok(!/endorse|official/i.test(liveTools.find(t => t.name === 'price_history').description.match(/TradeSkillMaster[^.]*/)[0]))
console.log('tsm reference prices ok')
