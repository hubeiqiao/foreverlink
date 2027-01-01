import {buffRead, craftCounts, craftPageReferences, feedStatus, profName, rankPlanPage, sectionFreshness, withPlanRates} from './live-tools.mjs'
import {referenceLookup, referenceScope, REFERENCE_SOURCE} from './reference-prices.mjs'
import {isLiveSection, liveKind, needsCatalog, needsEquipmentNames} from './tool-query.mjs'
import {isExplorationSection} from './exploration.mjs'
import {legacyChallengePointer} from './legacy-challenges.mjs'
import {isAchievementSection} from './achievements.mjs'
import {isPanelSection} from './panels.mjs'
import {collectionSources, isCollectionSection} from './journals.mjs'
import {isStatisticsSection} from './statistics.mjs'
import {isHistorySection} from './histories.mjs'
import {isGrowthSection} from './growth.mjs'
import {isVendorSection} from './vendors.mjs'
import {COMPACT_NOTE, LEAN_NOTE, compactApplied, compactOption, compactWorn, enchantGroups, keepOptions} from './enchant-options.mjs'
import {BOARD_ROWS} from './auction-economics.mjs'
import {compactSell} from './sell-recommendations.mjs'
import {briefSteps, plain, withPlayerSteps} from './player-steps.mjs'

// Fields with no capture time keep a null timestamp. Mixed calculations list their input feeds.
const iso = value => {
  if (typeof value === 'string') return /^\d{4}-\d\d-\d\d(?:$|T)/.test(value) && Number.isFinite(Date.parse(value)) ? value : null
  // Smaller numbers are offsets, such as seconds from the pull, never capture times.
  return Number.isFinite(value) && value >= 1e9 && value < 1e11 ? new Date(value * 1000).toISOString() : null
}
const chronology = a => a.filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))
const object = v => v && typeof v === 'object' && !Array.isArray(v)
const reasonText = v => typeof v === 'string' && plain(v).length <= 512 ? v : null
const token = v => typeof v === 'string' && plain(v).length <= 120 ? v : null
const source = o => token(o.src) || token(o.source) || token(o.recipeSource) ||
  (typeof o.from === 'string' && /^(ForeverLink|BagBrother|Questie|DungeonsForever|Journalator)/.test(o.from) ? token(o.from) : null)
const timeOf = o => iso(o.as_of) || iso(o.asOf) || iso(o.eventTime) || iso(o.observedAt) || iso(o.seenAt) || iso(o.seen) ||
  iso(o.savedAt) || iso(o.endedAt) || iso(o.posted_at) || iso(o.quote_as_of) || iso(o.uploadedAt) || iso(o.at) || iso(o.day)
const liveReads = {
  quests: ['quests', 'guideStep', 'completedQuests', 'questDetail'], talents: ['talents', 'legacy', 'legacyChallenges', 'legacyTrack'], pvp_status: ['pvp'], reputation: ['rep'], professions: ['skills', 'craftCooldowns'],
  craft_plan: ['prices', 'pricesNeutral', 'pricesSaved', 'ahScan', 'ahScanNeutral', 'legacy', 'auctionResults'],
  price_history: ['ahScan', 'ahScanNeutral', 'prices', 'pricesNeutral'], vendor_flips: ['ahScan', 'ahScanNeutral', 'prices', 'legacy', 'auctions', 'auctionResults', 'player', 'bags', 'repair', 'ledgerDays'],
  my_auctions: ['auctions', 'auctionBids', 'auctionPending', 'auctionResults', 'prices', 'ahScan'], income: ['auctionPending', 'auctionResults', 'ledgerDays'],
  loadout_audit: ['actionbars', 'macros', 'spellbook', 'bags', 'talents', 'equip'],
  raid_ready: ['equip', 'bags', 'pet', 'stats', 'auras', 'rep', 'repair', 'lockouts'],
  reputation_plan: ['rep', 'quests', 'bags', 'ahScan'], reputation: ['rep'], net_worth: ['bags', 'bank', 'mail', 'equip', 'player', 'auctions', 'auctionResults', 'ahScan', 'meta', 'ledgerDays'],
  summary: ['meta'],
  next_steps: ['quests', 'equip', 'rep', 'guideStep', 'completedQuests'], gear_upgrades: ['equip', 'quests', 'weaponEnchants'], upgrade_per_gold: ['equip', 'ahScan', 'gearListings'],
  quest_chain: ['quests', 'pos', 'offers', 'completedQuests'], dungeon_log: ['player', 'lockouts', 'lockoutDetail'],
  character: ['stats', 'equip', 'repair', 'pet', 'auras', 'played', 'meta', 'pvp', 'collections', 'bags', 'weaponEnchants', 'petCare'],
}
const savedReads = {net_worth: ['bindings', 'ledger'], income: ['ledger', 'runs', 'nit'], farm_report: ['ledger', 'runs'],
  my_auctions: ['ledger'], vendor_flips: ['ledger'],
  raid_ready: ['reputation'], reputation_plan: ['rep', 'bindings'], attunements: ['attune', 'bindings'], next_steps: ['attune', 'bindings']}
const sectionKinds = {skills: 'skills', skill: 'skills', weaponskills: 'skills', currencies: 'meta', currency: 'meta'}
const loadoutSections = ['actionbars', 'macros', 'spellbook']
const useSnapshot = new Set(['summary', 'character', 'professions', 'craft_plan', 'quest_chain', 'gear_upgrades', 'upgrade_per_gold',
  'price', 'price_history', 'net_worth', 'next_steps', 'raid_ready', 'loadout_audit', 'whoami'])
const useQuestDB = new Set(['quests', 'quest_chain', 'reputation_plan', 'next_steps', 'raid_ready', 'whoami'])

export function evidenceFor(name, out, inputs, id, args, now = Date.now() / 1000) {
  const {snapshot, live, db, gear} = inputs
  const c = live?.characters?.[id]
  const char = snapshot?.characters?.find(x => x.id === id)
  const rows = new Map()
  const put = (src, as_of, freshness) => rows.set(src, {...rows.get(src), src, as_of: iso(as_of), ...freshness})
  const feed = out.feed ?? out.live?.feed ?? feedStatus(live, c, now)
  const freshness = kind => sectionFreshness(c, kind, feed.confirmedAt)
  const exploration = name === 'character' && isExplorationSection(args?.section)
  const achievements = name === 'character' && isAchievementSection(args?.section)
  const statistics = name === 'character' && isStatisticsSection(args?.section)
  const vendors = name === 'character' && isVendorSection(args?.section)
  const history = name === 'character' && isHistorySection(args?.section) ? out.progress ?? out.loot : vendors ? out.vendors : out.recordedGold
  const panel = name === 'character' && isPanelSection(args?.section)
  const liveOnly = name === 'character' && (isLiveSection(args?.section) || isCollectionSection(args?.section) || args?.section === 'completedQuests')
  const growth = name === 'character' && isGrowthSection(args?.section)
  const sectionOnly = name === 'character' && (liveOnly || growth || vendors || isHistorySection(args?.section) || exploration || achievements || statistics || panel || ['bank', 'bags', 'mail', 'guildbank', 'hearthstone', 'travel', 'flights', 'location', 'pos', 'position', 'where', ...Object.keys(sectionKinds), ...loadoutSections].includes(args?.section))
  if (exploration && out.exploration?.as_of) put(out.exploration.src, out.exploration.as_of)
  const totals = statistics ? out.statistics : out.lifetimeBossKills
  if (totals?.as_of) put(totals.src, totals.as_of, freshness('statistics'))
  if (history?.as_of) put(history.src, history.as_of, freshness(vendors ? 'vendors' : out.loot ? 'lootLedger' : 'timeLedger'))
  if (growth) put(out.growth.src, out.growth.as_of)
  const kind = sectionOnly && sectionKinds[args.section]
  if (kind && c?.sections?.[kind]) put((c.sections[kind].source || 'ForeverLink') + '/' + kind, c.sections[kind].eventTime, freshness(kind))
  const panelCapture = panel ? out.stable ?? out.gearSets ?? out.titles : null
  if (panelCapture?.as_of) put(panelCapture.src, panelCapture.as_of)
  for (const pet of [out.pet, out.live?.pet]) for (const list of [pet?.stabledPets, pet?.learnedAbilities]) if (list?.as_of) put(list.src, list.as_of)
  const inventory = name === 'gear_upgrades' ? out.sources : ['character', 'craft_plan'].includes(name) ? out : null
  for (const kind of ['bank', 'bags', 'mail', 'guildbank']) {
    const capture = inventory?.[kind]
    if (capture?.src) {
      const liveSource = (c?.sections?.[kind]?.source || 'ForeverLink') + '/' + kind
      put(capture.src, capture.as_of, capture.src === liveSource ? freshness(kind) : {})
    }
    if (capture?.places?.src) put(capture.places.src, capture.places.as_of)
  }
  if (sectionOnly && out.hearthstone?.src) put(out.hearthstone.src, out.hearthstone.as_of)
  if (sectionOnly && out.location?.src) put(out.location.src, out.location.as_of)
  const onlyKind = liveOnly && liveKind(args.section.split('.')[0])
  const putLive = kind => {
    const read = kind === 'auras' && buffRead(c)
    const sec = read || c?.sections?.[kind] || c?.unavailable?.[kind]
    if (sec) put((sec.source || 'ForeverLink') + '/' + kind, sec.eventTime,
      read?.partial ? {state: 'as_of', explain: read.explain} : freshness(kind))
  }
  if (onlyKind) putLive(onlyKind)
  if (onlyKind === 'collections') for (const list of collectionSources(out.collections)) put(list.src, list.as_of, freshness(list.src.split('/').at(-1)))
  const loadout = sectionOnly && loadoutSections.includes(args.section) ? out[args.section] : null
  if (loadout) put((loadout.src || loadout.source || 'ForeverLink') + '/' + args.section, loadout.as_of ?? loadout.eventTime, freshness(args.section))
  if (out.flights?.src) put(out.flights.src, out.flights.as_of)
  if (Array.isArray(out.travel) && c?.sections?.travel) {
    const {source, eventTime} = c.sections.travel
    put((source || 'ForeverLink') + '/travel', eventTime)
  }
  for (const k of sectionOnly ? [] : liveReads[name] || []) putLive(k)
  if (name === 'craft_plan' || name === 'professions') {
    for (const [k, r] of Object.entries(c?.recipes || {})) {
      if (!k.trim()) continue
      const profession = args?.lang === 'zh' ? k : profName(k, {lang: 'en'}, db, r.data?.skillLine)
      put((r.source || 'ForeverLink') + '/recipes/' + profession, r.eventTime)
    }
    for (const [k, r] of Object.entries(char?.savedRecipes?.professions || {})) put('SavedVariables:DungeonsForeverProf/' + k, r.observedAt)
  }
  for (const k of savedReads[name] || []) {
    const at = char?.context?.saved_at?.[k]
    if (at) put('owner snapshot/' + k, at)
  }
  if (!sectionOnly && useSnapshot.has(name)) {
    for (const [k, at] of Object.entries(snapshot?.savedUTC || {})) if (k.endsWith('-BagBrother') && (!id || k.startsWith(id.split('-')[0]))) put('SavedVariables:BagBrother', at)
  }
  if (name === 'price' && out.scanDay) put((out.priceSource ?? 'Auctionator SavedVariables') + '/market minimum', out.scanDay)
  if (useQuestDB.has(name) && db) put('QuestieDB', db.as_of)
  if (['gear_upgrades', 'upgrade_per_gold', 'raid_ready', 'next_steps'].includes(name) && gear) put('DungeonsForeverGear', gear.as_of)
  if (name === 'gear_upgrades' && out.sources?.items?.as_of) put(out.sources.items.from, out.sources.items.as_of)
  if (['my_combat', 'raid_combat'].includes(name) && out.bossHealth?.src) put(out.bossHealth.src, out.bossHealth.as_of, freshness('bossHealth'))
  if (name === 'my_combat' && out.damageMeter?.src) put(out.damageMeter.src, out.damageMeter.as_of, freshness('ownfights'))
  if (name === 'my_combat') put('Durable Object/owner encounter summaries', out.as_of)
  if (name === 'raid_combat') put('Durable Object/group encounter breakdowns', out.as_of)
  if (name === 'farm_report') put('Durable Object/owner farm timeline', out.as_of)
  if (name === 'raid_ready') {
    for (const capture of [out.durability, out.pet, out.hit]) if (capture?.src) put(capture.src, capture.asOf)
  }
  for (const change of (name === 'official_news' ? out.changes : out.recent_changes) ?? []) put(change.url, change.posted_at)
  if (name === 'loadout_audit' || name === 'raid_ready' || name === 'pvp_status') {
    for (const [addon, times] of Object.entries(snapshot?.knowledge?.sources || {})) put(addon, chronology(Object.values(times))[0])
  }
  if (inputs.armoryUsed) put('armory', inputs.armory?.as_of)
  if (inputs.referenceAsOf) put('TradeSkillMaster region prices', inputs.referenceAsOf, {scope: referenceScope(inputs.referenceRegion)})
  if (out.feed) put('live companion/heartbeat', live?.heartbeat?.at)
  for (const row of [out, ...(name === 'summary' ? out.characters ?? [] : []), out.character]) {
    if (row?.level_source && row.level_as_of) put(row.level_source, row.level_as_of)
    if (row?.cash_source && row.cash_as_of) put(row.cash_source, row.cash_as_of)
  }
  if (name === 'reputation' && out.factions?.some(row => row.vendors?.some(vendor => vendor.locationSource === 'QuestieDB'))) {
    put('QuestieDB', db?.as_of)
  }
  const explicitTime = timeOf(out)
  const as_of = explicitTime ?? chronology([...rows.values()].map(r => r.as_of))[0] ?? null
  const nameSources = !exploration && !achievements && needsCatalog(name) && db?.names?.sources
  if (nameSources && (args?.lang !== 'zh' || needsEquipmentNames.has(name))) {
    put(args?.lang === 'zh' ? 'Installed addon name catalog' : 'Installed addon English name catalog',
      chronology(Object.values(nameSources).flatMap(Object.values))[0])
  }
  const observations = [...rows.values()]
  return {src: observations.length ? observations.map(r => r.src).join(' + ') : 'ForeverLink/' + name, as_of, observations}
}

// Sections a tool reads from the live capture, for trimming per-section ages from a feed that is not live.
export const liveSectionsFor = name => liveReads[name] ?? null

// One table for source names, and stamps inherited from the enclosing object, keep every value
// traceable without repeating the same source and capture time on each row.
export const PROVENANCE_NOTE = 'src is a key of sourceTable. An object without src or as_of inherits that field from the nearest enclosing object.'
export function compactProvenance(data) {
  if (!object(data)) return data
  const table = new Map()
  const keyOf = src => {
    if (!table.has(src)) table.set(src, 's' + (table.size + 1))
    return table.get(src)
  }
  const walk = (v, parent) => {
    if (Array.isArray(v)) return v.map(x => walk(x, parent))
    if (!object(v)) return v
    const own = {src: Object.hasOwn(v, 'src') ? v.src : parent?.src, as_of: Object.hasOwn(v, 'as_of') ? v.as_of : parent?.as_of}
    const result = {}
    for (const [k, x] of Object.entries(v)) {
      if (k === 'src' && parent && x === parent.src) continue
      if (k === 'as_of' && parent && x === parent.as_of) continue
      result[k] = k === 'src' && typeof x === 'string' ? keyOf(x) : walk(x, own)
    }
    return result
  }
  const compacted = walk(data, null)
  if (!table.size) return compacted
  return {...compacted, sourceTable: Object.fromEntries([...table].map(([src, key]) => [key, src])), provenance: PROVENANCE_NOTE}
}

// The inverse, for tests and diagnostics: every object gets its resolved source name and capture time.
export function expandProvenance(data) {
  const table = data?.sourceTable ?? {}
  const walk = (v, parent) => {
    if (Array.isArray(v)) return v.map(x => walk(x, parent))
    if (!object(v)) return v
    const src = Object.hasOwn(v, 'src') ? (typeof v.src === 'string' ? table[v.src] : v.src) : parent?.src
    const own = {src, as_of: Object.hasOwn(v, 'as_of') ? v.as_of : parent?.as_of}
    const result = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'src' || k === 'as_of' ? own[k] : walk(x, own)]))
    for (const k of ['src', 'as_of']) if (!Object.hasOwn(result, k) && own[k] !== undefined) result[k] = own[k]
    return result
  }
  const {sourceTable, provenance, ...rest} = data
  return walk(rest, null)
}

const NULL_REASON = 'No supporting observation for this field'
const PARTS = 'The parts of this answer were captured at different times. Each dated part has its own time.'
// A reason too long to repeat still gives its first sentence.
const firstSentence = v => typeof v === 'string' ? plain(v).match(/^.{1,300}?(?:[.!?](?=\s|$)|。|！|$)/s)?.[0] || null : null
const noValue = entries => {
  const empty = entries.filter(([, x]) => hasNull(x)).map(([k]) => k)
  return empty.length ? 'No value for: ' + empty.slice(0, 6).join(', ') + (empty.length > 6 ? ` and ${empty.length - 6} more` : '') + '.' : null
}
const MAX_RESPONSE = 48 * 1024
const GEAR_CONTINUATION_BASE = 1_000_000
const gearCandidateFields = new Set(['item', 'name', 'itemLevel', 'gain', 'owned', 'location', 'source', 'sourceKind',
  'clientSource', 'current_unknown', 'needsLevel', 'quest', 'questState', 'origin', 'forever_verified',
  'stats', 'suffixID', 'suffixName', 'setID', 'setName', 'zoneBonus', 'fromQuest', 'breaksSet'])
const hasNull = value => value === null || (Array.isArray(value) && value.some(hasNull))

// Compact projections already stamp their fact groups. Keep both MCP representations.
export function buildCompactResult(out, replacer, lang, firstStep) {
  const wrap = data => {
    data = withPlayerSteps(data, lang, firstStep)
    return {structuredContent: data, content: [{type: 'text', text: JSON.stringify(data, replacer)}]}
  }
  const result = wrap(out)
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength + 1024 <= MAX_RESPONSE) return result
  return wrap({status: 'truncated', value: null, src: out.src ?? null, as_of: out.as_of ?? null,
    why: 'Use the full view with pagination or specify an exact item ID.',
    ...(out.demo ? {demo: true, demo_note: out.demo_note} : {})})
}

const flipFields = ['item', 'name', 'buyHouse', 'sellHouse', 'buyPrice', 'sellPrice', 'breakEvenCopper', 'stopCopper', 'unitsToBuy',
  'netProfitEach', 'profitTotal', 'salesPerDay', 'vendorBuy', 'recommendBuy']

export function buildToolResult(out, evidence, offset = 0, card = null, replacer, {craft, grounding, followUp, visual, lang, firstStep} = {}) {
  let truncated = false
  let hasMore = false
  const encoder = new TextEncoder()
  const challenges = out.legacy?.challenges
  const deathHeadlines = out.recentDeaths?.map(({diedAt, zone, instance, summary}) => ({diedAt, zone, instance, summary}))
  // Preserve transaction fields on short pages as well as on full pages.
  const saleRows = [...(out.crossHouse ?? []), ...(out.buyAndVendor?.items ?? []), ...(out.buyAtNeutralAndVendor?.items ?? []),
    ...(out.listings ?? [])].filter(row => row?.deposit || row?.sellHouse === 'vendor')
  const optional = out.sources?.optionalAddons ?? out.optionalAddons
  const addonRows = new Set([optional, out.addonHint, ...(out.additionalAddonHints ?? [])])
  const armoryEquipment = out.sources?.equipment?.src === 'armory' ? out.sources.equipment : null
  const completeRows = new Set([armoryEquipment, ...addonRows, ...Object.values(optional ?? {}),
    ...(out.craftAndVendor ?? []), ...saleRows, ...saleRows.map(row => row.deposit).filter(Boolean),
    ...Object.values(out.deposits ?? {}), ...(out.factions ?? []).flatMap(row => row.vendors ?? [])])
  const priceDays = new Set(Object.values(out.series ?? {}).map(s => s?.days).filter(Array.isArray))
  if (priceDays.size && out.regionReference?.history) priceDays.add(out.regionReference.history)
  // Page candidates independently of the equipped items and enchant summary.
  const gearSlots = Array.isArray(out.slots) && (out.enchants || out.slots.some(slot => Array.isArray(slot.owned))) ? out.slots : []
  const upgradeLists = gearSlots.map(slot => slot.upgrades).filter(Array.isArray)
  const candidates = new Set(upgradeLists.flat())
  // Page whole options with their sources and quotes, the equipped scope and neck first.
  // Upgrades come before options, so a crowded first page still has one for every slot.
  const optionLists = enchantGroups(out.enchants).map(row => row.options).filter(Array.isArray)
  const gearLists = [...upgradeLists, ...optionLists, out.sets, ...gearSlots.map(slot => slot.owned)].filter(Array.isArray)
  let gearPage
  let compactGear = false, leanGear = false
  const sets = Array.isArray(out.sets) ? out.sets : []
  const setLists = sets.flatMap(set => [set.pieces, set.bonuses]).filter(Array.isArray)
  const setRows = setLists.flat()
  const inventoryLists = [out.equipment, out.travel, out.live?.equip?.items, out.enchants?.enchanted, out.enchants?.unenchanted,
    ...gearSlots.map(slot => slot.current), ...setLists, ...setRows.map(row => row.locations)].filter(Array.isArray)
  const inventoryRows = [...inventoryLists.flat(), ...gearSlots.flatMap(slot => slot.owned ?? []), ...sets]
  const gearGroups = new Set(gearSlots)
  const options = new Set(optionLists.flat())
  const inventory = new Set([out.enchants, out.live?.equip, gearSlots, ...gearGroups, ...inventoryLists, ...inventoryRows,
    ...inventoryRows.map(row => row?.enchant)])
  const wornRows = new Set(gearSlots.flatMap(slot => slot.current ?? []))
  const appliedEnchants = new Set((out.enchants?.enchanted ?? []).map(row => row.enchant))
  const limitString = t => {
    if (t.length <= 2048) return t
    truncated = true
    return t.slice(0, 2048)
  }
  // Each panel is one dated capture that the addon keeps small. A cut list would read as the whole one.
  const panels = new Set([...Object.values(out.series ?? {}).map(row => row?.scans), out.scanRecord,
    ...[out.stable, out.gearSets, out.titles, out.legacy?.rewardTrack, out.weaponEnchants,
    ...[out.pet, out.live?.pet].flatMap(pet => [pet?.stabledPets, pet?.learnedAbilities])].filter(panel => panel?.status)])
  const visit = (v, inherited, cap, depth = 0) => {
    if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return null
    if (typeof v === 'number' && v === 0) return 0
    if (typeof v === 'string') return limitString(v)
    if (typeof v !== 'object') return v
    // The BiS table and the scanned gear bound themselves. Never cut it.
    if (panels.has(v) || v === out.bis || v === out.activeSets || v === out.ownedFixes || v === out.auctionGear) return v
    if (depth > 16) { truncated = true; return null }
    if (v === challenges) {
      // All challenge rows and counts describe the same addon capture. Stamp the group once.
      const {eventTime, ...data} = v
      const as_of = iso(eventTime)
      const why = data.reason ?? (!as_of ? 'No recorded source timestamp' : 'Null dates and criteria values are unavailable or do not apply.')
      return {...data, src: data.src ?? 'ForeverLink/legacyChallenges', as_of, why}
    }
    if (Array.isArray(v)) {
      // Five recent deaths are a separate owner snapshot. A fight offset never
      // pages them, and a short page must not slice fields off their summaries.
      if (v === out.recentDeaths || v === deathHeadlines) return v.map(row => visit(row, {...inherited, ...out.recentDeathsSource}, Infinity, depth + 1))
      // Armory rows are also represented in slots.current. If the full profile
      // crowds out the comparison, keep every slot and its original source.
      if (v === out.equipment && armoryEquipment && cap < 64) {
        truncated = true
        return v.map(({slot, id, name, source, as_of}) => ({slot, id, name, source, src: source, as_of,
          ...(!as_of || !name ? {why: 'Armory name or update time unavailable.'} : {})}))
      }
      // The board is a small printable table of plain values. Its lists and tuples stay whole.
      // The resale tables cover the whole market, so every page and vendor offset keeps them.
      // The two house dates apply to every page, including abbreviated flips.
      if (v === out.priceSources && v.some(p => p.depthAsOf)) return v.map(x => visit(x, inherited, Infinity, depth + 1))
      if (v === out.resale?.nearest) return v.map(x => visit(x, inherited, Infinity, depth + 1))
      if (v === out.board?.rows || v === out.board?.columns || v === out.slowLots?.rows || v === out.slowLots?.columns || v === out.resale?.rows || v === out.resale?.columns || Object.values(out.byDirection ?? {}).includes(v)) return v
      // The event selector limits these stamped rows. Preserve each link and relation together.
      if (v === out.marketEvents) return v
      // The flight list shares one source and capture time, even after a cooldown refresh.
      if (v === out.completedQuests?.ids || v === out.flights?.nodes || v === out.flights?.undiscovered) return v
      // Only the recipe lists use the profession cursor. The short timer summary spans every page.
      if (v === out.cooldowns) return v.map(x => visit(x, inherited, cap, depth + 1))
      // Key bindings are one capture of [key, command] pairs. Keep the whole list to answer "is X free".
      if (v === out.actionbars?.bindings || v === out.live?.actionbars?.bindings) return v
      // The same for the filled buttons and the spells to learn. In the full detail they give way when space runs out.
      const filled = v === out.actionbars?.slots
      if (filled || v === out.actionbars?.other || v === out.spellbook?.notLearned ||
          cap >= 64 && [out.live?.actionbars?.slots, out.live?.actionbars?.other, out.live?.spellbook?.notLearned].includes(v)) {
        if (!filled || cap >= 64) return v
        // Beside a very long list of bindings, name the columns once. Only then leave out buttons.
        const most = cap >= 24 ? Infinity : cap * 8
        if (v.length > most) truncated = true
        return {columns: ['slot', 'type', 'id', 'name', 'keys'],
          rows: v.slice(0, most).map(row => [row.slot, row.type, row.id, row.name, ...(row.keys ? [row.keys] : [])])}
      }
      if (gearPage?.has(v)) return gearPage.get(v).map(x => visit(x, inherited, cap, depth + 1))
      // Auction series are chronological and have no continuation cursor.
      if (priceDays.has(v) && v.length > cap) {
        truncated = true
        return v.slice(-cap).map(x => visit(x, inherited, cap, depth + 1))
      }
      if (inventory.has(v) || v === out.additionalAddonHints) return v.map(x => visit(x, inherited, cap, depth + 1))
      // The board prints before the rows, so a crowded first page keeps the deciding prices of every flip on it.
      if (v === out.crossHouse && !offset && v.length > cap) {
        truncated = true
        hasMore = offset !== null
        const brief = v.slice(cap, BOARD_ROWS).map(row => Object.fromEntries(flipFields.filter(key => row[key] !== undefined).map(key => [key, row[key]])))
        for (const row of brief) completeRows.add(row)
        return [...v.slice(0, cap), ...brief].map(x => visit(x, inherited, cap, depth + 1))
      }
      const pageable = !craft && offset !== null && !gearLists.length && depth === 1
      const start = pageable ? offset : 0
      if (start || v.length - start > cap) truncated = true
      if (pageable && v.length > start + cap) hasMore = true
      return v.slice(start, start + cap).map(x => visit(x, inherited, cap, depth + 1))
    }
    const inventoryRow = inventory.has(v), gearRow = wornRows.has(v) || candidates.has(v)
    if (compactGear) {
      if (options.has(v)) return visit(compactOption(v), inherited, Infinity, depth)
      const slim = wornRows.has(v) ? compactWorn(v, leanGear) : appliedEnchants.has(v) ? compactApplied(v) : null
      if (slim) {
        v = slim
        inventory.add(slim.enchant)
      }
    }
    // Reviews and recaps bound their own rows. Cutting them again would change their meaning.
    if (v === out.combinedPlan || v === out.disenchant || v === out.resale || options.has(v) || v === out.review || v === out.runRecap || v === out.weeklyRecap) cap = Infinity
    const localSource = source(v)
    const observed = localSource && evidence.observations.filter(r => r.src === localSource || r.src.startsWith(localSource + '/'))
    const datedSource = observed?.length ? chronology(observed.map(r => r.as_of))[0] : null
    const declaredTime = Object.hasOwn(v, 'as_of') || Object.hasOwn(v, 'asOf') || Object.hasOwn(v, 'eventTime') || Object.hasOwn(v, 'savedAt')
    const at = timeOf(v) ?? (declaredTime ? null : localSource ? datedSource ?? null : inherited.as_of)
    // Keep the complete source list at the root of diagnostics. Repeating it on every
    // nested group would crowd the optional reader summary out of the sources budget.
    const inheritedSource = depth === 1 && out.sources?.optionalAddons ? 'ForeverLink' : inherited.src
    const src = addonRows.has(v) ? 'ForeverLink/optional addons'
      : localSource ?? (gearGroups.has(v) ? 'ForeverLink/gear comparison' : inheritedSource)
    const stamp = {src, as_of: at}
    const keys = Object.keys(v)
    let selected = keys
    if (cap === 1 && candidates.has(v)) selected = keys.filter(key => gearCandidateFields.has(key))
    else if (depth > 1 && keys.length > cap && !inventoryRow && !candidates.has(v) && !completeRows.has(v)) selected = keys.slice(0, cap)
    if (selected.length < keys.length) truncated = true
    // The response's catalogNote already says that every catalog row is unverified for Forever.
    if (compactGear && out.catalogNote && gearRow) selected = selected.filter(key => key !== 'origin' && key !== 'forever_verified')
    const entries = selected.filter(k => k !== 'src' && k !== 'as_of' && k !== 'why').map(k => {
      // Item stat maps inherit the item's stamp. A follow-up call's arguments must remain valid input.
      if (completeRows.has(v) && Array.isArray(v[k]) &&
          ['hours', 'estimatedCopper', 'worstCaseIfExpiresCopper'].includes(k)) return [k, v[k]]
      // A zone bonus is one cited fact, and a stat without its amount says nothing. Keep both whole.
      if (k === 'zoneBonus' || k === 'fromQuest' || (k === 'effect' && v[k]?.amount > 0)) return [k, v[k]]
      if ((['stats', 'weapon'].includes(k) && (v.item != null || v.id != null && v.slot != null) && object(v[k])) ||
          (k === 'args' && v === out.history)) return [k, v[k]]
      const localTime = iso(v[k.replace(/_copper$/, '') + '_as_of'])
      // A short page must not cut off a later warning or the house it applies to.
      const childCap = k === 'warnings' && completeRows.has(v) ? Infinity : cap
      return [k, visit(v[k], localTime ? {...stamp, as_of: localTime} : stamp, childCap, depth + 1)]
    })
    if (compactGear && v === out.enchants) entries.push(['compacted', leanGear ? COMPACT_NOTE + ' ' + LEAN_NOTE : COMPACT_NOTE])
    if (['unknown', 'unavailable', 'not_found'].includes(v.status) && !entries.some(([, x]) => hasNull(x)) &&
        !Object.hasOwn(v, 'value')) entries.push(['value', null])
    if ((v.why && out.leveling) || !at || entries.some(([k, x]) => k !== 'enchant' && hasNull(x))) {
      // Data with a few empty fields names them. The generic sentence would read as if the whole answer were unsupported.
      const unknown = ['unknown', 'unavailable', 'not_found'].includes(v.status)
      const why = reasonText(v.why) || (depth ? token : reasonText)(v.reason) || firstSentence(v.reason) || (unknown && depth && (out.why || out.reason) ? 'For the reason given at the top of this answer.' : null) ||
        (!at ? depth || unknown ? 'No recorded source timestamp' : PARTS : unknown ? NULL_REASON : noValue(entries))
      if (why) stamp.why = why
    } else if (reasonText(v.why)) stamp.why = v.why
    return Object.fromEntries([...entries, ...Object.entries(stamp)])
  }
  const withEvidence = (normalized, rows = evidence.observations) => ({...normalized,
    evidence: rows.slice(0, 24).map(r => r.as_of == null ? {...r, why: 'No recorded source timestamp'} : r)})
  // The RPC response carries structured and text representations, including text escaping.
  const finish = data => {
    const guidance = grounding?.(data)
    const ready = withPlayerSteps(compactProvenance(guidance ? {...data, grounding: guidance} : data), lang, firstStep)
    // The funded plan precedes price comparisons, even when there is nothing to buy.
    const result = ready.sellRecommendations?.capitalPlan
      ? (({notLive, playerSteps, sellRecommendations, ...rest}) => ({...(notLive ? {notLive} : {}), ...(playerSteps ? {playerSteps} : {}),
        sellRecommendations, ...rest}))(ready) : ready
    if (followUp) result.followUp = followUp
    const both = data => {
      // The daily estimate leads flips. Missing-data instructions still come second.
      if (data.goldPerDay) data = {goldPerDay: data.goldPerDay, ...(data.playerSteps && {playerSteps: data.playerSteps}), ...data}
      return {content: [{type: 'text', text: JSON.stringify(data, replacer)}], structuredContent: card ? {...data, card} : data}
    }
    // Charts repeat values of the answer, so they give way before any of its rows.
    // They come before the values: with the charts last, ChatGPT printed a table and drew only when asked.
    // Only a warning about old data and the player's own steps come before them.
    const {notLive, playerSteps, runRecap, weeklyRecap, ...values} = result
    const drawn = visual && both({...(notLive ? {notLive} : {}), ...(playerSteps ? {playerSteps} : {}), ...(runRecap ? {runRecap} : {}),
      ...(weeklyRecap ? {weeklyRecap} : {}), visual, ...values})
    const page = drawn && fits(drawn) ? drawn : both(result)
    if (!result.playerSteps || fits(page)) return page
    // Fewer rows can still make room for the rest, until one recipe is left.
    const {followUp: later, ...rest} = briefSteps(result)
    const brief = both(later ? {...rest, followUp: later} : rest)
    return result.plans?.length === 1 && !fits(brief) ? both(rest) : brief
  }
  const fits = result => {
    // Leave room for grounding on a full gear page. 832 bytes cover the RPC envelope,
    // including a 128-character request ID escaped at up to six bytes per character.
    const envelope = craft ? 4096 : result.structuredContent.grounding ? 832 : 1024
    return encoder.encode(JSON.stringify(result)).byteLength + envelope <= MAX_RESPONSE
  }
  // Search whole rows using the final serialized size, including both MCP representations.
  const largestPage = (low, high, build) => {
    let best
    while (low <= high) {
      const count = Math.floor((low + high) / 2)
      const result = build(count)
      if (fits(result)) {
        best = {count, result}
        low = count + 1
      } else high = count - 1
    }
    return best
  }
  // Keep totals for the full plan on every page. Never trim individual
  // purchases or silently drop the tail of a nested shopping list.
  if (out.preRaid || (out.leveling && out.shoppingList)) {
    const normalized = visit(out, evidence, Infinity)
    const {leveling, shoppingList} = normalized
    const fields = normalized.preRaid ? ['pieces', 'farmInstead', 'requiresPvpRank']
      .filter(key => Array.isArray(normalized.preRaid[key])).map(key => [normalized.preRaid, key])
      : [[leveling, 'steps'], [shoppingList, 'items'], [shoppingList, 'unpriced'],
      [shoppingList, 'stockUsed'], [normalized, 'intermediates']].filter(([group, key]) => Array.isArray(group[key]))
    const lists = fields.map(([group, key]) => group[key])
    const total = lists.reduce((sum, rows) => sum + rows.length, 0)
    const start = Math.min(offset ?? 0, total)
    const page = count => {
      let index = 0
      for (const [i, [group, key]] of fields.entries()) {
        group[key] = lists[i].slice(Math.max(0, start - index), Math.max(0, start + count - index))
        index += lists[i].length
      }
      return finish(withEvidence({...normalized, ...(start || count < total ? {page: {offset: start,
        ...(start + count < total ? {nextOffset: start + count} : {}), truncated: true,
        why: 'Totals cover the entire plan. Pass nextOffset as offset for remaining rows.'}} : {})}))
    }
    let count = total - start
    while (count >= 1 || !total || start === total) {
      const result = page(count)
      if (fits(result)) return result
      if (count <= 1) break
      count = Math.ceil(count / 2)
    }
  }
  // One offset spans the captured lists in response order. The reported recipe counts
  // can differ from the available rows, so only actual recipes advance the cursor.
  const professions = Object.entries(out.recipes ?? {}).filter(([, group]) => Array.isArray(group?.recipes))
  if (professions.length) {
    const start = offset ?? 0
    let total = 0
    const groups = professions.map(([name, group]) => {
      const startOffset = total
      total += group.recipes.length
      return [name, {...group, startOffset}]
    })
    const {recipes, regionReference, ...summary} = out
    const buildPage = (count, {onlyActive = false, compact = false} = {}) => {
      const end = start + count
      const items = new Set()
      const selected = []
      for (const [profession, group] of groups) {
        const rows = group.recipes.slice(Math.max(0, start - group.startOffset), Math.max(0, end - group.startOffset))
        if (onlyActive && !rows.length) continue
        if (compact && rows.length) {
          const {name, recipeId, item, makes, cooldown} = rows[0]
          rows[0] = {name, recipeId, item, makes, cooldown, reagents: [], reagentsComplete: false, reagentCostCopper: null,
            warning: 'Recipe details exceed the response budget. Reagents omitted.'}
        }
        if (regionReference) for (const row of rows) {
          for (const reagent of row.reagents) if (reagent.regionReference) items.add(reagent.item)
        }
        // An empty array would read as "knows no recipes".
        const {recipes: listed, ...rest} = group
        selected.push([compact ? profession.slice(0, 120) : profession, rows.length || !listed.length ? {...group, recipes: rows}
          : {...rest, notOnThisPage: `Captured. Pass offset ${group.startOffset} to read these recipes.`}])
      }
      // Fit whole rows, including every reagent and effect, in both MCP representations.
      truncated = false
      const stamp = onlyActive ? {...evidence, src: 'ForeverLink/professions'} : evidence
      const normalized = visit({...summary, recipes: Object.fromEntries(selected),
        ...(items.size ? {regionReference: {...regionReference, items: items.size}} : {})}, stamp, Infinity)
      const data = withEvidence(normalized, onlyActive ? [] : evidence.observations)
      if (start || end < total || onlyActive || compact || truncated) data.page = {
        src: 'ForeverLink/response budget', as_of: evidence.as_of, truncated: true, offset: start,
        ...(end < total ? {nextOffset: end} : {}),
        why: end < total ? 'Pass nextOffset as offset for more recipes. Use a profession’s startOffset to jump to it.'
          : 'Final page of recipes.'}
      return finish(data)
    }
    const remaining = Math.max(0, total - start)
    const count = Math.min(1, remaining)
    const best = largestPage(count, Math.min(64, remaining), buildPage)
    if (best) return best.result
    // Give the recipe priority over unrelated timestamps and skill lists.
    if (summary.feed?.sectionObservations) {
      const {sectionObservations, ...feed} = summary.feed
      summary.feed = feed
      const single = buildPage(count)
      if (fits(single)) return single
    }
    if (summary.skills?.list) summary.skills = {...summary.skills, list: [], truncated: true}
    const active = buildPage(count, {onlyActive: true})
    if (fits(active)) return active
    const compact = buildPage(count, {onlyActive: true, compact: true})
    if (fits(compact)) return compact
  }
  if (craft && Array.isArray(out.plans)) {
    const {plans: saved, sellRecommendations, ...summary} = out
    const start = offset ?? 0
    // A newer quote can move any recipe across break-even, including recipes on later pages.
    const rates = sellRecommendations?.planRates
    const plans = rates ? rankPlanPage(withPlanRates(saved, rates, out.rankedBy === 'neutral' ? 'neutral' : 'faction'), out.rankedBy) : saved
    if (rates?.refresh) summary.counts = craftCounts(plans)
    const normalized = visit(summary, evidence, 64)
    if (sellRecommendations) normalized.sellRecommendations = compactSell(sellRecommendations)
    if (craft.publicMarket) normalized.publicMarket = craft.publicMarket
    const page = (end, why) => ({src: 'ForeverLink/response budget', as_of: evidence.as_of, truncated: true, offset: start,
      ...(end < plans.length ? {nextOffset: end} : {}), why})
    let reportFocus = false
    const buildPage = (count, list = plans) => {
      const end = start + count
      const shown = list.slice(start, end)
      const selected = reportFocus ? {plans: shown} :
        craftPageReferences(shown, referenceLookup(craft.referencePrices, craft.now))
      const reference = selected.regionReference
      // Row-level stamps survive even when the same provenance does not fit
      // a second time in the summary. Keep a representative recipe source.
      const plan = list[start]
      const rows = reportFocus ? [{src: plan.recipeSource + '/recipes/' + plan.profession, as_of: plan.as_of}] : evidence.observations
      const observations = reference ? [{src: REFERENCE_SOURCE, as_of: reference.as_of}, ...rows] : rows
      const stamp = {...evidence, observations, src: normalized.src}
      const data = withEvidence({...normalized, plans: selected.plans.map(row => visit(row, stamp, Infinity, 2)),
        ...(reference ? {regionReference: visit(reference, stamp, Infinity, 1)} : {})}, observations)
      if (start || end < plans.length) data.page = page(end, end < plans.length
        ? 'Pass nextOffset as offset for more recipes.' : 'Final page of recipes.')
      return finish(data)
    }
    const high = Math.min(24, plans.length - start)
    let best
    if (sellRecommendations) {
      const first = high > 0 ? 1 : 0
      const firstPage = buildPage(first)
      if (fits(firstPage)) {
        if (!first) return firstPage
        best = firstPage
      } else {
        if (normalized.feed) delete normalized.feed.sectionObservations
        if (craft.publicMarket) normalized.publicMarket = {...craft.publicMarket, truncated: true,
          houses: craft.publicMarket.houses.map(h => h.items ? {...h, items: h.items.slice(0, 1)} : h)}
        delete normalized.recipeCapture
        const lean = compactSell(sellRecommendations, first ? 19_900 : 12_000, true)
        normalized.sellRecommendations = lean
        while (lean.items.length > 1 && !fits(buildPage(first))) lean.items.pop()
      }
    }
    if (high <= 0) return buildPage(0)
    best = largestPage(best ? 2 : 1, high, buildPage)?.result ?? best
    if (best) return best
    // One recipe with a deep tree can exceed the budget on its own. Keep the recommendation
    // (shoppingList, decisions, craftSteps) and drop the bulkiest detail before giving up.
    const slim = [
      plan => { const {rawMaterials, ...rest} = plan; return rest },
      plan => ({...plan, reagents: plan.reagents?.map(({auction, have, ...row}) => row)}),
      plan => { const {stalePrices, product: {auction, neutralAuction, sellThrough, ...product}, ...rest} = plan; return {...rest, product} },
    ]
    let reduced = plans[start]
    const trimmed = plans.slice()
    for (const step of slim) {
      reduced = step(reduced)
      trimmed[start] = {...reduced, trimmed: 'Detail fields were removed to fit the response budget. shoppingList and decisions are complete.'}
      const result = buildPage(1, trimmed)
      if (fits(result)) return result
    }
    if (sellRecommendations) {
      reportFocus = true
      normalized.src = 'ForeverLink/captured craft data'
      if (sellRecommendations.makeList?.total > 1) {
        const {decisions, leftovers, stalePrices, ...plan} = trimmed[start]
        trimmed[start] = {...plan, trimmed: 'Detail fields were removed to fit the response budget. shoppingList is complete.'}
      }
      // Reuse the comparison serializer instead of trimming each table again here.
      for (const limit of [19_900, 18_000, 16_000, 14_000, 12_000, 10_000, 8000, 6000]) {
        normalized.sellRecommendations = compactSell({...sellRecommendations, items: sellRecommendations.items.slice(0, 1)}, limit, true)
        const result = buildPage(1, trimmed)
        if (fits(result)) return result
      }
    }
    // The decisions still quote each alternative. Keep line totals and all warnings.
    trimmed[start] = {...trimmed[start], reagents: reduced.reagents.map(({unitCost, ...line}) => line)}
    const totals = buildPage(1, trimmed)
    if (fits(totals)) return totals
    const {recipe, recipeId, product} = plans[start]
    return finish(withEvidence({...normalized, status: 'truncated', plans: [],
      oversizedRecipe: {recipe, recipeId, item: product.item, src: normalized.src, as_of: plans[start].as_of},
      page: page(start + 1, 'A single complete recipe exceeds the response budget.')}))
  }

  if (gearLists.length) {
    // Interleave equal ranks so the first page can compare multiple slots. Keep set records whole.
    const rows = []
    const ranks = Math.max(...gearLists.map(list => list.length))
    for (let rank = 0; rank < ranks; rank++) {
      for (const list of gearLists) if (rank < list.length) rows.push([list, list[rank]])
    }
    const requested = offset ?? 0
    // Existing offsets skip a rank in every slot. Issued continuations can resume within a rank.
    const start = requested >= GEAR_CONTINUATION_BASE ? Math.min(requested - GEAR_CONTINUATION_BASE, rows.length)
      : gearLists.reduce((count, list) => count + Math.min(requested, list.length), 0)
    const buildPage = (count, cap, compact, lean) => {
      const end = start + count
      compactGear = compact
      leanGear = lean
      gearPage = new Map(gearLists.map(list => [list, []]))
      for (const [list, row] of rows.slice(start, end)) gearPage.get(list).push(row)
      truncated = false
      // Later pages carry only more records. The table is complete on the first one.
      const {bis, ...later} = out
      const data = withEvidence(visit(start && bis ? later : out, evidence, cap))
      if (start || end < rows.length || truncated) data.page = {src: 'ForeverLink/response budget',
        as_of: evidence.as_of, truncated: true, offset: requested,
        ...(end < rows.length ? {nextOffset: GEAR_CONTINUATION_BASE + end} : {}),
        why: end < rows.length ? 'Response capped by size. An empty list here can have rows on another page. Pass nextOffset as offset for more records.' : 'Final page of gear records. An empty list here can have rows on an earlier page.'}
      const result = finish(data)
      keepOptions(result, optionLists.map(list => gearPage.get(list)))
      return result
    }
    let best
    const remaining = rows.length - start
    // Keep full ancillary details on small comparisons. On crowded pages, make room for
    // at least one rank across the gear lists by trimming secondary details, then enchant reagents.
    const target = Math.min(remaining, gearLists.filter(list => list.length).length)
    const firstUpgrades = upgradeLists.filter(list => list.length).length
    for (const [cap, compact, lean] of [[64], [8], ...(optionLists.length ? [[8, true], [2, true]] : [[2], [1]]), [1, true], [1, true, true]]) {
      // Reagents give way first. Give up the stats of worn items only when a slot would otherwise lose its first upgrade.
      if ((lean || (compact && !optionLists.length)) && (start || best?.count >= firstUpgrades)) break
      const low = best ? best.count + 1 : Math.min(1, remaining)
      best = largestPage(low, Math.min(remaining, 256), count => buildPage(count, cap, compact, lean)) ?? best
      if (best && best.count >= target) break
    }
    if (best) return best.result
  }
  if ((out.review || out.recentDeaths?.length) && Array.isArray(out.encounters)) {
    // Try whole fights first. On a crowded owner view, spend the budget on the
    // death headlines and the reviewed fight before estimates or ordinary fights.
    const total = out.encounters.length, start = offset ?? 0
    const variants = [out]
    if (out.recentDeaths?.length) {
      const {ordinaryFights, ordinaryKills, spellEstimates, fieldGuide, damageMeterGuide, ...focus} = out
      variants.push(focus)
      variants.push({...focus, recentDeaths: deathHeadlines})
    }
    for (const view of variants) {
      for (let end = total; end >= Math.min(start + 1, total); end--) {
        truncated = hasMore = false
        const shortened = view !== out
        const data = withEvidence(visit({...view, encounters: out.encounters.slice(0, end)}, evidence, 64))
        if (shortened || end < total || truncated) data.page = {src: 'ForeverLink/response budget', as_of: evidence.as_of, truncated: true, offset: start,
          ...(end < total ? {nextOffset: end} : {}), why: end < total ? 'Response capped by size. Pass nextOffset as offset for older fights.'
            : 'Some details were omitted to fit the response budget.'}
        if (end < total && data.olderFights) data.olderFights = {...data.olderFights, count: data.olderFights.count + total - end, nextOffset: end}
        const result = finish(data)
        if (fits(result)) return result
      }
    }
  }
  for (const cap of [64, 24, 8, 2, ...(out.goldPerDay || out.crossHouse?.length ? [1] : [])]) {
    if (gearLists.length) break
    truncated = false
    hasMore = false
    const normalized = visit(object(out) ? out : {value: out}, evidence, cap)
    const data = withEvidence(normalized)
    if (truncated) data.page = {src: 'ForeverLink/response budget', as_of: evidence.as_of, truncated: true,
      ...(offset !== null ? {offset} : {}), ...(hasMore ? {nextOffset: offset + cap} : {}),
      why: hasMore ? 'Response capped by size. Pass nextOffset as offset for more records.' : 'Response capped by size. Select a narrower view or section.'}
    const result = finish(data)
    if (fits(result)) return result
    if (priceDays.size && data.regionReference) {
      // Preserve owner observations before spending space on the optional
      // archive. Keep the latest regional suffix that fits, in date order.
      const {history = [], trend, ...quote} = data.regionReference
      const compact = rows => finish({...data, regionReference:{...quote, trend,
        ...(rows ? {history:history.slice(-rows)} : {}), historyTruncated:true}})
      const minimum = compact(0)
      if (fits(minimum)) return largestPage(1, history.length - 1, compact)?.result ?? minimum
      const minimal = finish({...data, regionReference:{...quote, historyTruncated:true}})
      if (fits(minimal)) return minimal
      const {regionReference, ...local} = data
      const ownerOnly = finish(local)
      if (fits(ownerOnly)) return ownerOnly
    }
    const progress = normalized?.legacy?.challenges
    if (progress?.items?.length) {
      // Preserve the talent and Legacy tree fields when the combined response runs out of room.
      const withChallenges = challenges => finish({...data, legacy: {...data.legacy, challenges}})
      const count = progress.items.filter(row => row.criteria).length
      const best = largestPage(0, count - 1, keep => {
        const items = progress.items.map((item, index) => {
          if (index < keep || !item.criteria) return item
          const {criteria, ...row} = item
          return row
        })
        return withChallenges({...progress, items, criteriaOmitted: count - keep, more: legacyChallengePointer})
      })
      if (best) return best.result
      const {items: omitted, ...summary} = progress
      const summarized = withChallenges({...summary, itemsOmitted: omitted.length, more: legacyChallengePointer})
      if (fits(summarized)) return summarized
    }
  }
  if (out.recentDeaths?.length) {
    const keep = ['notLive', 'characterObservation', 'demo', 'demo_note', 'character', 'id', 'recentDeathsSource']
    const head = Object.fromEntries(keep.filter(k => Object.hasOwn(out, k)).map(k => [k, out[k]]))
    const recentDeaths = out.recentDeaths.map(({diedAt, summary}) => visit({diedAt, summary}, out.recentDeathsSource, Infinity, 2))
    const result = finish({...visit(head, evidence, 8), recentDeaths, page: {src: 'ForeverLink/response budget',
      as_of: evidence.as_of, truncated: true, why: 'Only recorded death summaries fit. Healing and unused defenses are unknown.'}})
    if (fits(result)) return result
  }
  // A single vendor recipe can exceed the budget. Keep the funded screen and
  // scan instructions even when there is no room for that recipe or its board.
  if (out.goldPerDay) {
    const {goldPerDay, auctionCashFlow, batchLimits, combinedPlan, slowLots, resale, resaleRules, character, notLive, crossHouseResult, officialChanges, remainingCopper} = out
    const summary = {goldPerDay, auctionCashFlow, batchLimits, ...(combinedPlan && {combinedPlan}), slowLots, resale, resaleRules, ...(out.disenchant && {disenchant: out.disenchant}), character, remainingCopper, ...(notLive && {notLive}),
      ...(crossHouseResult && {crossHouseResult}), ...(officialChanges && {officialChanges}),
      page: {truncated: true, why: 'Other flip details exceeded the response budget.'}}
    const result = finish(withEvidence(visit(summary, evidence, 8)))
    if (fits(result)) return result
  }
  // Even two rows or a single location can exhaust the budget. Keep the dated recap and warnings.
  if (out.runRecap || out.weeklyRecap) {
    const keep = ['notLive', 'characterObservation', 'demo', 'demo_note', 'character', 'id', 'runRecap', 'weeklyRecap', 'window', 'otherEvents']
    const summary = Object.fromEntries(keep.filter(key => Object.hasOwn(out, key)).map(key => [key, out[key]]))
    const page = {src: 'ForeverLink/response budget', as_of: evidence.as_of, truncated: true,
      why: 'Details omitted to fit the response budget.'}
    const result = finish(visit({...summary, page}, evidence, 8))
    if (fits(result)) return result
  }
  const data = compactProvenance({src: 'ForeverLink/response budget', as_of: evidence.as_of, status: 'truncated',
    value: null, why: 'Select a narrower view or section to fit the response budget',
    ...(out.demo ? {demo: true, demo_note: out.demo_note} : {})})
  return {structuredContent: card ? {...data, card} : data, content: [{type: 'text', text: JSON.stringify(data, replacer)}]}
}
