// A scan can have more units than its saved price levels. Only the original
// levels tell us what clearing a price costs. Craft quotes floor them at p25.
import {bestSize, dailyProfit, exclusionNote, lotTiming, stockLimit} from './auction-batch.mjs'
import {bulkMarket, houseDemand, itemLimit, sizeBulk, sliding, weekLow} from './auction-bulk.mjs'
import {afterCut} from './auction-deposits.mjs'
import {MIN_SALES_PER_DAY, THIN_UNITS, median, round2, weekHistory} from './auction-economics.mjs'
import {EVIDENCE_WEIGHT, EXIT_DROP, HOLD_DAYS, THIN_LISTINGS} from './auction-flips.mjs'
import {AUCTION_STALE, PUBLIC_AUCTION_SOURCE} from './public-auctions.mjs'

const houses = ['faction', 'neutral']
const columns = ['item', 'name', 'house', 'buyUpTo', 'units', 'cash', 'sellAt', 'normal', 'netEach', 'profitTotal', 'daysToSell', 'stopAt', 'kind', 'check']
const LOSS_SHARE = 0.05
const MAX_ROWS = 10
const MAX_NEAR = 5

// Size a prefix of the book, paying the actual price of each unit. Revisit all
// limits after earlier purchases: a smaller purse can change which level wins.
function sizeLot(candidate, cash) {
  if (candidate.demand) return sizeBulk(candidate, cash)
  const {limits, house, deposit, vendor, salesPerDay, cap, window, active} = candidate
  let best = null, watchAt = 0
  for (const {price, count, priorUnits, priorCost, sellAt, instant} of limits) {
    const proceeds = afterCut(sellAt, house)
    const stopAt = Math.floor(sellAt * (1 - EXIT_DROP))
    const exit = afterCut(stopAt, house)
    const funds = cash - priorCost - priorUnits * deposit
    const risk = cash * LOSS_SHARE
    if (!priorUnits) {
      const loss = lotTiming(1, salesPerDay, deposit).lostDeposits
      watchAt = Math.min(Math.ceil(proceeds - loss) - 1, Math.floor(Math.max(exit - loss, vendor) + risk), funds - deposit)
    }
    // With measured flow, a partial purchase still waits behind the
    // cheaper remainder. Without that evidence keep the recovery screen.
    if (active && priorUnits + count > cap) continue
    const demand = Math.min(count, cap - priorUnits)
    const take = Math.min(demand, Math.floor(funds / (price + deposit)))
    // A partial extra level leaves the previous competing price intact.
    if (take < 1 || (priorUnits && take < count)) continue
    const evaluate = units => {
      const cost = priorCost + price * (units - priorUnits)
      const {daysToSell, lostDeposits} = lotTiming(units, salesPerDay, deposit, active ? priorUnits + count - units : 0)
      if (cost - Math.max(vendor * units, exit * units - lostDeposits) > risk ||
          window && afterCut(window.low, house) * units < cost + lostDeposits) return
      const profitTotal = round2(proceeds * units - cost - lostDeposits)
      if (profitTotal <= 0) return
      return {limit: units < take ? 'risk' : take < demand ? 'budget' : null,
        buyUpTo: price, units, cash: cost + units * deposit, sellAt, netEach: round2(profitTotal / units), profitTotal,
        daysToSell, lostDeposits, stopAt, kind: instant && units === priorUnits + count ? 'instant' : 'recovery'}
    }
    const sized = priorUnits ? evaluate(priorUnits + take) : bestSize(take, salesPerDay, evaluate)
    if (sized && sized.profitTotal > (best?.profitTotal ?? 0)) best = sized
  }
  return {best, watchAt}
}

// For legacy summaries without levels, keep a scan under three hours old while the snapshot agrees:
// levels under its lowest price are sold. Sellers undercut each other by a little all day.
// Only a new low more than 5% cheaper means the price is still falling.
const UNDERCUT = 0.05
function confirmedScan({quote, older, prior, levels, publicLevels, publicBook, assumed, scanKind}) {
  if (quote.missingDepth && !quote.estimate) return {q: quote, missing: 'unknown_depth'}
  if (quote.source === PUBLIC_AUCTION_SOURCE && !assumed && publicLevels?.length)
    return {q: quote, levels: publicLevels, recheck: true}
  if (quote.source !== PUBLIC_AUCTION_SOURCE && !quote.estimate) return {q: quote, levels}
  older = prior ?? older
  if (publicBook && !publicBook.stale && (!older || older.estimate || publicBook.ageSeconds < older.ageSeconds)) {
    older = publicBook
    levels = publicLevels
  }
  if (assumed || !older || older.estimate || !levels?.length || !(older.ageSeconds >= 0 && older.ageSeconds * 1000 < AUCTION_STALE))
    return {q: quote, missing: assumed ? 'assumed_house' : older && !older.estimate && levels?.length ? 'old_scan' : scanKind ?? 'public_only'}
  if (quote.low < older.low * (1 - UNDERCUT)) return {code: 'price_still_falling'}
  const left = levels.filter(([price]) => price >= quote.low)
  if (!left.length) return {code: 'cheap_listings_gone'}
  const gone = levels.reduce((sum, [price, units]) => sum + (price < quote.low ? units : 0), 0)
  if (left.reduce((n, [, units]) => n + units, 0) > quote.totalUnits) return {code: 'depth_changed'}
  return {q: {...older, low: left[0][0], copper: Math.max(older.copper, left[0][0]), totalUnits: older.totalUnits - gone, listings: quote.listings,
    hourly: quote.hourly, left: quote.left, usualLeftPerDay: quote.usualLeftPerDay, stockDrop: quote.stockDrop, removals: quote.removals, supply: quote.totalUnits}, levels: left, recheck: true}
}

export function sameHouseResale({items, own, reserved = new Set(), quotes, assess, facts, cash, changedOn, name, now, batch, considerSlow, zh = false}) {
  const passed = [], misses = [], rejectedCounts = {}, rows = []
  const bulk = [], noDepthByCause = {}
  const screened = new Set(), history = new Set(), evidence = new Set(), depth = new Set(), priced = new Set()
  const reject = code => { rejectedCounts[code] = (rejectedCounts[code] ?? 0) + 1 }
  const evaluate = (item, house) => {
    const view = quotes(item, house), {days, dailyLows, disagreement} = view
    if (!view.quote) return
    priced.add(house)
    const {q, levels, recheck, code, missing} = confirmedScan(view), day = view.day
    if (code) {
      depth.add(house)
      if (!reserved.has(item)) reject(code)
      return
    }
    const real = !q.estimate && levels?.length
    if (real) depth.add(house)
    if (reserved.has(item)) return
    if (!real) {
      const cause = missing ?? 'missing_levels'
      noDepthByCause[cause] = (noDepthByCause[cause] ?? 0) + 1
      return reject('no_depth')
    }
    screened.add(item)
    if (q.stale) return reject('stale_price')
    if (disagreement || view.assumed) return reject('source_disagreement')
    if (q.bait || (levels[0][1] <= 2 && levels[0][0] * 2 <= levels[1]?.[0])) return reject('bait_listing')
    if (levels[0][0] !== q.low) return reject('invalid_depth')
    if (q.totalUnits < THIN_UNITS || (q.listings != null && q.listings < THIN_LISTINGS) || q.warnings?.includes('insufficient_depth')) return reject('thin_market')
    if (!days || days.length < 3) return reject('no_week_of_prices')
    const price = dailyLows ? q.low : q.copper
    const {earlier, medianCopper, medianUnits} = weekHistory(days, {price, units: q.totalUnits, observedDay: day, now})
    if (medianCopper == null) return reject('no_week_of_prices')
    history.add(item)
    const recent = earlier.slice(-3).map(row => row[1])
    const falling = recent[0] > recent[1] && recent[1] > recent[2]
    if (falling && recent[2] > price) return reject('slide')
    if (medianUnits != null && Math.max(q.totalUnits, q.supply ?? 0) > 1.5 * medianUnits) return reject('supply_flood')
    const commodity = bulkMarket(view)
    if (commodity && sliding(view.history?.hourly)) return reject('slide')
    const normal = Math.floor(Math.min(medianCopper, median(recent)))
    const low = levels[0][0]
    if (afterCut(normal, house) <= low) return reject('no_margin')
    const vendorBuy = facts[item]?.buy
    if (vendorBuy > 0 && vendorBuy < low) return reject('vendor_cheaper')
    const limits = []
    let priorCost = 0, priorUnits = 0, unknown = false, cheaper = false
    for (let i = 0; i < levels.length; i++) {
      const [price, count] = levels[i], next = levels[i + 1]?.[0]
      if (!(Number.isFinite(price) && price > 0 && Number.isSafeInteger(count) && count > 0) || next <= price || priorUnits + count > q.totalUnits) return reject('invalid_depth')
      if (next == null && priorUnits + count < q.totalUnits) {
        unknown = true
        break
      }
      const sellAt = Math.min(normal, next == null ? normal : next - 1)
      if (vendorBuy > 0 && vendorBuy < Math.max(price, sellAt)) cheaper = true
      else if (afterCut(sellAt, house) * (priorUnits + count) > priorCost + price * count)
        limits.push({price, count, priorCost, priorUnits, sellAt, instant: sellAt < normal})
      priorUnits += count
      priorCost += price * count
    }
    if (!limits.length) return reject(cheaper ? 'vendor_cheaper' : unknown ? 'unknown_next_price' : 'no_margin')
    if (changedOn(item)) return reject('official_change')
    const {quote, liquidity} = assess(item, q)
    const {salesPerDay, salesBasis, marketSalesPerDay, pace} = liquidity
    const houseWarning = q.warnings?.includes('house_unknown') && 'house_unknown'
    if (!(salesPerDay > 0) || !EVIDENCE_WEIGHT[salesBasis]) return reject('no_sales_evidence')
    if (Math.max(marketSalesPerDay ?? 0, salesBasis === 'own_sales' ? salesPerDay : 0) < MIN_SALES_PER_DAY) {
      // Buying one cheap unit only creates a trade if it clears that entire level.
      const first = limits[0]
      if (considerSlow && !first.priorUnits && first.count <= 2 && !falling && !view.assumed && !view.quote.bait)
        considerSlow({item, buyHouse: house, sellHouse: house, buy: q, sell: view.quote, view, quote, liquidity,
          buyPrice: low, sellPrice: first.sellAt, required: first.count, recheck})
      return reject('slow_market')
    }
    evidence.add(item)
    const bulkOrder = commodity && (salesBasis !== 'own_sales' || view.marketAge < AUCTION_STALE && marketSalesPerDay > 0)
    const open = own?.byHouse[house]?.[item]?.open ?? 0
    const cap = Math.max(0, Math.max(1, stockLimit(liquidity)) - open)
    if (!bulkOrder && salesPerDay * HOLD_DAYS < 1) return reject('slow_for_you')
    if (cash == null) return reject('gold_unknown')
    const {depositCopper: deposit} = quote
    if (deposit == null || quote.expectedDepositLossCopper == null) return reject('unknown_deposit')
    if (bulkOrder) {
      const demand = houseDemand(view, liquidity)
      if (!demand) return reject('no_house_flow')
      demand.cap = cap
      if (!cap) return reject('stock_covers_demand')
      if (medianUnits == null) return reject('unknown_supply')
      if (levels.length === 1) return reject('no_margin')
      if (demand.dailySales * 7 < q.totalUnits) return reject('heavy_supply')
      if (view.quote.low < levels[0][0]) return reject('unknown_queue')
      const supported = earlier.map(r => r[1]).sort((a, b) => b - a)[2]
      const candidate = {item, house, low, levels, demand, deposit, salesPerDay, window: view.window, itemBudget: itemLimit(cash), vendorBuy,
        normal: Math.min(normal, supported), lowWeek: weekLow(view, now),
        check: [houseWarning, pace === 'region_best_case' && pace, 'recheck_price'].filter(Boolean).join(', ')}
      const {best, code} = sizeBulk(candidate, cash)
      if (!best) {
        if (code === 'over_budget') batch?.limit('budget')
        return reject(code)
      }
      passed.push({candidate, best, score: best.profitTotal * EVIDENCE_WEIGHT[salesBasis]})
      return
    }
    // A lower low can itself trigger a slide or the scan's bait guard. Such a
    // price is not a useful watch point, even if the arithmetic would pass.
    const candidate = {item, house, low, normal, limits, deposit, cap, window: view.window, salesPerDay, shareBasis: liquidity.shareBasis,
      active: liquidity.shareBasis === 'active_seller',
      watchFloor: Math.max(dailyLows && falling ? recent[2] : 1,
        levels[0][1] <= 2 && levels.length > 1 ? Math.floor(levels[1][0] / 2) + 1 : 1),
      vendor: facts[item]?.sellObserved ? facts[item].sell : 0, check: [houseWarning, pace === 'region_best_case' && pace, recheck && 'recheck_price'].filter(Boolean).join(', ') || 'passes'}
    const {best, watchAt} = sizeLot(candidate, cash)
    if (!best) {
      const loss = lotTiming(1, salesPerDay, deposit).lostDeposits
      if (view.window && afterCut(view.window.low, house) < low + loss) {
        batch?.bet({...batch.trade({item, buyHouse: house, sellHouse: house, kind: 'resale', units: 1,
          buyPrice: low, deposit, lostDeposits: loss}), sellAt: limits[0].sellAt})
        return reject('loss_at_recent_low')
      }
      return miss(candidate, watchAt, cash)
    }
    passed.push({candidate, best, score: best.profitTotal * EVIDENCE_WEIGHT[salesBasis]})
  }
  const miss = ({item, house, low, deposit, watchFloor}, watchAt, balance) => {
    const code = balance < low + deposit ? 'over_budget' : 'loss_or_margin'
    if (code === 'over_budget') batch?.limit('budget')
    reject(code)
    if (watchAt >= watchFloor && watchAt < low) misses.push({item, house, low, watchAt, code})
  }
  for (const item of items) for (const house of houses) evaluate(item, house)
  passed.sort((a, b) => b.score - a.score || a.candidate.item - b.candidate.item)
  // The display limit is not a spending limit. Reserve and total every funded
  // lot, and show the highest-ranked ten without repeating names for the rest.
  const fundedItems = new Set(), profits = []
  const bulkSpend = new Map()
  let remainingCopper = cash
  for (const {candidate, best} of passed) {
    const {item, house, normal, check} = candidate
    if (candidate.demand) candidate.itemBudget -= bulkSpend.get(item) ?? 0
    const sized = remainingCopper === cash ? {best} : sizeLot(candidate, remainingCopper)
    if (!sized.best) {
      if (sized.code === 'over_budget') batch?.limit('budget')
      if (sized.code) reject(sized.code)
      else miss(candidate, sized.watchAt, remainingCopper)
      continue
    }
    const lot = sized.best
    const scenario = batch?.trade({item, buyHouse: house, sellHouse: house, kind: 'resale', units: lot.units,
      buyPrice: lot.buyUpTo, spendCopper: lot.cash - lot.units * candidate.deposit, deposit: candidate.deposit, lostDeposits: lot.lostDeposits})
    if (scenario?.profitLow < 0) {
      reject('loss_at_recent_low')
      continue
    }
    if (lot.limit) batch?.limit(lot.limit)
    batch?.fund(scenario, lot.daysToSell, candidate.shareBasis, lot.profitTotal)
    if (candidate.demand) bulkSpend.set(item, (bulkSpend.get(item) ?? 0) + lot.cash)
    remainingCopper -= lot.cash
    fundedItems.add(item)
    profits.push(lot)
    if (rows.length >= MAX_ROWS) continue
    if (lot.detail) bulk.push({item, house, ...lot.detail})
    rows.push([item, [...(name(item) || String(item))].slice(0, 40).join(''), house, lot.buyUpTo, lot.units, lot.cash, lot.sellAt, normal, lot.netEach,
      lot.profitTotal, lot.daysToSell, lot.stopAt, lot.kind, check])
  }
  const nearest = misses.sort((a, b) => b.watchAt / b.low - a.watchAt / a.low || a.item - b.item)
    .slice(0, MAX_NEAR).map(r => ({...r, name: [...(name(r.item) || String(r.item))].slice(0, 40).join('')}))
  const unavailable = {}
  for (const house of houses) if (!depth.has(house)) unavailable[house] = priced.has(house)
    ? (zh ? '未知。只有汇总价，没有各档数量。' : 'Unknown. Summary prices have no real listing depth.')
    : (zh ? '未知。没有价格。' : 'Unknown. No prices.')
  const {perDay, excluded} = dailyProfit(profits, 'profitTotal')
  return {remainingCopper, fundedItems, resale: {columns, rows, rejectedCounts, noDepthByCause, ...(bulk.length && {bulk}), nearest, unavailable, funded: profits.length,
    ...(screened.size && cash != null ? {profitPerDay: perDay, ...(excluded && {excluded, why: exclusionNote(zh)})}
      : {profitPerDay: null, why: cash == null ? 'The gold on hand is unknown.' : 'No scan with listing depth.'}),
    screened: screened.size, withWeek: history.size, withSales: evidence.size},
    resaleRules: 'Copper. Top 10 by evidence-weighted profit. Count all funded lots once at most per day. Cash includes deposits. ' +
      'Normal is the lower 7/3-day median. Instant undercuts below normal. Recovery bets on a rebound. Skip slides, supply floods and recent changes. ' +
      'Allow up to 3 days at 10% of conservative house sales or 2 days of repeat net sales here. Bulk includes cheaper units ahead and caps cash per item at 5%. Weekly downside includes today’s dip. Recheck prices before buying.'}
}

const sum = values => values.every(Number.isFinite) ? Math.round(values.reduce((a, b) => a + b, 0)) : null
// Nothing passed is 0. Not checked is null, with the reason.
export function goldPerDay({budget, crossHouse, resale, slowLots, vendor, remainingCopper, goal, zh = false}) {
  const cash = remainingCopper != null
  const crafts = cash && budget.totalCashCopper != null ? dailyProfit(budget.rows, 'expectedProfitCopper') : null
  const flips = cash && crossHouse ? dailyProfit(crossHouse.filter(r => r.recommendBuy), 'profitTotal') : null
  const excluded = {}
  for (const [key, part] of Object.entries({crafts, crossHouse: flips, resale, slowLots}))
    if (cash && part?.excluded) excluded[key] = part.excluded
  const partial = Object.keys(excluded).length > 0
  const parts = {
    crafts: crafts?.perDay ?? null,
    crossHouse: flips?.perDay ?? null,
    resale: cash && resale.screened ? resale.profitPerDay : null,
    slowLots: cash && slowLots ? slowLots.profitPerDay : null}
  const vendorOneOff = cash && vendor.length ? sum(vendor.filter(r => r.recommendBuy && r.unitsToBuy).map(r => (r.profitEach ?? r.profitPerCraft) * r.unitsToBuy)) : null
  const known = Object.values(parts).filter(Number.isFinite)
  const missing = Object.entries({...parts, vendorOneOff}).filter(([k, v]) => v === null && !excluded[k]).map(([k]) => k)
  const tiedUpCopper = !cash ? null :
    budget.totalCashCopper + budget.depositCopper + budget.remainingCopper - budget.trialReserveCopper - remainingCopper
  const timed = crafts?.timed || flips?.timed || resale.funded > (resale.excluded?.rows ?? 0) || slowLots?.rows?.length
  const total = known.length && (!partial || timed) ? sum(known) : null
  const target = Number.isSafeInteger(goal) && goal > 0
  return {...parts, vendorOneOff, total, ...(partial && {excluded}), tiedUpCopper, slowLotsTiedUpCopper: slowLots?.tiedUpCopper ?? null,
    ...(target ? {goalCopper: goal, cashCopper: budget.onHandCopper ?? null, daysToGoal: null} : {}),
    screened: resale.screened, withWeek: resale.withWeek, withSales: resale.withSales,
    ...(partial || missing.length || target ? {why: [
      partial && exclusionNote(zh),
      missing.length && (zh ? `未核算 ${missing.join(', ')}，合计不含这些项目。` : `Not checked: ${missing.join(', ')}. The total leaves them out.`),
      slowLots?.why,
      target && (zh ? '这些批次不一定每天都有，无法推算达标时间。' : 'These batches may not recur, so there is no goal date.')
    ].filter(Boolean).join(' ')} : {}),
    say: zh ? '这只是所列批次按所示价格全部卖出时的每日净利（铜）。不是市场上限，也不能用来推算多久达标。切勿把目标拆成虚构的分类收入。' :
      'Net copper/day of the listed batches if all sell at the prices shown. This is not the most the market allows. Never work out the days to a goal from it. Never split a goal into invented category amounts.'}
}
