// Own listing prices, sale proceeds, market share and price statistics. Synthetic numbers only.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {listingUnitPrice} from '../server/auction-economics.mjs'
import {contextQuery} from '../server/context-tools.mjs'
import {liveQuery} from '../server/live-tools.mjs'

const now = Date.parse('2026-12-14T12:00:00Z') / 1000
const id = 'fixture-owner'
const FISH = 501, ARROW = 502, SHOT = 503, ORE = 504
const sec = data => ({source: 'fixture', eventTime: now - 60, data})
const lot = (item, price, units = 200) => [item, price, units, units, price, [[price, units]]]
const listed = (item, quantity, buyout) => ({item, quantity, buyout, unitBuyout: Math.round(buyout / quantity), timeLeft: 3})

function auctions(items, {scan = [], posts, pending, results = [], at = now - 60} = {}) {
  const snapshot = {characters: [{id, postingAccount: 'a', context: {}, copper: 1000}], auctionPostings: {a: posts ?? {}}}
  const live = {currentCharacter: id, characters: {[id]: {sections: {
    ahScan: sec({at: now - 120, market: 'faction', items: scan}),
    ahScanNeutral: sec({at: now - 120, market: 'neutral', items: []}),
    auctions: sec({houses: {faction: {at, items}}}), auctionResults: sec({items: results}),
    ...(pending ? {auctionPending: sec(pending)} : {})}}}}
  return {snapshot, live, read: () => liveQuery(snapshot, live, 'my_auctions', {lang: 'en'}, now)}
}

test('a stack price that is already per unit is read against the house quote', () => {
  const f = auctions([listed(FISH, 59, 446), listed(ARROW, 3600, 47)], {scan: [lot(FISH, 446), lot(ARROW, 49)]})
  const {listings} = f.read()
  assert.deepEqual(listings.map(r => [r.unitBuyout, r.unitBasis, r.buyoutIs, r.vsLowestCopper, r.lotBuyoutCopper]),
    [[446, 'house_quote', 'per_unit', 0, 446 * 59], [47, 'house_quote', 'per_unit', -2, 47 * 3600]])
  const worth = contextQuery(f.snapshot, f.live, 'net_worth', {id, lang: 'en'}, now)
  assert.equal(worth.auctions_copper, 446 * 59 + 47 * 3600)
})

test('a stack price that covers the whole lot is still divided', () => {
  const [row] = auctions([listed(SHOT, 1400, 75600)], {scan: [lot(SHOT, 55)]}).read().listings
  assert.deepEqual([row.unitBuyout, row.unitBasis, row.buyoutIs, row.lotBuyoutCopper], [54, 'house_quote', 'total', 75600])
})

test('an exact own post beats a contrary quote and attributes the post to its house', () => {
  const f = auctions([listed(ORE, 10, 900)], {scan: [lot(ORE, 95)], posts: {[ORE]: [[now - 600, 900, 10]]}})
  const out = f.read()
  assert.deepEqual([out.listings[0].unitBuyout, out.listings[0].unitBasis], [900, 'own_posting'])
  assert.equal(out.recentPostings[0].posts[0].house, 'faction')
})

test('without evidence, or with evidence that does not decide, the unit price stays unknown', () => {
  const [row] = auctions([listed(ORE, 10, 900)]).read().listings
  assert.deepEqual([row.unitBuyout, row.unitBasis, row.vsLowestCopper, row.lotBuyoutCopper], [null, 'unknown', null, null])
  assert.ok(row.why)
  // 200 each or 100 each against a quote of 141 is a coin flip.
  assert.equal(listingUnitPrice({quantity: 2, buyout: 200}, {quote: {copper: 141, ageDays: 0}}).basis, 'unknown')
  assert.equal(listingUnitPrice({quantity: 5, buyout: 100}, {quote: {copper: 100, ageDays: 30}}).basis, 'unknown', 'old quote')
  assert.equal(listingUnitPrice({quantity: 1, buyout: 100}).basis, 'single_unit')
  // An old post outside the auction's life does not identify the current listing.
  assert.equal(listingUnitPrice({quantity: 5, buyout: 100}, {at: now, posts: [[now - 9 * 86400, 100, 5]]}).basis, 'unknown')
})

test('pending sales use the cut of the selling house, a range when it is unknown, and never count overdue mail', () => {
  const sold = (item, house, seenAt, gross = 1000) => ({item, name: 'Item ' + item, quantity: 5, gross, ...(house ? {house} : {}), seenAt})
  const f = auctions([], {scan: [lot(ARROW, 40)], pending: {
    notices: [{item: ARROW, name: 'Item ' + ARROW, at: now - 300}],
    owned: [sold(FISH, 'faction', now - 600), sold(SHOT, 'neutral', now - 700), sold(ORE, null, now - 800), sold(505, 'neutral', now - 3 * 86400, 7000)],
    lots: [{item: ARROW, name: 'Item ' + ARROW, quantity: 100, buyout: 41, house: 'neutral', at: now - 4000}]}, 
    posts: {[ARROW]: [[now - 4100, 41, 100]]}})
  const p = f.read().pendingSales
  const by = Object.fromEntries(p.items.map(r => [r.item, r]))
  assert.deepEqual([by[FISH].saleCutPercent, by[FISH].estimatedProceedsCopper], [5, 950])
  assert.deepEqual([by[SHOT].saleCutPercent, by[SHOT].estimatedProceedsCopper], [15, 850])
  assert.deepEqual([by[ORE].cutBasis, by[ORE].estimatedProceedsCopper, by[ORE].highEstimateCopper], ['house_unknown', 850, 950])
  assert.deepEqual([by[ARROW].grossCopper, by[ARROW].unitBasis, by[ARROW].estimatedProceedsCopper], [4100, 'own_posting', 3485])
  assert.deepEqual([p.count, p.estimatedProceedsCopper], [4, 950 + 850 + 850 + 3485])
  assert.deepEqual([p.overdue.count, p.overdue.estimatedProceedsCopper, p.overdue.items[0].item], [1, 5950, 505])
  assert.deepEqual(contextQuery(f.snapshot, f.live, 'income', {id, lang: 'en'}, now).pendingSales, p)
})
