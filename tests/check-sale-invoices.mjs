import assert from 'node:assert/strict'
import test from 'node:test'
import {ownAuctionData, pendingAuctionSales} from '../server/live-tools.mjs'
import {epoch, day} from './sim/engine.mjs'

const sale = epoch - 3 * day, lot = {house: 'faction', item: 123, quantity: 2, gross: 1200}
const tab = at => ({...lot, seenAt: at + 15})
const mail = at => ({...lot, status: 'sold', deliveredAt: at, at: epoch, net: 1140})
function read(times, items, owned = times.map(tab)) {
  const c = {sections: {auctionPending: {eventTime: epoch, data: {owned, notices: times.map(at => ({item: lot.item, at, name: 'Sample'}))}},
    auctionResults: {data: {items}}}}
  const own = ownAuctionData(null, null, c, null, null, epoch)
  const pending = pendingAuctionSales(c, null, null, {}, epoch, null)
  return {results: own.results, sold: own.byHouse.faction[lot.item]?.sold, pending: pending.count + (pending.overdue?.count ?? 0)}
}

for (const offset of [0, 3600, 7200, 2 * day]) test('one exact invoice at +' + offset + ' seconds resolves one sale', () => {
  const {sold, pending, results} = read([sale], [mail(sale + offset)])
  assert.deepEqual([sold, pending], [2, 0])
  assert.equal(results[0].saleAt, sale)
  assert.equal(results[0].net, 1140)
})

test('ambiguous equal lots consume one counterpart each and report uncertainty in either direction', () => {
  const later = sale + 7200
  const oneLetter = read([sale, later], [mail(sale + day)])
  assert.deepEqual([oneLetter.sold, oneLetter.pending], [4, 1])
  assert.ok(oneLetter.results.some(r => r.matchUncertain))
  const twoLetters = read([sale], [mail(sale + day), mail(sale + 2 * day)])
  assert.deepEqual([twoLetters.sold, twoLetters.pending], [4, 0])
  assert.ok(twoLetters.results.some(r => r.matchUncertain))
  for (const invoices of [[mail(sale), mail(later)], [mail(later), mail(sale)]]) {
    const both = read([sale, later], invoices)
    assert.deepEqual([both.sold, both.pending], [4, 0])
    assert.deepEqual(both.results.map(r => r.saleAt).sort(), [sale, later])
  }
})

test('the relaxed match needs the same exact lot and cannot cross a proven relist or an earlier payment', () => {
  for (const change of [{house: 'neutral'}, {quantity: 1}, {gross: 1199}, {gross: undefined}, {item: 9},
    {seenListedAt: sale + 60}, {deliveredAt: sale - 1}, {at: sale - 1}]) {
    const r = read([sale], [{...mail(sale + day), ...change}])
    assert.equal(r.pending, 1, JSON.stringify(change))
    assert.equal(r.results.length, 2)
  }
  const known = read([sale, sale + 7200], [mail(sale + 10800), mail(sale + day)])
  assert.deepEqual(known.results.map(r => r.saleAt), [sale + 7200, sale])
})

test('an unambiguous sale-dated letter can predate the visit without a chat notice', () => {
  const r = read([], [mail(sale)], [tab(sale)])
  assert.deepEqual([r.sold, r.pending], [2, 0])
  assert.equal(r.results[0].seenAt, sale + 15)
  assert.equal(r.results[0].saleAt, undefined)
  assert.equal(read([], [mail(sale - 3601)], [tab(sale)]).pending, 1)
})

test('a second equal sale with its own later notice keeps the earlier lot pending', () => {
  const later = sale + 7200
  const r = read([sale, later], [mail(later + 3600)], [tab(sale)])
  assert.deepEqual([r.sold, r.pending], [4, 1])
  assert.equal(r.results[0].saleAt, later)
})

test('sale-dated equal lots an hour apart cannot steal one another’s letters', () => {
  const later = sale + 3600
  for (const dates of [[sale, later], [later, sale], [later, later + 3600]]) {
    const r = read([sale, later], dates.map(mail))
    assert.deepEqual([r.sold, r.pending], [4, 0])
    assert.deepEqual(r.results.map(r => r.saleAt).sort(), [sale, later])
  }
})

test('a lone letter between two equally plausible notices is marked uncertain', () => {
  const later = sale + 3600
  const r = read([sale, later], [mail(later)])
  assert.deepEqual([r.sold, r.pending], [4, 1])
  assert.ok(r.results.some(row => row.matchUncertain))
})

test('uncertain sale dates still consume at most one equal tab or letter', () => {
  const twoTabs = read([], [mail(sale)], [tab(sale), tab(sale)])
  assert.deepEqual([twoTabs.sold, twoTabs.pending], [4, 1])
  assert.ok(twoTabs.results.some(row => row.matchUncertain))
  const twoLetters = read([sale], [mail(sale), mail(sale + 3600)])
  assert.deepEqual([twoLetters.sold, twoLetters.pending], [4, 0])
  assert.ok(twoLetters.results.some(row => row.matchUncertain))
})
