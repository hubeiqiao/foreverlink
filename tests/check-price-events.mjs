import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {dispatchMcp} from '../server/worker.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {parseTopic} from '../server/forever-news.mjs'
import {assertTraceable} from './provenance.mjs'

const now = Date.parse('2026-12-20T12:00:00Z') / 1000
const id = 'fixture', raw = 81001, oil = 81002, brew = 81003
const day = Math.floor(now / 86400)
const names = {[raw]: 'Fixture Root', [oil]: 'Fixture Oil', [brew]: 'Fixture Brew'}
const base = 'https://us.forums.blizzard.com'
const url = n => base + '/en/wow/t/12345/' + n
const change = (item, date, n) => ({item: names[item], region: 'US', section: 'Alchemy', date, url: url(n),
  raw: names[item] + ' now lasts 20 minutes (was 10 minutes).', kind: 'duration', old: 600, new: 1200, unit: 'seconds'})
const lot = (item, p) => [item, p, 50, 50, p, [[p, 50]]]
const capture = data => ({source: 'fixture', eventTime: now - 60, data})
const recipe = (item, input) => ({item, id: item + 10, name: names[item], min: 1, max: 1, mats: [[input, 1]]})
function fixture() {
  const snapshot = {region: 'US', characters: [{id, faction: 'Alliance'}], markets: {},
    auctionItems: {itemNames: {...names}, itemNamesZh: {[oil]: '样品油'}, vendor: {[oil]: [1, null, 0], [brew]: [1, null, 0]}}}
  const c = {sections: {bags: capture({items: [[oil, 3]]}), ahScan: capture({market: 'faction', at: now - 60,
    items: [lot(raw, 100), lot(oil, 300), lot(brew, 1000)]})},
    recipes: {Alchemy: capture({recipes: [recipe(oil, raw), recipe(brew, oil)]})}}
  const live = {currentCharacter: id, characters: {[id]: c}, priceHistory: {[id]: {faction: {
    [oil]: [[day - 7, 100, 100, 40], [day, 300, 300, 20]]}}}}
  const market = [change(raw, '2026-12-18', 1), change(oil, '2026-12-19', 2), change(brew, '2026-12-17', 3),
    change(oil, '2026-12-19', 2), change(oil, '2026-12-21', 4), change(oil, '2026-11-13', 5),
    {...change(oil, '2026-12-20', 6), region: 'EU'}]
  const referencePrices = {region: 'US', doc: {region: 'US', updatedAt: new Date(now * 1000).toISOString(),
    items: {[oil]: [300, 200, 250, 0.1, 2]}}}
  return assembleState(snapshot, live, null, {news: {market}, referencePrices})
}
const read = (input, args) => callTool('price_history', {item: oil, ...args}, input, now).structuredContent

test('history links only in-window regional events, newest first with the changed item relative to the query', async () => {
  const state = fixture()
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'economy', arguments: {view: 'history', item: '样品油', lang: 'zh', days: 7}}},
  'https://fixture.example', {}, {state, now})
  const {result} = await response.json()
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  const {marketEvents, series} = result.structuredContent
  assert.deepEqual(marketEvents?.map(e => [e.date, e.relation, e.relatedItem, e.url]), [
    ['2026-12-19', 'direct_item', oil, url(2)], ['2026-12-18', 'reagent_of', raw, url(1)],
    ['2026-12-17', 'product_of', brew, url(3)]])
  assert.ok(marketEvents.every(e => e.title && e.title.length <= 100 && e.item === oil))
  assert.equal(series.faction.change7dCopper, 200)
  assertTraceable(result.structuredContent, 'history')
  assert.equal(read(state, {days: 2}).marketEvents.length, 1)
  assert.equal(read(state, {days: 60}).marketEvents.length, 4)
  assert.equal(read(state, {days: 1}).marketEvents.length, 0)
  state.snapshot.region = 'CN'
  assert.equal(read(state).marketEvents.length, 0)
  assert.equal(read(state).eventsBasis, 'unavailable')
})
test('price reference and ranked or publicly refreshed sell trends carry the same events', async () => {
  const state = fixture()
  const data = callTool('price', {item: String(oil)}, state, now).structuredContent
  assert.ok(data.regionReference.trend)
  assert.ok(data.marketEvents?.some(e => e.relatedItem === raw))
  const report = callTool('craft_plan', {}, state, now)
  const enriched = await withPublicMarket(report, 'craft_plan', {}, state, null, async () => [], now * 1000)
  for (const result of [report, enriched]) {
    const block = result.structuredContent.sellRecommendations
    assert.ok(block.items.some(r => r.item === oil && r.trend))
    assert.ok(block.marketEvents.some(e => e.item === oil && e.relation === 'direct_item'))
    assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
  }
})
test('no bundled recipe links, ambiguous labels, explicit corrections and official quantities', () => {
  const state = fixture()
  const itemNames = state.snapshot.auctionItems.itemNames
  Object.assign(itemNames, {2996: 'Bolt of Linen Cloth', 2589: 'Linen Cloth'})
  const note = {...change(oil, '2026-12-18', 7), item: 'Linen Cloth', raw: 'Linen Cloth supply changed.', kind: 'supply'}
  state.news.market = [note]
  assert.deepEqual(read(state, {item: 2996}).marketEvents, [])
  state.live.characters[id].recipes.Tailoring = capture({recipes: [recipe(2996, 2589)]})
  assert.equal(read(state, {item: 2996}).marketEvents?.[0]?.relation, 'reagent_of')
  itemNames[99000] = 'Linen Cloth'
  assert.deepEqual(read(state, {item: 2996}).marketEvents, [])
  state.news.market = []
  assert.deepEqual(read(state).marketEvents, [])
  const cooked = '<h2>December 14, 2026</h2><h3>Alchemy</h3><ul><li>Fixture Brew now requires 2 Fixture Oil (was 3).</li></ul>'
  const [post] = parseTopic({id: 12345, title: 'WoW: Forever Hotfixes', post_stream: {posts: [
    {staff: true, post_number: 1, created_at: '2026-12-01T00:00:00Z', cooked}]}}, {base, categoryIds: [], seededTopics: []})
  state.news.market = post.market.map(row => ({...row, url: post.url, region: 'US'}))
  delete state.live.characters[id].recipes
  const [event] = read(state).marketEvents
  assert.deepEqual([event.relation, event.date, event.relatedItem], ['product_of', '2026-12-14', brew])
})

test('unclassified item notes require a whole name and bounded links stay intact on long histories', () => {
  const state = fixture()
  const cooked = '<h2>December 19, 2026</h2><h3>Items</h3><ul><li>Fixture Oil has a new effect.</li><li>Fixture Oilskin has a new effect.</li></ul>'
  const [post] = parseTopic({id: 12345, title: 'WoW: Forever Hotfixes', post_stream: {posts: [
    {staff: true, post_number: 1, created_at: '2026-12-19T00:00:00Z', cooked}]}}, {base, categoryIds: [], seededTopics: []})
  state.news.market = post.market.map(row => ({...row, url: post.url, region: 'US'}))
  state.news.market.push({...change(oil, '2026-12-20', 10), url: 'https://us.forums.blizzard.com.example.com/fixture'})
  assert.deepEqual(read(state).marketEvents.map(e => e.title), ['Fixture Oil has a new effect.'])
  for (let i = 0; i < 20; i++) state.news.market.push({...change(oil, '2026-12-18', i + 11), raw: 'Fixture Oil ' + 'x'.repeat(200)})
  const values = Array.from({length: 60}, (_, i) => [day - 59 + i, 200, 100, 40])
  state.live.priceHistory[id] = {faction: {[oil]: values}, neutral: {[oil]: values}}
  const result = callTool('price_history', {item: oil, days: 60}, state, now)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
  const data = result.structuredContent
  assert.equal(data.eventsTruncated, true)
  assert.equal(data.marketEvents.length, 6)
  assert.ok(data.marketEvents.every(e => e.url.startsWith(base + '/') && e.title.length <= 100 &&
    e.date && e.relation === 'direct_item' && e.relatedItem === oil))
  assertTraceable(data, 'history')
})
