import guidance from '../data/auction-guidance.json' with {type: 'json'}
// Buy at one house, sell at the other. Every check below must pass. A gap that fails one is reported with its code,
// so the assistant can say why it is bait. Fees were measured on Forever; the thresholds are starting values.
import {batchDemand, bestSize, HOLD_DAYS, HOUSE_SHARE as SIZE_OF_SALES, lotTiming, repeatDemand, SIZE_DAYS, stockLimit} from './auction-batch.mjs'
import {afterCut, auctionDeposit, saleCutPercent} from './auction-deposits.mjs'
import {CHANGE_COOLDOWN_HOURS, MAX_SUPPLY_DAYS, MIN_SALES_PER_DAY, board, boardRow, money, round2, weekStats} from './auction-economics.mjs'

export const MIN_RETURN = 0.15 // net profit over the buy price
export const EXIT_DROP = 0.15 // the sale must survive this fall, and a real fall this large ends the flip
export const MIN_BUY_DEPTH = 3 // units at the buy price
export const MAX_GAP = 3 // a price ratio between the houses above this is a disagreement, not a margin
export const THIN_LISTINGS = 3 // fewer listings at the selling house are one or two sellers' wish, not a price
export {HOLD_DAYS, SIZE_DAYS, SIZE_OF_SALES}
export const GOLD_SHARE = 0.05 // per item
export const CONSUMABLE_GOLD_SHARE = 0.2 // herbs, potions, elixirs and flasks together
export const EVIDENCE_WEIGHT = {own_sales: 1, public_removals: 0.7, market_drops: 0.5}
const REJECTED_ROWS = 8
const DIRECTION_ROWS = 10
const NEAR_MARGIN = 0.05 // net over the buy price that still makes a rejected flip worth naming
const NEAR_CODES = new Set(['oversupplied', 'thin_margin', 'slow_market', 'no_safety_margin', 'watch_falling_price', 'thin_buy_depth', 'slow_for_you'])

// quotes(item, house) gives {buy, sell, own, days, dropped, disagreement}: the newest trusted view and the older own view.
// assess(item, quote) gives the shared turnover and deposit estimate at the selling house.
export function crossHouseFlips({items, quotes, assess, facts, cash, regionPerDay, changedOn, consumable, name, now, batch, own, considerSlow, zh = false}) {
  const passed = [], rejected = []
  const evaluate = (item, buyHouse, sellHouse) => {
    const from = quotes(item, buyHouse), to = quotes(item, sellHouse)
    const seenBuy = from.quote ?? from.older, seenSell = to.quote ?? to.older
    if (!seenBuy || !seenSell) return
    const cut = saleCutPercent[sellHouse]
    // The naive reading, lowest against lowest, is what a player or an addon would call a flip.
    const gap = Math.max(afterCut(seenSell.low, sellHouse), afterCut(seenSell.copper, sellHouse)) - Math.min(seenBuy.low, seenBuy.copper)
    if (gap <= 0) return
    const base = {item, buyHouse, sellHouse}
    let near = {}
    const reject = code => { rejected.push({...base, code, near, gapCopper: Math.round(gap), buyPrice: seenBuy.low, sellPrice: seenSell.low}) }
    const buy = from.quote, sell = to.quote
    if (!buy) return reject('no_units')
    if (!sell) return reject('no_sell_price')
    if (buy.missingDepth || sell.missingDepth) return reject('unknown_depth')
    if (buy.stale || sell.stale) return reject('stale_price')
    if (from.disagreement || to.disagreement || sell.copper > MAX_GAP * buy.copper) return reject('source_disagreement')
    const stats = weekStats(to.days, {price: to.dailyLows ? sell.low : sell.copper, units: sell.totalUnits, observedDay: to.day, now})
    // Without a listing count, the units still bound it.
    const thin = (sell.listings ?? sell.totalUnits) < THIN_LISTINGS
    const {quote, liquidity} = assess(item, sell)
    const sellPrice = Math.round(Math.min(sell.copper, quote.unitPriceCopper ?? Infinity, stats.medianCopper ?? Infinity, (thin ? stats.previousCopper : null) ?? Infinity))
    const {salesPerDay, salesBasis} = liquidity
    const loss = salesPerDay > 0 && quote.depositCopper != null ? lotTiming(1, salesPerDay, quote.depositCopper).lostDeposits : 0
    const net = copper => afterCut(copper, sellHouse) - loss - buy.copper
    near = {buyCopper: buy.copper, sellCopper: sellPrice, netCopper: round2(net(sellPrice)), salesPerDay}
    if (!(salesPerDay > 0)) return reject(salesBasis === 'none' && regionPerDay(item) > 0 ? 'region_rate_only' : 'no_sales_evidence')
    const marketSales = Math.max(liquidity.marketSalesPerDay ?? 0, salesBasis === 'own_sales' ? salesPerDay : 0)
    const slow = marketSales < MIN_SALES_PER_DAY
    if (slow && !considerSlow) return reject('slow_market')
    const daysOfSupply = marketSales > 0 ? sell.totalUnits / marketSales : Infinity
    near.daysOfSupply = Number.isFinite(daysOfSupply) ? round2(daysOfSupply) : null
    const sound = !thin && !buy.bait && !sell.bait && !from.assumed && !to.assumed &&
      !buy.warnings?.includes('insufficient_depth') && !sell.warnings?.includes('insufficient_depth') &&
      quote.depositCopper != null && quote.expectedDepositLossCopper != null &&
      !(facts[item]?.buy > 0 && facts[item].buy < buy.copper)
    const trial = batch && quote.expectedDepositLossCopper != null && batch.trade({...base, kind: 'flip', buyPrice: buy.copper, units: 1, lostDeposits: loss, deposit: quote.depositCopper})
    const demand = trial && sound && !slow ? batchDemand(to.window, liquidity) : 0
    const gapTrade = demand > 0 && trial.gap && trial.profitLow >= 0
    const stopCopper = Math.floor(sellPrice * (1 - EXIT_DROP))
    // Preserve the fast screen's first-failure counts while checking the other
    // gates before allowing a longer holding period.
    const failure = daysOfSupply > MAX_SUPPLY_DAYS ? 'oversupplied'
      : stats.price === 'down' && stats.supply === 'up' ? 'falling_price_rising_supply'
      : stats.price === 'down' && stats.supply === 'down' ? 'watch_falling_price'
      : !gapTrade && net(sellPrice) < MIN_RETURN * buy.copper ? 'thin_margin'
      : !gapTrade && net(stopCopper) < 0 ? 'no_safety_margin'
      : changedOn(item) ? 'official_change'
      : buy.accessible < MIN_BUY_DEPTH ? 'thin_buy_depth' : null
    if (slow) {
      if (!failure && !thin && stats.price !== 'down' && !buy.bait && !sell.bait && !from.assumed && !to.assumed &&
          !buy.warnings?.includes('insufficient_depth') && !sell.warnings?.includes('insufficient_depth'))
        considerSlow({...base, buy, sell, view: to, quote, liquidity, buyPrice: buy.copper, sellPrice})
      return reject('slow_market')
    }
    if (trial?.profitLow < 0) {
      if (sound && !changedOn(item) && stats.price !== 'down' && buy.accessible >= MIN_BUY_DEPTH) batch.bet(trial)
      return reject('loss_at_recent_low')
    }
    if (trial?.gap && !demand) return reject('unconfirmed_gap')
    if (failure) return reject(failure)
    const affordable = cash == null ? Infinity : Math.floor(cash * GOLD_SHARE / buy.copper)
    if (affordable < 1) {
      batch?.limit('budget')
      return reject('over_budget')
    }
    const existing = own?.byHouse[sellHouse]?.[item]?.open ?? 0
    const marketLimit = Math.max(1, Math.floor(marketSales * SIZE_OF_SALES * SIZE_DAYS))
    const ownLimit = Math.max(1, Math.floor(salesPerDay * SIZE_DAYS))
    const target = demand || (repeatDemand(liquidity) ? Math.max(1, stockLimit(liquidity)) : Math.min(marketLimit, ownLimit))
    const cap = Math.min(buy.accessible, affordable, target - existing)
    if (cap < 1) return reject('stock_covers_demand')
    if (salesPerDay * HOLD_DAYS < 1) return reject('slow_for_you')
    const size = max => bestSize(Math.min(max, Math.floor(HOLD_DAYS * salesPerDay)), salesPerDay, units => {
      const {daysToSell, lostDeposits} = lotTiming(units, salesPerDay, quote.depositCopper ?? 0)
      const profit = p => (afterCut(p, sellHouse) - buy.copper) * units - lostDeposits
      const profitTotal = profit(sellPrice)
      if (trial && profit(trial.low) < 0) return
      if (!gapTrade && (profitTotal < MIN_RETURN * buy.copper * units || profit(stopCopper) < 0)) return
      const each = lostDeposits / units
      const netProfitEach = round2(profitTotal / units)
      return {unitsToBuy: units, profitTotal, daysToSell, lostDeposits, netProfitEach,
        reason: `${salesBasis === 'own_sales' ? '~' : 'At most ~'}${round2(marketSales)} sales/day ${liquidity.pace === 'region_best_case' ? 'in the whole region, so fewer ' : ''}at ${sellHouse}, ${round2(daysOfSupply)} days of supply, ${Math.round(100 * netProfitEach / buy.copper)}% net after the ${cut}% cut.`,
        expectedDepositLossCopper: quote.depositCopper == null ? null : round2(each),
        breakEvenCopper: Math.ceil((buy.copper + each) / (1 - cut / 100)),
        profitPerDayCopper: Math.round(profitTotal / Math.max(1, daysToSell))}
    })
    const order = size(cap)
    if (!order) return reject('loss_at_recent_low')
    const {buy: vendorCopper, buyStamp} = facts[item] ?? {}, vendorCheaper = vendorCopper > 0 && vendorCopper < buy.copper
    const warnings = [quote.depositCopper == null && 'unknown_deposit', stats.medianCopper == null && 'no_week_of_prices',
      thin && stats.previousCopper == null && 'thin_selling_house', vendorCheaper && 'vendor_may_be_cheaper',
      liquidity.pace === 'region_best_case' && 'region_best_case', stats.volatile && 'volatile', cash == null && 'gold_unknown'].filter(Boolean).map(code => ({code, item, house: sellHouse}))
    for (const q of [buy, sell]) if (q.warnings?.includes('house_unknown'))
      warnings.push({code: 'house_unknown', item, house: q.house})
    const saleCutCopper = Math.floor(sellPrice * cut / 100)
    const view = q => ({copper: q.copper, lowest: q.low, house: q.house, kind: 'lowest', totalUnits: q.totalUnits, source: q.source, seen: q.seen, ...(q.depthAsOf && {depthAsOf: q.depthAsOf}), ageSeconds: q.ageSeconds})
    passed.push({row: {...(demand ? {batchDemand: demand, ...(trial.gap && {recheck: true})} : {}), item, name: name(item), direction: buyHouse + '_to_' + sellHouse, buyHouse, sellHouse, buyPrice: buy.copper, sellPrice,
      saleCutPercent: cut, saleCutCopper, profitEach: sellPrice - saleCutCopper - buy.copper, ...order,
      depositCopper: quote.depositCopper, deposit: auctionDeposit(facts[item]?.sell, sellHouse, 1, buy.copper),
      unitsAtBuyPrice: buy.accessible, stopCopper, daysOfSupply: round2(daysOfSupply), salesPerDay, salesBasis,
      ...(vendorCheaper ? {vendorBuy: {copper: vendorCopper, status: buyStamp ? 'player_paid' : 'unconfirmed'}} : {}),
      ...(liquidity.marketSalesCap ? {marketSalesCap: liquidity.marketSalesCap} : {}),
      ...(liquidity.sharePercent ? {marketSalesPerDay: liquidity.marketSalesPerDay, sharePercent: liquidity.sharePercent, shareBasis: liquidity.shareBasis} : {}),
      buy: view(buy), sell: view(sell), warnings, recommendBuy: warnings.every(w => w.code === 'volatile')},
    limit: affordable < Math.min(buy.accessible, target - existing) ? 'budget' : buy.accessible < target - existing ? 'supply' : null,
    liquidity, size, stats, marketSales, score: order.profitPerDayCopper * EVIDENCE_WEIGHT[salesBasis], reject})
  }
  for (const item of items) for (const [from, to] of [['neutral', 'faction'], ['faction', 'neutral']]) evaluate(item, from, to)
  passed.sort((a, b) => Number(b.row.recommendBuy) - Number(a.row.recommendBuy) || b.score - a.score || a.row.item - b.row.item)
  let remaining = cash, consumableGold = cash == null ? Infinity : cash * CONSUMABLE_GOLD_SHARE
  const flips = []
  for (const candidate of passed) {
    const {row, reject} = candidate
    if (row.recommendBuy) {
      const each = row.buyPrice + row.depositCopper
      const grouped = consumable(row.item)
      const units = Math.min(row.unitsToBuy, Math.floor(remaining / each), grouped ? Math.floor(consumableGold / row.buyPrice) : Infinity)
      if (units < row.unitsToBuy || candidate.limit === 'budget') batch?.limit('budget')
      else if (candidate.limit) batch?.limit(candidate.limit)
      else batch?.demandLimit(row.batchDemand, candidate.liquidity)
      if (units < 1) {
        reject(remaining < each ? 'over_budget' : 'category_budget')
        continue
      }
      if (units < row.unitsToBuy) Object.assign(row, candidate.size(units))
      batch?.fund(batch.trade({...row, units: row.unitsToBuy, deposit: row.depositCopper, kind: 'flip'}), row.daysToSell, row.shareBasis, row.profitTotal)
      remaining -= row.unitsToBuy * each
      if (grouped) consumableGold -= row.unitsToBuy * row.buyPrice
    }
    flips.push(candidate)
    if (flips.length === 30) break
  }
  // A gap with a real price and real sales behind it teaches more than the widest wish.
  const unreal = r => Number(['source_disagreement', 'region_rate_only', 'no_sales_evidence', 'no_units', 'no_sell_price'].includes(r.code))
  rejected.sort((a, b) => unreal(a) - unreal(b) || b.gapCopper - a.gapCopper || a.item - b.item)
  const rejectedCounts = {}
  for (const {code} of rejected) rejectedCounts[code] = (rejectedCounts[code] ?? 0) + 1
  const shown = rejected.slice(0, REJECTED_ROWS).map(({near, ...row}) => ({...row, name: name(row.item)}))
  // A player who asks about one direction should not have to dig it out of the other. The nearest misses follow the flips that pass.
  const byDirection = {columns: ['item', 'name', 'buy', 'sell', 'netEach', 'salesPerDay', 'daysOfSupply', 'units', 'check'],
    ...Object.fromEntries([['neutral', 'faction'], ['faction', 'neutral']].map(([from, to]) => {
      const good = flips.filter(f => f.row.buyHouse === from).map(({row}) => [row.item, row.name, money(row.buyPrice), money(row.sellPrice), money(row.netProfitEach),
        row.salesPerDay, row.daysOfSupply, row.unitsToBuy, row.recommendBuy ? 'passes' : row.warnings.map(w => w.code).join(', ')])
      const close = rejected.filter(x => x.buyHouse === from && NEAR_CODES.has(x.code) && x.near.netCopper >= Math.max(1, NEAR_MARGIN * x.near.buyCopper))
        .sort((a, b) => b.near.netCopper * b.near.salesPerDay - a.near.netCopper * a.near.salesPerDay || a.item - b.item)
        .map(({item, code, near}) => [item, name(item), money(near.buyCopper), money(near.sellCopper), money(near.netCopper), near.salesPerDay, near.daysOfSupply ?? null, 0, code])
      return [from + '_to_' + to, [...good, ...close].slice(0, DIRECTION_ROWS)]
    })),
    hint: 'For a question about one direction, print that list as a table. passes: buy up to units. Any other check says why it fell short: show it as a near miss, not as a buy. netEach is after the cut.'}
  const rows = flips.map(({row, stats, marketSales}) => boardRow({item: row.item, name: row.name, house: row.buyHouse + ' > ' + row.sellHouse,
    copper: row.sellPrice, stats, unitsOnSale: row.sell.totalUnits, marketSalesPerDay: marketSales, salesPerDay: row.salesPerDay, netCopper: row.netProfitEach,
    units: row.unitsToBuy, action: row.recommendBuy ? 'buy' : 'check_first',
    reasons: [row.recommendBuy && 'passes_all_checks', ...row.warnings.map(w => w.code)]}))
  for (const row of shown) {
    const sell = quotes(row.item, row.sellHouse), {quote} = sell
    const stats = weekStats(sell.days, {price: (sell.dailyLows ? quote?.low : quote?.copper) ?? null, units: quote?.totalUnits, observedDay: sell.day, now})
    const {liquidity} = quote ? assess(row.item, quote) : {}
    rows.push(boardRow({item: row.item, name: row.name, house: row.buyHouse + ' > ' + row.sellHouse, copper: quote?.copper ?? null, stats,
      unitsOnSale: quote?.totalUnits, marketSalesPerDay: liquidity?.marketSalesPerDay, salesPerDay: liquidity?.salesPerDay, netCopper: null, units: 0,
      action: row.code === 'watch_falling_price' ? 'watch' : 'avoid', reasons: [row.code, stats.volatile && 'volatile']}))
  }
  return {remainingCopper: remaining, crossHouse: flips.map(f => f.row), byDirection, rejected: shown, rejectedCounts,
    rejectedCodes: Object.fromEntries([...new Set(shown.map(r => r.code))].map(code => [code, guidance.flips[zh ? 'zh' : 'en'][code]])),
    ...(flips.length ? {} : {crossHouseResult: zh ? '目前没有通过短期筛选的跨行交易。' : 'No short-term cross-house flip passes every check now. An empty list is a complete answer.'}),
    flipRules: `sellPrice is the lower of the current p25 and the 7-day median, and of the last earlier day when under ${THIN_LISTINGS} listings are up. ` +
      `Market sales are half of the units that left the house, as cancelled listings leave too, and never above the region’s daily sales. region_best_case: that cap applied, so nobody knows this house’s own sales. Check first. Use the higher of repeat net sales here and 10% of conservative daily house sales. Stock up to three days, two with repeat sales or shorter history. Deduct open stock and deposits on unsold units every 24 hours. Verify gaps before buying. ` +
      `Limit purchases to available depth and ${GOLD_SHARE * 100}% of the balance after crafts and repairs (${CONSUMABLE_GOLD_SHARE * 100}% for all herbs and potions together). Stop at stopCopper (a ${EXIT_DROP * 100}% fall), after ${HOLD_DAYS} days unsold, or when an official change ` +
      `touches the item. No new buys within ${CHANGE_COOLDOWN_HOURS} hours of such a change. Ranked by net profit per day weighted by evidence.`,
    ...(flips.some(({row}) => !(facts[row.item]?.buy > 0)) ? {vendorCheck: 'Before buying, check that no vendor sells it cheaper. The catalog lists no vendor for rows without vendorBuy.'} : {}),
    board: board(rows)}
}
