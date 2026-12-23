// Shared auction arithmetic: what an own listing costs per unit, how much of a market one player can expect,
// and how far a daily price series has moved. Pure functions over observed numbers, prices in copper.

const DAY = 86_400
const positive = n => Number.isFinite(n) && n > 0
export const round2 = n => Math.round(n * 100) / 100
export const dayOf = seconds => Math.floor(seconds / DAY)

// Own listings. The client has reported buyoutAmount both per unit and for the whole auction, so each stack is
// read against evidence. A post counts for one auction's life plus slack.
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
