import {craftShopping} from './craft-shopping.mjs'
import {isOneOffTool} from './feasibility.mjs'
import {recipeKey} from './market-impact.mjs'
import {alternativeItems, planBook, priceAge} from './plan-prices.mjs'
import {WUXIAN_SOURCE} from './wuxian-client.mjs'
import {readAgain, steps} from './player-steps.mjs'
import {pricedStation} from './stations.mjs'

const encoder = new TextEncoder()
const brackets = [75, 150, 225, 300]
const factors = {orange: 1, yellow: 1.5, green: 3}
const freshWindow = 'Open your own profession window with ForeverLink enabled to refresh learned recipes, colors and reagent counts.'
// These rise by use. They have no recipe window, crafting route or shopping list.
const gathering = {Fishing: 'fishing', Herbalism: 'picking herbs', Skinning: 'skinning beasts', Lockpicking: 'picking locks'}
const UNKNOWN_GREY_STEP = 5 // starting value
const training = 'Visit the trainer, check available recipes and reopen your profession window before continuing.'
// The last number is the target: "leveling", "leveling 300" or a range such as "leveling 1-300".
const levelingText = /^(?:leveling|levelling|冲级)(?:\s*(?:\d{1,3}\s*(?:[-–—~～到至]|to)\s*)?(\d{1,3}))?$/i
export const levelingRequest = (name, args) => name === 'craft_plan' && typeof args.profession === 'string' && args.profession.trim() &&
  args.item == null && typeof args.recipe === 'string' &&
  !args.focus && levelingText.test(args.recipe.trim())

// Learn can be blank in the client. The captured roster already proves the spell was learned.
function colorAt(row, rank, skillLine, professionZh, ranges) {
  const range = clientRange(row, rank, skillLine, professionZh, ranges)
  // The game shows today's color, not where it ends. Use the client's threshold only when both agree on today.
  if (row.color) return {...row, colorSource: 'observed_in_game', ...(range?.color === row.color ? {until: range.until, thresholds: range.range} : {})}
  return range ? {...row, ...range} : row
}
function clientRange(row, rank, skillLine, professionZh, ranges) {
  const match = ranges.get(row.id ?? row.spell)
  if (!match || (skillLine ? match.skillLine !== skillLine : match.profession !== professionZh) ||
      (row.item && match.item && row.item !== match.item)) return null
  const {learn, yellow, green, grey} = match.skillLevels
  if (![yellow, green, grey].every(n => Number.isSafeInteger(n) && n > 0) ||
      yellow > green || green > grey || (learn && (learn > rank || learn > yellow))) return null
  const color = rank >= grey ? 'grey' : rank >= green ? 'green' : rank >= yellow ? 'yellow' : 'orange'
  return {color, colorSource: 'forever_client_range',
    range: {...match.source, as_of: match.as_of, ...match.skillLevels},
    until: [yellow, green, grey].find(n => n > rank)}
}

// A material used in a nearby band is a relevance hint only. Item level
// and profession skill use different scales. Never use either as a color.
export function levelingShortlist({from, target, rows, missing}, guide, limit) {
  const proximity = new Map(), recipes = new Set(), possible = new Set()
  const learned = new Set(rows.map(row => row.id ?? row.spell))
  const names = new Set(rows.flatMap(row => [row.name, row.nameZh]).filter(Boolean))
  const signature = ids => [...ids].sort((a,b) => a - b).join(',')
  const materials = new Set(rows.map(row => signature(row.mats.map(([id]) => id))))
  for (const band of [...(guide?.bands ?? [])].sort((a, b) => a.from - b.from)) {
    const distance = Math.max(0, band.from - from, from - band.to + 1)
    for (const id of [band.product, ...band.materials]) {
      if (id) proximity.set(id, Math.min(distance, proximity.get(id) ?? Infinity))
    }
    if (band.to <= from || band.from >= target) continue
    if (band.spell && !learned.has(band.spell)) continue
    // The active band may have a translated name and different regional
    // reagents. Verify its page even if there is no local text match.
    if (band.from <= from || band.spell || names.has(band.name)) recipes.add(band.recipeId)
    else if (materials.has(signature(band.materials))) possible.add(band.recipeId)
  }
  for (const id of possible) recipes.add(id)
  const levelingRecipes = [...recipes].slice(0, limit)
  const distance = row => Math.min(...[row.item, ...row.mats.map(([id]) => id)].map(id => proximity.get(id) ?? Infinity))
  const spells = new Map()
  for (const row of missing) {
    const id = row.id ?? row.spell
    if (Number.isSafeInteger(id) && id > 0) spells.set(id, distance(row))
  }
  // For ties or an unavailable guide, retain both ends of legacy lists
  // that may be ordered either lowest or highest skill first.
  const ids = [...spells.keys()]
  const ordered = ids.map((_, i) => i % 2 ? ids.at(-Math.ceil(i / 2)) : ids[i / 2])
  const levelingSpells = ordered.sort((a, b) => spells.get(a) - spells.get(b)).slice(0, limit)
  return {levelingRecipes, levelingSpells, detailLimit: limit}
}

const guideBlocks = {daily_limit: 'ForeverLink has used today\'s shared lookups of the public Forever profession guide.',
  rate_limited: 'The public Forever profession guide asked ForeverLink to wait.'}
function unavailableGuide({reason = 'request_failed', retryAt} = {}) {
  return {reason, why: guideBlocks[reason] ?? 'The public Forever profession guide could not be read. Ask again in about 15 minutes.',
    ...(retryAt ? {retryAt: new Date(retryAt).toISOString()} : {})}
}

// Public guide order for a profession this character has not learned. It never
// carries a quantity, craft count or price, so it cannot be read as a cost.
function guideOutline({skillLine, from: start = 1}, target, catalog, itemName, recipeName) {
  const outline = {src: WUXIAN_SOURCE, as_of: null}
  const {guide} = catalog ?? {}
  const rows = guide?.skillLine === skillLine
    ? guide.bands.filter(b => b.from < target && b.to > start).sort((a, b) => a.from - b.from || a.to - b.to) : []
  if (!rows.length) return {...outline, ...(catalog?.pending
    ? {status: 'pending', why: 'The public Forever profession guide is refreshing. Ask again shortly for the outline.'}
    : guide ? {status: 'unavailable', why: 'The public Forever profession guide has no steps for this range.'}
    : {status: 'unavailable', ...unavailableGuide(catalog?.guideBlock)})}
  const bands = []
  let reached = start, gap = false, room = 12_000
  for (const {from, to, recipeId, spell, name, product, materials} of rows) {
    const item = id => ({item: id, ...(itemName(id) ? {name: itemName(id)} : {})})
    const label = recipeName({id: spell, item: product, name}) || (product && itemName(product))
    const band = {from, to: Math.min(to, target), recipeId, ...(label ? {name: label} : {}),
      ...(product ? {product: item(product)} : {}), materials: materials.map(item)}
    room -= encoder.encode(JSON.stringify(band)).byteLength
    if (room < 0) break
    gap ||= from > reached
    reached = Math.max(reached, band.to)
    bands.push(band)
  }
  const partial = gap || reached < target
  return {...outline, as_of: guide.as_of, url: guide.url, status: partial ? 'partial' : 'known',
    ...(partial ? {why: 'The outline does not cover every skill point up to the target.'} : {}),
    note: 'Public guide order only. Material quantities and total cost are unknown until ' +
      (start > 1 ? 'the profession window is captured.' : 'the profession is learned and its window is captured.'),
    bands}
}

export function levelingPlan({args, prof, skill, roster, review, stock, inventory, stockIncomplete,
  catalog, lookup, professionZh, skillLine, window, observed,
  unlearned, unrecognized, readStep, book, publicPrices, facts, makers, limitOf, costBook, vendorPrice, unconfirmedVendor, itemName, recipeName, recipeStamp, auctionCost, now, stationOf = () => null}) {
  const {rank: from, max} = skill
  const bracket = brackets.find(n => n > from) ?? 300
  const target = Math.min(300, Number(args.recipe.trim().match(levelingText)?.[1] ?? bracket))
  const at = roster?.eventTime
  const leveling = {profession: prof, ...skill, from, to: from, target, steps: [],
    src: roster?.source ?? 'ForeverLink/recipes', as_of: at > 0 && at <= now ? new Date(at * 1000).toISOString() : null}
  const reopen = steps('recipes:' + (prof === 'Mining' ? 'Smelting' : prof))
  const stop = (status, why, nextAction = freshWindow + reopen) => ({
    leveling: {...leveling, status, needsFreshCapture: true, nextAction, why}, why,
    shoppingList: {items: [], totalCopper: null, pricedSubtotalCopper: 0}})
  if (unlearned) {
    const {label, window, primaries, src, as_of} = unlearned
    if (lookup && window) Object.assign(lookup, {outline: true, profession: professionZh})
    Object.assign(leveling, {src, as_of, notLearned: true, skillsCapturedAt: as_of, outline: window
      ? guideOutline(unlearned, target, catalog, itemName, recipeName)
      : {status: 'not_applicable', why: `${label} rises by gathering, so there is no crafting route.`}})
    const slots = primaries.length > 1
      ? `Both slots for the two primary professions are in use (${primaries.join(', ')}), so unlearn one first. ` : ''
    return stop('rank_unknown', `The captured skill list shows this character has not learned ${label}.`,
      `${slots}Learn ${label} from a trainer` + (window ? `, open ${window} once with ForeverLink enabled, then ask again.` + reopen
        : `, then level it by gathering. ${label} has no recipe window to capture.`))
  }
  if (unrecognized) return stop('rank_unknown', 'This is not a recognised profession name.', 'Ask again with the profession name shown in game.')
  const practice = Object.hasOwn(gathering, prof) ? gathering[prof] : null
  if (practice && !from) return stop('rank_unknown', 'No current skill rank was captured.',
    'Log in on this character with ForeverLink enabled. The rank is read automatically.' + steps('login'))
  if (!from || from > 300) return stop('rank_unknown', 'No current profession skill was captured.')
  if (target <= from) return {leveling: {...leveling, status: from === 300 ? 'at_cap' : 'target_reached'},
    shoppingList: {items: [], totalCopper: 0}}
  if (practice) {
    const why = `This skill rises by ${practice}, so there is no crafting route or shopping list.`
    return {leveling: {...leveling, src: skill.rank_source, as_of: skill.rank_as_of, status: 'not_applicable', why,
      outline: {status: 'not_applicable', why},
      nextAction: !max || max > from ? `Keep ${practice} to raise it from ${from}` + (max ? `. The current cap is ${max}.` : '.')
        : prof === 'Lockpicking' ? `The rank is at its cap of ${max}. Gain a character level, then keep ${practice}.`
          : `Visit a trainer to raise the cap of ${max}, then keep ${practice}.`}, why,
    shoppingList: {items: [], totalCopper: null, pricedSubtotalCopper: 0}}
  }
  if (max && max <= from) return stop('route_incomplete', 'The captured training limit has been reached.', training)
  if (!roster && skillLine) {
    // The rank alone still places the character in the public guide.
    if (lookup) Object.assign(lookup, {outline: true, profession: professionZh})
    leveling.outline = guideOutline({skillLine, from}, target, catalog, itemName, recipeName)
    return stop('needs_capture', 'The learned recipe list has not been captured. The outline starts from the known rank.',
      readStep ?? `Open ${window} in game once, wait for the recipe list, then ask again.` + reopen)
  }
  if (!roster || !(at > 0) || at > now) {
    return stop('needs_capture', 'The learned recipe list is missing or has no usable date.')
  }
  // Learned recipes stay learned. Only the observed colors age.
  const recent = now - at < 86400
  if (!recent) leveling.recipeListNote = `The recipe list is from ${leveling.as_of.slice(0, 10)}. A recipe learned since then is not compared.`
  const rows = roster.data.recipes
  if (!rows.length) return stop('route_incomplete', 'No learned recipes were captured.', training + reopen)
  // Leveling repeats one craft. Name what cannot be repeated, so its absence is not read as "not learned".
  const once = r => isOneOffTool(r.item, r.name, r.nameZh) ? 'one_off_tool' : limitOf(r, prof) ? 'cooldown' : null
  const leftOut = rows.filter(r => r.color !== 'grey' && once(r))
  if (leftOut.length) leveling.notRepeatable = leftOut.slice(0, 5).map(r =>
    ({recipeId: r.id ?? r.spell ?? null, name: recipeName(r) || itemName(r.item), reason: once(r)}))
  const eligible = rows.filter(r => !once(r) && !review.outdated.has(recipeKey(r)) &&
    r.mats?.length && r.mats.every(m => m?.[0] > 0 && Number.isSafeInteger(m[1]) && m[1] > 0))
  const ranges = new Map((catalog?.ranges ?? []).map(r => [r.spell, r]))
  // A newer SavedVariables roster may have no color column. Only reuse
  // the live window's color at this exact skill and for the same spell.
  const fresh = observed?.data?.rank === from && observed.eventTime > now - 86400 && observed.eventTime <= now &&
    (!observed.data.skillLine || !roster.data.skillLine || observed.data.skillLine === roster.data.skillLine)
  const colors = new Map(fresh ? observed.data.recipes.filter(r => r.color && (r.id || r.spell))
    .map(r => [r.id ?? r.spell, r]) : [])
  const resolved = eligible.map(row => {
    const prior = colors.get(row.id ?? row.spell)
    const sameProduct = prior && (!prior.item || !row.item || prior.item === row.item)
    const current = recent && roster.data.rank === from && row.color
    const color = current || (sameProduct ? prior.color : undefined)
    const r = color ? {...row, color, colorAsOf: new Date((current ? at : observed.eventTime) * 1000).toISOString()}
      : {...row, color: undefined}
    return colorAt(r, from, roster.data.skillLine, professionZh, ranges)
  })
  const missing = resolved.filter(r => !r.color)
  // Green is the last color before grey. Without the skill where it ends, one recipe would seem to reach any target.
  const usable = resolved.filter(r => Object.hasOwn(factors, r.color))
  const endless = usable.length && usable.every(r => r.color === 'green') ? usable.filter(r => !r.until) : []
  if (lookup) Object.assign(lookup, {from, target, rows: resolved, missing: [...missing, ...endless], skillLine: roster.data.skillLine, profession: professionZh})
  const guide = catalog?.guide
  const band = guide?.bands.find(b => b.from <= from && from < b.to)
  // A guide recipe ID is not a game spell ID. Only an exact page mapping
  // can associate the guide with a learned recipe, including an observed one.
  const guided = band && resolved.find(row => {
    const page = ranges.get(row.id ?? row.spell)
    return page?.recipeId === band.recipeId && page.skillLine === guide.skillLine &&
      (!row.item || !page.item || page.item === row.item)
  })
  const agrees = guided?.color && band.color ? guided.color === band.color : null
  if (guided && agrees === false) leveling.guideWarning = 'Guide color differs from the current in-game color or client thresholds.'
  if (missing.length) {
    leveling.partial = true
    leveling.missingColors = missing.length
    leveling.why = catalog?.pending ? 'Forever client skill ranges are refreshing. Retry shortly.'
      : 'Some colors lack a fresh observation or a matching Forever client range within the lookup limit.'
  }
  const candidates = usable
  // The public order names recipes a trainer still has to teach. It is no proof of what this character can make.
  const outline = () => Object.assign(leveling, {outline: guideOutline({skillLine: roster.data.skillLine ?? skillLine, from}, target, catalog, itemName, recipeName)})
  if (!candidates.length) {
    if (missing.length) return stop('needs_capture', leveling.why, catalog?.pending ? 'Retry shortly.' : undefined)
    outline()
    return stop('route_incomplete', 'No usable non-grey learned recipe with complete reagents can advance this skill.', training)
  }

  const tier = Math.min(...candidates.map(r => factors[r.color]))
  const preferred = agrees && factors[guided.color] === tier
  if (preferred) candidates.sort((a, b) => Number(b === guided) - Number(a === guided))
  // Compare equal quantities. Stop at a known color transition and reprice
  // before crossing it. A shorter alternative cannot truncate a verified band.
  const stopAt = preferred ? [guided.until ?? Infinity, band.to]
    : candidates.filter(r => factors[r.color] === tier && r.until).map(r => r.until)
  // An unknown grey point allows only a short step: a few points, then look at the color again.
  const greyUnknown = tier === factors.green && !stopAt.length
  const to = Math.min(target, bracket, max || 300, ...stopAt, ...(greyUnknown ? [from + UNKNOWN_GREY_STEP] : []))
  const craftsOf = r => Math.ceil((to - from) * factors[r.color])
  const prices = costBook(planBook(book, publicPrices), facts)
  const shop = (mats, quantity) => craftShopping({mats, quantity, basketOnly: true,
    stockIncomplete, makers, stock, itemName, recipeName, recipeStamp, book: prices, auctionCost,
    vendorPrice: item => vendorPrice(facts[item], prices[item]), vendorStamp: item => facts[item].buyStamp ?? {src: 'DungeonsForeverProf vendor catalog (unverified for Forever)', as_of: null}})
  const basket = r => shop(r.mats, craftsOf(r))
  // A recipe that needs a placed object also costs that object, so it only wins when the whole step is still cheaper.
  const beside = r => {
    const station = stationOf(r)
    return station && pricedStation(station, (item, need) => shop([[item, need]], 1).shoppingList.totalCopper)
  }
  // Compare complete baskets, including owned intermediates and actual depth. An unpriced basket never costs zero.
  // Yellow competes with orange at its extra crafts. Green gains are too uncertain, so it counts only without them.
  const widest = Math.max(tier, factors.yellow)
  let best, chosen, spent
  const alternatives = new Set()
  for (const r of candidates.toSorted((a, b) => factors[a.color] - factors[b.color])) {
    if (factors[r.color] > widest || (r.until && r.until < to)) continue
    // Next to a green recipe with a known end, one without it proves nothing about this step.
    if (r.color === 'green' && !r.until && !greyUnknown && r !== guided) continue
    const candidate = basket(r)
    const {items, unpriced} = candidate.shoppingList
    for (const row of [...(unpriced ?? []), ...items]) {
      if (row.source !== 'vendor') alternatives.add(row.item)
    }
    const station = beside(r), total = (candidate.shoppingList.totalCopper ?? Infinity) + (station ? station.costCopper ?? Infinity : 0)
    if (!chosen || total < spent) {
      best = r
      spent = total
      chosen = candidate
      if (spent === 0) break
    }
  }
  const partial = to < target
  const covered = preferred && best === guided
  if (covered && missing.length) {
    if (!partial) delete leveling.partial
    leveling.why = 'The current guide step is verified. Some alternative recipes could not be compared.'
  }
  if (!publicPrices && chosen.shoppingList.totalCopper !== 0) alternativeItems.set(leveling, alternatives)
  Object.assign(leveling, {to, status: partial ? 'route_incomplete' : 'estimate',
    steps: [{from, to, recipeId: best.id ?? best.spell ?? null, name: recipeName(best) || itemName(best.item),
      learned: true, color: best.color, colorSource: best.colorSource, crafts: craftsOf(best), ...(beside(best) ? {station: beside(best)} : {}),
      ...(best === guided ? {guideCheck: {url: guide.url, as_of: guide.as_of, recipeId: band.recipeId,
        from: band.from, to: band.to, color: band.color, agrees}} : {}),
      ...(best.range ? {range: best.range} : {colorAsOf: best.colorAsOf, ...(best.thresholds ? {thresholds: best.thresholds} : {})}),
      ...(greyUnknown ? {greyAt: null, why: 'Green gives skill only until the recipe turns grey, and that point is not known. Never plan more points with it.'} : {})}], trainAt: partial && max === to ? [to] : [],
    needsFreshCapture: missing.length > 0 && !covered,
    nextAction: partial && (to === bracket || to === max) ? training : 'Reopen the profession window when skill or color changes and recalculate before buying more.',
    assumptions: 'Current color only. Estimated crafts per point are 1 orange, 1.5 yellow or 3 green. Recheck at color changes. Skill gains are estimates. Training fees excluded.'})
  if (partial && tier === factors.green) outline()
  const {shoppingList, craftSteps, stockUsed} = chosen
  for (const row of shoppingList.items) if (row.source === 'auction') Object.assign(row, priceAge(prices[row.item], now))
  shoppingList.stockUsed = stockUsed.map(({item, quantity}) => {
    const have = stock(item)
    const bags = Math.min(quantity, have.bags), bank = Math.min(quantity - bags, have.bank)
    return {item, name: itemName(item), quantity, bags, bank, alts: quantity - bags - bank}
  })
  shoppingList.pricedSubtotalCopper = shoppingList.items.reduce((sum, x) => sum + x.totalCopper, 0)
  const upside = unconfirmedVendor(shoppingList.items.filter(x => x.source === 'auction').map(x => [x.item, x.quantity, x.totalCopper]),
    shoppingList.totalCopper, facts, prices)
  if (upside) shoppingList.unconfirmedVendor = upside
  if (partial) shoppingList.totalCopper = null
  return {leveling, inventory, shoppingList, intermediates: craftSteps}
}
