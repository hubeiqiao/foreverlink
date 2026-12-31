// Screen during the existing walks, then spend only what the faster plans leave.
import {afterCut} from './auction-deposits.mjs'
import {listingUnitPrice, round2, weekHistory} from './auction-economics.mjs'
import {CONSUMABLE_GOLD_SHARE, EVIDENCE_WEIGHT, EXIT_DROP, GOLD_SHARE, MIN_RETURN, THIN_LISTINGS} from './auction-flips.mjs'
import {AUCTION_DAY, AUCTION_STALE} from './public-auctions.mjs'

const MAX_DAYS = 14
const MAX_LOTS = 10 // every funded order must fit on every page
const LOSS_SHARE = 0.05 // same downside ceiling as resale, shared by the basket
const columns = ['item', 'name', 'buyHouse', 'sellHouse', 'buyUpTo', 'units', 'cash', 'sellAt', 'profitTotal', 'daysToSell',
  'stopAt', 'stopLoss', 'lostDeposits', 'salesPerDay', 'salesBasis', 'sold', 'priceDays', 'check']

// An asking price bounds existing exposure. It is neither cash nor proceeds.
// Never choose the cheaper interpretation of an ambiguous stack.
function exposure(own, quotes) {
  const listed = new Set()
  let listedCopper = 0, returns = 0, sold = 0
  for (const [house, {items, at}] of Object.entries(own.houses)) for (const row of items) {
    listed.add(row.item)
    const q = row.quantity > 1 && quotes(row.item, house).quote
    const {unitCopper} = listingUnitPrice(row, {posts: own.postings[row.item], at,
      quote: q && {copper: q.copper, ageDays: q.ageSeconds / 86400}})
    if (unitCopper == null) return null
    listedCopper += Math.ceil(unitCopper * row.quantity)
  }
  for (const r of own.results) {
    if (r.status === 'sold') sold += (r.quantity ?? 0)
    if (r.status === 'expired' || r.status === 'cancelled') returns += (r.quantity ?? 0)
  }
  return {listed, listedCopper, returns, sold}
}

export function slowLotScreen({now, own, quotes, facts, name, category, reference, batch, zh}) {
  const offers = []
  let weakEvidence = 0, regionConflicts = 0
  const conflicts = []
  const considerSlow = ({item, buyHouse, sellHouse, buy, sell, view, quote, liquidity, buyPrice, sellPrice, required, recheck}) => {
    const {salesBasis, salesPerDay, sold, repeatDayUnits, marketSalesCap, scans} = liquidity
    const personal = salesBasis === 'own_sales' && sold > 0
    const cross = buyHouse !== sellHouse
    // Daily stock changes alone cannot distinguish a single vanished stack from demand.
    // For public removals require at least half a day of measured intervals at this house.
    if (!personal && (salesBasis !== 'public_removals' || marketSalesCap || liquidity.pace === 'region_best_case' ||
        !(scans >= 4 && sell.left?.[1] >= AUCTION_DAY / 2) ||
        (sell.removals && now * 1000 - Date.parse(sell.removals.as_of) >= AUCTION_STALE))) {
      weakEvidence++
      return
    }
    if (![buy, sell].every(q => !q.stale && Number.isFinite(q.ageSeconds) && q.ageSeconds >= 0 && q.ageSeconds * 1000 < AUCTION_STALE)) return
    if ((sell.listings ?? sell.levels ?? 0) < THIN_LISTINGS) return
    const deposit = quote.depositCopper
    if (!Number.isSafeInteger(deposit) || !Number.isFinite(quote.expectedDepositLossCopper)) return
    const {earlier, medianUnits} = weekHistory(view.days, {observedDay: view.day, now})
    if (medianUnits == null || sell.totalUnits > 1.5 * medianUnits) return
    const recent = earlier.slice(-3).map(r => r[1])
    if (recent[0] > recent[1] && recent[1] > recent[2]) return
    // A median of three can rest on two prices. Require three actual earlier
    // days at or above this offer, each with more than a single unit.
    const prices = earlier.filter(r => r[2] >= 2).map(r => r[1]).sort((a, b) => b - a)
    if (prices.length < 3) return
    const sellAt = Math.min(sellPrice, prices[2])
    if (facts[item]?.buy > 0 && facts[item].buy < Math.max(buyPrice, sellAt)) return
    // A sale average under half the ask is a material conflict. Only paid,
    // house-matched receipts within the 15% exit band can override it.
    const average = reference?.averageSale?.(item, true)
    if (average && average * 2 < sellAt && !own.results.some(r => r.item === item && r.house === sellHouse &&
        r.status === 'sold' && r.quantity > 0 && r.gross / r.quantity >= sellAt * (1 - EXIT_DROP))) {
      regionConflicts++
      if (conflicts.length < 4 && reference.averageSale(item)) conflicts.push([item, sellHouse, sellAt, average])
      return
    }
    if (!(salesPerDay * MAX_DAYS >= 1) || liquidity.netReturns > 0 || liquidity.unassignedFailures > 0 ||
        quote.warnings?.includes('flooded_market')) return
    const priceDays = prices.filter(p => p >= sellAt).length
    const stopAt = Math.floor(sellAt * (1 - EXIT_DROP))
    const max = personal && repeatDayUnits > 0 && sold >= 2 ? 2 : 1
    // Keep the single as a fallback when a second unit no longer fits.
    let single
    for (let units = 1; units <= max; units++) {
      if (required && units !== required) continue
      const days = units / salesPerDay
      if (days > MAX_DAYS) continue
      // Separate 24h listings. The last deposit is refunded on sale. Allow
      // for the worse of observed returns and waiting until the expected day.
      const loss = Math.ceil(Math.max(quote.expectedDepositLossCopper, (Math.ceil(days) - 1) * deposit))
      const scenario = batch?.trade({item, buyHouse, sellHouse, units, buyPrice, loss, kind: 'slow', deposit: deposit + loss})
      if (scenario?.profitLow < 0) {
        batch.bet(scenario)
        continue
      }
      const net = afterCut(sellAt, sellHouse) - buyPrice - loss
      const exit = afterCut(stopAt, sellHouse) - buyPrice
      if (net <= 0 || (cross && (net < buyPrice * MIN_RETURN || exit < loss))) continue
      // Stress the stop after all fourteen listings expired, including the last
      // deposit. This is a loss limit, not a guarantee of a buyer at the stop.
      const stopLoss = units * Math.max(0, Math.max(loss, MAX_DAYS * deposit) - exit)
      const profitTotal = units * net, daysToSell = round2(days)
      const daily = profitTotal / Math.max(1, daysToSell)
      // Rank the route by the larger proven order if it adds profit. Try
      // its single at that same rank if two would breach a portfolio limit.
      if (single && profitTotal <= single.profitTotal) continue
      const score = daily * EVIDENCE_WEIGHT[salesBasis]
      if (single) single.score = score
      const offer = {scenario, item, buyHouse, sellHouse, buyPrice, units, cash: units * (buyPrice + deposit + loss),
        sellAt, profitTotal, daysToSell, stopAt, stopLoss, lostDeposits: units * loss, salesPerDay, salesBasis, sold,
        priceDays, recheck, daily, score}
      offers.push(offer)
      if (units === 1) single = offer
    }
  }

  function fund(cash, reserved, unavailable, stockStep) {
    const stock = unavailable ? null : exposure(own, quotes)
    if (!stock) return {rows: [], profitPerDay: null, tiedUpCopper: null, why: unavailable || stockStep}
    const {listed, listedCopper, returns, sold} = stock
    // Smooth the weekly sell-through with one trial so an empty inbox is neutral.
    // Outstanding listings reduce the risk budget without being charged again.
    const capacity = Math.floor(Math.max(0, cash - listedCopper) * (1 + sold) / (1 + sold + returns))
    const lossLimitCopper = Math.floor(capacity * LOSS_SHARE)
    const rows = [], groups = new Map()
    let tiedUpCopper = 0, stopLossCopper = 0, daily = 0
    offers.sort((a, b) => b.score - a.score || b.units - a.units || a.item - b.item)
    for (const r of offers) {
      if (reserved.has(r.item) || listed.has(r.item)) continue
      if (tiedUpCopper + r.cash > capacity || r.cash > capacity * GOLD_SHARE || stopLossCopper + r.stopLoss > lossLimitCopper) {
        batch?.limit(stopLossCopper + r.stopLoss > lossLimitCopper ? 'risk' : 'budget')
        continue
      }
      const group = category(r.item)
      const cost = (groups.get(group) ?? 0) + r.cash
      if (cost > capacity * CONSUMABLE_GOLD_SHARE) {
        batch?.limit('budget')
        continue
      }
      groups.set(group, cost)
      reserved.add(r.item)
      tiedUpCopper += r.cash
      stopLossCopper += r.stopLoss
      daily += r.daily
      batch?.limit('slow')
      batch?.fund(r.scenario, r.daysToSell, r.salesBasis !== 'own_sales')
      rows.push([r.item, [...(name(r.item) || String(r.item))].slice(0, 40).join(''), r.buyHouse, r.sellHouse, r.buyPrice,
        r.units, r.cash, r.sellAt, r.profitTotal, r.daysToSell, r.stopAt, r.stopLoss, r.lostDeposits, r.salesPerDay,
        r.salesBasis, r.sold, r.priceDays, r.recheck ? 'recheck_price' : 'passes'])
      if (rows.length === MAX_LOTS) break
    }
    return {columns, rows, profitPerDay: Math.round(daily), tiedUpCopper, listedCopper, returns, sold, capacityCopper: capacity,
      stopLossCopper, lossLimitCopper, weakEvidence, regionConflicts,
      ...(conflicts.length ? {conflictColumns: ['item', 'house', 'ask', 'regionAvgSale'], conflicts} : {}),
      ...(!rows.length || regionConflicts ? {why: [
        !rows.length && (zh ? '没有慢售单通过筛选。' : 'No slow lot qualified.'),
        regionConflicts && (zh ? '区域平均成交价不足计划售价的一半，本行没有接近该售价的自售记录。' :
          'Region average sale below half the ask, with no own sale within 15% below it at this house.')
      ].filter(Boolean).join(' ')} : {}),
      rules: zh ? '铜币。自售记录最可靠，拍卖行下架量可能含撤单，仅作估算。不计仅有区域上限、日库存变化或不足半天下架记录的估算。售价至少有此前三天支持。每日重挂，计入损失的押金。跌到止损价或满14天就退出。止损仍需买家。' :
        'Copper. Own sales are strongest. House removals can include cancellations and only estimate sales. Exclude regional guesses, daily stock drops and removal samples under 12h. At least three prior days support the price. Cash covers daily relists. Exit at stopAt or 14 days. A stop still requires a buyer.'}
  }
  return {considerSlow, fund}
}
