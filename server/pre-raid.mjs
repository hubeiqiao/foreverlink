import {factionListings, vendorFacts} from './live-tools.mjs'
import {priceAge} from './plan-prices.mjs'

export const preRaidRequest = (name, args) => name === 'gear_upgrades' && typeof args.where === 'string' && /^(pre[ -]?raid|团本前)$/i.test(args.where.trim())

// The gear tuple has no bind column. ItemInfo can arrive independently of
// vendor price in a price read or an owner loot event. A bound inventory copy
// does not establish the original bind type of every copy of that item.
function gearBindings(items, character, saved, snapshot) {
  const observations = new Map()
  const observe = (id, bind, source) => {
    if (!items.has(id) || !Number.isInteger(bind) || bind < 0) return
    const binding = ['unbound', 'BoP', 'BoE', 'BoU'][bind] ?? 'restricted'
    const previous = observations.get(id)?.binding
    if (previous === 'BoP' || (previous === 'restricted' && binding !== 'BoP')) return
    observations.set(id, {binding, bindingSource: source})
  }
  for (const item of items) {
    observe(item, snapshot?.auctionItems?.vendor?.[item]?.[2], 'auctionItems.vendor')
    observe(item, saved?.savedRecipes?.vendor?.[item]?.[2], 'savedRecipes.vendor')
  }
  for (const key of ['pricesSaved', 'pricesNeutral', 'prices']) {
    for (const row of character?.sections?.[key]?.data?.prices ?? []) observe(row.id, row.bind, key)
  }
  for (const event of character?.events ?? []) {
    if (event.kind === 'loot') observe(event.data?.id, event.data?.bind, 'loot')
  }
  return observations
}

const canQuoteGear = binding => binding !== 'BoP' && binding !== 'restricted'

// Carry candidates only across this request's asynchronous public cache read.
// Only the selected upgrades enter the response.
const queries = new WeakMap()
export const preRaidQuery = result => queries.get(result)
export function bindPreRaid(from, to, render) {
  const query = queries.get(from)
  if (query) queries.set(to, render ? {...query, render} : query)
  return to
}

const byGain = (a, b) => b.gain - a.gain || a.item - b.item

function selectUpgrades(slots, gear, bindings, facts, listings, ranked, now) {
  const pieces = [], farmInstead = [], requiresPvpRank = []
  let twoHand = false
  for (const {group, slot, current, upgrades} of slots) {
    const baseline = [...current]
    const paired = group === 'finger' || group === 'trinket'
    while (baseline.length < (paired ? 2 : 1)) baseline.push({itemLevel: 0})
    baseline.sort((a, b) => a.itemLevel - b.itemLevel)
    const detail = ({item, name, gain, sourceKind, source, quest}) => ({slot, item, name, gain, sourceKind,
      ...(source ? {source} : {}), ...(quest ? {quest} : {}), ...bindings.get(item)})
    if (!ranked && !(twoHand && group === 'off')) {
      const listed = upgrades.filter(r => listings[r.item]).sort((a, b) =>
        b.gain - a.gain || listings[a.item].copper - listings[b.item].copper || a.item - b.item)
      for (const row of listed) {
        const before = baseline.shift()
        if (!before || !(row.itemLevel > before.itemLevel)) break
        const p = listings[row.item]
        if (gear.items[row.item][6] === 'Two-Hand') twoHand = true
        pieces.push({...detail(row), replaces: before.item ?? null, gain: row.itemLevel - before.itemLevel,
          ...(bindings.has(row.item) ? {} : {binding: 'unknown', buyableFromListing: true}),
          buyCopper: p.copper, choice: 'auction', auction: {src: p.source, house: 'faction', ...priceAge(p, now),
            ...(p.selection ? {selection: p.selection} : {})}})
      }
    }
    // Alternative acquisitions do not consume a purchase slot. Keep the best
    // dungeon, quest and vendor option independently so one cannot hide another.
    const routes = new Set()
    for (const row of [...upgrades].sort((a, b) => b.gain - a.gain)) {
      if (row.owned || row.route === 'market') continue
      if (row.route === 'pvp') {
        requiresPvpRank.push(detail(row))
        continue
      }
      if (routes.has(row.route)) continue
      routes.add(row.route)
      const cost = row.route === 'vendor' && facts[row.item]?.buy
      farmInstead.push({...detail(row), ...(cost > 0 ? {vendorCopper: cost} : {})})
    }
  }
  return {pieces, farmInstead: farmInstead.sort(byGain), requiresPvpRank: requiresPvpRank.sort(byGain)}
}

export function preRaidEstimate(out, input, now) {
  if (out.status === 'unknown' || out.upgradeStatus === 'unknown' || !out.slots) return out
  const {snapshot, live, owner, gear} = input
  const c = live?.characters?.[owner], saved = snapshot?.characters?.find(row => row.id === owner)
  const {character, level, sources, slots} = out
  const ranked = !!sources.items.spec
  const facts = vendorFacts(c, saved, snapshot)
  const items = new Set(slots.flatMap(s => s.upgrades.map(r => r.item)))
  const bindings = gearBindings(items, c, saved, snapshot)
  const ids = ranked ? [] : slots.flatMap(s => s.upgrades)
    .filter(r => r.route !== 'pvp' && canQuoteGear(bindings.get(r.item)?.binding))
    .sort((a, b) => Number(b.route === 'market') - Number(a.route === 'market') || byGain(a, b))
    .map(r => r.item)
  const own = factionListings(c, snapshot, saved, now, ids)
  const unknownSlots = ranked ? [] : slots.filter(s => s.current.some(x => !(x.itemLevel > 0))).map(s => s.slot)

  function rank(market) {
    // A newer complete snapshot also supersedes an older positive observation
    // when an item has sold out. A partial cache can only supersede known IDs.
    const newer = market && market.at > (own.at ?? 0)
    const listings = newer && market.complete ? {} : {...own.listings}
    if (newer) for (const id of ids) {
      if (market.absent?.has(id)) delete listings[id]
      if (market.prices[id]) listings[id] = market.prices[id]
    }
    const groups = selectUpgrades(slots, gear, bindings, facts, listings, ranked, now)
    const {pieces, farmInstead} = groups
    const subtotal = pieces.reduce((sum, row) => sum + row.buyCopper, 0)
    const vendorPieces = farmInstead.filter(row => row.vendorCopper > 0).length
    return {estimate: true, ...groups, ...(unknownSlots.length ? {unknownSlots} : {}),
      totalCopper: pieces.length ? subtotal : null, pricedSubtotalCopper: subtotal,
      pricedPieces: pieces.length, vendorPieces, unpricedPieces: farmInstead.length - vendorPieces,
      ...(newer ? {market: market.stamp} : own.at ? {market: {src: 'Owner faction scan', as_of: new Date(own.at * 1000).toISOString()}} : {}),
      ...(!(level > 0) && !ranked ? {reason: 'The character level is missing. Cannot verify which upgrades are equippable.'}
        : ranked ? {comparison: 'Captured ranks lack item levels and level requirements. No purchase can be verified.'}
        : !pieces.length ? {reason: own.at || newer ? 'No eligible upgrades were listed in the latest available faction data.'
          : 'No recent faction listings available. Check the faction auction house or capture a full scan.'} : {}),
      note: 'ForeverLink estimate. The total covers one listed upgrade per equipped position at the observed minimum buyout. ' +
        'Check listing age and stats before buying. Farm or quest instead where shown. Vendor costs and PvP rank rewards are separate.'}
  }
  const preRaid = rank()
  if (ids.length) queries.set(preRaid, {ids, rank})
  return {character, level, sources, preRaid}
}
