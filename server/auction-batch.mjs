// One view of the orders actually funded by the cash and depth ledgers.
// All prices are copper per unit. Scenario profits cover the entire order.
import {afterCut} from './auction-deposits.mjs'
import {dayOf, median, round2} from './auction-economics.mjs'
import {AUCTION_DAY, AUCTION_HOUR} from './public-auctions.mjs'

const WINDOW = 14
// A single bargain is not a normal price. Require three days and a 40% premium.
const GAP = 1.4
const MAX_DETAIL_BYTES = 6800

// The public daily series is p25. Never substitute it for a daily minimum.
export function priceWindow(saved, history, now, current) {
  const today = dayOf(now), days = new Map()
  const observe = (day, price) => {
    if (day >= today - WINDOW && day <= today && Number.isSafeInteger(price) && price > 0)
      days.set(day, Math.min(price, days.get(day) ?? Infinity))
  }
  for (const [d, p] of saved ?? []) observe(d, p)
  for (const [d, p] of history?.lows ?? []) observe(d, p)
  for (const [ms, p] of history?.hourly ?? []) if (ms <= now * 1000) observe(Math.floor(ms / AUCTION_DAY), p)
  const earlier = [...days].filter(([d]) => d < today).map(([, p]) => p)
  if (!earlier.length || !(current > 0)) return null
  const usual = Math.floor(median(earlier))
  return {low: Math.min(...earlier, days.get(today) < current ? days.get(today) : Infinity), usual, current, priceDays: earlier.length,
    ...(earlier.length >= 3 && current >= GAP * usual ? {gap: true, recheck: true} : {})}
}

// Prefer completed days. During a reset remove the latest two hours from
// the fallback sample, including cancelled auctions in the removal counter.
export function normalFlow(history) {
  const {hourly = [], left, usualLeft} = history ?? {}
  const end = hourly.at(-1)
  const prior = end && hourly.filter(r => r[0] < end[0] && r[0] >= end[0] - 2 * AUCTION_HOUR)
  const drop = prior?.length ? Math.max(...prior.map(r => r[4])) - end[4] : 0
  const measured = left?.[1] >= AUCTION_DAY / 2 && left[2] >= 4
  let rate = Number.isFinite(usualLeft) ? usualLeft : measured ? left[0] * AUCTION_DAY / left[1] : null
  if (drop > 0 && usualLeft == null && measured) {
    const start = prior[0][0]
    const removed = hourly.filter(r => r[0] > start).reduce((sum, r) => sum + (r[6] ?? 0), 0)
    const elapsed = left[1] - (end[0] - start)
    rate = elapsed >= AUCTION_DAY / 2 ? Math.max(0, left[0] - removed) * AUCTION_DAY / elapsed : null
  }
  return {...(drop > 0 ? {stockDrop: drop} : {}), ...(rate != null ? {usualLeftPerDay: round2(rate)} : {})}
}

// Two days of repeat personal sales or one day of estimated house sales.
// The latter still discounts removals for cancellations. Never add the two.
export function batchDemand(window, liquidity) {
  if (window?.priceDays !== WINDOW || liquidity.netReturns > 0 || liquidity.unassignedFailures ||
      liquidity.marketSalesCap && !liquidity.sold) return 0
  const own = liquidity.repeatDayUnits > 0 ? (liquidity.sold - liquidity.expired - liquidity.cancelled) / 7 : 0
  const house = liquidity.salesBasis !== 'market_drops' && window.usualLeftPerDay > 0
    ? Math.min(liquidity.marketSalesPerDay ?? 0, window.usualLeftPerDay / 2) : 0
  return Math.floor(Math.max(2 * own, house))
}

export function outcomes(window, house, units, cost, lostDeposits) {
  const net = price => Math.floor(afterCut(price, house) * units - cost - lostDeposits)
  return {...window, lostDeposits, profitLow: net(window.low), profitUsual: net(window.usual), profitCurrent: net(window.current)}
}

export function auctionBatch({quotes, zh, name}) {
  const rows = [], bets = []
  let unchecked = 0
  function trade({item, buyHouse, sellHouse, units, buyPrice, loss, kind, deposit = 0, spendCopper = units * buyPrice}) {
    const window = quotes(item, sellHouse).window
    if (!window || !Number.isFinite(loss)) return null
    return {item, kind, depositCopper: units * deposit, buyHouse, sellHouse, units, buyPrice, spendCopper,
      ...outcomes(window, sellHouse, units, spendCopper, Math.ceil(units * loss))}
  }
  function bet(row) {
    if (!row || row.profitLow >= 0 || Math.max(row.profitCurrent, row.profitUsual) <= 0 || row.units !== 1 || bets.some(b => b.item === row.item && b.sellHouse === row.sellHouse)) return
    bets.push({...row, kind: 'bet', recheck: true})
  }
  function fund(row) {
    if (!row) unchecked++
    else rows.push(row)
  }
  function summary(budget, remainingCopper, scan) {
    const sum = field => rows.reduce((n, r) => n + r[field], 0)
    const spendCopper = sum('spendCopper')
    const depositCopper = sum('depositCopper')
    const reserveCopper = (budget.repairCopper ?? 0) + (budget.trialReserveCopper ?? 0)
    const cash = budget.onHandCopper
    const other = cash == null ? 0 : Math.max(0, cash - remainingCopper - spendCopper - depositCopper - reserveCopper)
    let bytes = MAX_DETAIL_BYTES
    const encoder = new TextEncoder()
    const details = list => {
      const shown = []
      for (const row of list.sort((a,b) => b.profitUsual - a.profitUsual)) {
        const label = name(row.item)
        const detail = {...row, ...(label && {name: [...label].slice(0, 40).join('')})}
        const size = encoder.encode(JSON.stringify(detail)).length
        if (size > bytes) continue
        bytes -= size
        shown.push(detail)
      }
      return shown
    }
    const shown = details(rows), warnings = details(bets)
    return {rows: shown, bets: warnings, funded: rows.length, spendCopper, depositCopper, reserveCopper,
      profitLow: sum('profitLow'), profitUsual: sum('profitUsual'), profitCurrent: sum('profitCurrent'),
      ...(other && {otherReservedCopper: other}), ...(unchecked && {unchecked}),
      ...(rows.length > shown.length && {ordersOmitted: rows.length - shown.length}),
      ...(bets.length > warnings.length && {betsOmitted: bets.length - warnings.length}),
      ...(unchecked || cash == null ? {why: (zh ? '合计只含有历史低价的已出资订单。请核对余额，并补扫两行。' :
        'Totals cover funded orders with observed lows only. Check cash and refresh both scans.') + scan} : {}),
      rules: zh ? '铜币。按过去14天有记录的每日最低价、通常价（中位数）和当前价计算，已扣手续费和预计损失的押金。priceDays 为有记录的天数。下架含撤单，短时库存骤减可能是重置价格。买前复核两行价格。赌单最多一件，不计入计划或日收益。' :
        'Copper. Low and usual use the minimum and median of observed daily lows over 14 days (priceDays sampled), then current, after cut and lost deposits. Removals include cancellations. A sudden drop may be a reset. Verify both prices immediately before buying. One-unit bets excluded from totals and daily profit.'}
  }
  return {trade, fund, bet, summary}
}
