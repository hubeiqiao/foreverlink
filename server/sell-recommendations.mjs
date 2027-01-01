import guidance from '../data/auction-guidance.json' with {type: 'json'}
// Read-only estimates. Preserve the source books for shopping and exact lookups.
import {batchDemand, HOUSE_SHARE, houseSales, lotTiming, normalFlow, outcomes, priceWindow, repeatDemand, stockLimit} from './auction-batch.mjs'
import {capitalPlan, listingDeposit, demand, effectGroups, effectSource} from './auction-capital.mjs'
import {stationShare, stationTotal} from './stations.mjs'
import {auctionDeposit, reagentAfterCut, saleCutPercent} from './auction-deposits.mjs'
import {MAX_GAP} from './auction-flips.mjs'
import {HAND_SCAN_SECONDS, SHORT_HINT, BOARD_ROWS, atRecentPrice, money as moneyText, round2 as round, dayOf, outcomeAt, board, boardRow, dailyDrops, recentChange, salesPace, MAX_SUPPLY_DAYS, weekdayPattern, weekStats, expectedSales, FLOODED_DAYS, ownOutcomes, removalSales, THIN_UNITS, UNCOUNTED_DAILY_CAP} from './auction-economics.mjs'
import {canTrade, isOneOffTool} from './feasibility.mjs'
import {costBook, materialPrice, siblingScanner, unconfirmedVendor, vendorPrice} from './live-tools.mjs'
import {craftShopping} from './craft-shopping.mjs'
import {EXCHANGES} from './item-exchanges.mjs'
import {impactGraph, marketImpacts, priceEvents} from './market-impact.mjs'
import {referenceScope, REFERENCE_SOURCE, REFERENCE_LINK, REFERENCE_CREDIT, REFERENCE_HISTORY_DAYS,
  referenceLookup, withReferenceHistory} from './reference-prices.mjs'
import {AUCTION_DAY, AUCTION_HOUR, AUCTION_MAX_AGE, AUCTION_STALE, PUBLIC_AUCTION_SOURCE,
  SELL_ITEM_LIMIT, addRemoval, validAuctionItem} from './public-auctions.mjs'
import {plain, steps} from './player-steps.mjs'

const DAY = 86400
const REPORT_HISTORY_LIMIT = 64
const MIN_DAILY_PROFIT = 5000 // copper, 50 silver
const houses = ['faction', 'neutral']
const positive = n => Number.isSafeInteger(n) && n > 0
const iso = t => t > 0 && t < 1e11 ? new Date(t * 1000).toISOString() : null

// Professions tree 1187, node 110289. The rank curve in client 1.60.1.71346
// gives one extra item (even on a multi-item recipe), never a guaranteed craft.
// https://wuxianwow.com/legacy#n110289 and https://foreverdiff.com/legacy/
export function masterChef(legacy) {
  for (const tree of legacy?.data?.trees ?? []) {
    if (tree.id && tree.id !== 1187) continue
    for (const node of tree.nodes ?? []) {
      if (!positive(node.rank) || node.rank > 5) continue
      if (node.id === 110289 || /^(Master Chef|厨师长)$/i.test(node.name) ||
          /cooking recipes.*chance to create an extra result|烹饪配方.*额外生成一份成品/i.test(node.desc)) {
        return {rank: node.rank, chancePercent: 10 * node.rank,
          src: (legacy.source || 'ForeverLink') + '/legacy/Master Chef', as_of: iso(legacy.eventTime)}
      }
    }
  }
  return null
}

// Ignore isolated bait at half the next price. Never extrapolate beyond observed depth.
export function depthPrice(p, house) {
  if ((p?.depthHouse ?? p?.house) !== house || p.kind !== 'lowest' || p.ageSeconds == null || !positive(p.totalUnits)) return null
  if (p.estimate) return minimumPrice({...p, missingDepth: true, depth: [], stale: p.ageSeconds > HAND_SCAN_SECONDS})
  const levels = (p.depth?.length ? p.depth : [[p.copper, p.unitsAtLowest]])
    .filter(([price, units]) => positive(price) && positive(units)).sort((a, b) => a[0] - b[0])
  if (!levels.length) return null
  let observed = levels.reduce((sum, [, units]) => sum + units, 0)
  const bait = levels.length > 1 && levels[0][1] <= 2 && observed - levels[0][1] > levels[0][1] &&
    levels[0][0] * 2 <= levels[1][0]
  if (bait) observed -= levels.shift()[1]
  let left = Math.ceil(observed / 4)
  const [copper] = levels.find(([, units]) => (left -= units) <= 0)
  const warnings = []
  if (p.house === 'house-unknown') warnings.push('house_unknown')
  if (bait) warnings.push('bait_listing')
  if (p.ageSeconds > HAND_SCAN_SECONDS) warnings.push('stale_scan')
  if (observed < Math.min(3, p.totalUnits) && !bait) warnings.push('insufficient_depth')
  // Value purchases at least at the robust price, walking dearer levels for larger orders.
  return {...p, copper, depth: levels.map(([price, units]) => [Math.max(copper, price), units]),
    low: levels[0][0], listCopper: levels[0][0], levels: levels.length,
    accessible: levels.reduce((sum, [price, units]) => sum + (price <= copper ? units : 0), 0),
    stale: p.ageSeconds > HAND_SCAN_SECONDS, bait, warnings}
}

// Below p25 there are at most ceil(total / 4) - 1 units. Flag bait only when that proves a small lot.
export function publicPrice(market, item, now) {
  const {house, observedAt, current, history} = market
  const [low, copper, , totalUnits, listings] = current[item] ?? []
  if (!(copper > 0 && Number.isFinite(copper) && positive(totalUnits))) return null
  const accessible = Math.ceil(totalUnits / 4)
  const bait = low > 0 && low * 2 <= copper && accessible <= 3 && listings > 1
  const stale = now - observedAt >= AUCTION_STALE
  const warnings = []
  if (bait) warnings.push('bait_listing')
  if (stale) warnings.push('stale_scan')
  return {house, copper, low: low > 0 ? low : copper, listCopper: bait || !(low > 0) ? copper : low, totalUnits, listings, accessible, kind: 'lowest', depth: [[copper, accessible]],
    seen: new Date(observedAt).toISOString(), source: PUBLIC_AUCTION_SOURCE,
    ageSeconds: Math.round((now - observedAt) / 1000), stale, bait, warnings,
    hourly: history?.[item]?.hourly ?? [], left: history?.[item]?.left, ...normalFlow(history?.[item])}
}

// Use measured intervals only. The first snapshot has no start time. The collector supplies a full day in left.
export function removalRate(rows, left) {
  const total = left?.[1] > 0 ? left : [0, 0, 1]
  if (total !== left) for (let i = 1; i < rows.length; i++) addRemoval(total, rows[i][0] - rows[i - 1][0], rows[i][6])
  const [units, elapsed, scans] = total
  return elapsed ? {scans, dropsPerDay: units * AUCTION_DAY / elapsed} : null
}

// Require a persistent halving against the lower of two daily lows to exclude a one-day spike.
function confirmedLows(rows) {
  const kept = []
  for (const [i, row] of rows.entries()) {
    const previous = kept.at(-1)?.[1] ?? 0
    const baseline = Math.min(previous, kept.at(-2)?.[1] ?? previous)
    if (row[1] * 2 <= baseline) {
      const next = rows[i + 1]
      if (!next || next[0] !== row[0] + 1 || next[1] * 2 > baseline) continue
    }
    kept.push(row)
  }
  return kept
}

// Use earlier days at this house only. A reference price is not a buyout.
function historyFor(p, rows = []) {
  const day = dayOf(Date.parse(p.seen) / 1000)
  const prior = rows.filter(([d]) => d < day && d >= day - 14).sort((a, b) => a[0] - b[0])
  const quotes = prior.filter(([, low,, units]) => positive(low) && units >= 2)
  if ((p.hourly ? p.totalUnits : p.accessible) >= 2) quotes.push([day, p.copper])
  const confirmed = confirmedLows(quotes)
  const prices = confirmed.filter(([d]) => d < day)
  const sorted = prices.map(([, low]) => low).sort((a, b) => a - b)
  const n = sorted.length
  const medianCopper = n ? (sorted[n >> 1] + sorted[(n - 1) >> 1]) / 2 : null
  const changePercent = n && confirmed.at(-1)[0] === day ? round((p.copper / medianCopper - 1) * 100) : null
  const trend = {medianCopper, samples: n, changePercent,
    direction: changePercent == null ? 'unknown' : changePercent > 0 ? 'up' : changePercent < 0 ? 'down' : 'flat',
    src: p.house + ' daily lows / prior 14 days', as_of: n ? iso(prices.at(-1)[0] * DAY)?.slice(0, 10) : null}
  // Never subtract a public supply count from a hand scan.
  // A confirmed minimum is a new price, not a second count of yesterday's supply.
  const supplyDay = p.depthAsOf ? dayOf(Date.parse(p.depthAsOf) / 1000) : day
  const earlier = p.depthAsOf ? prior.filter(([d]) => d < supplyDay) : prior
  const supply = p.hourly ? prior : [...earlier, [supplyDay, null, null, p.totalUnits]]
  const drops = dailyDrops(supply, (day + 0.5) * DAY)
  return {trend, scans: drops?.scans ?? 1, dropsPerDay: drops?.dropsPerDay ?? null,
    as_of: p.hourly && drops ? iso(drops.as_of * DAY)?.slice(0, 10) : p.depthAsOf ?? p.seen}
}

function depthDetails({house, priceHouse = house, depthAsOf, missingDepth}) {
  if (depthAsOf) return {depthAsOf, priceHouse}
  if (missingDepth) return {missingDepth, priceHouse}
}

export function market(item, p, own, vendorSell, inbox, regionCap = null, vendorObserved = true, usual = null, house = p.depthHouse ?? p.house) {
  const {totalUnits} = p
  const history = own.live?.priceHistory?.[own.id]?.[house]?.[item]
  const daily = historyFor(p, history)
  const {trend} = daily
  const removals = p.hourly && removalRate(p.hourly, p.left)
  const {scans, dropsPerDay: raw} = removals ?? daily
  const dropsPerDay = p.usualLeftPerDay ?? (p.stockDrop ? null : raw)
  const outcomes = ownOutcomes(own.all, house, item, own.now, p.listCopper)
  const thin = totalUnits != null && totalUnits < THIN_UNITS
  const copper = thin ? Math.min(p.listCopper, outcomes?.lastSaleCopper ?? Infinity, usual ?? trend.medianCopper ?? Infinity) : p.listCopper
  const {sold = 0, expired = 0, cancelled = 0, unassignedFailures = 0} = outcomes ?? {}
  const resolved = sold + expired + cancelled + unassignedFailures
  const {salesPerDay: prior, salesBasis: basis, ...estimate} = expectedSales({own: outcomes, dropsPerDay, scans, units: totalUnits,
    dropsBasis: removals ? 'public_removals' : 'market_drops', listings: p.listings ?? null, priceLevels: p.levels, regionCap})
  const age = p.removals ? own.now * 1000 - Date.parse(p.removals.as_of) : (p.ageSeconds ?? 0) * 1000
  const usualLeft = p.usualLeftPerDay ?? (!p.stockDrop && p.left ? normalFlow(p).usualLeftPerDay : undefined)
  const measured = !p.assumed && !p.stale && age >= 0 && age < AUCTION_STALE && usualLeft != null
  const houseRate = measured ? houseSales(usualLeft, p.left, estimate.marketSalesPerDay) : 0
  const personal = outcomes ? repeatDemand(outcomes) : 0
  const active = measured && (!resolved || (houseRate > 0 || personal > 0) &&
    sold > expired + cancelled + (outcomes.unassignedUnits ?? 0))
  const salesPerDay = active ? Math.max(personal, houseRate * HOUSE_SHARE) : prior
  const salesBasis = active && salesPerDay > personal ? 'public_removals' : basis
  if (active) {
    if (houseRate < estimate.marketSalesPerDay) delete estimate.marketSalesCap
    estimate.marketSalesPerDay = houseRate
    if (salesBasis === 'public_removals') {
      estimate.shareBasis = 'active_seller'
      estimate.sharePercent = HOUSE_SHARE * 100
    }
    if (estimate.dailyRange) estimate.dailyRange = [Math.min(estimate.dailyRange[0], salesPerDay), Math.max(estimate.dailyRange[1], salesPerDay)]
  }
  const warnings = [...p.warnings]
  if (unassignedFailures) warnings.push('return_house_unknown')
  // Replenishment can hide movement between scans, so retain measured personal turnover.
  const movement = Math.max(dropsPerDay ?? 0, resolved ? salesPerDay : 0)
  if (thin || (!resolved && scans < 2)) warnings.push('thin_market')
  if (salesPerDay !== null && totalUnits > FLOODED_DAYS * movement) warnings.push('flooded_market')
  const liquidity = {salesBasis, salesPerDay, ...salesPace({salesBasis, salesPerDay, ...estimate, sold}, totalUnits), ...estimate, scans, sold, expired, cancelled,
    ...(unassignedFailures ? {unassignedFailures, unassignedUnits: outcomes.unassignedUnits} : {}),
    ...(dropsPerDay != null ? {dropsPerDay: round(dropsPerDay)} : {}),
    src: salesBasis === 'own_sales' ? 'ForeverLink/auctionResults' : removals ? p.removals?.src ?? p.source : dropsPerDay == null ? p.source : 'Saved daily units',
    as_of: salesBasis === 'own_sales' ? iso(inbox?.eventTime) : removals ? p.removals?.as_of ?? p.seen : daily.as_of}

  // Preserve the conservative comparison quote when only receipts or scan
  // changes are available. Actual orders always price their own expiries.
  const cutPercent = saleCutPercent[house]
  const deposit = auctionDeposit(vendorSell, house)
  const depositCopper = deposit.estimatedCopper?.[deposit.hours.indexOf(24)] ?? null
  const fallback = resolved ? (resolved - sold) / sold :
    dropsPerDay == null || totalUnits == null ? 1 : Math.max(0, totalUnits / removalSales(dropsPerDay, scans) - 1)
  const expectedDepositLossCopper = depositCopper == null || salesPerDay === 0 ? null :
    active ? lotTiming(1, salesPerDay, depositCopper).lostDeposits : round(depositCopper * fallback)
  if (depositCopper === null) warnings.push('unknown_deposit')
  if (salesPerDay === 0) warnings.push('no_turnover')
  const netPerUnitCopper = expectedDepositLossCopper == null ? null :
    round(copper - Math.floor(copper * cutPercent / 100) - expectedDepositLossCopper)
  if (netPerUnitCopper != null && vendorSell > netPerUnitCopper) warnings.push(vendorObserved ? 'vendor_pays_more' : 'vendor_price_unconfirmed')
  const quote = {...depthDetails(p), unitPriceCopper: copper, lowCopper: p.low, totalUnits, cutPercent, depositCopper, expectedDepositLossCopper,
    netPerUnitCopper, salesBasis, salesPerDay, warnings, stale: p.stale, ageSeconds: p.ageSeconds, src: p.source, as_of: p.seen}
  if (outcomes) Object.assign(liquidity, {sales: outcomes.sales, cohort: outcomes.cohort, repeat: outcomes.repeat, repeatDayUnits: outcomes.repeatDayUnits, netReturns: outcomes.netReturns})
  return {house, quote, trend, liquidity}
}

// Use the same shared-depth solver for whole carts and one-craft hotfix comparisons.
function replacement(plan, ctx, book, mats, quantity, inventory) {
  const {facts, makers, itemName, recipeName, auctionCost} = ctx
  return craftShopping({mats, quantity, product: plan.product.item, recipe: plan.recipe,
    makes: plan.product.perCraft, station: ctx.stationOf(plan), incomplete: !plan.reagentsComplete,
    makers, basketOnly: !!inventory, stock: item => ({total: inventory?.get(item) ?? 0}), itemName, recipeName, book, auctionCost,
    recipeStamp: r => ({src: r.source, as_of: iso(r.eventTime)}),
    vendorPrice: id => vendorPrice(facts[id], book[id]),
    vendorStamp: id => facts[id].buyStamp ?? {src: 'DungeonsForeverProf vendor catalog (unverified for Forever)', as_of: null}})
}

function craftCost(plan, ctx, book) {
  const {discount, own, facts} = ctx
  const {item, perCraft, masterChef, expectedPerCraft: expectedYield = perCraft} = plan.product
  // The day's ceiling of a recipe on a cooldown. Its clock, not demand, decides how many can be sold.
  const limit = ctx.limitOf(plan)
  const recipe = {id:plan.recipeId, name:plan.recipe, crafts:plan.quantity, src:plan.recipeSource, as_of:plan.as_of}
  if (ctx.outdated.has(item)) return {source:'craft', unitCostCopper:null, expectedYield, recipe,
    reagents:[], warnings:['unpriced_reagent']}
  const mats = plan.reagents.filter(r => r.quantityKnown !== false).map(r => [r.item, r.need / plan.quantity])
  const {shoppingList, craftSteps} = replacement(plan, ctx, book, mats, plan.quantity)
  const warnings = new Set()
  // Each placed object once. A batch pays for it however many it makes.
  const stations = [...new Set(craftSteps.map(step => step.station).filter(Boolean))].map(name => ctx.stationNamed(name))
  const stationCostCopper = stationTotal(stations)
  if (stationCostCopper === null) warnings.add('station_cost_unknown')
  if (shoppingList.totalCopper == null) warnings.add('unpriced_reagent')
  if (!expectedYield) warnings.add('unknown_yield')
  if (shoppingList.comparisonLimitReached) warnings.add('craft_comparison_limit')
  if (limit && !limit.max) warnings.add('on_cooldown')
  let crafts = limit?.perDay ?? Infinity
  const reagents = shoppingList.items.map(({item, name, quantity, totalCopper, source, src, as_of}) => {
    const line = {item, name, quantity, unitCopper: round(totalCopper / quantity), source, src, as_of}
    if (source === 'vendor') return as_of ? line : {...line, why: 'Catalog price with no capture time.', ...(discount ? {discount} : {})}
    const p = book[item]
    // Measure depth in whole crafts so requested batch size cannot change the station share.
    crafts = Math.min(crafts, p.missingDepth ? 1 : Math.max(plan.quantity, Math.floor(p.accessible * plan.quantity / quantity)))
    for (const warning of p.warnings) warnings.add(warning)
    return {...line, house: p.house, ...(p.depthAsOf && {depthAsOf: p.depthAsOf}), ...(p.missingDepth && {missingDepth: true}), ageSeconds: p.ageSeconds, stale: p.stale, bait: p.bait,
      trend: historyFor(p, own.live?.priceHistory?.[own.id]?.[p.house]?.[item]).trend}
  })
  const unitCostCopper = shoppingList.totalCopper == null || stationCostCopper === null || !expectedYield ? null :
    round(shoppingList.totalCopper / (expectedYield * plan.quantity))
  const upside = unconfirmedVendor(shoppingList.items.filter(line => line.source === 'auction')
    .map(line => [line.item, line.quantity, line.totalCopper]), unitCostCopper == null ? null : shoppingList.totalCopper, facts, book)
  // Materials the player makes first, such as bars, can be worth more sold as they are than inside the product.
  const made = mats.filter(([id]) => craftSteps.some(step => step.item === id) && id !== item && positive(book[id]?.copper) && canTrade(facts[id]) !== false)
  const rest = made.length ? replacement(plan, ctx, book, mats.filter(row => !made.includes(row)), plan.quantity).shoppingList.totalCopper : null
  const materialsSoldCopper = rest == null || !expectedYield ? null : round((rest / plan.quantity +
    made.reduce((sum, [id, need]) => sum + need * reagentAfterCut(book[id].copper, book[id].house), 0)) / expectedYield)
  const intermediates = craftSteps.filter(step => step.item !== item).map(({item, crafts, src, as_of}) => ({item, crafts, src, as_of}))
  return {source: 'craft', reagentCostCopper: shoppingList.totalCopper, unitCostCopper, expectedYield, ...(masterChef ? {masterChef} : {}), ...(limit ? {cooldown: limit.shown} : {}),
    ...(Number.isFinite(crafts) && expectedYield ? {availableUnits: round(crafts * expectedYield)} : {}),
    recipe, ...(stations.length ? {stations, stationCostCopper} : {}), ...(materialsSoldCopper == null ? {} : {materialsSoldCopper, soldAsMade: made.map(([id]) => id)}),
    reagents, ...(intermediates.length ? {intermediates} : {}),
    ...(shoppingList.unpriced ? {unpriced: shoppingList.unpriced} : {}),
    ...(upside ? {unconfirmedVendor: {...upside, unitCostCopper: round(upside.costCopper / (expectedYield * plan.quantity))}} : {}),
    warnings: [...warnings]}
}

const consumableName = /\b(potion|elixir|flask|bandage|antidote|draught)\b|药水|药剂|合剂|绷带|解毒剂/i

function holdingUse(ctx, item) {
  const fact = ctx.facts[item]
  const catalog = ctx.catalogItem(item)
  const category = catalog?.class ?? catalog?.[4]
  const sub = catalog?.subclass ?? catalog?.[5]
  const name = ctx.englishName(item) || ctx.itemName(item) || ''
  if (canTrade(fact) === false || category === 12 || category === 'Quest' ||
      ctx.equipped.has(item) || ctx.saved?.context?.bindings?.[item]?.equipped ||
      isOneOffTool(item, name) || /^tools?$/i.test(sub) ||
      ((category === 7 || category === 'Trade Goods') && (sub === 3 || sub === 'Devices'))) return 'exclude'
  // Do not classify unused potions as surplus based on price alone.
  if (ctx.inUse.has(item) || category === 0 || category === 'Consumable' ||
      item === 13444 || item === 13443 || consumableName.test(name)) return 'reserve'
  return 'spare'
}

function stockCosts(captures, saved, facts) {
  const stock = new Map()
  for (const [location, capture] of Object.entries(captures)) {
    for (const [item, count] of capture?.counts ?? []) {
      const binding = saved?.context?.bindings?.[item]?.[location]
      const units = binding ? Math.min(count, binding.unbound ?? 0) : count
      if (!units) continue
      const row = stock.get(item) ?? {source: 'own_stock', unitCostCopper: facts[item]?.sell ?? null,
        availableUnits: 0, stock: [], warnings: []}
      row.stock.push({location, units, src: capture.meta.src, as_of: capture.meta.as_of})
      row.availableUnits += units
      if (!binding && facts[item]?.bind !== 0) row.warnings.push('check_binding')
      if (capture.uncertain) row.warnings.push('check_mail')
      stock.set(item, row)
    }
  }
  return stock
}

const unsafe = ['mixed_age', 'stale_scan', 'insufficient_depth', 'check_binding', 'check_mail', 'unknown_deposit',
  'unpriced_reagent', 'unknown_yield', 'station_cost_unknown', 'station_batch_unproven', 'vendor_price_unconfirmed', 'craft_comparison_limit', 'on_cooldown']
const priority = {post: 3, test_batch: 2, verify: 1, avoid: 0}
const compare = (a, b) => priority[b.action] - priority[a.action] ||
  (b.profitPerDayCopper ?? -Infinity) * b.liquidity.orderWeight - (a.profitPerDayCopper ?? -Infinity) * a.liquidity.orderWeight ||
  (b.profitPerUnitCopper ?? -Infinity) - (a.profitPerUnitCopper ?? -Infinity) || a.item - b.item

function candidate(item, cost, market, quotes, previouslySold, name, zh) {
  const {house, quote, trend, liquidity} = market
  const {netPerUnitCopper} = quote
  const warnings = [...new Set([...cost.warnings, ...quote.warnings])]
  const {materialsSoldCopper, soldAsMade, reagentCostCopper, ...source} = cost
  if (cost.source === 'craft' && warnings.includes('unknown_depth'))
    source.availableUnits = Math.min(cost.availableUnits ?? Infinity, cost.expectedYield ?? 1)
  cost = source
  if (cost.stationCostCopper > 0 && cost.unitCostCopper != null && netPerUnitCopper != null) {
    const each = (netPerUnitCopper - cost.unitCostCopper) * cost.expectedYield
    const rate = liquidity.salesPerDay
    const batch = batchDemand(market.window, liquidity, quote.warnings)
    const share = rate > 0 ? round(stationShare(cost.stationCostCopper, Math.max(rate, batch / 7), cost.expectedYield, cost.availableUnits)) : 0
    // Without local sales nobody knows how large a batch would sell, so the object cannot be spread over one.
    if (rate == null) warnings.push('station_batch_unproven')
    cost = {...cost, breakEvenCrafts: each > 0 ? Math.ceil(cost.stationCostCopper / each) : null, stationPerUnitCopper: share,
      unitCostCopper: round(cost.unitCostCopper + share),
      ...(cost.unconfirmedVendor ? {unconfirmedVendor: {...cost.unconfirmedVendor, unitCostCopper: round(cost.unconfirmedVendor.unitCostCopper + share)}} : {})}
  }
  if (materialsSoldCopper != null && netPerUnitCopper != null && materialsSoldCopper >= netPerUnitCopper) {
    warnings.push('materials_sell_better')
    cost = {...cost, sellInstead: soldAsMade}
  }
  const {unitCostCopper} = cost
  const profitPerUnitCopper = unitCostCopper == null || netPerUnitCopper == null ? null : round(netPerUnitCopper - unitCostCopper)
  // Units already owned can be sold into a spike. Buying for one needs the recent price to pay too.
  const recent = cost.source === 'own_stock' ? null : atRecentPrice(market.stats, quote.unitPriceCopper, profitPerUnitCopper, quote.cutPercent)
  const spike = recent?.profitPerUnitCopper <= 0
  // Someone may ask any price. Without an earlier price or a sale here, three times the other house's price is only a wish.
  const elsewhere = quotes[house === 'faction' ? 'neutral' : 'faction']?.unitPriceCopper
  if (cost.source === 'craft' && market.stats.previousCopper == null && !(liquidity.sold > 0) && elsewhere > 0 &&
    quote.unitPriceCopper > MAX_GAP * elsewhere) warnings.push('unproven_price')
  const salesPerDay = liquidity.salesPerDay == null ? null : Math.min(liquidity.salesPerDay, cost.availableUnits ?? Infinity)
  const verify = warnings.some(code => unsafe.includes(code))
  const profitPerDayCopper = salesPerDay == null || profitPerUnitCopper == null ? null : round(salesPerDay * profitPerUnitCopper)
  const action = verify ? 'verify' : !(profitPerUnitCopper > 0) || spike || salesPerDay === 0 || warnings.includes('vendor_pays_more') ? 'avoid'
    : salesPerDay == null || warnings.includes('unknown_depth') ? 'test_batch' : 'post'
  const reason = warnings.includes('on_cooldown') ? 'On cooldown' + (cost.cooldown.readyAt ? ' until ' + cost.cooldown.readyAt : '') + '.'
    : action === 'verify' ? 'Recheck ' + warnings.filter(code => unsafe.includes(code)).join(', ').replaceAll('_', ' ') + ' before posting.'
    : warnings.includes('vendor_pays_more') ? 'The vendor pays more than the expected auction proceeds.'
    : action === 'avoid' && spike ? 'Loses money at the recent price.'
    : action === 'avoid' && cost.stationPerUnitCopper > 0 ? 'A week of expected sales does not pay for the ' + cost.stations.map(s => s.name).join(' and the ') + '.'
    : action === 'avoid' ? 'No positive return with observed turnover and listing costs.'
    : warnings.includes('unknown_depth') ? (zh ? '请核对拍卖行和各档数量，再试做一次。' : 'Verify the house and quantities before trying one batch.')
    : action === 'test_batch' ? 'Try a small batch at ' + house + ' first. Turnover is unknown.'
    : (previouslySold ? 'Recent seller' : 'New idea') + ' at ' + house + ', ~' + profitPerDayCopper +
      'c/day from ' + (liquidity.salesBasis === 'own_sales' ? 'your sales.' : 'churn.')
  return {item, name, ...cost, bestHouse: house, netPerUnitCopper, profitPerUnitCopper,
    marginPercent: netPerUnitCopper > 0 && profitPerUnitCopper != null ? round(100 * profitPerUnitCopper / netPerUnitCopper) : null,
    ...(recent ? {atRecentPrice: recent} : {}),
    trend, liquidity: {...liquidity, salesPerDay, recentCopper: market.stats.medianCopper ?? market.stats.previousCopper}, profitPerDayCopper, previouslySold, action, warnings, reason, houses: quotes,
    src: quote.src, as_of: quote.as_of}
}

// The wire format drops a nested src or as_of that repeats its parent's, so the budget must not count it.
function inherit(value, parent = {}) {
  if (Array.isArray(value)) return value.map(v => inherit(v, parent))
  if (!value || typeof value !== 'object') return value
  const stamp = {src: value.src ?? parent.src, as_of: value.as_of ?? parent.as_of}
  return Object.fromEntries(Object.entries(value)
    .filter(([key, v]) => (key !== 'src' && key !== 'as_of') || v == null || v !== parent[key]).map(([key, v]) => [key, inherit(v, stamp)]))
}

// Preserve each quote’s own source without repeating inherited stamps.
export const LEAN_BOARD_ROWS = 4
const EFFECT_GROUPS = 8
const MORE_BYTES = 1500
export function compactSell(block, limit = 19_900, lean = false) {
  const encoder = new TextEncoder()
  // Budget for a conservative source key on the wire.
  const size = row => encoder.encode(JSON.stringify(inherit(row), (k,v) => k === 'src' ? 's99999' : typeof v === 'string' ? plain(v) : v)).byteLength
  const sections = ['stable', 'opportunities', 'risks', 'impactChains', 'researchHints']
  const {planRates, language, board: table, makeList, effectGroups, ...rest} = block
  const compact = {capitalPlan: block.capitalPlan, ...rest, marketEvents: [], items: []}
  // Fit complete carts only after settling the entire portfolio. A short view spends only its displayed cash.
  const plan = block.capitalPlan
  if (plan?.rows.length) {
    let space = Math.min(5600, limit / 3), totalCashCopper = 0, depositCopper = 0
    const rows = [], more = []
    // Keep the plan's own order. Sorting by asking price would lead with wishful listings.
    if (plan.rows.reduce((n, row) => n + size(row) + 1, 0) > space) space -= MORE_BYTES
    for (const row of plan.rows) {
      if (more.length || (space -= size(row) + 1) < 0) {
        more.push(row)
        continue
      }
      rows.push(row)
      totalCashCopper += row.cashNeededCopper
      depositCopper += row.depositCopper
    }
    let left = MORE_BYTES - 150
    const brief = more.map(r => [r.name, r.house, r.crafts, r.quantity, r.priceCopper, r.cashNeededCopper, r.depositCopper, ...r.profitRangeCopper])
      .filter(row => left > 0 && (left -= size(row) + 1) >= 0)
    if (more.length) compact.capitalPlan = {...plan, rows, totalCashCopper, depositCopper,
      worstCaseLossCopper: rows.reduce((n, row) => n + row.lossAtRiskCopper, 0), fullWorstCaseLossCopper: plan.worstCaseLossCopper,
      remainingCopper: plan.onHandCopper - (plan.repairCopper ?? 0) - totalCashCopper - depositCopper,
      reservedBalanceCopper: plan.remainingCopper,
      totalRows: plan.rows.length, fullCashCopper: plan.totalCashCopper, fullDepositCopper: plan.depositCopper,
      more: {columns: ['name', 'house', 'crafts', 'quantity', 'priceCopper', 'cashNeededCopper', 'depositCopper', 'profitLowCopper', 'profitHighCopper'], rows: brief},
      next: language === 'zh' ? '先做前面几批。more 里是其余批次，要做哪个就按名称查材料。' : 'Start with the first batches. The rest are in more: ask for one by name to get its materials.'}
  }
  for (const key of sections) compact[key] = []
  let remaining = limit - size(compact) - 32
  const append = (rows, row, reserve = 0) => {
    const bytes = size(row) + 1
    if (bytes + reserve > remaining) return false
    rows.push(row)
    remaining -= bytes
    return true
  }
  if (effectGroups?.length) {
    let groups = effectGroups.slice(0, EFFECT_GROUPS)
    if (groups.length < effectGroups.length) compact.effectGroupsTotal = effectGroups.length
    if (size(groups) > 4000) {
      const fields = ['priceCopper', 'unitCostCopper', 'netCopper', 'salesPerDay', 'supply', 'listed', 'sold', 'expired', 'cancelled', 'unassignedFailures']
      const house = row => row.priceCopper == null && !row.listed && !row.sold && !row.expired && !row.cancelled && !row.unassignedFailures
        ? null : fields.map(key => row[key] ?? null)
      compact.effectColumns = {bestBy: 'Daily profit weighted by demand, supply and returns. Check holds.', members: ['item', 'name', 'minLevel', 'minutes', 'held', 'faction', 'neutral'], house: fields}
      remaining -= size(compact.effectColumns) + 30
      groups = groups.map(({stats, bestItem, bestHouse, members, why, make}) => ({stats, bestItem, bestHouse, make,
        ...(!make ? {why} : {}),
        members: members.map(m => [m.item, m.name, m.minLevel, m.minutes, m.held, house(m.houses.faction), house(m.houses.neutral)])}))
    }
    compact.effectGroups = []
    remaining -= 24
    for (const group of groups) if (!append(compact.effectGroups, group, Math.min(3600, limit / 3))) {
      compact.effectGroupsTotal = effectGroups.length
      break
    }
  }
  if (table) {
    compact.board = {...table, rows: table.rows.slice(0, lean ? LEAN_BOARD_ROWS : BOARD_ROWS), ...(lean ? {hint: SHORT_HINT} : {})}
    remaining -= size(compact.board) + 9
  }
  const addMakes = most => {
    while (makeList && compact.makeList.rows.length < Math.min(most, makeList.rows.length)) {
      if (!append(compact.makeList.rows, makeList.rows[compact.makeList.rows.length])) break
    }
  }
  if (makeList) {
    compact.makeList = {...makeList, rows: []}
    remaining -= size(compact.makeList) + 12
    addMakes(MAKE_RESERVED)
  }
  for (let i = 0; i < 5; i++) for (const key of sections) {
    let entry = block[key][i]
    if (!entry) continue
    if (lean && key === 'impactChains') {
      // One spillover example per input leaves room for all five changes.
      const brief = r => {
        if (!r.otherRecipes?.length) return r
        const {item, expectedCost} = r.otherRecipes[0]
        return {...r, otherRecipes: [{item, expectedCost}]}
      }
      entry = brief(entry)
      if (entry.inputs) entry = {...entry, inputs:entry.inputs.map(brief)}
    }
    if (lean && (key === 'stable' || key === 'opportunities')) {
      const {changePercent, evidence: {basis, ...evidence}, ...pick} = entry
      // Two signals explain a pick. The one it was chosen for comes first.
      const signals = [...pick.signals].sort((a, b) => Number(b.reason === pick.reason) - Number(a.reason === pick.reason)).slice(0, 2)
      entry = {...pick, evidence, signals:signals.map(({changeCopper, ...signal}) => signal)}
      // Inherit a shared scan timestamp when the regional signal has its own date.
      if (entry.basis === 'current_vs_60d' && entry.signals.some(s => s.reason === 'above_60d')) {
        Object.assign(entry, stamp(entry.current))
      }
    }
    if (!append(compact[key], entry)) {
      if (!lean) return compactSell(block, limit, true)
      compact.researchTruncated = true
    }
  }
  addMakes(MAKE_ROWS)
  for (const event of block.marketEvents ?? []) {
    const {relatedName, ...brief} = event
    const row = lean && event.relatedItem ? brief : event
    if (!append(compact.marketEvents, row)) {
      compact.eventsTruncated = true
      break
    }
  }
  const seen = new Map()
  const trend = ({direction, changePercent, as_of}) => as_of ? {direction, changePercent, as_of} : {direction}
  for (const row of block.items) {
    const {houses, liquidity, reagents, ...rest} = row
    const quotes = {}
    for (const [house, q] of Object.entries(houses)) {
      const {unitPriceCopper, totalUnits, cutPercent, expectedDepositLossCopper, netPerUnitCopper,
        stale, ageSeconds, src, as_of} = q
      quotes[house] = {...depthDetails(q), unitPriceCopper, totalUnits, cutPercent, expectedDepositLossCopper, netPerUnitCopper,
        stale, ageSeconds, src, as_of, ...(q.warnings.length && house !== row.bestHouse ? {warnings: q.warnings} : {})}
    }
    const {sold, expired, cancelled, unassignedUnits, marketSalesPerDay, marketSalesCap, shareBasis, sales, cohort, repeat, repeatDayUnits, netReturns, recentCopper, ...rates} = liquidity
    const lines = reagents?.map(({name, bait, stale, trend: change, as_of, house, ...line}) => {
      // Only reference identical earlier quotes so truncation cannot orphan a reagent.
      const key = [line.item, house, line.unitCopper, line.source, line.src, as_of].join('/')
      if (seen.has(key)) return {item: line.item, quantity: line.quantity, quoteFromItem: seen.get(key)}
      seen.set(key, row.item)
      return {...line, ...(house && {house}), ...(as_of !== row.as_of ? {as_of} : {}), ...(stale ? {stale} : {}), ...(bait ? {bait} : {}),
        ...(change ? {trend: trend(change)} : {})}
    })
    if (!rest.vendor?.sellCopper) delete rest.vendor
    const entry = {...rest, houses: quotes, liquidity: sold || expired || cancelled ? {...rates, sold, expired, cancelled} : rates,
      trend: row.trend.samples ? row.trend : trend(row.trend), ...(lines ? {reagents: lines} : {})}
    if (!append(compact.items, entry)) break
  }
  return compact
}

// Keep character data and reranking callbacks off the wire and scoped to this response.
const queries = new WeakMap()
export const sellQuery = result => queries.get(result)

export function bindSellPage(block, result, render) {
  const query = queries.get(block)
  // Preserve the original candidate IDs after reranking.
  if (query) queries.set(result, render
    ? {...query, render: (...args) => bindSellPage(block, render(...args), render)}
    : query)
  return result
}

// Keep the weekly window separate from lifetime listing totals.
export function weeklyOutcomes(own, now) {
  const results = own.results.filter(r => dayOf(outcomeAt(r)) >= dayOf(now) - 6)
  return {...own, results, now, all: own}
}

export function sellRecommendations(ctx, unitsOnly = false) {
  const {plans, facts, captures, saved, stationOf: stationOfPlan} = ctx
  const own = weeklyOutcomes(ctx.own, ctx.now / 1000)
  const stock = stockCosts(captures, saved, facts)
  const excluded = new Set()
  const reserve = new Set()
  const owned = new Set(stock.keys())
  for (const h of Object.values(own.houses)) for (const r of h.items) owned.add(r.item)
  for (const item of owned) {
    const use = holdingUse(ctx, item)
    if (use === 'exclude') {
      excluded.add(item)
      stock.delete(item)
    } else if (use === 'reserve') reserve.add(item)
  }
  const recipes = new Map(), materials = new Set()
  const swapped = EXCHANGES.filter(x => (!ctx.side || ctx.side === x.side) && !(ctx.level < x.minLevel)).flatMap(x => plans
    .filter(plan => plan.product.item === x.from && plan.product.perCraft && !plan.onlyAt)
    .map(plan => ({...plan, base: plan, exchange: x, product: {...plan.product, item: x.to, name: ctx.itemName(x.to) ?? null}})))
  if (swapped.length) ctx = {...ctx, stationOf: plan => stationOfPlan(plan.base ?? plan)}
  for (const plan of [...plans, ...swapped]) {
    const item = plan.product.item
    if (/^(Cooking|First Aid|烹饪|急救)$/i.test(plan.profession)) reserve.add(item)
    if (!positive(item) || plan.onlyAt) continue
    if (!recipes.has(item)) recipes.set(item, [])
    recipes.get(item).push(plan)
    for (const r of plan.reagents) materials.add(r.item)
  }
  const sold = new Set(own.results.filter(r => r.status === 'sold').map(r => r.item))
  const items = new Set([...stock.keys(), ...recipes.keys()])
  // Leave unmeasured spreads to the flips view.
  const histories = own.live?.priceHistory?.[own.id]
  for (const house of houses) {
    for (const key of [...Object.keys(histories?.[house] ?? {}), ...Object.keys(ctx.own.byHouse[house])]) {
      if (validAuctionItem(+key)) items.add(+key)
    }
  }
  // Count listed units for exposure only. They cannot be posted again.
  const holdings = new Map()
  const hold = (item, quantity, as_of) => {
    if (!positive(item) || !positive(quantity) || excluded.has(item)) return
    const prior = holdings.get(item)
    holdings.set(item, {quantity: quantity + (prior?.quantity ?? 0), src: 'ForeverLink/held and listed units',
      as_of: [as_of, prior?.as_of].filter(Boolean).sort().at(-1) ?? null})
  }
  for (const [item, row] of stock) for (const lot of row.stock) hold(item, lot.units, lot.as_of)
  for (const h of Object.values(own.houses)) for (const r of h.items) hold(r.item, r.quantity, iso(h.at))
  // One use of a cooldown cannot supply a daily rate, so these comparisons buy what such a recipe would make.
  const makers = Object.fromEntries(Object.entries(ctx.makers).map(([item, rows]) => [item, rows.filter(maker => !maker.limit)]))
  // Set iteration includes newly discovered inputs, even on filtered reads.
  for (const item of materials) for (const {mats} of makers[item] ?? []) for (const [part] of mats) materials.add(part)
  const named = new Map()
  for (const rows of Object.values(makers)) for (const {station} of rows) if (station) named.set(station.name, station)
  for (const plan of plans) if (ctx.stationOf(plan)) named.set(ctx.stationOf(plan).name, ctx.stationOf(plan))
  for (const s of named.values()) if (s.item) {
    materials.add(s.item)
    for (const [item] of s.mats) materials.add(item)
  }
  ctx = {...ctx, named, makers, own, holdings, stock, recipes, excluded, reserve}
  if (unitsOnly) return rank({ctx, stock: new Map(), recipes, sold, items: new Set(recipes.keys()), materials},
    ctx.markets, ctx.now, ctx.requestedIds ?? (ctx.markets && new Set([...recipes.keys(), ...materials])))
  const region = ctx.region?.toUpperCase() || 'US'
  const graph = impactGraph(ctx, region, ctx.news)
  // The traded item has no recipe of its own, so the graph does not know it.
  for (const {product} of swapped) {
    graph.relevant.add(product.item)
    graph.names[product.item] ??= product.name
  }
  // Exclude changed recipes at every level but keep auction and merchant alternatives.
  const comparison = ({outdated}) => {
    const makers = {...ctx.makers}
    for (const item of outdated.keys()) delete makers[item]
    return {ctx:{...ctx, makers, outdated}, stock, recipes, sold, items, materials}
  }
  const first = comparison(graph)
  const initial = rank(first, ctx.markets, ctx.now, ctx.markets && new Set([...items, ...materials]))
  const block = report(first.ctx, initial, graph, region, undefined, undefined, priceSources([], ctx, ctx.now))
  // One profession needs only its own products and materials.
  const wanted = new Set(ctx.scoped ? [...recipes.keys(), ...materials] : [...block.items.map(row => row.item), ...materials, ...items])
  // Bounded public history reads prioritize recipes and holdings over potential flips.
  if (!ctx.scoped) for (const id of Object.keys(ctx.books.neutral)) {
    if (wanted.size >= SELL_ITEM_LIMIT) break
    if (ctx.books.faction[id]) wanted.add(Number(id))
  }
  const ids = [...wanted].filter(validAuctionItem).slice(0, SELL_ITEM_LIMIT)
  queries.set(block, {ids, rank: async (markets, now, {news, listingTrends, marketRegion = region, referencePrices, inspectCandidate, requested, late} = {}) => {
    const changes = (news && news !== ctx.news) || marketRegion !== region ? impactGraph(ctx, marketRegion, news) : graph
    const same = changes.outdated.size === graph.outdated.size &&
      [...changes.outdated.keys()].every(item => graph.outdated.has(item))
    const selected = same ? first : comparison(changes)
    const current = markets.length || !same ? rank(selected, markets, now, new Set(ids)) : initial
    // Choose the unfiltered history batch once, after reranking with public quotes.
    const scoped = marketRegion !== 'CN' && referencePrices?.doc && !ctx.scoped
      ? await withReferenceHistory(referencePrices, researchIds(current, changes)) : null
    const reference = scoped ? referenceLookup(scoped, now / 1000, REPORT_HISTORY_LIMIT) : ctx.reference
    return report({...selected.ctx, reference}, current, changes, marketRegion, listingTrends, inspectCandidate,
      priceSources(markets, ctx, now, {requested, late}))
  }})
  return block
}

// A newer scan by hand has the better price. It has no hourly record of what sold, so it keeps the snapshot's, with its own date.
function withRemovals(price, market, item) {
  const {hourly, left} = market.history?.[item] ?? {}, listings = market.current[item]?.[4]
  if (!price || market.selection === 'assumed' || !hourly || !removalRate(hourly, left)) return price
  return {...price, hourly, left, ...normalFlow(market.history[item]), ...(!price.missingDepth && listings > 0 ? {listings} : {}), removals: {src: PUBLIC_AUCTION_SOURCE, as_of: new Date(market.observedAt).toISOString()}}
}

// An assumed public house may not be the player's house at all, so the player's own price for the
// item outranks it however old; a detected house only yields to a newer own observation.
export function ownObservation(scanAt, quote, house, observed, now, assumed = false) {
  const priced = (quote?.house === house || quote?.depthHouse === house || (house === 'faction' && quote?.missingDepth && quote.house === 'house-unknown')) && quote.kind !== 'last_seen'
  const own = Math.max(scanAt <= now ? scanAt : 0, priced ? Date.parse(quote.seen ?? quote.day) || 0 : 0)
  return {preferred: (assumed ? priced && quote.copper > 0 && own > 0 : own >= observed) && own <= now ? 'ownScan' : 'publicMarket',
    ...(own > 0 && own <= now ? {ownObservedAt: new Date(own).toISOString()} : {})}
}

// Only priceBook decides which personal observations supersede a scan.
// Keep day-only prices usable for estimates without synthesizing a book.
function minimumPrice(read) {
  const warnings = ['unknown_depth']
  if (read.stale) warnings.push('stale_scan')
  if (read.house === 'house-unknown') warnings.push('house_unknown')
  return {...read, low: read.copper, listCopper: read.copper, accessible: null, warnings}
}

function latestMarkets(snapshots, now) {
  const byHouse = new Map()
  for (const m of snapshots) if (m.observedAt <= now && now - m.observedAt < AUCTION_MAX_AGE &&
      m.observedAt > (byHouse.get(m.house)?.observedAt ?? 0)) byHouse.set(m.house, m)
  return byHouse
}

export function newestQuotes({books, scanAt, reads}, snapshots, now, requested) {
  const byHouse = latestMarkets(snapshots, now)
  const price = (item, house) => {
    const read = reads?.[house]?.[item]
    const ownPrice = read?.missingDepth ? minimumPrice(read) : depthPrice(read ?? books[house]?.[item], house)
    const market = byHouse.get(house)
    if (!market || (requested && !requested.has(item))) return ownPrice
    if (ownObservation(scanAt[house], ownPrice, house, market.observedAt, now, market.selection === 'assumed').preferred === 'ownScan')
      return withRemovals(ownPrice, market, item)
    // A complete, newer snapshot can also tell us that an old lot is gone.
    if (!market.complete && !market.current[item]) return ownPrice
    const quote = publicPrice(market, item, now)
    if (quote && market.selection === 'assumed') quote.assumed = true
    return quote
  }
  return {byHouse, price}
}

function rank({ctx, stock, recipes, sold, items, materials}, snapshots = [], now, requested) {
  const {facts, own, itemName, inbox} = ctx
  const {byHouse, price} = newestQuotes(ctx, snapshots, now, requested)
  if (ctx.named.size) {
    const priced = ctx.stationPrices(snapshots.length ? price : null, ctx.named)
    ctx = {...ctx, stationNamed: name => priced.get(name)}
  }
  const minimum = new Map()
  for (const plan of ctx.plans) for (const {item, need} of plan.reagents) if (need > 0)
    minimum.set(item, Math.min(need, minimum.get(item) ?? Infinity))
  const inputs = costBook(Object.fromEntries([...materials].map(item =>
    [item, materialPrice(price(item, 'faction'), price(item, 'neutral'), minimum.get(item))])), facts)
  const boughtMakers = Object.fromEntries(Object.entries(ctx.makers).map(([item, rows]) => [item, rows.filter(maker => !maker.station)]))
  const ranked = [], crafts = [], routes = new Map(), held = [], planRates = {faction: {}, neutral: {}}
  // Peek at volumes only for shortlist ordering.
  if (snapshots.length && ctx.refresh) planRates.refresh = saved => ctx.refresh(saved, price)
  const volumes = new Map()
  const provisional = (a,b) => compareCraft(a,b,volumes)
  const candidates = byHouse.size ? new Set([...items, ...requested]) : items
  for (const item of candidates) {
    if (canTrade(facts[item]) === false || ctx.excluded.has(item)) continue
    const prices = {faction: price(item, 'faction'), neutral: price(item, 'neutral')}
    if (!stock.has(item) && !recipes.has(item)) {
      const {faction, neutral} = prices
      if (!faction || !neutral || faction.copper === neutral.copper) continue
    }
    const markets = {}, quotes = {}
    for (const house of houses) {
      if (!prices[house]) continue
      const price = prices[house]
      const {days, window} = dailySeries(own, byHouse.get(house), item, house, price)
      const stats = weekStats(days, {price: price.listCopper, observedDay: dayOf(Date.parse(price.seen) / 1000), now: ctx.now / 1000})
      const {quote, ...sale} = market(item, price, own, facts[item]?.sell, inbox, ctx.reference?.soldPerDay?.(item, true),
        !!facts[item]?.sellObserved, stats.medianCopper ?? stats.previousCopper, house)
      markets[house] = {...sale, quote, stats, window}
      quotes[house] = quote
    }
    if (!Object.keys(markets).length) continue
    // Making a material may need an object of its own. Compare that with buying the material.
    const costs = (recipes.get(item) ?? []).flatMap(plan => {
      const cost = craftCost(plan, ctx, inputs)
      return (cost.stations?.length ?? 0) > (ctx.stationOf(plan) ? 1 : 0) ? [cost, craftCost(plan, {...ctx, makers: boughtMakers}, inputs)] : [cost]
    })
    if (costs.length) volumes.set(item, {soldPerDay:ctx.reference?.soldPerDay?.(item,true)})
    if (stock.has(item)) costs.push(stock.get(item))
    if (prices.faction && prices.neutral && !prices.faction.missingDepth && !prices.neutral.missingDepth) {
      for (const buyHouse of houses) {
        const buy = prices[buyHouse], sell = quotes[buyHouse === 'faction' ? 'neutral' : 'faction']
        if (!(sell.salesPerDay > 0 && sell.netPerUnitCopper > buy.copper) || sell.unitPriceCopper > MAX_GAP * buy.copper) continue
        costs.push({source: 'flip', unitCostCopper: buy.copper, buyHouse, availableUnits: buy.accessible,
          warnings: buy.stale === sell.stale ? buy.warnings : [...buy.warnings, 'mixed_age']})
      }
    }
    if (recipes.has(item)) for (const house of houses) if (markets[house]) planRates[house][item] = {...markets[house].liquidity}
    let best, bestCraft, bestHeld
    for (const cost of costs) for (const market of Object.values(markets)) {
      if (cost.buyHouse === market.house) continue
      const row = candidate(item, cost, market, quotes, sold.has(item), itemName(item) ?? cost.recipe?.name ?? null, ctx.zh)
      if (!best || compare(row, best) < 0) best = row
      if (cost.source === 'own_stock' && (!bestHeld || (row.netPerUnitCopper ?? -Infinity) > (bestHeld.netPerUnitCopper ?? -Infinity))) bestHeld = row
      if (cost.source === 'craft') {
        const rates = planRates[market.house][item]
        rates.recipes ??= {}
        const prior = rates.recipes[row.recipe.id]
        if (!prior || row.unitCostCopper != null && (prior.unitCostCopper == null || row.unitCostCopper < prior.unitCostCopper)) {
          rates.recipes[row.recipe.id] = {
            reagentCostCopper: cost.reagentCostCopper ?? null,
            ...(row.atRecentPrice ? {atRecentPrice: row.atRecentPrice} : {}), unitCostCopper: row.warnings.includes('station_cost_unknown') ? null : row.unitCostCopper,
            profitPerUnitCopper: row.warnings.includes('station_cost_unknown') ? null : row.profitPerUnitCopper,
            ...(row.stationPerUnitCopper != null ? {stationPerUnitCopper: row.stationPerUnitCopper} : {})}
        }
        if (!routes.has(item)) routes.set(item, [])
        routes.get(item).push(row)
        // One provisional output per item for the bounded history request.
        if (!bestCraft || provisional(row, bestCraft) < 0) bestCraft = row
      }
    }
    if (bestCraft) crafts.push(bestCraft)
    if (bestHeld) held.push(bestHeld)
    if (best) {
      best.vendor = {sellCopper: facts[item]?.sell ?? null, src: 'DungeonsForeverProf vendor catalog (unverified for Forever)', as_of: null,
        ...facts[item]?.sellStamp}
      if (!facts[item]?.sellObserved) best.vendor.why = 'Catalog or web price, not read in the player\'s game. Check it before selling to a vendor.'
      ranked.push(best)
    }
  }
  ranked.sort(compare)
  // What a week can sell, not what the whole pile is asked for. What nobody is known to buy comes last.
  const worth = r => (r.netPerUnitCopper ?? 0) * Math.min(r.availableUnits, (r.liquidity.salesPerDay ?? 0) * 7)
  return {price, items: ranked.slice(0, 5), crafts: crafts.sort(provisional), routes, inputs, boughtMakers, planRates, byHouse,
    held: held.sort((a, b) => worth(b) - worth(a) || a.item - b.item)}
}

// Keep public p25 and hand-scanned lows in distinct series.
export function dailySeries(own, snapshot, item, house, quote) {
  const trusted = snapshot && (snapshot.selection !== 'assumed' || (quote?.source ?? quote?.src) === PUBLIC_AUCTION_SOURCE)
  const shared = trusted ? snapshot.history?.[item]?.daily ?? [] : []
  const saved = (own.live?.priceHistory?.[own.id]?.[house]?.[item] ?? []).filter(([, low]) => low > 0).map(([day, low,, units]) => [day, low, units])
  const window = quote && priceWindow(saved, trusted && snapshot.selection !== 'assumed' ? snapshot.history?.[item] : null,
    own.now, quote.listCopper ?? quote.unitPriceCopper)
  if (window) Object.assign(window, normalFlow(trusted && snapshot.history?.[item]))
  return shared.length >= 3 || shared.length >= saved.length ? {days: shared, saved, window} : {days: saved, saved, window, dailyLows: true}
}

// Which view of each house the answer used, and whether another scan by hand would add anything.
export function priceSources(snapshots, {scanAt, reads, zh, siblingScan, scanProblem, scanSteps = steps('auction_scan:faction')}, now, {requested = false, late = false} = {}) {
  const byHouse = latestMarkets(snapshots, now)
  return houses.map(house => {
    const snapshot = byHouse.get(house)
    const own = scanAt[house] > 0 && scanAt[house] <= now ? scanAt[house] : 0
    const trusted = snapshot && (snapshot.selection !== 'assumed' || !own)
    const used = trusted && snapshot.observedAt > own ? 'public_snapshot' : own ? 'own_scan' : 'none'
    const at = used === 'public_snapshot' ? snapshot.observedAt : own
    const minima = Object.values(reads?.[house] ?? {})
    const read = minima.reduce((best, p) => !best || p.day > best.day ? p : best, null)
    if (read && (Date.parse(read.day) > at || snapshot?.selection === 'assumed')) {
      const source = {house, used: 'minimum', src: read.source, as_of: read.day, ageHours: null,
        priceHouse: read.house, ...(own && {lastFullScan: new Date(own).toISOString()})}
      const current = minima.filter(p => p.day === read.day)
      const confirmed = current.find(p => p.depthAsOf)
      if (confirmed) source.depthAsOf = confirmed.depthAsOf
      if (current.some(p => p.house === 'house-unknown')) source.warnings = ['house_unknown']
      if (!current.some(p => p.missingDepth)) return {...source, scanHelps: false,
        why: zh ? '最新最低价与扫描接近，各档数量仍按原扫描时间计算。' :
          'The newer low agrees with the scan. Quantities are dated to the original scan.'}
      return {...source, missingDepth: true, scanHelps: true,
        why: (confirmed ? (zh ? '部分最低价与扫描接近，其余各档数量未知，请重新扫描。' :
          'Some lows agree with the scan. Rescan to check quantities for the others.') :
          zh ? '有更新的最低价，各档数量未知，请核对拍卖行和数量。' :
          'Newer minima have no quantities at each price. Verify the house and supply.') + scanSteps}
    }
    const fresh = at > 0 && now - at < AUCTION_STALE
    const waiting = late && !snapshot && at > 0
    const why = snapshot?.selection === 'assumed' ? 'One full scan identifies your house. Hourly snapshots then replace scans.' + scanSteps
      : fresh ? null
      // Without a scan of the player's own there is nothing to match a snapshot to, so waiting alone never answers.
      : !at && (late || !requested) ? 'No full scan of this house has arrived. ' + (scanProblem ?? 'Scan with Auctionator, then close the window.' + scanSteps)
      : waiting ? 'The hourly snapshot did not arrive in time. Ask again in a minute before scanning.'
      : requested && !snapshot ? 'There is no hourly snapshot of this house yet. This question asked for one, and it usually arrives within the hour. ' +
        (at || !scanProblem ? 'An Auctionator full scan gives prices sooner.' + scanSteps : 'For prices sooner: ' + scanProblem)
      : 'Nothing under 3 hours old. An Auctionator full scan would refresh it.' + scanSteps
    return {house, used, as_of: at ? new Date(at).toISOString() : null, ageHours: at ? round((now - at) / AUCTION_HOUR) : null,
      ...(used === 'own_scan' && siblingScan?.[house] ? {scannedBy: siblingScanner} : {}),
      ...(snapshot ? {selection: snapshot.selection} : {}), scanHelps: snapshot?.selection === 'assumed' || (!fresh && !waiting), ...(why ? {why} : {})}
  })
}

const isoDay = ms => new Date(ms).toISOString().slice(0, 10)
const stamp = row => ({src: row.src ?? row.source, as_of: row.as_of})

function researchIds({items, crafts}, graph) {
  const ids = new Set()
  for (const group of graph.groups) for (const c of group) {
    for (const item of [c.itemId, c.reagentId, c.oldReagentId, c.bonusItemId]) if (item) ids.add(item)
  }
  // Prefer complete outputs before spending the batch on shared inputs.
  for (const row of crafts.slice(0, 32)) ids.add(row.item)
  for (const row of [...crafts.slice(0, 5), ...items, ...crafts.slice(5)]) {
    if (ids.size >= REPORT_HISTORY_LIMIT) break
    if (!graph.relevant.has(row.item)) continue
    ids.add(row.item)
    for (const line of row.reagents ?? []) if (line.source !== 'vendor') ids.add(line.item)
  }
  return [...new Set([...ids, ...graph.relevant])].slice(0, REPORT_HISTORY_LIMIT)
}

// Never fill gaps in daily listings with current quotes or regional references.
function observations(ctx, ids, region, listingTrends) {
  const today = isoDay(ctx.now), start = isoDay(ctx.now - (REFERENCE_HISTORY_DAYS - 1) * AUCTION_DAY)
  const trends = new Map(), archive = new Map(), saved = ctx.own.live?.priceHistory?.[ctx.own.id]
  const validRows = rows => [...new Map(rows.filter(r => r.day >= start && r.day <= today &&
    Number.isFinite(r.marketValue) && r.marketValue > 0).map(row => [row.day, row])).values()]
    .sort((a, b) => a.day.localeCompare(b.day))
  for (const item of ids) {
    const cn = region === 'CN'
    const trend = cn ? listingTrends?.get(item) : ctx.reference?.regionTrend?.(item)
    const rows = cn ? [] : validRows(ctx.reference?.regionHistory(item, REFERENCE_HISTORY_DAYS) ?? [])
    if (rows.length) archive.set(item, rows)
    if (!trend?.as_of || !(Date.parse(trend.as_of) <= ctx.now)) continue
    if (cn) {
      const {source, as_of, change7d, stale} = trend
      trends.set(item, {source, as_of, change7d, stale})
      continue
    }
    trends.set(item, trend)
  }
  const cache = new Map()
  const local = (item, house) => {
    const key = house + item
    if (cache.has(key)) return cache.get(key)
    const scan = ctx.books[house]?.[item]
    const scanDay = dayOf(ctx.scanAt[house] / 1000)
    const prices = new Map()
    for (const [d, low,, units] of saved?.[house]?.[item] ?? []) {
      if (!positive(low) || !(units >= 2) || d > dayOf(ctx.now / 1000) ||
          d <= dayOf(ctx.now / 1000) - REFERENCE_HISTORY_DAYS) continue
      // Only attach depth recorded alongside this low.
      if (d === scanDay && scan?.lowest === low) {
        const quote = depthPrice(scan, house)
        if (!(quote?.accessible >= 2)) continue
        prices.set(d, [d, quote.copper, !!scan.depth.length])
      } else prices.set(d, [d, low, false])
    }
    const rows = confirmedLows([...prices.values()].sort((a,b) => a[0] - b[0]))
      .map(([d, marketValue, p25]) => ({day: isoDay(d * AUCTION_DAY), marketValue, p25}))
    cache.set(key, rows)
    return rows
  }
  const series = item => {
    const rows = local(item, 'faction')
    return [{rows, src: lowSource('faction', rows)}, {rows: archive.get(item) ?? [], src: REFERENCE_SOURCE}]
      .sort((a, b) => (b.rows.at(-1)?.day ?? '').localeCompare(a.rows.at(-1)?.day ?? ''))
  }
  return {archive, trends, local, series}
}

// Allow rechecks of daily hand scans after the 12-hour warning. Public quotes expire sooner.
function needsRescan(row) {
  const expired = q => q.stale && (q.missingDepth || q.src === PUBLIC_AUCTION_SOURCE || !(q.ageSeconds < DAY))
  return expired(row.houses[row.bestHouse]) || row.reagents.some(expired)
}

function compareCraft(a, b, volumes) {
  const estimate = r => r.profitPerUnitCopper == null ? -Infinity :
    r.profitPerUnitCopper * r.liquidity.orderWeight * (turnoverEvidence(r, volumes?.get(r.item))?.turnoverPerDay ?? 0)
  return Number(needsRescan(a)) - Number(needsRescan(b)) ||
    Number(!(a.profitPerUnitCopper > 0)) - Number(!(b.profitPerUnitCopper > 0)) ||
    estimate(b) - estimate(a) || compare(a, b)
}

function turnoverEvidence(row, trend) {
  const {liquidity: l} = row
  if (l.salesPerDay > 0 && (l.sold > 0 || l.dropsPerDay > 0)) {
    return {basis: l.salesBasis, turnoverPerDay: l.salesPerDay, ...stamp(l)}
  }
  // Use regional references only for missing faction rates. Preserve measured zeros.
  if (row.bestHouse === 'faction' && l.salesPerDay == null && !l.expired && !l.cancelled && !trend?.stale && trend?.soldPerDay > 0) {
    return {basis: 'region_sold_per_day', turnoverPerDay: Math.min(UNCOUNTED_DAILY_CAP, trend.soldPerDay, row.availableUnits ?? Infinity),
      regionSoldPerDay: trend.soldPerDay, ...stamp(trend)}
  }
  return null
}

// Only local input gaps may use today’s basket. Never substitute another house or invent output prices.
function week(row, {local, trends, archive}, now) {
  const {item, bestHouse, expectedYield, recipe} = row
  const {cutPercent, expectedDepositLossCopper} = row.houses[bestHouse]
  const start = isoDay(now - 6 * AUCTION_DAY)
  let mature = false
  for (const region of [false, true]) {
    const values = (id, house) => region ? archive.get(id) ?? [] : local(id, house)
    const outputs = values(item, bestHouse).filter(o => o.day >= start)
    if (!outputs.length) continue
    mature ||= outputs.length >= 5
    const inputs = row.reagents.map(line => ({...line, prices: line.source === 'vendor' ? null :
      new Map(values(line.item, line.house ?? 'faction').map(r => [r.day, r.marketValue]))}))
    let positiveDays = 0, measuredDays = 0, currentInputDays = 0, as_of
    for (const {day, marketValue} of outputs) {
      let total = 0, usedCurrent = false
      for (const line of inputs) {
        const price = line.prices ? line.prices.get(day) : line.unitCopper
        if (price == null && !region) usedCurrent = true
        total += line.quantity * (price ?? (region ? NaN : line.unitCopper))
      }
      if (!Number.isFinite(total)) continue
      measuredDays++
      if (usedCurrent) currentInputDays++
      as_of = day
      if (marketValue - Math.floor(marketValue * cutPercent / 100) - expectedDepositLossCopper >
          total / (expectedYield * recipe.crafts) + (row.stationPerUnitCopper ?? 0)) positiveDays++
    }
    if (positiveDays >= 5) return {basis: '7d', positiveDays, measuredDays,
      ...(currentInputDays ? {currentInputDays} : {}), as_of, src: region ? REFERENCE_SOURCE : 'Saved house daily lows'}
    if (measuredDays - positiveDays >= 3) return {reject: 'three_loss_days'}
    if (measuredDays >= 5) return {reject: 'under_five_positive_days'}
  }
  const trend = trends.get(item)
  if (mature || !trend || trend.stale || trend.vsHistoricalPercent == null) return {reject: 'insufficient_history'}
  if (trend.vsHistoricalPercent < 0) return {reject: 'below_60d_baseline'}
  return {basis: 'current_vs_60d', changePercent: trend.vsHistoricalPercent, ...stamp(trend)}
}

function economics(ctx, row, trend) {
  const {item, bestHouse: house, profitPerUnitCopper: netMarginCopper} = row
  const q = row.houses[house]
  const evidence = turnoverEvidence(row, trend)
  // One expensive listing today must not rank a craft. Count a day at the recent price when most of the profit is only there now.
  const usualMargin = row.atRecentPrice?.profitPerUnitCopper > 0 ? row.atRecentPrice.profitPerUnitCopper : netMarginCopper
  const profitPerDayCopper = evidence && netMarginCopper != null ? Math.round(usualMargin * evidence.turnoverPerDay) : null
  const required = ctx.requiredLevel(item)
  const levelRelevance = !(required > 0 && ctx.level > 0) ? 'unknown'
    : required > ctx.level ? 'above_level' : required <= ctx.level - 20 ? 'low_level' : 'at_level'
  const as_of = row.reagents.map(r => r.as_of).filter(Boolean).sort()[0] ?? null
  const cost = {unitCostCopper: row.unitCostCopper, src: [...new Set(row.reagents.map(r => r.src))].join(' + ') || 'Recipe inputs',
    as_of, ...(!as_of ? {why: 'No dated input quote.'} : {})}
  const upside = row.unconfirmedVendor
  if (upside && netMarginCopper != null) cost.unconfirmedVendor = {...upside,
    netMarginCopper: round(netMarginCopper + row.unitCostCopper - upside.unitCostCopper)}
  const current = {house, ...(row.warnings.includes('unknown_depth') && {missingDepth: true}),
    ...(q.priceHouse && {priceHouse: q.priceHouse}), sellPriceCopper: q.unitPriceCopper, cutPercent: q.cutPercent,
    expectedDepositLossCopper: q.expectedDepositLossCopper, netMarginCopper, ...stamp(q)}
  if (row.stations) Object.assign(cost, {stations: row.stations, stationCostCopper: row.stationCostCopper, stationPerUnitCopper: row.stationPerUnitCopper ?? null})
  if (row.breakEvenCrafts) cost.breakEvenCrafts = row.breakEvenCrafts
  return {cost, current, turnover: evidence?.basis, evidence, profitPerDayCopper, levelRelevance}
}

const SPIKE = 'loses_at_recent_price'
function exclusion(row, money, outdated) {
  if (outdated) return 'recipe_changed'
  if (row.unitCostCopper == null) return 'missing_cost'
  if (needsRescan(row)) return 'stale_scan'
  if (!money.evidence) return 'no_turnover'
  if (row.profitPerUnitCopper == null) return 'unknown_net'
  if (row.profitPerUnitCopper <= 0 || row.warnings.includes('vendor_pays_more')) return 'nonpositive_margin'
  const unsafeQuote = row.warnings.find(w => unsafe.includes(w) && w !== 'stale_scan')
  if (unsafeQuote) return unsafeQuote
  if (row.warnings.includes('unproven_price')) return 'unproven_price'
  if (row.profitPerUnitCopper * money.evidence.turnoverPerDay < MIN_DAILY_PROFIT) return 'below_profit_floor'
  if (money.levelRelevance === 'low_level' && money.evidence.turnoverPerDay < 5) return 'low_level_slow'
  return null
}

function lowSource(house, rows) {
  return 'Saved ' + house + ' daily lows' + (rows.some(r => r.p25) ? ' / full-scan p25' : '')
}

function priceMove(rows, date, house) {
  const last = rows.at(-1)
  const first = date ? rows.findLast(r => r.day <= date) ?? rows[0] : rows[0]
  if (!first || first.day >= last.day || (date && last.day <= date)) return null
  const changeCopper = last.marketValue - first.marketValue
  return {reason: changeCopper < 0 ? 'local_price_drop' : changeCopper > 0 ? 'local_price_rise' : 'local_price_flat',
    changePercent: round(100 * changeCopper / first.marketValue), changeCopper, from: first.day,
    src: lowSource(house, [first, last]), as_of: last.day}
}

function regionSignal(trend, region) {
  if (!trend) return null
  if (trend.stale) return {reason: 'stale_scan', ...stamp(trend)}
  const move = trend.structuralBreak
  if (move?.changePercent) return {reason: move.changePercent > 0 ? 'upward_break' : 'downward_break', ...move, ...stamp(trend)}
  const pct = trend.change7d ?? trend.vsHistoricalPercent
  if (!pct) return null
  const reason = trend.change7d == null ? pct > 0 ? 'above_60d' : 'below_60d'
    : region === 'CN' ? pct > 0 ? 'listing_median_up' : 'listing_median_down' : pct > 0 ? 'rising_region' : 'falling_region'
  return {reason, changePercent: pct, ...stamp(trend)}
}

function cheaperInput(row, trends, region) {
  for (const input of row.reagents) {
    if (input.source === 'vendor') continue
    const trend = trends.get(input.item)
    const recent = !trend?.stale && trend?.change7d < 0
    if (!recent && !(input.trend?.changePercent < 0 && input.ageSeconds < DAY)) continue
    return {reason: 'input_price_drop', input: input.item, changePercent: recent ? trend.change7d : input.trend.changePercent,
      basis: recent ? region === 'CN' ? 'listing_median_7d' : 'region_7d' : 'vs_prior_house_lows',
      ...stamp(recent ? trend : input)}
  }
}

const byProfit = (a, b) => b.profitPerDayCopper - a.profitPerDayCopper || a.item - b.item
const exposureOf = r => r.exposure?.valueAtStakeCopper ?? 0
const stakeOf = r => r.stake?.valueAtStakeCopper ?? 0

function holdingVerdict(ctx, item, move, winner, rescan) {
  const {zh} = ctx
  const parts = [winner]
  const up = move?.changePercent > 0
  if (move?.changePercent) {
    const percent = Math.abs(move.changePercent) + '%'
    parts.push(zh ? `自${move.from}以来${up ? '上涨' : '下跌'}${percent}。` :
      `Price ${up ? 'is up' : 'fell'} ${percent} since ${move.from}.`)
  }
  const stock = ctx.stock.get(item)
  if (rescan) parts.push(zh ? '请先重新扫描，再做决定。' : 'Rescan before deciding.')
  if (ctx.reserve.has(item)) {
    parts.push(zh ? '保留自用所需的数量。' : 'Keep what you use.')
  } else if (!rescan) {
    if (!stock) parts.push(zh ? '检查现有的拍卖。' : 'Review your current listings.')
    else if (stock.warnings.length) parts.push(zh ? '先确认物品可取用且未绑定。' : 'Check that the units are available and unbound.')
    else if (!move?.changePercent) parts.push(zh ? '先核实本地价格走势。' : 'Check the local price trend first.')
    else if (up) parts.push(zh ? '可卖出多余部分。' : 'Good time to sell spares.')
    else parts.push(zh ? '自用的留着。行情表建议卖时，再卖多余的。' :
      'Keep what you use. Sell spares only when the board says so.')
  }
  return parts.filter(Boolean).join(zh ? '' : ' ')
}

// A missing rate supports one test listing of existing stock.
export const trialUnits = daily => Math.ceil(daily ?? 1)
const WELL_ABOVE = 5, WELL_BELOW = -10 // percent against the 7-day median
const BOARD_HELD = 4

function sellAction(row, {stats, changed, outdated, supplyDays}) {
  const craft = row.source === 'craft'
  const verify = row.warnings.find(code => unsafe.includes(code))
  if (craft && outdated) return ['check_first', 'recipe_changed']
  if (row.action === 'avoid') return ['avoid', row.warnings.includes('vendor_pays_more') ? 'vendor_pays_more'
    : row.atRecentPrice?.profitPerUnitCopper <= 0 ? SPIKE : row.liquidity.salesPerDay === 0 ? 'no_sales' : row.stationPerUnitCopper > 0 ? 'station_not_paid_back' : 'no_profit']
  if (verify) return ['check_first', verify]
  if (craft && changed) return ['hold', null]
  if (stats.price === 'down' && stats.supply === 'up') return [craft && !row.liquidity.sold ? 'hold' : 'list_small', 'falling_price_rising_supply']
  if (stats.changePercent !== null && stats.changePercent <= WELL_BELOW) return ['hold', 'below_7d_median']
  if (row.warnings.includes('unknown_depth')) return ['list_small', 'unknown_depth']
  if (row.liquidity.salesPerDay == null) return ['list_small', 'no_sales_evidence']
  if (supplyDays > MAX_SUPPLY_DAYS) return ['list_small', 'heavy_supply']
  if (stats.volatile) return ['list_small', null]
  return [craft ? 'craft' : 'sell_now', stats.changePercent >= WELL_ABOVE ? 'above_7d_median' : stats.changePercent === null ? 'no_week_of_prices' : 'steady_price']
}

// What to do with one row now. The board and the list of paying crafts both use it, so they never disagree.
function judge(ctx, row, byHouse, events, outdated) {
  const {item, bestHouse: house, liquidity} = row, quote = row.houses[house], now = ctx.now / 1000
  const {days, saved, dailyLows, window} = dailySeries(ctx.own, byHouse.get(house), item, house, quote)
  const stats = weekStats(days, {price: dailyLows ? quote.lowCopper : quote.unitPriceCopper, units: quote.totalUnits, observedDay: dayOf(Date.parse(quote.as_of) / 1000), now})
  const changed = recentChange(events, item, now)
  const marketSalesPerDay = Math.max(liquidity.marketSalesPerDay ?? 0, liquidity.sold > 0 ? liquidity.salesPerDay : 0)
  const [action, reason] = sellAction(row, {stats, changed, outdated: outdated.has(item), supplyDays: quote.totalUnits != null && marketSalesPerDay > 0 ? quote.totalUnits / marketSalesPerDay : null})
  return {stats, saved, dailyLows, window, changed, marketSalesPerDay, action, reason, waits: ['avoid', 'hold', 'check_first'].includes(action)}
}

// Stock is an alternative first action, after honoring every funded cart.
function stockReview(ctx, current, plan, preferred, judged) {
  const spent = new Map()
  for (const row of plan.rows) for (const {item, quantity} of row.fromStock ?? [])
    spent.set(item, (spent.get(item) ?? 0) + quantity)
  const free = plan.remainingCopper - plan.trialReserveCopper
  const ceiling = Math.floor((plan.onHandCopper - (plan.repairCopper ?? 0)) / 2) - plan.worstCaseLossCopper
  const first = current.held.find(r => r.item === preferred?.item && r.bestHouse === preferred.bestHouse)
  let fallback
  for (const row of new Set([first, ...current.held])) {
    if (!row || !['post', 'test_batch'].includes(row.action) || ctx.reserve.has(row.item) || judged(row).waits) continue
    const {item, name, bestHouse: house, liquidity} = row
    const vendor = ctx.facts[item]?.sell, quote = row.houses[house]
    if (vendor == null || quote.depositCopper == null) continue
    const priceCopper = quote.unitPriceCopper
    const listed = ctx.own.all.byHouse[house][item]?.open ?? 0
    const available = row.availableUnits - (spent.get(item) ?? 0)
    let high = Math.min(available, (quote.missingDepth ? 1 : trialUnits(liquidity.salesPerDay)) - listed)
    if (!(high > 0)) continue
    const budget = liquidity.repeatDayUnits > 0 ? free : Math.min(free, ceiling)
    const fee = n => listingDeposit(current, item, house, vendor, n, quote.depositCopper)
    let low = 0
    while (low < high) {
      const n = Math.ceil((low + high) / 2)
      if (fee(n) <= budget) low = n
      else high = n - 1
    }
    const gain = n => priceCopper * n - Math.floor(priceCopper * n * quote.cutPercent / 100) - vendor * n
    const review = {item, name, house, priceCopper, stackQuantity: available, stackAboveVendorCopper: gain(available), listFirst: low}
    if (!low) {
      fallback ??= {...review, minimumDepositCopper: fee(1)}
      continue
    }
    return {...review, aboveVendorCopper: gain(low), depositAtRiskCopper: fee(low)}
  }
  return fallback
}

// Own units first, then the ranked crafts, then what is left of the shortlist. Flips have their own view and checks.
const boardOrder = {sell_now: 0, craft: 0, list_small: 1, hold: 2, check_first: 2, avoid: 3}
function sellBoard(ctx, {items, routes, held}, picks, judged, listed, review) {
  const rows = new Map()
  const add = row => { if (row && row.source !== 'flip' && !rows.has(row.item)) rows.set(row.item, row) }
  held.slice(0, BOARD_HELD).forEach(add)
  for (const pick of picks) add(listed.get(pick.item)?.row ?? routes.get(pick.item)?.find(r => r.bestHouse === pick.current.house && r.unitCostCopper === pick.cost.unitCostCopper))
  // A craft in the list of paying crafts keeps its house and quantity here.
  items.forEach(row => add(row.source === 'craft' && listed.get(row.item)?.row || row))
  held.forEach(add)
  const chosen = [...rows.values()].slice(0, 8).map(row => ({row, ...judged(row)}))
  const result = board(chosen.sort((a, b) => boardOrder[a.action] - boardOrder[b.action]).map(({row, stats, saved, dailyLows, changed, marketSalesPerDay, action, reason, waits}) => {
    const {item, bestHouse: house, liquidity} = row, quote = row.houses[house]
    const reviewed = row.source === 'own_stock' && review?.item === item && review.house === house && review.listFirst != null
    const units = reviewed ? review.listFirst : Math.min(row.availableUnits ?? Infinity, quote.missingDepth ? 1 : trialUnits(liquidity.salesPerDay))
    const craft = row.source === 'craft' && listed.get(item)
    const cells = boardRow({item, name: row.name, house, copper: quote.unitPriceCopper, stats, unitsOnSale: quote.totalUnits, marketSalesPerDay,
      salesPerDay: liquidity.salesPerDay, netCopper: row.profitPerUnitCopper ?? row.netPerUnitCopper,
      units: waits ? 0 : craft ? craft.make : row.source === 'craft' ? 0 : Math.floor(units),
      action: !waits && (reviewed && !units || row.source === 'craft' && !craft?.make) ? 'hold' : action,
      reasons: [craft && !craft.make && (craft.stop || craft.stock && 'sell_stock_first'), reason, liquidity.pace === 'region_best_case' && liquidity.pace, changed && 'official_change_' + changed, stats.volatile && 'volatile', weekdayPattern(saved, ctx.now / 1000), row.profitPerUnitCopper == null && 'cost_unknown',
        ctx.reserve.has(item) && row.source === 'own_stock' && 'keep_what_you_use', dailyLows && 'daily_lows']})
    return [...cells, row.source === 'craft' ? moneyText(row.unitCostCopper) : null]
  }))
  return {...result, columns: [...result.columns, 'cost']}
}

// Show a wider comparison than the five research picks.
export const MAKE_ROWS = 20
export const MAKE_RESERVED = 12
const makeColumns = ['item', 'name', 'profession', 'house', 'price', 'cost', 'netPerUnit', 'otherHouseNet', 'unitsPerDay', 'profitPerDay', 'otherHousePerDay', 'make', 'materialsPerCraft', 'note']
// What the stricter screens say about a craft that still pays today. Anything else keeps it off the list.
const makeNotes = {unproven_price: 'unproven_price', below_profit_floor: 'small_profit', holding_at_risk: 'price_falling', below_60d_baseline: 'below_60d_price', insufficient_history: 'short_history',
  three_loss_days: 'lost_money_some_days', under_five_positive_days: 'lost_money_some_days', low_level_slow: 'slow_seller',
  local_price_drop: 'price_falling', falling_region: 'price_falling', below_60d: 'below_60d_price', listing_median_down: 'price_falling', downward_break: 'price_falling'}
const WAITS = 10 // added to the order of a row to wait on
const steadier = (a, b) => a.order - b.order || b.profit - a.profit || b.unit - a.unit
const orderOf = ({row, judged, money}) => judged.waits || row.warnings.includes('unproven_price') ? WAITS : money?.evidence ? 0 : 1
function weighted({row: {liquidity: l}, money}) {
  const reliability = l.marketSalesCap && !l.sold && l.dropsPerDay > 0 ? Math.sqrt(l.marketSalesPerDay / removalSales(l.dropsPerDay, l.scans)) : 1
  return money?.profitPerDayCopper == null ? -Infinity : money.profitPerDayCopper * l.orderWeight * reliability
}
// Reserve room to explain valuable crafts that should wait.
const WAIT_ROWS = 3
function withWaits(rows) {
  const go = rows.filter(r => r.order < WAITS), waits = rows.filter(r => r.order >= WAITS)
  let kept = 0
  while (kept < WAIT_ROWS && waits[kept] && !(waits[kept].profit <= go[MAKE_RESERVED - 1 - kept]?.profit)) kept++
  return [...go.slice(0, MAKE_RESERVED - kept), ...waits.slice(0, kept), ...go.slice(MAKE_RESERVED - kept), ...waits.slice(kept)]
}
function makeRow(ctx, option, options, plan) {
  const {row, money, reject, judged} = option
  if (!row || !(row.profitPerUnitCopper > 0)) return null
  const {window} = judged
  const q = row.houses[row.bestHouse]
  const base = row.unitCostCopper - (row.stationPerUnitCopper ?? 0)
  const trial = window && q.expectedDepositLossCopper != null && outcomes(window, row.bestHouse, 1, base,
    q.salesPerDay > 0 ? lotTiming(1, q.salesPerDay, q.depositCopper).lostDeposits : Math.ceil(q.expectedDepositLossCopper))
  if (trial?.profitLow < 0) {
    if (!judged.changed && !ctx.outdated.has(row.item) && !row.warnings.some(w => unsafe.includes(w)) &&
        !row.sellInstead && row.expectedYield === 1 && row.liquidity.salesPerDay > 0) {
      const fixed = row.stationCostCopper ?? 0
      ctx.batch?.bet({item: row.item, profession: plan.profession, sellHouse: row.bestHouse, units: 1,
        spendCopper: base + fixed, ...outcomes(window, row.bestHouse, 1, base + fixed, trial.lostDeposits)})
    }
    return null
  }
  if (row.atRecentPrice?.profitPerUnitCopper <= 0) return null
  // Nobody counted sales, but it pays at today's price: worth one try, with no profit a day.
  const test = reject === 'no_turnover' && row.liquidity.salesPerDay == null && !row.warnings.some(w => w === 'vendor_pays_more' || (unsafe.includes(w) && w !== 'stale_scan'))
  if (!test && (!(money?.profitPerDayCopper > 0) || (reject && !makeNotes[reject]))) return null
  const {item, bestHouse: house, liquidity} = row, {pace, sold} = liquidity, daily = money.evidence?.turnoverPerDay ?? 0
  const other = options.filter(o => o.row.bestHouse !== house && o.row.profitPerUnitCopper != null)
    .sort((a, b) => b.row.profitPerUnitCopper - a.row.profitPerUnitCopper)[0]
  const passed = !test && other?.money?.profitPerDayCopper > money.profitPerDayCopper &&
    (other.judged.waits ? other.judged.reason : other.row.warnings.includes('unproven_price') ? 'unproven_price' : other.row.liquidity.pace !== 'steady' ? other.row.liquidity.pace : other.reject ?? 'less_certain')
  const unproven = row.warnings.includes('unproven_price')
  const limited = row.warnings.includes('unknown_depth')
  const needs = demand(ctx, row, daily, limited || test || unproven || reject === 'low_level_slow')
  const lines = row.reagents.map(r => round(r.quantity / row.recipe.crafts) + ' ' + (r.name ?? r.item) + ' @' + moneyText(r.unitCopper))
  const target = !limited && !judged.waits && !test && !unproven && !row.cooldown && !q.stale &&
    !row.warnings.some(w => unsafe.includes(w)) ? batchDemand(window, liquidity, q.warnings) : 0
  const gapWatch = window?.gap && !target
  const cap = liquidity.shareBasis === 'active_seller' || (repeatDemand(liquidity) && liquidity.marketSalesPerDay > 0)
    ? Math.max(0, Math.max(1, stockLimit(liquidity)) - needs.stock) : Infinity
  const make = judged.waits || unproven || gapWatch ? 0 : Math.min(needs.make, cap)
  return {row, window, target, ...needs, make, test, unproven, order: orderOf(option), unit: row.profitPerUnitCopper, profit: unproven || test ? 0 : weighted(option), cells: [item, row.name ? [...row.name].slice(0, 40).join('') : null, plan?.profession ?? null, house,
    moneyText(row.houses[house].unitPriceCopper), moneyText(row.unitCostCopper), moneyText(row.profitPerUnitCopper), other ? moneyText(other.row.profitPerUnitCopper) : null,
    test ? null : round(daily), moneyText(unproven ? null : money.profitPerDayCopper), other?.money?.profitPerDayCopper != null ? moneyText(other.money.profitPerDayCopper) : null,
    make,
    lines.slice(0, 5).join(', ') + (lines.length > 5 ? ', +' + (lines.length - 5) : ''),
    [...new Set([limited && 'unknown_depth', row.warnings.includes('house_unknown') && 'house_unknown', gapWatch && 'verify_gap', unproven && 'unproven_price', !test && makeNotes[reject], (pace !== 'steady' || (!reject && !judged.waits)) && pace, test && 'test_one',
      !make && needs.stock && (needs.ownStock ? 'hold, sell_stock_first' : 'hold, same_effect_in_stock'), needs.ownStock && 'held_' + (ctx.stock.get(item)?.availableUnits ?? 0) + '_listed_' + (ctx.own.all.byHouse[house][item]?.open ?? 0),
      liquidity.unassignedFailures && 'return_house_unknown',
      judged.waits && judged.action, judged.waits && judged.reason, sold && 'you_sold_' + liquidity.sold + '_in_7d', row.atRecentPrice && 'usual_price_' + moneyText(row.atRecentPrice.priceCopper),
      row.stations?.length && 'needs_' + row.stations.map(s => s.name).join('+'), row.cooldown && 'cooldown', passed && 'other_house_' + passed, plan?.exchange?.[ctx.zh ? 'zh' : 'en']])].filter(Boolean).join(', ')]}
}

const needScan = new Set(['no_turnover', 'no_sell_quote', 'stale_scan', 'missing_cost'])
function notListed(counts, tested, {zh, scanProblem, scanSteps = steps('auction_scan:faction')}) {
  const codes = Object.keys(counts).sort((a, b) => counts[b] - counts[a])
  if (!codes.length) return {}
  const scan = codes.some(code => needScan.has(code))
  const left = codes.map(code => [code, counts[code] - (code === 'no_turnover' ? tested : 0)]).filter(([, n]) => n > 0)
  return {...(left.length ? {notListed: Object.fromEntries(left)} : {}),
    why: codes.slice(0, 3).map(code => guidance.crafts[zh ? 'zh' : 'en'][code] ?? code.replaceAll('_', ' ')).join(' ') + (scan ? scanProblem ? ' ' + scanProblem : scanSteps : '')}
}

function report(ctx, current, graph, region, listingTrends, inspectCandidate, sources) {
  const {items, routes, inputs} = current
  const say = (en, zh) => ctx.zh ? zh : en
  const data = observations(ctx, researchIds(current, graph), region, listingTrends)
  const {trends} = data
  const reprice = (plan, mats) => {
    const {shoppingList: cart} = replacement(plan, ctx, inputs, mats, 1)
    return cart.totalCopper == null || cart.comparisonLimitReached || cart.items.some(r => r.stale) ? null : cart
  }
  const impact = marketImpacts(graph, {...data, reprice})
  const official = new Map(impact.risks.map(r => [r.item, r]))
  const spillovers = new Map(impact.opportunities.map(r => [r.item, r]))
  const stable = [], opportunities = [], risks = [], stakes = new Map(), spikes = new Map(), makes = [], losing = [], late = new Map(), missing = {}
  const start = isoDay(ctx.now - 6 * AUCTION_DAY)
  const name = item => ctx.itemName(item) ?? graph.names[item] ?? null
  const {marketEvents: recent} = priceEvents({items: [...new Set([...ctx.recipes.keys(), ...items.map(r => r.item), ...current.held.map(r => r.item)])], captured: ctx.eventRecipes ?? [], db: ctx.db,
    itemNames: {...ctx.eventNames, ...ctx.recipeNames}, cache: graph.cache, region, now: ctx.now, days: 5, limit: Infinity})
  const judged = row => judge(ctx, row, current.byHouse, recent, impact.outdated)
  for (const item of graph.relevant) {
    const held = ctx.holdings.get(item)
    const change = official.get(item)
    const trend = trends.get(item)
    const regional = regionSignal(trend, region)
    const outdated = impact.outdated.get(item)
    const expected = spillovers.get(item)
    // Evaluate each route with its own prices and history before comparing routes.
    const movement = house => {
      const history = data.local(item, house)
      const local = priceMove(change ? history : history.filter(r => r.day >= start), change?.as_of, house)
      const preferLocal = local && (!regional || trend.stale || local.as_of >= regional.as_of.slice(0, 10))
      const leading = preferLocal ? local : regional
      const falling = leading?.changePercent < 0
      const holdingRisk = held && (falling || change || regional?.reason === 'downward_break')
      return {history, local, preferLocal, leading, falling, holdingRisk}
    }
    const assess = row => {
      const signals = movement(row?.bestHouse ?? 'faction')
      const {holdingRisk, preferLocal, falling, leading} = signals
      const money = row && economics(ctx, row, trend)
      const reject = row ? exclusion(row, money, outdated) : 'no_sell_quote'
      const result = {row, ...signals, money, reject, judged: row && judged(row)}
      if (reject || holdingRisk) return {...result, reject:reject ?? 'holding_at_risk'}
      const screen = week(row, data, ctx.now)
      const cheaper = cheaperInput(row, trends, region)
      const opportunity = cheaper ?? (leading?.changePercent > 0 ? leading : expected)
      const adverse = (preferLocal && falling) || leading?.reason === 'downward_break'
      const blocked = adverse && screen.basis !== '7d'
      const spike = row.atRecentPrice?.profitPerUnitCopper <= 0 ? {reason: SPIKE, ...row.atRecentPrice, ...stamp(row)} : null
      return {...result, screen, cheaper, opportunity, spike, eligible:!blocked && !spike && (!screen.reject || !!opportunity),
        reject:spike?.reason ?? screen.reject ?? (blocked ? leading.reason : null)}
    }
    const options = routes.get(item)?.map(assess)
    const best = options?.sort((a,b) => Number(!!b.eligible) - Number(!!a.eligible) || orderOf(a) - orderOf(b) ||
      weighted(b) - weighted(a) ||
      compareCraft(a.row,b.row))[0] ?? assess()
    const {row, history, money, reject, screen, cheaper, opportunity, spike = null} = best
    if (ctx.recipes.has(item)) {
      const plans = ctx.recipes.get(item)
      // A wild price at one house must not hide a craft that pays at the other.
      const choices = (options ?? []).map(o => makeRow(ctx, o, options, plans.find(p => p.recipeId === o.row.recipe.id))).filter(Boolean)
      const made = choices[0]
      const code = reject === 'no_turnover' && row.liquidity.salesPerDay === 0 ? 'no_sales' : reject ?? 'other'
      if (!made || made.test) missing[code] = (missing[code] ?? 0) + 1
      if (made) makes.push(...choices)
      else if (reject === 'nonpositive_margin' && options.some(o => o.row.profitPerUnitCopper != null) && options.some(o => o.row.liquidity.sold > 0)) {
        const top = options.map(o => o.row).filter(r => r.profitPerUnitCopper != null).sort((a, b) => b.profitPerUnitCopper - a.profitPerUnitCopper)[0]
        const units = options.reduce((sum, o) => sum + (o.row.bestHouse === top.bestHouse ? o.row.liquidity.sold : 0), 0) || options[0].row.liquidity.sold
        // A placed object is spread over the few sales of a week. If a full batch pays, the recipe is not at fault.
        if (top.profitPerUnitCopper < 0 && !(top.breakEvenCrafts > 0)) losing.push({lost: -top.profitPerUnitCopper * units, cells: [item, row.name, top.bestHouse, moneyText(top.houses[top.bestHouse].unitPriceCopper),
          moneyText(top.unitCostCopper), moneyText(top.profitPerUnitCopper)]})
      }
    }
    // Keep faction holding signals separate from the chosen craft market.
    const holding = held && row?.bestHouse === 'neutral' ? movement('faction') : best
    const {local, preferLocal, leading, falling, holdingRisk} = best.eligible ? best : holding
    const conflict = local && regional && local.changePercent * regional.changePercent < 0
    const winner = conflict ? preferLocal
      ? say('Recent local prices outweigh the regional baseline.', '本地近期价格优先于区域基准。')
      : say('Regional data is newer than local prices.', '区域数据更新，优先于本地旧价。') : ''
    const exposure = held && {...held, valueAtStakeCopper: holding.local ? Math.abs(holding.local.changeCopper) * held.quantity : null,
      ...(!held.as_of ? {why:'Undated holding capture.'} : {})}
    if (exposure?.valueAtStakeCopper > 0) stakes.set(item, {valueAtStakeCopper: exposure.valueAtStakeCopper,
      basis:'held_units_price_move', src: held.src + ' + ' + holding.local.src, as_of: holding.local.as_of})
    const signals = []
    const add = signal => {
      if (!signal || signals.some(s => s.reason === signal.reason)) return
      const {item, name, ...detail} = signal
      signals.push(detail)
    }
    add(spike)
    add(local)
    add(regional)
    add(change)
    add(outdated)
    const stale = row?.warnings.includes('stale_scan')
    if (stale && !screen && !held) {
      const input = row.reagents.find(r => r.stale)
      add({reason:'stale_scan', ...(input ? {input: input.item} : {}), ...stamp(input ?? row)})
    }
    if (row && !money.evidence) add({reason:'thin_turnover', ...stamp(row.liquidity)})
    if (screen) {
      add(cheaper)
      add(expected)
    }
    if (best.eligible) {
      const {waits} = best.judged, {pace} = row.liquidity
      const verdict = [winner, graph.marketUnavailable ? say('Official notes unavailable. Verify the recipe before buying.',
        '暂时无法获取官方改动，购买材料前请核对配方。') : stale ? say('Recheck before crafting.', '制作前先复核价格。') :
        waits ? say('Wait. makeList says why.', '先别做，原因见制作清单。') : say('Comparison only.', '仅供比较。'),
        row.sellInstead && say(`Selling ${row.sellInstead.map(name).join(', ')} as it is may earn more.`, `直接卖${row.sellInstead.map(name).join('、')}可能赚得更多。`),
        row.stations?.some(s => s.usedUp) && say(`Needs ${row.stations.map(s => s.name).join(' + ')}, used up per batch. Make at least ${row.breakEvenCrafts} at once.`, `需要${row.stations.map(s => s.name).join('＋')}，每批消耗一个，一次至少做 ${row.breakEvenCrafts} 次。`),
        row.atRecentPrice && say('Most of the profit is gone at the recent price.', '按近期价格算，利润所剩不多。')].filter(Boolean).join(ctx.zh ? '' : ' ')
      const pick = {kind:'craft', item, name:name(item), profession:graph.products.get(item)?.profession,
        ...money, ...(row.atRecentPrice ? {atRecentPrice: row.atRecentPrice} : {}), signals, verdict, ...(pace === 'steady' ? {} : {pace}), ...(graph.marketUnavailable || waits ? {recommendBuy:false} : {})}
      const entry = !reject ? {...pick, ...screen} : {...pick, reason:opportunity.reason, ...stamp(opportunity)}
      ;(reject ? opportunities : stable).push(entry)
      late.set(entry, {order: orderOf(best), profit: weighted(best)})
    }
    if (ctx.recipes.has(item)) inspectCandidate?.({item, name:name(item), reason:reject ?? null,
      profitPerDayCopper:money?.profitPerDayCopper ?? null, localDays:history.filter(r => r.day >= start).length,
      ...(row ? stamp(row) : {src:graph.products.get(item)?.recipeSource, as_of:graph.products.get(item)?.as_of})})
    if (best.eligible || ctx.excluded.has(item)) continue

    // Date a holding by its own faction quote.
    const quote = held && current.price(item, 'faction')
    const move = preferLocal ? local : null
    const rescan = held && (quote?.kind !== 'lowest' || (quote.missingDepth ? quote.stale : !(quote.ageSeconds <= HAND_SCAN_SECONDS)) ||
      (move && move.as_of !== quote.seen?.slice(0,10)))
    const staleHolding = rescan && quote?.seen && (move?.changePercent || holdingRisk || row) ?
      {reason:'stale_scan',src:quote.source,as_of:quote.seen} : null
    add(staleHolding)
    const priority = (move?.changePercent ? staleHolding : null) ?? outdated ?? (held && move?.changePercent ? move : null) ?? spike ??
      (regional?.reason === 'downward_break' ? regional : null) ?? change ??
      signals.find(s => s.reason === 'stale_scan' || s.reason === 'thin_turnover') ?? (falling ? leading : null)
    if (!priority || (!row && !held && !graph.consumers.has(item) && !graph.products.has(item))) continue
    const verdict = held ? holdingVerdict(ctx, item, move, winner, rescan) :
      outdated ? say('Reopen the profession to verify the recipe.', '重新打开专业窗口，核对配方。') + steps('recipes') :
      spike ? say('Do not craft for this price. It loses money at the recent one.', '先别做。按近期价格算会亏。') :
      preferLocal && falling ? say('Wait. Recent local prices outweigh the broader baseline.', '暂缓制作，优先参考近期本地价格。') :
      say('Verify prices and demand before crafting.', '制作前先核实价格和需求。')
    risks.push({kind:held ? 'holding' : row ? 'craft' : 'input', item, name:name(item),
      reason:priority.reason, ...stamp(priority), signals, verdict, ...(exposure ? {exposure} : {})})
    if (spike) spikes.set(risks.at(-1), money.profitPerDayCopper)
  }
  const impactChains = impact.impactChains.map(chain => {
    const affected = [chain.item, ...(chain.inputs ?? []).map(r => r.item), chain.bonus?.item]
    const stake = affected.map(id => stakes.get(id)).filter(Boolean).sort((a,b) => b.valueAtStakeCopper - a.valueAtStakeCopper)[0]
      ?? (chain.cost && {valueAtStakeCopper: Math.abs(chain.cost.newCopper - chain.cost.oldCopper),
        basis:'one_craft_cost_change', ...stamp(chain.cost)})
    return stake ? {...chain, stake} : chain
  }).sort((a,b) => stakeOf(b) - stakeOf(a)).slice(0,5)
  // A high profit on something hardly anyone buys never comes before what sells.
  const bySales = (a, b) => late.get(a).order - late.get(b).order || late.get(b).profit - late.get(a).profit || byProfit(a, b)
  const topStable = stable.sort(bySales).slice(0,5)
  const topOpportunities = opportunities.sort(bySales).slice(0,5)
  // The spikes a player would be most tempted by keep up to two of the five places.
  const tempting = new Set([...spikes].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([risk]) => risk))
  const topRisks = risks.sort((a,b) => Number(tempting.has(b)) - Number(tempting.has(a)) ||
    exposureOf(b) - exposureOf(a) ||
    Number(b.kind === 'holding') - Number(a.kind === 'holding') || Number(official.has(b.item)) - Number(official.has(a.item))).slice(0,5)
  const researchHints = []
  const seen = new Set()
  const targets = [topStable, topOpportunities, topRisks, impactChains]
  for (const r of Array.from({length:5}, (_,i) => targets.map(t => t[i])).flat().filter(Boolean)) {
    if (!r.name || seen.has(r.item)) continue
    seen.add(r.item)
    const label = r.name.slice(0,70)
    const hotfix = official.has(r.item)
    researchHints.push(ctx.zh ? 'NGA 无限 ' + label + (hotfix ? ' 热修 价格' : ' 拍卖行 利润') :
      'WoW Forever ' + (region === 'CN' ? 'NGA ' : '') + label + (hotfix ? ' hotfix prices' : ' auction profit'))
    if (researchHints.length === 5) break
  }
  const checked = items.map(row => {
    if (impact.outdated.has(row.item) && row.source === 'craft') return {...row, action: 'verify',
      reason: 'Reopen the profession to verify changed reagents.' + steps('recipes'), warnings: [...row.warnings, 'recipe_changed']}
    if (row.action === 'post' || row.action === 'test_batch') {
      return {...row, action: 'compare', reason: say('Comparison only.', '仅供比较。')}
    }
    return row
  })
  const as_of = [...items, ...impactChains, ...trends.values()].map(row => row.as_of).filter(Boolean).sort().at(-1) ?? null
  const eventItems = [...checked, ...topStable, ...topOpportunities, ...topRisks].flatMap(row =>
    [row.item, ...(row.reagents ?? []).map(r => r.item)])
  const {marketEvents, eventsTruncated} = priceEvents({items: eventItems, captured: ctx.eventRecipes ?? [], db: ctx.db,
    itemNames: {...ctx.eventNames, ...ctx.recipeNames}, cache: graph.cache, region, now: ctx.now, days: 30, limit: 5})
  // Put a batch that can pay for the shared station at the low first.
  const floorGain = m => m.target ? (m.window.low * (1 - saleCutPercent[m.row.bestHouse] / 100) -
    m.row.unitCostCopper) * m.target - lotTiming(m.target, m.row.houses[m.row.bestHouse].salesPerDay, m.row.houses[m.row.bestHouse].depositCopper).lostDeposits : 0
  makes.sort((a, b) => floorGain(b) - floorGain(a) || steadier(a, b) || a.cells[0] - b.cells[0])
  const plan = capitalPlan(ctx, current, makes, (recipe, mats, crafts, stock, row) =>
    replacement(recipe, row.stations?.length ? ctx : {...ctx, makers: current.boughtMakers}, inputs, mats, crafts, stock))
  // Claim an item or its substitutes only when a complete, affordable batch has cleared every check.
  const selected = new Map()
  for (const m of makes) if (m.accepted || !selected.has(m.row.item)) selected.set(m.row.item, m)
  const compared = [...selected.values()]
  const groups = effectGroups(ctx, routes, compared)
  const covered = compared.find(m => m.stock && !m.make && !m.stop && m.order < WAITS)
  const held = current.held.find(r => r.action === 'post' && !ctx.reserve.has(r.item))
  const next = covered ? (covered.ownStock ? covered.row : null) : held
  plan.next = ctx.emptyReason || (plan.onHandCopper == null ? plan.reason + ctx.balanceStep
    : ctx.news?.marketUnavailable ? say('Reopen the profession to verify the recipe before buying.', '购买前重新打开专业窗口核对配方。') + steps('recipes')
    : covered ? say('Stock covers estimated demand. Sell or reprice it first.', '现有库存已够卖，先出售或调整挂价。')
    : held ? say('Sell existing stock next.', '接下来先卖现有库存。')
    : plan.onHandCopper <= (plan.repairCopper ?? 0) ? say('No gold is free after repairs. Wait before buying.', '预留修理费后没有可用金币。先别买材料。')
    : missing.no_turnover ? say('Run a second full scan on another day to measure changes in supply.', '隔天再完整扫描一次，比较在售数量。') + ctx.scanSteps
    : plan.goldLimited ? say('Keep the remaining gold for costs. Skip further purchases.', '留足金币支付费用，先别再买。')
    : missing.stale_scan || missing.no_sell_quote || missing.missing_cost
      ? say('Run a full auction scan for the missing or stale prices.', '在拍卖行完整扫描，补齐或更新报价。') + ctx.scanSteps
    : say('No further batch clears the checks. Compare flips with the remaining gold.', '没有更多值得做的批次。用剩余金币查看倒卖机会。'))
  if (plan.onHandCopper != null && !ctx.news?.marketUnavailable) {
    const review = stockReview(ctx, current, plan, next, judged)
    if (review) {
      plan.stockReview = review
      if (!review.listFirst) plan.next = say('Keep your gold. The listing deposit exceeds the free budget.', '可用金币不够付押金，暂时别挂。')
      else if (!next || next.item !== review.item) plan.next = say('Sell existing stock next.', '接下来先卖现有库存。')
    } else if (next) plan.stockReview =
      {item: next.item, name: next.name, house: next.bestHouse, priceCopper: next.houses[next.bestHouse].unitPriceCopper}
  }
  if (plan.rows.length) plan.rangeBasis = say('If sold at the quoted price, down to the recent price with one more expiry. Check the Auctions tab and mailbox for missing sales.',
    '上限按挂价售出，下限按近期参考价售出并多流拍一次。销量未知时，请查看拍卖行的拍卖标签和邮箱。')
  const unknown = ctx.own.results.filter(r => r.possibleHouses?.length > 1 && r.status !== 'sold').reduce((sum, r) => sum + (r.quantity ?? 0), 0)
  const advice = {language: ctx.zh ? 'zh' : 'en', capitalPlan: plan, ...(groups.length ? {effectGroups: groups, effectSource} : {}),
    ...(unknown ? {unknownReturns: {units: unknown, why: say('Sell-through splits returns across possible houses. Larger batches deduct them in full at each possible house.', '售出率按可能的拍卖行均分退货。扩大批量时，每个可能的拍卖行都扣除全部退货。')}} : {})}
  for (const m of compared) {
    m.cells[11] = Math.floor(m.make)
    if (m.stop) m.cells[13] += ', hold, ' + m.stop
    if (!m.make && m.order < WAITS) m.order += WAITS
  }
  const listed = withWaits(compared.sort(steadier))
  for (const pick of [...topStable, ...topOpportunities]) {
    const m = listed.find(m => m.row.item === pick.item)
    if (!m?.accepted || m.row.bestHouse !== pick.current.house || m.row.unitCostCopper !== pick.cost.unitCostCopper) {
      pick.recommendBuy = false
      if (m?.stock && !m.make) pick.verdict = say('Sell stock first.', '先卖库存。')
    }
  }
  const productless = ctx.plans.filter(plan => !positive(plan.product.item)).length
  if (productless) missing.no_product = productless
  const makeList = {columns: makeColumns, rows: listed.slice(0, MAKE_ROWS).map(m => m.cells), total: listed.length, hint: say('Comparison only. Purchases follow capitalPlan.', '仅供比较。购买和制作以 capitalPlan 为准。'), ...notListed(missing, listed.filter(m => m.test).length, ctx),
    ...(losing.length ? {soldAtALoss: {columns: ['item', 'name', 'bestHouse', 'price', 'cost', 'netPerUnit'],
      rows: losing.sort((a, b) => b.lost - a.lost).slice(0, 5).map(r => r.cells), hint: 'The player sold these this week, but buying the materials costs more than they bring in. Say so.'}} : {})}
  if (ctx.scoped) return {src: 'ForeverLink/saved sell estimates', as_of, priceSources: sources, planRates: current.planRates, ...advice, makeList, marketEvents: [],
    ...(!as_of ? {why: 'No dated market observations.'} : {}), stable: [], opportunities: [], risks: [], impactChains: [], researchHints: [], items: []}
  return {src: 'ForeverLink/saved sell estimates', as_of, priceSources: sources, planRates: current.planRates, ...advice, makeList,
    board: sellBoard(ctx, current, [...topStable, ...topOpportunities], judged, new Map(listed.map(m => [m.cells[0], m])), plan.stockReview), marketEvents, ...(eventsTruncated ? {eventsTruncated} : {}), ...(!as_of ? {why: 'No dated market observations.'} : {}),
    guidance: say('Other sections are comparisons. Check listings before buying.', '其他栏目仅供比较。购买前核对在售价格。'),
    basis: say('Net after fees. Recheck scans over 12h old.', '已扣费用。扫描超过12小时请复核。'),
    turnover: say('Your weekly sales first. Removals include cancellations.', '优先用你本周的成交记录。下架量包含撤拍。'),
    ...(region !== 'CN' && (trends.size || data.archive.size) ? {credit: REFERENCE_CREDIT, link: REFERENCE_LINK,
        regionScope: referenceScope(ctx.reference.region), regionAsOf: ctx.reference.updatedAt} : {}),
    ...([...checked, ...topStable, ...topOpportunities].some(r => (r.stations ?? r.cost?.stations)?.some(s => s.usedUp)) ? {stationNote: ctx.stationNote} : {}),
    stable:topStable, opportunities:topOpportunities, risks:topRisks, changesBasis: graph.changesBasis,
    impactChains, researchHints, items:checked}
}
