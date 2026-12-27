// Buy at one house, sell at the other. Every check below must pass. A gap that fails one is reported with its code,
// so the assistant can say why it is bait. Fees were measured on Forever; the thresholds are starting values.
import {auctionDeposit, saleCutPercent} from './auction-deposits.mjs'
import {CHANGE_COOLDOWN_HOURS, MAX_SUPPLY_DAYS, MIN_SALES_PER_DAY, board, boardRow, money, round2, weekStats} from './auction-economics.mjs'

export const MIN_RETURN = 0.15 // net profit over the buy price
export const EXIT_DROP = 0.15 // the sale must survive this fall, and a real fall this large ends the flip
export const MIN_BUY_DEPTH = 3 // units at the buy price
export const MAX_GAP = 3 // a price ratio between the houses above this is a disagreement, not a margin
export const THIN_LISTINGS = 3 // fewer listings at the selling house are one or two sellers' wish, not a price
export const HOLD_DAYS = 3
export const SIZE_DAYS = 2
export const SIZE_OF_SALES = 0.1 // of the selling house's daily sales
export const GOLD_SHARE = 0.05 // per item
export const CONSUMABLE_GOLD_SHARE = 0.2 // herbs, potions, elixirs and flasks together
const EVIDENCE_WEIGHT = {own_sales: 1, public_removals: 0.7, market_drops: 0.5}
const REJECTED_ROWS = 8
const DIRECTION_ROWS = 10
const NEAR_MARGIN = 0.05 // net over the buy price that still makes a rejected flip worth naming
const NEAR_CODES = new Set(['oversupplied', 'thin_margin', 'slow_market', 'no_safety_margin', 'watch_falling_price', 'thin_buy_depth', 'slow_for_you'])

const reasons = {
  no_units: 'The newest view of the buying house has no units for sale.',
  no_sell_price: 'The newest view of the selling house has no listing to price against.',
  stale_price: 'One side has not been seen recently enough.',
  source_disagreement: 'The two prices, or two sources for one house, are over three times apart.',
  region_rate_only: 'Only a region-wide rate exists. Nothing shows sales at the selling house.',
  no_sales_evidence: 'Nothing shows sales at the selling house.',
  slow_market: 'Fewer than 5 estimated sales a day at the selling house.',
  oversupplied: 'Over 3 days of supply at the selling house.',
  falling_price_rising_supply: 'The price is falling while supply grows.',
  watch_falling_price: 'The price is falling. Supply is shrinking too, so watch it.',
  thin_margin: 'Less than 15% net on the buy price, using the lower of the current price and the 7-day median.',
  no_safety_margin: 'A 15% price drop would turn it into a loss.',
  official_change: 'An official change to it or its materials is under 72 hours old.',
  thin_buy_depth: 'Too few units at the buy price.',
  over_budget: 'One unit costs more than 5% of the gold on hand.',
  category_budget: 'Better consumable flips already use the 20% of gold for that group.',
  slow_for_you: 'The expected share would take over 3 days to sell.',
}

// quotes(item, house) gives {buy, sell, own, days, dropped, disagreement}: the newest trusted view and the older own view.
// assess(item, quote) gives the shared turnover and deposit estimate at the selling house.
export function crossHouseFlips({items, quotes, assess, facts, cash, regionPerDay, changedOn, consumable, name, now}) {
  const passed = [], rejected = []
  const evaluate = (item, buyHouse, sellHouse) => {
    const from = quotes(item, buyHouse), to = quotes(item, sellHouse)
    const seenBuy = from.quote ?? from.older, seenSell = to.quote ?? to.older
    if (!seenBuy || !seenSell) return
    const cut = saleCutPercent[sellHouse], afterCut = copper => copper - Math.floor(copper * cut / 100)
    // The naive reading, lowest against lowest, is what a player or an addon would call a flip.
    const gap = Math.max(afterCut(seenSell.low), afterCut(seenSell.copper)) - Math.min(seenBuy.low, seenBuy.copper)
    if (gap <= 0) return
    const base = {item, buyHouse, sellHouse}
    let near = {}
    const reject = code => { rejected.push({...base, code, near, gapCopper: Math.round(gap), buyPrice: seenBuy.low, sellPrice: seenSell.low}) }
    const buy = from.quote, sell = to.quote
    if (!buy) return reject('no_units')
    if (!sell) return reject('no_sell_price')
    if (buy.stale || sell.stale) return reject('stale_price')
    if (from.disagreement || to.disagreement || sell.copper > MAX_GAP * buy.copper) return reject('source_disagreement')
    const stats = weekStats(to.days, {price: to.dailyLows ? sell.low : sell.copper, units: sell.totalUnits, observedDay: to.day, now})
    // Without a listing count, the units still bound it.
    const thin = (sell.listings ?? sell.totalUnits) < THIN_LISTINGS
    const sellPrice = Math.round(Math.min(sell.copper, stats.medianCopper ?? Infinity, (thin ? stats.previousCopper : null) ?? Infinity))
    const {quote, liquidity} = assess(item, sell)
    const {salesPerDay, salesBasis} = liquidity
    const loss = quote.expectedDepositLossCopper ?? 0
    const net = copper => afterCut(copper) - loss - buy.copper
    near = {buyCopper: buy.copper, sellCopper: sellPrice, netCopper: round2(net(sellPrice)), salesPerDay}
    if (!(salesPerDay > 0)) return reject(salesBasis === 'none' && regionPerDay(item) > 0 ? 'region_rate_only' : 'no_sales_evidence')
    const marketSales = Math.max(liquidity.marketSalesPerDay ?? 0, salesBasis === 'own_sales' ? salesPerDay : 0)
    if (marketSales < MIN_SALES_PER_DAY) return reject('slow_market')
    const daysOfSupply = sell.totalUnits / marketSales
    near.daysOfSupply = round2(daysOfSupply)
    if (daysOfSupply > MAX_SUPPLY_DAYS) return reject('oversupplied')
    if (stats.price === 'down' && stats.supply === 'up') return reject('falling_price_rising_supply')
    if (stats.price === 'down' && stats.supply === 'down') return reject('watch_falling_price')
    if (net(sellPrice) < MIN_RETURN * buy.copper) return reject('thin_margin')
    const stopCopper = Math.floor(sellPrice * (1 - EXIT_DROP))
    if (net(stopCopper) < 0) return reject('no_safety_margin')
    if (changedOn(item)) return reject('official_change')
    if (buy.accessible < MIN_BUY_DEPTH) return reject('thin_buy_depth')
    const affordable = cash == null ? Infinity : Math.floor(cash * GOLD_SHARE / buy.copper)
    if (affordable < 1) return reject('over_budget')
    const unitsToBuy = Math.min(buy.accessible, affordable,
      Math.max(1, Math.floor(marketSales * SIZE_OF_SALES * SIZE_DAYS)), Math.max(1, Math.floor(salesPerDay * SIZE_DAYS)))
    const daysToSell = round2(unitsToBuy / salesPerDay)
    if (daysToSell > HOLD_DAYS) return reject('slow_for_you')
    const netProfitEach = round2(net(sellPrice))
    const {buy: vendorCopper, buyStamp} = facts[item] ?? {}, vendorCheaper = vendorCopper > 0 && vendorCopper < buy.copper
    const warnings = [quote.depositCopper == null && 'unknown_deposit', stats.medianCopper == null && 'no_week_of_prices',
      thin && stats.previousCopper == null && 'thin_selling_house', vendorCheaper && 'vendor_may_be_cheaper',
      liquidity.pace === 'region_best_case' && 'region_best_case', stats.volatile && 'volatile', cash == null && 'gold_unknown'].filter(Boolean).map(code => ({code, item, house: sellHouse}))
    const saleCutCopper = Math.floor(sellPrice * cut / 100)
    const view = q => ({copper: q.copper, lowest: q.low, house: q.house, kind: 'lowest', totalUnits: q.totalUnits, source: q.source, seen: q.seen, ageSeconds: q.ageSeconds})
    passed.push({row: {item, name: name(item), direction: buyHouse + '_to_' + sellHouse, buyHouse, sellHouse, buyPrice: buy.copper, sellPrice,
      saleCutPercent: cut, saleCutCopper, profitEach: sellPrice - saleCutCopper - buy.copper, netProfitEach,
      deposit: auctionDeposit(facts[item]?.sell, sellHouse, 1, buy.copper), expectedDepositLossCopper: quote.expectedDepositLossCopper,
      unitsToBuy, unitsAtBuyPrice: buy.accessible, breakEvenCopper: Math.ceil((buy.copper + loss) / (1 - cut / 100)), stopCopper, daysToSell,
      daysOfSupply: round2(daysOfSupply), profitPerDayCopper: Math.round(netProfitEach * salesPerDay), salesPerDay, salesBasis,
      ...(vendorCheaper ? {vendorBuy: {copper: vendorCopper, status: buyStamp ? 'player_paid' : 'unconfirmed'}} : {}),
      ...(liquidity.marketSalesCap ? {marketSalesCap: liquidity.marketSalesCap} : {}),
      ...(liquidity.sharePercent ? {marketSalesPerDay: liquidity.marketSalesPerDay, sharePercent: liquidity.sharePercent, shareBasis: liquidity.shareBasis} : {}),
      reason: `${salesBasis === 'own_sales' ? '~' : 'At most ~'}${round2(marketSales)} sales/day ${liquidity.pace === 'region_best_case' ? 'in the whole region, so fewer ' : ''}at ${sellHouse}, ${round2(daysOfSupply)} days of supply, ${Math.round(100 * netProfitEach / buy.copper)}% net after the ${cut}% cut.`,
      buy: view(buy), sell: view(sell), warnings, recommendBuy: warnings.every(w => w.code === 'volatile' || w.code === 'gold_unknown')},
    stats, marketSales, score: netProfitEach * salesPerDay * EVIDENCE_WEIGHT[salesBasis], reject})
  }
  for (const item of items) for (const [from, to] of [['neutral', 'faction'], ['faction', 'neutral']]) evaluate(item, from, to)
  passed.sort((a, b) => Number(b.row.recommendBuy) - Number(a.row.recommendBuy) || b.score - a.score || a.row.item - b.row.item)
  let consumableGold = cash == null ? Infinity : cash * CONSUMABLE_GOLD_SHARE
  const flips = passed.filter(({row, reject}) => {
    if (!consumable(row.item)) return true
    row.unitsToBuy = Math.min(row.unitsToBuy, Math.floor(consumableGold / row.buyPrice))
    if (row.unitsToBuy < 1) {
      reject('category_budget')
      return false
    }
    row.daysToSell = round2(row.unitsToBuy / row.salesPerDay)
    consumableGold -= row.unitsToBuy * row.buyPrice
    return true
  }).slice(0, 30)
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
  return {crossHouse: flips.map(f => f.row), byDirection, rejected: shown, rejectedCounts,
    rejectedCodes: Object.fromEntries([...new Set(shown.map(r => r.code))].map(code => [code, reasons[code]])),
    ...(flips.length ? {} : {crossHouseResult: 'No cross-house flip passes every check now. That is a complete answer: do not suggest one of the rejected gaps.'}),
    flipRules: `sellPrice is the lower of the current p25 and the 7-day median, and of the last earlier day when under ${THIN_LISTINGS} listings are up. ` +
      `Market sales are half of the units that left the house, as cancelled listings leave too, and never above the region’s daily sales. region_best_case: that cap applied, so nobody knows this house’s own sales. Check first. unitsToBuy is the smallest of ${SIZE_OF_SALES * 100}% of ${SIZE_DAYS} days of sales, ${SIZE_DAYS} days of your expected share, ` +
      `the units at that price and ${GOLD_SHARE * 100}% of your gold (${CONSUMABLE_GOLD_SHARE * 100}% for all herbs and potions together). Stop at stopCopper (a ${EXIT_DROP * 100}% fall), after ${HOLD_DAYS} days unsold, or when an official change ` +
      `touches the item. No new buys within ${CHANGE_COOLDOWN_HOURS} hours of such a change. Ranked by net profit per day weighted by evidence.`,
    ...(flips.some(({row}) => !(facts[row.item]?.buy > 0)) ? {vendorCheck: 'Before buying, check that no vendor sells it cheaper. The catalog lists no vendor for rows without vendorBuy.'} : {}),
    board: board(rows)}
}
