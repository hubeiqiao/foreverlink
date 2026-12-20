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

export function preRaidEstimate(out, input, now) {
  if (out.status === 'unknown' || out.upgradeStatus === 'unknown' || !out.slots) return out
  const {snapshot, live, owner, gear, planPrices} = input
  const c = live?.characters?.[owner], saved = snapshot?.characters?.find(row => row.id === owner)
  const facts = vendorFacts(c, saved, snapshot)
  const ranked = !!out.sources.items.spec
  const selected = targets(out.slots, ranked, gear)
  const recipes = recipesForPieces(selected, input, now)
  const wanted = selected.map(row => row.item)
  for (const rows of recipes.values()) for (const x of rows) for (const [item] of x.mats) wanted.push(item)
  const book = planBook(priceBook(c, snapshot, saved, now, 'faction', wanted), planPrices)
  const reserved = new Map()
  let subtotal = 0, missing = 0, nonMarketPieces = 0
  const pieces = selected.map(row => {
    const {item, name, slot, replaces, gain, sourceKind, source, quest, needsLevel} = row
    const bind = facts[item]?.bind
    const binding = bind === 2 ? 'BoE' : bind === 1 ? 'BoP' : 'unknown'
    const price = binding === 'BoE' ? book[item] : null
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
    } else if (binding === 'BoE' || recipes.has(item) || (binding === 'unknown' && !['quest', 'drop'].includes(sourceKind))) missing++
    else nonMarketPieces++
    return {slot, replaces, item, name, gain, binding, sourceKind, source, ...(quest ? {quest} : {}),
      ...(needsLevel ? {needsLevel} : {}), buyCopper, ...(price ? {auction: {src: price.source, house: price.house, ...priceAge(price, now)}} : {}),
      ...(recipes.has(item) ? {craftCopper, ...(craft ? {recipeId: craft.recipeId, reagents: craft.reagents} : {recipeUnavailable: true})} : {}), choice}
  })
  const {character, level, sources} = out
  const unknownSlots = ranked ? [] : out.slots.filter(s => s.current.some(x => !(x.itemLevel > 0))).map(s => s.slot)
  return {character, level, sources, preRaid: {estimate: true, pieces, ...(unknownSlots.length ? {unknownSlots} : {}),
    totalCopper: missing || unknownSlots.length ? null : subtotal,
    pricedSubtotalCopper: subtotal, missingPrices: missing, nonMarketPieces, recipeSource: 'Owner profession window',
    ...(ranked ? {comparison: 'Captured spec ranks only. Check required levels and weapon compatibility.'} : {}),
    note: 'ForeverLink estimate from equipped gear and ranked non-raid sources. Check stats, drop and recipe availability in game. Totals count the cheaper of BoE purchases and one craft per piece, excluding labor, quest and drop costs.'}}
}
