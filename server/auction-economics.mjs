// Shared auction arithmetic: what an own listing costs per unit, how much of a market one player can expect,
// and how far a daily price series has moved. Pure functions over observed numbers, prices in copper.

import {saleCutPercent} from './auction-deposits.mjs'

const DAY = 86_400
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
  for (const r of [...records].sort((a, b) => (a.deliveredAt ?? a.at) - (b.deliveredAt ?? b.at))) {
    const when = r.deliveredAt ?? r.at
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
      if (!known) attributed.set(r, {...r, house: choices[0], seenListedAt: matches[0].at, houseBasis: 'own_listing'})
    } else if (!known) {
      const possibleHouses = choices.length ? choices : [...posted.get(r.item) ?? ['faction', 'neutral']]
      attributed.set(r, {...r, house: 'house-unknown', possibleHouses})
    }
  }
  return records.map(r => attributed.get(r) ?? r)
}

// Listings stay as last seen until the player opens the Auctions tab again. A later sale, expiry or cancellation from the
// mailbox ends one of them. A sale is dated by its mail, which arrives up to an hour after it.
export function openListings(houses, results = []) {
  const open = Object.fromEntries(Object.entries(houses ?? {}).map(([house, read]) => [house, {...read, items: [...read.items ?? []]}]))
  for (const r of results) {
    if (r.possibleHouses || !['sold', 'expired', 'cancelled'].includes(r.status) || r.item == null || !(r.quantity > 0)) continue
    const ends = ({buyout, unitBuyout, quantity}) => quantity === r.quantity && (r.status !== 'sold' || !positive(r.gross) || !(buyout > 0 || unitBuyout > 0) ||
      [buyout, buyout * quantity, unitBuyout * quantity].includes(r.gross))
    const found = Object.entries(open).filter(([house, {at}]) => (r.house === house || !['faction', 'neutral'].includes(r.house)) &&
      (r.deliveredAt ?? r.at) > at && !(r.seenListedAt < at)).map(([, {items}]) => ({items, i: items.findIndex(row => row.item === r.item && ends(row))}))
      .filter(({i}) => i >= 0)
    if (found.length === 1) found[0].items.splice(found[0].i, 1)
  }
  return open
}

// Expected sales for one player. Starting values, not measured: tune them against own sale records.
export const CANCELLED_SHARE = 0.5 // of the units leaving a house, counted as cancelled or expired rather than sold
export const MAX_SHARE = 0.2 // of a day's sales one player can expect
export const UNCOUNTED_DAILY_CAP = 3 // units a day when nobody counted the competing listings, or for a region-wide rate
export const DEPTH_SHARE = 0.25 // of the units on sale, the most one player can expect to move in a day
export const THIN_UNITS = 5
export const FLOODED_DAYS = 14
const FULL_SCANS = 4 // comparisons between scans count fully from this many scans

// Units a day that left the house and count as sold, before any region cap. Few scans count for less.
export const removalSales = (dropsPerDay, scans = FULL_SCANS) =>
  dropsPerDay == null ? null : dropsPerDay * (1 - CANCELLED_SHARE) * Math.min(1, Math.max(0, scans - 1) / (FULL_SCANS - 1))

// own is {sold, expired, cancelled, days}. listings is a counted number of listings; priceLevels stands in for it when a
// scan has no count, and then the estimate also has an absolute cap. The one estimate behind craft plans, flips and sell recommendations.
export function expectedSales({own = null, dropsPerDay = null, dropsBasis = 'market_drops', scans = FULL_SCANS,
  units = null, listings = null, priceLevels = null, regionPerDay = null, regionCap = regionPerDay}) {
  const resolved = own ? own.sold + own.expired + own.cancelled + (own.unassignedFailures ?? 0) : 0
  const removed = removalSales(dropsPerDay, scans)
  // Cancelled listings leave too, so the guess above can exceed the sales of the whole region. One house cannot. A region rate of zero is a gap.
  const capped = regionCap > 0 && removed > regionCap
  const marketSalesPerDay = capped ? regionCap : removed
  const market = marketSalesPerDay == null ? {} : {marketSalesPerDay: round2(marketSalesPerDay), ...(capped ? {marketSalesCap: 'region_reference'} : {})}
  if (resolved && own.days > 0) return {salesPerDay: round2(own.sold / own.days), salesBasis: 'own_sales', ...market}
  if (marketSalesPerDay != null) {
    const competitors = listings ?? priceLevels ?? 0
    const share = Math.min(MAX_SHARE, 1 / (competitors + 1))
    let rate = removed * share
    if (units != null) {
      rate = Math.min(rate, Math.max(1, units * DEPTH_SHARE))
      if (units < THIN_UNITS) rate *= 0.1
      if (units > FLOODED_DAYS * dropsPerDay) rate *= FLOODED_DAYS * dropsPerDay / units
    }
    // Local removals never leave less than the region rate alone would have given.
    if (capped) rate = Math.min(rate, Math.max(regionCap * share, Math.min(UNCOUNTED_DAILY_CAP, regionCap)))
    if (listings == null) rate = Math.min(UNCOUNTED_DAILY_CAP, rate)
    return {salesPerDay: round2(rate), salesBasis: dropsBasis, ...market, sharePercent: round2(share * 100),
      shareBasis: share === MAX_SHARE ? 'share_cap' : listings == null ? 'price_levels' : 'listings'}
  }
  if (regionPerDay != null) return {salesPerDay: Math.min(UNCOUNTED_DAILY_CAP, regionPerDay), salesBasis: 'region_reference'}
  return {salesPerDay: null, salesBasis: 'none'}
}

// What sold in the last two days says more than returns from days before: supply and price have changed since, and a
// returned item costs its deposit, not the goods. Two sales or more, and more than came back, prove a market now.
const RECENT_SECONDS = 2 * DAY
export function recentOutcomes(results, house, item, now) {
  let sold = 0, failed = 0
  for (const r of results ?? []) {
    if (r.item !== item || (r.deliveredAt ?? r.at) < now - RECENT_SECONDS) continue
    if (r.house === house && r.status === 'sold') sold += r.quantity ?? 0
    else if (['expired', 'cancelled'].includes(r.status)) {
      if (r.house === house) failed += r.quantity ?? 0
      else if (r.possibleHouses?.includes(house)) failed += (r.quantity ?? 0) / r.possibleHouses.length
    }
  }
  return sold >= 2 && sold > failed ? {sold, failed, perDay: sold * DAY / RECENT_SECONDS} : null
}

// The one judgement of how an item sells at one house. Every table labels and orders by it. The region's rate, alone or
// as the cap of what left the house, belongs to all houses together: a best case, never a measurement.
export const MIN_SALES_PER_DAY = 5
export const MAX_SUPPLY_DAYS = 3
// At least one a day, and most of what was listed: reached against the very stock that is on sale.
export const sellsDaily = ({salesBasis, salesPerDay, sold = 0, expired = 0, cancelled = 0, unassignedFailures = 0}) =>
  salesBasis === 'own_sales' && salesPerDay >= 1 && sold > expired + cancelled + unassignedFailures
// orderWeight is the part of the daily profit to rank by, given only when stock or a region-wide rate stands in the way.
export function salesPace(rates, units) {
  const {salesBasis, salesPerDay, marketSalesPerDay, marketSalesCap} = rates
  if (salesPerDay == null || salesBasis === 'none' || salesBasis === 'region_reference') return {pace: 'uncounted'}
  const {recent} = rates
  const own = salesBasis === 'own_sales' ? Math.max(salesPerDay, recent?.perDay ?? 0) : 0
  const market = Math.max(marketSalesPerDay ?? 0, own)
  // One sale in a week proves no market, one a day does.
  if (!(salesPerDay > 0) || (market < MIN_SALES_PER_DAY && own < 1)) return {pace: 'slow_market'}
  const days = units / market, capped = marketSalesCap && own < 1
  const returns = recent ? recent.failed : (rates.expired ?? 0) + (rates.cancelled ?? 0) + (rates.unassignedFailures ?? 0)
  const sold = recent?.sold ?? rates.sold
  const success = sold ? sold / (sold + returns) : 1
  const weight = Math.min(1, days > 0 ? MAX_SUPPLY_DAYS / days : 1) * (capped ? 0.5 : 1) * success
  return {pace: days > MAX_SUPPLY_DAYS ? 'heavy_supply' : salesBasis === 'own_sales' && returns >= (sold ?? 0) ? 'slow_market' : capped ? 'region_best_case' : 'steady', ...(weight < 1 ? {orderWeight: Math.round(weight * 1000) / 1000} : {})}
}
// Counted sales first, compared by weighted profit. Then a slow market, then what nobody counted.
export const paceTier = pace => pace === 'uncounted' ? 2 : pace === 'slow_market' ? 1 : 0

// Own outcomes for one item at one house in the last seven UTC days. Older sales say little about demand today.
export function ownOutcomes(own, house, item, now) {
  const start = dayOf(now) - 6
  const week = {sold: 0, expired: 0, cancelled: 0, days: Math.min(Math.max(1, now / DAY - start), own?.observedDays ?? 1)}
  for (const r of own?.results ?? []) {
    if (r.item !== item || dayOf(r.deliveredAt ?? r.at) < start) continue
    if (r.possibleHouses?.includes(house) && ['expired', 'cancelled'].includes(r.status))
      week.unassignedFailures = (week.unassignedFailures ?? 0) + (r.quantity ?? 0) / r.possibleHouses.length
    if (r.house === house && ['sold', 'expired', 'cancelled'].includes(r.status)) week[r.status] += r.quantity ?? 0
  }
  return week.sold + week.expired + week.cancelled || week.unassignedFailures ? week : null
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
const median = values => {
  const sorted = [...values].sort((a, b) => a - b), n = sorted.length
  return n ? (sorted[n >> 1] + sorted[(n - 1) >> 1]) / 2 : null
}

export function weekStats(days, {price = null, units = null, observedDay, now}) {
  const today = dayOf(now)
  const prices = new Map(days.filter(([d, p]) => d >= today - 7 && d <= today && positive(p)).map(row => [row[0], row]))
  if (positive(price) && observedDay <= today) prices.set(observedDay, [observedDay, price, units])
  const earlier = [...prices.values()].filter(([d]) => d < (observedDay ?? today))
  const medianCopper = earlier.length >= MEDIAN_DAYS ? median(earlier.map(row => row[1])) : null
  const supply = earlier.map(row => row[2]).filter(Number.isFinite)
  const medianUnits = supply.length >= MEDIAN_DAYS ? median(supply) : null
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
const hint = 'Print as a table. last7days: oldest to today, · = no data. vs7dPercent: against the 7-day median. volatile: standard deviation ≥25% of the mean. ' +
  'official_change: a date, not a cause. If you can draw charts, chart economy {"view":"history","item":"<id>"}.'

export function money(copper) {
  if (!Number.isFinite(copper)) return '?'
  const n = Math.round(Math.abs(copper))
  const text = [[Math.floor(n / 10_000), 'g'], [Math.floor(n / 100) % 100, 's'], [n % 100, 'c']].filter(([v]) => v).map(([v, unit]) => v + unit).join('')
  return (copper < 0 && n ? '-' : '') + (text || '0c')
}

export function boardRow({item, name, house, copper, stats, unitsOnSale, marketSalesPerDay, salesPerDay, netCopper, units, action, reasons}) {
  return [item, name ? [...name].slice(0, 40).join('') : null, house, money(copper), stats.changePercent, stats.spark,
    marketSalesPerDay > 0 ? Math.round(unitsOnSale / marketSalesPerDay * 10) / 10 : null, salesPerDay ?? null, money(netCopper), units ?? null,
    action, [...new Set(reasons.filter(Boolean))].join(', ')]
}
// Crowded reports keep the one part of the hint that a table cannot show by itself.
export const SHORT_HINT = 'Print as a table. last7days: oldest to today, · = no data.'
export const board = rows => ({columns, rows: rows.slice(0, BOARD_ROWS), hint})

// An official change this recent can still be moving the price.
export const CHANGE_COOLDOWN_HOURS = 72
export const recentChange = (events, item, now) => events.find(e => e.item === item &&
  now - Date.parse(e.date) / 1000 < CHANGE_COOLDOWN_HOURS * 3600 + (e.date.length === 10 ? DAY : 0))?.date.slice(0, 10) ?? null
