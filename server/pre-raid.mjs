import {auctionCost, priceBook, reagentQuantity, recipeReview, recipeSets, vendorFacts} from './live-tools.mjs'
import {planBook, priceAge} from './plan-prices.mjs'

export const preRaidRequest = (name, args) => name === 'gear_upgrades' && typeof args.where === 'string' && /^(pre[ -]?raid|团本前)$/i.test(args.where.trim())

// Preserve the upgrade comparison's order, including class/spec ranks. Count
// two rings or trinkets only when both improve distinct equipped positions.
function targets(slots, ranked, gear) {
  const result = []
  let twoHand = false
  for (const {slot, group, current, upgrades} of slots) {
    if (group === 'off' && twoHand) continue
    const size = group === 'finger' || group === 'trinket' ? 2 : 1
    const value = x => ranked ? -(Object.values(x.bis ?? {})[0] ?? Infinity) : x.itemLevel
    const baseline = [...current]
    while (baseline.length < size) baseline.push({itemLevel: 0})
    baseline.sort((a, b) => value(a) - value(b))
    for (const candidate of upgrades) {
      // A superior owned piece fills the slot without a purchase.
      const index = baseline.findIndex(row => value(row) < value(candidate))
      if (index < 0) continue
      const [before] = baseline.splice(index, 1)
      if (gear?.items?.[candidate.item]?.[6] === 'Two-Hand') twoHand = true
      if (candidate.owned) continue
      result.push({...candidate, slot, replaces: before.item ?? null,
        gain: ranked ? null : candidate.itemLevel - before.itemLevel})
    }
  }
  return result
}

function recipesForPieces(pieces, input, now) {
  const {live, owner} = input
  const sets = recipeSets(live?.characters?.[owner])
  const captured = Object.values(sets).flatMap(r => r.data.recipes ?? [])
  const recipes = new Map()
  for (const {item, sourceKind} of pieces) {
    const known = captured.filter(r => r.item === item)
    if (known.length || sourceKind === 'crafted') recipes.set(item, known)
  }
  const {outdated} = recipeReview([...recipes.values()].flat(), input, now)
  for (const [item, rows] of recipes) recipes.set(item, outdated.has(item) ? [] : rows.filter(r =>
    r.mats?.length && r.mats.every(m => m?.[0] > 0 && reagentQuantity(m) !== null)))
  return recipes
}

// Marginal prices include earlier selected purchases. An alternative that
// was merely quoted must never reserve stock from a later slot.
function craftQuote(recipe, book, facts, reserved, now) {
  const amounts = new Map()
  for (const [item, n] of recipe.mats) amounts.set(item, (amounts.get(item) ?? 0) + n)
  let cost = 0
  const reagents = []
  for (const [item, quantity] of amounts) {
    const p = book[item], used = reserved.get(item) ?? 0
    const full = auctionCost(p, quantity + used)
    const auction = full === null ? null : full - auctionCost(p, used)
    const vendor = facts[item]?.buy * quantity
    const buyVendor = vendor > 0 && (auction === null || vendor <= auction)
    const totalCopper = buyVendor ? vendor : auction
    if (totalCopper === null) cost = null
    else if (cost !== null) cost += totalCopper
    reagents.push({item, quantity, totalCopper, ...(buyVendor ? {src: 'Owner vendor observations', as_of: null}
      : p ? {src: p.source, house: p.house, ...priceAge(p, now)} : {})})
  }
  return {recipeId: recipe.id ?? recipe.spell, cost, reagents}
}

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

export const canQuoteGear = binding => binding !== 'BoP' && binding !== 'restricted'

function gearListing(price, now) {
  if (!(price?.copper > 0) || !(Date.parse(price.seen) <= now * 1000)) return false
  // The public adapter already checked house selection, freshness and supply.
  if (price.estimate === 'public_median') return true
  if (price.ageSeconds != null) return price.ageSeconds <= 86400 && price.unitsAtLowest > 0 && price.totalUnits > 0
  // Auctionator's house-tagged reads supply a day and a minimum, without depth.
  return price.ageDays != null && price.ageDays >= 0 && price.ageDays <= 1
}

export function preRaidEstimate(out, input, now) {
  if (out.status === 'unknown' || out.upgradeStatus === 'unknown' || !out.slots) return out
  const {snapshot, live, owner, gear, planPrices} = input
  const c = live?.characters?.[owner], saved = snapshot?.characters?.find(row => row.id === owner)
  const facts = vendorFacts(c, saved, snapshot)
  const ranked = !!out.sources.items.spec
  const selected = targets(out.slots, ranked, gear)
  const recipes = recipesForPieces(selected, input, now)
  const wanted = selected.map(row => row.item)
  const bindings = gearBindings(new Set(wanted), c, saved, snapshot)
  for (const rows of recipes.values()) for (const x of rows) for (const [item] of x.mats) wanted.push(item)
  const book = planBook(priceBook(c, snapshot, saved, now, 'faction', wanted), planPrices)
  const reserved = new Map()
  let subtotal = 0, missing = 0, nonMarketPieces = 0
  const pieces = selected.map(row => {
    const {item, name, slot, replaces, gain, sourceKind, source, quest, needsLevel} = row
    const evidence = bindings.get(item) ?? {binding: 'unknown'}
    const price = canQuoteGear(evidence.binding) && gearListing(book[item], now) ? book[item] : null
    const used = reserved.get(item) ?? 0
    const full = auctionCost(price, used + 1)
    const buyCopper = full === null ? null : full - auctionCost(price, used)
    const craft = recipes.get(item)?.map(recipe => craftQuote(recipe, book, facts, reserved, now))
      .sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity))[0]
    const craftCopper = craft?.cost ?? null
    const choice = craftCopper !== null && (buyCopper === null || craftCopper < buyCopper) ? 'craft'
      : buyCopper !== null ? 'auction' : null
    if (choice === 'craft') {
      subtotal += craftCopper
      for (const m of craft.reagents) if (m.house) reserved.set(m.item, (reserved.get(m.item) ?? 0) + m.quantity)
    } else if (choice === 'auction') {
      subtotal += buyCopper
      reserved.set(item, (reserved.get(item) ?? 0) + 1)
    } else if (canQuoteGear(evidence.binding) || recipes.has(item)) missing++
    else nonMarketPieces++
    return {slot, replaces, item, name, gain, ...evidence,
      ...(evidence.binding === 'unknown' && buyCopper !== null ? {buyableFromListing: true} : {}), sourceKind, source, ...(quest ? {quest} : {}),
      ...(needsLevel ? {needsLevel} : {}), buyCopper, ...(price ? {auction: {src: price.source, house: price.house, ...priceAge(price, now)}} : {}),
      ...(recipes.has(item) ? {craftCopper, ...(craft ? {recipeId: craft.recipeId, reagents: craft.reagents} : {recipeUnavailable: true})} : {}), choice}
  })
  const {character, level, sources} = out
  const unknownSlots = ranked ? [] : out.slots.filter(s => s.current.some(x => !(x.itemLevel > 0))).map(s => s.slot)
  const unpricedPieces = missing + nonMarketPieces
  const pricedPieces = pieces.length - unpricedPieces
  return {character, level, sources, preRaid: {estimate: true, pieces, ...(unknownSlots.length ? {unknownSlots} : {}),
    totalCopper: pricedPieces || (!pieces.length && !unknownSlots.length) ? subtotal : null,
    pricedSubtotalCopper: subtotal, pricedPieces, unpricedPieces, missingPrices: missing, nonMarketPieces,
    recipeSource: 'Owner profession window',
    ...(ranked ? {comparison: 'Captured spec ranks only. Check required levels and weapon compatibility.'} : {}),
    note: 'ForeverLink estimate for priced pieces only. Each uses the cheaper of an auction listing and one craft, excluding labor. Unpriced pieces include non-market rewards. A listing shows availability without confirming bind type. Check stats and availability in game.'}}
}
