import assert from 'node:assert/strict'
import test from 'node:test'
import {ownAuctionData, pendingAuctionSales, turnoverFor, liveQuery} from '../server/live-tools.mjs'
import {ownOutcomes} from '../server/auction-economics.mjs'
import {weeklyOutcomes} from '../server/sell-recommendations.mjs'
import {day, epoch, fixture} from './sim/engine.mjs'

const item = 500001, house = 'faction', seenAt = epoch - 60
const lot = {item, house, quantity: 1, gross: 10000}
const tab = {...lot, seenAt}
const notice = at => ({at, name: '试验品'})
const invoice = deliveredAt => ({...lot, status: 'sold', at: epoch, deliveredAt})
function view(owned, times, results = [], listingAt, lang = 'en') {
  const {live, snapshot} = fixture({goods: [], results})
  const c = live.characters.fixture, char = snapshot.characters[0]
  snapshot.auctionItems.itemNamesZh = {[item]: '试验品'}
  snapshot.auctionItems.itemNames = {[item]: 'Sample'}
  char.postingAccount = 'sample'
  snapshot.auctionPostings = {sample: {[item]: [[epoch - 8000, lot.gross, 1]]}}
  c.sections.auctionPending = {eventTime: epoch, data: {owned, notices: times.map(notice)}}
  if (listingAt) c.sections.auctions.data.houses.faction = {at: listingAt, items: [{item, quantity: 1, buyout: lot.gross}]}
  const own = ownAuctionData(live, char.id, c, snapshot, char, epoch)
  return {own, metric: own.byHouse[house][item], pending: pendingAuctionSales(c, snapshot, char, {lang}, epoch),
    report: liveQuery(snapshot, live, 'my_auctions', {lang}, epoch),
    rate: turnoverFor(own, item, house, epoch).salesPerDay, week: ownOutcomes(own, house, item, epoch)}
}

const times = [2700, 1800, 900, 0].map(age => seenAt - age)
const four = times.map(() => tab)
test('one visit preserves four dated sales across display languages and leaves a relist open', () => {
  for (const lang of ['en', 'zh']) {
    const result = view(four, times, [], undefined, lang)
    assert.equal(result.rate, 2.85)
    assert.deepEqual(result.own.results.map(r => r.at), times)
    assert.equal(result.week.repeatDayUnits, 0)
    assert.equal(view([tab], [times[0]], [], seenAt - 500, lang).metric.open, 1)
    assert.equal(view([tab], [times[0]], [], times[0] - 500, lang).metric.open, 0)
    for (const bad of [seenAt + 3, seenAt - 3601]) assert.equal(view([tab], [bad]).own.results[0].at, seenAt)
  }
})

test('unknown visits give distinct lots partial credit without assigning dates or inventing selling days', () => {
  const unknown = view(four, []), one = view([{...tab, quantity: 4, gross: 40000}], [])
  assert.ok(unknown.rate > one.rate && unknown.rate < 2.85, String(unknown.rate))
  assert.equal(unknown.metric.sold, 4)
  assert.ok(unknown.pending.items.every(r => r.saleAt === null))
  assert.equal(unknown.week.repeatDayUnits, 0)
  assert.equal(view([...four, {...tab, seenAt: seenAt - day}], times).week.repeatDayUnits, 0)
})

test('a few minutes of sales, even across midnight, are one burst', () => {
  const midnight = Math.floor(epoch / day) * day
  const last = midnight + 90
  const r = view(four.map(row => ({...row, seenAt: last})), [0, 60, 120, 180].map(s => last - s))
  assert.ok(r.rate <= 1, String(r.rate))
  assert.equal(r.week.repeatDayUnits, 0)
  const letters = [0, 60, 120, 180].map(s => invoice(last + 3600 - s))
  assert.ok(view([], [], letters).rate <= 1)
})

test('sale time drives the weekly cutoff, listing closure, result order and post duration', () => {
  const start = Math.floor(epoch / day - 6) * day
  const old = view([], [], [invoice(start + 10)]).own
  assert.equal(weeklyOutcomes(old, epoch).results.length, 0)
  assert.equal(ownOutcomes(old, house, item, epoch), null)
  const delivered = epoch - 500
  const r = view([], [], [invoice(delivered)], epoch - 5000)
  assert.equal(r.metric.medianTimeToSellSeconds, 3900)
  assert.equal(view([], [], [invoice(delivered)], epoch - 1000).metric.open, 1)
  const sale = epoch - 4200
  const paired = view([{...tab, seenAt: sale + 30}], [sale], [invoice(delivered)], epoch - 5000)
  assert.equal(paired.metric.medianTimeToSellSeconds, 3800)
  assert.equal(paired.own.results[0].saleAt, sale)
  const newer = {...invoice(epoch - 100), item: item + 1, at: epoch - 50}
  assert.equal(view([], [], [invoice(delivered), newer]).report.recentResults[0].item, item + 1)
})

test('a partial delivery dates the whole tab lot, including the still unpaid units', () => {
  const sale = epoch - 4000
  const r = view([{...tab, quantity: 3, gross: 30000, seenAt: sale + 100}], [], [invoice(sale + 3600)])
  assert.equal(r.pending.items[0].saleAt, new Date(sale * 1000).toISOString())
  assert.equal(r.metric.sold, 3)
  assert.equal(r.week.repeat, 0)
})

test('the notice also dates listing attribution for a sale-dated invoice', () => {
  const sale = epoch - 4200
  const r = view([{...tab, seenAt: sale + 30}], [sale], [invoice(sale)], sale - 300)
  assert.equal(r.metric.medianTimeToSellSeconds, 3800)
})

test('a tab visit just before midnight cannot move dated sales to a different day', () => {
  const midnight = Math.floor(epoch / day) * day
  const r = view([midnight - 30, midnight + 90, midnight + 900].map(seenAt => ({...tab, seenAt})),
    [midnight + 60, midnight + 800])
  assert.equal(r.week.repeatDayUnits, 0)
})
