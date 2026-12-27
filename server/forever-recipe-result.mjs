import {inventoryLookup} from './compact-reads.mjs'
import {buildCompactResult, expandProvenance} from './evidence.mjs'
import {craftLimit, SCHEMATIC_NOTE} from './feasibility.mjs'
import {pricedStation, stationNote, stationOf} from './stations.mjs'
import {auctionCost, costBook, englishItem, priceBook, vendorPrice, profName, recipeNamer, recipeReview, recipeSets, vendorFacts} from './live-tools.mjs'
import {validAuctionItem} from './public-auctions.mjs'
import {recipeKey} from './market-impact.mjs'
import {factMarketLimits, factRequest, withClientFacts} from './forever-facts.mjs'
import {levelingRequest, levelingShortlist} from './leveling.mjs'
import {enchantRequest} from './enchant-options.mjs'
import {isEnchantQuery} from './wuxian-recipes.mjs'
import {schematicVendors} from './vendors.mjs'
import {bindPossibleCrafts, possibleRequest} from './possible-crafts.mjs'

const fold = value => String(value ?? '').normalize('NFKC').trim().toLowerCase()
const itemIdOf = value => /^(?:item:)?\d{1,9}$/.test(fold(value)) && validAuctionItem(Number(fold(value).replace('item:', '')))
  ? Number(fold(value).replace('item:', '')) : null
const recipeIdOf = value => /^recipe:\d{1,9}$/.test(fold(value)) ? itemIdOf(fold(value).slice(7)) : null
const enchants = prof => prof === 333
const isRecipeRead = name => ['craft_plan', 'price', 'inventory_lookup'].includes(name)

function ownerRecipe(sets, recipe, saved, db) {
  const rows = Object.values(sets).flatMap(set => set.data.recipes ?? [])
  const exact = rows.find(row => (row.spell ?? row.id) === recipe.spell)
  if (exact || !recipe.product?.item) return exact
  const englishRecipe = recipeNamer(saved, {lang:'en'}, db)
  return rows.find(row => row.item === recipe.product.item &&
    [row.name, row.nameZh, englishRecipe(row)].some(name => name && [recipe.name, recipe.nameEn].includes(name)))
}

function catalogName(input, id) {
  return input.snapshot?.auctionItems?.itemNamesZh?.[id] ?? input.db?.items?.[id]?.zn ?? null
}

function eligibleForFallback(name, args, out, input, saved) {
  if (out.kind === 'gear' || !isRecipeRead(name) || args.offset > 0 || ['ambiguous', 'truncated', 'not_in_forever'].includes(out.status)) return false
  if (name === 'craft_plan') {
    return Boolean(args.recipe || args.item) && out.status === 'unknown' && !out.recipe &&
      (!args.profession || typeof args.profession === 'string')
  }
  const id = itemIdOf(args.item) || out.item
  return [args.item, out.name, catalogName(input, id), saved?.savedRecipes?.itemNamesZh?.[id]].some(isEnchantQuery)
}

function availability(recipe, live, sets, lang, db) {
  const {profession, skillLine} = recipe
  const skills = live?.sections?.skills?.data?.skills
  const known = Object.entries(sets).some(([name, set]) => set.data.skillLine === skillLine || profName(name, {lang: 'zh'}) === profession)
  const skill = skills?.find(row => row.skillLine === skillLine || profName(row.name, {lang: 'zh'}) === profession)
  const label = profName(profession, {lang}, db, skillLine)
  const unproven = recipe.schematic ? {schematicNote: SCHEMATIC_NOTE, schematicVendors: schematicVendors(live, recipe.schematic.item, lang, db)} : {}
  if (!known && skills && !skill) return {canCraft: false, craftNote: enchants(skillLine)
    ? 'Player cannot craft: needs an enchanter.' : 'Player cannot craft: needs a player with ' + label + '.'}
  if (skill && recipe.skillLevels.learn && skill.rank < recipe.skillLevels.learn) {
    return {canCraft: false, craftNote: 'Player cannot craft: profession skill is below the learning requirement.', ...unproven}
  }
  return {canCraft: null, craftNote: known || skill ? 'This recipe was not captured as learned.'
    : 'Profession and learned recipe are unobserved. Ask a crafter to confirm.',
    ...unproven}
}

function craftDetails(recipe, sets, live, saved, input, args, now) {
  const {snapshot, db, owner} = input
  const quantity = Number.isFinite(args.quantity) && args.quantity >= 1 ? Math.floor(args.quantity) : 1
  const {name, nameEn, ...record} = recipe
  const identity = {...record, recipe:args.lang === 'en' ? nameEn ?? name : name, name, ...(nameEn ? {nameEn} : {}), quantity,
    ...availability(recipe, live, sets, args.lang ?? 'zh', db)}
  // A provider page can predate a regional correction. Do not expose its
  // old counts to either the owner price book or the public median estimator.
  const row = {item:recipe.product?.item, spell:recipe.spell, name:nameEn ?? name, mats:recipe.reagents.map(r => [r.item,r.qty])}
  const change = recipeReview([row],input,now).outdated.get(recipeKey(row))
  if (change) return {...identity, status:'partial', forever_verified:false, change, warnings:['recipe_changed'],
    reagents:[], reagentsComplete:false, reagentCostCopper:null, missingReagentCostCopper:null,
    why:args.lang === 'zh' ? '外部配方与官方改动不一致，请先核对材料。' :
      'The external recipe conflicts with an official change. Verify its ingredients before buying.'}
  const book = priceBook(live, snapshot, saved, now, 'faction', recipe.reagents.map(row => row.item))
  const vendors = vendorFacts(live, saved, snapshot)
  const costs = costBook(book, vendors)
  const cost = (item, count) => {
    if (count === null) return null
    const vendor = vendorPrice(vendors[item], book[item])
    const auction = auctionCost(costs[item], count)
    return vendor > 0 && (auction === null || vendor * count < auction)
      ? {copper: vendor * count, source: 'vendor'} : auction === null ? null : {copper: auction, source: 'auction'}
  }
  const reagents = recipe.reagents.map(row => {
    const {item, qty} = row
    const stock = inventoryLookup(snapshot, input.live, {id: owner, item, lang: args.lang ?? 'zh'}, now, db)
    const need = qty * quantity
    const toBuy = stock.observedTotal === null ? null : Math.max(0, need - stock.observedTotal)
    const all = cost(item, need)
    const missing = cost(item, toBuy)
    const name = args.lang === 'en' ? englishItem(db, item, snapshot?.auctionItems?.itemNames?.[item], row.name) || row.name : row.name
    return {...row, name, need, toBuy, have: {total: stock.observedTotal, bags: stock.bags, bank: stock.bank, mail: stock.mail},
      stockStatus: stock.status, unitCost: all ? {copper: all.copper / need, source: all.source,
        ...(all.source === 'vendor' ? {note:'DungeonsForeverProf catalog price unverified for Forever.'} : {})} : null, auction: book[item] ?? null,
      costForNeed: all?.copper ?? null, costForMissing: missing?.copper ?? null}
  })
  const limit = craftLimit(recipe, null, now), zh = (args.lang ?? 'zh') === 'zh', beside = stationOf(recipe, zh)
  const station = beside && pricedStation(beside, (item, need) => cost(item, need)?.copper ?? null)
  const total = field => reagents.every(row => row[field] !== null) ? reagents.reduce((sum, row) => sum + row[field], 0) : null
  const reagentCostCopper = total('costForNeed'), missingReagentCostCopper = total('costForMissing')
  return {status: reagentCostCopper === null || reagents.some(row => row.stockStatus !== 'known') ? 'partial' : 'known',
    ...identity, reagentsComplete: true, reagents,
    ...(limit ? {cooldown: limit.shown, ...(quantity > limit.max ? {warnings: ['cooldown_limits_quantity']} : {})} : {}),
    ...(station ? {stations: [station], stationCostCopper: station.costCopper, ...(station.usedUp ? {stationNote: stationNote(zh)} : {})} : {}),
    reagentCostCopper, missingReagentCostCopper, copper: {allReagentsCost: reagentCostCopper, buyMissingReagents: missingReagentCostCopper}}
}

// Keep the regular read path authoritative for captured recipes and owner inventory.
export async function withForeverRecipe(call, load, name, args, input, now = Date.now() / 1000, options = {}) {
  if (load && levelingRequest(name, args)) {
    const lookup = {}
    const original = call(name, args, {...input, levelingLookup: lookup}, now, options)
    // An unlearned profession has no roster to compare. One guide read supplies its outline.
    if (lookup.outline) {
      const plan = await load({levelingGuide: lookup.profession}).catch(() => null)
      return plan ? call(name, args, {...input, levelingRanges: plan}, now, options) : original
    }
    if (!lookup.missing?.length) return original
    const cn = (input.snapshot?.region ?? input.live?.region)?.toUpperCase() === 'CN'
    // Keep rank, goal, names and the learned roster local to this account.
    const useGuide = lookup.profession && lookup.rows.length > 1
    const plan = useGuide ? await load({levelingGuide: lookup.profession}).catch(() => null) : null
    const guide = !lookup.skillLine || plan?.guide?.skillLine === lookup.skillLine ? plan?.guide : null
    const requestLimit = plan?.requestLimit ?? (useGuide ? 9 : 10)
    const ids = levelingShortlist(lookup, guide, (cn ? 7 : 10) - (useGuide ? 1 : 0))
    const ranges = await load({...ids, cn, requestLimit}).catch(() => null)
    return call(name, args, {...input, levelingRanges: {...ranges, guide}}, now, options)
  }
  const original = call(name, args, input, now, options)
  if (load) {
    const out = original.structuredContent
    const possible = possibleRequest(name, args, out, input)
    if (possible) {
      const cn = (input.snapshot?.region ?? input.live?.region ?? input.armory?.link?.region)?.toUpperCase() === 'CN'
      const [plan, news] = await Promise.all([load({possibleCrafts: possible.rows.map(row => profName(row.prof, {lang: 'zh'})), cn}).catch(() => null),
        input.news ?? Promise.resolve(options.loadMarketNotes?.()).catch(() => null)])
      factMarketLimits.set(original, plan?.requestLimit ?? 3)
      return bindPossibleCrafts(original, call, args, {...input, news}, possible, plan, now)
    }
    const request = name === 'gear_upgrades' && out.enchants ? enchantRequest(out.enchants, input) : null
    const factIds = factRequest(name, args, out)
    if (request || (factIds.length && !eligibleForFallback(name, args, out, input))) {
      const catalog = await load({...request, factIds}).catch(() => null)
      let result = original
      if (catalog && (request || catalog.facts?.length)) {
        const enriched = withClientFacts(input, catalog.facts)
        result = call(name, args, request ? {...enriched, enchantCatalog: catalog} : enriched, now, options)
      }
      if (!request) factMarketLimits.set(result, 10 - factIds.length)
      return result
    }
  }
  if (!load || !isRecipeRead(name)) return original
  const {owner, snapshot, db} = input
  const saved = snapshot?.characters?.find(row => row.id === owner)
  const live = input.live?.characters?.[owner]
  // Results are rebuilt below, so read them with every source name and capture time resolved.
  const out = expandProvenance(original.structuredContent)
  if (!eligibleForFallback(name, args, out, input, saved)) return original
  const craft = name === 'craft_plan'
  const itemLookup = (args.item != null && !itemIdOf(args.item) && !recipeIdOf(args.item))
    ? inventoryLookup(snapshot, input.live, {id: owner, item: args.item, lang: 'zh'}, now, db)
    : null
  const raw = args.recipe || args.item
  const recipeId = recipeIdOf(raw) || (args.recipe ? itemIdOf(raw) : null)
  const itemId = itemIdOf(args.item) || itemLookup?.item || out.item || null
  const sets = recipeSets(live, saved)
  if (!craft && itemId && Object.values(sets).some(set => set.data.recipes?.some(row => row.item === itemId))) return original
  const query = args.recipe || (itemId ? catalogName(input, itemId) || itemLookup?.name || args.item : args.item)
  const profession = craft && args.profession ? fold(args.profession).replace(/\b[a-z]/g, c => c.toUpperCase()) : null
  const selected = await load({query: recipeId || itemIdOf(query) ? null : query, recipeId, itemId,
    ...(profession ? {profession: profName(profession, {lang: 'zh'}, db)} : {})}).catch(() => null)
  if (!selected) return original
  if (selected.pending) {
    const pending = {status: 'pending', why: 'The Forever recipe lookup is still refreshing. Ask again shortly for verified recipe details.'}
    return buildCompactResult({...out, foreverRecipe: pending}, options.replacer, args.lang)
  }
  if (!selected.recipe) {
    const ambiguous = {...(out.characterObservation ? {characterObservation: out.characterObservation} : {}), status: 'ambiguous', candidates: selected.candidates,
      why: 'Choose the recipe by exact rank or ID after checking its effect.'}
    return buildCompactResult(craft ? ambiguous : {...out, foreverRecipe: ambiguous}, options.replacer, args.lang)
  }
  const {recipe, siblings} = selected
  const known = ownerRecipe(sets, recipe, saved, db)
  if (known) {
    if (!craft) return !out.item && known.item ? call(name, {...args, item:known.item}, input, now, options) : original
    // A translated or effect-based selector can identify an already captured recipe.
    const item = known.item || (args.focus === 'cost' ? known.name : undefined)
    const captured = call(name, {...args, item, recipe:String(known.id ?? known.spell ?? known.name)},
      input, now, options)
    if (captured.structuredContent.status !== 'unknown' || !args.focus && captured.structuredContent.plans?.length) return captured
  }
  // Ordinary price and inventory reads never need market notes. Load them
  // only if an external recipe was actually selected for a cost estimate.
  const news = !craft && !input.news ? await options.loadMarketNotes?.() : input.news
  const details = craftDetails(recipe, sets, live, saved, {...input, news}, args, now)
  details.siblings = siblings
  if (known) {
    details.canCraft = null
    delete details.schematicNote
    delete details.schematicVendors
    details.craftNote = 'This recipe is present in the owner’s capture. Check skill and materials before crafting.'
  }
  if (craft) return buildCompactResult({
    ...(out.characterObservation ? {characterObservation: out.characterObservation} : {}),
    ...(args.focus === 'cost' ? details : {
      character: owner ?? null, quantity: details.quantity, status: details.status, forever_verified: details.forever_verified, plans: [details],
    }),
  }, options.replacer, args.lang)
  const item = recipe.product?.item
  const itemResult = item ? expandProvenance(call(name, {...args, item}, input, now, options).structuredContent) : out
  return buildCompactResult({...itemResult, ...(item ? {item, name: itemResult.name ?? recipe.product.name} : {}),
    foreverRecipe: details}, options.replacer, args.lang)
}
