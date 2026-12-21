// Carry only the public IDs and a local rerender function across the existing
// market lookup. The archived inventory never leaves the character's account.
const pending = new WeakMap()
// Compare equally difficult recipes in the same bounded lookup. Keep the
// alternative baskets out of the response and the player's shopping list.
export const alternativeItems = new WeakMap()
export const priceRequest = result => pending.get(result)
export function bindPlanPrices(result, ids, render, requestLimit) {
  pending.set(result, {ids: [...new Set(ids)], render, requestLimit})
  return result
}

export function applyPlanPrices(result, header, houses) {
  const plan = pending.get(result)
  if (!plan) return result
  const house = houses.find(h => h.house === 'faction' && h.selection && h.selection !== 'assumed' && h.ownScanAgrees !== false)
  if (!house) return result
  const prices = {}
  for (const row of house.items ?? []) {
    if (row.preferred !== 'publicMarket') continue
    const quantity = row.totalQuantity ?? row.quantity
    // Public summaries do not expose individual stacks. Budget at the
    // quantity-weighted median, and never extrapolate beyond known supply.
    if (!(row.median > 0 && quantity > 0)) continue
    prices[row.item] = {house: 'faction', kind: 'lowest', copper: row.median, depth: [[row.median, quantity]],
      source: header.source, seen: row.as_of ?? house.as_of, stale: row.stale ?? house.stale, estimate: 'public_median'}
  }
  return Object.keys(prices).length ? plan.render(prices) : result
}

export function planBook(book, publicPrices) {
  const prices = {}
  for (const [id, row] of Object.entries(book)) {
    if (row.house !== 'faction' || row.kind !== 'lowest' || !row.current || !row.seen) continue
    prices[id] = row.depth?.length || !(row.unitsAtLowest > 0) ? row : {...row, depth: [[row.copper, row.unitsAtLowest]]}
  }
  return Object.assign(prices, publicPrices)
}

export function priceAge(price, now) {
  const seen = price?.seen
  const time = Date.parse(seen) / 1000
  return {as_of: seen ?? null, ageSeconds: seen?.includes('T') && time <= now ? Math.round(now - time) : null,
    ...(price.ageDays != null ? {ageDays: Math.floor(price.ageDays)} : {}),
    ...(price.estimate ? {estimate: price.estimate} : {}), ...(price.stale ? {stale: true} : {})}
}
