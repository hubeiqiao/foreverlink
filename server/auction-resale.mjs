// A scan can have more units than its saved price levels. Only the original
// levels tell us what clearing a price costs. Craft quotes floor them at p25.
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
function sizeLot({limits, house, deposit, loss, vendor, salesPerDay}, cash) {
  let best = null, watchAt = 0
  for (const {price, count, priorUnits, priorCost, sellAt, instant} of limits) {
    const proceeds = afterCut(sellAt, house) - loss
    const stopAt = Math.floor(sellAt * (1 - EXIT_DROP))
    const exit = Math.max(vendor, afterCut(stopAt, house) - loss)
    const risk = cash * LOSS_SHARE - (priorCost - priorUnits * exit)
    const funds = cash - priorCost - priorUnits * deposit
    if (!priorUnits) watchAt = Math.min(Math.ceil(proceeds) - 1, Math.floor(exit + risk), funds - deposit)
    const demand = Math.min(count, Math.floor(HOLD_DAYS * salesPerDay) - priorUnits)
    const safe = price > exit ? Math.min(demand, Math.floor(risk / (price - exit))) : demand
    const take = Math.min(safe, Math.floor(funds / (price + deposit)))
    // A partial extra level leaves the same competing price as the previous
    // limit. Buying a slice of the first level is a recovery bet only.
    if (take < 1 || (priorUnits && take < count)) continue
    const units = priorUnits + take, cost = priorCost + price * take
    const profitTotal = round2(proceeds * units - cost)
    if (profitTotal <= (best?.profitTotal ?? 0)) continue
    best = {limit: take < safe ? 'budget' : safe < demand ? 'risk' : null,
      buyUpTo: price, units, cash: cost + units * deposit, sellAt, netEach: round2(profitTotal / units), profitTotal,
      daysToSell: round2(units / salesPerDay), stopAt, kind: instant && take === count ? 'instant' : 'recovery'}
  }
  return {best, watchAt}
}

// The hourly snapshot has no listing depth. A scan of the last three hours keeps its levels while the snapshot agrees:
// levels under its lowest price are sold. Sellers undercut each other by a little all day.
// Only a new low more than 5% cheaper means the price is still falling.
const UNDERCUT = 0.05
function confirmedScan({quote, older, levels}) {
  if (quote.source !== PUBLIC_AUCTION_SOURCE) return {q: quote, levels}
  if (!older || older.estimate || !levels?.length || older.ageSeconds * 1000 >= AUCTION_STALE) return {q: quote}
  if (quote.low < older.low * (1 - UNDERCUT)) return {code: 'price_still_falling'}
  const left = levels.filter(([price]) => price >= quote.low)
  if (!left.length) return {code: 'cheap_listings_gone'}
  const gone = levels.reduce((sum, [price, units]) => sum + (price < quote.low ? units : 0), 0)
  return {q: {...older, low: left[0][0], copper: Math.max(older.copper, left[0][0]), totalUnits: older.totalUnits - gone, listings: quote.listings,
    hourly: quote.hourly, left: quote.left, supply: quote.totalUnits}, levels: left, recheck: true}
}

export function sameHouseResale({items, reserved = new Set(), quotes, assess, facts, cash, changedOn, name, now, batch, considerSlow, zh = false}) {
  const passed = [], misses = [], rejectedCounts = {}, rows = []
  const screened = new Set(), history = new Set(), evidence = new Set(), depth = new Set(), priced = new Set()
  const reject = code => { rejectedCounts[code] = (rejectedCounts[code] ?? 0) + 1 }
  const evaluate = (item, house) => {
    const view = quotes(item, house), {days, dailyLows, disagreement} = view
    if (!view.quote) return
    priced.add(house)
    const {q, levels, recheck, code} = confirmedScan(view), day = view.day
    if (code) {
      depth.add(house)
      if (!reserved.has(item)) reject(code)
      return
    }
    const real = q.source !== PUBLIC_AUCTION_SOURCE && !q.estimate && levels?.length
    if (real) depth.add(house)
    if (reserved.has(item)) return
    if (!real) return reject('no_depth')
    screened.add(item)
    if (q.stale) return reject('stale_price')
    if (disagreement) return reject('source_disagreement')
    if (q.bait) return reject('bait_listing')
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
    const normal = Math.floor(Math.min(medianCopper, median(recent)))
    const low = levels[0][0]
    if (afterCut(normal, house) <= low) return reject('no_margin')
    const vendorBuy = facts[item]?.buy
    if (vendorBuy > 0 && vendorBuy < low) return reject('vendor_cheaper')
    const limits = []
    let priorCost = 0, priorUnits = 0, unknown = false, cheaper = false
    for (let i = 0; i < levels.length; i++) {
      const [price, count] = levels[i], next = levels[i + 1]?.[0]
      if (!(price > 0 && count > 0) || next <= price || priorUnits + count > q.totalUnits) return reject('invalid_depth')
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
    if (salesPerDay * HOLD_DAYS < 1) return reject('slow_for_you')
    if (cash == null) return reject('gold_unknown')
    const {depositCopper: deposit, expectedDepositLossCopper: loss} = quote
    if (deposit == null || loss == null) return reject('unknown_deposit')
    // A lower low can itself trigger a slide or the scan's bait guard. Such a
    // price is not a useful watch point, even if the arithmetic would pass.
    const candidate = {item, house, low, normal, limits, deposit, loss, salesPerDay, shareBasis: liquidity.shareBasis,
      watchFloor: Math.max(dailyLows && falling ? recent[2] : 1,
        levels[0][1] <= 2 && levels.length > 1 ? Math.floor(levels[1][0] / 2) + 1 : 1),
      vendor: facts[item]?.sellObserved ? facts[item].sell : 0, check: [pace === 'region_best_case' && pace, recheck && 'recheck_price'].filter(Boolean).join(', ') || 'passes'}
    const {best, watchAt} = sizeLot(candidate, cash)
    if (!best) return miss(candidate, watchAt, cash)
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
  let remainingCopper = cash
  for (const {candidate, best} of passed) {
    const {item, house, normal, check} = candidate
    const sized = remainingCopper === cash ? {best} : sizeLot(candidate, remainingCopper)
    if (!sized.best) {
      miss(candidate, sized.watchAt, remainingCopper)
      continue
    }
    const lot = sized.best
    const scenario = batch?.trade({item, buyHouse: house, sellHouse: house, kind: 'resale', units: lot.units,
      buyPrice: lot.buyUpTo, spendCopper: lot.cash - lot.units * candidate.deposit, deposit: candidate.deposit, loss: candidate.loss})
    if (scenario?.profitLow < 0) {
      const first = candidate.limits[0]
      batch.bet({...batch.trade({item, buyHouse: house, sellHouse: house, kind: 'resale', units: 1,
        buyPrice: first.price, deposit: candidate.deposit, loss: candidate.loss}), sellAt: first.sellAt})
      reject('loss_at_recent_low')
      continue
    }
    if (lot.limit) batch?.limit(lot.limit)
    batch?.fund(scenario, lot.daysToSell, candidate.shareBasis)
    remainingCopper -= lot.cash
    fundedItems.add(item)
    profits.push(daily(lot.profitTotal, lot.daysToSell))
    if (rows.length >= MAX_ROWS) continue
    rows.push([item, name(item), house, lot.buyUpTo, lot.units, lot.cash, lot.sellAt, normal, lot.netEach,
      lot.profitTotal, lot.daysToSell, lot.stopAt, lot.kind, check])
  }
  const nearest = misses.sort((a, b) => b.watchAt / b.low - a.watchAt / a.low || a.item - b.item)
    .slice(0, MAX_NEAR).map(r => ({...r, name: name(r.item)}))
  const unavailable = {}
  for (const house of houses) if (!depth.has(house)) unavailable[house] = priced.has(house)
    ? (zh ? '未知。只有汇总价，没有各档数量。' : 'Unknown. Summary prices have no real listing depth.')
    : (zh ? '未知。没有价格。' : 'Unknown. No prices.')
  return {remainingCopper, fundedItems, resale: {columns, rows, rejectedCounts, nearest, unavailable, funded: profits.length,
    ...(screened.size && cash != null ? {profitPerDay: sum(profits)}
      : {profitPerDay: null, why: cash == null ? 'The gold on hand is unknown.' : 'No scan with listing depth.'}),
    screened: screened.size, withWeek: history.size, withSales: evidence.size},
    resaleRules: 'Copper. Top 10 by evidence-weighted profit. Count all funded lots once at most per day. Cash includes deposits. ' +
      'Normal is the lower 7/3-day median. Instant undercuts below normal. Recovery bets on a rebound. Skip slides, supply floods and recent changes. ' +
      'Size for 3 days of sales and at most 5% loss at stopAt. Check region_best_case first. recheck_price: listings come from a scan older than the latest hourly prices, so look before buying. watchAt assumes unchanged supply and demand. ' +
      'Counts are distinct items with depth, enough history, then potentially profitable dips with sales evidence.'}
}

// A fast sale does not prove that a second cheap lot will appear the same day.
const daily = (profit, days) => Number.isFinite(days) && days > 0 && Number.isFinite(profit) ? profit / Math.max(1, days) : null
const sum = values => values.every(Number.isFinite) ? Math.round(values.reduce((a, b) => a + b, 0)) : null
// Nothing passed is 0. Not checked is null, with the reason.
export function goldPerDay({budget, crossHouse, resale, slowLots, vendor, remainingCopper, goal, zh = false}) {
  const cash = remainingCopper != null
  const parts = {
    crafts: cash && budget.totalCashCopper != null ? sum(budget.rows.map(r => daily(r.expectedProfitCopper, r.daysToSell))) : null,
    crossHouse: cash && crossHouse ? sum(crossHouse.filter(r => r.recommendBuy).map(r => daily(r.profitTotal, r.daysToSell))) : null,
    resale: cash && resale.screened ? resale.profitPerDay : null,
    slowLots: cash && slowLots ? slowLots.profitPerDay : null}
  const vendorOneOff = cash && vendor.length ? sum(vendor.filter(r => r.recommendBuy && r.unitsToBuy).map(r => (r.profitEach ?? r.profitPerCraft) * r.unitsToBuy)) : null
  const known = Object.values(parts).filter(Number.isFinite)
  const missing = Object.entries({...parts, vendorOneOff}).filter(([, v]) => v === null).map(([k]) => k)
  const tiedUpCopper = !cash ? null :
    budget.totalCashCopper + budget.depositCopper + budget.remainingCopper - budget.trialReserveCopper - remainingCopper
  const total = known.length ? sum(known) : null
  const target = Number.isSafeInteger(goal) && goal > 0
  return {...parts, vendorOneOff, total, tiedUpCopper, slowLotsTiedUpCopper: slowLots?.tiedUpCopper ?? null,
    ...(target ? {goalCopper: goal, cashCopper: budget.onHandCopper ?? null, daysToGoal: null} : {}),
    screened: resale.screened, withWeek: resale.withWeek, withSales: resale.withSales,
    ...(missing.length || target ? {why: [
      missing.length && (zh ? `未核算 ${missing.join(', ')}，合计不含这些项目。` : `Not checked: ${missing.join(', ')}. The total leaves them out.`),
      slowLots?.why,
      target && (zh ? '这些批次不一定每天都有，无法推算达标时间。' : 'These batches may not recur, so there is no goal date.')
    ].filter(Boolean).join(' ')} : {}),
    say: zh ? '这只是所列批次按所示价格全部卖出时的每日净利（铜）。批量取得保守，所以不是市场上限，也不能用来推算多久达标。切勿把目标拆成虚构的分类收入。' :
      'Net copper/day of the listed batches if all sell at the prices shown. The batches are small by design, so this is not the most the market allows. Never work out the days to a goal from it. Never split a goal into invented category amounts.'}
}
