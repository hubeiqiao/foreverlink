// Shared auction arithmetic: what an own listing costs per unit, how much of a market one player can expect,
// and how far a daily price series has moved. Pure functions over observed numbers, prices in copper.

import {saleCutPercent} from './auction-deposits.mjs'

const DAY = 86_400
// Hand scans need a recheck after twelve hours, even if the low was read again.
export const HAND_SCAN_SECONDS = 12 * 3600
export const DELIVERY_DELAY = 3600
const BURST_SECONDS = 5 * 60

// Keep the inbox read (at) and letter date intact. Only an actual delivery
// estimate supports subtracting the usual hour, never a legacy mailbox read.
export function outcomeAt(r) {
  if (r.status !== 'sold') return r.deliveredAt ?? r.at
  return r.saleAt ?? r.seenAt ?? (r.deliveredAt > DELIVERY_DELAY ? Math.min(r.deliveredAt, r.at) - DELIVERY_DELAY : r.at)
}
const positive = n => Number.isFinite(n) && n > 0
export const round2 = n => Math.round(n * 100) / 100
export const dayOf = seconds => Math.floor(seconds / DAY)

// Own listings. The client has reported buyoutAmount both per unit and for the whole auction, so each stack is
// read against evidence. Newer addons store a decided stack as its total with the real unit price, and leave unitBuyout
// out when undecided. unitBuyout times quantity equals buyout in the old form too, so it proves nothing. A post counts for one auction's life plus slack.
const POST_WINDOW = 3 * DAY
const QUOTE_MAX_DAYS = 14
const CLEARER_BY = Math.log(1.2) // the better reading must be at least 20% nearer than the other
const FURTHEST = Math.log(10) // a listing over ten times away from the quote identifies neither reading

// posts are the account log rows [at, unitPrice, units]. quote is a dated {copper, ageDays} from the same house.
export function listingUnitPrice({quantity, buyout, unitBuyout}, {posts = [], quote = null, at} = {}) {
  if (!(quantity > 0)) return {unitCopper: null, basis: 'unknown'}
  // Rows without a stored buyout come from an older addon, which kept only the client's unit price.
  if (buyout == null) return positive(unitBuyout) ? {unitCopper: unitBuyout, basis: 'addon_unit_price'} : {unitCopper: null, basis: 'no_buyout'}
  if (!positive(buyout)) return {unitCopper: null, basis: 'no_buyout'}
  if (quantity === 1) return {unitCopper: buyout, basis: 'single_unit'}
  const perUnit = {unitCopper: buyout, buyoutIs: 'per_unit'}, total = {unitCopper: round2(buyout / quantity), buyoutIs: 'total'}
  const recent = posts.filter(([t]) => !(at > 0) || (t <= at + 60 && t >= at - POST_WINDOW))
  const postedPerUnit = recent.some(([, price]) => price === buyout)
  const postedTotal = recent.some(([, price]) => price * quantity === buyout)
  if (postedPerUnit !== postedTotal) return {...(postedPerUnit ? perUnit : total), basis: 'own_posting'}
  if (positive(quote?.copper) && quote.ageDays <= QUOTE_MAX_DAYS) {
    const [near, far] = [perUnit, total].map(r => ({r, gap: Math.abs(Math.log(r.unitCopper / quote.copper))}))
      .sort((a, b) => a.gap - b.gap)
    if (near.gap <= FURTHEST && far.gap - near.gap >= CLEARER_BY) return {...near.r, basis: 'house_quote'}
  }
  return {unitCopper: null, basis: 'unknown'}
}

// The sale mail names no house, but its fee does: 5% at the faction house, 15% at the neutral one.
function houseByCut({status, gross, cut}) {
  if (status !== 'sold' || !(gross >= 100) || !(cut > 0)) return null
  return Object.keys(saleCutPercent).find(house => Math.abs(cut / gross * 100 - saleCutPercent[house]) < 2) ?? null
}

// Mail carries no listing ID. Match each own sighting at most once. A historical lot and the
// Auctions tab can describe the same stack, so use the tab as the newer sighting for that house.
export function attributeResults(mails, houses, lots = [], postings = {}) {
  const records = mails.map(r => {
    const house = houseByCut(r)
    return house && house !== r.house ? {...r, house, houseBasis: 'sale_cut'} : r
  })
  const seen = Object.entries(houses ?? {}).flatMap(([house, {at, items}]) => (items ?? []).map(row => ({...row, house, at})))
  for (const lot of lots) {
    if (!['faction', 'neutral'].includes(lot.house)) continue
    const at = lot.lastSeenAt ?? lot.at
    if (!seen.some(row => row.house === lot.house && row.item === lot.item && row.quantity === lot.quantity && row.at === at))
      seen.push({...lot, at})
  }
  const posted = new Map()
  for (const row of [...seen, ...records]) {
    if (!['faction', 'neutral'].includes(row.house)) continue
    if (!posted.has(row.item)) posted.set(row.item, new Set())
    posted.get(row.item).add(row.house)
  }
  const attributed = new Map()
  for (const r of [...records].sort((a, b) => outcomeAt(a) - outcomeAt(b))) {
    const when = outcomeAt(r)
    const known = ['faction', 'neutral'].includes(r.house)
    let matches = seen.filter(lot => (!known || r.house === lot.house) && r.item && lot.item === r.item &&
      lot.quantity === r.quantity && lot.at <= when && lot.at >= when - POST_WINDOW &&
      (!r.seenListedAt || r.seenListedAt === lot.at) && (!positive(r.gross) ||
        [lot.buyout, lot.buyout * lot.quantity, lot.unitBuyout * lot.quantity].includes(r.gross)))
    // A post log has no house. Only a matching own sighting can place a uniquely priced post.
    if (!known && !r.gross && matches.length > 1) {
      const posts = (postings[r.item] ?? []).filter(([at, , quantity]) => quantity === r.quantity && at <= when && at >= when - POST_WINDOW)
      if (posts.length === 1) {
        const [[at, price]] = posts
        const priced = matches.filter(lot => lot.at >= at && (lot.unitBuyout === price ||
          lot.buyout === price || lot.buyout === price * lot.quantity))
        if (priced.length) matches = priced
      }
    }
    const choices = [...new Set(matches.map(lot => lot.house))]
    if (choices.length === 1) {
      seen.splice(seen.indexOf(matches[0]), 1)
      attributed.set(r, {...r, house: choices[0], seenListedAt: matches[0].at, ...(!known && {houseBasis: 'own_listing'})})
    } else if (!known) {
      const possibleHouses = choices.length ? choices : [...posted.get(r.item) ?? ['faction', 'neutral']]
      attributed.set(r, {...r, house: 'house-unknown', possibleHouses})
    }
  }
  return records.map(r => attributed.get(r) ?? r)
}

// Listings stay as last seen until the player opens the Auctions tab again. A later sale, expiry or cancellation from the
// mailbox ends one of them. A later mailbox read must not retire a relist.
export function openListings(houses, results = []) {
  const open = Object.fromEntries(Object.entries(houses ?? {}).map(([house, read]) => [house, {...read, items: [...read.items ?? []]}]))
  for (const r of results) {
    if (r.possibleHouses || !['sold', 'expired', 'cancelled'].includes(r.status) || r.item == null || !(r.quantity > 0)) continue
    const ends = ({buyout, unitBuyout, quantity}) => quantity === r.quantity && (r.status !== 'sold' || !positive(r.gross) || !(buyout > 0 || unitBuyout > 0) ||
      [buyout, buyout * quantity, unitBuyout * quantity].includes(r.gross))
    const found = Object.entries(open).filter(([house, {at}]) => (r.house === house || !['faction', 'neutral'].includes(r.house)) &&
      outcomeAt(r) > at && !(r.seenListedAt < at)).map(([, {items}]) => ({items, i: items.findIndex(row => row.item === r.item && ends(row))}))
      .filter(({i}) => i >= 0)
    if (found.length === 1) found[0].items.splice(found[0].i, 1)
  }
  return open
}

// Expected sales for one player. Starting values, not measured: tune them against own sale records.
export const CANCELLED_SHARE = 0.5 // of the units leaving a house, counted as cancelled or expired rather than sold
export const UNCOUNTED_DAILY_CAP = 3 // region-wide reference only
export const THIN_UNITS = 5
export const FLOODED_DAYS = 14
const FULL_SCANS = 4 // comparisons between scans count fully from this many scans

// Units a day that left the house and count as sold, before any region cap. Few scans count for less.
export const removalSales = (dropsPerDay, scans = FULL_SCANS) =>
  dropsPerDay == null ? null : dropsPerDay * (1 - CANCELLED_SHARE) * Math.min(1, Math.max(0, scans - 1) / (FULL_SCANS - 1))

// One prior for scans and public snapshots. Count price levels as a lower bound on competing offers.
export function expectedSales({own = null, dropsPerDay = null, dropsBasis = 'market_drops', scans = FULL_SCANS,
  units = null, listings = null, priceLevels = null, regionPerDay = null, regionCap = regionPerDay}) {
  const resolved = own ? own.sold + (own.expired ?? 0) + (own.cancelled ?? 0) + (own.unassignedFailures ?? 0) : 0
  const removed = removalSales(dropsPerDay, scans)
  // Cancelled listings leave too, so the guess above can exceed the sales of the whole region. One house cannot. A region rate of zero is a gap.
  const capped = regionCap > 0 && removed > regionCap
  const marketSalesPerDay = capped ? regionCap : removed
  const market = marketSalesPerDay == null ? {} : {marketSalesPerDay: round2(marketSalesPerDay), ...(capped ? {marketSalesCap: 'region_reference'} : {})}
  const depth = units > 0 ? units : Infinity
  const share = 1 / (1 + (listings ?? priceLevels ?? 0))
  // Saturate at observed depth. Extra rotations widen the cancellation scenario, never reverse demand.
  const rotations = dropsPerDay / depth
  const rotation = Math.min(1, rotations)
  const demonstrated = own?.days > 0 ? own.sold / Math.max(1, own.days) : 0
  const prior = removed == null ? null : Math.min((regionCap < demonstrated ? removed : marketSalesPerDay) * share,
    Math.sqrt(depth) / 2, Math.min(removed, depth / 2) * share / (1 + rotation ** 2))
  const ceiling = regionCap > 0 ? Math.max(regionCap, demonstrated) : Infinity
  const bounded = x => Math.min(ceiling, x > 0 && x < 0.01 ? Number(x.toPrecision(2)) : round2(x))
  if (resolved) {
    const {sales = own.sold, exposure = own.days, receipts = sales} = own
    // Shrink short histories toward a quiet listing. Count receipts, not units, for confidence.
    const days = Math.max(1, exposure ?? 1) + 2 / (1 + receipts)
    const rate = Math.min(sales + Math.min(prior ?? 0, sales / 2), 2 + 2 * (own.repeat ?? Infinity)) / days
    const spread = rate / Math.sqrt(1 + receipts)
    return {salesPerDay: bounded(rate), salesBasis: 'own_sales', ...market,
      dailyRange: [bounded(rate - spread), bounded(rate + spread)]}
  }
  if (prior != null) {
    const spread = 1 + rotations ** 2 + 1 / Math.sqrt(Math.max(1, scans))
    return {salesPerDay: bounded(prior), salesBasis: dropsBasis, ...market,
      dailyRange: [bounded(prior / spread), bounded(prior * (1 + Math.log1p(spread)))],
      sharePercent: round2(share * 100), shareBasis: listings == null ? 'price_levels' : 'listings'}
  }
  if (regionPerDay != null) return {salesPerDay: Math.min(UNCOUNTED_DAILY_CAP, regionPerDay), salesBasis: 'region_reference'}
  return {salesPerDay: null, salesBasis: 'none'}
}

// Labels describe the quote. They never gate or rank a craft.
export const MIN_SALES_PER_DAY = 5 // minimum market turnover for flips
export const MAX_SUPPLY_DAYS = 3
export function salesPace(rates, units) {
  if (rates.salesPerDay == null || rates.salesBasis === 'region_reference') return {pace: 'uncounted', orderWeight: 1}
  const flow = Math.max(rates.marketSalesPerDay ?? 0, rates.salesPerDay)
  const orderWeight = flow ? flow / (flow + (units ?? 0) / MAX_SUPPLY_DAYS) : 0
  return {orderWeight, pace: !flow ? 'slow_market' : units > MAX_SUPPLY_DAYS * flow ? 'heavy_supply' :
    rates.marketSalesCap && !rates.sold ? 'region_best_case' : 'steady'}
}

// Mail covers at least a day. The last sighting can lengthen that interval but cannot date the post.
export function ownOutcomes(own, house, item, now, price) {
  const start = dayOf(now) - 6
  const events = (own?.results ?? []).filter(r => r.item === item && (r.house === house || r.status !== 'sold' && r.possibleHouses?.includes(house))
    && dayOf(outcomeAt(r)) >= start && r.quantity > 0 && ['sold', 'expired', 'cancelled'].includes(r.status))
  if (!events.length) return null
  const sales = []
  const week = {sold: 0, expired: 0, cancelled: 0, sales: 0, receipts: 0, cohort: 0, netReturns: 0}
  const sections = own.live?.characters?.[own.id]?.sections
  const tab = sections?.auctions?.data?.houses?.[house]
  let first = now - DAY, latest = 0
  if (tab?.items?.some(row => row.item === item)) first = Math.min(first, tab.at)
  for (const lot of sections?.auctionPending?.data?.lots ?? [])
    if (lot.house === house && lot.item === item && lot.at >= start * DAY - POST_WINDOW) first = Math.min(first, lot.at)
  for (const r of events) {
    const time = Math.min(now, outcomeAt(r)), age = (now - time) / DAY
    const weight = 2 ** (-age / 5), recent = 2 ** (-age / 2)
    if (r.house === house) {
      week[r.status] += r.quantity
      first = Math.min(first, time - DAY / 2, r.seenListedAt || time)
    } else {
      // Split for sell-through accounting, but size each possible house for the full downside.
      week.unassignedFailures = (week.unassignedFailures ?? 0) + r.quantity / r.possibleHouses.length
      week.unassignedUnits = (week.unassignedUnits ?? 0) + r.quantity
    }
    if (r.status !== 'sold') {
      const failed = r.quantity / (r.possibleHouses?.length ?? 1)
      week.cohort = Math.max(week.cohort, weight * failed)
      week.netReturns += recent * failed
      continue
    }
    const each = r.gross / r.quantity
    const credit = r.quantity * (price && each > 0 ? Math.min(1, (each / price) ** 2) : 1)
    sales.push({time, units: weight * credit, undated: (r.basis === 'seen_sold' || r.seenAt != null) && r.saleAt == null})
    week.netReturns -= recent * credit
    if (each > 0 && time > latest) {
      latest = time
      week.lastSaleCopper = Math.floor(each)
    }
    const posts = own.postings?.[item]?.filter(([at, unit, units]) => at >= (r.seenListedAt ?? time) - POST_WINDOW &&
      at <= (r.seenListedAt ?? time) && units >= r.quantity && unit === each)
    if (posts?.length === 1 && !own.results.some(x => x.item === item && x.house !== house && x.gross / x.quantity === each))
      first = Math.min(first, posts[0][0])
  }
  // A burst is one observation even across midnight. Distinct undated tab lots
  // support diminishing confidence (sqrt of the count), never extra sale days.
  // Count each unit in revenue, but discount repeat demand within that visit.
  const daily = new Map()
  let largest = 0, dated = 0
  sales.sort((a, b) => a.time - b.time)
  for (let i = 0; i < sales.length;) {
    const {time} = sales[i]
    let units = 0, known = 0, unknown = 0, biggest = 0, saleDay
    while (i < sales.length && sales[i].time - time <= BURST_SECONDS) {
      const sale = sales[i++]
      units += sale.units
      if (sale.undated) unknown++
      else {
        saleDay ??= dayOf(sale.time)
        known += sale.units
      }
      biggest = Math.max(biggest, sale.units)
    }
    const confidence = Math.sqrt(Math.max(1, unknown))
    week.receipts += confidence * 2 ** ((time - now) / DAY / 5)
    week.sales += units
    largest = Math.max(largest, known, biggest, units / confidence)
    if (known) {
      dated += known
      daily.set(saleDay, (daily.get(saleDay) ?? 0) + known)
    }
  }
  week.repeat = week.sales - largest
  week.repeatDayUnits = daily.size > 1 ? dated - Math.max(...daily.values()) : 0
  week.days = Math.min(7, (now - first) / DAY)
  week.exposure = (1 - 2 ** (-week.days / 5)) * 5 / Math.LN2
  return week
}

// netReturns is a recency-weighted balance with price-adjusted sale credits.
// Subtracting it here would charge the same failures twice.
export function netSoldUnits({sold = 0, expired = 0, cancelled = 0, unassignedFailures = 0, unassignedUnits = unassignedFailures}) {
  return sold - expired - cancelled - unassignedUnits
}

// Units that left between daily observations [day, low, reference, units] in the last week.
export function dailyDrops(rows = [], now) {
  const today = dayOf(now)
  const units = rows.filter(([day, , , n]) => day >= today - 6 && day <= today && Number.isFinite(n) && n >= 0).sort((a, b) => a[0] - b[0])
  if (units.length < 2) return null
  const removed = units.slice(1).reduce((sum, row, i) => sum + Math.max(0, units[i][3] - row[3]), 0)
  return {dropsPerDay: removed / (units.at(-1)[0] - units[0][0]), scans: units.length, as_of: units.at(-1)[0]}
}

// The last seven days of one house's price, for the board and the flip checks. days are ascending [utcDay, price, units].
export const VOLATILE_AT = 0.25 // standard deviation of the daily prices over their mean
export const TREND_MOVE = 0.05 // smaller changes against the week count as flat
const MEDIAN_DAYS = 3 // fewer earlier days give no median
const VOLATILITY_DAYS = 4
const BARS = '▁▂▃▄▅▆▇█'
export const median = values => {
  const sorted = [...values].sort((a, b) => a - b), n = sorted.length
  return n ? (sorted[n >> 1] + sorted[(n - 1) >> 1]) / 2 : null
}

export function weekHistory(days, {price = null, units = null, observedDay, now}) {
  const today = dayOf(now)
  const prices = new Map(days.filter(([d, p]) => d >= today - 7 && d <= today && positive(p)).map(row => [row[0], row]))
  if (positive(price) && observedDay <= today) prices.set(observedDay, [observedDay, price, units])
  const earlier = [...prices.values()].filter(([d]) => d < (observedDay ?? today))
  const medianCopper = earlier.length >= MEDIAN_DAYS ? median(earlier.map(row => row[1])) : null
  const supply = earlier.map(row => row[2]).filter(Number.isFinite)
  const medianUnits = supply.length >= MEDIAN_DAYS ? median(supply) : null
  return {today, prices, earlier, medianCopper, medianUnits}
}

export function weekStats(days, options) {
  const {price = null, units = null} = options
  const {today, prices, earlier, medianCopper, medianUnits} = weekHistory(days, options)
  const shown = Array.from({length: 7}, (_, i) => prices.get(today - 6 + i)?.[1])
  const seen = shown.filter(positive), low = Math.min(...seen), high = Math.max(...seen)
  const spark = shown.map(p => !positive(p) ? '·' : high === low ? BARS[3] : BARS[Math.round((p - low) / (high - low) * 7)]).join('')
  const mean = seen.reduce((sum, p) => sum + p, 0) / seen.length
  const volatility = seen.length >= VOLATILITY_DAYS
    ? round2(Math.sqrt(seen.reduce((sum, p) => sum + (p - mean) ** 2, 0) / seen.length) / mean) : null
  const move = (current, base) => !(base > 0) || !Number.isFinite(current) ? null
    : current < base * (1 - TREND_MOVE) ? 'down' : current > base * (1 + TREND_MOVE) ? 'up' : 'flat'
  return {medianCopper, previousCopper: earlier.at(-1)?.[1] ?? null, changePercent: medianCopper && positive(price) ? Math.round((price / medianCopper - 1) * 100) : null, spark,
    volatility, volatile: volatility !== null && volatility >= VOLATILE_AT, price: move(price, medianCopper), supply: move(units, medianUnits)}
}

// What a unit earns at the recent typical price: the 7-day median, or the last earlier day when there is no median.
// Null unless that leaves under half of the profit at today's price.
export function atRecentPrice({medianCopper, previousCopper}, copper, profitCopper, cutPercent) {
  const recent = medianCopper ?? previousCopper
  if (!(profitCopper > 0 && recent > 0 && recent < copper)) return null
  const left = round2(profitCopper - (copper - recent) * (1 - cutPercent / 100))
  return left < profitCopper / 2 ? {priceCopper: recent, profitPerUnitCopper: left, basis: medianCopper ? 'median_7d' : 'last_day'} : null
}

// The same weekday was at least 10% above (or below) the days around it in each of the last three weeks or more.
// Evidence of a weekly rhythm only: it never says why, and it never changes a ranking.
const WEEKDAY_WEEKS = 3
export function weekdayPattern(days, now) {
  const today = dayOf(now), byDay = new Map(days.map(([d, p]) => [d, p]))
  const ratios = [1, 2, 3, 4].flatMap(week => {
    const day = today - 7 * week, around = [-3, -2, -1, 1, 2, 3].map(offset => byDay.get(day + offset)).filter(positive)
    return positive(byDay.get(day)) && around.length >= 3 ? [byDay.get(day) / median(around)] : []
  })
  if (ratios.length < WEEKDAY_WEEKS) return null
  return ratios.every(r => r >= 1.1) ? 'weekday_high' : ratios.every(r => r <= 0.9) ? 'weekday_low' : null
}

// One table for the sell and flips views, printable in any chat client.
export const BOARD_ROWS = 8
const columns = ['item', 'name', 'house', 'price', 'vs7dPercent', 'last7days', 'daysOfSupply', 'yourSalesPerDay', 'netPerUnit', 'units', 'action', 'reason']
const hint = 'last7days runs oldest to today. · means missing. vs7dPercent compares the median. Volatility starts at 25%.'

export function money(copper) {
  if (!Number.isFinite(copper)) return '?'
  const n = Math.round(Math.abs(copper))
  const text = [[Math.floor(n / 10_000), 'g'], [Math.floor(n / 100) % 100, 's'], [n % 100, 'c']].filter(([v]) => v).map(([v, unit]) => v + unit).join('')
  return (copper < 0 && n ? '-' : '') + (text || '0c')
}

export function boardRow({item, name, house, copper, stats, unitsOnSale, marketSalesPerDay, salesPerDay, netCopper, units, action, reasons}) {
  return [item, name ? [...name].slice(0, 40).join('') : null, house, money(copper), stats.changePercent, stats.spark,
    unitsOnSale != null && marketSalesPerDay > 0 ? Math.round(unitsOnSale / marketSalesPerDay * 10) / 10 : null, salesPerDay ?? null, money(netCopper), units ?? null,
    action, [...new Set(reasons.filter(Boolean))].join(', ')]
}
// Crowded reports keep the one part of the hint that a table cannot show by itself.
export const SHORT_HINT = 'Oldest first. · means missing.'
export const board = rows => ({columns, rows: rows.slice(0, BOARD_ROWS), hint})

// An official change this recent can still be moving the price.
export const CHANGE_COOLDOWN_HOURS = 72
export const recentChange = (events, item, now) => events.find(e => e.item === item &&
  now - Date.parse(e.date) / 1000 < CHANGE_COOLDOWN_HOURS * 3600 + (e.date.length === 10 ? DAY : 0))?.date.slice(0, 10) ?? null
