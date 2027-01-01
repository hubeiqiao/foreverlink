import {describeCharacter, characterObservation, identityWarning, separateSteps} from './character-records.mjs'
import {addAddonHints} from './addon-hints.mjs'
import {scanState} from './causes.mjs'
import {factionName, placeName} from './name-catalog.mjs'
import {guardForever} from './forever-content.mjs'
import {bindSellPage} from './sell-recommendations.mjs'
import {alternativeItems} from './plan-prices.mjs'
import {relevantNews} from './forever-news.mjs'
import {NO_PET, petless, itemEvents, priceHistory, liveTools, liveToolNames, liveQuery, defaultCharacter, characterCashObservation, characterLevelObservation, vendorFacts, characterCurrencies, characterExperience, characterState, groupObservation, feedStatus, hearthstoneObservation, locationObservation, flightObservation, travelObservations, inventoryNames, inventoryCapture, inventoryStamp, mailboxCapture, observedCharacterName, nameSuggestionWhy, priceHistoryPointer, sectionFreshness, loadedAddonVersion, MAIL_UNREAD} from './live-tools.mjs'
import {inventoryLookup, itemSlots, selectedStat} from './compact-reads.mjs'
import {guildBankDetail} from './guild-bank.mjs'
import {questTools, questChain} from './quest-tools.mjs'
import {bindPreRaid, preRaidEstimate, preRaidRequest} from './pre-raid.mjs'
import {gearScore} from './gear-score.mjs'
import {levelingBoosts} from './leveling-boosts.mjs'
import {equipmentLoadout, gearTools, gearUpgrades, missingEquipment, upgradePerGold} from './gear-tools.mjs'
import {contextTools, contextToolNames, contextQuery} from './context-tools.mjs'
import {farmTool, farmReport} from './farm-tools.mjs'
import {companionNames, companionQuery, companionTools} from './companion-tools.mjs'
import {cardTool} from './character-card.mjs'
import {applyArmory, armorySummary, armoryView} from './armory.mjs'
import {ENCHANT_RULE} from './enchant-effects.mjs'
import {referenceLookup} from './reference-prices.mjs'
import {raidRecord} from './live-schema.mjs'
import {feedbackName, feedbackTool} from './feedback.mjs'
import {explorationDetail, isExplorationSection} from './exploration.mjs'
import {isLegacyChallengeSection, legacyChallengeProgress} from './legacy-challenges.mjs'
import {auctionDeposit, depositNote} from './auction-deposits.mjs'
import {collectionLists, collectionSources, completedQuests, completedSummary, flightMap, isCollectionSection} from './journals.mjs'
import {achievementDetail, isAchievementSection} from './achievements.mjs'
import {eveningPlan} from './evening-plan.mjs'
import {runRecap, weeklyRecap} from './recaps.mjs'
import {growthDetail, growthPointer, isGrowthSection} from './growth.mjs'
import {isPanelSection, panelDetail, panelSections, savedGearSets, weaponEnchants} from './panels.mjs'
import {isStatisticsSection, statisticsDetail} from './statistics.mjs'
import {isVendorSection, vendorsDetail} from './vendors.mjs'
import {isHistorySection, isLootSection, lootDetail, paceSummary, progressDetail} from './histories.mjs'
import {currenciesDetail, skillsDetail} from './character-panels.mjs'
import {containerName} from './bag-layout.mjs'
import {auctionGear, auctionGearPointer, GEAR_LISTINGS_ADDON, withAuctionGear} from './gear-listings.mjs'
import {readAgain, steps} from './player-steps.mjs'

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null

const snapshotTools = ['summary', 'character', 'price'].map(name => ({
  name,
  description: {summary: 'Which character is available, and what currency balances were captured?', character: 'Show character state, bank and mailbox contents, equipped items and enchants with their effect. Use section "bank", "bags" or "mail" for an inventory list. ' + ENCHANT_RULE,
    price: 'What was the last observed item price? regionReference, when available, is the TradeSkillMaster region-wide market value for comparison, not a current listing.'}[name],
  inputSchema: {type: 'object', properties: {
    ...(name !== 'summary' ? {id: {type: 'string'}} : {}),
    ...(name === 'price' ? {item: {type: 'string'}} : {}),
    ...(name === 'character' ? {includeLoadout: {type: 'boolean'}, section: {type: 'string',
      description: 'For detail, one section only. Bank, bags and mail paginate items. Equipment gives equipped items. Use "hearthstone" for the bind and cooldown, or "travel" for owned teleport items and learned spells. ready is as of capture. readyAt estimates cooldown end; check equipCooldownSeconds, reagentCount and useIn before offering the route.'}} : {}),
  }},
}))

const newsTool = {
  name: 'official_news', description: 'Recent official Blizzard changes relevant to this character, with source links.',
  inputSchema: {type: 'object', properties: {since: {type: 'string', description: 'First day to include (YYYY-MM-DD). Defaults to the past seven days.'}}},
}

const armoryTool = {
  name: 'armory',
  description: 'Read the public official WoW Forever Armory page for the character linked at sign-in: level, class, guild, equipped gear with enchants and stats, talents, character stats, hit from gear and professions. To look up another public character for this call, pass armory "name-surname". ForeverLink saves only a rate-limit timestamp for that lookup. The Armory updates only after logout and has no bags, bank, quests, auctions, currencies or live state.',
  inputSchema: {type: 'object', properties: {
    armory: {type: 'string', description: 'Character name and surname as name-surname. A one-call public Armory lookup of another character saves only a rate-limit timestamp.'},
    region: {type: 'string', enum: ['us', 'eu'], description: 'Armory region. Defaults to us.'},
  }},
}

const legacy = [newsTool, armoryTool, ...snapshotTools, ...liveTools, ...questTools, ...gearTools, ...contextTools, farmTool, ...companionTools]
const inventoryTool = {name: 'inventory_lookup', inputSchema: {properties: {
  id: {type: 'string'}, lang: {type: 'string', enum: ['en', 'zh']},
  item: {type: ['integer', 'string'], description: 'Item ID or exact English or Chinese name for inventory and price views. With craft and focus cost, identifies the exact crafted product.'},
}}}
const groups = {
  character: {question: 'Reads the player’s own WoW Forever character data: a summary with captured currencies, data sources and capture times, detail with crit and other stats, bags, bank, mailbox and equipment, live status, talents, the Hunter pet (pet abilities with ranks, pet bar autocast, pet talents, and the last pet seen when it is dismissed) and PvP status. Character overview and card requests use character_card with view overview. The armory view reads the public official Armory page for the character linked at sign-in. Pass armory as name-surname to look up another public character for one call. ForeverLink saves only a rate-limit timestamp for that lookup. The Armory updates only after logout and has no bags, bank, quests, auctions, currencies or live state. Equipped enchants include their verified effect.', title: 'Character', views: {
    sources: 'whoami', overview: 'summary', detail: 'character', status: 'live_status', talents: 'talents', pvp: 'pvp_status', armory: 'armory',
  }},
  journal: {question: 'Reads quest progress, quest chains, attunements, reputation standing and plans, suggested next steps, and recent official Blizzard news relevant to the character.', title: 'Quests & journal', views: {
    quests: 'quests', chain: 'quest_chain', attunements: 'attunements', standing: 'reputation', reputation: 'reputation_plan', next: 'next_steps', news: 'official_news',
  }},
  equipment: {question: 'Reads equipped gear with applied enchants and their effects, upgrades to obtain, and bind-on-equip upgrades ranked by item-level gain per gold from recent auction listings.', title: 'Equipment & upgrades', views: {
    upgrades: 'gear_upgrades', value: 'upgrade_per_gold',
  }},
  economy: {question: 'Reads gold and currency balances, net worth, income, observed auction prices and price history, the player’s own auction listings and posting prices, vendor flips, and crafting plans with reagent costs, sales-rate estimates and enchant effects. Prices and reagents can also carry TradeSkillMaster region-wide reference prices beside the player’s own observations.', title: 'Gold & economy', views: {
    wealth: 'net_worth', income: 'income', price: 'price', history: 'price_history',
    listings: 'my_auctions', flips: 'vendor_flips', craft: 'craft_plan', inventory: 'inventory_lookup',
  }},
  activity: {question: 'Reads recent farming sessions with income per location, and dungeon runs.', title: 'Play activity', views: {
    farm: 'farm_report', dungeon: 'dungeon_log',
  }},
  readiness: {question: 'Reads hit percentage and raid preparation for a Forever raid, and audits the Hunter loadout: gear, enchants with their effects, abilities, action bars, macros and ammo. Raid readiness assessments use character_card with view raid.', title: 'Raid readiness', views: {
    raid: 'raid_ready', loadout: 'loadout_audit',
  }},
  combat: {question: 'Reads the player’s and pet’s performance in completed combat encounters: damage and DPS, casts and idle time, mana over the fight, damage taken and killing blows, boss versus adds damage, an anonymous rank within the group, and threat when the addon reported it. The group view breaks one encounter down by member of the player’s own party or raid: damage, healing, deaths, damage taken, interrupts, dispels and shared boss-ability hits, with an anonymous option.', title: 'Combat log', views: {encounters: 'my_combat', group: 'raid_combat'}},
  professions: {question: 'Reads profession ranks and learned recipes with reagents, including verified enchant effects and TradeSkillMaster region-wide reference prices for reagents when available.', title: 'Professions', views: {recipes: 'professions'}},
}
const viewHelp = {
  sources: 'diagnose connection and data freshness', overview: 'read the captured character summary and currency balances',
  detail: 'for one stat pass section stats and stat, for example rangedCrit, meleeCrit or resistances.fire. Also reads travel, hearthstone, equipment, bags, bank or mail',
  status: 'check addon and companion status. An older lastChangedAt with state current means the value stayed unchanged through confirmedAt',
  talents: 'read talents and pet abilities',
  pvp: 'read honor and PvP rank', armory: 'read the public Armory profile',
  quests: 'find quests ready to turn in and remaining objectives', chain: 'trace a specific quest chain',
  attunements: 'check attunements and access keys', standing: 'read current faction rank and points to the next rank',
  reputation: 'plan how to farm faction reputation with turn-ins and materials', next: 'find next steps by zone',
  news: 'read relevant official Blizzard changes', upgrades: 'find item-level upgrades and ownership (use slot and perSlot to narrow)',
  value: 'rank auction upgrades by gain per gold', wealth: 'for gold on hand pass focus cash. Omit focus for currencies and estimated net worth',
  income: 'read income and expenses', price: 'read the last observed item price',
  history: 'check the current or stale quote by auction house (use days: 1 for a current quote). Use history for price trends and comparisons across days',
  listings: 'check own listings, mailbox outcomes and posting prices. For what sold or how much auction gold is on the way, use listings', flips: 'check vendor flips and turnover',
  craft: 'for one product pass focus cost and item (exact name or ID). Omit focus for detailed reagents and profit',
  inventory: 'count one exact item across bags, bank and mail and read its latest own quote or a dated regional reference',
  farm: 'review farming income by location', dungeon: 'review dungeon runs and lockouts',
  raid: 'for hit only pass focus hit. Omit focus for full raid preparation',
  loadout: 'audit abilities, bars, macros and ammo', encounters: 'review own completed fights',
  group: 'break down one completed fight by group member', recipes: 'list profession ranks and learned recipes',
}
const byName = new Map(legacy.map(t => [t.name, t]))
byName.set(inventoryTool.name, inventoryTool)
const selectors = {
  character: {stat: {type: 'string', description: 'One captured stat key or dot path, e.g. rangedCrit or resistances.fire. Use view detail and section stats.'}},
  economy: {focus: {type: 'string', enum: ['cash', 'cost'], description: 'cash for wealth; cost for craft with an exact item.'}},
  readiness: {focus: {type: 'string', enum: ['hit'], description: 'hit with view raid for just the hit components and boss caveat.'}},
}
const compactDescriptions = {
  character: ' For one stat use detail with section stats and stat, e.g. rangedCrit.',
  economy: ' For cash use wealth with focus cash. For one product use craft with focus cost and item. For item counts across bags, bank and mail plus a quote use inventory with item.',
  readiness: ' For hit alone use raid with focus hit.',
}
const cardViews = {overview: 'summary', raid: 'raid_ready'}
const cardTitle = 'Character card'
const cardDescriptor = {
  ...cardTool, title: cardTitle,
  description: 'Shows a visual overview of the player’s own WoW Forever character or a preparation checklist for a raid.',
  inputSchema: {type: 'object', additionalProperties: false, required: ['view'], properties: {
    view: {type: 'string', enum: Object.keys(cardViews),
      description: 'overview: show the character summary card with gear and gold. raid: assess readiness for a raid and show the preparation checklist.'},
    ...byName.get('raid_ready').inputSchema.properties,
  }},
  annotations: {title: cardTitle, readOnlyHint: true, destructiveHint: false, openWorldHint: false},
}
const readTools = Object.entries(groups).map(([name, {question, title, views}]) => ({
  name, title, description: question + (compactDescriptions[name] ?? ''),
  inputSchema: {type: 'object', additionalProperties: false, properties: {
    ...Object.assign({}, ...Object.values(views).map(v => byName.get(v).inputSchema.properties)),
    ...selectors[name],
    view: {type: 'string', enum: Object.keys(views),
      description: Object.keys(views).map(view => view + ': ' + viewHelp[view]).join('. ')},
    offset: {type: 'integer', minimum: 0},
  }},
  // character reads public Armory pages by name, so it reaches beyond the player's own account.
  annotations: {title, readOnlyHint: true, destructiveHint: false, openWorldHint: name === 'character'},
})).concat(cardDescriptor)
export const toolNames = [...readTools.map(tool => tool.name), feedbackName]
export const tools = [...readTools, feedbackTool(toolNames)]
// The cached sources response keeps its original tool summary. New selectors live in tools/list.
const toolViews = Object.fromEntries(readTools.map(({name, inputSchema}) =>
  [name, inputSchema.properties.view.enum.filter(view => view !== 'inventory')]))

export function compactView(name, args) {
  if (name === 'inventory_lookup') return 'inventory'
  if (name === 'character' && args.section === 'stats' && args.stat != null) return 'stat'
  if (name === 'net_worth' && args.focus === 'cash') return 'cash'
  if (name === 'raid_ready' && args.focus === 'hit') return 'hit'
  if (name === 'craft_plan' && args.focus === 'cost') return 'cost'
  return null
}

export const compactScalar = (name, args) => ['cash', 'stat', 'hit'].includes(compactView(name, args))

const corrections = {
  cash: ['economy', {view: 'wealth', focus: 'cash'}],
  cost: ['economy', {view: 'craft', focus: 'cost', item: '16000'}],
  hit: ['readiness', {view: 'raid', focus: 'hit'}],
  stat: ['character', {view: 'detail', section: 'stats', stat: 'rangedCrit'}],
  inventory: ['economy', {view: 'inventory', item: '2453'}],
}
const correction = kind => `Try ${corrections[kind][0]} ${JSON.stringify(corrections[kind][1])}.`
const compactArguments = {
  cash: ['focus'], hit: ['focus'],
  stat: ['section', 'stat', 'armory', 'region'],
  cost: ['focus', 'item', 'recipe', 'quantity', 'profession', 'includeLocationBound'],
  inventory: ['item'],
}

const lower = text => text[0].toLowerCase() + text.slice(1)
const recipeHelp = 'Put the exact recipe name or recipe ID in a string, for example "recipe":"19795".'

// Clients fill the grouped schemas with defaults (days, offset, house and so on). A compact read uses only
// its own arguments, so the others are ignored and reported in ignoredArguments rather than refused.
export function ignoredCompactArguments(name, args) {
  const kind = compactView(name, args)
  if (!kind) return []
  const allowed = ['view', 'id', 'lang', ...compactArguments[kind]]
  return Object.keys(args).filter(key => !allowed.includes(key))
}

export function compactArgumentError(name, args) {
  const kind = compactView(name, args)
  // Cached clients could supply irrelevant properties from the grouped schema, including item.
  // Validate combinations only when the call uses a new selector or the new inventory view.
  if (!kind) {
    if (args.stat != null) return 'stat applies only to character view detail with section stats. Omit stat, or ' + lower(correction('stat'))
    if (args.focus != null) return 'focus applies only to economy wealth (cash), economy craft (cost) and readiness raid (hit). Omit focus for this view, or ' +
      (typeof args.focus === 'string' && ['cash', 'hit', 'cost'].includes(args.focus)
        ? lower(correction(args.focus)) : ['cash', 'hit', 'cost'].map(correction).map(lower).join(' Or '))
    if (args.recipe != null && typeof args.recipe !== 'string') return recipeHelp
    return null
  }
  const extra = ignoredCompactArguments(name, args)
  // An item or another character's name says that the client wanted something else, so no answer replaces it.
  if (extra.some(key => key === 'item' || key === 'armory')) {
    const allowed = ['view', 'id', 'lang', ...compactArguments[kind]]
    const example = extra.includes('item') ? 'inventory' : kind
    return `Unsupported argument for ${kind}. Allowed arguments: ${allowed.join(', ')}. ` + correction(example)
  }
  if ((kind === 'inventory' || kind === 'cost') &&
      !(Number.isSafeInteger(args.item) && args.item > 0) &&
      !(typeof args.item === 'string' && args.item.trim() && args.item.length <= 250 &&
        (!/^\d+$/.test(args.item.trim()) || (Number.isSafeInteger(Number(args.item)) && Number(args.item) > 0)))) {
    return 'Give a positive item ID or exact English or Chinese name. ' + correction(kind)
  }
  if (kind === 'stat' && (typeof args.stat !== 'string' || args.stat.length > 64 || !/^[a-z]\w*(?:\.[a-z]\w*)?$/i.test(args.stat))) {
    return 'Give one stat key or dot path. ' + correction('stat')
  }
  if (kind === 'cost' && args.recipe != null && typeof args.recipe !== 'string') return recipeHelp + ' ' + correction('cost')
  return null
}

export function resolveTool(name, args) {
  if (typeof name !== 'string') return null
  if (name === feedbackName) return name
  if (name === cardTool.name) {
    if (typeof args.view !== 'string' || !Object.hasOwn(cardViews, args.view) ||
        Object.keys(args).some(key => !Object.hasOwn(cardDescriptor.inputSchema.properties, key))) return null
    return cardViews[args.view]
  }
  const group = Object.hasOwn(groups, name) ? groups[name] : null
  if (group && args.view != null) return typeof args.view === 'string' && Object.hasOwn(group.views, args.view) ? group.views[args.view] : null
  if (byName.has(name)) return name
  return group ? Object.values(group.views)[0] : null
}

export function toolRouteError(name, args) {
  if (name === cardTool.name && typeof args.view === 'string' && Object.hasOwn(cardViews, args.view)) {
    return `Unknown tool or view arguments. Retry character_card ${JSON.stringify({view: args.view})}. ` +
      `Allowed arguments: ${Object.keys(cardDescriptor.inputSchema.properties).join(', ')}.`
  }
  const views = name === cardTool.name ? cardViews : typeof name === 'string' && Object.hasOwn(groups, name) ? groups[name].views : null
  return views ? `Unknown tool or view. Valid views for ${name}: ${Object.keys(views).join(', ')}.`
    : 'Unknown tool or view. Use tools/list to choose a tool and one of its listed views.'
}

const schemaOf = name => readTools.find(tool => tool.name === name)?.inputSchema ?? byName.get(name)?.inputSchema
const itemReads = new Set(['price', 'price_history', 'inventory_lookup', 'craft_plan'])
const foldLang = value => /^(?:zh|cn|chinese)(?:[-_].*)?$/.test(value) ? 'zh' : /^(?:en|english)(?:[-_].*)?$/.test(value) ? 'en' : value

// AI clients send optional fields as null, enum values in another case, an item ID in id, a stat without
// its section or a numeric recipe. Read each of these as its one clear meaning; the published schema stays as is.
export function normalizeArguments(name, args) {
  if (!record(args) || typeof name !== 'string' || name === feedbackName) return args
  const properties = schemaOf(name)?.properties ?? {}
  const out = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === null || value === undefined) continue
    if ((key === 'focus' || key === 'stat') && typeof value === 'string' && !value.trim()) continue
    const choices = properties[key]?.enum
    if (choices && typeof value === 'string') {
      const folded = value.trim().toLowerCase()
      const choice = key === 'lang' ? foldLang(folded) : folded
      out[key] = choices.includes(choice) ? choice : value
    } else out[key] = value
  }
  // Resolve a listed helper ID before considering legacy name aliases (e.g. Deadbeef-...).
  if (typeof out.id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{8}$/i.test(out.id.trim())) out.id = out.id.trim().toLowerCase()
  // A character id is a string with a dash. A bare number can only be an item ID.
  if (out.id !== undefined && (typeof out.id !== 'string' || /^\s*\d+\s*$/.test(out.id))) {
    const number = typeof out.id === 'string' || typeof out.id === 'number' ? Number(out.id) : NaN
    delete out.id
    if (out.item === undefined && Number.isSafeInteger(number) && number > 0 && itemReads.has(resolveTool(name, out))) out.item = String(number)
  }
  // Never turn an explicit, invalid recipe owner into a request for the active character.
  if (name === 'professions' && args.id != null) out.id ??= ''
  if (out.stat !== undefined && resolveTool(name, out) === 'character' &&
      (out.section === undefined || (typeof out.section === 'string' && /^\s*stats?\s*$/i.test(out.section)))) out.section = 'stats'
  if (Number.isSafeInteger(out.recipe) && out.recipe > 0) out.recipe = String(out.recipe)
  return out
}

const unknownCharacter = 'Unknown character id '
export const unknownCharacterError = id =>
  Error(`${unknownCharacter}${JSON.stringify(String(id).slice(0, 64))}. Use an id from character overview or status. Omit id for the current character.`)
// Only argument errors reach the client verbatim; anything else gets the generic retry help.
export const toolErrorMessage = error => typeof error?.message === 'string' && error.message.startsWith(unknownCharacter)
  ? error.message : toolRetryHelp

export const toolRetryHelp = 'Check the arguments in tools/list. For your connected character, omit id. Use character with view sources to verify what is available.'

export function metricRoute(name, raw) {
  const args = normalizeArguments(name, raw)
  const resolved = resolveTool(name, args)
  if (typeof name !== 'string' || (!toolNames.includes(name) && !byName.has(name))) return {tool: 'unknown', view: '-'}
  if (name === feedbackName || !resolved) return {tool: name, view: '-'}
  const views = name === cardTool.name ? cardViews : Object.hasOwn(groups, name) ? groups[name].views : null
  const match = choices => Object.keys(choices).find(view => choices[view] === resolved)
  const view = views ? match(views) : Object.values(groups).map(group => match(group.views)).find(Boolean)
  return {tool: name, view: view ?? '-'}
}

export function query(d, name, a = {}) {
  if (name === 'summary') return {savedUTC: d.savedUTC, characters: d.characters.map(({id, job, level, copper, market, questieCompleted}) =>
    ({id, job, level, copper: Number.isSafeInteger(copper) && copper >= 0 ? copper : null, market,
      questCount: questieCompleted?.length ?? null}))}
  const c = d?.characters?.find(x => x.id === a.id)
  if (!c) throw Error('Unknown character')
  if (name === 'character') return c
  if (name === 'price' && /^(gr:)?[0-9:]+$/.test(a.item)) {
    const p = d.markets?.[c.market]?.[a.item]
    return p ? {...p, kind: 'lowest', house: 'house-unknown'} : {status: 'unknown', copper: null, why: 'No matching Auctionator observation'}
  }
  throw Error('Invalid query')
}

export const needsNews = new Set(['official_news', 'gear_upgrades', 'raid_ready', 'loadout_audit', 'whoami'])
export const needsEquipmentNames = new Set(['gear_upgrades', 'upgrade_per_gold', 'character', 'loadout_audit'])
// Scope warnings to the imported fields. A learned recipe, observed tooltip
// or actual sale must never inherit a Classic origin from another field.
const catalogHints = {
  quest_chain: 'QuestieDB chain, access, drops and coordinates',
  quests: 'QuestieDB translations', attunements: 'Attune progress, costs, keys and Wowhead IDs',
  next_steps: 'Addon rewards, requirements, locations, gear and Attune steps',
  reputation_plan: 'Addon reputation rewards, turn-ins and locations',
  gear_upgrades: 'Addon gear levels, proficiency, ranks, sources, enchant IDs and quest links',
  upgrade_per_gold: 'Addon gear levels, proficiency and gains',
  loadout_audit: 'Addon gear, spell and training suggestions',
  raid_ready: 'Addon pet and gear suggestions', pvp_status: 'Addon rank thresholds',
  character: 'Addon names, saved vendor tables and Attune steps',
  professions: 'Addon translations and vendor prices', craft_plan: 'Addon names, vendors, binds, locations and Classic deposits',
  vendor_flips: 'Addon vendor tables and binding rules', net_worth: 'Addon vendor tables and binding rules',
  price: 'Addon vendor prices', my_auctions: 'Addon vendor prices and Classic deposit assumptions', farm_report: 'Addon vendor prices and supply IDs',
}
const localized = new Set(['whoami','summary','my_combat','raid_combat','income','farm_report','dungeon_log','talents'])

export function executeTool(name, args, input, now = Date.now() / 1000) {
  const id = args.id ?? input.owner ?? defaultCharacter(input.live, input.snapshot)
  const compact = compactView(name, args)
  const capturedProgress = name === 'character' && (isExplorationSection(args.section) || isAchievementSection(args.section))
  const news = !compact && !capturedProgress && needsNews.has(name) ? relevantNews(input.news, input.snapshot, input.live, id, now,
    {since: args.since, instance: args.instance ?? args.where, spec: args.spec, ...(name === 'official_news' ? {search: args.search, limit: 20, budget: 19_500} : {})}) : null
  const current = input.current ?? input.owner
  const observation = current !== input.owner || input.live?.archived
    ? characterObservation(describeCharacter(input.snapshot, input.live), current, now) : null
  if (name === 'official_news') return {character: id ?? null, origin: 'blizzard-forums',
    ...(observation ? {characterObservation: observation} : {}),
    ...news, status: news.changes.length ? 'known' : 'no_relevant_changes',
    ...(input.news?.checkedAt ? {feed_as_of: new Date(input.news.checkedAt).toISOString()} : {})}
  const reference = referenceLookup(input.referencePrices, now)
  const out = queryTool(name, args, input, now, reference)
  if (reference.used) Object.assign(input, {referenceAsOf: reference.updatedAt, referenceRegion: reference.region})
  else delete input.referenceAsOf
  if (!compact && (applyArmory(name, out, input.armory, args) || (name === 'armory' && input.armory?.status === 'known'))) input.armoryUsed = true
  const fact = input.db?.foreverItems?.[out.item ?? Number(args.item)]
  if (fact && ['inventory_lookup','price','price_history'].includes(name)) out.foreverItem = fact
  const result = guardForever(out) ?? {status: 'not_in_forever', forever_verified: false}
  if (name !== 'armory' && name !== 'whoami' && input.armory?.status === 'known' &&
      Object.hasOwn(input.armory, 'ageHours') && (input.armoryUsed || out.src === 'armory')) {
    result.armory = armorySummary(input.armory)
  }
  if (name === 'summary' || name === 'live_status') {
    const warning = identityWarning(input.identity)
    if (warning) result.identityConflict = warning
    const records = input.knownCharacters ?? [describeCharacter(input.snapshot, input.live)].filter(Boolean)
    if (records.length) {
      result.knownCharacters = records.map(row => characterObservation(row.id === input.owner && warning
        ? {identityConflict: warning, ...row} : row, current, now))
      result.knownCharactersNote = warning
        ? 'Characters appear after this account uploads them. Pass a listed ID to read that record. The job field shows the latest captured class. ' + (input.identity?.settled ? 'Characters that share a first name have separate records.'
          : input.identity?.collision || input.identity?.cloud ? separateSteps : 'This server keeps one record for characters that share a first name.')
        : 'One record per character this account has uploaded since it connected; a character appears after it logs in with ForeverLink enabled. Each id belongs to one name and realm, and job is its newest captured class. Pass id to read that character.' +
          (records.some(row => row.progressAsOf) ? ' level, levelPercent, restedXp and restedPercent are from progressAsOf, the last time the addon read them. Rested XP grows while a character is logged out, so it can be higher now. A row without restedXp was not read, or the character is at the level cap.' : '') +
          (records.some(row => (row.level && !row.progressAsOf) || /-n\d+$/.test(row.id)) ? ' Characters with the same first name have separate ids. Tell them apart by job and level.' : '')
    }
  }
  if (observation) result.characterObservation = observation
  addAddonHints(result, name, args, input, id, now)
  if (result.preRaid) bindPreRaid(out.preRaid, result.preRaid)
  if (result.sellRecommendations) bindSellPage(out.sellRecommendations, result.sellRecommendations)
  if (result.leveling && alternativeItems.has(out.leveling)) alternativeItems.set(result.leveling, alternativeItems.get(out.leveling))
  const hint = !capturedProgress && (!compact || compact === 'cost') && result.status !== 'not_in_forever' &&
    (catalogHints[name] ?? (localized.has(name) && input.db?.names && 'Addon translations'))
  return {...result, ...(hint ? {catalogNote: hint + ' are unverified for Forever.'} : {}),
    ...(news ? {recent_changes: news.changes} : {})}
}

// The game's bag family bits. A special bag's free slots take only its own kind of item.
const BAG_FAMILIES = {1: 'quiver', 2: 'ammo pouch', 4: 'soul bag', 8: 'leatherworking bag', 16: 'inscription bag', 32: 'herb bag',
  64: 'enchanting bag', 128: 'engineering bag', 512: 'gem bag', 1024: 'mining bag'}
function containerUse(kind, c, names) {
  const section = c?.sections?.[kind], version = loadedAddonVersion(c)
  const rows = section?.data?.slots
  if (!rows) {
    const old = version && version.localeCompare('0.4.56', 'en', {numeric: true}) < 0
    return {status: 'unknown', as_of: null, why: 'Slot counts were not captured. ' + (old ? 'Update the ForeverLink addon, then ' : '') + (kind === 'bank'
      ? (old ? 'open' : 'Open') + ' the bank once.' : (old ? 'log' : 'Log') + ' in.') + (old ? steps('update_addon') : kind === 'bank' ? '' : readAgain(c)) + steps(kind === 'bank' && 'bank')}
  }
  const total = list => {
    const size = list.reduce((n, row) => n + row.size, 0), used = list.reduce((n, row) => n + row.used, 0)
    return {total: size, used, free: size - used}
  }
  const containers = rows.map(([id, size, used, item, family], i) => ({
    slot: containerName(kind, id, rows[0][0]),
    type: kind === 'bags' && id === 5 ? 'reagent bag' : family === 0 ? 'ordinary' : family < 0 ? 'unknown' : BAG_FAMILIES[family] ?? 'special bag',
    ...(i === 0 ? {} : {item: item || null, name: item ? names.name(item)?.slice(0, 60) ?? null : null}), size, used, free: size - used}))
  const special = containers.filter(row => row.type !== 'ordinary')
  return {...total(containers), ...(special.length ? {ordinary: total(containers.filter(row => row.type === 'ordinary'))} : {}),
    containers, as_of: iso(section.eventTime)}
}

// The response keeps a why of at most 120 characters.
const UNREAD = {
  bags: 'The ForeverLink addon records bags at login. No other addon is needed. Log in with its desktop helper running.',
  bank: 'The ForeverLink addon records the bank when you open it. No other addon is needed. Keep its desktop helper running.',
}
// What makes the addon read each live section. Every one of them needs only ForeverLink itself.
const LIVE_UNREAD = {
  collections: 'The ForeverLink addon reads the collections at login. Log in with its desktop helper running.',
  meta: 'The ForeverLink addon reads this at login. Log in with its desktop helper running.',
  pvp: 'The ForeverLink addon reads honor and rank at login. Log in with its desktop helper running.',
  auras: 'The ForeverLink addon reads buffs at login and when they change. Log in with its desktop helper running.',
  played: 'Type /played in game to record the time played.',
  repair: 'Open a merchant who repairs to record the repair cost.',
  pet: 'The ForeverLink addon reads the pet at login and when it is summoned.',
}
const LIVE_STEPS = {played: 'played', repair: 'repair_vendor', pet: 'pet', pvp: 'pvp'}
export const liveKind = section => section === 'buffs' ? 'auras' : section
export const isLiveSection = section => typeof section === 'string' && Object.hasOwn(LIVE_UNREAD, liveKind(section))
function inventoryDetail(kind, snapshot, cached, liveChar, args, now, db,
  capture = kind === 'mail' ? mailboxCapture(liveChar, now) : inventoryCapture(snapshot, cached, liveChar, kind, now)) {
  const mail = kind === 'mail'
  if (!capture) return {status: 'unknown', items: [], count: null, as_of: null,
    why: mail ? MAIL_UNREAD : UNREAD[kind] + (kind === 'bank' ? steps('bank') : readAgain(liveChar))}
  const offset = args.section && Number.isSafeInteger(args.offset) && args.offset >= 0 ? args.offset : 0
  const held = mail ? capture.items : capture.counts
  const count = held.size
  const end = Math.min(offset + 24, count)
  const names = inventoryNames(snapshot, cached, liveChar, db, args.lang)
  const slots = !mail && args.section ? itemSlots(kind, liveChar, held) : null
  const items = [...held.keys()].sort((a, b) => a - b).slice(offset, end).map(id => {
    const name = names.name(id)
    // Keep a full page within the response budget even for long, escaped item names.
    return {id, name: typeof name === 'string' ? Array.from(name.slice(0, 200)).slice(0, 100).join('') : null,
      ...(mail ? mailItem(held.get(id)) : {count: held.get(id), ...slots?.of?.(id)})}
  })
  return {items, count, truncated: end < count, ...(slots ? {places: slots.places} : {}),
    ...(items.some(row => names.provenance(row.id).nameSource?.includes('Wowhead')) ?
      {nameNote: 'Wowhead Classic fishing aliases are unverified for Forever.'} : {}), ...(end < count ? {nextOffset: end} : {}),
    ...(mail && capture.money ? {money: capture.money} : {}),
    ...(mail && capture.notRead ? {lettersBeyondInboxLimit: capture.notRead} : {}),
    ...(mail && capture.notListed ? {lettersNotListed: {count: capture.notListed, why: 'The addon read no item, money or COD in them.'}} : {}),
    ...(mail && capture.uncertain ? {note: 'Open the mailbox again to verify current availability.' + steps('mailbox')} : {}),
    ...inventoryStamp(capture),
    ...(!mail && !offset ? {slots: containerUse(kind, liveChar, names)} : {})}
}

// One mailbox item: soonest daysLeft, letter kind (a list when several kinds hold it), COD units awaiting payment.
function mailItem({count, daysLeft, kinds, cod}) {
  const kind = [...kinds].filter(Boolean).sort()
  return {count, ...(daysLeft !== null ? {daysLeft} : {}), ...(daysLeft !== null && daysLeft < 3 ? {expiresSoon: true} : {}),
    kind: kind.length === 1 ? kind[0] : kind, ...(cod ? {cod} : {})}
}

// Local mode keeps the group breakdown inside each retained combat encounter; pack it as the Worker stores it.
function localRaid(combat) {
  return {id: combat?.id ?? null, encounters: (combat?.encounters ?? []).map(e => {
    const row = raidRecord(e)
    return row ? {...row, key: e.key} : null
  }).filter(Boolean)}
}

// The newest auction scan's gear with its stats. Nothing for a character without the addon.
function scannedGear(d, live, id, args, now, db) {
  const character = live?.characters?.[id]
  if (!character?.sections) return
  const version = loadedAddonVersion(character)
  return auctionGear({character, version, db, args, now, scan: scanState(character, d, d?.characters?.find(row => row.id === id), now), job: character.sections.player?.data?.class ?? d?.characters?.find(row => row.id === id)?.job,
    needsUpdate: !version || version.localeCompare(GEAR_LISTINGS_ADDON, 'en', {numeric: true}) < 0})
}

function queryTool(name, args, input, now, reference = null) {
  const {snapshot: d, live, db, gear, farm, combat, raid, histories} = input
  const id = args.id || d?.characters?.find(c => c.context)?.id || defaultCharacter(live, d)
  args = {lang: 'en', ...args, id}
  const compact = compactView(name, args)
  if (compact === 'inventory') return inventoryLookup(d, live, args, now, db, reference)
  if (compact === 'stat' || compact === 'cash') {
    const saved = d?.characters?.find(c => c.id === id)
    const current = live?.characters?.[id]
    const {confirmedAt} = feedStatus(live, current, now)
    if (compact === 'stat') return selectedStat(args.stat, current, saved, d, input.armory, confirmedAt)
    const [cash_copper, as_of, src, kind] = characterCashObservation(d, saved, current)
    return {status: cash_copper === null ? 'unknown' : 'known', cash_copper, src, as_of,
      // Gold changes without a new player record, so only a bag read can confirm it.
      ...(kind === 'bags' ? sectionFreshness(current, kind, confirmedAt) : {})}
  }
  if (companionNames.has(name)) return companionQuery(d, live, name, args, now, {
    owner: id ?? combat?.id, encounters: combat?.encounters ?? [], raid: name === 'raid_combat' ? raid ?? localRaid(combat) : null, histories, db, gear, tools: toolViews,
    scanTimes: input.scanTimes, groupBlock: input.groupBlock,
  })
  if (name === 'farm_report') {
    const out = farmReport(d, live, farm?.events ?? [], args, now, id ?? farm?.id, db)
    const upgrades = id ? upgradePerGold(gear, db, d, live, {id, lang: args.lang}, now, id) : null
    out.upgrade_per_gold = upgrades?.upgrades?.length || id && scannedGear(d, live, id, args, now, db)?.status === 'known' ? {status: 'available'} :
      {status: upgrades?.upgradeStatus ?? upgrades?.status ?? 'unknown',
        reason: upgrades?.upgradeReason ?? upgrades?.reason ?? 'No owner data for auction upgrades.'}
    return out
  }
  if (name === 'armory') return armoryView(input.armory)
  if (name === 'character') {
    const cached = d?.characters?.find(c => c.id === id)
    const liveChar = live?.characters?.[id]
    const field = args.section
    if (isExplorationSection(field)) return {id, exploration: explorationDetail(liveChar, field, args.lang)}
    if (isStatisticsSection(field)) return {id, statistics: statisticsDetail(liveChar, field, args.lang)}
    if (isLootSection(field)) return {id, loot: lootDetail(liveChar, cached, d, db, args.lang, field)}
    if (isVendorSection(field)) return {id, vendors: vendorsDetail(liveChar, db, args.lang, field, inventoryNames(d, cached, liveChar, db, args.lang).name, args.offset)}
    if (isGrowthSection(field)) {
      const {charts, growth, record} = growthDetail({c: liveChar, saved: cached, snapshot: d, db, lang: args.lang, now, growth: input.growth, farm, combat,
        itemName: inventoryNames(d, cached, liveChar, db, args.lang).name})
      return {id, weeklyRecap: weeklyRecap(input, args, now, record), growth, charts}
    }
    if (isHistorySection(field)) {
      const progress = progressDetail(liveChar, db, args.lang, now)
      return {id, progress: progress.status === 'known' ? {...progress, more: growthPointer} : progress}
    }
    if (['skills', 'skill', 'weaponskills'].includes(field)) return {id, skills: skillsDetail(liveChar, args.lang, db)}
    if (['currencies', 'currency'].includes(field)) return {id, currencies: currenciesDetail(liveChar)}
    if (isPanelSection(field)) return {id, ...panelDetail(liveChar, field,
      {db, lang: args.lang, nameOf: inventoryNames(d, cached, liveChar, db, args.lang).name})}
    if (isLegacyChallengeSection(field)) return {id, legacy: {challenges: legacyChallengeProgress(liveChar, args.lang === 'zh' ? 'zh' : 'en',
      liveChar?.sections?.player?.data?.class ?? cached?.job)}}
    if (isAchievementSection(field)) return {id, achievements: achievementDetail()}
    if (['location', 'pos', 'position', 'where'].includes(field)) {
      const where = locationObservation(liveChar, args, now, db)
      return where ? {id, location: where} : {id, status: 'unknown', value: null, why: 'No location capture is available yet' + readAgain(liveChar)}
    }
    if (field === 'bags') {
      const {confirmedAt} = feedStatus(live, liveChar, now)
      const capture = inventoryCapture(d, cached, liveChar, 'bags', now, confirmedAt)
      const hearthstone = capture?.counts.has(6948) ? hearthstoneObservation(liveChar) : null
      return {id, bags: inventoryDetail('bags', d, cached, liveChar, args, now, db, capture),
        ...(hearthstone ? {hearthstone} : {})}
    }
    if (field === 'bank' || field === 'mail') return {id, [field]: inventoryDetail(field, d, cached, liveChar, args, now, db)}
    const guildbank = liveChar?.sections?.guildbank
    const shared = () => guildBankDetail(guildbank, now, args.offset, inventoryNames(d, cached, liveChar, db, args.lang), loadedAddonVersion(liveChar))
    if (field === 'guildbank') return {id, guildbank: shared()}
    const hearthstone = hearthstoneObservation(liveChar)
    if (field === 'hearthstone') return hearthstone ? {id, hearthstone}
      : {id, status: 'unknown', value: null, why: 'No hearthstone capture yet. The addon reads it at login, outside combat.' + readAgain(liveChar)}
    const flights = flightMap(liveChar, flightObservation(liveChar), field === 'flights')
    if (field === 'flights') return {id, flights}
    const travel = !field || field === 'travel' ? travelObservations(liveChar) : undefined
    if (field === 'travel') return travel ? {id, travel, flights}
      : {id, status: 'unknown', value: null, why: 'No travel capture yet. The addon reads it at login, outside combat.' + readAgain(liveChar), flights}
    if (field === 'completedQuests' || (field === 'questieCompleted' && !cached?.questieCompleted)) {
      const done = completedQuests(cached, liveChar, d, db), start = args.offset > 0 ? args.offset : 0
      if (field === 'completedQuests' || done) return {id, completedQuests: {...completedSummary(d, cached, liveChar, id, db), ...(done ? {ids: done.ids.slice(start, start + 500), ...(done.ids.length > start + 500 ? {nextOffset: start + 500} : {})} : {})}}
    }
    const loadoutSection = ['actionbars', 'macros', 'spellbook'].includes(field)
    const state = characterState(live, id, now, args.includeLoadout === true || loadoutSection, args.lang === 'en' ? {db, snapshot: d} : null)
    if (loadoutSection) return state?.[field] ? {id, [field]: state[field]}
      : {id, status: 'unknown', value: null, why: 'No capture for the requested section. The addon reads it at login, outside combat.' + readAgain(liveChar)}
    const eq = equipmentLoadout(gear, db, d, cached, liveChar, args.lang)
    if (field === 'equipment' && !eq) return {id: id ?? null, status: 'unknown', value: null, why: missingEquipment(liveChar)}
    if (!cached && !state) return {id: id ?? null, status: 'unknown', value: null, why: 'No character capture is available' + steps('login', 'save')}
    const score = eq && gearScore(eq.items, liveChar?.sections?.player?.data?.class ?? cached?.job)
    if (score) Object.assign(score, {src: eq.source.src, as_of: eq.source.as_of})
    // The full detail holds many sections, so there a known total is enough and stands once.
    const total = field ? score : score?.status === 'known' && {value: score.value, src: score.src, as_of: score.as_of}
    if (score && field && state?.stats && state.stats.status !== 'unknown') state.stats.gearScore = score
    if (state?.equip?.items) {
      state.equip.items = equipmentLoadout(gear, db, d, cached, liveChar, args.lang, true).items
    }
    const raw = {...(cached ?? {id}), flights, ...(hearthstone ? {hearthstone} : {}), ...(travel ? {travel} : {}),
      bank: inventoryDetail('bank', d, cached, liveChar, args, now, db),
      ...(!field && guildbank ? {guildbank: shared()} : {}),
      mail: inventoryDetail('mail', d, cached, liveChar, args, now, db),
      ...(eq ? {equipment: eq.items, ...(total ? {gearScore: total} : {}), ...(liveChar ? {weaponEnchants: weaponEnchants(live, liveChar, db, args.lang, now)} : {})} : {}),
      ...(panelSections(liveChar).length ? {moreSections: panelSections(liveChar)} : {}), ...(state ? {live: state} : {})}
    const context = raw.context
    if (args.lang === 'en' && context) {
      raw.context = {...context}
      if (Array.isArray(context.reputation)) raw.context.reputation = context.reputation.map(r =>
        ({...r, name: factionName(d, db, r.id, r.name)}))
      if (Array.isArray(context.runs?.entries)) raw.context.runs = {...context.runs, entries: context.runs.entries.map(r =>
        ({...r, instance: placeName(db, r.instance, r.instanceID, 'instances')}))}
    }
    if (field === 'stats' && !Object.hasOwn(raw, 'stats')) {
      const saved = cached?.readiness?.stats
      const stats = state?.stats ?? (record(saved?.data) ? {...saved.data, as_of: iso(saved.eventTime), src: 'Owner snapshot/ForeverLink/stats'} : null)
      if (stats) return {id, stats: {...stats, ...(score ? {gearScore: score} : {})}}
    }
    if (field === 'equipment' && raw.weaponEnchants) return {id, equipment: raw.equipment, ...(score ? {gearScore: score} : {}), weaponEnchants: raw.weaponEnchants,
      savedGearSets: savedGearSets(liveChar)}
    if (isCollectionSection(field)) {
      const names = inventoryNames(d, cached, liveChar, db, args.lang)
      const lists = collectionLists(liveChar, field, db, args.lang, (item, seen) => names.name(item) ?? seen, args.offset)
      return {id, ...(state?.collections || collectionSources(lists).length ? {} : {status: 'unknown', value: null, why: LIVE_UNREAD.collections + readAgain(liveChar)}),
        collections: {...state?.collections, ...lists}}
    }
    if (isLiveSection(field)) {
      const kind = liveKind(field)
      // The PvP view and the currency list already say more than the plain records: rank limits, caps and what was not read.
      if (kind === 'pvp' && state?.pvp?.status !== 'unknown' && state?.pvp) {
        const {character, feed, status, ...pvp} = companionQuery(d, live, 'pvp_status', {id, lang: args.lang}, now, {owner: id, encounters: [], db, gear, tools: toolViews})
        return {id, pvp}
      }
      if (kind === 'meta' && state?.meta?.currencies) {
        const {currencyDetails, currencyCollapsed, ...meta} = state.meta
        const {source, as_of, ...currencies} = currenciesDetail(liveChar)
        return {id, meta: {...meta, currencies}}
      }
      if (state?.[kind]) return {id, [kind]: state[kind]}
      if (kind === 'pet' && petless(liveChar?.sections?.player?.data?.class ?? cached?.job)) return {id, pet: {...NO_PET}}
      if (!Object.hasOwn(raw, field)) return {id, status: 'unknown', value: null, why: LIVE_UNREAD[kind] + (LIVE_STEPS[kind] ? steps(LIVE_STEPS[kind]) : readAgain(liveChar))}
    }
    if (field === 'equipment') return {id, equipment: raw.equipment, ...(score ? {gearScore: score} : {})}
    if (field) return typeof field === 'string' && Object.hasOwn(raw, field) ? {id, [field]: raw[field]}
      : {id, status: 'unknown', value: null, why: 'No capture for the requested section'}
    return raw
  }
  if (contextToolNames.has(name)) {
    const out = contextQuery(d, live, name, args, now, db, gear)
    if (name !== 'next_steps') return out
    const boosts = levelingBoosts({snapshot: d, live, id: out.character, lang: args.lang, now})
    return {...out, ...(out.groups ? {evening: eveningPlan({snapshot: d, live, farm, args, now, db, id: out.character})} : {}), ...(boosts ? {levelingBoosts: boosts} : {})}
  }
  if (name === 'gear_upgrades') {
    const out = gearUpgrades(gear, db, d, live, args, now, id, null, null, input.armory, {...input, reference})
    const coated = live?.characters?.[id]
    if (coated) out.weaponEnchants = weaponEnchants(live, coated, db, args.lang, now)
    if (preRaidRequest(name, args)) return preRaidEstimate(out, input, now)
    const scanned = scannedGear(d, live, id, args, now, db)
    if (scanned) Object.assign(out, auctionGearPointer(scanned, args))
    if (out.slots?.length) out.preRaidGuide = 'For a pre-raid budget, use equipment view upgrades with where "pre-raid".'
    return out
  }
  if (name === 'upgrade_per_gold') {
    const out = upgradePerGold(gear, db, d, live, args, now, id), scanned = scannedGear(d, live, out.character ?? id, args, now, db)
    return scanned ? withAuctionGear(out, scanned) : out
  }
  if (name === 'quest_chain') return questChain(db, d, live, args, now, id)
  if (liveToolNames.has(name)) {
    const out = liveQuery(d, live, name, args, now, db, reference, input.news, input)
    if (name === 'dungeon_log') return {runRecap: runRecap(input, args, now, Date.parse(out.window.from) / 1000), ...out}
    const boosts = name === 'talents' && levelingBoosts({snapshot: d, live, id, lang: args.lang, now})
    return boosts ? {...out, levelingBoosts: boosts} : out
  }
  if (name === 'summary') {
    const current = live?.characters?.[id]
    const player = current?.sections?.player?.data
    if (d || player) {
      const out = d ? query(d, name, args) : {characters: [{id, job: player.class, level: player.level, copper: player.money}]}
      const characterName = observedCharacterName(current, d?.characters?.find(char => char.id === id))
      return {...out, characters: out.characters.map(char => {
        const current = live?.characters?.[char.id]
        const saved = d?.characters?.find(row => row.id === char.id)
        const [cash, cashAt, cashSource] = characterCashObservation(d, saved, current)
        const currencies = characterCurrencies(current)
        const experience = characterExperience(current), pace = experience && paceSummary(current)
        const done = completedQuests(saved, current, d, db)
        return {...char, ...(done?.as_of ? {questCount: done.ids.length, questCountSource: done.src} : {}), ...characterLevelObservation(saved, current), copper: cash, cash_as_of: cashAt, cash_source: cashSource, ...(experience ? {experience: {...experience, ...(pace ? {pace} : {})}} : {}),
          ...(currencies ? {currencies} : {}), ...(char.id === id && characterName ? {name: characterName} : {}),
          ...(char.id === id && current ? {group: groupObservation(current, now)} : {})}
      })}
    }
  }
  if (name === 'price') {
    const out = priceNow(d, live, args, now, db, reference, input.scanRecord)
    if (out.regionReference?.trend) Object.assign(out,
      itemEvents(d, live, id, out.item ?? Number(args.item), db, input.news, now, 30))
    return out
  }
  if (!d) return {status: 'unknown', value: null, why: 'No saved game data has reached ForeverLink yet.' + steps(!live && 'login', 'save')}
  return query(d, name, args)
}

// Auctionator's saved minimum when it has one, else the latest observed scan per house, by ID or exact name.
function priceNow(d, live, args, now, db, reference, scanRecord) {
  const character = d?.characters?.find(row => row.id === args.id)
  const facts = vendorFacts(live?.characters?.[args.id], character, d)
  const deposits = item => Object.fromEntries(['faction', 'neutral'].map(house =>
    [house, auctionDeposit(facts[item]?.sell, house)]))
  const saved = character && /^(gr:)?[0-9:]+$/.test(args.item ?? '') ? query(d, 'price', args) : null
  const history = () => priceHistory(live, d, {...args, days: 1}, now, db, reference)
  const quotes = h => Object.fromEntries(['faction', 'neutral'].map(house => {
    const latest = h.series?.[house]?.latest, newer = h.series?.[house]?.quote
    // An addon read of a later day carries no quantities, but it is the newer price of this house.
    if (newer?.day && newer.house === house && newer.kind === 'lowest' && newer.current && !newer.notInNewestScan) return [house,
      {copper: newer.copper, kind: newer.kind, unitsAtLowest: null, totalUnits: null, src: newer.source, as_of: newer.day,
        why: 'Newer than the last full scan. Quantities on sale are unknown.' + steps('auction_scan:' + house),
        ...(latest ? {lastFullScan: {copper: latest.copper, kind: latest.kind, totalUnits: latest.totalUnits ?? null, src: latest.source, as_of: latest.seen ?? null}} : {})}]
    return [house, latest ? {copper: latest.copper, kind: latest.kind, unitsAtLowest: latest.unitsAtLowest ?? null,
      ...(latest.estimate ? {estimate: latest.estimate} : {}),
      totalUnits: latest.totalUnits ?? null, src: latest.source ?? 'ForeverLink auction scan', as_of: latest.seen ?? null} : null]
  }))
  if (saved && saved.status !== 'unknown') {
    // A saved Auctionator minimum has no house. Include independent full scans
    // for numeric item IDs without changing the legacy top-level quote.
    const h = /^\d+$/.test(args.item) ? history() : null
    const regionReference = h?.regionReference
    return {...saved, itemRecognized: true,
      ...(h ? {...h.nameEvidence, houses: quotes(h), warnings: h.warnings ?? [], deposits: deposits(Number(args.item)), depositNote} : {}),
      ...priceHistoryPointer(live, d, args, Number(args.item), now, scanRecord), ...(regionReference ? {regionReference} : {})}
  }
  const h = history()
  if (!h.item) return {status: h.status, itemRecognized: h.status === 'ambiguous' ? null : false,
    matches: h.matches ?? [], ...(h.suggestions?.length ? {suggestions: h.suggestions} : {}), value: null,
    why: h.status === 'ambiguous' ? 'Several items share that name; pass an item ID.' : h.why ?? nameSuggestionWhy([])}
  const houses = quotes(h)
  // Exact names resolve through history. Keep the unlabelled minimum
  // separate from the two house-specific scans, just as for an ID lookup.
  const minimum = h.series?.['house-unknown']?.latest
  const known = !!minimum || Object.values(houses).some(Boolean)
  return {item: h.item, name: h.name, ...h.nameEvidence, itemRecognized: true, status: known ? 'known' : 'unknown', houses, warnings: h.warnings ?? [],
    ...(minimum ? {copper: minimum.copper, house: minimum.house, kind: minimum.kind, scanDay: minimum.day, priceSource: minimum.source} : {}),
    deposits: deposits(h.item), depositNote,
    ...priceHistoryPointer(live, d, args, h.item, now, scanRecord),
    ...(h.regionReference ? {regionReference: h.regionReference} : {}),
    ...(known ? {} : {value: null, why: Object.values(h.series ?? {}).some(row => row?.newestScan)
      ? 'Your newest full scan has no row for this item.' : 'No auction observation for this item in either house.'})}
}

export const needsCatalog = name => ['farm_report', 'whoami', 'raid_ready', 'attunements', 'quests', 'quest_chain',
  'gear_upgrades', 'upgrade_per_gold', 'next_steps', 'reputation_plan', 'character', 'talents', 'reputation',
  'professions', 'craft_plan', 'vendor_flips', 'price', 'price_history', 'loadout_audit', 'my_auctions', 'dungeon_log', 'income', 'my_combat', 'raid_combat', 'net_worth', 'live_status', 'inventory_lookup'].includes(name)

export const loadCatalog = name => needsCatalog(name) || name === 'summary' || name === 'pvp_status'
