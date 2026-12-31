// A regional rate is only a ceiling. The selling house must have measured
// removals, including at least half a day before extrapolating recent flow.
import {normalFlow} from './auction-batch.mjs'
import {afterCut} from './auction-deposits.mjs'
import {dayOf, removalSales, round2} from './auction-economics.mjs'
import {EXIT_DROP, GOLD_SHARE, SIZE_OF_SALES} from './auction-flips.mjs'
import {AUCTION_DAY, AUCTION_HOUR, AUCTION_STALE} from './public-auctions.mjs'

const HOUSE_SHARE = Math.min(SIZE_OF_SALES, 0.2)

export function houseDemand(view, liquidity, open = 0) {
  const {history, marketAge} = view
  if (!history || !(marketAge >= 0 && marketAge < AUCTION_STALE)) return
  const {usualLeftPerDay} = normalFlow(history)
  if (!(usualLeftPerDay > 0 && liquidity.marketSalesPerDay > 0)) return
  const [units, elapsed, scans] = history.left ?? []
  const recent = elapsed >= AUCTION_DAY / 2 && scans >= 4 ? removalSales(units * AUCTION_DAY / elapsed, scans) : Infinity
  const dailySales = Math.min(removalSales(usualLeftPerDay), recent, liquidity.marketSalesPerDay)
  if (!(dailySales > 0)) return
  const basis = liquidity.marketSalesCap && dailySales === liquidity.marketSalesPerDay ? 'region_cap' : 'house_removals'
  return {dailySales, basis, cap: Math.max(0, Math.floor(dailySales * HOUSE_SHARE) - open)}
}

// Daily p25 is never a daily low. Include a dip still on the book today.
export function weekLow(view, now) {
  const today = dayOf(now)
  let low = view.quote.low
  for (const rows of [view.saved, view.history?.lows]) for (const [day, price] of rows ?? [])
    if (day >= today - 7 && day <= today && price > 0) low = Math.min(low, price)
  for (const [at, price] of view.history?.hourly ?? [])
    if (at <= now * 1000 && at >= now * 1000 - 7 * AUCTION_DAY && price > 0) low = Math.min(low, price)
  return low
}

// The feed flag identifies the commodities endpoint. Stacks in the general
// feed also prove the item trades in multiples. Gear stays on personal pace.
export function bulkMarket({summary, gear}) {
  if (!summary || gear) return false
  const [, , , units, listings, , commodity] = summary
  return listings >= 10 && units >= 100 && (commodity === true || units >= 2 * listings)
}

export function sliding(hourly = []) {
  const last = hourly.slice(-4)
  return last.length === 4 && [1, 2].some(field => last.every((row, i) => row[field] > 0 &&
    (!i || row[0] > last[i - 1][0] && row[0] - last[i - 1][0] <= 2 * AUCTION_HOUR && row[field] < last[i - 1][field])))
}

// Only quote against a visible next level. A partial purchase leaves every
// cheaper unit ahead of us. Both the queue and our units must fit the allowance.
export function sizeBulk({house, levels, normal, loss, deposit, demand, lowWeek, itemBudget, vendorBuy}, cash) {
  const {cap, dailySales} = demand
  const funds = Math.min(cash, itemBudget)
  let best, buyUpTo, units = 0, spend = 0, prefix = 0
  for (let i = 0; i + 1 < levels.length; i++) {
    const [price, count] = levels[i]
    prefix += count
    if (prefix > cap) break
    const take = Math.min(count, Math.floor((funds - spend - units * deposit) / (price + deposit)))
    if (take > 0) {
      buyUpTo = price
      spend += take * price
      units += take
    }
    const sellAt = Math.min(normal, Math.floor(levels[i + 1][0]) - 1)
    if (vendorBuy > 0 && vendorBuy < sellAt) continue
    const net = afterCut(sellAt, house)
    if (!units || net - loss <= price) continue
    const lostDeposits = Math.ceil(loss * units)
    const profit = p => Math.floor(afterCut(p, house) * units - spend - lostDeposits)
    const profitTotal = profit(sellAt)
    if (profitTotal <= (best?.profitTotal ?? 0)) continue
    const cheaperAhead = prefix - units
    best = {units, cash: spend + units * deposit, buyUpTo,
      sellAt, stopAt: Math.floor(sellAt * (1 - EXIT_DROP)), netEach: round2(profitTotal / units), profitTotal,
      daysToSell: Math.max(0.01, round2(prefix / (dailySales * HOUSE_SHARE))), kind: 'bulk',
      limit: cheaperAhead ? 'budget' : 'bulk',
      detail: {dailySales, basis: demand.basis, cheaperAhead, spendCopper: spend, lostDeposits, weekLow: lowWeek, profitAtWeekLow: profit(lowWeek)}}
  }
  return {best, code: funds < levels[0][0] + deposit ? 'over_budget' : levels[0][1] > cap ? 'queue_exceeds_demand' : 'no_margin'}
}

export const itemLimit = cash => Math.floor(cash * GOLD_SHARE)
