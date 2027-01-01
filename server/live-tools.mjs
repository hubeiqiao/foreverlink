// Read-only MCP tools over the live state uploaded by live.py (ForeverLink addon records).
// Every answer says how fresh it is and why data may be missing.

import {dungeonEvents} from './dungeon-events.mjs'
import {blockedInstance, blockedQuest} from './forever-content.mjs'
import {byKey, english, englishQuest, englishStanding, factionName, itemNameBases, itemNameKey, itemNameSuggestions, locationNames, placeName, spellName} from './name-catalog.mjs'
import {ENCHANT_RULE, recipeEffect} from './enchant-effects.mjs'
import {auctionPurchases} from './auction-purchases.mjs'
import {levelingPlan, levelingRequest} from './leveling.mjs'
import {recipeColors, recipeNeeds} from './recipe-colors.mjs'
import {scanMarks, scanProblem, scanStepFor} from './addon-hints.mjs'
import {canonicalClass, identityWarning} from './character-records.mjs'
import {baseId} from './namesakes.mjs'
import {craftShopping} from './craft-shopping.mjs'
import {auctionCashFlow} from './ledger.mjs'
import {auctionBatch} from './auction-batch.mjs'
import {crossHouseFlips} from './auction-flips.mjs'
import {slowLotScreen} from './auction-slow-lots.mjs'
import {disenchantScreen, enchanterOf, SHARD} from './auction-disenchant.mjs'
import {goldPerDay, sameHouseResale} from './auction-resale.mjs'
import {PUBLIC_AUCTION_SOURCE, SELL_ITEM_LIMIT, validAuctionItem} from './public-auctions.mjs'
import {herbs, priceEvents, recipeKey, reviewRecipes} from './market-impact.mjs'
import {knownRecipeName} from './wuxian-recipes.mjs'
import {companionReleaseVersion, playerName} from './live-schema.mjs'
import {partialBank, readableBank, savedBank, savedBankAt} from './bank.mjs'
import {DROP_ODDS, lifetimeBossKills} from './statistics.mjs'
import {panelNeeds, professionsLoading, unread, unreadStats} from './character-panels.mjs'
import {rewardTrack, withPetCare} from './panels.mjs'
import {withPetRoster} from './pet-roster.mjs'
import {currencyVendors} from './vendors.mjs'
import {auctionBids, completedSummary, lockoutDetails, newerCounts, questDetails} from './journals.mjs'
import {legacyChallengeProgress} from './legacy-challenges.mjs'
import {auctionDeposit, depositNote, saleCutPercent} from './auction-deposits.mjs'
import {HAND_SCAN_SECONDS, DELIVERY_DELAY, outcomeAt, attributeResults, atRecentPrice, dailyDrops, expectedSales, listingUnitPrice, openListings, ownOutcomes, recentChange, round2, salesPace, UNCOUNTED_DAILY_CAP, weekStats} from './auction-economics.mjs'
import {dailySeries, depthPrice, market as houseMarket, masterChef, newestQuotes, ownObservation, priceSources, publicPrice, sellRecommendations, weeklyOutcomes} from './sell-recommendations.mjs'
import {canTrade, cooldownKey, craftLimit} from './feasibility.mjs'
import {spellEstimates} from './spell-damage.mjs'
import {pricedStation, requiredNames, stationNote, stationOf, stationShare, stationTotal} from './stations.mjs'
import {reputationVendors} from './reputation-vendors.mjs'
import fishingItems from '../data/fishing-items.json' with {type: 'json'}
import {offeredHelper} from './helper-offer.mjs'
import {latestAddon, newerAddon, readAgain, steps} from './player-steps.mjs'
import {noProfessions, questNames} from './causes.mjs'
import {SCAN_DAYS, scanPoints} from './scan-history.mjs'

export const AH_CUT = saleCutPercent.faction / 100
const NEUTRAL_AH_CUT = saleCutPercent.neutral / 100
const STALE_PRICE_DAYS = 3
export const HEARTBEAT_OK = 150 // live.py heartbeats every 60 s
const ADDON_OK = 330 // ForeverLink beats every 120 s while the game runs

// ForeverLink.lua fullSync reads these on PLAYER_ENTERING_WORLD. These are the ongoing rereads.
// PLAYER_MONEY refreshes cash in bags. The player record misses money and subzone changes.
const EVENT_DRIVEN_SECTIONS = {
  stats: ['UNIT_AURA (player)', 'UNIT_INVENTORY_CHANGED (player)', 'PLAYER_EQUIPMENT_CHANGED', 'PLAYER_REGEN_ENABLED'],
  auras: ['UNIT_AURA (player)', 'PLAYER_REGEN_ENABLED'],
  equip: ['UNIT_INVENTORY_CHANGED (player)', 'PLAYER_EQUIPMENT_CHANGED', 'UPDATE_INVENTORY_DURABILITY'],
  bags: ['UNIT_INVENTORY_CHANGED (player)', 'PLAYER_EQUIPMENT_CHANGED', 'BAG_UPDATE_DELAYED', 'PLAYER_MONEY'],
  player: ['PLAYER_LEVEL_UP', 'PLAYER_XP_UPDATE', 'ZONE_CHANGED_NEW_AREA'],
  quests: ['QUEST_LOG_UPDATE', 'QUEST_ACCEPTED', 'QUEST_REMOVED', 'QUEST_TURNED_IN'],
  skills: ['SKILL_LINES_CHANGED', 'CHAT_MSG_SKILL'],
  rep: ['UPDATE_FACTION', 'CHAT_MSG_COMBAT_FACTION_CHANGE'],
  talents: ['CHARACTER_POINTS_CHANGED', 'PLAYER_TALENT_UPDATE', 'TRAIT_CONFIG_UPDATED'],
}
// The addon leaves these for after a fight, so in a fight their record can be old without any word of it.
const WAITS_FOR_CALM = new Set(['stats', 'auras', 'bags', 'skills', 'rep', 'talents'])
// The player record also holds values without an event of their own, such as rested XP and the subzone.
const confirmedPart = {player: 'level, XP and zone '}
// The feed text names these. Every other section says it in its own freshness.
const STATED = ['stats', 'auras', 'equip', 'bags'], FEED_SECTIONS = [...STATED, 'player']

const props = {
  id: {type: 'string', description: 'Character id from summary. Omit for the character currently or last played.'},
  lang: {type: 'string', enum: ['zh', 'en'], description: 'Name language. Defaults to English. zh gives Chinese names where available.'},
}
// Classic profession names in Chinese (zhCN client terms).
const PROF_ZH = {Alchemy: '炼金术', Blacksmithing: '锻造', Enchanting: '附魔', Engineering: '工程学', Herbalism: '草药学', Leatherworking: '制皮',
  Mining: '采矿', Skinning: '剥皮', Tailoring: '裁缝', Cooking: '烹饪', 'First Aid': '急救', Fishing: '钓鱼', Poisons: '毒药', Lockpicking: '开锁'}
const PROF_EN = Object.fromEntries(Object.entries(PROF_ZH).map(([en, cn]) => [cn, en]))
const zh = args => args.lang !== 'en'
// Game skill lines identify a profession in any client language.
const PROF_LINES = {Alchemy: 171, Blacksmithing: 164, Enchanting: 333, Engineering: 202, Herbalism: 182, Leatherworking: 165,
  Mining: 186, Skinning: 393, Tailoring: 197, Cooking: 185, 'First Aid': 129, Fishing: 356}
const LINE_PROF = {...Object.fromEntries(Object.entries(PROF_LINES).map(([prof, line]) => [line, prof])), 40: 'Poisons', 633: 'Lockpicking'}
// Live names follow the client locale; saved ones are English. Key by English, show in the asked language.
// Pass the skill line whenever the record has one: only Chinese names can be resolved without it.
export const canonProf = (prof, skillLine) => LINE_PROF[skillLine] ?? (byKey(PROF_EN, prof) || prof)
// A bare name (a cooldown record, the player's question): the character's own records say which line it is.
export function profOf(c, name) {
  const same = other => other?.toLowerCase() === name?.toLowerCase()
  const line = Object.entries(c?.recipes ?? {}).find(([other, row]) => same(other) && row?.data?.skillLine)?.[1].data.skillLine ??
    c?.sections?.skills?.data?.skills?.find(row => same(row.name))?.skillLine
  return canonProf(name, line)
}
export const profName = (prof, args, db, skillLine) => (zh(args) ? PROF_ZH[canonProf(prof, skillLine)]
  : english(db?.names?.skills?.[skillLine], byKey(db?.names?.professions, prof), canonProf(prof, skillLine))) || prof
export function recipeNamer(snapChar, args, db) {
  const saved = Object.values(snapChar?.savedRecipes?.professions || {}).flatMap(p => p.recipes || [])
  if (zh(args)) {
    const byEn = new Map(saved.filter(r => r.nameZh).map(r => [r.name, r.nameZh]))
    return x => x.nameZh || byEn.get(x.name) || x.name
  }
  const bySpell = new Map(saved.filter(r => r.spell != null).map(r => [r.spell, r.name]))
  return x => {
    const id = x.id ?? x.spell
    return english(x.name, bySpell.get(id), db?.names?.recipes?.[id], db?.names?.spells?.[id],
      byKey(db?.names?.recipeAliases, x.name), knownRecipeName(id)) || x.name || x.nameZh
  }
}
const tool = (name, title, description, extra = {}) => ({
  name, title, description,
  inputSchema: {type: 'object', properties: {...props, ...extra}, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
})

export const liveTools = [
  tool('live_status', 'Live feed status',
    'Use first when live data looks missing or old. Says whether the game, the companion and the in-game addon are reporting, and when each section was last updated.'),
  tool('quests', 'Current quest log',
    'Use when the player asks what quests they have, how much is left on one, or what can be turned in. Live quest log with objective counts; also gives the Questie completed-quest count.'),
  tool('professions', 'Professions and known recipes',
    'Use for profession skill levels and learned recipes with their reagents. Recipes come live from ForeverLink, or from DungeonsForeverProf saved data when the game is closed; each profession says its source and capture time. Every reagent has its quantity (null when unreadable); reagentCostCopper is quantity times unit price, summed. Enchant recipes carry enchantId, effect and effectText ("effect unknown — check in game" when not verified for Forever). regionReference, when available, is the TradeSkillMaster region-wide market value for comparison; it is not a current listing and is never used in costs. ' + ENCHANT_RULE),
  tool('dungeon_log', 'Dungeon and loot log',
    "Use for what just happened in a dungeon: boss encounters, the player's own loot, skill-ups, and current lockouts.",
    {sinceMinutes: {type: 'number', description: 'How far back to look, default 240.'}}),
  tool('reputation', 'Reputation',
    'Use when the player asks about reputation: standing with a faction, how far to the next level, or which factions are close. Names and standing labels are in the requested language when a translation is available.',
    {faction: {type: 'string', description: 'Part of a faction name. Omit for all.'}}),
  tool('talents', 'Talents',
    'Use when the player asks about their talent build (points per tree, talents and ranks, unspent points, the other spec with dual spec), their Hunter pet\'s talents, or about Forever\'s legacy tree (传承树): available legacy points and, per node, rank, row and column, points needed in that tree, and the effect text the game shows. Names use available translations and fall back to the client language.'),
  tool('vendor_flips', 'Vendor flips',
    'Find potential buy-and-vendor, cross-house, and craft-and-vendor trades from observed prices. Cross-house trades are ranked by profit per day from a sales-rate estimate at the selling house. Check warnings and recommendBuy on each result.'),
  tool('my_auctions', 'My auctions', 'Last observed own listings, latest mailbox outcomes, 30-day sell-through by item and house, and the account\'s recent posts with unit prices. Amounts are in copper.'),
  tool('price_history', 'Auction price history', 'Daily auction observations by house and the latest scan. Auctionator history has unknown house. quote is the price to use: every quote has seen and age; current false or kind last_seen means the newest full scan did not list the item, so the price is stale and not current. regionReference, when available, is the TradeSkillMaster region-wide market value for comparison; it is not a current listing and is never used in costs.',
    {item: {type: ['integer', 'string'], description: 'Item ID or exact English or Chinese name.'},
      house: {type: 'string', enum: ['faction', 'neutral', 'both']}, days: {type: 'integer', minimum: 1, maximum: 60}}),
  tool('craft_plan', 'Crafting plan and profit',
    'Plan crafts and reagent purchases using the last observed bags, bank and mailbox, ranked by default by profit per day (unit profit times an observed sales rate). Compares vendor and auction proceeds using observed prices, listing counts and bind-on-pickup flags. Enchant plans carry the enchant effect. regionReference, when available, is the TradeSkillMaster region-wide market value for comparison; it is not a current listing and is never used in costs. ' + ENCHANT_RULE,
    {recipe: {type: 'string', description: 'Part of a recipe name, English or Chinese. Omit to rank all known recipes.'},
      profession: {type: 'string', description: 'Only this profession, English or Chinese (for example cooking or 烹饪).'},
      quantity: {type: 'number', description: 'How many crafts to plan, default 1.'},
      includeLocationBound: {type: 'boolean', description: 'Also use recipes that only work at one place (for example smelting Dark Iron at the Black Forge). Default false.'},
      sort: {type: 'string', enum: ['turnover', 'profit', 'own_mats', 'vendor', 'neutral'], description: 'turnover (default): profit per day, crafts with sales evidence first; profit: best profit per craft buying every reagent; own_mats: crafts possible from bags, ranked by gain over selling those reagents; vendor: profit when selling the result to a vendor; neutral: profit buying reagents at the faction auction house and selling the result at the neutral one (Gadgetzan, Booty Bay, Everlook).'}}),
]
export const liveToolNames = new Set(liveTools.map(t => t.name))

const iso = t => Number.isFinite(t) && t > 0 && t < 1e11 ? new Date(t * 1000).toISOString() : null
const age = (t, now) => Number.isFinite(t) && t > 0 && t <= now ? Math.round(now - t) : null

// The game can hide buffs and stats from addons. The record then keeps the last readable values with their date.
function hiddenSince(c, kind) {
  const marker = c?.sections?.hiddenNow
  const at = kind === 'auras' ? marker?.data?.readAt ?? marker?.eventTime : marker?.eventTime
  return marker?.data?.kinds?.includes(kind) && at >= (c.sections[kind]?.eventTime ?? 0) ? iso(at) : null
}
const hiddenText = (c, kind) => `The game has hidden ${kind === 'auras' ? 'buffs' : 'character stats'} from addons since ${hiddenSince(c, kind)}, ` +
  'as it does in combat, boss fights and PvP matches. ForeverLink reads them again as soon as it can.'

// Panel and leveling answers must use the same observation and the same clock.
export function buffRead(c) {
  const marker = c?.sections?.hiddenNow
  const unavailable = c?.unavailable?.auras?.eventTime
  if (hiddenSince(c, 'auras')) {
    const {readAt, partialBuffs} = marker.data
    if (!partialBuffs || !(readAt <= marker.eventTime) || unavailable > readAt) return
    return {source: marker.source, eventTime: readAt, data: {buffs: partialBuffs}, partial: true,
      explain: 'The game hid some buffs. Only readable buffs are shown. Unlisted buffs are unknown.'}
  }
  const complete = c?.sections?.auras
  if (complete && !(unavailable >= complete.eventTime)) return complete
}

// Until when the record of one kind is known to be what the game showed, in seconds, or why that is not known.
// Addon 0.4.87 and later reads each kind again every two minutes outside combat and says which reads arrived ("checked").
// An older addon only writes changes, so its last record of any kind is the last moment it was heard. It can miss a change
// without a word. Most records are still true, so the answer only names that doubt: a player who changed nothing must not
// be told to /reload. The time of an upload never proves anything about the game.
function confirmedThrough(c, kind, at) {
  const checked = c.sections.checked
  if (checked && checked.eventTime >= (c.client?.eventTime ?? 0)) {
    const {readAt, kinds, failed} = checked.data
    if (at > readAt) return {until: at}
    return kinds.includes(kind) ? {until: readAt} : {why: failed?.includes(kind) ? 'failed' : 'unread'}
  }
  return {until: lastAddonRecord(c), doubt: WAITS_FOR_CALM.has(kind) || (c.errors ?? []).some(error => error.eventTime >= at)}
}
const DOUBT = 'If something the player just changed is missing, /reload outside combat reads it again.'
const UNCONFIRMED = {
  failed: ': the addon could not read it again. /reload outside combat reads it again.',
  unread: '. /reload outside combat reads it again.',
  fight: '. The addon reads it again by itself after the fight.',
}

export function sectionFreshness(c, kind, confirmedAt) {
  const sec = c?.sections?.[kind]
  if (!sec || !Object.hasOwn(EVENT_DRIVEN_SECTIONS, kind)) return {}
  const at = sec.eventTime || sec.lineTime
  const lastChangedAt = iso(at)
  // Without a live feed their own date already says everything.
  const quiet = !STATED.includes(kind)
  if (quiet && hiddenSince(c, kind)) return {}
  if (hiddenSince(c, kind)) return {state: 'as_of', lastChangedAt, explain: hiddenText(c, kind) + ' These are the last values it could read.'}
  if (!confirmedAt || !lastChangedAt || lastChangedAt > confirmedAt ||
      sec.source === 'savedvariables' || c.unavailable?.[kind]?.eventTime >= at) {
    return quiet ? {} : {state: 'as_of', lastChangedAt}
  }
  const feedAt = Date.parse(confirmedAt) / 1000
  const {until, why, doubt} = confirmedThrough(c, kind, at)
  const through = Math.min(Math.max(until ?? 0, at), feedAt)
  if (why || feedAt - through > ADDON_OK) return {state: 'as_of', lastChangedAt, ...(why ? {} : {lastReadAt: iso(through)}),
    explain: `last read at ${iso(through)}. Later changes may be missing${UNCONFIRMED[why ?? 'fight']}`}
  return {state: 'current', lastChangedAt, confirmedAt: iso(through),
    explain: `${confirmedPart[kind] ?? ''}unchanged since ${lastChangedAt}, confirmed current at ${iso(through)}${doubt ? '. ' + DOUBT : ''}`}
}

// Without a live current character, fall back to the saved character whose recipes were seen last, then the highest level.
export function defaultCharacter(live, snapshot) {
  if (live?.currentCharacter) return live.currentCharacter
  const seen = x => Math.max(0, ...Object.values(x.savedRecipes?.professions || {}).map(p => p.observedAt || 0))
  const best = [...(snapshot?.characters || [])].sort((a, b) => seen(b) - seen(a) || (b.level || 0) - (a.level || 0))[0]
  return best?.id || null
}

function pickCharacter(live, args, snapshot) {
  const id = args.id || defaultCharacter(live, snapshot)
  if (!id) return [null, null]
  return [id, live?.characters?.[id] || null]
}

export const observedCharacterName = (character, saved) =>
  playerName(character?.sections?.player?.data?.name) ?? playerName(saved?.name)

// The newest window read of a profession, even one that listed nothing: it still dates a rank.
const windowRead = (c, prof) => Object.entries(c?.recipes ?? {}).filter(([name, row]) => name.trim() && row && canonProf(name, row.data?.skillLine) === prof)
  .map(([, row]) => row).sort((a, b) => (b.eventTime ?? 0) - (a.eventTime ?? 0))[0]

// Every learned crafting profession has at least one recipe, so an empty list is a window that had
// not loaded, or a gathering journal. It never replaces a list that was read.
// Live ForeverLink recipes per profession, else the newer DungeonsForeverProf capture from SavedVariables.
export function recipeSets(c, snapChar) {
  const sets = {}
  // Addons up to 0.4.42 could save a capture with an empty profession name while the window had no base profession.
  for (const [name, row] of Object.entries(c?.recipes || {})) {
    const prof = canonProf(name, row?.data?.skillLine)
    const current = sets[prof]
    if (!name.trim() || !row?.data?.recipes?.length || (current && ((current.eventTime ?? 0) - (row.eventTime ?? 0) ||
      (current.lineTime ?? 0) - (row.lineTime ?? 0)) >= 0)) continue
    const {colors, recipes, needs, ...rest} = row.data ?? {}
    const colored = typeof colors === 'string' && colors.length === recipes?.length && /^[oygt?]+$/.test(colors)
    const required = recipeNeeds(needs, recipes?.length)
    const data = colored || required ? {...rest, ...(colored ? {colors} : {}), recipes: recipes.map((x, i) => ({...x,
      ...(colored ? {color: recipeColors[colors[i]]} : {}), ...(required?.[i] ? {requires: required[i]} : {})}))} : row.data
    sets[prof] = {...row, data, source: row.source || 'general.log'}
  }
  for (const p of Object.values(snapChar?.savedRecipes?.professions || {})) {
    if (typeof p.name !== 'string' || !p.name.trim() || !p.recipes?.length) continue
    const prof = canonProf(p.name, p.skillLine)
    const cur = sets[prof]
    if (cur && (cur.eventTime || 0) >= (p.observedAt || 0)) continue
    sets[prof] = {eventTime: p.observedAt, source: 'savedvariables:DungeonsForeverProf',
      data: {count: p.learnedCount, recipes: p.recipes, rank: p.rank, max: p.max, skillLine: p.skillLine}}
  }
  return sets
}

// When the addon wrote it (log line time, else the addon's own clock). Not observedAt:
// a restarted companion re-reads old lines and would make a silent addon look live.
const written = r => r?.lineTime || r?.eventTime || 0
// Times after until, in seconds, are a wrong or invented clock and do not count.
export function lastAddonRecord(c, until = Infinity) {
  const at = r => written(r) <= until ? written(r) : 0
  let t = 0
  for (const s of Object.values(c?.sections || {})) if (s.source !== 'combatlog') t = Math.max(t, at(s))
  for (const r of Object.values(c?.recipes || {})) t = Math.max(t, at(r))
  for (const e of c?.events || []) if (String(e.source).startsWith('general.log')) t = Math.max(t, at(e))
  return t || null
}

// The helper starts at sign-in, so a restart is the one step that works on every system. Never send a connected
// player to an installer, a log file or a system tool.
const startHelper = 'Restart the computer where you play, or sign out and back in. The ForeverLink helper then starts by itself. ' +
  'On Windows it runs in the background with no window or tray icon. The pairing page is not the helper. ' +
  'Then type /reload or /flk sync in WoW with ForeverLink enabled. Recheck character status for a fresh heartbeat and capture.'
// Setup steps, only for an account that has never sent anything.
const neverSent = ' If the startup entry is missing, rerun your existing helper installer. If that was already done, do not ask for another restart alone.' + steps('helper_reinstall', 'helper_network')

// After a character switch the helper reads the combat log from its start. A fight from before the first login it
// saw goes to the character playing now, without an instance. Such a fight may be another character's.
export const placedFight = e => e.source !== 'combatlog' || !!e.data?.instance || (e.alsoSeenIn ?? []).some(s => s !== 'combatlog')

export const lastClosedReport = 'The game was closed at the helper’s last report. Data is from the last play session. ' +
  'If you’re in game now, syncing may still be catching up. Ask again in a minute. ' +
  'If nothing updates after several minutes, check the ForeverLink helper on the computer where you play.'

export const reconnectMessage = 'Saved data only. The ForeverLink helper was connected recently and may be reconnecting. Try again in a few seconds.'

export const helperGoneMessage = live => 'The ForeverLink helper on the computer where the player plays is not connected, so nothing newer than ' +
  `${iso(live.updatedAt) ?? 'the last capture'} can be read. The reason is not known: the helper may have stopped, or the computer may be asleep, offline or switched off.` + helperFix(live)

// Windows helpers before 0.4.72 could exit when another program held a file for a moment, and did not start again.
// Only a new helper fixes that, so this is the one case that names an update: the helper is gone while the game runs.
const helperFix = live => {
  const version = companionReleaseVersion(live.heartbeat?.companionVersion)
  return version && versionOrder(version, '0.4.72') < 0
    ? ` This helper is version ${version}. On Windows, versions before 0.4.72 can stop by themselves while the game runs, so that may be the cause. Updating it fixes that.` + steps('helper_update')
    : steps('helper_restart')
}

export function recentGameClose(live, now) {
  const hb = live?.heartbeat
  const seconds = age(hb?.at, now)
  return hb?.gameRunning === false && seconds !== null && seconds <= HEARTBEAT_OK
}

// Unknown versions say nothing about whether an update is needed. Offer one action at a time.
export function updateNotice(helper, addon, zh = false) {
  if (helper && versionOrder(helper, offeredHelper) < 0) return zh
    ? `ForeverLink 客户端 ${offeredHelper} 已发布。退出游戏。Windows 在 https://wowforeverlink.com/download/windows/start 下载并打开 ForeverLinkSetup.exe，点击「更新」。Mac 打开 https://wowforeverlink.com/download/mac/start ，按页面提示操作。`
    : `ForeverLink helper ${offeredHelper} is available. Quit WoW. Windows — https://wowforeverlink.com/download/windows/start → ForeverLinkSetup.exe → Update. Mac — https://wowforeverlink.com/download/mac/start → follow the page.`
  if (addon && versionOrder(addon, latestAddon) < 0) return zh
    ? `ForeverLink 插件 ${latestAddon} 已发布。退出游戏，打开 CurseForge → World of Warcraft → Forever → ForeverLink → 更新，再启动游戏。`
    : `ForeverLink addon ${latestAddon} is available. Quit WoW, choose CurseForge → World of Warcraft → Forever → ForeverLink → Update, then start WoW again.`
}

export function feedStatus(live, c, now) {
  if (live?.archived) return {status: 'capture_stale', uploadedAt: iso(live.updatedAt),
    explain: 'Last recorded data for this character. It is not confirmed by the active session.'}
  if (!live) return {status: 'no_live_data', explain: 'The companion has never reported live data. If the helper was never installed, get the installer at https://wowforeverlink.com. ' + startHelper + neverSent}
  const hb = live.heartbeat
  const companionVersion = companionReleaseVersion(hb?.companionVersion) ?? null
  const addonVersion = loadedAddonVersion(c)
  const hbAge = age(hb?.at, now)
  const addonAge = age(lastAddonRecord(c), now)
  const captureAge = age(live.updatedAt, now)
  const captureIsCurrent = captureAge !== null && now - live.updatedAt <= HEARTBEAT_OK
  let status, explain
  if (live.reconnecting && !recentGameClose(live, now)) {
    status = 'reconnecting'
    explain = reconnectMessage
  } else if (live.helperGone && hb?.gameRunning !== false) {
    status = 'companion_offline'
    explain = helperGoneMessage(live)
  } else if (hbAge !== null && hbAge > HEARTBEAT_OK && hb.gameRunning === false) {
    // The companion's last report said the game had closed. Cloud uploads stop then to save quota, so the
    // heartbeat ages without anything being wrong.
    status = 'game_closed'
    explain = lastClosedReport + (captureIsCurrent ? '' : ' ' + startHelper)
  } else if (hbAge === null) {
    status = 'companion_offline'
    explain = 'No valid companion heartbeat is available. Any returned data is from the last capture. ' + startHelper + steps('helper_restart')
  } else if (hbAge > HEARTBEAT_OK) {
    // Cloud captures can age while the companion is healthy because it uploads on demand.
    status = 'capture_stale'
    explain = `The capture is ${captureAge ?? hbAge} s old and the heartbeat is ${hbAge} s old. Uploads are on demand. State the age without assuming a lost link.`
    if (!captureIsCurrent) explain += ' If in-game changes still don’t appear: ' + startHelper
  } else if (hb.gameRunning === false) {
    status = 'game_closed'
    explain = 'The game is not running. Data is from the last play session.'
  } else if (addonAge === null || addonAge > ADDON_OK) {
    status = 'addon_silent'
    explain = hb.gameRunning === true
      ? 'The game is running but ForeverLink has not written recently (character select screen, addon disabled, or the log channel is not reaching disk).' + steps('login')
      : 'The game process could not be confirmed and ForeverLink has not written recently.'
  } else {
    status = 'live'
    explain = 'Game, addon and companion are all reporting.'
  }
  // A successful pull arrives through the same capture path and advances updatedAt.
  // The newest word from the game, not the time of the upload that carried it.
  const confirmedAt = status === 'live' && now - hb.at <= HEARTBEAT_OK && captureIsCurrent
    ? iso(Math.min(live.updatedAt, lastAddonRecord(c, live.updatedAt) ?? live.updatedAt)) : null
  if (confirmedAt) {
    // The reason is the same for most of them, so it is given once.
    const unconfirmed = []
    let doubt = false
    for (const kind of FEED_SECTIONS) {
      const section = sectionFreshness(c, kind, confirmedAt)
      if (section.state === 'as_of' && section.explain && !hiddenSince(c, kind)) unconfirmed.push(`${kind} (${section.lastReadAt ?? section.lastChangedAt})`)
      else if (section.explain) {
        doubt ||= section.explain.endsWith(DOUBT)
        explain += ` ${kind}: ${section.explain.replace('. ' + DOUBT, '').replace(/\.$/, '')}.`
      }
    }
    if (unconfirmed.length) explain += ` Not confirmed since their last read: ${unconfirmed.join(', ')}. Later changes may be missing until the addon reads them again, after a fight by itself or at a /reload outside combat.`
    if (doubt) explain += ' ' + DOUBT
  }
  if (status !== 'reconnecting' && addonVersion && companionVersion && versionOrder(addonVersion, latestAddon) < 0 &&
      versionOrder(addonVersion, companionVersion) < 0) {
    const features = addonUpdates.filter(([version]) => versionOrder(addonVersion, version) < 0 &&
      versionOrder(version, companionVersion) <= 0).map(([, list]) => list)
    if (features.length) explain += ` The game reported addon ${addonVersion} and helper ${companionVersion}. ` +
      `Fully quit World of Warcraft and restart it after updating for ${features.at(-1)}. A /reload is not enough when addon files were added.` + steps('restart_game')
  }
  // An urgent recovery already gives its own procedure, including the pre-0.4.72 fix.
  const update = live.helperGone && hb?.gameRunning !== false && companionVersion && versionOrder(companionVersion, '0.4.72') < 0
    ? undefined : updateNotice(companionVersion, addonVersion)
  return {status, explain, ...(update ? {say: update} : {}), companionVersion, companionHeartbeatAgeSeconds: hbAge, addonLastRecordAgeSeconds: addonAge,
    uploadedAt: iso(live.updatedAt), ...(confirmedAt ? {confirmedAt} : {})}
}

const versionOrder = (a, b) => a.localeCompare(b, 'en', {numeric: true})
const addonUpdates = [
  ['0.4.26', 'updated auction commodity and house observations'],
  ['0.4.28', 'Legacy talent progress and zone exploration'],
  ['0.4.29', 'Legacy challenges'],
  ['0.4.30', 'in-instance location, refreshed PvP rank, and live bag item names'],
  ['0.4.32', 'full auction scans captured directly from Auctionator'],
  ['0.4.33', 'learned flight paths'],
  ['0.4.34', 'WoW folders linked by a sync tool'],
  ['0.4.35', 'new addon data delivered through older helpers'],
  ['0.4.36', 'boss fights reported as soon as they end'],
  ['0.4.38', 'gear advice from DungeonsForeverGear in game'],
  ['0.4.39', 'your key bindings, so the AI knows which keys are free'],
  ['0.4.40', 'each warlock demon\'s spells and ranks, including demons not summoned now'],
  ['0.4.41', 'battleground results with rank points, honor, marks and reputation per match, and rank point progress'],
  ['0.4.42', 'whether you are in a party or raid, with each member\'s class and level'],
  ['0.4.51', 'Auctionator\'s default quick scan, and the last hits before each death'],
  ['0.4.56', 'total, used and free slots for each bag, measured honor per battleground, and recipe lists that load late'],
  ['0.4.57', 'combat logging that stays off after you turn it off'],
  ['0.4.58', 'a separate record for each character that shares a first name'],
  ['0.4.59', 'saved data for characters that share a first name'],
  ['0.4.60', 'recipe lists sent again at login, bank item names, item quality, unspent talents and rested XP'],
  ['0.4.61', 'daily gold totals from Journalator'],
  ['0.4.63', 'the step on screen in RestedXP Guides'],
  ['0.4.65', 'lifetime boss kills and other counts from the game\'s Statistics tab'],
  ['0.4.66', 'weapon and defense skills, both talent groups, the full character sheet, PvP season limits, currency caps, action bars 6 to 8, ' +
    'stabled pets, pet XP and diet, saved gear sets, titles, Legacy rewards, poisons or oils on your weapons, ' +
    'completed quests, quest rewards, mount, pet and toy lists, undiscovered flight points, bosses left in a lockout and auction bids'],
  ['0.4.67', 'time played, experience and gold by hour and place, and what each creature dropped for you'],
  ['0.4.68', 'your own boss fights from the game\'s damage meter, and recipe lists opened during combat'],
  ['0.4.69', 'which bag and slot holds each item'],
  ['0.4.70', 'what each vendor you open sells, with prices and other costs'],
  ['0.4.71', 'item stats and random suffixes of the gear in your auction house scan, and the reason when a recipe list or full scan could not be read'],
  ['0.4.72', 'the pet abilities you have learned, from the Beast Training window'],
  ['0.4.74', 'item stats from an auction scan that DungeonsForeverProf reads at the same time'],
  ['0.4.76', 'your ordinary fights while leveling, what each recipe requires, and faster reading of the gear in a large auction house'],
]

// Sections only a newer addon writes. The saved hello record can predate the running addon (the helper
// restarted and read an old SavedVariables copy), so a section written by a newer addon raises the version.
const sectionAddonVersion = {legacy: '0.4.28', exploration: '0.4.28', legacyChallenges: '0.4.29', guideStep: '0.4.63', statistics: '0.4.65',
  stable: '0.4.66', gearSets: '0.4.66', titles: '0.4.66', legacyTrack: '0.4.66', weaponEnchants: '0.4.66', petCare: '0.4.66',
  completedQuests: '0.4.66', questDetail: '0.4.66', mountList: '0.4.66', petList: '0.4.66', toyList: '0.4.66', appearances: '0.4.66', flightMap: '0.4.66',
  lockoutDetail: '0.4.66', auctionBids: '0.4.66',
  bossHealth: '0.4.67', timeLedger: '0.4.67', lootLedger: '0.4.67', ownfights: '0.4.68', mobfights: '0.4.76',
  bagLayout: '0.4.69', bankLayout: '0.4.69', vendors: '0.4.70', gearListings: '0.4.71', readFailures: '0.4.71', beastTraining: '0.4.72'}

// The same for a field that a newer addon added to an older section.
const fieldAddonVersion = {skills: ['other', '0.4.66'], talents: ['specGroups', '0.4.66'], stats: ['dodge', '0.4.66'], rep: ['flags', '0.4.66'],
  meta: ['currencyCollapsed', '0.4.66'], pvp: ['season', '0.4.66'], spellbook: ['passive', '0.4.66'], actionbars: ['other', '0.4.66']}

export function loadedAddonVersion(c) {
  let version = companionReleaseVersion(c?.client?.data?.version)
  if (!version) return version
  for (const [kind, min] of Object.entries(sectionAddonVersion)) {
    if (c?.sections?.[kind] && versionOrder(version, min) < 0) version = min
  }
  for (const [kind, [field, min]] of Object.entries(fieldAddonVersion)) {
    if (c?.sections?.[kind]?.data?.[field] !== undefined && versionOrder(version, min) < 0) version = min
  }
  return version
}

function sectionMeta(sec, now) {
  if (!sec) return null
  return {eventTime: iso(sec.eventTime), ageSeconds: age(sec.eventTime, now), source: sec.source}
}

// Where the character is: zone and instance from the player record, map coordinates from pos.
// pos is recorded on zone and subzone changes, so an older capture still holds while the player stays put.
export function locationObservation(c, args = {}, now = Date.now() / 1000, db = null) {
  const player = c?.sections?.player
  const observedPos = c?.sections?.pos
  const pos = c?.unavailable?.pos?.eventTime >= observedPos?.eventTime ? null : observedPos
  if (!player && !pos) return null
  const placeFromPosition = pos && (pos.data.zone || pos.data.instance) && (!player || pos.eventTime >= player.eventTime)
  const placeCapture = placeFromPosition ? pos : player
  const location = placeFromPosition ? {name: pos.data.instance, type: pos.data.instanceType, instanceID: pos.data.instanceID,
    zone: pos.data.zone, subzone: pos.data.subzone} : player ? {...player.data.instance, zone: player.data.zone} : null
  if (location && !zh(args)) {
    const rawName = location.name
    location.name = placeName(db, rawName, location.instanceID, 'instances')
    location.zone = location.zone === rawName ? location.name : placeName(db, location.zone)
  }
  return {location: location ? {...location, ...sectionMeta(placeCapture, now)} : null,
    position: pos ? {...(zh(args) ? pos.data : locationNames(db, pos.data)), ...sectionMeta(pos, now)} : null,
    note: 'Position is recorded on login and on zone or subzone changes. An older capture still holds while the player has not changed area.',
    src: (pos?.source || player?.source || 'ForeverLink') + '/pos', as_of: iso(Math.max(pos?.eventTime ?? 0, player?.eventTime ?? 0)) }
}

// The player's own group, read with each player record (written on every roster, leader or role change).
const GROUP_NOTE = 'Member names are not collected, for privacy: only each other member\'s class and level. Do not guess who they are.'
export function groupObservation(c, now = Date.now() / 1000) {
  const sec = c?.sections?.player
  const g = sec?.data?.group
  const version = loadedAddonVersion(c), oldGroup = version && versionOrder(version, '0.4.42') < 0
  if (typeof g?.inGroup !== 'boolean') return {status: 'unknown', value: null,
    why: sec ? 'The latest player record has no group status. ForeverLink addon versions after 0.4.41 record it.' + (oldGroup ? steps('update_addon') : readAgain(c))
      : 'No player record yet. The addon reads it at login.' + readAgain(c)}
  const {inGroup, kind = null, size = null, leader = null, role = null, members} = g
  return {status: 'known', inGroup, ...(inGroup ? {kind, size, leader, role, ...(members ? {members, note: GROUP_NOTE} : {})} : {}),
    src: (sec.source || 'ForeverLink') + '/player/group', as_of: iso(sec.eventTime), ageSeconds: age(sec.eventTime, now)}
}

export function hearthstoneObservation(c) {
  const sec = c?.sections?.meta
  if (!sec?.data || c.unavailable?.meta?.eventTime >= sec.eventTime) return
  const {bindLocation, hearthCooldown} = sec.data
  const {remainingSeconds, ready} = hearthCooldown ?? {}
  const as_of = iso(sec.eventTime)
  const readyAt = as_of && Number.isSafeInteger(remainingSeconds) && remainingSeconds >= 0 && ready === (remainingSeconds === 0)
    ? iso(sec.eventTime + remainingSeconds) : null
  if (!bindLocation && !readyAt) return
  return {
    ...(bindLocation ? {bindLocation} : {}),
    ...(readyAt ? {cooldownRemainingSecondsAtCapture: remainingSeconds, readyAtCapture: ready, readyAt} : {}),
    src: (sec.source || 'ForeverLink') + '/meta', as_of,
  }
}

export function flightObservation(c) {
  const sec = c?.sections?.travel
  const flights = sec?.data?.flights
  const nodes = flights?.nodes?.filter(node => node.name)
  if (!nodes?.length) return {status: 'unknown', value: null, as_of: null,
    why: 'No flight paths captured yet. Open any flight master to record known nodes on that map.' + steps('flight_master')}
  return {status: 'known', nodes, as_of: iso(flights.at), src: (sec.source || 'ForeverLink') + '/travel/flights',
    note: 'Known nodes from visited flight maps. Unseen maps may be incomplete.'}
}

export function travelObservations(c) {
  const sec = c?.sections?.travel
  if (!Array.isArray(sec?.data?.options) || c.unavailable?.travel?.eventTime >= sec.eventTime) return
  const as_of = iso(sec.eventTime)
  const src = (sec.source || 'ForeverLink') + '/travel'
  return sec.data.options.flatMap(option => {
    const {kind, id, name, destination, remainingSeconds, ready, equipped, equipCooldownSeconds,
      reagentId, reagentCount, useIn} = option ?? {}
    if (!['item', 'spell'].includes(kind) || !Number.isSafeInteger(id) || id <= 0 || !name) return []
    const readyAt = as_of && Number.isSafeInteger(remainingSeconds) && remainingSeconds >= 0
      ? iso(sec.eventTime + remainingSeconds) : null
    return [{kind, id, name, destination,
      ...(readyAt ? {cooldownRemainingSecondsAtCapture: remainingSeconds, readyAt} : {}),
      ...(typeof ready === 'boolean' ? {ready} : {}),
      ...(typeof equipped === 'boolean' ? {equipped} : {}),
      ...(equipCooldownSeconds ? {equipCooldownSeconds} : {}),
      ...(reagentId ? {reagentId, ...(reagentCount != null ? {reagentCount} : {})} : {}),
      ...(useIn ? {useIn} : {}), src, as_of}]
  })
}

function agedBuffs(buffs, elapsed) {
  return buffs.flatMap(b => b.remainingSeconds == null ? [b]
    : b.remainingSeconds > elapsed ? [{...b, remainingSeconds: b.remainingSeconds - elapsed}] : [])
}

export function characterState(live, id, now = Date.now() / 1000, includeLoadout = false, local = null) {
  const c = live?.characters && Object.hasOwn(live.characters, id) ? live.characters[id] : null
  if (!c) return null
  const out = {feed: feedStatus(live, c, now)}
  const kinds = ['stats', 'equip', 'repair', 'pet', 'auras', 'played', 'meta', 'pvp', 'collections']
  if (includeLoadout) kinds.push('actionbars', 'macros', 'spellbook')
  for (const kind of kinds) {
    const sec = c.sections?.[kind]
    const unavailable = c.unavailable?.[kind]
    const read = kind === 'auras' && buffRead(c)
    if (read?.partial) {
      out.auras = {...sectionMeta(read, now), state: 'as_of', partial: true, explain: read.explain,
        buffs: agedBuffs(read.data.buffs, age(read.eventTime, now) ?? 0)}
    } else if (!sec && !unavailable && hiddenSince(c, kind)) {
      out[kind] = {status: 'unknown', reason: hiddenText(c, kind) + ' No earlier values were read.', ...sectionMeta(c.sections.hiddenNow, now)}
    } else if (unavailable && unavailable.eventTime >= (sec?.eventTime ?? 0)) {
      out[kind] = {...missing(c, kind), ...sectionMeta(unavailable, now)}
    } else if (sec) {
      out[kind] = {...sec.data, ...sectionMeta(sec, now), ...sectionFreshness(c, kind, out.feed.confirmedAt)}
      // Older addons stored yesterday's dishonorable kills under this name.
      if (kind === 'pvp') delete out.pvp.yesterdayHonor
      if (kind === 'stats') {
        const notRead = unreadStats(c, sec.data)
        if (notRead) out.stats.notRead = notRead
        if (sec.data?.itemLevel) out.stats.itemLevelNote = 'The game’s average item levels. This is not a GearScore, which is in gearScore.'
      }
      if (kind === 'spellbook') out.spellbook = spellbookPanel(c, out.spellbook)
      // Addons before 0.4.66 also counted companions the old way, which is always 0 beside a pet journal.
      if (kind === 'collections' && sec.data?.battlePets != null && !sec.data.companionPets) delete out.collections.companionPets
      if (kind === 'collections') Object.assign(out.collections, newerCounts(c))
      if (kind === 'pet' && sec.data?.lastSeen && typeof sec.data.lastSeen === 'object') {
        const seen = sec.data.lastSeen
        out.pet.lastSeen = {...seen, seenAt: iso(seen.seenAt), ageSeconds: age(seen.seenAt, now)}
      }
      if (kind === 'pet' && Array.isArray(sec.data?.demons)) {
        out.pet.demons = sec.data.demons.map(row => ({...row, seenAt: iso(row.seenAt), ageSeconds: age(row.seenAt, now)}))
        out.pet.demonsNote = 'Each demon\'s spells and ranks as last read while it was summoned. A warlock\'s spellbook shows only the summoned demon, so summon a demon to refresh its row.'
      }
      if (kind === 'auras' && out.feed.status === 'live') {
        const elapsed = out[kind].ageSeconds ?? 0
        out[kind].buffs = agedBuffs(sec.data.buffs || [], elapsed)
      }
    }
  }
  if (local) {
    const {db, snapshot} = local
    const spell = (row, id = row.id) => ({...row, name: spellName(db, id, row.name)})
    if (out.auras?.buffs) out.auras.buffs = out.auras.buffs.map(row => spell(row, row.spellID))
    for (const pet of [out.pet, out.pet?.lastSeen, ...(out.pet?.demons ?? [])]) {
      if (Array.isArray(pet?.abilities)) pet.abilities = pet.abilities.map(row => spell(row, row.spell))
      if (Array.isArray(pet?.actionBar)) pet.actionBar = pet.actionBar.map(row => row.spell ? spell(row, row.spell) : row)
    }
    if (out.actionbars?.slots) out.actionbars.slots = out.actionbars.slots.map(row => {
      if (row.type === 'spell') return spell(row)
      if (row.type === 'item') return {...row, name: englishItem(db, row.id, snapshot?.auctionItems?.itemNames?.[row.id], row.name,
        snapshot?.auctionItems?.itemNamesZh?.[row.id])}
      return row
    })
    if (out.spellbook?.tabs) out.spellbook.tabs = out.spellbook.tabs.map(tab => ({
      ...tab, name: english(byKey(db?.names?.labels, tab.name)) || tab.name, spells: tab.spells?.map(row => spell(row)),
    }))
    if (out.spellbook?.notLearned) out.spellbook.notLearned = out.spellbook.notLearned.map(row => spell(row))
    if (out.actionbars?.stances) out.actionbars.stances = out.actionbars.stances.map(row => row.spell ? spell(row, row.spell) : row)
  }
  if (Array.isArray(out.actionbars?.bindings)) {
    // Stock bar commands map to action slots: main bar 1-12, right 25-36, right 2 37-48,
    // bottom right 49-60, bottom left 61-72, bars 6 to 8 145-180. Paged bars are not resolved.
    const offsets = {ACTIONBUTTON: 0, MULTIACTIONBAR3BUTTON: 24, MULTIACTIONBAR4BUTTON: 36,
      MULTIACTIONBAR2BUTTON: 48, MULTIACTIONBAR1BUTTON: 60, MULTIACTIONBAR5BUTTON: 144, MULTIACTIONBAR6BUTTON: 156, MULTIACTIONBAR7BUTTON: 168}
    const keys = new Map(), stanceKeys = new Map()
    for (const [key, command] of out.actionbars.bindings) {
      const stance = Number(command.match(/^SHAPESHIFTBUTTON(\d+)$/)?.[1])
      if (stance) stanceKeys.set(stance, [...stanceKeys.get(stance) ?? [], key])
      const [, bar, n] = command.match(/^(ACTIONBUTTON|MULTIACTIONBAR[1-7]BUTTON)(\d+)$/) ?? []
      if (!bar || Number(n) < 1 || Number(n) > 12) continue
      const slot = offsets[bar] + Number(n)
      keys.set(slot, [...keys.get(slot) ?? [], key])
    }
    for (const list of ['slots', 'other']) if (Array.isArray(out.actionbars[list])) {
      out.actionbars[list] = out.actionbars[list].map(row => keys.has(row.slot) ? {...row, keys: keys.get(row.slot)} : row)
    }
    if (out.actionbars.stances) out.actionbars.stances = out.actionbars.stances.map(row => stanceKeys.has(row.button) ? {...row, keys: stanceKeys.get(row.button)} : row)
    out.actionbars.bindingsNote = 'bindings lists every key bound in this client as [key, command]. A key not listed is unbound.'
  }
  if (out.actionbars?.slots) out.actionbars.barsNote = out.actionbars.other
    ? `${out.actionbars.slots.length} buttons with a spell, item or macro, from slots 1-120 and bars 6 to 8 (145-180). ` + 'other lists buttons that hold something else, such as a mount or a spell menu.' +
      (out.actionbars.stances ? '' : ' The stance bar was not read.')
    : `Only spells, items and macros in slots 1-120. Bars 6 to 8, the stance bar and other buttons need ${panelNeeds(c, 'actionbars')}.`
  if (out.stats && !out.stats.status) Object.assign(out.stats, spellEstimates(c, row => ({id: row.id, name: local ? spellName(local.db, row.id, row.name) : row.name})))
  if (out.pet) out.pet = withPetRoster(withPetCare(out.pet, c), c, local?.db)
  const bags = c.sections?.bags
  if (bags?.data?.ammo) out.ammo = {...bags.data.ammo, ...sectionMeta(bags, now), ...sectionFreshness(c, 'bags', out.feed.confirmedAt)}
  return out
}

// Passive spells, lower ranks and spells still to learn, joined to the highest rank the book shows.
function spellbookPanel(c, book) {
  const {passive, lowRanks, future, futureTotal, ...rest} = book
  const missingParts = [!passive && 'passive marks', !lowRanks && 'lower ranks', !future && 'spells not learned yet'].filter(Boolean)
  const lower = new Map((lowRanks ?? []).map(row => [row.name, row.ranks.map(([id, rank]) => ({id, rank: rank ?? null}))]))
  const level = c.sections?.player?.data?.level
  return {...rest, tabs: (rest.tabs ?? []).map(tab => ({...tab, spells: (tab.spells ?? []).map(row => ({...row,
    ...(passive?.includes(row.id) ? {passive: true} : {}), ...(lower.has(row.name) ? {lowerRanks: lower.get(row.name)} : {})}))})),
  ...(future ? {notLearned: future.map(row => ({...row, ...(level ? {trainableNow: row.level <= level} : {})})),
    ...(futureTotal ? {notLearnedTotal: futureTotal, notLearnedNote: 'Sorted by level, lowest first. The spells not listed are from later levels.'} : {})} : {}),
  ...(missingParts.length ? {notRead: {fields: missingParts.join(', '), ...unread(panelNeeds(c, 'spellbook'))}} : {})}
}

export function compareInstants(left, right) {
  const time = value => Date.parse(value) || 0
  const fraction = value => (value?.match(/\.(\d{4,})(?:Z|[+-]\d\d:\d\d)$/i)?.[1] ?? '').slice(3).padEnd(9, '0')
  return time(left) - time(right) || fraction(left).localeCompare(fraction(right))
}

export function characterLevelObservation(char, c) {
  const player = c?.sections?.player
  const level = player?.data?.level
  const liveAt = iso(player?.eventTime || player?.lineTime)
  const saved = Number.isSafeInteger(char?.level) && char.level > 0
  // Old helpers only dated the account-wide bag file, not this character's level.
  if (Number.isSafeInteger(level) && level > 0 && (!saved || compareInstants(liveAt, char.levelAt) >= 0)) {
    return {level, level_as_of: liveAt, level_source: (player.source || 'ForeverLink') + '/player'}
  }
  return saved ? {level: char.level, level_as_of: char.levelAt ?? null, level_source: char.levelSource ?? 'Owner snapshot'}
    : {level: null}
}

export function characterCashObservation(snapshot, char, c) {
  const syndicator = 'SavedVariables:Syndicator'
  const sources = [
    ...['player', 'bags'].map(k => {
      const section = c?.sections?.[k]
      return [section?.data?.money, iso(section?.eventTime || section?.lineTime), (section?.source || 'ForeverLink') + '/' + k, k]
    }),
    [char?.context?.money, char?.context?.saved_at?.bindings, syndicator],
    [char?.copper, char?.cashSource ? char.cashAt : snapshot?.savedUTC?.[char?.id?.split('-')[0] + '-BagBrother'],
      char?.cashSource ?? 'SavedVariables:BagBrother'],
  ].filter(([v]) => Number.isSafeInteger(v) && v >= 0).sort((a, b) => compareInstants(b[1], a[1]))
  // Syndicator's file is saved for the whole account, so its date says nothing about this character's cash. It never
  // outranks a record with a date of its own.
  const dated = sources.some(([, at, src, live]) => at && src !== syndicator && (live || char?.cashSource))
  const [cash, asOf, source, kind] = (dated && sources.find(([, at, src]) => at && src !== syndicator)) || sources[0] || []
  return [cash ?? null, asOf ?? null, source ?? null, kind]
}

export function characterCash(snapshot, char, c) {
  const [cash, asOf] = characterCashObservation(snapshot, char, c)
  return [cash, asOf]
}

// ForeverLink reads the balance only. Players spent this one on schematics that no vendor sold.
const MERCHANTS_FAVOR = 3402
const FAVOR_NOTE = 'Merchant\'s Favor: only the balance is read here, not which crates pay it. favorVendors names vendors seen taking it. Before a plan, confirm in dated WoW Forever sources that each reward is on sale now, ' +
  'since databases also list schematics no vendor sells, or have the player look at the vendor first. Compare every crate, and count crafting its items from own recipes as well as buying them.'

export function characterCurrencies(c) {
  const sec = c?.sections?.meta
  if (!Array.isArray(sec?.data?.currencies)) return undefined
  const {currencyDetails, currencyCollapsed} = sec.data
  const details = new Map((currencyDetails ?? []).map(row => [row.id, row]))
  const list = sec.data.currencies.slice(0, 100)
    .filter(row => typeof row?.name === 'string' && row.name && Number.isSafeInteger(row.quantity) && row.quantity >= 0)
    .map(({id, name, quantity}) => ({...(Number.isSafeInteger(id) ? {id} : {}), name: name.slice(0, 160), quantity,
      ...(details.has(id) ? (({max, weekEarned, weekMax, accountWide}) => ({...(max ? {max} : {}),
        ...(weekMax ? {thisWeek: {earned: weekEarned ?? null, max: weekMax}} : {}), ...(accountWide ? {accountWide} : {})}))(details.get(id)) : {})}))
  return {list, source: sec.source || 'ForeverLink', as_of: iso(sec.eventTime),
    ...(list.some(row => row.id === MERCHANTS_FAVOR) ? {favorNote: FAVOR_NOTE, favorVendors: currencyVendors(c, MERCHANTS_FAVOR)} : {}),
    ...(currencyCollapsed ? {} : {capsAndHiddenGroups: unread(panelNeeds(c, 'meta'))}),
    ...(currencyCollapsed?.length ? {collapsedGroups: currencyCollapsed, note: 'Currencies inside these groups are hidden because the group is collapsed in the Currency tab. Expand it in game to include them.' + steps('expand:currency')} : {})}
}

const MAX_LEVEL = 60

// Experience on the current level, from the addon's player section. Max-level characters report xpMax 0.
export function characterExperience(c) {
  const sec = c?.sections?.player
  const {xp, xpMax, level, rested} = sec?.data ?? {}
  // The client still reports the next level's requirement at the level cap.
  if (level >= MAX_LEVEL || !Number.isSafeInteger(xp) || !Number.isSafeInteger(xpMax) || xp < 0 || xpMax <= 0 || xp > xpMax) return undefined
  return {level: Number.isSafeInteger(level) ? level : null, xp, xpMax, xpToLevel: xpMax - xp,
    percent: Math.floor(xp / xpMax * 1000) / 10,
    ...(Number.isSafeInteger(rested) && rested >= 0 ? {rested: {xp: rested, percentOfLevel: Math.floor(rested / xpMax * 1000) / 10}} : {}), source: sec.source || 'ForeverLink', as_of: iso(sec.eventTime)}
}

// Sections that need more than the read at login.
const SECTION_STEPS = {bank: 'bank', pet: 'pet'}
// The addon reads a pet for two classes only. An unknown class is still asked.
export const petless = job => typeof job === 'string' && job !== '' && !['HUNTER', 'WARLOCK'].includes(job.toUpperCase())
export const NO_PET = {status: 'not_applicable', reason: 'Only Hunters and Warlocks have a pet that ForeverLink reads.'}
// Every helper replaces the addon's own reason with one word. Only what that word can mean for the section is said.
export function unreadMeaning(c, kind) {
  if (kind === 'pet' && petless(c?.sections?.player?.data?.class)) return NO_PET.reason
  return {recipes: 'No profession window was open, or its list was still loading. Recipe lists that were read before are kept.',
    prices: 'The addon could not read prices from Auctionator or a compatible API.',
    repair: 'The last merchant gave no repair price.'}[kind] ?? 'The addon could not read this at its last attempt. The reason is not known here.'
}
const RECENT_ERRORS_NOTE = 'collector_failed stands for any addon error, also a harmless one: an auction window that was closed before the scan ended, or a wipe for which the game gave no boss health. ' +
  'It is no proof that data is missing or the addon is broken. Judge by the times in sections.'
function missing(c, kind, hint) {
  const u = c?.unavailable?.[kind]
  if (kind === 'pet' && petless(c?.sections?.player?.data?.class)) return {...NO_PET}
  if (u && kind === 'auras') return {status: 'unknown', reason: 'The game did not let addons read buffs at that moment. It hides them in combat, boss fights and PvP matches. ' +
    'ForeverLink reads them again when combat ends or a buff changes.'}
  const min = sectionAddonVersion[kind], version = loadedAddonVersion(c)
  if (min && version && versionOrder(version, min) < 0) return {status: 'unknown', reason: `${hint} It needs ${newerAddon(version, min)}`}
  return {status: 'unknown', reason: (u ? unreadMeaning(c, kind) : hint) + (SECTION_STEPS[kind] ? steps(SECTION_STEPS[kind]) : readAgain(c))}
}

export function itemNames(c, snapChar, args = {}, questdb = null, base = {}) {
  const names = {...base}
  for (const [k, v] of Object.entries(snapChar?.savedRecipes?.itemNames || {})) {
    if (!names[k] || (!zh(args) && (english(v) || !english(names[k])))) names[k] = v
  }
  if (zh(args)) Object.assign(names, snapChar?.savedRecipes?.itemNamesZh || {})
  // Live names come in the game client's locale: in English answers they only fill gaps.
  const put = (id, name) => { if (name && (zh(args) || !/[\u3400-\u9fff]/.test(name) || !names[id])) names[id] = name }
  for (const p of c?.sections?.prices?.data?.prices || []) put(p.id, p.name)
  for (const e of c?.events || []) if (e.kind === 'loot') put(e.data?.id, e.data?.name)
  if (zh(args)) {
    for (const [i, e] of Object.entries(questdb?.items || {})) if (e.zn) names[i] ||= e.zn
  } else {
    for (const [i, name] of Object.entries(snapChar?.savedRecipes?.itemNamesZh || {})) names[i] ||= name
  }
  return names
}

// Resolve item IDs even when there is no live price or loot observation for that item.
export function englishItem(db, id, ...fallbacks) {
  return english(...fallbacks, db?.items?.[id]?.n, db?.names?.items?.[id]) || fallbacks.find(Boolean) || db?.items?.[id]?.zn
}

const DAY = 86400
const dayOf = t => Math.floor(t / DAY)
const today = now => iso(dayOf(now) * DAY)?.slice(0, 10)
const fullSource = 'DungeonsForeverProf full scan'
export const siblingScanner = 'another of your characters'
const unknownHouse = 'house-unknown'
const minimumDepth = {missingDepth: true, unitsAtLowest: null, totalUnits: null, depth: []}
const sellGuidance = 'Use the unfiltered craft capitalPlan for the available balance.'

const scanKey = house => house === 'neutral' ? 'ahScanNeutral' : 'ahScan'
const scanFor = (scan, house) => [scan?.market, scan?.house].every(tag => tag == null || tag === house) ? scan : undefined
function savedFullScan(snapshot, char, house) {
  const shared = scanFor(snapshot?.auctionScans?.[char?.auctionMarket]?.[house], house)
  const personal = scanFor(char?.savedRecipes?.[scanKey(house)], house)
  return personal?.at > (shared?.at ?? 0) ? personal : shared ?? personal
}
const liveScanWins = (liveAt, savedAt) => liveAt >= (savedAt ?? 0)

export function fullScan(c, snapshot, snapChar, house) {
  const saved = savedFullScan(snapshot, snapChar, house)
  const live = scanFor(c?.sections?.[scanKey(house)]?.data, house)
  return live && liveScanWins(live.at, saved?.at) ? live : saved
}

// Every character of an account and faction uses the same auction house. Like archiveStock, project one registered
// record here: its two scans and what identifies the house, nothing else about that character.
export function archiveScans(id, snapshot, live, identity) {
  const char = snapshot?.characters?.[0]
  if (!id || !char?.auctionMarket || char.id !== id || snapshot.characters.length !== 1 ||
      (live && live.currentCharacter !== id) || identityWarning(identity)) return null
  const c = live?.characters?.[id]
  return {id, region: snapshot.region, auctionMarket: char.auctionMarket, market: char.market ?? null,
    ...Object.fromEntries(['faction', 'neutral'].map(house => [house, fullScan(c, snapshot, char, house)]))}
}

// auctionMarket names no realm, so the realm's own price record (market) must match too.
export const sameHouse = (a, b) => !!a.auctionMarket && a.auctionMarket === b.auctionMarket && a.market === b.market &&
  !!a.region && a.region.toUpperCase() === b.region?.toUpperCase()

// Adds the newest scan another character made to this answer's saved scans. fullScan keeps preferring a newer own scan.
export function withSiblingScans(snapshot, rows, now = Date.now() / 1000) {
  const char = snapshot?.characters?.[0]
  if (!char?.auctionMarket) return snapshot
  const houses = {...snapshot.auctionScans?.[char.auctionMarket]}
  let found = false
  for (const row of rows) {
    if (!row || row.id === char.id || !sameHouse(row, {...char, market: char.market ?? null, region: snapshot.region})) continue
    for (const house of ['faction', 'neutral']) {
      const saved = houses[house] ?? char.savedRecipes?.[scanKey(house)]
      if (!(row[house]?.at > (saved?.at ?? 0)) || row[house].at > now + 60) continue
      houses[house] = {...row[house], sibling: true}
      found = true
    }
  }
  return found ? {...snapshot, auctionScans: {...snapshot.auctionScans, [char.auctionMarket]: houses}} : snapshot
}

// Keep split market data out of the character capture and its feed/section timestamps.
export function marketScanTimes(market, owner) {
  const scans = market?.scans?.[owner]
  if (scans) return {ahScan: scans.ahScan?.data?.at, ahScanNeutral: scans.ahScanNeutral?.data?.at}
}

export function fullScanSources(c, snapshot, char, scanTimes) {
  const result = {}
  for (const house of ['faction', 'neutral']) {
    const key = scanKey(house)
    const scan = savedFullScan(snapshot, char, house), saved = scan?.at
    const live = scanTimes?.[key] ?? c?.sections?.[key]?.data?.at
    const useLive = liveScanWins(live, saved)
    const at = iso(useLive ? live : saved)
    if (at) result[house] = {at, source: useLive ? 'live' : scan.sibling ? siblingScanner : 'SavedVariables'}
  }
  return result
}

// The addon writes 0 units at the lowest price when Auctionator's quick summary scan did not report them.
const summaryRow = (lowest, unitsAtLowest, totalUnits) => lowest > 0 && unitsAtLowest === 0 && totalUnits > 0
export const summaryScan = scan => (scan?.items || []).some(([, lowest, units, total]) => summaryRow(lowest, units, total))

// Costs may use up to a quarter of that supply at the lowest price, the same share a public summary allows.
// Only calculations use this: a returned price never lists these assumed units as an observed level.
export const priceLevels = p => p.depth?.length ? p.depth : p.estimate ? [[p.copper, Math.ceil(p.totalUnits / 4)]] : []

function scanPrices(scan, house, now) {
  const book = {}
  const add = (id, [lowest, unitsAtLowest, totalUnits, reference, depth = []]) => {
    const ageSeconds = age(scan.at, now)
    const summary = summaryRow(lowest, unitsAtLowest, totalUnits)
    if (summary) unitsAtLowest = null
    book[id] = {kind: lowest > 0 ? 'lowest' : 'reference', copper: lowest ?? reference, lowest, reference, depth,
      ...(summary ? {estimate: 'lowest_price_only'} : {}), unitsAtLowest, totalUnits, listed: totalUnits, source: scan.sibling ? 'full scan by ' + siblingScanner : fullSource, house, seen: iso(scan.at), ageSeconds,
      ageDays: ageSeconds === null ? null : ageSeconds / DAY}
  }
  for (const [id, row] of Object.entries(scan?.prices || {})) add(id, row.length === 2 ? [null, null, row[1], row[0]] : row)
  for (const [id, reference, units] of scan?.ref || []) add(id, [null, null, units, reference])
  for (const [id, ...row] of scan?.items || []) add(id, row)
  return book
}

// Value and pre-raid compare buyouts with observed supply. A newer day-only
// reference must not mask a listing or substitute for a full scan.
export function factionListings(c, snapshot, char, now, wanted) {
  const scan = fullScan(c, snapshot, char, 'faction')
  const at = scan?.at
  const listings = {}
  if (!(at > 0 && at <= now && now - at <= 86400) || scan.market === 'neutral' || scan.house === 'neutral') return {listings}
  const book = scanPrices(scan, 'faction', now)
  for (const item of wanted) {
    const p = book[item]
    if (p?.kind === 'lowest' && (p.unitsAtLowest > 0 || p.estimate) && p.totalUnits > 0) listings[item] = p
  }
  return {at, listings}
}

function auctionatorBook(sec, house, now, book = {}) {
  // Older servers dropped unfamiliar source names while keeping the quotes.
  const provider = sec?.data?.source ?? sec?.source
  const source = (provider === 'Auctionator' || provider === 'Compatible API' ? provider : 'Auction price') + ' (addon read)'
  for (const p of sec?.data?.prices || []) if (p.min > 0) {
    if (p.ageDays != null && (!Number.isInteger(p.ageDays) || p.ageDays < 0 || sec.eventTime > now)) continue
    const day = p.ageDays == null ? null : today(sec.eventTime - p.ageDays * DAY)
    if (book[p.id] && (book[p.id].day ?? '') >= (day ?? '')) continue
    book[p.id] = {kind: 'lowest', copper: p.min, house, source, day,
      ageDays: day ? dayOf(now) - dayOf(Date.parse(day) / 1000) : null, ageSeconds: null}
  }
  return book
}

function houseUnknownPrices(c, snapshot, snapChar, now, wanted = null) {
  const saved = c?.sections?.pricesSaved
  const book = {}
  if (saved && (!saved.data?.market || saved.data.market === 'saved')) auctionatorBook(saved, unknownHouse, now, book)
  const legacy = c?.sections?.prices
  if (legacy && legacy.data?.market == null) auctionatorBook(legacy, unknownHouse, now, book)
  const market = snapshot?.markets?.[snapChar?.market] || {}
  const pairs = wanted ? wanted.map(id => [id, market[id]]) : Object.entries(market)
  for (const [id, v] of pairs) {
    const at = Date.parse(v?.scanDay) / 1000
    if (!/^\d+$/.test(id) || !(v?.copper > 0)) continue
    if (v.scanDay && (!(at > 0 && at <= now) || today(at) !== v.scanDay)) continue
    if (book[id] && (book[id].day ?? '') >= (v.scanDay ?? '')) continue
    book[id] = {kind: 'lowest', copper: v.copper, house: unknownHouse, source: 'Auctionator SavedVariables',
      day: v.scanDay, ageDays: v.scanDay ? dayOf(now) - dayOf(Date.parse(v.scanDay) / 1000) : null, ageSeconds: null}
  }
  return book
}

// A later minimum can confirm the last hand scan, but cannot renew its quantities.
// Compare to the actual low before bait filtering or the purchase percentile.
const MINIMUM_TOLERANCE_PERCENT = 10
function depthForMinimum(scan, read) {
  if (!scan || scan.kind !== 'lowest' || scan.estimate || scan.ageSeconds == null ||
      scan.ageSeconds > HAND_SCAN_SECONDS || !(scan.totalUnits > 0) ||
      Math.abs(read.copper - scan.lowest) * 100 > scan.lowest * MINIMUM_TOLERANCE_PERCENT) return minimumDepth
  const levels = scan.depth?.length ? scan.depth : [[scan.lowest, scan.unitsAtLowest]]
  if (levels[0][0] !== scan.lowest) return minimumDepth
  // An increase can cross several price levels. Combine them at the new
  // floor so the cart never pays less than the low or counts a unit twice.
  const depth = []
  let counted = 0
  for (const [price, units] of levels) {
    if (!(price > 0 && Number.isSafeInteger(units) && units > 0)) return minimumDepth
    counted += units
    if (counted > scan.totalUnits) return minimumDepth
    const cost = price === scan.lowest ? read.copper : Math.max(price, read.copper)
    if (depth.length && cost < depth.at(-1)[0]) return minimumDepth
    if (depth.at(-1)?.[0] === cost) depth.at(-1)[1] += units
    else depth.push([cost, units])
  }
  return {depth, lowest: read.copper, unitsAtLowest: depth[0][1], totalUnits: scan.totalUnits,
    depthAsOf: scan.seen, depthHouse: scan.house, ageSeconds: scan.ageSeconds}
}

// One quote per item. The newest observation wins: addon reads carry only a UTC day, so they beat
// the newest full scan only from a later day. An item the newest full scan did not list keeps its older
// price as kind 'last_seen' (stale, not current): it was not on sale when that scan ran.
export function priceBook(c, snapshot, snapChar, now, house = 'faction', wanted = null, scans = null) {
  const newest = fullScan(c, snapshot, snapChar, house)
  const scanAt = newest?.at > 0 ? newest.at : null
  const book = scanPrices(newest, house, now)
  // Historical analysis needs the actual scan. Keep winning dated minima
  // separately so current pricing never changes the historical book.
  if (scans) {
    scans.books[house] = {...book}
    scans.reads ??= {}
    scans.reads[house] = {}
    scans.scanAt[house] = scanAt * 1000
    if (newest?.sibling) (scans.siblingScan ??= {})[house] = true
  }
  const sec = c?.sections?.[house === 'neutral' ? 'pricesNeutral' : 'prices']
  const tagged = sec?.data?.market === house ? auctionatorBook(sec, house, now) : {}
  const unknown = house === 'faction' ? houseUnknownPrices(c, snapshot, snapChar, now, wanted) : {}
  const dayNumber = p => p?.day ? dayOf(Date.parse(p.day) / 1000) : null
  // Recipe IDs are numbers and object keys are strings. Reconcile each item
  // once so the merged quote can never become its own source of depth.
  const ids = wanted ? wanted.map(String) : [...Object.keys(book), ...Object.keys(tagged), ...Object.keys(unknown)]
  for (const id of new Set(ids)) {
    const scan = book[id], local = tagged[id], fallback = house === 'faction' ? unknown[id] : undefined
    let pick = scan
    for (const read of [local, fallback]) {
      const day = dayNumber(read)
      if (day === null) continue
      const best = pick === scan ? (scanAt ? dayOf(scanAt) : null) : dayNumber(pick)
      if (!pick || best === null || day > best) pick = read
    }
    pick ??= local ?? fallback
    if (!pick) continue
    const disagreement = [local, fallback].some(other => scan && other && differs(scan, other)) ||
      (local && fallback && differs(local, fallback))
    const seen = pick.seen ?? pick.day ?? null
    // Absent from the newest full scan: a read from an earlier day is stale; a same-day read cannot be ordered.
    const absent = scanAt !== null && !scan
    const missing = absent && !(dayNumber(pick) >= dayOf(scanAt))
    const minimum = !missing && pick !== scan && !!pick.day
    const stale = missing || pick.ageDays == null || pick.ageDays > STALE_PRICE_DAYS
    const date = seen ? seen.slice(0, 10) : 'an unknown date'
    book[id] = {...pick, ...(minimum && depthForMinimum(scan, pick)),
      ...(missing ? {kind: 'last_seen', lastSeenKind: pick.kind} : {}), ...(absent ? {notInNewestScan: iso(scanAt)} : {}),
      seen, comparison: disagreement ? 'source_disagreement' : undefined,
      reference: scan?.reference ?? null, current: !missing, stale,
      ...(stale ? {label: missing ? `stale: last seen ${date}; not listed in the newest full scan (${iso(scanAt)}). Not a current price.`
        : `stale: observed ${date}, ${pick.ageDays == null ? 'age unknown' : `${Math.floor(pick.ageDays)} days old`}.`} : {})}
    if (scans && minimum) scans.reads[house][id] = book[id]
  }
  return book
}

export function latestItemQuote(c, char, snapshot, history, item, now) {
  const candidates = ['faction', 'neutral'].flatMap(house => {
    const current = priceBook(c, snapshot, char, now, house, [item])[item]
    const date = current?.seen ?? current?.day ?? null
    const quotes = current?.copper > 0 ? [{copper: current.copper, kind: current.kind, house: current.house,
      src: current.source, as_of: date, stale: current.stale,
      ...(current.notInNewestScan ? {absentFromScanAsOf: current.notInNewestScan} : {}),
      ...(current.comparison ? {warning: current.comparison} : {})}] : []
    const row = history?.[house]?.[item]?.findLast(([day, lowest, ref]) => day <= dayOf(now) && (lowest > 0 || ref > 0))
    const scan = fullScan(c, snapshot, char, house)
    if (row) {
      const historicalDate = today(row[0] * DAY)
      if (compareInstants(historicalDate, date) > 0) {
        quotes.push({copper: row[1] > 0 ? row[1] : row[2], kind: 'last_seen', house, src: fullSource, as_of: historicalDate,
          stale: true, ...(scan?.at >= row[0] * DAY ? {latestFullScanAsOf: iso(scan.at)} : {}),
          ...(row[1] > 0 ? {} : {note: 'Scan reference value.'})})
      }
    }
    return quotes
  })
  return candidates.sort((a, b) => compareInstants(b.as_of, a.as_of))[0] ?? null
}

const differs = (a, b) => Math.max(a.copper, b.copper) > 3 * Math.min(a.copper, b.copper)

function warnings(item, p, need = 1, resale = true) {
  if (!p) return []
  const codes = [p.comparison]
  if (p.kind === 'reference') codes.push('reference_only')
  if (p.notInNewestScan && !p.missingDepth) codes.push('not_in_newest_scan')
  if (p.house === unknownHouse) codes.push('house_unknown')
  const recheck = resale && (p.ageSeconds == null || p.ageSeconds > 3600)
  if (p.missingDepth ? p.stale : p.kind === 'last_seen' || recheck)
    codes.push(p.depthAsOf ? 'stale_depth' : 'stale_price')
  if (p.unitsAtLowest != null && p.unitsAtLowest < need) codes.push('insufficient_at_lowest')
  if (p.missingDepth || (p.kind === 'lowest' && p.unitsAtLowest == null && need > 1)) codes.push('unknown_depth')
  return codes.filter(Boolean).map(code => ({code, item, house: p.house}))
}

// A reagent row is [item, count]; the count is a positive whole number or unknown (null), never assumed to be one.
export const reagentQuantity = m => Number.isSafeInteger(m?.[1]) && m[1] > 0 ? m[1] : null
// Unit price for reagent totals: the vendor price or the current lowest faction listing, whichever is lower.
function reagentUnit(item, book, facts) {
  const p = book[item], vbuy = vendorPrice(facts[item], book[item])
  const ah = p?.kind === 'lowest' && p.current !== false ? p : null
  if (vbuy > 0 && (!ah || vbuy <= ah.copper)) return {copper: vbuy, source: 'vendor'}
  return ah ? {copper: ah.copper, source: 'auction', seen: ah.seen ?? null} : null
}

export function auctionCost(p, need) {
  if (!need) return 0
  if (p?.kind !== 'lowest') return null
  const levels = priceLevels(p)
  if (!levels.length) return need === 1 ? p.copper : null
  let cost = 0
  for (const [price, units] of levels) {
    const take = Math.min(need, units)
    cost += price * take
    need -= take
    if (!need) return cost
  }
  return null
}

export function ownAuctionData(live, id, c, snapshot, snapChar, now) {
  const {results, postings, since, rows, closures = results} = auctionLedger(c, snapshot, snapChar, now)
  const houses = openListings(c?.sections?.auctions?.data?.houses, closures)
  const byHouse = {faction: {}, neutral: {}, [unknownHouse]: {}}
  const metrics = (house, item, name) => byHouse[house][item ?? `name:${name}`] ??= {
    house, item: item ?? null, name, listed: 0, open: 0, sold: 0, expired: 0, cancelled: 0, netCopper: null, unknownProceeds: 0,
    knownDepositsLostCopper: null, unknownDeposits: 0, times: [],
  }
  for (const [house, {items}] of Object.entries(houses)) {
    for (const r of items) metrics(house, r.item).open += r.quantity
  }
  const matched = new Map()
  for (const r of results) {
    const m = metrics(r.house, r.item, r.name)
    m[r.status] += r.quantity ?? 0
    if (r.possibleHouses && ['expired', 'cancelled'].includes(r.status)) for (const house of r.possibleHouses) {
      const risk = metrics(house, r.item, r.name)
      risk.unassignedFailures = (risk.unassignedFailures ?? 0) + (r.quantity ?? 0) / r.possibleHouses.length
    }
    if (r.status === 'sold') {
      if (Number.isSafeInteger(r.net)) m.netCopper = (m.netCopper ?? 0) + r.net
      else m.unknownProceeds++
      if (r.seenListedAt && r.quantity > 0 && r.gross > 0) {
        const posts = (postings[r.item] || []).filter(([at, price, units]) =>
          at >= Math.max(since, r.seenListedAt - 2 * DAY) && at <= r.seenListedAt &&
          units === r.quantity && price * units === r.gross && outcomeAt(r) >= r.seenListedAt)
        if (posts.length === 1) {
          const post = posts[0]
          matched.set(post, matched.has(post) ? null : [m, outcomeAt(r) - post[0]])
        }
      }
    } else if (r.depositLost != null) m.knownDepositsLostCopper = (m.knownDepositsLostCopper ?? 0) + r.depositLost
    else m.unknownDeposits++
  }
  for (const match of matched.values()) if (match) match[0].times.push(match[1])
  for (const house of Object.values(byHouse)) for (const m of Object.values(house)) {
    const resolved = m.sold + m.expired + m.cancelled
    if (m.unknownProceeds) m.netCopper = null
    m.listed = m.open + resolved
    const judged = resolved + (m.unassignedFailures ?? 0)
    m.sellThroughRate = m.house !== unknownHouse && judged ? m.sold / judged : null
    const times = m.times.sort((a, b) => a - b), middle = Math.floor(times.length / 2)
    m.medianTimeToSellSeconds = times.length ? (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2 : null
    m.timingSamples = times.length
    delete m.times
    m.marketUnitsDropped = marketDrops(live, id, m.house, m.item, since, now)?.units ?? null
  }
  return {houses, results, byHouse, postings, since, pending: rows, live, id}
}

// Resolve each own stack to a unit price and a whole-lot price. Unknown stays null with its basis, never a guess.
export function ownListingPricer(live, id, c, snapshot, snapChar, now) {
  const postings = snapshot?.auctionPostings?.[snapChar?.postingAccount] ?? {}
  const quotes = new Map()
  const quoteFor = (house, item) => {
    const key = house + ':' + item
    if (!quotes.has(key)) {
      const q = house === unknownHouse ? null : priceBook(c, snapshot, snapChar, now, house, [item])[item]
      const observed = (q?.kind === 'lowest' || q?.lastSeenKind === 'lowest') && q.house === house && q.copper > 0 && q.ageDays != null
        ? {copper: q.copper, ageDays: q.ageDays} : null
      const past = observed ? null : live?.priceHistory?.[id]?.[house]?.[item]?.findLast(([day, low]) => low > 0 && day <= dayOf(now))
      quotes.set(key, observed ?? (past ? {copper: past[1], ageDays: dayOf(now) - past[0]} : null))
    }
    return quotes.get(key)
  }
  return (row, house, at) => {
    const price = listingUnitPrice(row, {posts: postings[row.item], at, quote: row.quantity > 1 ? quoteFor(house, row.item) : null})
    return {...price, lotCopper: price.unitCopper == null || (row.buyout == null && row.quantity > 1) ? null
      : price.buyoutIs === 'total' || row.quantity === 1 ? row.buyout ?? price.unitCopper : price.unitCopper * row.quantity}
  }
}

// Units that left all listings at one house between daily observations (sales, expiries and cancellations alike).
function marketDrops(live, id, house, item, since, now) {
  const rows = (live?.priceHistory?.[id]?.[house]?.[item] || [])
    .filter(([day, , , units]) => day >= dayOf(since) && day <= dayOf(now) && Number.isFinite(units))
  if (rows.length < 2) return null
  const units = rows.slice(1).reduce((sum, row, i) => sum + Math.max(0, rows[i][3] - row[3]), 0)
  return {units, days: Math.max(1, rows.at(-1)[0] - rows[0][0])}
}

// A region rate in an answer counts toward the per-call reference cap; past the cap it is withheld and marked.
function regionShown(row, item, reference) {
  if (reference?.soldPerDay(item) != null) {
    row.regionSales = reference.stamp(item)
    return
  }
  if (row.salesBasis === 'region_reference') row.salesPerDay = row.profitPerDayCopper = null
  delete row.regionSoldPerDay
  row.regionWithheld = true
}
// Use house outcomes and removals before the region-wide reference.
export function turnoverFor(own, item, house, now, regionSoldPerDay = null, quote = null) {
  const m = own?.byHouse?.[house]?.[item]
  const outcomes = own ? ownOutcomes(own, house, item, now, quote?.listCopper ?? quote?.copper) : null
  const drops = house === unknownHouse ? null : dailyDrops(own?.live?.priceHistory?.[own.id]?.[house]?.[item], now)
  const marketUnitsDroppedPerDay = drops ? round2(drops.dropsPerDay) : null
  // The region rate says nothing about the small neutral house.
  const region = house !== 'neutral' && Number.isFinite(regionSoldPerDay) && regionSoldPerDay >= 0 ? regionSoldPerDay : null
  const estimate = expectedSales({own: outcomes, dropsPerDay: drops?.dropsPerDay, scans: drops?.scans, regionPerDay: region, regionCap: regionSoldPerDay,
    units: quote?.totalUnits ?? null, priceLevels: quote?.depth?.length || null})
  const {marketSalesPerDay, marketSalesCap, ...shown} = estimate
  const {salesPerDay, salesBasis} = estimate
  const ownSoldPerDay = salesBasis === 'own_sales' ? salesPerDay : null
  const others = {ownSoldPerDay, ownSellThrough: m?.sellThroughRate ?? null, medianTimeToSellSeconds: m?.medianTimeToSellSeconds ?? null,
    marketUnitsDroppedPerDay, regionSoldPerDay: region}
  const used = salesBasis === 'own_sales' ? 'ownSoldPerDay' : salesBasis === 'region_reference' && region === salesPerDay ? 'regionSoldPerDay' : null
  return {...shown, ...salesPace({...outcomes, ...estimate}, quote?.totalUnits), ...Object.fromEntries(Object.entries(others).filter(([k, v]) => v !== null && k !== used))}
}
function planPerDay({profitPerUnitCopper, dailyLimit, cooldown, product}, salesPerDay) {
  if (salesPerDay === 0) return 0
  if (profitPerUnitCopper == null || salesPerDay == null) return null
  const units = Math.min(salesPerDay, dailyLimit?.units ?? Infinity,
    cooldown ? cooldown.craftsPerDayAtMost * (product.expectedPerCraft ?? product.perCraft) : Infinity)
  return Math.round(units * (dailyLimit?.profitPerUnitCopper ?? profitPerUnitCopper))
}

// A house comparison needs a measured personal rate.
function houseChoice(plan, neutralUnitProfit, neutral) {
  const unit = round2(neutralUnitProfit)
  const perDay = {faction: planPerDay(plan, plan.salesPerDay), neutral: planPerDay({...plan, dailyLimit: plan.dailyLimit && {units: plan.dailyLimit.units}, profitPerUnitCopper: unit}, neutral.salesPerDay)}
  const best = Math.max(perDay.faction ?? 0, perDay.neutral ?? 0), known = [plan.salesBasis, neutral.salesBasis].includes('own_sales')
  return {better: known && best > 0 ? perDay.faction === best ? 'faction' : 'neutral' : null, profitPerDayCopper: perDay,
    salesPerDay: {faction: plan.salesPerDay ?? null, neutral: neutral.salesPerDay}, neutralSalesBasis: neutral.salesBasis, neutralProfitPerUnitCopper: unit,
    hint: 'Comparison by daily profit. A missing verdict means no proven winner.'}
}

// The planned batch can use up the only cheap listing. Reprice the reagents for a day of sales and keep the most
// profitable amount the listings allow. Null when the batch's own unit profit holds all day, or no depth was seen.
function dailyLimit({expected, qty, unitProfit, total, rate, order}) {
  const batch = order(qty)
  const revenue = unitProfit + total / (expected * qty)
  const cap = (n, cost) => Math.min(rate, expected * n * Math.min(1, cost.perDay))
  let best = {units: cap(qty, batch), profit: unitProfit}
  if (batch.raw.every(row => !row.auction || priceLevels(row.auction).length)) {
    for (let n = Math.ceil(rate / expected); n > qty; n = Math.floor(n / 2)) {
      const cost = order(n)
      if (cost.total === null) continue
      const units = cap(n, cost), profit = revenue - cost.total / (expected * n)
      if (units * profit > best.units * best.profit) best = {units, profit}
    }
  } else if (!Number.isFinite(batch.perDay)) return null
  return best.units >= rate && Math.round(best.profit) === unitProfit ? null
    : {units: round2(best.units), profitPerUnitCopper: Math.round(best.profit)}
}

const SALE_MAIL_OVERDUE = DAY // starting value: a day after the sale its mail was delivered or missed, not pending
const INVOICE_TIME_TOLERANCE = 120 // inbox expiry is itself an estimate of delivery time
const positiveCopper = value => Number.isSafeInteger(value) && value > 0

function saleMatcher(c, snapshot, char) {
  const en = itemNames(c, char, {}, null, snapshot?.auctionItems?.itemNames)
  const cn = itemNames(c, char, {lang: 'zh'}, null, snapshot?.auctionItems?.itemNamesZh)
  const matches = (row, name) => name && [row.name, en[row.item], cn[row.item],
    snapshot?.auctionItems?.itemNamesZh?.[row.item], snapshot?.auctionItems?.itemNames?.[row.item]].includes(name)
  return (a, b) => a.item != null && b.item != null ? a.item === b.item : matches(a, b.name) || matches(b, a.name)
}

// Reconcile tab sales, chat notices and delivered invoices once, independent of display language.
function auctionLedger(c, snapshot, snapChar, now) {
  const since = now - 30 * DAY
  const {notices = [], owned = [], lots = []} = c?.sections?.auctionPending?.data ?? {}
  const inbox = c?.sections?.auctionResults?.data
  const postings = snapshot?.auctionPostings?.[snapChar?.postingAccount] ?? {}
  const mails = (inbox?.items ?? []).filter(r => r.status !== 'bought' && r.at >= since && r.at <= now)
  const attribute = () => attributeResults(mails, c?.sections?.auctions?.data?.houses, lots, postings)
  let results = attribute()
  if (!owned.length && !notices.length) return {results, postings, since, rows: []}
  const sameHouse = (a, b) => !saleCutPercent[a.house] || !saleCutPercent[b.house] || a.house === b.house
  const inRange = at => Number.isFinite(at) && at >= now - 30 * DAY && at <= now
  const itemMatches = saleMatcher(c, snapshot, snapChar)

  // Each notice and each owned row can describe one sale. Associate the two observations in time order.
  const unpaired = notices.filter(r => r.name && inRange(r.at)).sort((a, b) => a.at - b.at)
  const rows = owned.filter(r => r.item != null && r.quantity > 0 && inRange(r.seenAt)).sort((a, b) => a.seenAt - b.seenAt)
    .map(row => {
      const i = unpaired.findIndex(n => n.at <= row.seenAt + 2 && n.at >= row.seenAt - DELIVERY_DELAY && sameHouse(n, row) && itemMatches(n, row))
      const notice = i >= 0 ? unpaired.splice(i, 1)[0] : null
      return {...row, name: row.name || notice?.name, saleAt: notice?.at}
    })
  for (const notice of unpaired) rows.push({item: notice.item, house: notice.house, name: notice.name, saleAt: notice.at})

  const matchesInvoice = (row, invoice) => itemMatches(row, invoice) &&
    (!row.quantity || !invoice.quantity || row.quantity === invoice.quantity) &&
    (!positiveCopper(row.gross) || !positiveCopper(invoice.gross) || row.gross === invoice.gross) &&
    sameHouse(row, invoice)
  const closest = (candidates, score) => candidates.reduce((best, row) => !best || score(row) < score(best) ? row : best, null)

  const deposits = new Map()
  for (const invoice of inbox?.pendingDeposits || []) {
    if (!inRange(invoice.at) || !Number.isSafeInteger(invoice.depositReturned) || invoice.depositReturned < 0) continue
    const candidates = rows.filter(row => !deposits.has(row) && matchesInvoice(row, invoice) && (row.saleAt != null
      ? invoice.at >= row.saleAt && invoice.at <= row.saleAt + DELIVERY_DELAY
      : Math.abs(invoice.at - row.seenAt) <= DELIVERY_DELAY))
    const match = closest(candidates, row => Math.abs(invoice.at - (row.saleAt ?? row.seenAt)))
    if (match) deposits.set(match, invoice.depositReturned)
  }

  const invoices = results.flatMap((r, index) => r.status === 'sold' ? [{...r, index, left: r.quantity ?? 1}] : [])
  for (const row of rows) row.left = row.quantity ?? 1
  // Alternate letter dates are unverified. Only relax timing for an intact,
  // exactly priced lot. A later recorded listing proves a different sale.
  const sameLot = (row, bill) => row.item === bill.item && saleCutPercent[row.house] && row.house === bill.house &&
    row.quantity === bill.quantity && positiveCopper(row.gross) && row.gross === bill.gross
  // Do not assign an earlier letter to another indistinguishable tab row
  // in the same visit when a known notice contradicts that dating.
  for (const bill of invoices) {
    const date = bill.deliveredAt ?? bill.at
    bill.beforeNotice = rows.some(row => row.saleAt > date && row.seenAt - date <= DELIVERY_DELAY && sameLot(row, bill))
  }
  const exact = (row, bill) => {
    if (row.left !== row.quantity || bill.left !== bill.quantity || !sameLot(row, bill)) return false
    const date = bill.deliveredAt ?? bill.at
    if (mails[bill.index].seenListedAt > (row.saleAt ?? row.seenAt)) return false
    if (row.saleAt != null) return date >= row.saleAt && bill.at >= row.saleAt
    return date >= row.seenAt || !bill.beforeNotice && date >= row.seenAt - DELIVERY_DELAY
  }
  // Resolve both timely datings in chronological order. A letter at the
  // first notice must not be stranded by a second one exactly an hour later.
  // Split invoices still require close timing.
  let dated = false
  invoices.sort((a, b) => (a.deliveredAt ?? a.at) - (b.deliveredAt ?? b.at))
  for (const pass of ['timely', 'lot', 'split']) for (const invoice of invoices) {
    const delivered = invoice.deliveredAt ?? invoice.at
    const distance = row => Math.abs(delivered - row.saleAt - DELIVERY_DELAY)
    const nearTab = row => delivered >= row.seenAt &&
      delivered <= row.seenAt + DELIVERY_DELAY + INVOICE_TIME_TOLERANCE
    while (invoice.left > 0) {
      const candidates = rows.filter(row => {
        if (!row.left || mails[invoice.index].seenListedAt > (row.saleAt ?? row.seenAt)) return false
        if (pass === 'timely' && row.saleAt === delivered && exact(row, invoice)) return true
        if (pass === 'lot') return exact(row, invoice)
        if (!sameHouse(row, invoice) || !itemMatches(row, invoice) || invoice.at < (row.saleAt ?? row.seenAt)) return false
        if (!(row.saleAt != null ? distance(row) <= INVOICE_TIME_TOLERANCE : nearTab(row))) return false
        return pass === 'timely' ? matchesInvoice(row, invoice) : !!row.quantity
      })
      const match = closest(candidates, row => row.saleAt != null ? distance(row) : INVOICE_TIME_TOLERANCE + 1 + Math.abs(delivered - row.seenAt))
      if (!match) break
      // An ambiguous pairing gives a lower bound: consume one counterpart,
      // never erase additional equal invoices or additional sold tab rows.
      const uncertain = candidates.length > 1 || exact(match, invoice) &&
        invoices.some(other => other !== invoice && exact(match, other))
      if (uncertain) for (const row of candidates) row.matchUncertain = true
      // The tab is an upper bound. A delivery estimate cannot move a
      // sale after the sighting or before the notice matching window.
      const estimated = outcomeAt(invoice)
      if (match.saleAt == null && invoice.deliveredAt != null && estimated <= match.seenAt && estimated >= match.seenAt - DELIVERY_DELAY)
        match.saleAt = estimated
      if (!invoice.matched) {
        const timing = match.saleAt != null ? {saleAt: match.saleAt} : {seenAt: match.seenAt}
        mails[invoice.index] = {...mails[invoice.index], ...timing, ...(match.matchUncertain && {matchUncertain: true})}
        dated = true
      }
      const units = match.quantity ? Math.min(match.left, invoice.left) : invoice.left
      if (match.quantity) invoice.matched = (invoice.matched ?? 0) + units
      match.left = Math.max(0, match.left - units)
      invoice.left -= units
    }
  }
  // A notice can move a sale across a listing or relist. Attribute the
  // original records again so an inferred sighting cannot survive that move.
  if (dated) results = attribute()
  // Retire the original lot at the best known sale time, even if its invoice was split or arrived after a relist.
  const closures = results.filter(r => r.status !== 'sold')
  for (const row of rows) if (row.quantity) closures.push({...row, status: 'sold', at: row.saleAt ?? row.seenAt})
  for (const invoice of invoices) {
    const result = results[invoice.index]
    if (!invoice.matched) closures.push(result)
    else if (invoice.left) closures.push({...result, quantity: invoice.left, gross: invoice.gross * invoice.left / invoice.quantity})
  }
  const pending = rows.filter(row => row.left)
  for (const row of pending) {
    if (row.left === (row.quantity ?? 1)) row.deposit = deposits.get(row)
    if (!row.quantity || !row.item) continue
    if (row.gross > 0) row.gross = Math.round(row.gross * row.left / row.quantity)
    row.quantity = row.left
    const {item, name, gross, quantity, house = unknownHouse} = row
    results.push({item, name, quantity, house, status: 'sold', basis: 'seen_sold', at: row.saleAt ?? row.seenAt, saleAt: row.saleAt,
      ...(gross > 0 && saleCutPercent[house] ? {gross, net: gross - Math.floor(gross * saleCutPercent[house] / 100)} : {})})
  }
  return {results, postings, since, rows: pending, closures}
}

export function pendingAuctionSales(c, snapshot, snapChar, args, now, db, live = null, id = snapChar?.id, pending) {
  const capture = c?.sections?.auctionPending
  if (!capture?.data) return null
  const {lots = []} = capture.data
  const rows = pending ?? auctionLedger(c, snapshot, snapChar, now).rows
  const names = itemNames(c, snapChar, args, db, {...snapshot?.auctionItems?.itemNames,
    ...(zh(args) ? snapshot?.auctionItems?.itemNamesZh : {})})
  const itemMatches = saleMatcher(c, snapshot, snapChar)

  const unitPrice = ownListingPricer(live, id, c, snapshot, snapChar, now)
  const all = rows.sort((a, b) => (b.saleAt ?? b.seenAt) - (a.saleAt ?? a.seenAt)).map(row => {
    const at = row.saleAt ?? row.seenAt
    const candidates = lots.filter(lot => lot.item != null && lot.quantity > 0 && lot.at <= at && (lot.lastSeenAt ?? lot.at) >= at - 2 * DAY &&
      itemMatches(row, lot) && (!row.quantity || row.quantity === lot.quantity) && (!row.house || row.house === lot.house))
    // A name-only observation cannot choose between different lots, or estimate from a bid-only listing.
    const lot = candidates.length === 1 && positiveCopper(candidates[0].buyout) ? candidates[0] : null
    const ownedPrice = positiveCopper(row.gross)
    const listed = !ownedPrice && lot ? unitPrice(lot, lot.house, lot.at) : null
    const grossCopper = ownedPrice ? row.gross : listed?.lotCopper ?? null
    const house = row.house ?? lot?.house ?? null
    // Without a house the higher neutral cut gives the low estimate, and the faction cut the high one.
    const cut = saleCutPercent[house] ?? saleCutPercent.neutral
    const proceeds = percent => grossCopper == null ? null
      : grossCopper - Math.floor(grossCopper * percent / 100) + (depositReturnedCopper ?? 0)
    const depositReturnedCopper = row.deposit ?? null
    const item = row.item ?? lot?.item ?? null
    return {item, name: (zh(args) ? names[item] || row.name : englishItem(db, item, names[item], row.name)) ?? null,
      quantity: row.quantity ?? lot?.quantity ?? null, house, grossCopper,
      depositReturnedCopper, saleCutPercent: cut, estimatedProceedsCopper: proceeds(cut),
      ...(saleCutPercent[house] ? {} : {cutBasis: 'house_unknown', highEstimateCopper: proceeds(saleCutPercent.faction)}),
      basis: ownedPrice ? 'owned-list amount' : grossCopper != null ? 'listing price' : null,
      ...(listed ? {unitBasis: listed.basis} : {}),
      ...(row.matchUncertain && {matchUncertain: true}),
      saleAt: iso(row.saleAt), seenAt: iso(row.seenAt), expectedMailAt: row.saleAt != null ? iso(row.saleAt + DELIVERY_DELAY) : null,
      expectedMailBy: row.saleAt == null ? iso(row.seenAt + DELIVERY_DELAY) : null, mailMayHaveArrived: now >= at + DELIVERY_DELAY,
      overdue: now > at + DELIVERY_DELAY + SALE_MAIL_OVERDUE}
  })
  const items = all.filter(row => !row.overdue).map(({overdue, ...row}) => row)
  const late = all.filter(row => row.overdue)
  const latePriced = late.filter(row => row.estimatedProceedsCopper != null)
  const priced = items.filter(row => row.estimatedProceedsCopper != null)
  return {source: sectionMeta(capture, now), count: items.length, items: items.slice(0, 50),
    ...(items.length > 1 ? {rowBasis: 'One row per sold auction. The addon merges repeated sightings of one auction by its auction ID, or without an ID within an hour, so rows that differ only in time are separate sales.'} : {}),
    unpricedCount: items.length - priced.length, unknownDepositCount: priced.filter(row => row.depositReturnedCopper == null).length,
    estimatedProceedsCopper: priced.length || !items.length ? priced.reduce((total, row) => total + row.estimatedProceedsCopper, 0) : null,
    ...(late.length ? {overdue: {count: late.length, unpricedCount: late.length - latePriced.length,
      estimatedProceedsCopper: latePriced.length ? latePriced.reduce((total, row) => total + row.estimatedProceedsCopper, 0) : null,
      items: late.slice(0, 10).map(({item, name, quantity, house, estimatedProceedsCopper, saleAt, seenAt}) =>
        ({item, name, quantity, house, estimatedProceedsCopper, saleAt, seenAt})),
      why: 'The mail was due over a day ago, so it was probably collected or read without a matching invoice. Not money on the way. Open the mailbox to check.' + steps('mailbox')}} : {}),
    notes: 'Estimates use the sale cut of the selling house (faction 5%, neutral 15%). When the house is unknown, estimatedProceedsCopper uses 15% as the low estimate and highEstimateCopper uses 5%. They add the returned deposit when the pending invoice shows it. Totals cover priced rows only. When sale time is unknown, expect mail within about an hour of seenAt. After the estimate passes, delivery still needs an inbox observation.'}
}

function auctionItemFilter(term, catalog) {
  const ids = /^\d+$/.test(term) ? new Set([Number(term)]) : catalog.matches(term)
  // Some mail and sale notices carry only a name.
  const keep = r => r.item != null ? ids.has(r.item) : [...catalog.matches(r.name ?? '')].some(item => ids.has(item))
  const rows = list => list?.filter(keep)
  const section = (c, key, pick) => {
    const s = c?.sections?.[key]
    return s?.data ? {[key]: {...s, data: {...s.data, ...pick(s.data)}}} : {}
  }
  return {ids, keep, suggestions: () => catalog.suggestions(term), apply: c => ({...c, sections: {...c?.sections,
    ...section(c, 'auctions', d => ({houses: Object.fromEntries(Object.entries(d.houses ?? {})
      .map(([house, h]) => [house, {...h, items: h.items.filter(keep)}]))})),
    ...section(c, 'auctionResults', d => ({items: rows(d.items), pendingDeposits: rows(d.pendingDeposits)})),
    ...section(c, 'auctionPending', d => ({notices: rows(d.notices), owned: rows(d.owned), lots: rows(d.lots)}))}})}
}

function myAuctions(live, snapshot, args, now, db) {
  const [id, owner] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id)
  // Keep only the rows of the requested item. Clients send '' or 0 when they mean no item.
  const term = String(args.item ?? '').trim()
  const filter = term && term !== '0' ? auctionItemFilter(term, inventoryNames(snapshot, snapChar, owner, db, zh(args) ? 'zh' : 'en')) : null
  const c = filter ? filter.apply(owner) : owner
  const {houses, results, byHouse, postings: allPostings, since, pending} = ownAuctionData(live, id, c, snapshot, snapChar, now)
  const postings = filter ? Object.fromEntries(Object.entries(allPostings).filter(([item]) => filter.ids.has(Number(item)))) : allPostings
  const names = itemNames(c, snapChar, args, null, {...snapshot?.auctionItems?.itemNames, ...(zh(args) ? snapshot?.auctionItems?.itemNamesZh : {})})
  const name = (item, fallback) => zh(args) ? names[item] || fallback : englishItem(db, item, names[item], fallback, snapshot?.auctionItems?.itemNamesZh?.[item])
  const facts = vendorFacts(c, snapChar, snapshot)
  const unitPrice = ownListingPricer(live, id, c, snapshot, snapChar, now)
  const {bidOn, ...bids} = auctionBids(c, now, name, filter?.keep, Object.keys(houses))
  const pricedHouses = Object.fromEntries(Object.entries(houses).map(([house, {at, items}]) => [house, {at, items: items.map(r => {
    const {unitCopper, basis, buyoutIs, lotCopper} = unitPrice(r, house, at)
    return {...r, unitBuyout: unitCopper, unitBasis: basis, ...(buyoutIs ? {buyoutIs} : {}), lotBuyoutCopper: lotCopper,
      ...(unitCopper == null ? {why: basis === 'no_buyout' ? 'No buyout price on this listing.'
        : 'The client may report this stack price per unit or in total, and no own post or dated house quote settles it.'} : {})}
  })}]))
  const listings = Object.entries(pricedHouses).flatMap(([house, {at, items}]) => {
    const book = priceBook(c, snapshot, snapChar, now, house, items.map(r => r.item))
    return items.map(r => {
      const quote = book[r.item]
      const lowest = quote?.kind === 'lowest' && quote.house === house ? quote : null
      const bidCopper = bidOn(house, r)
      return {...r, ...(bidCopper ? {bidCopper} : {}), house, name: zh(args) ? names[r.item] : name(r.item, r.name), observedAt: iso(at), lowest,
        vsLowestCopper: lowest && r.unitBuyout > 0 ? Math.round(r.unitBuyout - lowest.copper) : null,
        deposit: auctionDeposit(facts[r.item]?.sell, house, r.quantity ?? null),
        warnings: warnings(r.item, quote)}
    })
  })
  return {character: id, feed: feedStatus(live, c, now),
    ...(filter ? {itemFilter: {items: [...filter.ids], ...(filter.ids.size ? {} : {why: nameSuggestionWhy(filter.suggestions())})}} : {}),
    ...(Object.keys(houses).length ? {listings} : {status: 'unknown', listings: null,
      why: 'Your auctions have not been read yet. Open your Auctions tab in the auction house. No other addon is needed.' + steps('own_auctions')}),
    ...bids,
    listingsAsOf: Object.fromEntries(Object.entries(houses).map(([house, {at}]) => [house, iso(at)])),
    pendingSales: pendingAuctionSales(c, snapshot, snapChar, args, now, db, live, id, pending),
    inbox: sectionMeta(c?.sections?.auctionResults, now),
    // A sale without its mail is already listed under pendingSales.
    recentResults: results.filter(r => r.basis !== 'seen_sold').concat(auctionPurchases(c, snapChar, now).filter(r => !filter || filter.keep(r)))
      .reverse().sort((a, b) => outcomeAt(b) - outcomeAt(a))
      .slice(0, 50).map(r => ({...r, name: name(r.item, r.name)})),
    sellThrough: Object.values(byHouse).flatMap(house => Object.values(house).map(m => ({...m, name: name(m.item, m.name)}))),
    accountPostingUnits: Object.fromEntries(Object.entries(postings).map(([item, rows]) =>
      [item, rows.filter(([at]) => at >= since && at <= now).reduce((sum, row) => sum + row[2], 0)]).filter(([, units]) => units)),
    recentPostings: !snapshot?.auctionPostings?.[snapChar?.postingAccount] ? null : recentPostings(postings, pricedHouses, results, since, now, name),
    ...(listings.length ? {depositNote: depositNote + ' Estimates use the lot size. Remaining time does not identify the original posting duration.'} : {}),
    sellGuidance,
    notes: 'unitBuyout is the price of one unit and lotBuyoutCopper the whole stack. unitBasis names the evidence: own_posting, house_quote, single_unit, addon_unit_price or unknown. buyout is the number the addon stored and buyoutIs says how it was read. Listed combines last seen open units and recorded outcomes. Sell-through splits unassignedFailures across possible houses. Confirmed counts stay separate. House attribution uses matching owned sightings. Timing uses matching posts and sale notices, then estimated delivery minus one hour, otherwise the observation time. Market drops describe all listings at that house. recentPostings are the account\'s own posts (unit price in copper); house is set only when one house has a matching own listing or sale at that unit price.'}
}

// The last few posts per item from the account posting log, newest items first.
function recentPostings(postings, houses, results, since, now, name, perItem = 5, items = 40) {
  const pricesAt = {}
  const mark = (house, item, unitPrice) => { if (house !== unknownHouse) ((pricesAt[item] ||= {})[unitPrice] ||= new Set()).add(house) }
  for (const [house, {items: rows}] of Object.entries(houses)) for (const r of rows) if (r.unitBuyout > 0) mark(house, r.item, r.unitBuyout)
  for (const r of results) if (r.status === 'sold' && r.quantity > 0 && r.gross > 0 && r.gross % r.quantity === 0) mark(r.house, r.item, r.gross / r.quantity)
  return Object.entries(postings).map(([item, rows]) => {
    const recent = rows.filter(([at]) => at >= since && at <= now).sort((a, b) => b[0] - a[0])
    return {item: Number(item), recent}
  }).filter(x => x.recent.length).sort((a, b) => b.recent[0][0] - a.recent[0][0]).slice(0, items).map(({item, recent}) => ({
    item, name: name(item, null), posts: recent.slice(0, perItem).map(([at, unitPrice, units]) => {
      const seen = pricesAt[item]?.[unitPrice]
      return {at: iso(at), unitPrice, units, house: seen?.size === 1 ? [...seen][0] : null}
    })}))
}

function priceSeriesRows(live, snapshot, id, snapChar, house, item) {
  return (house === unknownHouse ? snapshot?.auctionHistory?.[snapChar?.market]?.[item]
    : live?.priceHistory?.[id]?.[house]?.[item]) ?? []
}

export function priceHistoryPointer(live, snapshot, args, item, now, scanRecord) {
  if (!Number.isSafeInteger(item) || item <= 0) return {}
  const {id, house, lang} = args
  const snapChar = snapshot?.characters?.find(char => char.id === id)
  const houses = house && house !== 'both' ? [house] : ['faction', 'neutral']
  const today = dayOf(now)
  const days = [...houses, unknownHouse].flatMap(key =>
    priceSeriesRows(live, snapshot, id, snapChar, key, item).map(([day]) => today - day))
  const recent = days.some(age => age >= 0 && age < 14)
  const recorded = scanRecord && houses.some(key => {
    const at = fullScan(live?.characters?.[id], snapshot, snapChar, key)?.at
    return at <= now && now - at < SCAN_DAYS * DAY
  })
  if (!recorded && !days.some(age => age >= 0 && age < 60)) return {}
  return {history: {tool: 'economy', args: {view: 'history', item: String(item), ...(id ? {id} : {}),
    ...(house ? {house} : {}), ...(lang ? {lang} : {}), ...(recent || recorded ? {} : {days: 60})}}}
}

export function inventoryNames(snapshot, char, current, db, lang) {
  const catalog = snapshot?.auctionItems
  const en = itemNames(current, char, {lang: 'en'}, null, catalog?.itemNames)
  const zh = itemNames(current, char, {lang: 'zh'}, null, catalog?.itemNamesZh)
  const seen = {...current?.sections?.bank?.data?.itemNames, ...current?.sections?.bags?.data?.itemNames}
  for (const row of [...(current?.sections?.bags?.data?.gear ?? []), ...(current?.sections?.bank?.data?.gear ?? []),
    ...(current?.sections?.equip?.data?.items ?? []).map(([, id, detail]) => [id, 1, detail]),
    ...(char?.readiness?.equip?.data?.items ?? []).map(([, id, detail]) => [id, 1, detail])]) {
    const [id, , detail] = row
    seen[id] ||= detail?.name || detail?.displayName
  }
  const gear = db?.gear?.items
  const name = id => {
    const observed = [...(captured[id] ?? []), seen[id]].filter(Boolean)
    const local = observed.find(n => Boolean(english(n)) === (lang !== 'zh'))
    if (local) return local
    const client = db?.foreverItems?.[id]?.name
    if (lang === 'zh') return client || zh[id] || db?.items?.[id]?.zn || gear?.[id]?.[0] || fishingItems[id]?.[1] || observed[0] || en[id]
    return englishItem(db, id, en[id], seen[id], zh[id], gear?.[id]?.[0], db?.items?.[id]?.n, db?.names?.items?.[id],
      client || fishingItems[id]?.[0]) || observed[0]
  }
  const provenance = id => {
    const value = name(id)
    if (!value) return {}
    if (captured[id]?.has(value) || seen[id] === value) return {nameSource: 'ForeverLink in-game record'}
    if (db?.foreverItems?.[id]?.name === value) return {nameSource: db.foreverItems[id].source.url}
    return {nameSource: fishingItems[id]?.includes(value) ? 'Wowhead Classic (unverified for Forever)' : 'Addon catalog (unverified for Forever)'}
  }
  // Names the player's own captures carry: suffixed display names of gear, price reads and auction records.
  const captured = {}
  const capture = (id, value) => {
    const itemId = Number(id)
    if (Number.isSafeInteger(itemId) && itemId > 0 && typeof value === 'string' && value.trim()) {
      (captured[itemId] ??= new Set()).add(value)
    }
  }
  for (const row of [...(current?.sections?.bags?.data?.gear ?? []), ...(current?.sections?.bank?.data?.gear ?? []),
    ...(current?.sections?.equip?.data?.items ?? []).map(([, id, detail]) => [id, 1, detail]),
    ...(char?.readiness?.equip?.data?.items ?? []).map(([, id, detail]) => [id, 1, detail])]) {
    capture(row?.[0], row?.[2]?.name)
    capture(row?.[0], row?.[2]?.displayName)
  }
  for (const key of ['prices', 'pricesNeutral', 'pricesSaved']) {
    for (const row of current?.sections?.[key]?.data?.prices ?? []) capture(row?.id, row?.name)
  }
  for (const e of current?.events ?? []) if (e.kind === 'loot') capture(e.data?.id, e.data?.name)
  const pending = current?.sections?.auctionPending?.data, results = current?.sections?.auctionResults?.data
  for (const row of [...(pending?.notices ?? []), ...(pending?.owned ?? []), ...(pending?.lots ?? []),
    ...(results?.items ?? []), ...(results?.pendingDeposits ?? [])]) capture(row?.item, row?.name)
  const sources = [en, zh, seen, catalog?.itemNames, catalog?.itemNamesZh, db?.names?.items,
    char?.savedRecipes?.itemNames, char?.savedRecipes?.itemNamesZh]
  // Name resolution is independent of the display language and of price coverage.
  // Fallback pairs are [enUS, zhCN] from Wowhead Classic item tooltips (locales 0 and 4).
  let entries
  function allEntries() {
    if (entries) return entries
    entries = []
    const add = (id, ...names) => {
      const itemId = Number(id)
      if (!Number.isSafeInteger(itemId) || itemId <= 0) return
      for (const value of names) if (typeof value === 'string' && value.trim()) entries.push([itemId, value.trim(), itemNameKey(value)])
    }
    for (const names of sources) {
      for (const [id, value] of Object.entries(names ?? {})) add(id, value)
    }
    for (const [id, values] of Object.entries(captured)) add(id, ...values)
    for (const [id, row] of Object.entries(db?.items ?? {})) add(id, row?.n, row?.zn)
    for (const [id, row] of Object.entries(gear ?? {})) add(id, row?.[0])
    for (const [id, pair] of Object.entries(fishingItems)) add(id, ...pair)
    return entries
  }
  const exactIds = key => {
    const ids = new Set()
    for (const [id, values] of Object.entries(captured)) if ([...values].some(n => itemNameKey(n) === key)) ids.add(Number(id))
    for (const [id, n] of Object.entries(seen)) if (itemNameKey(n) === key) ids.add(Number(id))
    if (ids.size) return ids
    for (const [id, value, nameKey] of allEntries()) if (nameKey === key && !fishingItems[id]?.includes(value)) ids.add(id)
    if (ids.size) return ids
    for (const [id, , nameKey] of allEntries()) if (nameKey === key) ids.add(id)
    if (key === 'raw winter squid') ids.add(13755) // also used in docs/EXAMPLES.md
    return ids
  }
  // Exact names first. A random-suffix name ("... of the Monkey") then falls back to its base item.
  function matches(term) {
    const key = itemNameKey(term)
    if (!key) return new Set()
    const ids = exactIds(key)
    if (ids.size) return ids
    for (const base of itemNameBases(key)) {
      const found = exactIds(base)
      if (found.size) return found
    }
    return ids
  }
  const suggestions = term => itemNameSuggestions(itemNameKey(term), allEntries())
    .map(row => ({item: row.item, name: safeItemName(name(row.item)) ?? row.name, ...provenance(row.item)}))
  return {name, matches, suggestions, provenance}
}

const safeItemName = value => typeof value === 'string' && value.trim() ? value : null

// One line naming the closest catalog names, so the assistant can retry or ask the player.
export function nameSuggestionWhy(suggestions) {
  if (!suggestions?.length) return 'No item with that ID or exact English or Chinese name. Pass the item ID if you have it.'
  return 'No item with that exact name. Did you mean ' + suggestions.map(row => row.name + ' (' + row.item + ')').join(', ') +
    '? Retry with the exact name or item ID.'
}

export function itemEvents(snapshot, live, id, item, db, cache, now, days) {
  const saved = snapshot?.characters?.find(row => row.id === id)
  const c = live?.characters?.[id]
  const captured = Object.values(recipeSets(c)).flatMap(row => row.data.recipes ?? [])
  const names = itemNames(c, saved, {lang: 'en'}, null, snapshot?.auctionItems?.itemNames)
  const recipeName = recipeNamer(saved, {lang: 'en'}, db)
  for (const recipe of captured) if (recipe.item) names[recipe.item] ||= english(recipeName(recipe))
  const region = (snapshot?.region || live?.region || 'US').toUpperCase()
  return priceEvents({items: [item], captured, db, itemNames: names, cache, region, now: now * 1000, days})
}

const historyDays = args => Math.max(1, Math.min(60, Math.floor(args.days ?? 14)))

export function priceHistory(live, snapshot, args, now, db, reference, context) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id)
  const catalog = inventoryNames(snapshot, snapChar, c, db, zh(args) ? 'zh' : 'en')
  const term = String(args.item ?? '').trim().toLowerCase()
  let item = /^\d+$/.test(term) ? Number(term) : null
  if (!item) {
    const matches = term ? [...catalog.matches(term)].map(String) : []
    if (matches.length > 1) return {status: 'ambiguous', matches}
    if (!matches.length) {
      const suggestions = term ? catalog.suggestions(term) : []
      return {status: 'unknown', matches, ...(suggestions.length ? {suggestions} : {}), why: nameSuggestionWhy(suggestions)}
    }
    item = Number(matches[0])
  }
  const days = historyDays(args)
  const oldest = dayOf(now) - days + 1
  const series = {}, cautions = []
  const houses = args.house && args.house !== 'both' ? [args.house] : ['faction', 'neutral']
  const minimum = houseUnknownPrices(c, snapshot, snapChar, now, [item])[item]
  const unknown = minimum?.day ? {...minimum, ...minimumDepth, seen: minimum.day, stale: minimum.ageDays > STALE_PRICE_DAYS} : minimum
  for (const house of [...houses, unknownHouse]) {
    const unlabelled = house === unknownHouse
    const scan = fullScan(c, snapshot, snapChar, house)
    const latest = unlabelled ? unknown : scanPrices(scan, house, now)[item]
    const used = unlabelled ? unknown : priceBook(c, snapshot, snapChar, now, house, [item])[item]
    const rows = priceSeriesRows(live, snapshot, id, snapChar, house, item)
    const anchor = rows.findLast(row => row[0] <= dayOf(now) - 7 && row[1] != null)
    const current = rows.findLast(row => row[0] <= dayOf(now) && row[1] != null)
    series[house] = {latest: latest ? {...latest, lowest: latest.kind === 'lowest' ? latest.copper : null} : null,
      ...(unlabelled ? {} : {newestScan: scan?.at > 0 ? {at: iso(scan.at), ageSeconds: age(scan.at, now), listed: Boolean(latest)} : null}),
      quote: used ?? null,
      days: rows.filter(row => row[0] >= oldest && row[0] <= dayOf(now))
        .map(([day, lowest, reference, units]) => ({day: today(day * DAY), lowest, reference, units})),
      change7dCopper: anchor && current && anchor !== current ? current[1] - anchor[1] : null,
      sources: [...new Set([latest?.source, used?.source, rows.length ? (unlabelled ? 'Auctionator SavedVariables' : fullSource) : null].filter(Boolean))]}
    // A confirmed untagged read also appears in the raw history. Its lack
    // of quantities there must not override the reconciled quote's depth.
    if (unlabelled && series.faction?.quote?.house === unknownHouse && series.faction.quote.depthAsOf) continue
    cautions.push(...warnings(item, used), ...(latest && latest.kind !== used?.kind ? warnings(item, latest) : []))
  }
  const regionReference = reference?.full(item, houses.map(house => series[house].quote))
  const scans = context?.scanRecord?.read && scanPoints(context.scanRecord, item, houses, {now, days, paused: context.syncPaused,
    scanned: house => series[house].newestScan !== null, step: house => scanProblem(c) ? ' ' + scanStepFor(c, house) : scanMarks(c, [house])})
  for (const house of scans ? houses : []) series[house].scans = scans.houses[house]
  return {item, name: catalog.name(item) || null, nameEvidence: catalog.provenance(item), series, ...(scans ? {scanRecord: scans.about} : {}), warnings: cautions,
    coverage: live?.historyCoverage?.[id] ?? null, ...(regionReference ? {regionReference} : {})}
}

// Merchant discount from the legacy tree (以物易物 / Barter), read from its effect text.
function vendorDiscount(c, db, args = {}) {
  for (const t of c?.sections?.legacy?.data?.trees || []) for (const n of t.nodes || []) {
    // The client can describe a single rank even when the character bought both.
    if ((n.id === 110286 || /^(Bartering|以物易物)$/i.test(n.name)) && [1, 2].includes(n.rank)) {
      return {fraction: n.rank * 0.05, from: zh(args) ? n.name || '以物易物' : spellName(db, n.spell, n.name) || 'Bartering', rank: n.rank, maxRank: 2}
    }
    const m = n.rank > 0 && String(n.desc || '').match(/商人出售物品的金币价格降低(\d+)%|vendor prices? (?:are )?reduced by (\d+)%/i)
    if (m) {
      const pct = Number(m[1] || m[2])
      // The text may describe the full node; scale down when not every rank is bought.
      const share = n.max > 0 ? Math.min(1, n.rank / n.max) : 1
      return {fraction: pct * share / 100, from: zh(args) ? n.name : spellName(db, n.spell, n.name), rank: n.rank, maxRank: n.max}
    }
  }
  return null
}

// sellObserved marks a sell price the player's own game showed. Any other sell price comes from an addon catalog or a
// web page. It can be far off, or name an item no vendor buys, so no advice may rest on it alone.
// Vendor sell price, vendor buy price (vendor-sold reagents only) and bind type from DungeonsForeverProf, plus live vendor prices.
export function vendorFacts(c, snapChar, snapshot) {
  const facts = {}
  const off = vendorDiscount(c)?.fraction || 0
  for (const [k, [sell, buy, bind]] of Object.entries({...snapshot?.auctionItems?.vendor, ...snapChar?.savedRecipes?.vendor})) facts[k] = {sell, buy: buy != null ? Math.ceil(buy * (1 - off)) : null, bop: bind === 1, bind}
  for (const [id, row] of Object.entries(snapshot?.foreverItems ?? {})) {
    if (row.vendorSellCopper != null) facts[id] = {...facts[id], sell:row.vendorSellCopper,
      sellStamp: {src: row.source.url, as_of:null, clientBuild:row.source.clientBuild}}
  }
  const observed = []
  for (const k of ['pricesSaved', 'pricesNeutral', 'prices']) {
    const section = c?.sections?.[k]
    if (section?.data?.prices) observed.push({rows:section.data.prices, at:section.eventTime, src:(section.source || 'ForeverLink') + '/' + k})
  }
  for (const event of c?.events ?? []) if (event.kind === 'loot' && event.data?.id) {
    observed.push({rows:[event.data], at:event.eventTime, src:'ForeverLink/loot'})
  }
  for (const {rows, at, src} of observed.sort((a,b) => (a.at ?? 0) - (b.at ?? 0))) for (const p of rows) {
    if (!Number.isInteger(p.bind) && !Number.isSafeInteger(p.vendor)) continue
    const fact = facts[p.id] ??= {buy:null}
    if (Number.isInteger(p.bind) && p.bind >= 0) Object.assign(fact, {bind:p.bind, bop:p.bind === 1, bindSource:src})
    if (Number.isSafeInteger(p.vendor) && p.vendor >= 0) Object.assign(fact, {sell:p.vendor, sellObserved:true, sellStamp:{src, as_of:iso(at)}})
  }
  // What the player last paid a vendor, any discount included.
  for (const e of snapChar?.context?.ledger?.entries ?? []) {
    if (e.kind !== 'Vendoring' || e.source !== 'purchase' || !(e.item > 0 && e.qty > 0 && e.gold_copper < 0)) continue
    const fact = facts[e.item] ??= {}, as_of = iso(e.t)
    if (!(fact.buyStamp?.as_of > as_of)) Object.assign(fact, {buy: Math.ceil(-e.gold_copper / e.qty), buyStamp: {src: 'Journalator vendor purchase', as_of}})
  }
  return facts
}

// A catalog vendor price has no date. When the auction house asks over three times as much, the ratio at which two
// prices for one item already count as a disagreement, buyers are not finding that vendor. Then cost the item at auction.
export const vendorDoubtful = (fact, price) => fact?.buy > 0 && !fact.buyStamp && price?.kind === 'lowest' &&
  price.current !== false && price.copper > 3 * fact.buy

// The vendor price a cost may use: null when unknown or doubtful.
export const vendorPrice = (fact, price) => vendorDoubtful(fact, price) ? null : fact?.buy

// The price book for costs. Such an item may still be sold without limit, so units past the observed depth cost the dearest observed price.
export function costBook(book, facts) {
  const costs = {...book}
  for (const [item, price] of Object.entries(book)) if (!price?.missingDepth && vendorDoubtful(facts[item], price)) {
    const levels = priceLevels(price)
    costs[item] = {...price, depth: [...levels, [levels.at(-1)?.[0] ?? price.copper, Infinity]]}
  }
  return costs
}

// Select a real purchase quote, keeping both product books untouched.
export function materialPrice(faction, neutral, need = 1) {
  const usable = p => p?.kind === 'lowest' && p.copper > 0 && !p.stale && !p.bait && !p.estimate &&
    !p.assumed && !p.warnings?.includes('insufficient_depth') && p.comparison !== 'source_disagreement'
  if (!usable(neutral)) return faction
  const cost = auctionCost(neutral, need)
  const local = auctionCost(faction, need)
  return cost != null && (local == null || faction.stale || cost < local) ? neutral : faction
}

// The same cost if the catalog vendor prices held. lines are [item, units, copper paid at auction].
export function unconfirmedVendor(lines, totalCopper, facts, book) {
  const rows = lines.filter(([item]) => vendorDoubtful(facts[item], book[item]))
  if (totalCopper == null || !rows.length) return null
  return {items: rows.map(([item]) => ({item, vendorCopper: facts[item].buy})),
    costCopper: rows.reduce((sum, [item, units, paid]) => sum - paid + units * facts[item].buy, totalCopper),
    src: 'DungeonsForeverProf vendor catalog (unverified for Forever)', as_of: null, why: 'Unconfirmed. Check the vendor in game.'}
}

// What RestedXP Guides shows on screen. Without a step, name what it takes, never that there is no next step.
// Most players have no guide, so that part stays a few words in every quest answer.
export function restedXpGuide(c, now) {
  const sec = c?.sections?.guideStep, lost = c?.unavailable?.guideStep
  if (lost && !(sec?.eventTime > lost.eventTime)) return {status: 'unreadable'}
  const {state, guide, group, step, total, steps} = sec?.data ?? {}
  const version = loadedAddonVersion(c)
  // Addon 0.4.63 marked every line without a checkbox as done. From it, trust only a counted objective.
  const exact = version && versionOrder(version, '0.4.64') >= 0
  const active = exact ? steps : steps?.map(s => ({...s, lines: s.lines.map(l => l.done && !/\d\/\d/.test(l.text) ? {text: l.text} : l)}))
  if (state === 'active') return {status: 'known', guide, ...(group ? {group} : {}), step: step ?? null, totalSteps: total ?? null,
    active, changedAt: iso(sec.eventTime), ageSeconds: age(sec.eventTime, now)}
  if (state === 'none') return {needs: 'a guide picked in RestedXP'}
  const old = state !== 'absent' && version && versionOrder(version, '0.4.63') < 0
  return {needs: old ? 'RestedXP Guides and ForeverLink addon 0.4.63+' : 'RestedXP Guides addon'}
}

function quests(live, snapshot, snapChar, args, now, questdb = null) {
  const [id, c] = pickCharacter(live, args)
  const feed = feedStatus(live, c, now)
  const sec = c?.sections?.quests
  const out = {character: id, feed, questieCompletedCount: snapChar?.questieCompleted?.length ?? null,
    completedQuests: completedSummary(snapshot, snapChar, c, id, questdb)}
  if (out.completedQuests.count > 0) out.completedQuests.names = Object.keys(questdb?.quests ?? {}).length
    ? 'journal chain, quest "dungeon quests" or "<place> quests"' : questNames(Array.isArray(snapChar?.questieCompleted))
  if (c) out.restedXp = restedXpGuide(c, now)
  if (!sec) return {...out, ...missing(c, 'quests', 'No quest log received yet for this character.')}
  const names = inventoryNames(snapshot, snapChar, c, questdb, zh(args) ? 'zh' : 'en')
  const {rows: details, ...detail} = questDetails(c, args.lang, (item, seen) => names.name(item) ?? seen, snapChar?.level)
  const list = sec.data.quests.filter(q => !blockedQuest(q.id ?? q.questID, q.title) && !blockedInstance(q.zone)).map(q => {
    const objectives = q.objectives?.map(o => ({
      ...(o.objectiveText ? {text: o.objectiveText} : {}),
      type: o.type ?? null, done: o.done ?? null,
      have: o.have ?? null, need: o.need ?? null,
      remaining: Number.isFinite(o.need) && Number.isFinite(o.have) ? Math.max(0, o.need - o.have) : null,
    })) ?? null
    const state = q.failed ? 'failed' : (q.complete || q.readyForTurnIn) ? 'ready_to_turn_in' : 'in_progress'
    const id = q.id ?? q.questID
    const zq = questdb?.quests?.[id]
    const localTitle = q.title && (zh(args) === /[\u3400-\u9fff]/.test(q.title))
    return {id, title: localTitle ? q.title : zh(args) ? zq?.zn || q.title : englishQuest(questdb, id, q.title),
      ...(zh(args) && zq?.zo && !q.objectiveSummary && !objectives?.length ? {descriptionZh: zq.zo, descriptionSource: 'QuestieDB (unverified for Forever)'} : {}), level: q.level,
      zone: zh(args) ? questdb?.zonesZh?.[q.zone] || q.zone : placeName(questdb, q.zone), state,
      ...(q.objectiveSummary ? {objectiveSummary: q.objectiveSummary} : {}), objectives, ...details.get(id)}
  })
  return {...out, status: 'known', ...sectionMeta(sec, now), count: list.length, ...detail,
    readyToTurnIn: list.filter(q => q.state === 'ready_to_turn_in').map(q => q.title), quests: list}
}

// Skills that can carry recipes, and those that never open a recipe window. Mining's recipes are in Smelting.
const RECIPE_PROFS = new Set(['Alchemy', 'Blacksmithing', 'Enchanting', 'Engineering', 'Leatherworking', 'Tailoring',
  'Jewelcrafting', 'Cooking', 'First Aid', 'Poisons', 'Mining'])
const NO_RECIPE_WINDOW = new Set(['Fishing', 'Herbalism', 'Skinning', 'Lockpicking'])
// A client can name the window differently from the skill, but both carry the same skill line.
const captureOf = (row, sets) => {
  const prof = canonProf(row.name, row.skillLine)
  return sets[prof] ?? (prof === 'Mining' ? sets.Smelting ?? sets['熔炼'] : null) ??
    Object.values(sets).find(r => row.skillLine && r.data.skillLine === row.skillLine)
}
// Why the lists still missing did not arrive, when the addon said so or is too old to say. One sentence, or none.
function recipeCause(c, missing) {
  const failed = (c?.sections?.readFailures?.data?.rows ?? []).filter(row => row.kind === 'recipes' && missing(LINE_PROF[row.id]))
    .sort((a, b) => b.at - a.at)[0]
  if (failed) return `The last read of ${LINE_PROF[failed.id]} at ${iso(failed.at)} brought no list: ` + ({
    combat: 'the game hid it during combat. Open the window out of combat.',
    closed: 'the window closed before the list loaded. Keep it open for a few seconds.',
    switched: 'another tab opened before the list loaded. Stay on each tab for a few seconds.',
  }[failed.reason] ?? (failed.listed > 0 && failed.read === 0 ? `the game listed ${failed.listed} recipes and marked none as learned. Clear the search and filters in that window, then open it again.`
    : failed.read === undefined ? 'the game did not answer. Close the window and open it again.'
    : 'the game gave no recipes. Click the profession\'s own tab until its recipes show.'))
  const version = loadedAddonVersion(c)
  return version && versionOrder(version, '0.4.68') < 0
    ? `The loaded ForeverLink addon is ${version}, which misses a list opened during combat. Stay out of combat.` : ''
}
const openWindow = prof => steps('recipes:' + (prof === 'Mining' ? 'Smelting' : prof))
const withCause = (step, cause) => cause ? `${step} ${cause}` : step

// Per skill: captured, never captured (or read before its list loaded), or no recipe window at all.
function recipeStatus(c, sets, args, db) {
  const out = {}
  for (const row of c?.sections?.skills?.data?.skills ?? []) {
    const prof = canonProf(row.name, row.skillLine)
    if (captureOf(row, sets) || !(RECIPE_PROFS.has(prof) || NO_RECIPE_WINDOW.has(prof) || row.kind === 'profession')) continue
    const name = profName(row.name, args, db, row.skillLine)
    out[name] = NO_RECIPE_WINDOW.has(prof)
      ? {status: 'no_recipe_window', as_of: null, why: `${name} has no recipe window, so there are no recipes to capture.`}
      // Results keep a reason of at most 120 characters.
      : {status: 'not_captured', as_of: null, why: windowRead(c, prof)
        ? `Recipes had not loaded. Open ${prof === 'Mining' ? 'Smelting' : `the ${name} window`} in game once, wait for the list, then ask again.` + openWindow(prof)
        : `Not captured yet, not an empty list. Open ${prof === 'Mining' ? 'Smelting' : `the ${name} window`} in game once, then ask again.` + openWindow(prof)}
  }
  for (const [prof, r] of Object.entries(sets)) out[profName(prof, args, db, r.data.skillLine)] = {status: 'captured',
    count: r.data.count ?? r.data.recipes?.length ?? 0, as_of: iso(r.eventTime), source: r.source}
  return out
}

// One in-game step for the recipe lists still missing, limited to one profession when the question names it.
function recipeStep(c, sets, args, db, wanted = () => true) {
  const missing = Object.entries(recipeStatus(c, sets, args, db)).filter(([name]) => wanted(name))
  const names = missing.filter(([, row]) => row.status === 'not_captured').map(([name]) => name)
  const crafts = names.filter(name => canonProf(name) !== 'Mining')
  const windows = [...(crafts.length ? [`the ${crafts.join(', ').replace(/, ([^,]+)$/, ' and $1')} window${crafts.length > 1 ? 's' : ''}`] : []),
    ...(crafts.length < names.length ? ['Smelting'] : [])]
  if (windows.length) return withCause(`Open ${windows.join(' and ')} in game once, wait for the recipe list, then ask again.`,
    recipeCause(c, prof => names.some(name => profOf(c, name) === prof))) + names.map(name => openWindow(profOf(c, name))).join('')
  if (missing.length && !Object.keys(sets).some(prof => wanted(profName(prof, args, db)))) {
    return `No recipe window exists for ${missing.map(([name]) => name).join(', ')}, so there is nothing to open.`
  }
}

// Name every list still missing, beside whatever the captured ones answer.
function recipeGaps(c, sets, args, db) {
  const names = Object.entries(recipeStatus(c, sets, args, db)).filter(([, row]) => row.status === 'not_captured')
    .map(([name]) => canonProf(name) === 'Mining' ? `${name} (Smelting window)` : name)
  // A character has at most two primary professions. The cap keeps odd saves inside the craft answer's budget.
  const shown = names.slice(0, 6).join(', ') + (names.length > 6 ? ` and ${names.length - 6} more` : '')
  const cause = names.length && recipeCause(c, prof => names.some(name => profOf(c, name.replace(' (Smelting window)', '')) === prof))
  return names.length ? {recipeCapture: `No recipe list yet for ${shown}. Open each window once in game and it stays recorded: click its own tab, not only the Professions overview. ` +
    (cause ? cause + ' ' : '') + 'Ranks, prices and leveling outlines still work.' + names.map(name => openWindow(profOf(c, name.replace(' (Smelting window)', '')))).join('')} : {}
}

// The planner, vendor comparisons and profession roster price the same
// captures. Resolve their English names independently of the display locale.
export function marketNotesRequested(name, snapshot, live) {
  if (name === 'craft_plan' || name === 'price_history' || name === 'price' || name === 'vendor_flips') return true
  if (name !== 'professions') return false
  const saved = snapshot?.characters?.[0]
  return Boolean(saved?.savedRecipes?.professions || live?.characters?.[saved?.id ?? live.currentCharacter]?.recipes)
}

export function recipeReview(captured, {snapshot, live, owner, db, news}, now) {
  const snapChar = snapshot?.characters?.find(x => x.id === owner)
  const c = live?.characters?.[owner]
  const englishRecipe = recipeNamer(snapChar, {lang:'en'}, db)
  const names = itemNames(c, snapChar, {lang:'en'})
  const englishName = id => englishItem(db, id, snapshot?.auctionItems?.itemNames?.[id],
    snapChar?.savedRecipes?.itemNames?.[id], names[id])
  const region = (snapshot?.region || live?.region || 'US').toUpperCase()
  return {englishRecipe, englishName, region,
    ...reviewRecipes(captured, englishName, englishRecipe, region, news, now * 1000)}
}

const craftingTools = {
  15846: ['Leatherworking', 'Salt Shaker'],
  17716: ['Engineering', 'Snowmaster 9000'],
}
const SECONDARY_PROFS = new Set(['Cooking', 'First Aid', 'Fishing'])
const knownProf = (name, db) => [canonProf(name), byKey(db?.names?.professions, name)].filter(Boolean)
  .map(term => [...Object.keys(PROF_ZH), ...RECIPE_PROFS].find(prof => prof.toLowerCase() === term.toLowerCase())).find(Boolean)

// Null unless a readable skill list, newer than any window capture, lacks this profession.
function unlearnedProfession(c, prof, captured, args, db) {
  const sec = c?.sections?.skills, skills = sec?.data?.skills, skillLine = byKey(PROF_LINES, prof)
  if (!skillLine || !skills?.length || written(captured) > written(sec)) return null
  const learned = skills.map(row => LINE_PROF[row.skillLine] ?? knownProf(row.name, db))
  if (learned.includes(prof) || skills.some((row, i) => row.kind === 'profession' && !learned[i])) return null
  const label = profName(prof, args, db, skillLine)
  return {skillLine, label, src: sec.source ?? 'ForeverLink/skills', as_of: iso(sec.eventTime),
    window: NO_RECIPE_WINDOW.has(prof) ? null : prof === 'Mining' ? 'Smelting' : `the ${label} window`,
    primaries: SECONDARY_PROFS.has(prof) ? [] : [...new Set(learned)]
      .filter(name => byKey(PROF_LINES, name) && !SECONDARY_PROFS.has(name)).map(name => profName(name, args, db, PROF_LINES[name]))}
}

export function professionCooldowns(c, now, args, db, recipeName, itemName) {
  const sec = c?.sections?.craftCooldowns
  const rows = sec?.data?.complete ? sec.data.rows : []
  const src = 'general.log/craftCooldowns'
  const cooldownProf = name => name === '煉金術' ? 'Alchemy' : profOf(c, name)
  const unknown = {status: 'unknown', lastSeen: null, estimatedReadyAt: null, remainingSecondsNow: null, src, as_of: null, why: 'No cooldown observed.'}
  const gaps = new Map()
  for (const [name, scope] of Object.entries(sec?.data?.coverage ?? {})) {
    if (scope[2] !== 'unknown') continue
    const unknownSince = iso(sec.receipts[name].at)
    gaps.set(cooldownProf(name), {...unknown, as_of: unknownSince, unknownSince,
      why: 'The last measurement was missed before reload. Reopen the profession in game.' + steps('recipes:' + cooldownProf(name))})
  }
  const timers = new Map()
  for (const row of rows) {
    const receipt = sec.receipts?.[row.item ? '@tools' : row.profession] ?? sec
    const at = receipt.at ?? sec.eventTime
    const tool = craftingTools[row.item]
    const prof = tool?.[0] ?? cooldownProf(row.profession)
    const key = tool ? 'item:' + row.item : cooldownKey(row.spell)
    // A dropped profession keeps its clock for a while, but none of its crafts are possible.
    if (!tool && unlearnedProfession(c, prof, sec, args, db)) continue
    // Only the used member may report the active category clock.
    const prior = timers.get(key)
    if (!prior || at > prior.at || (at === prior.at && row.remainingSeconds > prior.remainingSeconds)) {
      timers.set(key, {...row, prof, tool, at, localEpoch: receipt.localEpoch})
    }
  }
  const order = (a, b) => (b.status === 'cooling') - (a.status === 'cooling') || a.remainingSecondsNow - b.remainingSecondsNow
  const byRecipe = new Map(), highlights = new Map(), summary = []
  for (const [key, row] of timers) {
    const {at} = row
    const lastSeen = {remainingSeconds: row.remainingSeconds, capturedAt: iso(at)}
    const estimated = at + row.remainingSeconds
    // A host wall-clock correction must not consume a local timer. After
    // restart we can still quote the observation, but cannot prove elapsed time.
    const continuous = !row.localEpoch || row.localEpoch === performance.timeOrigin
    const elapsed = row.localEpoch ? (row.localEpoch + performance.now()) / 1000 - at : now - at
    const remainingSecondsNow = continuous ? Math.max(0, Math.ceil(row.remainingSeconds - Math.max(0, elapsed))) : null
    const status = !continuous || elapsed >= 86400 ? 'unknown' : !lastSeen.remainingSeconds ? 'was_ready_at_capture'
      : remainingSecondsNow ? 'cooling' : 'likely_ready'
    const cooldown = {status, lastSeen, estimatedReadyAt: iso(estimated), remainingSecondsNow, src, as_of: iso(at),
      ...(status === 'unknown' ? {why: continuous ? 'Last observed at least 24 hours ago.' : 'Local server restarted. Verify the timer in game.'} : {}),
      ...(status === 'likely_ready' ? {note: "verify in game; a craft after capturedAt isn't seen"} : {}),
      ...(key === 'transmute' ? {group: key} : {})}
    byRecipe.set(key, cooldown)
    const name = row.tool ? itemName(row.item) || row.tool[1] : recipeName(row)
    const entry = {...cooldown, profession: profName(row.prof, args, db), name,
      ...(row.tool ? {item: row.item} : {recipeId: row.spell ?? null})}
    summary.push(entry)
    if (!highlights.has(row.prof) || order(entry, highlights.get(row.prof)) < 0) highlights.set(row.prof, entry)
  }
  summary.sort(order)
  return {
    recipe: (row, prof) => byRecipe.get(cooldownKey(row.id ?? row.spell)) ?? gaps.get(cooldownProf(prof)) ?? unknown,
    profession: prof => highlights.get(cooldownProf(prof)) ?? gaps.get(cooldownProf(prof)) ?? unknown,
    summary: {cooldownGuidance: 'Phrase cooldown answers as "as of <capturedAt>". Estimates cannot confirm current readiness. Verify in game.',
      cooldowns: summary.slice(0, 12), ...(summary.length > 12 ? {cooldownsTruncated: true} : {})},
  }
}

// A roster refresh and a skill update are separate observations.
export function skillRank(c, prof, roster) {
  const sec = c?.sections?.skills
  const captures = [roster ?? {data: {}}, ...Object.entries(c?.recipes ?? {}).filter(([name, r]) => canonProf(name, r?.data?.skillLine) === prof).map(([, r]) => r)]
  const line = captures.find(r => r.data?.skillLine)?.data.skillLine
  const skill = sec?.data?.skills?.find(row => line && row.skillLine ? row.skillLine === line : canonProf(row.name, row.skillLine) === prof)
  if (skill) captures.push({...sec, data: skill})
  const best = captures.filter(r => Number.isSafeInteger(r.data?.rank) && r.data.rank >= 0)
    .sort((a, b) => (b.eventTime ?? 0) - (a.eventTime ?? 0))[0]
  return best ? {rank: best.data.rank, max: best.data.max ?? null, rank_as_of: iso(best.eventTime),
    rank_source: best.source ?? 'ForeverLink'} : {rank: null, max: roster?.data.max ?? null}
}

// The public Armory shows ranks but no recipes. A record of the player's own game always comes first.
export function armoryRanks(armory, c) {
  if (c || armory?.status !== 'known') return []
  return (armory.data?.professions ?? []).filter(row => row.name && Number.isSafeInteger(row.skill) && row.skill > 0)
    .map(row => ({prof: canonProf(row.name), rank: row.skill, max: row.max ?? null, rank_as_of: armory.as_of ?? null, rank_source: 'Armory'}))
}

function professions(live, snapshot, args, now, db, reference, news, armory) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  const feed = feedStatus(live, c, now)
  const sec = c?.sections?.skills
  const names = itemNames(c, snapChar, args)
  const rname = recipeNamer(snapChar, args, db)
  const itemName = id => zh(args) ? names[id] : englishItem(db, id, names[id], snapshot?.auctionItems?.itemNames?.[id], snapshot?.auctionItems?.itemNamesZh?.[id])
  const sets = recipeSets(c, snapChar)
  const captured = Object.values(sets).flatMap(p => p.data.recipes || [])
  const {outdated} = recipeReview(captured, {snapshot, live, owner:id, db, news}, now)
  const wanted = captured.flatMap(x => (x.mats || []).map(m => m?.[0]))
  const book = priceBook(c, snapshot, snapChar, now, 'faction', wanted)
  const facts = vendorFacts(c, snapChar, snapshot)
  // Earlier pages must not exhaust this call's allowance of distinct reference prices.
  const offset = Number.isSafeInteger(args.offset) && args.offset >= 0 ? args.offset : 0
  let index = 0
  const reagentRows = x => {
    const prices = index++ >= offset ? reference : null
    const change = outdated.get(recipeKey(x))
    if (change) return {reagents:[], reagentsComplete:false, reagentCostCopper:null, change,
      warning:(zh(args) ? '配方已变更，请重新打开专业窗口核对材料。' : 'Recipe changed. Reopen the profession to verify reagents.') + steps('recipes')}
    const reagents = (x.mats || []).map(m => {
      const item = m?.[0], quantity = reagentQuantity(m), unit = reagentUnit(item, book, facts)
      const regionReference = prices?.line(item, book[item])
      return {item, name: itemName(item), quantity, unitCopper: unit?.copper ?? null, ...(unit ? {unitSource: unit.source} : {}),
        ...(unit?.seen ? {unitSeen: unit.seen} : {}),
        ...(unit?.source === 'auction' && book[item].missingDepth && {missingDepth: true, house: book[item].house}),
        lineCopper: quantity !== null && unit ? quantity * unit.copper : null,
        ...(regionReference ? {regionReference} : {})}
    })
    const complete = reagents.length > 0 && reagents.every(m => m.quantity !== null)
    return {reagents, reagentsComplete: complete,
      reagentCostCopper: complete && reagents.every(m => m.lineCopper !== null) ? reagents.reduce((s, m) => s + m.lineCopper, 0) : null,
      ...(complete ? {} : {warning: 'Some reagent counts were unreadable (quantity null). Open the profession window again; do not assume one of each.' + steps('recipes')})}
  }
  const timers = professionCooldowns(c, now, args, db, rname, itemName)
  const recipes = Object.fromEntries(Object.entries(sets).map(([prof, r]) => [profName(prof, args, db, r.data.skillLine), {
    cooldown: timers.profession(prof),
    ...sectionMeta(r, now), ...skillRank(c, prof, r), count: r.data.count,
    recipes: (r.data.recipes ?? []).map(x => ({name: rname(x), recipeId: x.id ?? x.spell ?? null,
      ...(x.color ? {color: x.color} : {}), item: x.item, itemName: itemName(x.item), ...(stationOf(x) ? {station: stationOf(x, zh(args)).name} : {}), makes: x.min === x.max ? x.min : [x.min, x.max],
      cooldown: timers.recipe(x, prof), ...recipeEffect(x, prof), ...reagentRows(x)})),
  }]))
  const ranks = Object.entries({...Object.fromEntries(Object.entries(c?.recipes ?? {}).filter(([name]) => name.trim()).map(([name, r]) => canonProf(name, r?.data?.skillLine))
    .filter(prof => !sets[prof]).map(prof => [profName(prof, args, db, windowRead(c, prof)?.data?.skillLine), skillRank(c, prof)])), ...recipes})
    .filter(([, row]) => row.rank != null)
    .map(([name, {rank, max, rank_as_of, rank_source}]) => ({name, rank, max, rank_as_of, rank_source}))
    .concat(armoryRanks(armory, c).map(({prof, ...row}) => ({name: profName(prof, args, db), ...row})))
  return {character: id, feed,
    skills: sec?.data?.skills?.length ? {status: 'known', ...sectionMeta(sec, now), list: sec.data.skills.map(k => ({...k, name: profName(k.name, args, db, k.skillLine)}))}
      : ranks.length ? {status: 'known', partial: true, list: ranks}
      : Array.isArray(sec?.data?.skills) ? {status: 'known', ...sectionMeta(sec, now), list: []}
      : sec ? {status: 'unknown', reason: professionsLoading, ...sectionMeta(sec, now)}
      : missing(c, 'skills', 'No live skill list or dated profession rank yet. Log in with ForeverLink enabled. Skills are read automatically.'),
    ...(sec ? {otherSkills: 'Weapon, defense and other skills: character view detail with section "skills".'} : {}),
    ...timers.summary,
    ...([...ranks, ...sec?.data?.skills ?? []].some(row => !NO_RECIPE_WINDOW.has(canonProf(row.name, row.skillLine))) ? {levelingGuide: 'For a shopping list call economy view craft with profession and recipe "leveling" for the next bracket or "leveling 300" for a target.'} : {}),
    recipes: Object.keys(recipes).length ? recipes : {status: 'unknown', reason: recipeStep(c, sets, args, db) ?? noProfessions(c, zh(args)) ?? 'Open each profession window once in game to capture its recipes.' + steps('recipes')},
    ...(() => {
      const status = recipeStatus(c, sets, args, db)
      return Object.keys(status).length ? {recipeStatus: status} : {}
    })(),
    ...recipeGaps(c, sets, args, db),
    ...(Object.keys(recipes).length ? {coverage: 'Learned recipes only. ForeverLink has no full list of unlearned recipes and where they come from. ' +
      'For one recipe by its exact name, economy craft with recipe reads the public guide, learned or not.', reagentCost: 'reagentCostCopper is the sum of quantity times unit price. Unit price is the vendor price or the current lowest faction listing, whichever is lower; null when a quantity or price is unknown.'} : {}),
    ...(reference?.used ? {regionReference: reference.summary()} : {})}
}

// Dungeon events are kept for 14 days. The cloud loads them with the same start as the answer states.
const DUNGEON_DAYS = 14
export const dungeonSince = (args, now) => now - Math.min(args.sinceMinutes > 0 ? args.sinceMinutes * 60 : Infinity, DUNGEON_DAYS * 86400)

function dungeonLog(live, snapshot, args, now, db, farm) {
  const [id, c] = pickCharacter(live, args)
  const feed = feedStatus(live, c, now)
  const since = dungeonSince(args, now)
  const names = itemNames(c, snapshot?.characters?.find(x => x.id === id), args)
  const rows = (c?.events || []).filter(e => (e.eventTime || e.observedAt) >= since && (e.kind !== 'encounter' || placedFight(e)))
  const entries = snapshot?.characters?.find(x => x.id === id)?.context?.runs?.entries
  const {kept, otherEvents} = dungeonEvents(rows, entries, zh(args), farm?.id === id ? farm.events : [])
  const events = kept.reverse().map(({e, kind, placeStatus}) => {
    const data = zh(args) ? {...e.data} : locationNames(db, e.data)
    const {id, name, count, instance} = data
    const event = e.kind === 'loot' ? {item: id, origin: data.origin ?? 'unknown', name: zh(args) ? (name && !english(name) ? name : names[id] || name)
      : englishItem(db, id, name, snapshot?.auctionItems?.itemNames?.[id], names[id], snapshot?.auctionItems?.itemNamesZh?.[id]), count, instance} : data
    if (!zh(args) && ['bosskill', 'encounter'].includes(e.kind)) {
      event.name = english(byKey(db?.names?.bosses, name)) || name
    }
    return {...event, kind, ...(placeStatus ? {placeStatus} : {}), at: iso(e.eventTime || e.observedAt), source: e.source,
      ...(e.alsoSeenIn ? {alsoSeenIn: e.alsoSeenIn} : {})}
  })
  const player = c?.sections?.player
  const lock = c?.sections?.lockouts
  const pos = c?.sections?.pos
  const location = player && {...player.data.instance, zone: player.data.zone}
  if (location && !zh(args)) {
    const rawName = location.name
    location.name = placeName(db, rawName, location.instanceID, 'instances')
    location.zone = location.zone === rawName ? location.name : placeName(db, location.zone)
  }
  const {list: locked, ...lockDetail} = lockoutDetails(c, lock?.data.lockouts ?? [], now, db, args.lang)
  const lockouts = locked.map(r => zh(args) ? r : {...r, name: placeName(db, r.name, r.instanceID, 'instances')})
  return {character: id, feed, lifetimeBossKills: lifetimeBossKills(c, args.lang), location: location ? {...location, ...sectionMeta(player, now)} : null,
    position: pos ? {...(zh(args) ? pos.data : locationNames(db, pos.data)), ...sectionMeta(pos, now)} : null,
    ...(otherEvents ? {otherEvents} : {}), events, lockouts: lock ? {...sectionMeta(lock, now), list: lockouts, ...lockDetail} : missing(c, 'lockouts', 'No lockout list received yet.'),
    window: {from: iso(since), to: iso(now), days: Math.round((now - since) / 864) / 100, events: events.length,
      note: `Only events recorded in this window are listed, and at most ${DUNGEON_DAYS} days are kept. Older loot is not shown, so an item missing here is not proof that an item never dropped.`},
    dropOdds: DROP_ODDS,
    coverage: zh(args) ? '仅列本人的记录。地点未知的事件可能发生在副本外。只有来源为 loot 的物品计入掉落，来源未知的物品不计入。'
      : 'Owner events only. Unknown places may be outside instances. Only origin loot confirms a drop. Unknown origins are excluded from totals.'}
}

// Class tree names in talent-window order, for clients that only expose one combined trait tree.
const CLASS_TREES = {
  WARRIOR: [['武器', 'Arms'], ['狂怒', 'Fury'], ['防护', 'Protection']], PALADIN: [['神圣', 'Holy'], ['防护', 'Protection'], ['惩戒', 'Retribution']],
  HUNTER: [['野兽控制', 'Beast Mastery'], ['射击', 'Marksmanship'], ['生存', 'Survival']], ROGUE: [['刺杀', 'Assassination'], ['战斗', 'Combat'], ['敏锐', 'Subtlety']],
  PRIEST: [['戒律', 'Discipline'], ['神圣', 'Holy'], ['暗影', 'Shadow']], SHAMAN: [['元素', 'Elemental'], ['增强', 'Enhancement'], ['恢复', 'Restoration']],
  MAGE: [['奥术', 'Arcane'], ['火焰', 'Fire'], ['冰霜', 'Frost']], WARLOCK: [['痛苦', 'Affliction'], ['恶魔学识', 'Demonology'], ['毁灭', 'Destruction']],
  DRUID: [['平衡', 'Balance'], ['野性战斗', 'Feral Combat'], ['恢复', 'Restoration']],
}

const flipBooks = (c, snapshot, snapChar, now, wanted) => {
  const scans = {books: {}, scanAt: {}}
  const books = Object.fromEntries(['faction', 'neutral'].map(house => [house, priceBook(c, snapshot, snapChar, now, house, wanted, scans)]))
  return {books, scans}
}

// Prioritize items seen at both houses.
export function flipItems(live, snapshot, args, now, enchanting = false) {
  const [, c] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === args.id) ?? snapshot?.characters?.[0]
  const facts = vendorFacts(c, snapChar, snapshot)
  const {books} = flipBooks(c, snapshot, snapChar, now)
  const either = new Set([...Object.keys(books.faction), ...Object.keys(books.neutral)].map(Number))
  const both = [...either].filter(item => books.faction[item] && books.neutral[item])
  const vendor = Object.keys(facts).map(Number).filter(item => facts[item]?.sell > 0)
  const recipes = Object.values(learnedCraftSets(c, snapChar)).flatMap(r => r.data.recipes ?? [])
  const inputs = recipes.flatMap(r => {
    const station = stationOf(r)
    return [r.item, ...(r.mats ?? []).map(m => m[0]), station?.item, ...(station?.mats ?? []).map(m => m[0])]
  })
  return [...new Set([...(enchanting ? [SHARD] : []), ...inputs, ...both, ...either, ...vendor])].filter(validAuctionItem).slice(0, SELL_ITEM_LIMIT)
}

function vendorFlips(live, snapshot, args, now, db, reference, news, context) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id)
  const facts = vendorFacts(c, snapChar, snapshot)
  const own = weeklyOutcomes(ownAuctionData(live, id, c, snapshot, snapChar, now), now)
  const names = itemNames(c, snapChar, args, null, {...snapshot?.auctionItems?.itemNames, ...(zh(args) ? snapshot?.auctionItems?.itemNamesZh : {})})
  const englishName = item => englishItem(db, item, names[item], snapshot?.auctionItems?.itemNamesZh?.[item])
  const catalog = inventoryNames(snapshot, snapChar, c, db, zh(args) ? 'zh' : 'en')
  const itemName = item => zh(args) ? catalog.name(item) : englishName(item)
  const wanted = [...Object.keys(facts), ...['prices', 'pricesNeutral'].flatMap(k =>
    (c?.sections?.[k]?.data?.prices || []).map(p => p.id)), ...['faction', 'neutral'].flatMap(house => {
    const scan = fullScan(c, snapshot, snapChar, house)
    return [...Object.keys(scan?.prices || {}), ...(scan?.items || []).map(([id]) => id)]
  })]
  const {books, scans} = flipBooks(c, snapshot, snapChar, now, wanted)
  const markets = context?.auctionMarkets ?? [], nowMs = now * 1000
  const {byHouse, price} = newestQuotes(scans, markets, nowMs)
  const rank = rows => rows.sort((a, b) => Number(b.recommendBuy) - Number(a.recommendBuy) || b.profitEach - a.profitEach).slice(0, 60)
  const newest = (item, p, house) => {
    const market = byHouse.get(house)
    if (!market || market.selection === 'assumed' ||
        ownObservation(scans.scanAt[house], p, house, market.observedAt, nowMs).preferred === 'ownScan') return p
    const [copper, , , units] = market.current[item] ?? []
    if (!(copper > 0 && units > 0)) return market.complete ? null : p
    return {copper, kind: 'lowest', house, source: PUBLIC_AUCTION_SOURCE, seen: iso(market.observedAt / 1000),
      ageSeconds: Math.max(0, Math.round(now - market.observedAt / 1000)), unitsAtLowest: null}
  }
  const list = (book, house) => {
    const market = byHouse.get(house)
    const keys = new Set([...Object.keys(book), ...(market && market.selection !== 'assumed' ? Object.keys(market.current) : [])])
    // Without one vendor price for a listed item, nothing was compared, so 0 found would be a guess.
    if (![...keys].some(key => facts[key]?.sell != null)) return {status: 'unknown', items: []}
    const items = []
    let gone = 0
    for (const key of keys) {
      const item = Number(key), vendorSellEach = facts[key]?.sell, saved = book[key], p = newest(item, saved, house)
      if (saved?.kind === 'lowest' && vendorSellEach > saved.copper && !(vendorSellEach > p?.copper)) gone++
      if (p?.kind !== 'lowest' || !(vendorSellEach > p.copper)) continue
      const flags = warnings(item, p), {sellObserved, sellStamp} = facts[key]
      if (!sellObserved) flags.push({code: 'vendor_price_unconfirmed', item})
      items.push({item, name: itemName(item), buyHouse: p.house, sellHouse: 'vendor', buyPrice: p.copper,
        sellPrice: vendorSellEach, ...(sellObserved ? {vendorObserved:true} : {}), ...(sellStamp ? {vendorSource:sellStamp} : {}), saleCutPercent: 0, saleCutCopper: 0, depositCopper: 0,
        auctionEach: p.copper, kind: p.kind, house: p.house, vendorSellEach,
        profitEach: vendorSellEach - p.copper, unitsAtLowest: p.unitsAtLowest ?? null, source: p.source,
        seen: p.seen ?? p.day, ...(p.depthAsOf && {depthAsOf: p.depthAsOf}), warnings: flags, recommendBuy: flags.length === 0})
    }
    return {fullScanAt: iso(fullScan(c, snapshot, snapChar, house)?.at), itemsCompared: keys.size, found: items.length,
      ...(gone ? {goneSinceScan: gone} : {}), items: rank(items)}
  }

  // A quick scan can be newer than the other saved copy of the same house.
  // Retain the older listing book only for confirmation against a newer low.
  const priorBooks = {}
  for (const house of ['faction', 'neutral']) {
    const saved = savedFullScan(snapshot, snapChar, house), liveScan = scanFor(c?.sections?.[scanKey(house)]?.data, house)
    if (saved && liveScan) priorBooks[house] = scanPrices(liveScanWins(liveScan.at, saved.at) ? saved : liveScan, house, now)
  }
  const used = new Map()
  const quotes = (item, house) => {
    const key = house + item
    if (used.has(key)) return used.get(key)
    const scan = scans.books[house][item]
    const quote = price(item, house), older = depthPrice(scan, house)
    const assumed = quote?.source === PUBLIC_AUCTION_SOURCE && byHouse.get(house)?.selection === 'assumed'
    const market = byHouse.get(house)
    const trusted = market && market.selection !== 'assumed' && market.ownScanAgrees !== false
    const prior = (scan && (!older || older.estimate)) && priorBooks[house]?.[item]
    const publicLevels = trusted && market.depth?.[item]
    const publicBook = publicLevels?.length && quote?.estimate && publicPrice(market, item, nowMs)
    const listing = quote?.depthAsOf ? books[house][item] : prior?.unitsAtLowest > 0 ? prior : scan
    const levels = listing?.depth?.length ? listing.depth : listing?.unitsAtLowest > 0 ? [[listing.copper, listing.unitsAtLowest]] : []
    const view = {quote, older, assumed, levels, ...(prior && {prior: depthPrice(prior, house)}),
      scanKind: scan?.estimate ? 'quick_scan' : scan?.kind, gear: !!db?.gear?.items?.[item],
      ...(trusted && {history: market.history?.[item], marketAge: nowMs - market.observedAt,
        publicBook, publicLevels, summary: market.current[item]}),
      ...dailySeries(own, market, item, house, quote),
      day: quote ? dayOf(Date.parse(quote.seen) / 1000) : null,
      // A wide gap to the player's own scan of the last day means two houses were mixed up, or one of the two is bait.
      disagreement: market?.ownScanAgrees === false || books[house][item]?.comparison === 'source_disagreement' ||
        !!(quote && older && quote.source !== older.source && older.ageSeconds < DAY && differs(quote, older))}
    used.set(key, view)
    return view
  }
  const assessed = new Map()
  const assess = (item, quote) => {
    const key = (quote.depthHouse ?? quote.house) + item
    if (!assessed.has(key)) assessed.set(key, houseMarket(item, quote, own, facts[item]?.sell, c?.sections?.auctionResults, reference?.soldPerDay(item, true)))
    return assessed.get(key)
  }
  const items = [...new Set([...Object.keys(books.faction), ...Object.keys(books.neutral), ...markets.flatMap(m => Object.keys(m.current))].map(Number))]
    .filter(item => item > 0 && canTrade(facts[item]) !== false)
  const region = (snapshot?.region || live?.region || 'US').toUpperCase()
  let changes
  const changedOn = item => {
    changes ??= priceEvents({items, captured: Object.values(learnedCraftSets(c)).flatMap(row => row.data.recipes ?? []), db,
      itemNames: snapshot?.auctionItems?.itemNames ?? {}, cache: news, region, now: nowMs, days: 5, limit: Infinity}).marketEvents
    return recentChange(changes, item, now)
  }
  const consumable = item => {
    const name = englishName(item) ?? ''
    return herbs.has(itemNameKey(name)) || /\b(potion|elixir|flask)\b/i.test(name)
  }
  // Spend the same unfiltered craft plan first, even on a later flip page.
  const batch = auctionBatch({quotes, own, name: itemName, zh: zh(args)})
  const plan = craftPlan(live, snapshot, {id, lang: args.lang}, now, db, reference, news, {...context, batch})
  const budget = plan.sellRecommendations.capitalPlan
  const reserved = new Set(budget.rows.flatMap(r => [r.item, ...r.materialsToBuy.map(m => m.item)]))
  const category = item => {
    if (consumable(item)) return 'consumable'
    const label = englishName(item) ?? ''
    if (/^(schematic|plans|recipe|pattern|formula|design):|^(结构图|设计图|食谱|图样|公式|配方)[：:]/i.test(label)) return 'recipe'
    const entry = db?.items?.[item] ?? db?.gear?.items?.[item]
    return entry?.class ?? entry?.[4] ?? 'other'
  }
  const slow = slowLotScreen({now, own, quotes, facts, name: itemName, category, reference, batch, zh: zh(args)})
  const flips = crossHouseFlips({batch, own, considerSlow: slow.considerSlow, zh: zh(args), items: items.filter(i => !reserved.has(i)), quotes, assess, facts, cash: budget.remainingCopper == null ? null : budget.remainingCopper - budget.trialReserveCopper, changedOn, consumable, name: itemName, now,
    regionPerDay: item => reference?.soldPerDay(item, true)})
  // A capped rate is the region's own number, so count it as shown and cite it.
  for (const row of flips.crossHouse) if (row.marketSalesCap && reference.soldPerDay(row.item) != null) row.regionSales = reference.stamp(row.item)
  // An empty result is an answer only when both houses had prices to compare.
  const unpriced = ['faction', 'neutral'].filter(house => !Object.keys(books[house]).length && !byHouse.has(house))
  if (unpriced.length) Object.assign(flips, {crossHouse: null, byDirection: undefined,
    crossHouseResult: `Unknown. A cross-house flip needs prices from both houses. No prices for: ${unpriced.join(', ')}.` + scanMarks(c, unpriced)})
  const vendorWarnings = p => {
    const flags = p.warnings.filter(w => !['sell_through_unknown', 'sell_through_low', 'return_house_unknown', 'loses_at_recent_price'].includes(w.code))
    if (!p.product.vendorObserved && !flags.some(w => w.code === 'vendor_price_unconfirmed'))
      flags.push({code: 'vendor_price_unconfirmed', item: p.product.item})
    return flags
  }
  const crafts = plan.plans.filter(p => p.copper?.vendorProfitBuyingAll > 0).map(p => ({
    profession: p.profession, recipe: p.recipe, product: p.product.name, perCraft: p.product.perCraft,
    reagentCost: p.copper.allReagentsCost, vendorReturn: p.copper.vendorProductsNet, profitPerCraft: p.copper.vendorProfitBuyingAll,
    reagents: p.reagents, ...(p.stations ? {stations: p.stations, stationCostCopper: p.stationCostCopper, breakEvenCrafts: p.breakEvenCrafts ?? null} : {}),
    warnings: vendorWarnings(p), recommendBuy: !vendorWarnings(p).length && !!p.product.vendorObserved && !reserved.has(p.product.item)}))
  const buyAndVendor = list(books.faction, 'faction'), buyAtNeutralAndVendor = list(books.neutral, 'neutral')
  for (const row of flips.crossHouse ?? []) if (row.recommendBuy) reserved.add(row.item)
  const {resale, resaleRules, remainingCopper, fundedItems} = sameHouseResale({batch, items, quotes, assess, facts, reserved, own, considerSlow: slow.considerSlow,
    cash: flips.remainingCopper, changedOn, name: itemName, now, zh: zh(args)})
  for (const item of fundedItems) reserved.add(item)
  for (const row of resale.bulk ?? []) if (row.basis === 'region_cap') reference?.soldPerDay(row.item)
  const stockStep = (zh(args) ? '在售金额未知。请查看阵营和中立两边的拍卖列表。' :
    'Outstanding listing value is unknown. Check your own auctions at both houses.') + steps('own_auctions')
  const changesChecked = (news?.checkedAt || news?.marketCheckedAt) && !news.marketUnavailable
  const unavailable = remainingCopper == null ? (zh(args) ? '现金未知。' : 'Cash is unknown.') + readAgain(c)
    : !resale.screened && (unpriced.length || !items.length) ? (zh(args) ? '缺少可比价格。' : 'No comparable prices.') + scanMarks(c)
    : !own.houses.faction || !own.houses.neutral ? stockStep
    : !c?.sections?.auctionResults?.data?.items ? (zh(args) ? '缺少成交和退货记录。' : 'Sale and return records are missing.') + steps('mailbox')
    : !changesChecked ? (zh(args) ? '未核实官方改动，稍后再试。' : 'Official changes could not be checked. Try again later.') : null
  const slowLots = slow.fund(remainingCopper, reserved, unavailable, stockStep)
  flips.remainingCopper = remainingCopper == null ? null : remainingCopper - (slowLots.tiedUpCopper ?? 0)
  // A fast-screen miss can now be a funded slow order. Never label it "avoid" too.
  if (slowLots.rows.length) {
    const funded = new Set(slowLots.rows.map(r => r[0]))
    flips.rejected = flips.rejected.filter(r => !funded.has(r.item))
    flips.board.rows = flips.board.rows.filter(r => !funded.has(r[0]))
    for (const key of ['neutral_to_faction', 'faction_to_neutral'])
      if (flips.byDirection) flips.byDirection[key] = flips.byDirection[key].filter(r => !funded.has(r[0]))
  }
  if (resale.why) resale.why += remainingCopper == null ? readAgain(c) : scanMarks(c)
  for (const house of Object.keys(resale.unavailable)) resale.unavailable[house] += scanMarks(c, [house])
  const enchanter = context?.enchanter || enchanterOf(id, snapshot, live, context?.identity)
  const disenchant = enchanter && disenchantScreen({enchanter, items, quotes, assess, facts, db, own, reserved,
    changedOn, cash: flips.remainingCopper, name: itemName, now, zh: zh(args)})
  if (disenchant?.basis === 'region_cap') reference?.soldPerDay(SHARD)
  if (disenchant?.spendCopper) flips.remainingCopper -= disenchant.spendCopper
  const consumed = new Map()
  const vendor = [...buyAndVendor.items, ...buyAtNeutralAndVendor.items, ...crafts]
  for (const row of vendor) {
    if (!row.recommendBuy) continue
    const inputs = row.reagents ?? [{item: row.item, need: 1}]
    const cost = row.buyPrice ?? row.reagentCost + (row.stationCostCopper ?? 0)
    if (inputs.some(r => reserved.has(r.item) ||
      (r.unitCost?.source === 'auction' && auctionCost(books[r.auction?.house ?? 'faction'][r.item], (consumed.get(r.item) ?? 0) + r.need) == null)) || (flips.remainingCopper != null && cost > flips.remainingCopper)) {
      row.recommendBuy = false
      row.warnings = [...row.warnings, {code: 'budget_reserved'}]
    } else if (flips.remainingCopper == null) {
      row.goldCheck = (zh(args) ? '余额未知。打开背包核对金币，够付进价再买。' :
        'Balance unknown. Open your bags and check your gold covers the cost before buying.') + readAgain(c)
    } else {
      row.unitsToBuy = 1
      flips.remainingCopper -= cost
      if (row.reagents) for (const r of inputs) consumed.set(r.item, (consumed.get(r.item) ?? 0) + r.need)
      else reserved.add(row.item)
    }
  }
  // A recipe held back for a changed ingredient was checked. One without a single cost was not.
  const uncosted = plan.plans.length > 0 && plan.plans.every(p => !p.copper && !p.warnings.some(w => w.code.startsWith('recipe_')))
  const daily = goldPerDay({budget, goal: snapshot?.goals?.gold_target_copper, crossHouse: flips.crossHouse, resale, slowLots, vendor, remainingCopper: flips.remainingCopper, zh: zh(args)})
  if (daily.why) {
    if (flips.remainingCopper == null) daily.why += readAgain(c)
    else if (daily.resale == null || daily.crossHouse == null || daily.crafts == null) daily.why += scanMarks(c, unpriced.length ? unpriced : undefined)
  }
  const combinedPlan = batch.summary(budget, flips.remainingCopper, budget.onHandCopper == null ? readAgain(c) : scanMarks(c), args.offset)
  const flow = auctionCashFlow(snapChar?.context ?? {}, c, now, daily.total, zh(args))
  return {goldPerDay: daily, auctionCashFlow: flow, batchLimits: batch.limits, combinedPlan, slowLots, resale, resaleRules, ...(disenchant && {disenchant}), character: id, buyAndVendor, buyAtNeutralAndVendor, craftReserveCopper: budget.totalCashCopper == null ? null :
      budget.totalCashCopper + budget.depositCopper + budget.trialReserveCopper + (budget.repairCopper ?? 0),
    sellGuidance, priceSources: priceSources(markets, {...scans, zh: zh(args), scanProblem: scanProblem(c), scanSteps: scanMarks(c)}, nowMs, {requested: !!context?.auctionMarkets, late: markets.late}),
    ...flips, craftAndVendor: uncosted ? null : crafts,
    ...(changesChecked ? {} : {officialChanges: 'Official change notes were not available, so the 72-hour check did not run.'}),
    ...(reference?.used ? {regionReference: reference.summary()} : {}),
    directionNote: 'Use buyHouse and sellHouse as shown. Ask which direction only if the player did not specify it. Never swap the houses.',
    depositNote: depositNote + ' Vendor sales have no auction deposit. Cross-house profitEach includes the sale cut and excludes the refundable deposit. netProfitEach also subtracts expected lost deposits.',
    notes: 'Per-unit estimates in copper from observed listings. Vendor sales are immediate. Only vendorObserved prices were read in the player\'s own game. Rows with vendor_price_unconfirmed use a catalog or web price that can be far wrong, or the vendor may not buy the item: never recommend one before the player checks its sell price in game. Cross-house rows passed every check in flipRules. rejected lists the largest gaps that did not, with a code.'}
}

// Forever's three legacy trees (DungeonsForeverClass TREE_NAME). The addon has no English locale for them,
// so the helper's name catalog usually has no entry; English answers fall back to these.
const LEGACY_TREES = {'专业': 'Professions', '冒险': 'Adventure', '充裕': 'Abundance'}

function talents(live, snapshot, args, now, db) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const job = c?.sections?.player?.data?.class ?? snapshot?.characters?.find(x => x.id === id)?.job
  const sec = c?.sections?.talents
  const leg = c?.sections?.legacy
  const legacy = leg ? {status: 'known', ...sectionMeta(leg, now), availablePoints: leg.data.available ?? null,
    totalPoints: leg.data.total ?? null, earnedPoints: leg.data.earned ?? null, spentPoints: leg.data.spent ?? null,
    maxPoints: leg.data.max ?? null,
    trees: (leg.data.trees || []).map(t => {
      const nodes = t.nodes ?? []
      const rows = [...new Set(nodes.map(n => n.y))].sort((a, b) => a - b)
      const cols = [...new Set(nodes.map(n => n.x))].sort((a, b) => a - b)
      const english = !zh(args) && (byKey(db?.names?.legacyTrees, t.name) || LEGACY_TREES[t.name])
      return {tree: english || t.name, ...(english && english !== t.name ? {treeZh: t.name} : {}), spent: t.spent ?? null, nodes: nodes.map(n => ({id: n.id, name: (zh(args) ? n.name : spellName(db, n.spell, n.name)) ?? null, rank: n.rank, maxRank: n.max ?? null,
        row: rows.indexOf(n.y) + 1, column: cols.indexOf(n.x) + 1, 
        // The game reports the points still missing, not the total the node asks for.
        ...(n.needSpent ? {needsPointsInTree: (t.spent ?? 0) + n.needSpent, pointsStillNeeded: n.needSpent} : {}),
        effect: n.desc ?? null}))}
    })} : missing(c, 'legacy', 'No legacy tree received yet.')
  legacy.challenges = legacyChallengeProgress(c, zh(args) ? 'zh' : 'en', job)
  legacy.rewardTrack = rewardTrack(c, inventoryNames(snapshot, snapshot?.characters?.find(x => x.id === id), c, db, zh(args) ? 'zh' : 'en').name)
  const pet = withPetRoster(petTalents(c, args, now, db), c, zh(args) ? null : db)
  if (!sec) return {character: id, ...missing(c, 'talents', 'No talents received yet.'), legacy, ...(pet ? {pet} : {})}
  const d = sec.data
  // Combined trait trees have no tree boundaries we can trust: sort talents into their class tree by name
  // (DungeonsForeverClass data, uploaded with the snapshot).
  const known = snapshot?.talentTrees?.[job]
  const talentName = x => zh(args) ? x.name : spellName(db, x.spell ?? byKey(db?.names?.classTalents?.[job], x.name), x.name)
  const treeName = (t, i) => {
    if (zh(args)) return t.name ?? CLASS_TREES[job]?.[i]?.[0] ?? null
    const knownTree = known?.find(k => k.name === t.name)?.nameEn
    const defaultTree = CLASS_TREES[job]?.[i]
    return english(t.name, knownTree, (t.name == null || defaultTree?.[0] === t.name) ? defaultTree?.[1] : null) ?? t.name ?? null
  }
  const regroup = g => {
    if (!known) return g
    const all = g.trees.flatMap(t => t.talents)
    const trees = known.map(k => ({name: zh(args) ? k.name : k.nameEn, points: 0, talents: []}))
    const unmatched = []
    for (const x of all) {
      const i = known.findIndex(k => k.nodes[x.name])
      if (i < 0) { unmatched.push(x); continue }
      const [row, col] = known[i].nodes[x.name]
      trees[i].points += x.rank
      trees[i].talents.push({...x, tier: row, col})
    }
    if (unmatched.length > all.length / 2) return g
    for (const t of trees) t.talents.sort((a, b) => a.tier - b.tier || a.col - b.col)
    return {...g, trees, ...(unmatched.length ? {unmatched: unmatched.map(x => ({talent: talentName(x), rank: x.rank}))} : {})}
  }
  // Before 0.4.66 the addon read only the active group and always called it group 1.
  const numbered = d.source !== 'C_ClassTalents' || d.specGroups !== undefined
  const unspent = new Map(d.unspentGroups ?? [])
  const groups = (d.groups || []).map(regroup).map(g => ({group: numbered ? g.group : null, active: g.group === d.active,
    ...(unspent.has(g.group) ? {unspentPoints: unspent.get(g.group)} : {}), ...(g.unmatched ? {unmatched: g.unmatched} : {}),
    build: g.trees.map(t => t.points).join('/'),
    trees: g.trees.map((t, i) => ({tree: treeName(t, i), points: t.points,
      talents: t.talents.map(x => ({talent: talentName(x), rank: x.rank, maxRank: x.max, row: x.tier, column: x.col}))}))}))
  return {character: id, ...sectionMeta(sec, now), unspentPoints: d.unspent ?? null, activeGroup: numbered ? d.active : null, groups,
    ...(!numbered ? {otherSpec: {...unread(panelNeeds(c, 'talents')), note: 'Only the active talents were read. Whether a second spec exists is not known.'}}
      : d.specGroups === 1 ? {otherSpec: {status: 'none', note: 'The game reports one talent group: dual spec is not unlocked.'}}
      : d.unreadGroups?.length ? {otherSpec: {status: 'unknown', group: d.unreadGroups[0], why: 'A second talent group exists, but the game did not give its talents. Switch to it once in game.' + steps('other_spec')}} : {}),
    legacy, ...(pet ? {pet} : {})}
}

// Hunter pet talents from the pet section; a dismissed pet answers from its last summoned capture.
function petTalents(c, args, now, db) {
  const sec = c?.sections?.pet
  if (!sec) return c?.unavailable?.pet ? missing(c, 'pet') : null
  const seen = sec.data?.present === false ? sec.data.lastSeen : null
  const t = (seen ?? sec.data)?.talents
  if (Array.isArray(sec.data?.demons) && (!t || typeof t !== 'object')) {
    const spell = row => ({...row, name: zh(args) ? row.name ?? null : spellName(db, row.spell, row.name) ?? null})
    return {status: 'no_pet_talents', reason: 'Warlock demons have no talents. demons lists each demon\'s spells and ranks as last read while it was summoned.',
      demons: sec.data.demons.map(row => ({...row, abilities: (row.abilities ?? []).map(spell), seenAt: iso(row.seenAt), ageSeconds: age(row.seenAt, now)}))}
  }
  if (!t || typeof t !== 'object') return {status: 'unknown', reason: 'No pet talents received yet (needs ForeverLink 0.4.7 with the pet summoned).' + steps('pet')}
  const stamp = seen ? {fromLastSeen: true, seenAt: iso(seen.seenAt), ageSeconds: age(seen.seenAt, now)} : sectionMeta(sec, now)
  if (!Array.isArray(t.talents)) return {status: t.status ?? 'unknown', reason: t.reason ?? null, unspentPoints: t.unspent ?? null, ...stamp}
  return {source: t.source ?? null, unspentPoints: t.unspent ?? null, ...stamp,
    talents: t.talents.map(x => ({talent: (zh(args) ? x.name : spellName(db, x.spell, x.name)) ?? null,
      ...(x.tree ? {tree: x.tree} : {}), rank: x.rank, maxRank: x.max, row: x.tier, column: x.col}))}
}

function reputation(live, snapshot, args, now, db) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const sec = c?.sections?.rep
  if (!sec) return {character: id, ...missing(c, 'rep', 'No reputation received yet.')}
  const term = String(args.faction || '').trim().toLowerCase()
  const rows = sec.data.factions || []
  const groupIds = new Map(rows.filter(f => f.groupID != null).map(f => [f.group, f.groupID]))
  const groupName = name => zh(args) ? name : factionName(snapshot, db, groupIds.get(name), name)
  const {flags} = sec.data
  const marked = (kind, f) => flags?.[kind]?.includes(f.id) ? {[kind]: true} : {}
  const closed = new Set(sec.data.collapsed ?? [])
  const factions = rows.flatMap(f => {
    const faction = zh(args) ? f.name : factionName(snapshot, db, f.id, f.name)
    if (term && !(zh(args) ? [f.name] : [f.name, faction, f.id]).some(n => String(n).toLowerCase().includes(term))) return []
    const span = f.max != null && f.min != null ? f.max - f.min : null
    const vendors = reputationVendors(f, faction, snapshot, db, zh(args))
    return [{faction, ...(f.group ? {group: groupName(f.group)} : {}),
      ...(vendors.length ? {vendors} : {}),
      standing: (zh(args) ? undefined : englishStanding(f.standing)) ?? f.label ?? f.standing,
      progress: span ? {have: f.value - f.min, need: span, toNext: f.max - f.value} : null,
      ...marked('atWar', f), ...marked('inactive', f), ...marked('accountWide', f), ...(flags && flags.watched === f.id ? {watched: true} : {})}]
  })
  return {character: id, ...sectionMeta(sec, now), factions,
    ...(flags ? {} : {marks: {fields: 'at war, inactive, account-wide, watched', ...unread(panelNeeds(c, 'rep'))}}),
    ...(sec.data.collapsed?.length ? {collapsedGroups: sec.data.collapsed.map(groupName), note: rows.some(f => closed.has(f.group))
      ? 'These groups are collapsed in the reputation panel. Their factions listed here were seen before and read again; another one can be missing until the group is expanded in game.' + steps('expand:reputation')
      : 'Factions inside these groups are hidden because the group is collapsed in the reputation panel; expand it in game to include them.' + steps('expand:reputation')} : {})}
}

export function inventoryCapture(snapshot, snapChar, liveChar, kind, now, confirmedAt) {
  const section = liveChar?.sections?.[kind]
  const sec = kind === 'bank' && !readableBank(section) ? null : section
  const saved = kind === 'bank' ? savedBank(snapChar) : snapChar?.[kind]
  const savedAt = !saved ? null : kind === 'bank' ? savedBankAt(snapshot, snapChar)
    : snapshot?.savedUTC?.[snapChar.id.split('-')[0] + '-BagBrother'] ?? null
  const eventTime = iso(sec?.eventTime)
  // mergeSavedBank dates unchanged saves at the original read. Complete captures win over truncated saves.
  const partial = kind === 'bank' && partialBank(saved)
  const useLive = Array.isArray(sec?.data?.items) &&
    (kind === 'bags' || !saved || partial || compareInstants(eventTime, savedAt) >= 0)
  if (!useLive && !saved) return null
  const savedRows = useLive ? [] : Object.values(saved).flat()
  const rows = useLive ? sec.data.items : savedRows.map(row => [row.id, row.count])
  const counts = new Map()
  for (const row of rows) {
    if (!Array.isArray(row)) continue
    const [id, count] = row
    if (Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(count) && count > 0) {
      counts.set(id, (counts.get(id) ?? 0) + count)
    }
  }
  const gearMeta = sec ? {src: (sec.source || 'ForeverLink') + '/' + kind, as_of: eventTime} : null
  const meta = useLive
    ? {...sectionMeta(sec, now), ...gearMeta}
    : {source: 'savedvariables:BagBrother', savedAt, src: 'SavedVariables:BagBrother/' + kind, as_of: savedAt}
  const freshness = useLive ? sectionFreshness(liveChar, kind, confirmedAt) : {}
  const observedGear = sec?.data?.gear
  // readableBank accepts an empty item list only with the addon's free-slot evidence.
  const verifiedEmpty = kind === 'bank' && useLive && !rows.length
  return {counts, meta, freshness, gearMeta, partial: !useLive && partial, verifiedEmpty,
    gear: useLive || !observedGear?.length ? observedGear : matchingGear(observedGear, savedRows)}
}

// BagBrother can save a newer file without opening the bank. Keep details for matching variants
// at their own capture time, and leave unmatched variants with the saved inventory count only.
function matchingGear(gear, saved) {
  const counts = (rows, variant) => {
    const totals = new Map()
    for (const row of rows) {
      const [key, count] = variant(row)
      if (Number.isSafeInteger(count) && count > 0) totals.set(key, (totals.get(key) ?? 0) + count)
    }
    return totals
  }
  const key = (id, suffix) => id + ':' + (suffix ?? 0)
  const old = counts(gear, ([id, count, detail]) => [key(id, detail.suffixID), count])
  const current = counts(saved, row => [key(row.id, row.suffixID), row.count])
  return gear.filter(([id, , detail]) => {
    const variant = key(id, detail.suffixID)
    return old.get(variant) === current.get(variant)
  })
}

export const inventoryStamp = capture => ({src: capture?.meta.src ?? null, as_of: capture?.meta.as_of ?? null,
  ...(capture?.partial ? {status: 'partial'} : {}),
  ...(capture?.verifiedEmpty ? {verifiedEmpty: true} : {}),
  ...(capture?.meta.unresolvedAttachments ? {unresolvedAttachments: capture.meta.unresolvedAttachments} : {}),
  ...capture?.freshness})

// Mailbox stock from the last inbox read. daysLeft counts down from that read; COD letters are kept apart
// because their items are not the player's until paid.
export const MAIL_UNREAD = 'The mailbox has not been read yet, or not in the last 30 days. Open the mailbox once in game.' + steps('mailbox')
export function mailboxCapture(liveChar, now) {
  const sec = liveChar?.sections?.mail
  if (!Array.isArray(sec?.data?.mails)) return null
  const elapsed = Math.max(0, (now - sec.eventTime) / 86400) || 0
  // Every letter read then has expired since. That does not make the mailbox empty now.
  if (elapsed > 30) return null
  const counts = new Map(), items = new Map()
  let money = 0, uncertain = false
  for (const m of sec.data.mails) {
    if (!m || typeof m !== 'object') continue
    if (Number.isFinite(m.days) && m.days <= elapsed) continue
    uncertain ||= !Number.isFinite(m.days)
    const daysLeft = Number.isFinite(m.days) ? Math.max(0, Math.round((m.days - elapsed) * 10) / 10) : null
    if (Number.isSafeInteger(m.money) && m.money > 0) money += m.money
    for (const row of Array.isArray(m.items) ? m.items : []) {
      const [id, count] = Array.isArray(row) ? row : []
      if (!(Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(count) && count > 0)) continue
      if (!(m.cod > 0)) counts.set(id, (counts.get(id) ?? 0) + count)
      const it = items.get(id) ?? {count: 0, daysLeft: null, kinds: new Set(), cod: 0}
      it.count += count
      it.kinds.add(m.kind)
      if (m.cod > 0) it.cod += count
      if (daysLeft !== null && (it.daysLeft === null || daysLeft < it.daysLeft)) it.daysLeft = daysLeft
      items.set(id, it)
    }
  }
  const {shown, total, unresolved} = sec.data
  const notRead = Number.isSafeInteger(total) && Number.isSafeInteger(shown) && total > shown ? total - shown : 0
  const notListed = Number.isSafeInteger(shown) ? Math.max(0, shown - sec.data.mails.length) : 0
  const meta = {...sectionMeta(sec, now), src: (sec.source || 'ForeverLink') + '/mail', as_of: iso(sec.eventTime)}
  if (Number.isSafeInteger(unresolved) && unresolved > 0) {
    meta.unresolvedAttachments = unresolved
    uncertain = true
  }
  return {counts, items, money, notRead, notListed, uncertain: uncertain || notRead > 0, meta}
}

// Recipes that only work at one spot in the world. Left out of plans and of self-crafted
// intermediates unless asked for, so a plan never quietly depends on travelling there.
const LOCATION_BOUND = [
  {ids: [14891], names: ['Smelt Dark Iron', '熔炼黑铁'], zh: '黑石深渊的黑铁熔炉', en: 'the Black Forge in Blackrock Depths'},
]
const boundPlace = (x, ...namers) => LOCATION_BOUND.find(b => b.ids.includes(x.id ?? x.spell) ||
  b.names.includes(x.name) || namers.some(name => b.names.includes(name(x))))

// Every hourly price and first sale carries these. They ask for a second look and do not make a craft unprofitable.
const ordinaryWarnings = new Set(['stale_price', 'stale_depth', 'sell_through_unknown', 'sell_through_low', 'insufficient_at_lowest', 'unknown_depth'])
const RANKS = {
  turnover: p => p.profitPerDayCopper == null ? null : p.profitPerDayCopper * (p.orderWeight ?? 1),
  profit: p => p.copper?.bestProfitBuyingAll,
  own_mats: p => (p.canCraftNow > 0 ? 1e12 : 0) + (p.copper?.profitVsSellingReagents ?? -1e12),
  vendor: p => p.copper?.vendorProfitBuyingAll,
  neutral: p => p.copper?.neutralProfitBuyingAll,
}

// Only local evidence can put a plan in the first turnover group.
function rankPlans(plans, rank) {
  const score = p => RANKS[rank](p) ?? -Infinity
  const recommends = p => !p.warnings.length && score(p) > 0
  const tier = p => rank !== 'turnover' || !p.copper || p.atRecentPrice?.profitPerUnitCopper <= 0 ? 0
    : p.profitPerDayCopper > 0 && p.salesBasis !== 'region_reference' ? 2
    : p.profitPerDayCopper == null && p.profitPerUnitCopper > 0 ? 1 : 0
  const secondary = p => (rank === 'turnover' ? p.profitPerUnitCopper : null) ?? -Infinity
  return plans.sort((a, b) => Number(recommends(b)) - Number(recommends(a)) || tier(b) - tier(a) || score(b) - score(a) ||
    secondary(b) - secondary(a))
}

const vendorMargin = (net, cost, station = 0) =>
  net == null || cost == null || station == null ? null : net - cost - station

// One quantity and quote per comparison. The cash cart already deducted stock.
function applyQuote(plan, unit, rates) {
  if (unit.reagentCostCopper == null && plan.reagentCostCopper != null) return plan
  Object.assign(plan, unit)
  const totals = plan.copper
  if (!totals || !plan.product || !plan.reagentsComplete) return plan
  const item = plan.product.item, qty = plan.quantity * (plan.product.expectedPerCraft ?? plan.product.perCraft)
  const value = h => rates[h]?.[item]?.recipes?.[plan.recipeId]
  const faction = value('faction'), neutral = value('neutral')
  const total = plan.reagentCostCopper = totals.allReagentsCost = unit.reagentCostCopper
  totals.buyMissingReagents = plan.missingReagentCostCopper = plan.shoppingList.totalCopper
  if (unit.profitPerUnitCopper == null && total != null && plan.product.vendorSellEach == null) {
    totals.basis = 'before_unknown_deposit'
    plan.verdict = 'verify_prices'
    return plan
  }
  const profit = q => q?.profitPerUnitCopper == null ? null : Math.round(q.profitPerUnitCopper * qty)
  const proceeds = q => profit(q) == null ? null : Math.round((q.unitCostCopper + q.profitPerUnitCopper) * qty)
  totals.sellProductsNet = proceeds(faction)
  totals.profitIfBuyingAllReagents = profit(faction)
  if (neutral || plan.product.neutralAuction) {
    totals.neutralProductsNet = proceeds(neutral)
    totals.neutralProfitBuyingAll = profit(neutral)
  }
  totals.vendorProfitBuyingAll = vendorMargin(totals.vendorProductsNet, total, plan.stationCostCopper)
  const vendor = totals.vendorProfitBuyingAll != null && totals.vendorProfitBuyingAll > (profit(faction) ?? -Infinity)
  totals.bestOutlet = vendor ? 'vendor' : profit(faction) != null ? 'auction' : null
  totals.bestProfitBuyingAll = vendor ? totals.vendorProfitBuyingAll : profit(faction)
  const best = vendor ? totals.vendorProductsNet : totals.sellProductsNet
  totals.profitVsSellingReagents = best == null || totals.sellReagentsInsteadNet == null ? null : best - totals.sellReagentsInsteadNet
  if (unit.profitPerUnitCopper == null || unit.profitPerUnitCopper <= 0 || unit.atRecentPrice?.profitPerUnitCopper <= 0)
    plan.verdict = 'verify_prices'
  if (plan.houseChoice && neutral?.profitPerUnitCopper != null)
    plan.houseChoice = houseChoice(plan, neutral.profitPerUnitCopper, rates.neutral[item])
  if (!unit.atRecentPrice) delete plan.atRecentPrice
  return plan
}

// Apply the economic record on every route. Only a market ranking replaces observed rates.
export function withPlanRates(plans, rates = {}, house = 'faction', market = true) {
  if (market && rates.refresh) plans = rates.refresh(plans)
  return plans.map(plan => {
    const rate = rates[house]?.[plan.product?.item]
    const unit = rate?.recipes?.[plan.recipeId]
    if (unit && plan.salesBasis !== 'vendor_sale') {
      plan = applyQuote({...plan, copper: plan.copper && {...plan.copper}}, unit, rates)
      if (!market && plan.copper) plan.profitPerDayCopper = planPerDay(plan, plan.salesPerDay)
      if (plan.dailyLimit && unit.profitPerUnitCopper != null) plan.dailyLimit = {...plan.dailyLimit, profitPerUnitCopper: Math.min(plan.dailyLimit.profitPerUnitCopper, unit.profitPerUnitCopper)}
    }
    if (!market || !plan.copper || plan.salesBasis === 'vendor_sale' || rate?.salesPerDay == null) return plan
    const {ownSoldPerDay, marketUnitsDroppedPerDay, sharePercent, shareBasis, ...rest} = plan
    return {...rest, salesPerDay: rate.salesPerDay, salesBasis: rate.salesBasis, pace: rate.pace, orderWeight: rate.orderWeight, profitPerDayCopper: planPerDay(plan, rate.salesPerDay),
      ...(rate.sharePercent != null ? {sharePercent: rate.sharePercent, shareBasis: rate.shareBasis} : {}),
      ...(rate.dropsPerDay != null ? {marketUnitsDroppedPerDay: rate.dropsPerDay} : {})}
  })
}
export const rankPlanPage = (plans, rank) => rankPlans([...plans], rank)

const exactName = (term, ...names) => names.some(name => typeof name === 'string' && name.trim().toLowerCase() === term)

function compactCraftCost({x, r, recipe, zh, qty, limit, makes, onlyAt, mats, incomplete, bags, bank, mail, all, missing, excludedRecipes,
  orders, stock, discount, shopping, book, facts}) {
  const capacity = count => incomplete ? null : Math.min(limit?.max ?? Infinity, ...mats.map(([id, n]) => Math.floor(count(id) / n)))
  const priceSources = new Map()
  const observe = (src, as_of) => priceSources.set(src + ':' + as_of, {src, as_of})
  const observeVendor = item => {
    const paid = facts[item].buyStamp
    observe(paid?.src ?? 'DungeonsForeverProf vendor catalog (unverified for Forever)', paid?.as_of ?? null)
    if (discount && !paid) observe(discount.src, discount.as_of)
  }
  const flags = new Set()
  const newerPrices = new Map()
  const observePrice = (item, price, count) => {
    if (price.newerPrice) newerPrices.set(item, {item, ...price.newerPrice})
    observe(price.source, price.seen ?? price.day ?? null)
    if (price.depthAsOf) observe(fullSource, price.depthAsOf)
    for (const {code} of warnings(item, price, count, false)) flags.add(code)
    if (price.stale) flags.add('stale_price')
  }
  for (const {item, auction, need, unitCost} of [...all.raw, ...missing.raw]) {
    if (auction) observePrice(item, auction, need)
    else if (unitCost.source === 'vendor') observeVendor(item)
  }
  for (const {item, source, quantity} of shopping.shoppingList.items) {
    if (source === 'vendor') observeVendor(item)
    else observePrice(item, book[item], quantity)
  }
  const observeRecipes = order => {
    if (!order?.parts) return
    observe(order.recipeSource, order.recipeAsOf)
    order.parts.forEach(observeRecipes)
  }
  orders.forEach(observeRecipes)
  const bagsOnly = bags ? capacity(id => bags.counts.get(id) ?? 0) : null
  const observed = bags || bank || mail ? capacity(id => stock(id).total) : null
  const fullCost = incomplete ? null : all.total
  const missingCost = incomplete ? null : missing.total
  if (limit && qty > limit.max) flags.add(limit.max ? 'cooldown_limits_quantity' : 'on_cooldown')
  const missingDepth = flags.has('unknown_depth') || !incomplete && mats.some(([item, n], index) =>
    n * qty > 1 && book[item]?.kind === 'lowest' && (book[item].estimate || (!orders[index] && !book[item].depth?.length)))
  if (incomplete) flags.add('unreadable_reagent_quantity')
  if (excludedRecipes.size) flags.add('intermediate_recipe_changed')
  if (missingCost === null || fullCost === null || shopping.shoppingList.totalCopper === null) flags.add('cost_unknown')
  if (shopping.shoppingList.comparisonLimitReached) flags.add('craft_comparison_limit')
  if (!bags || !bank || !mail || mail.uncertain) flags.add('stock_incomplete')
  const estimated = [...all.raw, ...missing.raw].some(row => row.auction?.estimate) ||
    shopping.shoppingList.items.some(row => row.source !== 'vendor' && book[row.item]?.estimate)
  const note = (zh ? '取出银行和邮件中的材料。' : 'Collect bank and mail stock.') +
    (flags.has('unknown_depth') ? (zh ? '各档数量未知，请先核对再试做一次。' :
      ' Quantities at each price are unknown. Verify prices before trying one craft.') + steps('auction_scan:faction') : '') +
    (flags.has('stale_price') ? ' Refresh stale auction prices.' + steps('auction_scan:faction') : '') +
    (estimated ? ' Costs from a quick scan assume every unit is listed at the lowest price, so expect to pay more.' : '') +
    (flags.has('stock_incomplete') ? ' Stock may be incomplete.' + steps(!bank && 'bank', (!mail || mail.uncertain) && 'mailbox', !bags && 'reload') : '')
  return {status: flags.size ? 'partial' : 'known', recipe, recipeId: x.id ?? x.spell ?? null, quantity: qty,
    src: r.source, as_of: iso(r.eventTime), product: {item: x.item, total: makes == null ? null : makes * qty},
    ...(limit ? {cooldown: limit.shown} : {}),
    reagentsComplete: !incomplete, canCraftFromBags: bagsOnly, canCraftFromObservedStock: observed,
    reagentCostCopper: fullCost, missingReagentCostCopper: missingCost,
    ...(missingDepth ? {missingDepth: true} : {}),
    stock: {bags: inventoryStamp(bags), bank: inventoryStamp(bank), mail: inventoryStamp(mail)},
    priceSources: [...priceSources.values()], ...(newerPrices.size ? {newerPrices: [...newerPrices.values()]} : {}), warnings: [...flags], note,
    ...(excludedRecipes.size ? {excludedRecipes:[...excludedRecipes]} : {}),
    ...shopping,
    ...(onlyAt ? {onlyAt} : {})}
}

// Choose the same first-page scope before loading public quotes.
export const craftReportRequested = args => !args.recipe && args.item == null &&
  args.focus !== 'cost' && !['own_mats', 'vendor'].includes(args.sort) && !(args.offset > 0)

// Reconcile saved and current professions before resolving any intermediate.
function learnedCraftSets(c, saved) {
  const skills = c?.sections?.skills?.data?.skills ?? []
  const roster = skills.some(s => s.kind === 'profession')
  const sets = {}
  for (const [prof, r] of Object.entries(recipeSets(c, saved))) {
    const skill = skills.find(s => s.skillLine && r.data.skillLine
      ? s.skillLine === r.data.skillLine : canonProf(s.name, s.skillLine) === prof)
    const current = written(c?.sections?.skills) > 0 && written(c.sections.skills) >= written(r)
    if (current && ((roster && !skill) || skill?.rank === 0)) continue
    if (r.data.count === 0 || (!(current && skill) && r.data.rank === 0)) continue
    const recipes = (r.data.recipes ?? []).filter(x => x.learned !== false && x.known !== false)
    sets[prof] = {...r, data: {...r.data, recipes}}
  }
  return sets
}

// Only callers holding a registered per-account record may contribute stock.
// Project the two storage sections here, never pass a sibling character to MCP.
export function archiveStock(id, snapshot, live, identity) {
  const saved = snapshot?.characters?.[0]
  if (!id || (snapshot && (saved?.id !== id || snapshot.characters.length !== 1)) ||
      (live && live.currentCharacter !== id) || identityWarning(identity)) return null
  const {bags, bank} = live?.characters?.[id]?.sections ?? {}
  return {id, job: canonicalClass(live?.characters?.[id]?.sections?.player?.data?.class ?? saved?.job), region: snapshot?.region ?? live?.region, bags, bank, saved: saved && {
    id, bags: saved.bags, bank: saved.bank, context: {bindings: saved.context?.bindings}},
    savedUTC: snapshot?.savedUTC, bankSavedAt: snapshot?.bankSavedAt}
}

// The first part of an ID is the game folder, the second the name. A moved folder gives one character a second ID.
const maybeSame = (a, b) => baseId(a.id) !== baseId(b.id) && a.id.split('-')[1] !== undefined && a.id.split('-')[1] === b.id.split('-')[1] &&
  (!a.job || !b.job || a.job === b.job)
const stockReadAt = row => Math.max(row.bags?.eventTime ?? 0, row.bank?.eventTime ?? 0, ...Object.values(row.savedUTC ?? {}).map(at => Date.parse(at) / 1000 || 0))

function levelingInventory(id, bags, bank, altStock, region, facts, now, job) {
  const alts = new Map(), seen = new Set([id])
  let oldest, incomplete = !bags || !bank || bank.partial
  const counted = [{id, job: canonicalClass(job)}]
  for (const row of [...altStock ?? []].filter(Boolean).sort((a, b) => stockReadAt(b) - stockReadAt(a))) {
    if (seen.has(row.id) || (row.region && row.region.toUpperCase() !== region)) continue
    if (counted.some(other => maybeSame(row, other))) {
      incomplete = true
      continue
    }
    counted.push(row)
    seen.add(row.id)
    const snapshot = {characters: [row.saved], savedUTC: row.savedUTC}
    if (row.bankSavedAt !== undefined) snapshot.bankSavedAt = row.bankSavedAt
    for (const kind of ['bags', 'bank']) {
      const capture = inventoryCapture(snapshot, row.saved, {sections: row}, kind, now)
      if (!capture || capture.partial || !capture.meta.as_of) incomplete = true
      if (!capture) continue
      const at = capture.meta.as_of
      if (at && (!oldest || at < oldest)) oldest = at
      for (const [item, count] of capture.counts) {
        if (canTrade(facts[item]) === false) continue
        const bound = row.saved?.context?.bindings?.[item]?.[kind]?.bound ?? 0
        alts.set(item, (alts.get(item) ?? 0) + Math.max(0, count - Math.max(0, bound)))
      }
    }
  }
  return {stockIncomplete: !!incomplete, inventory: {bags: inventoryStamp(bags), bank: inventoryStamp(bank),
    altCount: seen.size - 1, oldestAltCapture: oldest ?? null,
    note: 'Last observed bags and bank only. Verify transfers and binding before buying.'},
    stock: item => {
      const b = bags?.counts.get(item) ?? 0, k = bank?.counts.get(item) ?? 0
      return {bags: b, bank: k, total: b + k + (alts.get(item) ?? 0)}
    }}
}

// Without a recipe nothing was compared, so zero would read as a result.
export function craftCounts(plans) {
  const priced = plans.filter(p => p.copper)
  return {recipes: plans.length, priced: priced.length, ...(plans.length ? {
      profitableBuyingAll: priced.filter(p => p.warnings.every(w => ordinaryWarnings.has(w.code)) && Math.max(p.copper.bestProfitBuyingAll, p.copper.neutralProfitBuyingAll ?? -Infinity) > 0).length,
      vendorFlips: priced.filter(p => !p.warnings.length && p.product.vendorObserved && p.copper.vendorProfitBuyingAll > 0).length} : {profitableBuyingAll: null, vendorFlips: null})}
}

function craftPlan(live, snapshot, args, now, db, reference, news, context) {
  const [id, c] = pickCharacter(live, args, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  const compact = args.focus === 'cost'
  const feed = feedStatus(live, c, now)
  const qty = args.quantity > 0 ? Math.max(1, Math.floor(args.quantity)) : 1
  const bags = inventoryCapture(snapshot, snapChar, c, 'bags', now, feed.confirmedAt)
  const bank = inventoryCapture(snapshot, snapChar, c, 'bank', now)
  const mail = mailboxCapture(c, now)
  const stockKnown = Boolean(bags || bank || mail)
  const stockSources = [bags?.meta, bank?.meta, mail?.meta].filter(Boolean)
  const stockStamp = {src: stockSources.map(meta => meta.src).join(' + ') || 'owner inventory',
    as_of: stockSources.map(meta => meta.as_of).sort((a, b) => compareInstants(b, a))[0] ?? null}
  const stock = item => {
    const inBags = bags ? bags.counts.get(item) ?? 0 : null
    const inBank = bank ? bank.counts.get(item) ?? 0 : null
    const inMail = mail?.counts.get(item) ?? 0
    return {bags: inBags, bank: inBank, ...(inMail ? {mail: inMail} : {}),
      total: stockKnown ? (inBags ?? 0) + (inBank ?? 0) + inMail : null}
  }
  const yieldOf = x => x.min > 0 ? ((x.min + (x.max ?? x.min)) / 2) : null
  // Exact lookups remain authoritative even for a former profession. An
  // artificial miss here would trigger the external recipe resolver.
  const leveling = levelingRequest('craft_plan', args)
  const learned = learnedCraftSets(c, snapChar)
  const sets = leveling || (!args.recipe && args.item == null) ? learned : recipeSets(c, snapChar)
  const captured = Object.values(sets).flatMap(p => p.data.recipes || [])
  const wanted = captured.flatMap(r => [r.item, ...(r.mats || []).map(m => m[0])])
  for (const x of captured) {
    const s = stationOf(x, zh(args))
    if (s?.item) wanted.push(s.item, ...s.mats.map(([item]) => item))
  }
  const filter = (args.recipe || '').toLowerCase(), filterKey = itemNameKey(filter)
  const term = compact ? String(args.item).trim().toLowerCase() : args.item
  const itemFilter = typeof term === 'string' && /^\d+$/.test(term) ? Number(term) : term
  const rank = RANKS[args.sort] ? args.sort : 'turnover'
  const profTerm = profOf(c, String(args.profession || '').trim()).toLowerCase()
  const recommend = craftReportRequested(args)
  const scans = leveling ? null : {books: {}, scanAt: {}}
  const quoteItems = [...wanted]
  if (!leveling) for (const capture of [bags, bank, mail]) if (capture) quoteItems.push(...capture.counts.keys())
  const book = priceBook(c, snapshot, snapChar, now, 'faction', quoteItems, scans)
  const nbook = leveling ? null : priceBook(c, snapshot, snapChar, now, 'neutral', quoteItems, scans)
  const facts = vendorFacts(c, snapChar, snapshot)
  const names = itemNames(c, snapChar, args, null, {...snapshot?.auctionItems?.itemNames, ...(zh(args) ? snapshot?.auctionItems?.itemNamesZh : {})})
  const itemName = item => zh(args) ? names[item] : englishItem(db, item, names[item], snapshot?.auctionItems?.itemNamesZh?.[item])
  const rname = recipeNamer(snapChar, args, db)
  const chineseRecipe = recipeNamer(snapChar, {lang: 'zh'}, db)
  const {englishRecipe, englishName, region, outdated, recipeNames, spellNames} =
    recipeReview(captured,
      {snapshot, live, owner:id, db, news}, now)
  const exactProduct = x => typeof itemFilter === 'number' ? x.item === itemFilter : exactName(itemFilter,
    snapshot?.auctionItems?.itemNames?.[x.item], snapshot?.auctionItems?.itemNamesZh?.[x.item],
    snapChar?.savedRecipes?.itemNames?.[x.item], snapChar?.savedRecipes?.itemNamesZh?.[x.item],
    db?.items?.[x.item]?.n, db?.items?.[x.item]?.zn, db?.names?.items?.[x.item], itemName(x.item),
    x.name, englishRecipe(x), chineseRecipe(x))
  const own = leveling ? null : ownAuctionData(live, id, c, snapshot, snapChar, now)
  const byHouse = own?.byHouse
  // The plan and one recipe must read the same price history.
  const publicHouses = newestQuotes({books: {}, scanAt: {}}, context?.auctionMarkets ?? [], now * 1000).byHouse
  const priceOf = p => p ? {...p} : null
  // Intermediates the character can make (bars, powders, tubes...): every known recipe by product.
  const allMakers = {}
  const withBound = !!args.includeLocationBound
  const timers = professionCooldowns(c, now, args, db, rname, itemName)
  const limitOf = (x, prof) => craftLimit(x, timers.recipe(x, prof), now)
  for (const [prof, r] of Object.entries(learned)) for (const x of r.data.recipes || []) {
    const bound = boundPlace(x, chineseRecipe, englishRecipe)
    if (!withBound && bound) continue
    const mats = (x.mats || []).filter(m => Array.isArray(m) && m[0] > 0 && m[1] > 0)
    const makes = yieldOf(x)
    if (x.item && makes && mats.length && mats.length === (x.mats || []).length) {
      (allMakers[x.item] ||= []).push({x, mats, makes, r, onlyAt: bound?.[zh(args) ? 'zh' : 'en'], station: stationOf(x, zh(args)), limit: limitOf(x, prof),
        complete: Number.isSafeInteger(x.min) && mats.every(m => reagentQuantity(m) !== null)})
    }
  }
  const makers = {...allMakers}
  for (const item of outdated.keys()) delete makers[item]
  if (leveling) {
    const term = profOf(c, args.profession.trim())
    const skills = c?.sections?.skills?.data?.skills ?? []
    const prof = [...Object.keys(sets), ...skills.map(row => canonProf(row.name, row.skillLine))].find(name =>
      name?.toLowerCase() === term.toLowerCase()) ?? knownProf(term, db) ?? term
    const roster = Object.hasOwn(sets, prof) ? sets[prof] : null
    const skill = armoryRanks(context?.armory, c).find(row => row.prof === prof) ?? skillRank(c, prof, roster)
    if (!roster && skills.some(row => row.kind === 'profession') &&
        !skills.some(row => canonProf(row.name, row.skillLine) === prof)) skill.rank = null
    const unlearned = roster ? null : unlearnedProfession(c, prof, recipeSets(c, snapChar)[prof] ?? windowRead(c, prof), args, db)
    return {character: id, feed, ...levelingPlan({args, prof, skill, roster, unlearned, limitOf, costBook, vendorPrice, unconfirmedVendor,
      unrecognized: !roster && skill.rank === null && !knownProf(prof, db),
      observed: roster?.source === 'savedvariables:DungeonsForeverProf' ? recipeSets(c)[prof] : null,
      lookup: context?.levelingLookup, catalog: context?.levelingRanges, professionZh: byKey(PROF_ZH, prof),
      skillLine: NO_RECIPE_WINDOW.has(prof) ? null : byKey(PROF_LINES, prof),
      window: prof === 'Mining' ? 'Smelting' : `the ${profName(prof, args, db)} window`,
      readStep: roster ? undefined : recipeStep(c, sets, args, db, name => profOf(c, name) === prof),
      stationOf: x => stationOf(x, zh(args)), review: {outdated}, ...levelingInventory(id, bags, bank, context?.altStock, region, facts, now, c?.sections?.player?.data?.class ?? snapChar?.job),
      book, publicPrices: context?.planPrices, facts, makers, itemName, recipeName: rname,
      recipeStamp: r => ({src: r.source, as_of: iso(r.eventTime)}), auctionCost, now})}
  }
  const matches = [], historical = new Map(), planStations = new Map()
  const planKey = (recipeId, item) => recipeId + ':' + item
  // Only a single trial may estimate its basket at unmeasured minima.
  const craftCost = (p, need) => qty === 1 && p?.missingDepth && !p.estimate && !p.stale ? p.copper * need : auctionCost(p, need)
  const chef = masterChef(c?.sections?.legacy)
  const discount = vendorDiscount(c) ? {src: (c.sections.legacy.source || 'ForeverLink') + '/legacy',
    as_of: iso(c.sections.legacy.eventTime)} : null
  // Sale prices use the credible low. Purchases walk the depth at or above p25.
  const output = p => p?.listCopper ? {...p, copper: p.listCopper} : p
  const prepare = (source, house, price) => {
    const view = {...source}
    for (const item of new Set(wanted)) {
      const quote = price(item, house)
      if (!quote) {
        if (source[item]?.kind === 'lowest' && (source[item].ageSeconds != null || source[item].missingDepth)) delete view[item]
        continue
      }
      const {hourly, left, removals, ...fields} = quote
      view[item] = source[item]?.seen === fields.seen ? {...source[item], ...fields} : fields
      if (fields.missingDepth && fields.day && scans.books[house][item]) view[item].newerPrice = {
        copper: fields.copper, house: fields.house, src: fields.source, as_of: fields.day,
        why: zh(args) ? '采用较新的最低价，各档数量未知。' : 'Using the newer minimum. Quantities at each price are unknown.'}
    }
    return view
  }
  // Do not lose a viable cart to a cheap listing too small for even one recipe.
  const minimum = new Map()
  for (const r of captured) for (const [id, n] of r.mats ?? []) if (n > 0)
    minimum.set(id, Math.min(minimum.get(id) ?? Infinity, n * qty))
  function priceRecipes(book, nbook, only) {
    const materials = {...book}
    for (const id of new Set(wanted)) materials[id] = materialPrice(book[id], nbook[id], minimum.get(id))
    const plans = [], costs = costBook(materials, facts)
    const vendorBuy = item => vendorPrice(facts[item], materials[item])
    const excludedRecipes = new Set()
    // Cost a requested quantity at each step, including whole intermediate crafts.
    const purchase = (item, need, depth = 0, path = new Set()) => {
      if (!need) return {total: 0}
      const ah = costs[item], vbuy = vendorBuy(item)
      const total = craftCost(ah, need)
      let best = total === null ? null : {item, need, total, source: 'auction'}
      if (vbuy && (!best || vbuy * need <= best.total)) best = {item, need, total: vbuy * need, source: 'vendor'}
      if (depth < 4 && !path.has(item)) {
        if (compact && outdated.has(item)) excludedRecipes.add(outdated.get(item))
        const next = new Set(path).add(item)
        for (const m of makers[item] || []) {
          const count = Math.ceil(need / m.makes)
          if (m.limit && (count > m.limit.max || path.has(m.limit.key))) continue
          const inner = m.limit ? new Set(next).add(m.limit.key) : next
          const parts = m.mats.map(([mid, n]) => purchase(mid, n * count, depth + 1, inner))
          if (parts.some(p => !p)) continue
          const sum = parts.reduce((s, p) => s + p.total, 0)
          if (!best || sum < best.total) best = {total: sum, source: 'craft', via: rname(m.x), parts, ...(m.station ? {station: m.station} : {}),
            perDay: Math.min(m.limit?.perDay ?? Infinity, ...parts.map(p => p.perDay ?? Infinity)),
            ...(compact ? {recipeSource: m.r.source, recipeAsOf: iso(m.r.eventTime)} : {})}
        }
      }
      return best
    }
    // Every object the product and its self-made materials need, each once: a batch pays for it no matter how much it makes.
    const stationsFor = (x, orders) => {
      const found = new Map()
      const add = station => { if (station) found.set(station.name, station) }
      const walk = order => { add(order?.station); order?.parts?.forEach(walk) }
      add(stationOf(x, zh(args)))
      orders.forEach(walk)
      return [...found.values()].map(station => pricedStation(station, (item, need) => purchase(item, need)?.total ?? null))
    }
    // Reprice the combined basket so two intermediate recipes cannot buy the same cheapest units.
    const basket = orders => {
      const acc = {}
      const add = p => {
        if (p?.parts) p.parts.forEach(add)
        else if (p?.need) {
          const a = acc[p.item + ':' + p.source] ||= {...p, need: 0}
          a.need += p.need
        }
      }
      orders.forEach(add)
      const raw = Object.values(acc).map(p => {
        const ah = p.source === 'auction' ? costs[p.item] : null
        const cost = ah ? craftCost(ah, p.need) : facts[p.item].buy * p.need
        return {item: p.item, name: itemName(p.item), need: p.need, costForNeed: cost,
          unitCost: {source: p.source, copper: cost === null ? null : cost / p.need},
          ...(ah ? {auction: priceOf(materials[p.item])} : {})}
      })
      return {raw, total: orders.some(p => !p) || raw.some(p => p.costForNeed === null)
        ? null : raw.reduce((sum, p) => sum + p.costForNeed, 0)}
    }
    const vendorUpside = ({raw, total}) => unconfirmedVendor(raw.filter(row => row.unitCost.source === 'auction')
      .map(row => [row.item, row.need, row.costForNeed]), total, facts, materials)
    for (const [prof, r] of Object.entries(sets)) {
      if (profTerm && ![prof, r.data.profession].some(name => name?.toLowerCase().includes(profTerm)) && !String(profName(prof, {lang: 'zh'})).includes(profTerm) &&
          !String(profName(prof, {lang: 'en'}, db, r.data.skillLine)).toLowerCase().includes(profTerm)) continue
      for (const x of r.data.recipes) {
        if (only && !only.has(planKey(x.id ?? x.spell ?? null, x.item))) continue
        if (compact ? !exactProduct(x) : itemFilter != null && x.item !== itemFilter) continue
        const aliases = [x.name, chineseRecipe(x), englishRecipe(x), String(x.id ?? x.spell ?? '')]
        if (filter && !(compact || /^\d+$/.test(filter.trim()) ? exactName(filter.trim(), ...aliases)
          : [...aliases, itemName(x.item), names[x.item], snapshot?.auctionItems?.itemNames?.[x.item], snapshot?.auctionItems?.itemNamesZh?.[x.item],
            db?.items?.[x.item]?.n, db?.items?.[x.item]?.zn].some(n => itemNameKey(String(n ?? '')).includes(filterKey)))) continue
        planStations.set(planKey(x.id ?? x.spell ?? null, x.item), stationOf(x, zh(args)))
        const bound = boundPlace(x, chineseRecipe, englishRecipe)
        const onlyAt = bound?.[zh(args) ? 'zh' : 'en']
        if (compact) matches.push({item: x.item, recipe: rname(x), recipeId: x.id ?? x.spell ?? null, src: r.source,
          as_of: iso(r.eventTime), ...(onlyAt ? {onlyAt} : {})})
        if (bound && !withBound) continue
        const rows = (x.mats || []).filter(m => Array.isArray(m) && m[0] > 0)
        const mats = rows.filter(m => reagentQuantity(m) !== null)
        if (!rows.length) continue
        const incomplete = mats.length !== rows.length
        const makes = yieldOf(x)
        const change = outdated.get(recipeKey(x))
        if (change) {
          // Keep the captured identity so an exact lookup never becomes an
          // external miss. Historical comparisons still need the old counts.
          const invalid = {recipe:rname(x), recipeId:x.id ?? x.spell ?? null, quantity:qty, as_of:iso(r.eventTime),
            product:{item:x.item, name:itemName(x.item), perCraft:makes}, reagentsComplete:false,
            reagentCostCopper:null, missingReagentCostCopper:null, shoppingList:{totalCopper:null, items:[]}, decisions:[],
            why:(zh(args) ? '配方已变更，请重新打开专业窗口核对材料。' : 'Recipe changed. Reopen the profession to verify reagents.') + steps('recipes')}
          // A spell title alone cannot establish which unmapped input changed.
          // Allow a requested capture comparison, never a cart, margin or maker.
          if (change.titleOnly && (itemFilter != null || filter) && !incomplete) {
            const cart = basket(mats.map(([item,n]) => purchase(item,n * qty)))
            invalid.reagentCostCopper = cart.total
            invalid.priceSources = cart.raw.map(({auction}) => auction ? {src:auction.source, as_of:auction.seen ?? auction.day}
              : {src:'DungeonsForeverProf vendor catalog (unverified for Forever)', as_of:null, why:'Catalog price has no capture time.'})
            invalid.why = zh(args) ? '仅配方名称匹配。费用按已记录的材料计算，请先核对配方。' :
              'Only the recipe title matched. Cost is for the captured inputs only. Verify the recipe before buying.'
          }
          if (compact) plans.push({...invalid, status:'partial', src:r.source, warnings:['recipe_changed'], change,
            canCraftFromBags:null, canCraftFromObservedStock:null})
          else {
            const plan = {...invalid, profession:profName(prof,args,db,r.data.skillLine), recipeSource:r.source, ...(onlyAt ? {onlyAt} : {}),
              warnings:[{code:'recipe_changed', ...change}], confidence:'low', verdict:'verify_recipe', reagents:[],
              craftSteps:[], canCraftNow:null, profitPerDayCopper:null, profitPerUnitCopper:null}
            plans.push(plan)
            if (recommend) historical.set(plan, {...plan, reagentsComplete:!incomplete,
              reagents:mats.map(([item, n]) => ({item, name:itemName(item), need:n * qty}))})
          }
          continue
        }
        const limit = limitOf(x, prof), clock = new Set(limit ? [limit.key] : [])
        const shopping = craftShopping({mats, quantity: qty, limit, product: x.item, recipe: rname(x), makes: x.min > 0 ? x.min : null,
          onlyAt, station: stationOf(x, zh(args)), incomplete,
          stockIncomplete: !bags || !bank || !mail || mail.uncertain, makers, stock, itemName, recipeName: rname,
          recipeStamp: maker => ({src: maker.source, as_of: iso(maker.eventTime)}),
          book: costs, vendorPrice: vendorBuy,
          vendorStamp: item => facts[item].buyStamp ??
            {src: 'DungeonsForeverProf vendor catalog (unverified for Forever)', as_of: null, ...(discount ? {discount} : {})}, auctionCost: craftCost, compact})
        const bonus = makes && prof === 'Cooking' ? chef : null
        const expected = bonus ? makes + bonus.chancePercent / 100 : makes
        if (compact) {
          const full = mats.map(([mid, n]) => purchase(mid, n * qty, 0, clock))
          const rest = mats.map(([mid, n]) => {
            const available = stock(mid).total
            return available === null ? null : purchase(mid, Math.max(0, n * qty - available), 0, clock)
          })
          const all = basket(full)
          const stations = stationsFor(x, full)
          const cost = compactCraftCost({x, r, recipe: rname(x), zh: zh(args), qty, limit, makes, onlyAt, mats, incomplete, bags, bank, mail, excludedRecipes,
            all, missing: basket(rest), orders: [...full, ...rest], stock, discount, shopping, book: materials, facts})
          const upside = !incomplete && vendorUpside(all)
          if (upside) cost.unconfirmedVendor = upside
          Object.assign(cost, requiredNames(x))
          if (stations.length) {
            Object.assign(cost, {stations, stationCostCopper: stationTotal(stations), stationNote: stationNote(zh(args))})
            if (cost.stationCostCopper == null) cost.warnings.push('station_cost_unknown')
          }
          if (news?.marketUnavailable) {
            cost.status = 'partial'
            cost.warnings.push('recipe_unverified')
          }
          cost.expectedYield = expected
          if (bonus) cost.masterChef = bonus
          cost.unitCostCopper = expected && all.total != null && !incomplete && cost.stationCostCopper !== null && !cost.stationCostCopper ? round2(all.total / (qty * expected)) : null
          cost.profitPerUnitCopper = null
          historical.set(cost, {...cost, recipeSource: r.source, product: {item: x.item, perCraft: makes, expectedPerCraft: expected},
            profession: prof, reagents: mats.map(([item, n]) => ({item, need: n * qty}))})
          plans.push(cost)
          continue
        }
        const reagents = rows.map(([mid, n]) => {
          const have = stock(mid), ah = materials[mid]
          // An unreadable count stays listed with an unknown need; it is never costed as one.
          if (reagentQuantity([mid, n]) === null) return {item: mid, name: itemName(mid), need: null, quantityKnown: false,
            have: {...have, ...stockStamp}, toBuy: null, unitCost: null, auction: priceOf(ah), costForNeed: null, costForMissing: null,
            resaleEach: null}
          const need = n * qty
          const toBuy = have.total === null ? null : Math.max(0, need - have.total)
          const full = purchase(mid, need, 0, clock), missing = toBuy === null ? null : purchase(mid, toBuy, 0, clock)
          const cost = full ? {copper: full.total / need, source: full.source, ...(full.via ? {craftWith: full.via} : {})} : null
          return {item: mid, name: itemName(mid), need, have: {...have, ...stockStamp}, toBuy, unitCost: cost, auction: priceOf(ah),
            costForNeed: full?.total ?? null, costForMissing: missing?.total ?? null,
            resaleEach: book[mid]?.kind === 'lowest' ? book[mid].copper : facts[mid]?.sell ?? null, _full: full, _missing: missing}
        })
        const known = reagents.filter(m => m.need !== null)
        const stations = stationsFor(x, known.map(m => m._full))
        const all = basket(known.map(m => m._full)), missing = basket(known.map(m => m._missing))
        const out = output(book[x.item]), nout = output(nbook[x.item]), f = facts[x.item] || {}
        const sellThrough = Object.fromEntries(['faction', 'neutral'].flatMap(house => {
          const m = byHouse[house][x.item]
          return m?.sellThroughRate != null ? [[house, m]] : []
        }))
        const tradable = canTrade(f)
        const product = {item: x.item, name: itemName(x.item), perCraft: makes, total: makes == null ? null : makes * qty, auction: priceOf(out),
          ...(bonus ? {masterChef: bonus, expectedPerCraft: expected} : {}),
          ...(nout ? {neutralAuction: priceOf(nout)} : {}), ...(f.sellObserved ? {vendorObserved:true} : {}), ...(f.sellStamp ? {vendorSource:f.sellStamp} : {}), vendorSellEach: f.sell ?? null, bindOnPickup: f.bind == null ? null : f.bop,
          ...(Object.keys(sellThrough).length ? {sellThrough} : {})}
        const missingPrices = [...new Set([...known.filter(m => !m.unitCost).map(m => m.item),
          ...all.raw.filter(m => m.costForNeed === null).map(m => m.item), ...(out || nout || f.sell != null ? [] : [x.item])])]
        const raw = all.raw
        const flags = [...[...raw, ...missing.raw].flatMap(m => warnings(m.item, m.auction, m.need)),
          ...known.flatMap(m => warnings(m.item, m.auction, !m.unitCost ? m.need : 1, false)),
          ...(tradable !== false ? [out, nout].flatMap(p => warnings(x.item, p)) : [])]
        if (news?.marketUnavailable) flags.push({code:'recipe_unverified'})
        if (limit && qty > limit.max) flags.push({code: limit.max ? 'cooldown_limits_quantity' : 'on_cooldown', item: x.item})
        if (tradable !== false && rank !== 'vendor') {
          const house = rank === 'neutral' ? 'neutral' : 'faction'
          const rate = sellThrough[house]?.sellThroughRate
          if (sellThrough[house]?.unassignedFailures) flags.push({code: 'return_house_unknown', item: x.item, house})
          if (rate == null || rate < 0.5) flags.push({code: rate == null ? 'sell_through_unknown' : 'sell_through_low', item: x.item, house})
        }
        const cautions = [...new Map(flags.map(w => [`${w.code}:${w.item}:${w.house}`, w])).values()]
        const stalePrices = [...new Set(cautions.filter(w => w.code === 'stale_price').map(w => w.item))]
        for (const m of reagents) { delete m._full; delete m._missing }
        const plan = {profession: profName(prof, args, db, r.data.skillLine), recipe: rname(x), recipeSource: r.source,
          recipeId: x.id ?? x.spell ?? null, quantity: qty, as_of: iso(r.eventTime),
          ...recipeEffect(x, prof), product, ...(filter || itemFilter != null ? requiredNames(x) : {}), ...(stations.length ? {stations, stationCostCopper: stationTotal(stations)} : {}), ...(limit ? {cooldown: limit.shown} : {}), reagents,
          reagentsComplete: !incomplete, reagentCostCopper: incomplete ? null : all.total,
          missingReagentCostCopper: incomplete ? null : missing.total,
          ...shopping,
          ...(raw.length !== reagents.length || reagents.some(m => m.unitCost?.source === 'craft') ? {rawMaterials: raw} : {}),
          ...(bound ? {onlyAt: bound[zh(args) ? 'zh' : 'en']} : {}),
          canCraftNow: stockKnown && !incomplete ? Math.min(limit?.max ?? Infinity, ...mats.map(([mid, n]) => Math.floor(stock(mid).total / n))) : null,
          missingPrices, stalePrices, warnings: cautions, confidence: cautions.length ? 'low' : 'high', ...(incomplete ? {warning: 'Some reagent counts were unreadable (need null). No total is given; do not assume one of each.' + steps('recipes')} : {})}
        if (plan.stations && plan.stationCostCopper === null) {
          plan.warnings.push({code: 'station_cost_unknown', item: x.item})
          plan.confidence = 'low'
        }
        if (all.total !== null && !incomplete && makes !== null) {
          const sellReagentsNet = reagents.every(m => m.resaleEach != null)
            ? Math.floor(reagents.reduce((s, m) => s + m.resaleEach * m.need, 0) * (1 - AH_CUT)) : null
          const ahNet = out && tradable ? Math.floor(out.copper * expected * qty * (1 - AH_CUT)) : null
          const vendorNet = typeof f.sell === 'number' ? Math.floor(f.sell * expected * qty) : null
          const neutralNet = nout && tradable ? Math.floor(nout.copper * expected * qty * (1 - NEUTRAL_AH_CUT)) : null
          const comparableAH = out?.kind === 'lowest' ? ahNet : null
          const outlet = comparableAH !== null && comparableAH >= (vendorNet ?? -Infinity) ? 'auction' : vendorNet !== null ? 'vendor' : null
          const best = outlet === 'auction' ? comparableAH : vendorNet
          const vendorProfit = vendorMargin(vendorNet, all.total, plan.stationCostCopper)
          const profit = outlet === 'vendor' ? vendorProfit : best === null ? null : best - all.total
          plan.copper = {buyMissingReagents: missing.total, allReagentsCost: all.total, sellReagentsInsteadNet: sellReagentsNet,
            sellProductsNet: ahNet, vendorProductsNet: vendorNet, bestOutlet: outlet,
            profitVsSellingReagents: best === null || sellReagentsNet === null ? null : best - sellReagentsNet, bestProfitBuyingAll: profit,
            profitIfBuyingAllReagents: comparableAH === null ? null : comparableAH - all.total,
            vendorProfitBuyingAll: vendorProfit,
            ...(neutralNet !== null ? {neutralProductsNet: neutralNet, neutralProfitBuyingAll: nout.kind === 'lowest' ? neutralNet - all.total : null} : {})}
          plan.verdict = news?.marketUnavailable ? 'verify_recipe' : limit && qty > limit.max ? 'wait_for_cooldown' : cautions.length ? 'verify_prices'
            : profit > 0 ? (outlet === 'vendor' ? 'buy_craft_vendor' : 'buy_craft_auction')
            : best > sellReagentsNet ? 'craft_own_mats_only' : outlet ? 'sell_reagents_instead' : 'unknown'
          const soldToVendor = rank === 'vendor' ? vendorProfit > 0 : outlet === 'vendor' && (profit > 0 || best > sellReagentsNet)
          if (soldToVendor && !f.sellObserved) {
            plan.warnings.push({code: 'vendor_price_unconfirmed', item: x.item})
            plan.confidence = 'low'
            if (/^(buy_craft|craft_own)/.test(plan.verdict)) plan.verdict = 'verify_prices'
          }
          if (vendorNet !== null) plan.vendorBreakEven = vendorProfit == null ? null : vendorProfit >= 0
        }
        const {ownSellThrough, medianTimeToSellSeconds, ...turnover} = tradable === false ? {} : turnoverFor(own, x.item,
          rank === 'neutral' ? 'neutral' : 'faction', now, reference?.soldPerDay(x.item, true), rank === 'neutral' ? nout : out)
        if (plan.copper) {
          const neutralSale = rank === 'neutral', vendorSale = !neutralSale && plan.copper.bestOutlet === 'vendor'
          const profit = neutralSale ? plan.copper.neutralProfitBuyingAll ?? null
            : plan.copper.bestOutlet === 'auction' ? plan.copper.bestProfitBuyingAll : null
          plan.profitPerUnitCopper = profit === null ? null : Math.round(profit / (expected * qty))
          const upside = vendorUpside(all)
          if (upside) plan.unconfirmedVendor = {...upside,
            profitPerUnitCopper: profit === null ? null : Math.round((profit + all.total - upside.costCopper) / (expected * qty))}
          const sale = neutralSale ? nout : out, house = neutralSale ? 'neutral' : 'faction'
          const {days} = dailySeries(own, publicHouses.get(house), x.item, house, sale)
          const recent = atRecentPrice(weekStats(days, {observedDay: dayOf(Date.parse(sale?.seen) / 1000), now}), sale?.copper,
            plan.profitPerUnitCopper, saleCutPercent[house])
          if (recent) plan.atRecentPrice = recent
          if (recent?.profitPerUnitCopper <= 0) {
            plan.warnings.push({code: 'loses_at_recent_price', item: x.item, house})
            Object.assign(plan, {confidence: 'low', verdict: 'verify_prices'})
          }
          const daily = vendorSale || !(plan.profitPerUnitCopper > 0) ? null : dailyLimit({expected, qty, unitProfit: plan.profitPerUnitCopper,
            total: all.total, rate: Math.min(turnover.salesPerDay ?? UNCOUNTED_DAILY_CAP, (limit?.perDay ?? Infinity) * expected), order: n => {
              const orders = mats.map(([mid, each]) => purchase(mid, each * n, 0, clock))
              return {...basket(orders), perDay: Math.min(...orders.map(p => p?.perDay ?? Infinity))}
            }})
          if (daily) plan.dailyLimit = daily
          if (!vendorSale && (sale?.missingDepth || raw.some(r => r.auction?.missingDepth)))
            plan.dailyLimit = {units: Math.min(expected, daily?.units ?? Infinity),
              profitPerUnitCopper: daily?.profitPerUnitCopper ?? plan.profitPerUnitCopper, missingDepth: true}
          plan.profitPerDayCopper = vendorSale && plan.copper.bestProfitBuyingAll != null ? Math.round(plan.copper.bestProfitBuyingAll * Math.min(1, (limit?.perDay ?? Infinity) / qty))
            : planPerDay(plan, turnover.salesPerDay)
          if (vendorSale) {
            if (turnover.salesBasis === 'own_sales') turnover.ownSoldPerDay = turnover.salesPerDay
            Object.assign(turnover, {salesPerDay: null, salesBasis: 'vendor_sale'})
            delete turnover.pace
            delete turnover.orderWeight
          }
          if (plan.stationCostCopper > 0) {
            const fixed = plan.stationCostCopper, revenue = {neutral: plan.copper.neutralProductsNet, vendor: plan.copper.vendorProductsNet,
              auction: plan.copper.sellProductsNet}[neutralSale ? 'neutral' : plan.copper.bestOutlet]
            const batch = n => {
              const {total} = basket(mats.map(([mid, each]) => purchase(mid, each * n, 0, clock)))
              return revenue == null || total === null ? null : Math.round(revenue / qty * n - total - fixed)
            }
            const each = batch(1) + fixed
            let pays = null
            if (batch(1) !== null && each > 0) for (let n = Math.ceil(fixed / each), last = n + 20; n <= last && pays === null; n++) {
              if (batch(n) >= 0) pays = n
            }
            plan.breakEvenCrafts = pays
            if (filter || itemFilter != null) plan.batches = [...new Set([qty, 5, 10, 20])].sort((a, b) => a - b)
              .map(crafts => ({crafts, profitCopper: batch(crafts)})).filter(row => row.profitCopper !== null)
            const sold = !vendorSale && turnover.salesBasis !== 'region_reference' && turnover.salesPerDay > 0
            if (sold && plan.profitPerUnitCopper !== null) {
              const share = stationShare(fixed, turnover.salesPerDay, expected)
              // Arrows earn a few copper each, so whole copper would round the object away.
              plan.profitPerUnitCopper = round2(profit / (expected * qty) - share)
              plan.stationPerUnitCopper = round2(share)
              if (plan.dailyLimit) plan.dailyLimit = {...plan.dailyLimit, profitPerUnitCopper: round2(plan.dailyLimit.profitPerUnitCopper - share)}
              plan.profitPerDayCopper = planPerDay(plan, turnover.salesPerDay)
            }
            const problem = !vendorSale && !sold ? 'station_batch_unproven' :
              (vendorSale ? plan.profitPerDayCopper : plan.profitPerUnitCopper) <= 0 ? 'station_not_paid_back' : null
            if (problem) {
              plan.warnings.push({code: problem, item: x.item})
              Object.assign(plan, {confidence: 'low', verdict: 'verify_prices'})
            }
          }
        }
        // The neutral price alone says nothing about how many buyers it has. makeList says it for whole lists.
        if ((filter || itemFilter != null) && rank !== 'neutral' && plan.copper?.neutralProfitBuyingAll != null && plan.copper.bestOutlet === 'auction' && tradable !== false) {
          const {salesPerDay, salesBasis} = turnoverFor(own, x.item, 'neutral', now, reference?.soldPerDay(x.item, true), nout)
          plan.houseChoice = houseChoice({...plan, salesPerDay: turnover.salesPerDay, salesBasis: turnover.salesBasis}, plan.copper.neutralProfitBuyingAll / (expected * qty), {salesPerDay, salesBasis})
        }
        plan.unitCostCopper = plan.reagentCostCopper == null || !expected || plan.stationCostCopper === null ||
          (plan.stationCostCopper > 0 && plan.stationPerUnitCopper == null) ? null :
          round2(plan.reagentCostCopper / (expected * qty) + (plan.stationPerUnitCopper ?? 0))
        plans.push({...plan, profitPerDayCopper: plan.profitPerDayCopper ?? null,
          profitPerUnitCopper: plan.profitPerUnitCopper ?? null, ...turnover})
      }
    }
    const stationQuote = station => {
      const priced = pricedStation(station, (item, need) => purchase(item, need)?.total ?? null)
      if (!priced.item || priced.costCopper == null) return priced
      const parts = priced.costBasis ? station.mats : [[priced.item, 1]]
      const cart = basket(parts.map(([item, need]) => purchase(item, need)))
      return {...priced, costCopper: cart.total, purchases: cart.raw.map(r => ({
        item: r.item, name: r.name, quantity: r.need, source: r.unitCost.source, totalCopper: r.costForNeed,
        ...(r.auction && {house: r.auction.house})}))}
    }
    return {plans, stationQuote}
  }
  const price = newestQuotes(scans, context?.auctionMarkets ?? [], now * 1000, context?.auctionQuoteIds).price
  const {plans, stationQuote} = priceRecipes(prepare(book, 'faction', price), prepare(nbook, 'neutral', price))
  const refresh = (saved, price) => {
    const keys = saved.map(p => planKey(p.recipeId, p.product.item))
    const updated = priceRecipes(prepare(book, 'faction', price), prepare(nbook, 'neutral', price), new Set(keys))
    const index = new Map(updated.plans.map(p => [planKey(p.recipeId, p.product.item), p]))
    return keys.map((key, i) => index.get(key) ?? saved[i])
  }
  const unmatched = zh(args) ? '没有符合筛选条件的配方。' : 'No recipe matched.'
  const emptyReason = !plans.length && (noProfessions(c, zh(args)) ||
    ((profTerm || !Object.keys(sets).length) && recipeStep(c, sets, args, db, !profTerm ? undefined
      : name => [name, profName(name, {lang: 'zh'}), profName(name, {lang: 'en'}, db)].some(n => n.toLowerCase().includes(profTerm)))) ||
    (Object.keys(sets).length ? unmatched :
      (zh(args) ? '在游戏中打开各专业窗口，记录配方。' : 'Open each profession window once in game to capture its recipes.') + steps('recipes')))
  const report = sellRecommendations({
      batch: context?.batch, emptyReason: emptyReason === unmatched
        ? (zh(args) ? '没有匹配的配方。清除专业筛选后再查。' : 'No recipe matched. Clear the profession filter and ask again.') : emptyReason,
      balanceStep: readAgain(c), refresh: recommend && refresh, markets: context?.auctionMarkets, requestedIds: context?.auctionQuoteIds,
      plans: plans.map(p => historical.get(p) ?? p).filter(p => p.reagents), captured, news, db,
      eventRecipes: Object.values(learnedCraftSets(c)).flatMap(row => row.data.recipes), eventNames: snapshot?.auctionItems?.itemNames, ...scans, scanProblem: scanProblem(c), scanSteps: scanMarks(c),
      captures: {bags, bank, mail}, saved: snapChar, facts, own, itemName, makers, recipeName: rname,
      stationOf: plan => planStations.get(planKey(plan.recipeId, plan.product.item)) ?? null,
      stationPrices: (price, named) => {
        const quote = price ? priceRecipes(prepare(book, 'faction', price), prepare(nbook, 'neutral', price), new Set()).stationQuote : stationQuote
        return new Map([...named].map(([name, station]) => [name, quote(station)]))
      }, stationNote: stationNote(zh(args)),
      equipped: new Set([...(c?.sections?.equip?.data?.items ?? []).map(([, id]) => id),
        ...(snapChar?.readiness?.equip?.data?.items ?? []).map(([, id]) => id),
        ...(snapChar?.equipment ?? []).map(slot => slot.id)]),
      inUse: new Set((c?.sections?.actionbars?.data?.slots ?? []).filter(s => s.type === 'item').map(s => s.id)),
      catalogItem: item => db?.items?.[item] ?? db?.gear?.items?.[item],
      zh: zh(args), level: characterLevelObservation(snapChar, c).level,
      requiredLevel: item => db?.gear?.items?.[item]?.[3] ?? db?.items?.[item]?.requiredLevel,
      inbox: c?.sections?.auctionResults, auctionCost: craftCost, limitOf: plan => limitOf({id: plan.recipeId}, plan.profession), discount, reference, now: now * 1000,
      region, englishName, recipeNames, spellNames, outdated, scoped: !!profTerm || rank !== 'turnover',
      cash: characterCashObservation(snapshot, snapChar, c), repair: c?.sections?.repair, side: c?.sections?.player?.data?.faction ?? snapChar?.faction ?? null}, !recommend)
  const house = rank === 'neutral' ? 'neutral' : 'faction'
  const ranked = withPlanRates(plans, report.planRates, house, !recommend && !compact && !!context?.auctionMarkets)
  if (compact) {
    if (matches.length > 1) return {status: 'ambiguous', candidates: matches, why: 'Pass one product ID and, if needed, its recipe ID as recipe.'}
    if (ranked.length) return ranked[0]
    return {status: 'unknown', reagentCostCopper: null, missingReagentCostCopper: null,
      ...(matches[0] ?? {src: null, as_of: null}), why: !matches.length
        ? 'No captured recipe for this product. Open its profession window in game or check the exact product name or ID.' + (args.profession ? openWindow(canonProf(args.profession)) : steps('recipes'))
        : matches[0].onlyAt && !withBound ? 'Pass includeLocationBound: true to estimate the cost for this location-bound recipe.'
          : 'The learned recipe has no captured reagent list.'}
  }
  rankPlans(ranked, rank)
  return {character: id, feed, quantity: qty, rankedBy: rank,
    ...(recommend ? {sellRecommendations: report} : {}),
    counts: craftCounts(ranked),
    bags: bags ? {...bags.meta, ...bags.freshness} : missing(c, 'bags', 'No bag contents received yet.'),
    bank: bank?.meta ?? {...missing(c, 'bank', 'No bank contents received yet.'), as_of: null},
    ...(mail ? {mail: mail.meta} : {}), // omitted when never read: craft answers sit near the response budget
    assumptions: {
      merchantDiscount: (d => d ? `${Math.round(d.fraction * 1000) / 10}% off merchant prices from ${d.from} ${d.rank}/${d.maxRank} (legacy tree), applied to vendor-bought reagents` : 'none detected')(vendorDiscount(c, db, args)),
      auctionHouseCut: `${saleCutPercent.faction}% of the sale price at the faction house`,
      neutralAuctionHouse: 'Neutral cut 15%. Materials use the cheaper trusted house.',
      deposit: 'Includes estimated lost deposits and station share.',
      prices: 'Listed lows. Reference prices excluded from profit.',
      reagents: 'Full quantity at market depth, merchant prices or learned recipes up to four levels.',
      shoppingList: 'Cash after stock at minimum yield. Unit averages compare buying and crafting.',
      bank: bank?.meta.savedAt ? `BagBrother bank cache saved at ${bank.meta.savedAt}. Retrieve banked reagents before crafting.`
        : bank?.meta.as_of ? `Bank last seen at ${bank.meta.as_of}. Retrieve banked reagents before crafting.`
        : bank ? 'The bank capture has no recorded timestamp.' : 'No bank capture is available.',
      ...(mail ? {mail: `have.mail counts mailbox items seen at ${mail.meta.as_of}, included in have.total. Collect them from a mailbox before crafting. COD items are not counted.${mail.uncertain ? ' Open the mailbox again to verify current availability.' + steps('mailbox') : ''}`} : {})},
    plans: ranked, ...(plans.some(p => p.stations?.some(s => s.usedUp)) ? {stationNote: stationNote(zh(args))} : {}),
    ...(!recommend && plans.some(p => p.shareBasis === 'price_levels' || p.salesBasis === 'region_reference') ? {salesPerDayNote:
      zh(args) ? '这个视图没有竞争者的挂单数。请查看未筛选的制作报告，核对本服的销量估计。' :
        'This view has no count of competing listings. Check the unfiltered craft report for a local estimate.'} : {}),
    ...recipeGaps(c, sets, args, db),
    ...(emptyReason ? {status: 'unknown', reason: emptyReason} : {})}
}

export function craftPageReferences(plans, reference) {
  const rows = plans.map(plan => ({...plan}))
  // Count the turnover evidence for the selected records before spending the reference allowance on reagent lines.
  for (const row of rows) if (row.salesBasis === 'region_reference' || row.regionSoldPerDay != null) {
    regionShown(row, row.product.item, reference)
  }
  for (const row of rows) row.reagents = row.reagents.map(reagent => {
    const regionReference = reference.line(reagent.item, reagent.auction)
    return regionReference ? {...reagent, regionReference} : reagent
  })
  const summary = reference.summary()
  if (summary) summary.about = 'Region-wide comparisons only. Craft plans cap the region_reference fallback at 3 units per day per seller. ' +
    'The stability screen may use region values and turnover. Current costs and sell profits use house and vendor prices.'
  return {plans: rows, regionReference: summary}
}

export function liveQuery(snapshot, live, name, args = {}, now = Date.now() / 1000, questdb = null, reference = null, news = null, context = null) {
  const id = args.id || defaultCharacter(live, snapshot)
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  if (name === 'live_status') {
    const [cid, c] = pickCharacter(live, args, snapshot)
    const feed = feedStatus(live, c, now)
    const sections = Object.fromEntries(Object.entries(c?.sections || {}).map(([k, s]) =>
      [k, {...sectionMeta(s, now), ...sectionFreshness(c, k, feed.confirmedAt)}]))
    for (const [k, r] of Object.entries(c?.recipes || {})) if (k.trim()) sections['recipes:' + (zh(args) ? k : profName(k, args, questdb, r.data?.skillLine))] = sectionMeta(r, now)
    const characterName = observedCharacterName(c, snapChar)
    return {character: cid, ...(characterName ? {characterName} : {}), feed, ...(c ? {group: groupObservation(c, now)} : {}),
      sections, unavailable: Object.fromEntries(Object.entries(c?.unavailable || {}).map(([k, u]) => [k, {...u, meaning: unreadMeaning(c, k)}])),
      ...(c?.sections?.checked?.data.failed?.length ? {failedReads: {kinds: c.sections.checked.data.failed, at: iso(c.sections.checked.eventTime)}} : {}),
      recentErrors: (c?.errors || []).slice(-5), ...(c?.errors?.length ? {recentErrorsNote: RECENT_ERRORS_NOTE} : {}), client: c?.client?.data || null, probe: live?.probe || null,
      characters: Object.keys(live?.characters || {})}
  }
  if (name === 'quests') return quests(live, snapshot, snapChar, {...args, id}, now, questdb)
  if (name === 'professions') return professions(live, snapshot, args, now, questdb, reference, news, context?.armory)
  if (name === 'dungeon_log') return dungeonLog(live, snapshot, {...args, id}, now, questdb, context?.farm)
  if (name === 'price_history') {
    const history = priceHistory(live, snapshot, {...args, id}, now, questdb, reference, context)
    if (!history.item) return history
    return {...history, ...itemEvents(snapshot, live, id, history.item, questdb, news, now, historyDays(args))}
  }
  if (name === 'my_auctions') return myAuctions(live, snapshot, {...args, id}, now, questdb)
  if (name === 'craft_plan') return craftPlan(live, snapshot, args, now, questdb, reference, news, context)
  if (name === 'vendor_flips') return vendorFlips(live, snapshot, {...args, id}, now, questdb, reference, news, context)
  if (name === 'talents') return talents(live, snapshot, {...args, id}, now, questdb)
  if (name === 'reputation') return reputation(live, snapshot, {...args, id}, now, questdb)
  throw Error('Invalid query')
}
