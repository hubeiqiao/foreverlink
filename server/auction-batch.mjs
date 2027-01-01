// One view of the orders actually funded by the cash and depth ledgers.
// All prices are copper per unit. Scenario profits cover the entire order.
import {afterCut} from './auction-deposits.mjs'
import {dayOf, median, netSoldUnits, removalSales, round2} from './auction-economics.mjs'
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

const ACTIVE_SHARE = 0.1
export const HOUSE_SHARE = Math.min(ACTIVE_SHARE, 0.2)
export const HOLD_DAYS = 3
export const SIZE_DAYS = 2

// Only measured house flow can support an active share. A quiet recent
// interval or regional ceiling can lower that estimate, never raise it.
export function houseSales(usualLeftPerDay, left, marketSalesPerDay) {
  if (!(usualLeftPerDay > 0 && marketSalesPerDay > 0)) return 0
  const [units, elapsed, scans] = left ?? []
  const recent = elapsed >= AUCTION_DAY / 2 && scans >= 4 ? removalSales(units * AUCTION_DAY / elapsed, scans) : Infinity
  return Math.min(removalSales(usualLeftPerDay), recent, marketSalesPerDay)
}

export function repeatDemand(liquidity) {
  return liquidity.repeatDayUnits > 0 ? Math.max(0, netSoldUnits(liquidity)) / 7 : 0
}

export function stockLimit(liquidity) {
  const own = repeatDemand(liquidity)
  return Math.floor(own ? SIZE_DAYS * own : HOLD_DAYS * liquidity.salesPerDay)
}

export function batchDemand(window, liquidity, warnings = []) {
  if (!(window?.priceDays >= MIN_PRICE_DAYS)) return 0
  const net = netSoldUnits(liquidity)
  if (net < 0 || (net === 0 && liquidity.sold > 0)) return 0
  const own = repeatDemand(liquidity)
  if (own) return Math.floor(SIZE_DAYS * own)
  if (warnings.includes('flooded_market') || liquidity.salesBasis === 'market_drops' ||
      !(window.usualLeftPerDay > 0 && liquidity.shareBasis === 'active_seller')) return 0
  return stockLimit(liquidity)
}

// Only whole units clear before each expiry. For very slow singles, count
// expiries per unit instead of walking a potentially huge number of days.
export function lotTiming(units, pace, deposit, ahead = 0) {
  const duration = n => Math.ceil((n + ahead) / pace * 100 - 1e-9) / 100
  const daysToSell = Math.max(0.01, duration(units))
  const expiries = Math.ceil(daysToSell) - 1
  const fee = typeof deposit === 'function' ? deposit : n => n * deposit
  let lostDeposits = 0
  if (expiries > units) {
    let previous = 0
    for (let i = 1; i <= units; i++) {
      const end = Math.ceil(duration(i)) - 1
      lostDeposits += (end - previous) * fee(units - i + 1)
      previous = end
    }
  } else {
    for (let d = 1; d <= expiries; d++) {
      const sold = Math.max(0, Math.floor(d * pace + 1e-9) - ahead)
      lostDeposits += fee(units - sold)
    }
  }
  return {daysToSell, lostDeposits: Math.ceil(lostDeposits)}
}

// At a fixed buy and sell price the marginal return falls at each expiry.
// Search the last safe size and compare it with each earlier day's close.
export function bestSize(cap, pace, evaluate) {
  let lo = 1, hi = cap, best, bestUnits
  const consider = units => {
    const result = evaluate(units)
    if (!result) return false
    if (!best || result.profitTotal > best.profitTotal ||
        result.profitTotal === best.profitTotal && units < bestUnits) {
      best = result
      bestUnits = units
    }
    return true
  }
  if (cap > 0 && !consider(cap)) {
    hi--
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (consider(mid)) lo = mid + 1
      else hi = mid - 1
    }
  }
  for (let d = HOLD_DAYS - 1; d > 0; d--) {
    const units = Math.floor(d * pace)
    if (units > 0 && units < bestUnits) consider(units)
  }
  return best
}

export function outcomes(window, house, units, cost, lostDeposits) {
  const net = price => Math.floor(afterCut(price, house) * units - cost - lostDeposits)
  return {...window, lostDeposits, profitLow: net(window.low), profitUsual: net(window.usual), profitCurrent: net(window.current)}
}

// Count a funded lot at most once per day. Keep omitted whole-lot profit
// separate from daily rates, including when every sale time is unknown.
export function dailyProfit(rows, field) {
  let total = 0, timed = 0, omitted = 0
  for (const row of rows) {
    const profit = row[field], days = row.daysToSell
    if (Number.isFinite(days) && days > 0 && Number.isFinite(profit)) {
      total += profit / Math.max(1, days)
      timed++
    } else if (Number.isFinite(profit)) omitted += profit
    else omitted = NaN
  }
  return {timed, perDay: timed || !rows.length ? Math.round(total) : null,
    ...(timed < rows.length && {excluded: {rows: rows.length - timed, profitCopper: Number.isFinite(omitted) ? round2(omitted) : null}})}
}

export const exclusionNote = zh => zh ? '日净利不含未能估算售出时间的订单，excluded 列出单数和整批利润（铜）。' :
  'Daily net excludes untimed lots. See excluded for counts and whole-lot profit in copper.'

export function auctionBatch({quotes, zh, name, own}) {
  const rows = [], bets = []
  const limits = {}
  const sold = own?.results.filter(r => r.status === 'sold' && r.quantity > 0)
  if (sold?.length) limits.recordedSoldUnits7d = sold.reduce((n, r) => n + r.quantity, 0)
  const reasons = {
    saleTime: zh ? '按本行重复净销量和个人份额中较高者估算售出时间，每24小时扣除未售部分的押金。' :
      'Use the higher of repeat net sales here and your own share of demand. Unsold units lose their deposit every 24 hours.',
    ownShare: zh ? '有可靠下架记录时，按本行保守日销量的10%估算个人份额。' : 'With measured removals, use 10% of conservative daily house sales.',
    twoDays: zh ? '按本行约两天的自售净销量备货，扣除库存。' : 'Size for about two days of repeat net sales here, less stock.',
    returns: zh ? '按七天成交量扣除退货。来源不明的退货在每个可能的拍卖行全额扣除。' :
      'Weekly sales are reduced by returns. Deduct unassigned returns in full at each possible house.',
    houseDemand: zh ? '按本行保守日销量的10%估算，最多备三天，扣除库存。' : 'Stock up to three days at 10% of conservative daily house sales, less stock.',
    sameEffect: zh ? '没有独立需求和至少13天低价记录时，同效果只选一道菜。' : 'One dish per effect group unless separate demand and at least 13 daily lows support more.',
    station: zh ? '按近期最低价售出这一批也无法收回制作台成本。' : 'At the recent low, this batch cannot cover the station cost.',
    bulk: zh ? '批量倒卖计入前方低价库存，按个人销量最多备三天，重复自售按两天。' : 'Bulk includes cheaper units ahead. Allow three days at your share, or two days of repeat net sales.',
    budget: zh ? '可用金币或单品、品类预算限制了购买量。' : 'Available cash or the item or category budget limited purchases.',
    risk: zh ? '可能的滞销损失限制了购买量。' : 'Risk of unsold stock limited purchases.',
    supply: zh ? '可买的材料或商品数量有限。' : 'Available materials or listings limited purchases.',
    slow: zh ? '慢售单只试一件，有多日自售记录时最多两件。' : 'Slow lots take one unit, or up to two with repeat sales.',
  }
  const limit = key => { limits[key] = reasons[key] }
  function demandLimit(target, liquidity) {
    if (target && !repeatDemand(liquidity)) return limit('houseDemand')
    if (target && netSoldUnits(liquidity) < liquidity.sold) limit('returns')
    if (repeatDemand(liquidity)) limit('twoDays')
    else limit('ownShare')
  }
  let unchecked = 0, uncheckedProfit = 0
  function trade({item, buyHouse, sellHouse, units, buyPrice, lostDeposits, kind, deposit = 0, spendCopper = units * buyPrice}) {
    const window = quotes(item, sellHouse).window
    if (!window || !Number.isFinite(lostDeposits)) return null
    // Slow lots reserve the relists up front in their cash ledger.
    const depositCopper = units * deposit + (kind === 'slow' ? lostDeposits : 0)
    return {item, kind, depositCopper, buyHouse, sellHouse, units, buyPrice, spendCopper,
      ...outcomes(window, sellHouse, units, spendCopper, lostDeposits)}
  }
  function bet(row) {
    if (!row || row.profitLow >= 0 || Math.max(row.profitCurrent, row.profitUsual) <= 0 || row.units !== 1 || bets.some(b => b.item === row.item && b.sellHouse === row.sellHouse)) return
    bets.push({...row, kind: 'bet', recheck: true})
  }
  function fund(row, daysToSell, shareBasis, expectedProfit) {
    if (shareBasis || row?.lostDeposits > 0) limit('saleTime')
    if (!row) {
      unchecked++
      uncheckedProfit += Number.isFinite(expectedProfit) ? expectedProfit : NaN
    } else rows.push({...row, daysToSell, ...(daysToSell == null ? {why: zh ? '没有可估算售出时间的销量。' :
      'No measured sales rate for this lot.'} : {})})
  }
  function summary(budget, remainingCopper, scan, offset = 0) {
    const sum = field => rows.reduce((n, r) => n + r[field], 0)
    const {perDay, excluded} = dailyProfit(rows, 'profitUsual')
    const netPerDay = budget.onHandCopper == null || (!rows.length && unchecked) ? null : perDay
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
    return {rows: shown, bets: warnings, funded: rows.length, netPerDay, ...(excluded && {excluded}), spendCopper, depositCopper, reserveCopper,
      profitLow: sum('profitLow'), profitUsual: sum('profitUsual'), profitCurrent: sum('profitCurrent'),
      ...(other && {otherReservedCopper: other}), ...(unchecked && {unchecked, uncheckedExpectedProfitCopper: Number.isFinite(uncheckedProfit) ? round2(uncheckedProfit) : null}),
      ...(rows.length > shown.length && {ordersOmitted: rows.length - shown.length}),
      ...(compact.size && {otherColumns: ['item', 'sellHouse', 'units', 'daysToSell'], otherLots: [...compact.values()].map(r => r.lot)}),
      ...(next < rows.length && {nextLotsOffset: next, moreLots: zh ? '用 nextLotsOffset 作为 offset 查更多售出天数。合计已含所有订单。' :
        'Use nextLotsOffset as offset for more sale times. Totals already include every priced lot.'}),
      ...(bets.length > warnings.length && {betsOmitted: bets.length - warnings.length}),
      ...(excluded || unchecked || cash == null ? {why: [
        excluded && exclusionNote(zh),
        unchecked && (zh ? '缺历史价的订单另列整批预期利润，不计入通常价收益。' :
          'Unchecked lots show expected whole-lot profit separately. Their usual price is unknown.'),
        (unchecked || cash == null) && (zh ? '合计只含有历史低价的已出资订单。请核对余额，并补扫两行。' :
          'Totals cover funded orders with observed lows only. Check cash and refresh both scans.') + scan
      ].filter(Boolean).join(' ')} : {}),
      rules: zh ? '整批利润（铜）。日净利按通常价和每单预计售出天数折算，每单至少算一天。按过去14天有记录的每日最低价、通常价（中位数）和当前价计算，已扣手续费和预计损失的押金。priceDays 为有记录的天数。下架含撤单，短时库存骤减可能是重置价格。买前复核两行价格。赌单最多一件，不计入计划或日收益。' :
        'Whole-lot profits in copper. Daily net uses usual prices and estimated sale times, at least one day per lot. Low and usual use the minimum and median of observed daily lows over 14 days (priceDays sampled), then current, after cut and lost deposits. Removals include cancellations. A sudden drop may be a reset. Verify both prices immediately before buying. One-unit bets excluded from totals and daily profit.'}
  }
  return {trade, fund, bet, summary, limits, limit, demandLimit}
}
