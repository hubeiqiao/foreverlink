// One view of the orders actually funded by the cash and depth ledgers.
// All prices are copper per unit. Scenario profits cover the entire order.
import {afterCut} from './auction-deposits.mjs'
import {dayOf, median, netSoldUnits, round2} from './auction-economics.mjs'
import {AUCTION_DAY, AUCTION_HOUR} from './public-auctions.mjs'

const WINDOW = 14
// Allow one missed close while retaining at least one observation for every weekday.
const MIN_PRICE_DAYS = WINDOW - 1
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
function repeatDemand(liquidity) {
  return liquidity.repeatDayUnits > 0 ? netSoldUnits(liquidity) / 7 : 0
}

export function batchDemand(window, liquidity, warnings = []) {
  if (!(window?.priceDays >= MIN_PRICE_DAYS)) return 0
  const net = netSoldUnits(liquidity)
  // With no personal outcomes the house estimate can still stand on its own.
  if (net < 0 || (net === 0 && liquidity.sold > 0)) return 0
  const own = repeatDemand(liquidity)
  // Crowding can invalidate a house estimate without erasing repeat personal sales.
  const house = !warnings.includes('flooded_market') && !(liquidity.marketSalesCap && !liquidity.sold) &&
    liquidity.salesBasis !== 'market_drops' && window.usualLeftPerDay > 0
    ? Math.min(liquidity.marketSalesPerDay ?? 0, window.usualLeftPerDay / 2) : 0
  return Math.floor(Math.max(2 * own, house))
}

export function outcomes(window, house, units, cost, lostDeposits) {
  const net = price => Math.floor(afterCut(price, house) * units - cost - lostDeposits)
  return {...window, lostDeposits, profitLow: net(window.low), profitUsual: net(window.usual), profitCurrent: net(window.current)}
}

export function auctionBatch({quotes, zh, name, own}) {
  const rows = [], bets = []
  const limits = {}
  const sold = own?.results.filter(r => r.status === 'sold' && r.quantity > 0)
  if (sold?.length) limits.recordedSoldUnits7d = sold.reduce((n, r) => n + r.quantity, 0)
  const reasons = {
    saleTime: zh ? '没有自售记录的订单按个人份额估算售出时间，即使按全行需求备货也可能要卖很久。' :
      'Sale times without personal sales use your own share of demand. Even one day of house sales can take much longer to sell.',
    ownShare: zh ? '按 1/(挂单数或价格档数+1) 估算个人份额。' : 'Estimated own share starts at 1/(1 + competing listings or price levels).',
    twoDays: zh ? '按约两天销量备货，再扣除库存。' : 'Size for about two days of sales, less stock.',
    returns: zh ? '按七天成交量扣除退货。来源不明的退货在每个可能的拍卖行全额扣除。' :
      'Weekly sales are reduced by returns. Deduct unassigned returns in full at each possible house.',
    houseDemand: zh ? '按全行约一天的预计销量备货。' : 'Size for one day of estimated house sales.',
    sameEffect: zh ? '没有独立需求和至少13天低价记录时，同效果只选一道菜。' : 'One dish per effect group unless separate demand and at least 13 daily lows support more.',
    station: zh ? '按近期最低价售出这一批也无法收回制作台成本。' : 'At the recent low, this batch cannot cover the station cost.',
    bulk: zh ? '计入排在前面的低价库存，按本行估计日销量的10%备货。' : 'Bulk lots and cheaper stock ahead share 10% of estimated daily house sales.',
    budget: zh ? '可用金币或单品、品类预算限制了购买量。' : 'Available cash or the item or category budget limited purchases.',
    risk: zh ? '可能的滞销损失限制了购买量。' : 'Risk of unsold stock limited purchases.',
    supply: zh ? '可买的材料或商品数量有限。' : 'Available materials or listings limited purchases.',
    slow: zh ? '慢售单只试一件，有多日自售记录时最多两件。' : 'Slow lots take one unit, or up to two with repeat sales.',
  }
  const limit = key => { limits[key] = reasons[key] }
  function demandLimit(target, liquidity) {
    if (target && Math.floor(2 * repeatDemand(liquidity)) < target) return limit('houseDemand')
    if (target && netSoldUnits(liquidity) < liquidity.sold) limit('returns')
    limit('twoDays')
    if (!target && liquidity.shareBasis) limit('ownShare')
  }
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
  function fund(row, daysToSell, shareBasis) {
    if (shareBasis) limit('saleTime')
    if (!row) unchecked++
    else rows.push({...row, daysToSell, ...(daysToSell == null ? {why: zh ? '没有可估算售出时间的销量。' :
      'No measured sales rate for this lot.'} : {})})
  }
  function summary(budget, remainingCopper, scan, offset = 0) {
    const sum = field => rows.reduce((n, r) => n + r[field], 0)
    const spendCopper = sum('spendCopper')
    const depositCopper = sum('depositCopper')
    const reserveCopper = (budget.repairCopper ?? 0) + (budget.trialReserveCopper ?? 0)
    const cash = budget.onHandCopper
    const other = cash == null ? 0 : Math.max(0, cash - remainingCopper - spendCopper - depositCopper - reserveCopper)
    const encoder = new TextEncoder()
    const sizeOf = row => encoder.encode(JSON.stringify(row)).length + 1
    const compact = new Map()
    let bytes = MAX_DETAIL_BYTES
    // Reserve a compact sale time for each order before adding material detail.
    rows.sort((a, b) => b.profitUsual - a.profitUsual)
    const reserve = start => {
      compact.clear()
      bytes = MAX_DETAIL_BYTES
      for (let i = start; i < rows.length; i++) {
        const row = rows[i]
        const lot = [row.item, row.sellHouse, row.units, row.daysToSell]
        const size = sizeOf(lot)
        if (size > bytes) break
        compact.set(row, {lot, size})
        bytes -= size
      }
    }
    reserve(0)
    // Only page when even the short table cannot fit. Ordinary vendor
    // offsets leave the entire combined plan intact.
    const paged = compact.size < rows.length
    const start = paged && Number.isSafeInteger(offset) && offset > 0 && offset < rows.length ? offset : 0
    if (start) reserve(start)
    const next = start + compact.size
    bets.sort((a, b) => b.profitUsual - a.profitUsual)
    const details = list => {
      const shown = []
      for (const row of list) {
        const label = name(row.item)
        const detail = {...row, ...(label && {name: [...label].slice(0, 40).join('')})}
        const size = sizeOf(detail) - (compact.get(row)?.size ?? 0)
        if (size > bytes) continue
        bytes -= size
        compact.delete(row)
        shown.push(detail)
      }
      return shown
    }
    const shown = paged ? [] : details(rows), warnings = details(bets)
    return {rows: shown, bets: warnings, funded: rows.length, spendCopper, depositCopper, reserveCopper,
      profitLow: sum('profitLow'), profitUsual: sum('profitUsual'), profitCurrent: sum('profitCurrent'),
      ...(other && {otherReservedCopper: other}), ...(unchecked && {unchecked}),
      ...(rows.length > shown.length && {ordersOmitted: rows.length - shown.length}),
      ...(compact.size && {otherColumns: ['item', 'sellHouse', 'units', 'daysToSell'], otherLots: [...compact.values()].map(r => r.lot)}),
      ...(next < rows.length && {nextLotsOffset: next, moreLots: zh ? '用 nextLotsOffset 作为 offset 查更多售出天数。合计已含所有订单。' :
        'Use nextLotsOffset as offset for more sale times. Totals already include every priced lot.'}),
      ...(bets.length > warnings.length && {betsOmitted: bets.length - warnings.length}),
      ...(unchecked || cash == null ? {why: (zh ? '合计只含有历史低价的已出资订单。请核对余额，并补扫两行。' :
        'Totals cover funded orders with observed lows only. Check cash and refresh both scans.') + scan} : {}),
      rules: zh ? '整批利润（铜），按每单预计售出天数分别列示。按过去14天有记录的每日最低价、通常价（中位数）和当前价计算，已扣手续费和预计损失的押金。priceDays 为有记录的天数。下架含撤单，短时库存骤减可能是重置价格。买前复核两行价格。赌单最多一件，不计入计划或日收益。' :
        'Whole-lot profits in copper. Days to sell are estimates per lot. Low and usual use the minimum and median of observed daily lows over 14 days (priceDays sampled), then current, after cut and lost deposits. Removals include cancellations. A sudden drop may be a reset. Verify both prices immediately before buying. One-unit bets excluded from totals and daily profit.'}
  }
  return {trade, fund, bet, summary, limits, limit, demandLimit}
}
