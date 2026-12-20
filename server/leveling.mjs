import {craftShopping} from './craft-shopping.mjs'
import {recipeKey} from './market-impact.mjs'
import {alternativeItems, planBook, priceAge} from './plan-prices.mjs'

const brackets = [75, 150, 225, 300]
const factors = {orange: 1, yellow: 1.5, green: 3}
const freshWindow = 'Open your own profession window with ForeverLink enabled to refresh learned recipes, colors and reagent counts.'
const training = 'Visit the trainer, check available recipes and reopen your profession window before continuing.'
export const levelingRequest = (name, args) => name === 'craft_plan' && typeof args.profession === 'string' && args.profession.trim() &&
  args.item == null && typeof args.recipe === 'string' &&
  !args.focus && /^(?:leveling|levelling|冲级)(?:\s+\d{1,3})?$/i.test(args.recipe.trim())

export function levelingPlan({args, prof, skill, roster, review, timers, stock, inventory, stockIncomplete,
  book, publicPrices, facts, makers, itemName, recipeName, recipeStamp, auctionCost, now}) {
  const {rank: from, max} = skill
  const bracket = brackets.find(n => n > from) ?? 300
  const target = Math.min(300, Number(args.recipe.trim().split(/\s+/)[1] ?? bracket))
  const at = roster?.eventTime
  const leveling = {profession: prof, ...skill, from, to: from, target, steps: [],
    src: 'ForeverLink/recipes', as_of: at > 0 && at <= now ? new Date(at * 1000).toISOString() : null}
  const stop = (status, why, nextAction = freshWindow) => ({
    leveling: {...leveling, status, needsFreshCapture: true, nextAction}, why,
    shoppingList: {items: [], totalCopper: null, pricedSubtotalCopper: 0}})
  if (!from || from > 300) return stop('rank_unknown', 'No current profession skill was captured.')
  if (target <= from) return {leveling: {...leveling, status: from === 300 ? 'at_cap' : 'target_reached'},
    shoppingList: {items: [], totalCopper: 0}}
  if (max && max <= from) return stop('route_incomplete', 'The captured training limit has been reached.', training)
  if (!roster || !(at > 0) || at > now || now - at >= 86400 || roster.data.rank !== from) {
    return stop('needs_capture', 'Recipe colors are missing, stale or from a different skill rank.')
  }
  const rows = roster.data.recipes
  if (!rows.length) return stop('route_incomplete', 'No learned recipes were captured.', training)
  if (!rows.some(r => r.color)) return stop('needs_capture', 'No recipe difficulty colors were captured.')

  // A single window cannot reveal future skill thresholds. Budget only the
  // current training bracket at today's color and flag any remaining target.
  const to = Math.min(target, bracket, max || 300)
  const candidates = rows.filter(r => Object.hasOwn(factors, r.color) && !review.outdated.has(recipeKey(r)) &&
    r.mats?.length && r.mats.every(m => m?.[0] > 0 && Number.isSafeInteger(m[1]) && m[1] > 0) &&
    !timers.recipe(r, prof).lastSeen)
  if (!candidates.length) {
    if (rows.some(r => !r.color)) return stop('needs_capture', 'Some recipes have no observed difficulty.')
    return stop('route_incomplete', 'No usable non-grey learned recipe with complete reagents can advance this skill.', training)
  }

  const tier = Math.min(...candidates.map(r => factors[r.color]))
  const crafts = Math.ceil((to - from) * tier)
  const prices = planBook(book, publicPrices)
  const basket = r => craftShopping({mats: r.mats, quantity: crafts, basketOnly: true,
    stockIncomplete, makers, stock, itemName, recipeName, recipeStamp, book: prices, auctionCost,
    vendorPrice: item => facts[item]?.buy, vendorStamp: {src: 'Owner vendor observations', as_of: null}})
  // Compare complete baskets at the best observed color, including owned
  // intermediates and actual depth. An unpriced basket never costs zero.
  let best, chosen
  const alternatives = new Set()
  for (const r of candidates) {
    if (factors[r.color] !== tier) continue
    const candidate = basket(r)
    const {items, unpriced} = candidate.shoppingList
    for (const row of [...(unpriced ?? []), ...items]) {
      if (row.source !== 'vendor') alternatives.add(row.item)
    }
    if (!chosen || (candidate.shoppingList.totalCopper ?? Infinity) < (chosen.shoppingList.totalCopper ?? Infinity)) {
      best = r
      chosen = candidate
      if (chosen.shoppingList.totalCopper === 0) break
    }
  }
  const partial = to < target
  if (!publicPrices && chosen.shoppingList.totalCopper !== 0) alternativeItems.set(leveling, alternatives)
  Object.assign(leveling, {to, status: partial ? 'route_incomplete' : 'estimate',
    steps: [{from, to, recipeId: best.id ?? best.spell ?? null, name: recipeName(best) || itemName(best.item),
      learned: true, color: best.color, crafts}], trainAt: partial && max === to ? [to] : [],
    needsFreshCapture: rows.some(r => !r.color),
    nextAction: partial ? training : 'Reopen the profession window when skill or color changes and recalculate before buying more.',
    assumptions: 'Current color only. Estimated crafts per point are 1 orange, 1.5 yellow or 3 green. Future colors and skill gains are unknown. Training fees excluded.'})
  const {shoppingList, craftSteps, stockUsed} = chosen
  for (const row of shoppingList.items) if (row.source === 'auction') Object.assign(row, priceAge(prices[row.item], now))
  shoppingList.stockUsed = stockUsed.map(({item, quantity}) => {
    const have = stock(item)
    const bags = Math.min(quantity, have.bags), bank = Math.min(quantity - bags, have.bank)
    return {item, name: itemName(item), quantity, bags, bank, alts: quantity - bags - bank}
  })
  shoppingList.pricedSubtotalCopper = shoppingList.items.reduce((sum, x) => sum + x.totalCopper, 0)
  if (partial) shoppingList.totalCopper = null
  return {leveling, inventory, shoppingList, intermediates: craftSteps}
}
