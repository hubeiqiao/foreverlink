import {stationOf} from './stations.mjs'
import {callTool} from './mcp-core.mjs'
import {scanMarks} from './addon-hints.mjs'
import {briefSteps, withoutSteps, withPlayerSteps} from './player-steps.mjs'
import {flipItems, fullScan, priceBook, recipeSets} from './live-tools.mjs'
import {factMarketLimits} from './forever-facts.mjs'
import {applyPlanPrices, priceRequest} from './plan-prices.mjs'
import {enchantPriceRequest} from './enchant-options.mjs'
import {preRaidQuery} from './pre-raid.mjs'
import {normalFlow} from './auction-batch.mjs'
import {removalSales} from './auction-economics.mjs'
import {removalRate, sellQuery} from './sell-recommendations.mjs'
import {possibleCrafts} from './possible-crafts.mjs'
import {REFERENCE_CREDIT, REFERENCE_LINK, REFERENCE_SOURCE, referenceLookup, referenceScope} from './reference-prices.mjs'
import {
  AUCTION_HOUR, AUCTION_ITEM_LIMIT, SELL_ITEM_LIMIT, AUCTION_MAX_AGE, AUCTION_STALE, PUBLIC_AUCTION_CREDIT, PUBLIC_AUCTION_SOURCE,
  auctionDemand, auctionScanSample, matchOwnScan, unpackAuctionSummary, validAuctionItem,
} from './public-auctions.mjs'
import {CN_AUCTION_CREDIT, CN_AUCTION_MAX_AGE, CN_AUCTION_SOURCE, CN_AUCTION_STALE, wuxianAuctionDemand,
  wuxianAuctionSlot} from './wuxian-auctions.mjs'

const estimateNote = 'Prefer a newer own scan for the same house. Otherwise cite the public snapshot and its age. ' +
  'Removed quantity is an estimate of listings removed before possible expiry, including cancellations. It bounds sales among those removals. ' +
  'Days of supply uses half of the units that left this house, as cancelled listings leave too. With region_cap the whole region sells less than that, so it is at least that many days. Prices are buyout copper per unit.'
// No input parameter selects a house: ChatGPT caches tool schemas, and the player's own scan is the evidence.
const assumedNote = 'A house marked assumed is the Normal ruleset house for the player’s side, because no scan has identified ' +
  'the player’s own house yet. If the player is on another ruleset (PvP, Hardcore, RP or RP-PvP), say these quotes may be ' +
  'from a different house. To have it detected, the player runs a full auction house scan in game with the ForeverLink addon ' +
  '0.4.32 or newer and Auctionator or another scanning addon, then asks again within 3 hours.'
const ownScanNote = 'The player has their own scan of this side’s house, which outranks an assumed house: quote the own ' +
  'scan (economy history) and treat these public quotes as possibly from a different house.'
const mismatchNote = ' ownScanAgrees false means the public quotes differ from the player’s own scan for the same items, ' +
  'so this is most likely a different house: do not present them as the player’s market.'
const historyColumns = ['observedAtMs', 'minUnitPrice', 'p25', 'median', 'totalQuantity', 'listingCount', 'removedQuantity', 'commodity']
const encoder = new TextEncoder()

function resultItems(name, args, out) {
  if (['ambiguous', 'not_in_forever', 'truncated'].includes(out.status)) return []
  const reagents = row => (row?.reagents ?? []).map(reagent => reagent.item)
  const items = name === 'craft_plan'
    ? (out.plans ?? [out]).flatMap(row => [row.product?.item, ...reagents(row)])
    : name === 'vendor_flips'
      ? (out.slowLots?.rows ?? []).map(([item]) => item).concat(
        [...(out.buyAndVendor?.items ?? []), ...(out.buyAtNeutralAndVendor?.items ?? []), ...(out.crossHouse ?? [])].map(row => row.item),
        (out.craftAndVendor ?? []).flatMap(reagents),
        [...(out.combinedPlan?.rows ?? []), ...(out.combinedPlan?.bets ?? [])].flatMap(r => [r.item, ...(r.materials ?? []).map(m => m.item)]))
      : [out.item ?? (/^\d{1,9}$/.test(String(args.item)) ? Number(args.item) : null), ...reagents(out.foreverRecipe)]
  return [...new Set(items.filter(validAuctionItem))].slice(0, AUCTION_ITEM_LIMIT)
}

// Keep the displayed sources small, but price the entire graph before sorting or paging.
function ownerCraftItems(out, args, live, char) {
  if (out.foreverRecipe || out.forever_verified != null || out.leveling) return
  const roots = (out.plans ?? [out]).filter(p => p.product?.item && p.reagentsComplete != null)
  if (!roots.length) return
  const recipes = Object.values(recipeSets(live, char)).flatMap(set => set.data.recipes ?? [])
  const makers = Map.groupBy(recipes, recipe => recipe.item)
  const ids = new Set(roots.map(p => p.product.item).filter(item => makers.has(item)))
  if (!ids.size) return
  if (!args.recipe && args.item == null) for (const item of makers.keys()) ids.add(item)
  for (const item of ids) for (const recipe of makers.get(item) ?? []) {
    const station = stationOf(recipe)
    if (station?.item) ids.add(station.item)
    for (const [id] of [...recipe.mats ?? [], ...station?.mats ?? []]) ids.add(id)
  }
  return [...ids].filter(validAuctionItem).slice(0, SELL_ITEM_LIMIT)
}

const scanSteps = ['auction_scan', 'scan_detail', 'install:Auctionator']
// A public price does not replace the scans that show how the player's own prices moved.
const needless = out => Object.values(out.series ?? {}).some(row => row?.scans?.next) ? [] : scanSteps
function withoutScanHint(out, lang) {
  const {addonHint, additionalAddonHints = [], ...rest} = out
  const hints = [addonHint, ...additionalAddonHints].filter(Boolean)
  // For an Armory-only account they answer a price question, but not one about its own stock or recipes.
  const answered = hint => hint.addon === 'Auctionator' || (hint.action === 'install' && hint.addon === 'ForeverLink' && (out.houses || out.series))
  if (out.refreshPrice) {
    const {refreshPrice, ...current} = out
    return withoutScanHint(withoutSteps(current, needless(out), lang), lang)
  }
  if (!hints.some(answered) || out.buyAndVendor) return out
  const [first, ...more] = hints.filter(hint => !answered(hint))
  return {...withoutSteps(rest, [...needless(out), ...hints.some(hint => hint.addon === 'ForeverLink' && answered(hint)) ? ['helper_install'] : []], lang), why: 'Your own scans have no price here. Use publicMarket.', ...(first ? {addonHint: first} : {}), ...(more.length ? {additionalAddonHints: more} : {})}
}

function addBlock(result, block, lang) {
  const [content] = result.content
  const data = JSON.parse(content.text)
  const recipe = data.foreverRecipe ?? data.plans?.[0] ?? data
  const marketCosts = recipe.forever_verified ? publicRecipeCosts(recipe, block.houses) : []
  if (marketCosts.length) block = {...block, reagentEstimates: marketCosts}
  // The block is added after the source table was built; name its source there so it does not inherit the root's.
  if (data.sourceTable && !Object.hasOwn(block, 'src')) {
    const key = 's' + (Object.keys(data.sourceTable).length + 1)
    data.sourceTable = {...data.sourceTable, [key]: 'ForeverLink/public market'}
    block = {src: key, ...block}
  }
  // The public market now answers what Auctionator would have, so nothing else is needed.
  const answered = [data, result.structuredContent].map(out => block.houses.some(house => house.items?.length) ? withoutScanHint(out, lang) : out)
  const next = {...result, structuredContent: withPlayerSteps({...answered[1], ...(data.sourceTable ? {sourceTable: data.sourceTable} : {}), publicMarket: block}, lang),
    content: [{...content, text: JSON.stringify(withPlayerSteps({...answered[0], publicMarket: block}, lang))}]}
  const fits = page => encoder.encode(JSON.stringify(page)).byteLength + (data.plans || data.shoppingList ? 4096 : 1024) <= 48 * 1024
  if (fits(next)) return next
  if (!next.structuredContent.playerSteps) return null
  const brief = {...next, structuredContent: briefSteps(next.structuredContent), content: [{...content, text: JSON.stringify(briefSteps(JSON.parse(next.content[0].text)))}]}
  return fits(brief) ? brief : null
}

function publicRecipeCosts(recipe, houses) {
  if (!recipe.reagents?.length) return []
  return houses.flatMap(house => {
    const byItem = new Map(house.items?.map(row => [row.item, row]))
    const lines = recipe.reagents.map(({item, need, toBuy}) => {
      const quote = byItem.get(item)
      if (!(quote?.median > 0)) return null
      const supply = quote.totalQuantity ?? quote.quantity
      return {item, unitCopper: quote.median, as_of: quote.as_of ?? house.as_of,
        ...((quote.stale ?? house.stale) ? {stale: true} : {}),
        costForNeed: supply >= need ? need * quote.median : null,
        costForMissing: toBuy === 0 ? 0 : toBuy != null && supply >= toBuy ? toBuy * quote.median : null}
    })
    if (!lines.some(Boolean)) return []
    const total = field => lines.every(line => line?.[field] != null) ? lines.reduce((sum, line) => sum + line[field], 0) : null
    return [{house: house.house, label: house.label, basis: 'public median listing estimate',
      reagentCostCopper: total('costForNeed'), missingReagentCostCopper: total('costForMissing'), reagents: lines.filter(Boolean)}]
  })
}

// An assumed public house may not be the player's house at all, so the player's own price for the
// item outranks it however old; a detected house only yields to a newer own observation.
function ownObservation(scanAt, quote, house, observed, now, assumed = false) {
  const priced = quote?.house === house && quote.kind !== 'last_seen'
  const own = Math.max(scanAt, priced ? Date.parse(quote.seen ?? quote.day) || 0 : 0)
  return {preferred: (assumed ? priced && quote.copper > 0 && own > 0 : own >= observed) && own <= now ? 'ownScan' : 'publicMarket',
    ...(own > 0 && own <= now ? {ownObservedAt: new Date(own).toISOString()} : {})}
}

function cnFreshness({observedAt, fetchedAt, snapshot}, now) {
  if (!snapshot || !Number.isFinite(observedAt) || now - observedAt > CN_AUCTION_MAX_AGE) return null
  const age = Math.max(0, now - observedAt)
  return {snapshot, fetchedAt: new Date(fetchedAt).toISOString(), as_of: new Date(observedAt).toISOString(),
    ageHours: Math.round(age / AUCTION_HOUR * 100) / 100, stale: age > CN_AUCTION_STALE}
}

async function withWuxianMarket(result, args, input, load, char, live, faction, items, now) {
  const houses = [], keys = wuxianAuctionDemand(faction)
  if (args.house !== 'neutral' && keys.length) {
    const scan = fullScan(live, input.snapshot, char, 'faction')
    const [market] = await load({region: 'cn', keys, items, owner: input.owner,
      requestLimit: priceRequest(result)?.requestLimit ?? factMarketLimits.get(result),
      scans: {faction: auctionScanSample(scan, now)}}).catch(() => [])
    const slot = market ?? wuxianAuctionSlot(keys[0])
    const selection = market?.selection ?? 'assumed'
    const scanAt = scan?.at > 0 && scan.at * 1000 <= now ? scan.at * 1000 : 0
    const book = scanAt < market?.observedAt ? priceBook(live, input.snapshot, char, now / 1000, 'faction', items) : {}
    const rows = []
    for (const item of items) {
      const row = market?.current?.[item]
      if (!row) continue
      const {observedAt, fetchedAt, snapshot, ...values} = row
      const stamp = cnFreshness(row, now)
      if (stamp) rows.push({item, ...values, ...stamp, ...ownObservation(scanAt, book[item], 'faction', observedAt, now)})
    }
    const pendingItems = market?.pendingItems ?? items
    houses.push({house: 'faction', label: slot.label + ' (' + selection + ')', selection, region: 'CN', link: slot.link,
      ...(market ? cnFreshness(market, now) : {}), items: rows,
      ...(pendingItems.length ? {pendingItems} : {}),
      ...(market?.unlistedItems?.length ? {unlistedItems: market.unlistedItems} : {})})
  }
  if (args.house !== 'faction') {
    houses.push({house: 'neutral', region: 'CN', status: 'unavailable', reason: 'Not available from public source'})
  }
  if (!houses.length) return result
  const header = {source: CN_AUCTION_SOURCE, credit: CN_AUCTION_CREDIT, link: houses[0].link ?? 'https://wuxianwow.com/ah',
    unofficial: true, estimates: true,
    ...(houses.some(h => h.items?.some(r => r.listingTrend)) ? {eventsBasis: 'unavailable', marketEvents: []} : {}),
    note: 'Daily recorded listings in copper per unit. Median is the source’s quantity-weighted guidance price. Cite the source and collection time. Prefer a newer own scan for the same house.'}
  const query = sellQuery(result)
  if (query) {
    const listingTrends = new Map(houses.flatMap(h => (h.items ?? []).filter(r => r.listingTrend)
      .map(r => [r.item, {...r.listingTrend, stale: r.stale}])))
    return query.render(await query.rank([], now, {news: input.news, marketRegion: 'CN', listingTrends}), {...header, houses})
  }
  result = applyPlanPrices(result, header, houses)
  const complete = addBlock(result, {...header, houses}, args.lang)
  if (complete) return complete
  const bounded = houses.map(house => house.items ? {...house, items: house.items.slice(0, 1)} : house)
  return addBlock(result, {...header, houses: bounded, truncated: true}, args.lang) ?? result
}

// A pre-raid answer joins eligible gear against one cached faction snapshot.
// Never use a regional reference, an assumed house or an old listing median.
async function withListedGear(query, result, input, char, live, region, faction, load, now) {
  const cn = region?.toLowerCase() === 'cn'
  const keys = cn ? wuxianAuctionDemand(faction) : auctionDemand(region, faction).filter(key => !key.endsWith('/neutral'))
  const items = query.ids.filter(validAuctionItem)
  if (!keys.length || !items.length) return result
  const scan = fullScan(live, input.snapshot, char, 'faction')
  const markets = await load({keys, items, gear: true, days: 0, ...(cn ? {region: 'cn', requestLimit: factMarketLimits.get(result)} : {}),
    owner: input.owner, market: char?.auctionMarket, scans: {faction: auctionScanSample(scan, now)}})
  const market = markets.find(m => m.house === 'faction' && m.selection === 'detected from your scan' &&
    m.ownScanAgrees !== false && m.region?.toLowerCase() === region.toLowerCase())
  if (!market || !(market.observedAt <= now && now - market.observedAt < (cn ? CN_AUCTION_STALE : AUCTION_STALE))) return result
  const {observedAt, selection} = market
  const source = cn ? CN_AUCTION_SOURCE : PUBLIC_AUCTION_SOURCE
  const seen = new Date(observedAt).toISOString()
  const prices = {}, absent = new Set(market.unlistedItems)
  for (const item of items) {
    const row = market.current?.[item]
    if (!row || (cn && row.observedAt !== observedAt)) continue
    const [copper, quantity, listings] = cn ? [row.min, row.quantity, row.listings] : [row[0], row[3], row[4]]
    if (copper > 0 && quantity > 0 && listings > 0) prices[item] = {copper, selection, source, seen}
    else absent.add(item)
  }
  const stamp = {src: source, as_of: seen, selection, label: market.label, house: 'faction',
    credit: cn ? CN_AUCTION_CREDIT : PUBLIC_AUCTION_CREDIT, ...(cn ? {link: market.link, partial: true} : {})}
  return query.render(query.rank({prices, absent, at: observedAt / 1000, complete: !cn && market.complete, stamp}))
}

// One item needs a few rows. The sell and flip comparisons read thousands of items across a week and two houses,
// and never finished in the short wait.
export const marketDeadline = ({sell}) => sell ? 3500 : 750
export async function marketWithin(pending, ms) {
  let timer
  const missed = () => Object.assign([], {late: true})
  try {
    return await Promise.race([Promise.resolve(pending).catch(missed), new Promise(resolve => { timer = setTimeout(() => resolve(missed()), ms) })])
  } finally { clearTimeout(timer) }
}

export async function withPublicMarket(result, name, args, input, armory, load, now = Date.now(), inspectCandidate, options) {
  const possible = possibleCrafts(result)
  if (!possible) return marketAnswer(result, name, args, input, armory, load, now, inspectCandidate, options)
  // One read of the market prices both the answer and the recipes that are only possible.
  const region = (input.snapshot?.region || input.live?.region || armory?.link?.region || '').toUpperCase()
  const limit = region === 'CN' ? AUCTION_ITEM_LIMIT : SELL_ITEM_LIMIT
  let shared
  const joint = load && (request => shared ??= Promise.resolve(load({...request, items: [...new Set([...possible.ids, ...request.items])].filter(validAuctionItem).slice(0, limit)})))
  const answer = await marketAnswer(result, name, args, input, armory, joint, now, inspectCandidate, options)
  const markets = await shared?.catch(() => null) ?? []
  return Promise.resolve(possible.attach(answer, markets, now, {news: input.news, marketRegion: region || undefined, referencePrices: input.referencePrices})).catch(() => answer)
}

async function marketAnswer(result, name, args, input, armory, load, now, inspectCandidate, options) {
  const char = input.snapshot?.characters?.[0]
  const live = input.live?.characters?.[input.owner]
  const region = input.snapshot?.region || input.live?.region || armory?.link?.region
  const faction = live?.sections?.player?.data?.faction ?? char?.faction ?? armory?.result?.data?.faction
  const query = sellQuery(result)
  const research = {news: input.news, marketRegion: region?.toUpperCase(), referencePrices: input.referencePrices, inspectCandidate}
  const reportOnly = async () => query ? query.render(await query.rank([], now, {...research, requested: !!load})) : result
  if (!load) return reportOnly()
  const gear = preRaidQuery(result)
  if (gear) return withListedGear(gear, result, input, char, live, region, faction, load, now)
  if (name === 'gear_upgrades') {
    const options = enchantPriceRequest(result)
    const keys = wuxianAuctionDemand(faction)
    if (!options || region?.toLowerCase() !== 'cn' || !keys.length) return result
    const scan = fullScan(live, input.snapshot, char, 'faction')
    const [market] = await load({region: 'cn', keys, items: options.ids, owner: input.owner,
      requestLimit: options.requestLimit, scans: {faction: auctionScanSample(scan, now)}}).catch(() => [])
    return market ? options.render(market) : result
  }
  const plan = priceRequest(result)
  let items = plan ? plan.ids.filter(validAuctionItem).slice(0, AUCTION_ITEM_LIMIT)
    : resultItems(name, args, result.structuredContent)
  if (plan && !items.length) return result
  if (region?.toLowerCase?.() === 'cn') return withWuxianMarket(result, args, input, load, char, live, faction, items, now)
  const keys = auctionDemand(region, faction)
  if (!keys.length) return reportOnly()
  const tsm = referenceLookup(input.referencePrices, now / 1000)

  const days = name === 'price_history' ? Math.max(1, Math.min(60, Number.isFinite(args.days) ? Math.floor(args.days) : 14)) : 0
  const scans = Object.fromEntries(['faction', 'neutral'].map(house => [house, fullScan(live, input.snapshot, char, house)]))
  // Rank every eligible item before selecting the small public display block.
  const flips = name === 'vendor_flips'
  const craft = name === 'craft_plan' && !query && !plan && ownerCraftItems(result.structuredContent, args, live, char)
  const requested = query?.ids ?? (flips ? flipItems(input.live, input.snapshot, {...args, id: args.id ?? input.owner}, now / 1000, !!result.structuredContent.disenchant) : craft || items)
  let quotes
  try {
    quotes = await load({keys, items: requested, days, owner: input.owner, market: char?.auctionMarket,
      ...(query || flips || craft?.length > AUCTION_ITEM_LIMIT ? {sell: flips ? 'flips' : true} : {}),
      scans: Object.fromEntries(Object.entries(scans).map(([house, scan]) => [house, auctionScanSample(scan, now)]))})
  } catch (error) {
    if (!query && !flips) throw error
    quotes = Object.assign([], {late: true})
  }
  const {late} = quotes
  quotes = Object.assign(quotes.map(market => matchOwnScan(market, scans[market.house])), late ? {late} : {})
  // The first answer used saved scans only. Check every candidate again against the newest view of each house.
  if (flips || (craft && quotes.length)) {
    result = callTool(name, args, {...input, auctionMarkets: quotes, ...(craft ? {auctionQuoteIds: new Set(craft)} : {})}, now / 1000, options)
    items = args.focus === 'cost' && craft ? craft.slice(0, AUCTION_ITEM_LIMIT) : resultItems(name, args, result.structuredContent)
  }
  const sell = query ? await query.rank(quotes, now, {...research, requested: true, late}) : null
  if (sell) items = [...new Set([...sell.items.map(row => row.item), ...items])].slice(0, AUCTION_ITEM_LIMIT)
  const sources = []
  let tsmUsed = false, historyUsed = false
  for (const market of quotes) {
    if (['faction', 'neutral'].includes(args.house) && args.house !== market.house) continue
    const age = Math.max(0, now - market.observedAt)
    if (!Number.isFinite(age) || market.observedAt > now || age >= AUCTION_MAX_AGE) continue
    const scan = scans[market.house]
    const scanAt = Number.isFinite(scan?.at) && scan.at * 1000 <= now ? scan.at * 1000 : 0
    const assumed = market.selection === 'assumed'
    const book = scanAt < market.observedAt || (assumed && scanAt > 0)
      ? priceBook(live, input.snapshot, char, now / 1000, market.house, items) : {}
    const rows = []
    let compared = 0, agreed = 0
    for (const item of items) {
      const summary = market.current[item]
      const history = days > 0 && market.history?.[item]
      if (!summary && !history) continue
      const values = summary ? unpackAuctionSummary(summary) : null
      // Only this house's own hourly record counts. Divided by the sales of the whole region, a slow item looked sold out within a day.
      const removed = removalRate(market.history?.[item]?.hourly ?? [], market.history?.[item]?.left)
      const flow = normalFlow(market.history?.[item])
      const sales = flow.usualLeftPerDay != null ? removalSales(flow.usualLeftPerDay) :
        !flow.stockDrop && removed && removalSales(removed.dropsPerDay, removed.scans)
      // One house cannot sell more than its region.
      const region = market.region.toUpperCase() === input.referencePrices?.region ? tsm.soldPerDay(item, true) : null
      const capped = region > 0 && sales > region, soldPerDay = capped ? region : sales
      const daysOfSupply = values && soldPerDay > 0 ? Math.round(values.totalQuantity / soldPerDay * 100) / 100 : null
      tsmUsed ||= capped && daysOfSupply !== null
      historyUsed ||= Boolean(history)
      const own = book[item]
      if (assumed && values?.minUnitPrice > 0 && own?.house === market.house && own.kind === 'lowest' && own.copper > 0) {
        compared++
        if (Math.abs(values.minUnitPrice - own.copper) <= own.copper * .2) agreed++
      }
      rows.push({item, ...values, ...ownObservation(scanAt, own, market.house, market.observedAt, now, assumed),
        ...(daysOfSupply !== null ? {daysOfSupply, daysOfSupplyBasis: capped ? 'region_cap' : 'house_removals', ...(capped ? {salesAsOf: tsm.stamp(item).as_of} : {})} : {}), ...(history ? {history} : {})})
    }
    if (rows.length) sources.push({house: market.house, label: market.label + ' (' + market.selection + ')',
      mapping: market.mapping, selection: market.selection, region: market.region.toUpperCase(),
      fetchedAt: new Date(market.fetchedAt).toISOString(), as_of: new Date(market.observedAt).toISOString(),
      ageHours: Math.round(age / AUCTION_HOUR * 100) / 100, stale: age >= AUCTION_STALE,
      ...(age >= AUCTION_STALE && market.refreshFailure ? {refreshFailure: market.refreshFailure} : {}),
      ...(compared ? {ownScanAgrees: agreed * 2 > compared} : {}),
      ...(assumed && scanAt > 0 ? {ownScan: new Date(scanAt).toISOString()} : {}), items: rows})
  }
  if (!sources.length) return sell ? query.render(sell) : result
  const header = {source: PUBLIC_AUCTION_SOURCE, credit: PUBLIC_AUCTION_CREDIT, estimates: true, note: estimateNote,
    ...(sources.some(house => house.selection === 'assumed') ? {selectionNote: assumedNote + (live ? scanMarks(live) : '') +
      (sources.some(house => house.ownScan) ? ' ' + ownScanNote : '') +
      (sources.some(house => house.ownScanAgrees === false) ? mismatchNote : '')} : {}),
    ...(tsmUsed ? {daysOfSupplyReference: {source: REFERENCE_SOURCE, region: tsm.region, scope: referenceScope(tsm.region), credit: REFERENCE_CREDIT,
      link: REFERENCE_LINK, as_of: tsm.updatedAt}} : {})}
  if (sell) return query.render(sell, {...header, houses: sources})
  result = applyPlanPrices(result, header, sources)
  const enriched = addBlock(result, {...header, ...(historyUsed ? {historyColumns} : {}), houses: sources}, args.lang)
  if (enriched) return enriched
  // Make room without removing original facts or changing the pagination cursor.
  for (const count of [AUCTION_ITEM_LIMIT, 8, 4, 2, 1]) {
    const houses = sources.map(house => ({...house, items: house.items.slice(0, count).map(({history, ...item}) => item)}))
    const bounded = addBlock(result, {...header, houses, truncated: true}, args.lang)
    if (bounded) return bounded
  }
  return result
}
