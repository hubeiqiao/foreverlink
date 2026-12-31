import {appliedSpell, enchantSlot, optionCost, orderEnchantOptions, primaryStat, singleStat, supportedEnchantSlot, thriftyOrder, UNKNOWN_EFFECT} from './enchant-effects.mjs'
import {auctionCost, characterCashObservation, characterLevelObservation, priceBook, reagentQuantity, recipeReview, recipeSets, skillRank} from './live-tools.mjs'
import {SCHEMATIC_NOTE} from './feasibility.mjs'
import {recipeKey} from './market-impact.mjs'
import {AUCTION_ITEM_LIMIT, validAuctionItem} from './public-auctions.mjs'
import {REFERENCE_CREDIT, REFERENCE_LINK, REFERENCE_SOURCE} from './reference-prices.mjs'
import {CN_AUCTION_MAX_AGE, CN_AUCTION_SOURCE, CN_AUCTION_STALE, wuxianAuctionSlot} from './wuxian-auctions.mjs'

const iso = seconds => seconds > 0 && seconds < 1e11 ? new Date(seconds * 1000).toISOString() : null
const unknown = {status: 'unknown', copper: null, as_of: null, why: 'No dated price for this quantity.'}
const professions = {333: 'Enchanting', 202: 'Engineering'}
export const enchantGroups = summary => [...(summary?.enchanted ?? []), ...(summary?.unenchanted ?? [])]
  .sort((a, b) => Number(b.slot === 18) - Number(a.slot === 18) || Number(b.slot === 2) - Number(a.slot === 2))

// Gear below level 60 is soon replaced, so only a quarter of the cash counts there.
export function enchantBudget({snapshot, live, owner}) {
  const char = snapshot?.characters?.find(row => row.id === owner), player = live?.characters?.[owner]
  const [cash] = characterCashObservation(snapshot, char, player)
  if (cash === null) return null
  const {level} = characterLevelObservation(char, player)
  const leveling = level > 0 && level < 60
  const limit = leveling ? cash / 4 : cash
  return {cash, leveling, limit, thrifty: limit < 25 * 10000}
}

export function enchantRequest(summary, input) {
  const slots = [...new Set(enchantGroups(summary).map(row => row.slotKey).filter(supportedEnchantSlot))]
  if (!slots.length) return null
  const player = input.live?.characters?.[input.owner]?.sections
  const primary = primaryStat(player?.player?.data?.class ?? input.snapshot?.characters?.[0]?.job, player?.talents?.data)
  return {enchantSlots: slots, primary, ...(enchantBudget(input)?.thrifty ? {thrifty: true} : {}), cn: (input.snapshot?.region ?? input.live?.region)?.toUpperCase() === 'CN'}
}

// A crowded page keeps what an option does and costs. Its reagent rows come back when the player asks for one slot.
export const COMPACT_NOTE = 'Reagent rows are left out to fit. Pass slot for the materials of one slot.'
const knownPrice = price => price?.copper > 0 ? price : null
export function compactOption({kind, spell, name, item, effect, effectText, comparison, profession, recipeKnown, canCraft,
  productPrice, reagents, reagentCost, reagentCostCopper, src, as_of}) {
  return {kind, spell, name, ...(item ? {item} : {}), ...(effect ? {effect: {...effect}} : {effectText}), ...(comparison ? {comparison} : {}), profession,
    ...(recipeKnown == null ? {} : {recipeKnown}), ...(canCraft == null ? {} : {canCraft}), ...(knownPrice(productPrice) ? {productPrice} : {}), reagentCostCopper,
    ...(knownPrice(reagentCost) ? {reagentCostBasis: reagentCost.basis, reagentCostAsOf: reagentCost.as_of, reagentCostSource: reagentCost.source, ...(reagentCost.stale ? {reagentCostStale: true} : {})} : {}), ...(reagentCost.scope ? {scope: reagentCost.scope, credit: REFERENCE_CREDIT, link: REFERENCE_LINK} : {}), reagentsOmitted: reagents.length, src, as_of}
}
// The enchant summary holds the full record of each applied enchant, so a worn item only names it.
export const LEAN_NOTE = 'Stats and sources of worn items are left out to fit. Pass slot for one slot in full.'
export function compactWorn({enchant, itemLevelSource, quality, requiredLevel, ...row}, lean) {
  if (lean) for (const key of ['stats', 'source', 'clientSource', 'armor']) delete row[key]
  const {id, name, effectText} = enchant ?? {}
  return {...row, ...(enchant === undefined ? {} : {enchant: id ? {id, name: name ?? effectText} : enchant}),
    ...(itemLevelSource && itemLevelSource !== row.src ? {itemLevelSource} : {})}
}
export const compactApplied = ({text, source, ...enchant}) => ({...enchant, ...(source && !enchant.src ? {source} : {}), ...(text && text !== enchant.effectText ? {text} : {})})
// The price lookup still needs the reagents that a compact page leaves out.
const fullOptions = new WeakMap()
export const keepOptions = (result, lists) => fullOptions.set(result, lists)

// Rebuild through the normal response budget and redaction path after one market read.
const queries = new WeakMap()
export const enchantPriceRequest = result => queries.get(result)
export function bindEnchantPrices(result, requestLimit, render, thrifty = false) {
  const shown = (fullOptions.get(result) ?? enchantGroups(result.structuredContent.enchants).map(row => row.options ?? []))
    .map(options => options.flatMap(option => versions.get(option) ?? [option]))
  const groups = shown.map(options => thrifty ? thriftyOrder(options) : options)
  const items = []
  for (let rank = 0; rank < Math.max(0, ...groups.map(group => group.length)); rank++) {
    const options = groups.map(group => group[rank]).filter(Boolean)
    for (const option of options) if (option.productPrice?.status === 'unknown') items.push(option.item)
    for (const option of options) for (const row of option.reagents) if (row.cost.status === 'unknown') items.push(row.item)
    if (new Set(items).size >= AUCTION_ITEM_LIMIT) break
  }
  const ids = [...new Set(items.filter(validAuctionItem))].slice(0, AUCTION_ITEM_LIMIT)
  if (ids.length) queries.set(result, {ids, requestLimit, render})
  return result
}

function quoteFor({snapshot, live, owner, reference, enchantMarket}, now, ids) {
  const char = snapshot?.characters?.find(row => row.id === owner)
  const player = live?.characters?.[owner]
  const region = (snapshot?.region ?? live?.region)?.toUpperCase()
  const book = priceBook(player, snapshot, char, now, 'faction', ids)
  const slot = wuxianAuctionSlot(enchantMarket?.key)
  const side = player?.sections?.player?.data?.faction ?? char?.faction
  const matched = region === 'CN' && slot && slot.side === side?.toLowerCase() &&
    enchantMarket.region?.toLowerCase() === 'cn' && enchantMarket.house === 'faction' &&
    enchantMarket.selection === 'detected from your scan' && enchantMarket.ownScanAgrees !== false
  return (item, count) => {
    const p = book[item]
    if (p?.house === 'faction' && p.current && !p.stale && Date.parse(p.seen) <= now * 1000) {
      const copper = p.unitsAtLowest >= count ? p.copper * count : auctionCost(p, count)
      if (p.kind === 'lowest' && copper > 0) return {copper, source: p.source, as_of: p.seen, basis: p.estimate ? 'own scan, lowest price only' : 'own scan', house: 'faction'}
    }
    const row = matched && enchantMarket.current?.[item]
    const age = now * 1000 - row?.observedAt
    if (row?.median > 0 && row.quantity >= count && age >= 0 && age <= CN_AUCTION_MAX_AGE) {
      return {copper: row.median * count, source: CN_AUCTION_SOURCE, as_of: new Date(row.observedAt).toISOString(),
        basis: 'public median estimate', house: slot.key, link: slot.link, ...(age > CN_AUCTION_STALE ? {stale: true} : {})}
    }
    if (region === 'US' || region === 'EU') {
      const ref = reference?.full(item)
      if (ref?.region === region && ref.marketValue > 0 && Date.parse(ref.as_of) <= now * 1000) {
        return {copper: ref.marketValue * count, source: REFERENCE_SOURCE, as_of: ref.as_of, basis: 'region reference',
          region, scope: ref.scope, credit: REFERENCE_CREDIT, link: REFERENCE_LINK, ...(ref.stale ? {stale: true} : {})}
      }
    }
    return unknown
  }
}

function totalCost(lines) {
  if (!lines.length || !lines.every(row => row.cost.copper > 0)) return unknown
  const costs = lines.map(row => row.cost)
  const sources = [...new Set(costs.map(row => row.source))]
  const reference = costs.find(row => row.scope)
  return {...(reference ? {scope: reference.scope, region: reference.region} : {}), copper: costs.reduce((sum, row) => sum + row.copper, 0), source: sources.join(' + '),
    as_of: costs.map(row => row.as_of).sort()[0], basis: [...new Set(costs.map(row => row.basis))].join(' + '),
    ...(costs.some(row => row.stale) ? {stale: true} : {})}
}

function recipesFor(input, player, char) {
  const sets = recipeSets(player, char)
  const rows = new Map()
  for (const recipe of input.enchantCatalog?.recipes ?? []) {
    const slot = enchantSlot(recipe.name, recipe.skillLine)
    if (slot && validAuctionItem(recipe.spell) && recipe.effectVerified !== false) rows.set(recipe.spell, {...recipe, slot})
  }
  // Captures use the spell ID in both the addon's id field and the saved roster's spell field.
  for (const [prof, set] of Object.entries(sets)) {
    const skillLine = set.data.skillLine ?? Number(Object.keys(professions).find(id => professions[id] === prof))
    if (!professions[skillLine]) continue
    for (const row of set.data.recipes ?? []) {
      const spell = row.id ?? row.spell ?? (row.item && [...rows.values()].find(recipe =>
        recipe.product?.item === row.item && [row.name, row.nameZh].includes(recipe.name))?.spell)
      const remote = rows.get(spell)
      if (!validAuctionItem(spell) || remote && remote.skillLine !== skillLine) continue
      const slot = remote?.slot ?? enchantSlot(row.nameZh ?? row.name, skillLine)
      if (!slot) continue
      const product = validAuctionItem(row.item) ? {item: row.item, name: row.name} : remote?.product
      rows.set(spell, {...remote, spell, slot, skillLine, name: remote?.name ?? row.nameZh ?? row.name,
        product, capture: row, roster: set})
    }
  }
  return [...rows.values()].map(recipe => {
    const {skillLine, capture, roster, skillLevels, spell, product} = recipe
    const prof = professions[skillLine]
    const skills = player?.sections?.skills
    const skill = skills?.data?.skills?.find(row => row.skillLine === skillLine || row.name === prof || (recipe.profession && row.name === recipe.profession))
    const observation = skillRank(player, prof, roster ?? sets[prof])
    const rank = observation.rank ?? skill?.rank ?? null
    const learnedAt = skillLevels?.learn ?? null
    const absent = skills?.data?.skills && !skill && (!roster || skills.eventTime >= roster.eventTime)
    const complete = sets[prof]?.source === 'savedvariables:DungeonsForeverProf' &&
      Object.values(char?.savedRecipes?.professions ?? {}).some(saved =>
        saved.complete && saved.observedAt === sets[prof].eventTime && (saved.name === prof || saved.skillLine === skillLine))
    const recipeKnown = capture ? true : complete ? false : null
    const canCraft = absent || recipeKnown === false || (rank != null && learnedAt && rank < learnedAt) ? false
      : capture && rank != null && learnedAt ? true : null
    const mats = capture ? capture.mats : recipe.reagents?.map(row => [row.item, row.qty])
    const effectText = capture?.effectText || recipe.effectText
    const skillAt = observation.rank_as_of ?? iso(skills?.eventTime)
    return {...recipe, prof, canCraft, recipeKnown, rank, skillAt, learnedAt, effectText: effectText || UNKNOWN_EFFECT, effect: singleStat(effectText),
      raw: {spell, item: product?.item, name: recipe.nameEn ?? recipe.name, mats}}
  })
}

// Several recipes can give one effect on one slot. Show the cheapest, and price every version before choosing.
const versions = new WeakMap()
export function cheapestPerEffect(summary) {
  for (const group of enchantGroups(summary)) {
    const effects = Map.groupBy(group.options ?? [], option => option.effect ? JSON.stringify(option.effect)
      : option.effectText === UNKNOWN_EFFECT ? option : option.effectText)
    if (group.options) group.options = [...effects.values()].map(rows => {
      const best = rows.reduce((a, b) => optionCost(b) < optionCost(a) ? b : a)
      versions.set(best, rows)
      return best
    })
  }
}

function comparison(current, next) {
  if (!current || !next || current.unit !== next.unit || current.stat !== next.stat) return null
  return next.amount > current.amount ? 'higher amount of the same stat' : null
}

export function addEnchantOptions(summary, targets, input, now, itemName, job, lang) {
  const {live, owner, snapshot, db, enchantCatalog} = input
  const player = live?.characters?.[owner]
  const char = snapshot?.characters?.find(row => row.id === owner)
  const primary = primaryStat(job, player?.sections?.talents?.data)
  const budget = enchantBudget(input)
  const recipes = recipesFor(input, player, char).filter(row => targets.some(t => t.slotKey === row.slot))
  if (enchantCatalog?.pending || enchantCatalog?.partial) summary.optionsStatus = enchantCatalog.pending ? 'pending' : 'partial'
  if (!recipes.length) {
    if (!enchantCatalog?.recipes?.length) {
      summary.optionsStatus ??= 'unknown'
      summary.reagentNote = 'reagents unknown, check in game'
    }
    return
  }
  const {outdated} = recipeReview(recipes.map(row => row.raw), input, now)
  const ids = recipes.flatMap(row => [row.product?.item, ...(row.raw.mats ?? []).map(m => m[0])]).filter(validAuctionItem)
  const quote = quoteFor(input, now, [...new Set(ids)])
  for (const {slotKey, group, target} of targets) {
    const applied = group.enchant
    const candidates = recipes.filter(row => row.slot === slotKey)
    // The ID on an item link is an application, not the Engineering craft spell.
    // This is the same item-use mapping as companion/name_catalog.py.
    const sniper = slotKey === 'ranged' && applied?.id === 664
    const named = applied && candidates.find(row => sniper ? row.product?.item === 10548
      : row.name === applied.text || row.name === applied.name)
    const spell = applied && !named && !sniper && !applied.effect && appliedSpell(db, applied.id, slotKey)
    const current = named || (spell && candidates.find(row => row.spell === spell))
    if (current?.source && !applied.effect && current.effect) {
      if (spell || sniper) applied.idMatchNote = 'Application ID mapping unverified for Forever.'
      applied.name ??= current.name
      Object.assign(applied, {effect: {...current.effect, src: current.source.name, as_of: current.as_of},
        effectText: current.effectText, effectSource: current.source.url, effectAsOf: current.as_of})
    }
    const options = []
    for (const recipe of candidates) {
      const {effect, effectText, skillLine, learnedAt, product, raw, capture, roster} = recipe
      const scope = slotKey === 'ranged'
      if (scope && !validAuctionItem(product?.item)) continue
      let upgrade
      if (applied) {
        if (recipe === current || recipe.spell === spell) continue
        upgrade = comparison(applied.effect, effect)
        // Explicitly requested cross-stat comparison. A crit percentage is not a damage delta.
        const fromSniper = sniper || current?.product?.item === 10548 ||
          [applied.name, applied.text].some(text => ['狙击瞄准镜', 'Sniper Scope'].includes(text))
        if (scope && fromSniper && product.item === 279272 && effect?.stat === 'crit' && effect.unit === 'percent' &&
            (!applied.effect || applied.effect.stat === 'damage')) {
          upgrade = `Sniper Scope replacement: ${effect.amount}% critical strike, not hit, instead of flat damage. It does not replace lost hit. DPS gain unverified.`
        }
        if (!upgrade) continue
      }
      const source = recipe.source?.name ?? roster?.source
      const capturedAt = iso(roster?.eventTime)
      const reagentSource = capture ? roster.source : source
      const reagentTime = capture ? capturedAt : recipe.as_of
      const complete = raw.mats?.length && raw.mats.every(m => validAuctionItem(m[0]) && reagentQuantity(m)) &&
        !outdated.has(recipeKey(raw))
      const reagents = complete ? raw.mats.map(([item, count]) => {
        const clientName = recipe.reagents?.find(r => r.item === item)?.name
        const name = lang === 'zh' && clientName ? clientName : itemName(item) ?? clientName
        return {item, count, ...(name ? {name} : {}), src: reagentSource, as_of: reagentTime, cost: quote(item, count)}
      }) : []
      const reagentCost = totalCost(reagents)
      options.push({kind: scope ? 'scope' : 'enchant', target, spell: recipe.spell,
        name: lang === 'en' ? recipe.nameEn ?? capture?.name ?? recipe.name : recipe.name,
        ...(recipe.recipeId ? {recipeId: recipe.recipeId, recipeUrl: recipe.source.url, clientBuild: recipe.source.clientBuild} : {}),
        src: source, as_of: recipe.as_of ?? capturedAt, ...(effect ? {effect} : {}), effectText,
        ...(capture?.effectText ? {effectSource: roster.source, effectAsOf: capturedAt} : {}),
        ...(upgrade ? {comparison: upgrade} : {}),
        profession: recipe.prof, skillLine, learnedAt, skill: recipe.rank, skillAsOf: recipe.skillAt,
        recipeKnown: recipe.recipeKnown, ...(capture ? {learnedAsOf: capturedAt} : {}), canCraft: recipe.canCraft,
        ...(recipe.schematic ? {schematic: recipe.schematic} : {}),
        ...(product ? {item: product.item, productKind: scope ? 'scope' : 'enchant_scroll', productPrice: quote(product.item, 1)} : {}),
        reagents, reagentSource, ...(!complete ? {reagentNote: 'reagents unknown, check in game'} : {}),
        reagentCost, reagentCostCopper: reagentCost.copper})
    }
    if (options.some(row => row.schematic && !row.recipeKnown)) summary.schematicNote = SCHEMATIC_NOTE
    if (options.length) group.options = orderEnchantOptions(options, slotKey === 'ranged' ? 'crit' : primary, budget)
    const unverified = options.filter(row => row.effectText === UNKNOWN_EFFECT).length
    if (unverified) group.unverifiedOptions = unverified
  }
}
