// Official mechanics and price hypotheses have different evidence. A recipe's
// demand here means units per craft, never total market demand or sales.
import {marketBasis, marketChanges, marketIds} from './forever-news.mjs'
import {english, itemNameKey} from './name-catalog.mjs'
import {AUCTION_DAY} from './public-auctions.mjs'

const direction = n => n > 0 ? 'up' : n < 0 ? 'down' : 'flat'
const inverse = {up: 'down', down: 'up', flat: 'flat', unknown: 'unknown'}
const percent = (after, before) => Math.round((after - before) / before * 10000) / 100
const day = time => new Date(time).toISOString().slice(0, 10)
// The general node note excludes scarce, quest and zone-specific resources.
// Only match ordinary named herbs. Never apply this to every alchemy input.
export const herbs = new Set(['Peacebloom', 'Silverleaf', 'Earthroot', 'Mageroyal', 'Briarthorn', 'Bruiseweed',
  'Wild Steelbloom', 'Kingsblood', 'Liferoot', 'Fadeleaf', 'Goldthorn', 'Khadgar\'s Whisker', 'Sungrass',
  'Blindweed', 'Gromsblood', 'Golden Sansam', 'Dreamfoil', 'Mountain Silversage', 'Plaguebloom'].map(itemNameKey))

// Itemless enchants have a spell identity, never an auction item ID.
export const recipeKey = row => row.item || 'spell:' + (row.id ?? row.spell ?? row.name)

// Validate the entire captured graph before applying a product filter. A
// filtered cost still depends on every recipe that can make its ingredients.
export function reviewRecipes(captured, englishName, englishRecipe, region, cache, now) {
  const names = {}, spellNames = new Map()
  // A product can appear as an input before its own recipe. Resolve all
  // products first so a localized material label never masks a spell name.
  for (const r of captured) {
    const spell = english(englishRecipe(r))
    if (r.item) names[r.item] ||= english(englishName(r.item), spell)
    if (spell) {
      const name = itemNameKey(spell)
      spellNames.set(name, spellNames.has(name) ? null : recipeKey(r))
    }
  }
  for (const r of captured) for (const mat of r.mats ?? []) {
    const item = mat?.[0]
    if (item) names[item] ||= englishName(item)
  }
  const changes = recipeChanges({cache, region, now, itemNames:names}, spellNames)
  return {recipeNames:names, spellNames, outdated:changedRecipes(captured, recipeRequirements(changes), names, englishName)}
}

// A note may name the spell rather than its scroll.
function recipeChanges(options, spellNames) {
  const changes = marketChanges(options)
  for (const c of changes) {
    if (c.itemId || !['reagent_quantity','reagent_swap'].includes(c.kind)) continue
    const key = spellNames.get(itemNameKey(c.item))
    if (typeof key === 'number') c.itemId = key
    else if (key) c.recipeKey = key
  }
  return changes
}

export function impactGraph(ctx, region, cache) {
  const {own, captures, plans, englishName, now} = ctx
  const products = new Map(), consumers = new Map(), names = {}
  const include = (item, fallback) => {
    if (item > 0) names[item] ||= ctx.recipeNames[item] || englishName(item) || fallback
  }
  for (const plan of plans) {
    const item = plan.product.item
    if (!item) continue
    include(item, plan.recipe)
    if (!products.has(item)) products.set(item, plan)
    for (const mat of plan.reagents) {
      include(mat.item, mat.name)
      if (!consumers.has(mat.item)) consumers.set(mat.item, new Set())
      consumers.get(mat.item).add(item)
    }
  }
  for (const capture of [captures.bags, captures.bank, captures.mail]) {
    for (const [item, count] of capture?.counts ?? []) if (count > 0) include(item)
  }
  for (const house of Object.values(own.houses)) {
    for (const row of house.items) if (row.quantity > 0) include(row.item, row.name)
  }
  const relevant = new Set(Object.keys(names).map(Number))
  const groups = new Map()
  const since = day(now - 30 * AUCTION_DAY)
  const changes = recipeChanges({cache, region, since, now, itemNames: names}, ctx.spellNames)
  const changesBasis = marketBasis(cache, region)
  // Unclassified notes have only raw text. Match whole, unambiguous names
  // and keep the direction unknown rather than inferring a mechanic.
  const words = text => ' ' + itemNameKey(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' '
  const labels = new Map()
  if (changes.some(row => row.kind === 'other')) for (const id of relevant) {
    const label = words(names[id])
    if (label.trim()) labels.set(label, labels.has(label) ? null : id)
  }
  for (const change of changes) {
    const {itemId, reagentId, oldReagentId, bonusItemId, date, kind, url, item} = change
    if (kind === 'other' && !itemId) {
      const note = words(change.raw)
      for (const [label, id] of labels) if (id && note.includes(label)) {
        groups.set([date, url, kind, id, change.raw].join('/'), [{...change, item: names[id], itemId: id}])
      }
      continue
    }
    if (kind === 'supply' && itemNameKey(item) === 'herbs') {
      for (const id of relevant) if (herbs.has(itemNameKey(names[id]))) {
        groups.set([date, url, kind, id].join('/'), [{...change, item: names[id], itemId: id, scope: 'ordinary herb nodes'}])
      }
      continue
    }
    if (![itemId, reagentId, oldReagentId, bonusItemId].some(id => relevant.has(id))) continue
    // All quantity changes on one product/date must share one before/after cart.
    const key = [date, url, kind, item, kind === 'reagent_quantity' ? '' : change.raw].join('/')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(change)
  }
  // Match the English forum text first. Display the player's requested
  // language when the capture has a translation, keeping search terms intact.
  for (const id of relevant) names[id] = ctx.itemName(id) || names[id]
  const requirements = recipeRequirements(changes)
  const outdated = region === ctx.region && cache === ctx.news ? ctx.outdated :
    changedRecipes(ctx.captured, requirements, names, englishName)
  return {groups: [...groups.values()], products, consumers, names, relevant, changesBasis, outdated, requirements,
    marketUnavailable:cache?.marketUnavailable, cache}
}

// A product may be unknown to the player while its inputs are relevant.
// Keep one current requirement per input independent of feed order.
const productKey = c => c.itemId ?? c.recipeKey ?? itemNameKey(c.item)
function recipeRequirements(changes) {
  const requirements = new Map()
  for (const c of [...changes].sort((a,b) => a.date.localeCompare(b.date))) {
    if (!['reagent_swap','reagent_quantity'].includes(c.kind)) continue
    const key = productKey(c)
    if (!requirements.has(key)) requirements.set(key, new Map())
    const rules = requirements.get(key)
    if (c.kind === 'reagent_swap') {
      rules.set(itemNameKey(c.old), {id:c.oldReagentId, absent:true, c})
      rules.set(itemNameKey(c.reagent), {id:c.reagentId, c})
    } else rules.set(itemNameKey(c.reagent), {id:c.reagentId, units:c.new, c})
  }
  return requirements
}

function changedRecipes(captured, requirements, names, englishName) {
  const outdated = new Map(), matched = new Set()
  for (const row of captured) {
    const {item, mats} = row, key = recipeKey(row)
    for (const {id, absent, units, c} of requirements.get(key)?.values() ?? []) {
      const line = id && mats?.find(r => r[0] === id)
      if (line || c.kind === 'reagent_swap') matched.add(key)
      if (absent ? !line : line && (units == null || line[1] === units)) continue
      if (!outdated.has(key) || outdated.get(key).as_of < c.date) {
        const identity = item ? {item, name:names[item]} : {recipeId:row.id ?? row.spell, name:c.item}
        outdated.set(key, {...identity, reason:'recipe_changed', src:c.source, as_of:c.date})
      }
    }
  }
  for (const [key, issue] of outdated) if (issue.item && !matched.has(key) && !englishName(issue.item)) issue.titleOnly = true
  return outdated
}

function excerpt(raw, label) {
  if (raw.length <= 160) return raw
  const index = raw.toLowerCase().indexOf(label.toLowerCase())
  if (index < 0 || index + label.length <= 159) return raw.slice(0, 159) + '…'
  // Long lists often put the mechanic first and the relevant name last.
  const start = Math.max(80, index - 8)
  return raw.slice(0, 78) + ' … ' + raw.slice(start, start + 79)
}

function observed(item, date, series, trend) {
  for (const {rows, src} of series(item)) {
    const before = rows.findLast(row => row.day <= date) ?? rows[0]
    const after = rows.at(-1)
    if (!before || after.day <= date || after.day === before.day) continue
    const changePercent = percent(after.marketValue, before.marketValue)
    return {direction: direction(changePercent), changePercent, from: before.day, src, as_of: after.day}
  }
  const move = trend?.structuralBreak
  if (move && move.date >= date && trend.as_of?.slice(0, 10) > date) {
    return {direction: direction(move.changePercent), ...move, basis: 'structural_break', src: trend.source, as_of: trend.as_of}
  }
  return 'not yet measurable'
}

function costDelta(plan, changes, reprice) {
  if (!plan?.reagentsComplete || changes.some(c => !c.reagentId || !plan.reagents.some(r => r.item === c.reagentId))) return null
  const cart = key => reprice(plan, plan.reagents.map(r => {
    const change = changes.find(c => c.reagentId === r.item)
    return [r.item, change ? change[key] : r.need / plan.quantity]
  }))
  const old = cart('old'), next = cart('new')
  if (!old || !next || old.totalCopper <= 0) return null
  const sources = [...old.items, ...next.items]
  const as_of = sources.map(r => r.as_of).filter(Boolean).sort().at(-1) ?? null
  return {oldCopper: old.totalCopper, newCopper: next.totalCopper, changePercent: percent(next.totalCopper, old.totalCopper),
    src: [...new Set(sources.map(r => r.src))].join(' + '), as_of,
    ...(!as_of ? {why: 'Vendor catalog has no capture time.'} : {})}
}

function costDirection(changes, cost) {
  if (cost) return direction(cost.changePercent)
  const directions = new Set(changes.map(c => direction(c.new - c.old)))
  return directions.size === 1 ? [...directions][0] : 'unknown'
}

export function marketImpacts(graph, {series, trends, reprice}) {
  const {products, consumers, names, groups, outdated, requirements} = graph
  const active = (c, input) => requirements.get(productKey(c))?.get(itemNameKey(input))?.c === c
  const impactChains = [], risks = new Map(), opportunities = new Map()
  for (const changes of groups) {
    const {kind, itemId: item, item: officialName, date, url, source: src, as_of, old, new: next, ratio, scope,
      reagent, reagentId, oldReagentId, bonusItem, bonusItemId, bonusQuantity, chancePercent, unit, raw} = changes[0]
    const name = names[item] || officialName
    const stamp = {src, as_of}
    const risk = (id, label) => {
      if (id && (!risks.has(id) || risks.get(id).as_of < as_of)) {
        risks.set(id, {item: id, name: names[id] || label, reason: 'official_change', ...stamp})
      }
    }
    const observe = id => observed(id, date, series, trends.get(id))
    const opportunity = (id, reason, input) => {
      if (products.has(id) && (!opportunities.has(id) || opportunities.get(id).as_of < as_of)) {
        opportunities.set(id, {item: id, name: names[id], reason, ...(input ? {input} : {}), ...stamp})
      }
    }
    const downstream = (input, expectedCost, currentCost = expectedCost) => {
      const rows = []
      for (const id of consumers.get(input) ?? []) {
        if (id === item) continue
        if (currentCost === 'down') opportunity(id, 'expected_input_drop', input)
        if (rows.length < 4) rows.push({item: id, name: names[id], expectedCost})
      }
      return rows
    }
    const chain = {kind, item, name, date, url, ...stamp, observed: observe(item)}
    let currentCost
    risk(item, name)
    if (kind === 'reagent_quantity') {
      const plan = products.get(item)
      chain.cost = costDelta(plan, changes, reprice)
      if (!chain.cost) chain.why = 'Missing current depth, complete recipe or matching reagent.'
      chain.inputs = changes.map(c => {
        risk(c.reagentId, c.reagent)
        const expectedDemand = direction(c.new - c.old)
        return {item: c.reagentId, name: names[c.reagentId] || c.reagent, old: c.old, new: c.new,
          ...(c.old > 0 ? {demandPercent: percent(c.new, c.old)} : {}), expectedDemand, expectedPrice: expectedDemand,
          observed: observe(c.reagentId), otherRecipes: downstream(c.reagentId, expectedDemand,
            active(c, c.reagent) ? expectedDemand : null)}
      })
      chain.expectedCost = costDirection(changes, chain.cost)
      chain.expectedPrice = chain.expectedCost
      // Preserve the whole dated cart above, but reprice only surviving
      // cuts/increases before suggesting this product or its dependents.
      const current = changes.filter(c => active(c, c.reagent))
      currentCost = current.length === changes.length ? chain.expectedCost :
        current.length ? costDirection(current, costDelta(plan, current, reprice)) : null
      if (currentCost === 'down') opportunity(item, 'reagent_cut')
    } else if (kind === 'reagent_swap') {
      chain.inputs = [[oldReagentId, old, 'down'], [reagentId, reagent, 'up']].map(([id, label, expectedDemand]) => {
        risk(id, label)
        return {item: id, name: names[id] || label, expectedDemand, expectedPrice: expectedDemand,
          observed: observe(id), otherRecipes: downstream(id, expectedDemand, active(changes[0], label) ? expectedDemand : null)}
      })
      chain.expectedPrice = 'unknown'
    } else if (kind === 'supply') {
      if (bonusItem) {
        risk(bonusItemId, bonusItem)
        chain.bonus = {item: bonusItemId, name: names[bonusItemId] || bonusItem, bonusQuantity, chancePercent, expectedSupply: 'up',
          expectedPrice: 'down', observed: observe(bonusItemId), otherRecipes: downstream(bonusItemId, 'down')}
        chain.expectedPrice = 'unknown'
      } else {
        if (scope) chain.scope = scope
        chain.expectedSupply = ratio == null ? 'unknown' : direction(ratio - 1)
        if (ratio != null) chain.perNodePercent = percent(ratio, 1)
        chain.expectedPrice = inverse[chain.expectedSupply]
      }
    } else if (kind === 'duration') {
      Object.assign(chain, {old, new: next, ...(unit ? {unit} : {}), expectedPrice: inverse[direction(next - old)]})
    } else Object.assign(chain, {note: excerpt(raw, officialName || ''), expectedPrice: 'unknown'})
    if (consumers.has(item)) chain.otherRecipes = downstream(item, chain.expectedPrice, currentCost)
    impactChains.push(chain)
  }
  return {impactChains, outdated, risks: [...outdated.values(), ...risks.values()], opportunities: [...opportunities.values()]}
}

// Relations run from the subject of the dated note to the queried item.
// A product requirement can identify an affected reagent even without a
// learned recipe. Use one hop only and never infer a price cause.
export function priceEvents({items, captured, db, itemNames, cache, region, now, days, limit = 6}) {
  const eventsBasis = marketBasis(cache, region)
  const empty = {eventsBasis, marketEvents: []}
  if (!['US', 'EU'].includes(region) || !items.length) return empty
  const since = day(now - (days - 1) * AUCTION_DAY)
  let index
  const resolveItem = name => (index ??= marketIds(db, itemNames))(name)
  const changes = marketChanges({cache, region, since, now, resolveItem})
  if (!changes.length) return empty
  const relations = new Map()
  function link(subject, item, relation) {
    if (!subject) return
    if (!relations.has(subject)) relations.set(subject, new Map())
    const links = relations.get(subject)
    if (!links.has(item)) links.set(item, relation)
  }
  const targets = new Set(items.filter(item => item > 0))
  for (const item of targets) link(item, item, 'direct_item')
  for (const row of captured) {
    if (!row.item || row.learned === false || row.known === false) continue
    for (const mat of row.mats ?? []) {
      const input = mat?.[0]
      if (targets.has(row.item)) link(input, row.item, 'reagent_of')
      if (targets.has(input)) link(row.item, input, 'product_of')
    }
  }

  const events = new Map()
  const words = text => ' ' + itemNameKey(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' '
  const label = id => english(itemNames[id], db?.items?.[id]?.n, db?.names?.items?.[id], db?.gear?.items?.[id]?.[0])
  for (const change of changes) {
    const {date, url, itemId, kind, raw, reagentId, oldReagentId, bonusItemId} = change
    if (!url?.startsWith('https://' + region.toLowerCase() + '.forums.blizzard.com/')) continue
    const add = (item, relatedItem, relation, name) => {
      const text = String(raw || name || change.section).replace(/\s+/g, ' ').trim()
      const title = text.length > 100 ? text.slice(0, 99) + '…' : text
      const key = [item, date, url, relatedItem ?? name, title].join('/')
      if (!events.has(key)) events.set(key, {item, date, title, url, relation,
        ...(relatedItem ? {relatedItem} : {}), ...(name ? {relatedName: name} : {}), src: 'blizzard-forums', as_of: date})
    }
    const record = (subject, name) => {
      for (const [item, relation] of relations.get(subject) ?? []) add(item, subject, relation, name)
    }
    record(itemId, change.item)
    record(bonusItemId, change.bonusItem)
    if (kind === 'reagent_quantity' || kind === 'reagent_swap') {
      for (const input of [reagentId, oldReagentId]) {
        if (targets.has(input)) add(input, itemId, 'product_of', change.item)
      }
    }
    const ordinary = kind === 'supply' && itemNameKey(change.item) === 'herbs'
    if (ordinary || kind === 'other') {
      const text = words(raw)
      for (const subject of relations.keys()) {
        const name = label(subject)
        if (!name || resolveItem(name) !== subject) continue
        if (ordinary ? herbs.has(itemNameKey(name)) : text.includes(words(name))) record(subject, name)
      }
    }
  }
  const rows = [...events.values()].sort((a, b) => b.date.localeCompare(a.date) ||
    Number(b.relation === 'direct_item') - Number(a.relation === 'direct_item'))
  return {eventsBasis, marketEvents: rows.slice(0, limit), ...(rows.length > limit ? {eventsTruncated: true} : {}),
    ...(rows.length ? {eventsNote: 'The changed item is direct, a reagent of the queried item or a product made from it. Timing alone does not establish cause.'} : {})}
}
