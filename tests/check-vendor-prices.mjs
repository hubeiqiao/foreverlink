// A vendor sell price counts as observed only when the player's own game showed it. Catalog and web prices can be
// far off, or name an item no vendor buys, so no view may recommend a vendor sale on one of them.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {factRequest} from '../server/forever-facts.mjs'
import {liveQuery, vendorFacts} from '../server/live-tools.mjs'
import {market} from '../server/sell-recommendations.mjs'

const now = 1800000000, ORE = 101, BLADE = 102
const capture = (data, at = now - 60) => ({eventTime: at, observedAt: at, source: 'general.log', data})
const lot = (id, copper, units = 50) => [id, copper, units, units, copper, [[copper, units]]]
const page = {name: 'wuxianwow.com', url: 'https://wuxianwow.com/item/101', clientBuild: '1.60.1.99999'}
const sources = {
  catalog: {vendor: {[ORE]: [80000, null, 0], [BLADE]: [80000, null, 0]}},
  web: {web: {[ORE]: {vendorSellCopper: 80000, source: page}, [BLADE]: {vendorSellCopper: 80000, source: page}}},
  observed: {seen: 80000},
}

function fixture({vendor = {}, web, seen, listed = 5100} = {}) {
  const sections = {ahScan: capture({market: 'faction', at: now - 60, items: [lot(ORE, listed)]}),
    ...(seen == null ? {} : {prices: capture({prices: [ORE, BLADE].map(id => ({id, vendor: seen}))})}),
    bags: capture({items: []}), bank: capture({items: []})}
  const live = {currentCharacter: 'owner', characters: {owner: {sections,
    recipes: {Blacksmithing: capture({recipes: [{id: 9, item: BLADE, name: 'Fixture Blade', min: 1, max: 1, mats: [[ORE, 1]]}]})}}}}
  const snapshot = {region: 'US', characters: [{id: 'owner', context: {}}], foreverItems: web,
    auctionItems: {vendor, itemNames: {[ORE]: 'Fixture Ore', [BLADE]: 'Fixture Blade'}}}
  return {snapshot, live, read: (name, args = {}) => liveQuery(snapshot, live, name, {lang: 'en', ...args}, now)}
}
const codes = row => row.warnings.map(w => w.code)

for (const kind of ['catalog', 'web']) test(`a ${kind} vendor price is never observed and never a recommendation`, () => {
  const f = fixture(sources[kind]), flips = f.read('vendor_flips'), [row] = flips.buyAndVendor.items
  assert.equal(row.item, ORE)
  assert.equal(row.vendorObserved, undefined)
  assert.equal(row.recommendBuy, false)
  assert.deepEqual(codes(row), ['vendor_price_unconfirmed'])
  assert.equal(row.vendorSource?.src, kind === 'web' ? page.url : undefined)
  assert.equal(flips.craftAndVendor[0].recommendBuy, false)
  assert.ok(codes(flips.craftAndVendor[0]).includes('vendor_price_unconfirmed'))
  for (const sort of ['vendor', 'profit']) {
    const craft = f.read('craft_plan', {sort}), [plan] = craft.plans
    assert.deepEqual([plan.verdict, plan.confidence, craft.counts.vendorFlips], ['verify_prices', 'low', 0], sort)
    assert.ok(codes(plan).includes('vendor_price_unconfirmed'), sort)
  }
})

test('a price the game showed is a recommendation, and outranks both other sources', () => {
  const f = fixture({...sources.catalog, ...sources.web, ...sources.observed}), flips = f.read('vendor_flips'), [row] = flips.buyAndVendor.items
  assert.deepEqual([row.vendorObserved, row.recommendBuy, codes(row)], [true, true, []])
  assert.equal(flips.craftAndVendor[0].recommendBuy, true)
  assert.equal(f.read('craft_plan', {sort: 'vendor'}).counts.vendorFlips, 1)
  // The real vendor pays 5,000 for an item listed at 5,100, or nothing at all.
  for (const seen of [5000, 0]) {
    const real = fixture({...sources.catalog, ...sources.web, seen}).read('vendor_flips')
    assert.deepEqual([real.buyAndVendor.items, real.craftAndVendor], [[], []], String(seen))
  }
})

test('observed trades rank above larger unconfirmed ones', () => {
  const f = fixture({vendor: {[ORE]: [80000, null, 0]}})
  f.live.characters.owner.sections.ahScan.data.items.push(lot(BLADE, 100))
  f.live.characters.owner.sections.prices = capture({prices: [{id: BLADE, vendor: 150}]})
  assert.deepEqual(f.read('vendor_flips').buyAndVendor.items.map(r => [r.item, r.recommendBuy]), [[BLADE, true], [ORE, false]])
})

test('only rows without any stamped price ask for the web page', () => {
  const ask = source => factRequest('vendor_flips', {}, fixture(source).read('vendor_flips'))
  assert.deepEqual(ask(sources.catalog), ['item:' + ORE])
  assert.deepEqual(ask(sources.web), [])
  assert.deepEqual(ask(sources.observed), [])
})

test('an unconfirmed vendor price asks for a check instead of calling the auction a loss', () => {
  const quote = {house: 'faction', totalUnits: 50, listCopper: 5100, low: 5100, levels: [[5100, 50]], warnings: [], source: 'fixture', seen: null}
  const read = observed => market(ORE, quote, {id: 'owner', now, all: []}, 80000, null, null, observed).quote.warnings
  assert.ok(read(true).includes('vendor_pays_more'))
  assert.ok(read(false).includes('vendor_price_unconfirmed') && !read(false).includes('vendor_pays_more'))
})

test('each source marks its own facts', () => {
  const marked = source => { const f = fixture(source); return !!vendorFacts(f.live.characters.owner, null, f.snapshot)[ORE].sellObserved }
  assert.deepEqual(['catalog', 'web', 'observed'].map(kind => marked(sources[kind])), [false, false, true])
})
