import {completedQuests, journalNeeds} from './journals.mjs'
import {fullScan, loadedAddonVersion, summaryScan, updateNotice, vendorFacts} from './live-tools.mjs'
import {readAgain, sameSteps, steps} from './player-steps.mjs'
import {firstData, scanState} from './causes.mjs'

// Keys match the saved file or indexed directory. Bundled readers share a download.
const project = slug => 'https://www.curseforge.com/wow/addons/' + slug
const suite = unlocks => ({unlocks, package: 'DungeonsForever', nameZh: '无限副本手册', url: project('dungeonsforever')})
const atlas = unlocks => ({unlocks, package: 'AtlasLootClassic Continued', url: project('atlasloot-continued')})
export const addons = {
  Auctionator: {unlocks: 'AH prices, history and posts', url: project('auctionator')},
  BagBrother: {unlocks: 'Saved alt bags, bank and gear', package: 'Bagnon', url: project('bagnon')},
  Questie: {unlocks: 'Completed quest history', url: project('questie')},
  QuestieDB: {unlocks: 'Quest chains and NPCs', package: 'Questie', url: project('questie')},
  Journalator: {unlocks: 'Gold ledger and invoices', url: project('journalator')},
  Syndicator: {unlocks: 'Bound and unbound stock', url: project('syndicator')},
  Attune: {unlocks: 'Attunement progress', url: project('attune')},
  NovaInstanceTracker: {unlocks: 'Instance visits', package: 'Nova Instance Tracker', url: project('nova-instance-tracker')},
  Tamed: {unlocks: 'Pet family abilities', url: project('tamed')},
  EnglishLinks: {unlocks: 'English names', package: 'English Links', url: project('english-links')},
  Leatrix_Maps: {unlocks: 'English place names', package: 'Leatrix Maps', url: project('leatrix-maps')},
  AtlasLootClassic_Factions: atlas('Faction names'),
  AtlasLootClassic_DungeonsAndRaids: atlas('Raid loot and bosses'),
  DungeonsForever: suite('Run times and labels'),
  DungeonsForeverClass: suite('Talents and rotations'),
  DungeonsForeverSpell: suite('Hunter spell ranks'),
  DungeonsForeverProf: suite('Recipes and vendor prices'),
  DungeonsForeverFaction: suite('Reputation quests'),
  DungeonsForeverQuest: suite('Quest rewards'),
  DungeonsForeverPvP: suite('Rank thresholds'),
  DungeonsForeverGear: suite('Gear rankings and source labels'),
}

// Avoid copying entire price books and quest catalogs just to test for a row.
function populated(rows) {
  for (const key in rows) if (Object.hasOwn(rows, key)) return true
  return false
}

// A compatible provider also exposes this API. A price read identifies the provider more precisely.
const priceSections = ['prices', 'pricesSaved', 'pricesNeutral']
const latestPrices = current => priceSections.map(key => current?.sections?.[key]).filter(row => row?.data)
  .sort((a, b) => b.eventTime - a.eventTime)[0]?.data
function auctionatorLoaded(current, prices = latestPrices(current)) {
  const api = current?.client?.data?.caps?.[AUCTIONATOR_API]
  if (api && prices && prices.source !== 'Auctionator') return
  return api
}

function detectedAddons(snapshot, char, current, db) {
  const context = char?.context
  const sections = current?.sections
  const saved = snapshot?.savedUTC
  const prefix = char?.id.split('-')[0] + '-'
  const seen = new Set([...Object.keys(snapshot?.knowledge?.sources ?? {}), ...Object.keys(db?.names?.sources ?? {}),
    ...Object.keys(snapshot?.staticSources ?? {}).map(path => path.split(/[\\/]/)[0])])
  for (const key of Object.keys(addons)) {
    if (saved?.[prefix + key] || saved?.[key]) seen.add(key)
  }
  for (const [section, addon] of Object.entries({ledger: 'Journalator', bindings: 'Syndicator', attune: 'Attune',
    reputation: 'Attune', runs: 'DungeonsForever', nit: 'NovaInstanceTracker'})) {
    if (context?.saved_at?.[section]) seen.add(addon)
  }
  if (sections?.gearAdvice?.data?.slots) seen.add('DungeonsForeverGear')
  if (context?.bindings) seen.add('Syndicator')
  if (context?.ledger || sections?.ledgerDays || current?.unavailable?.ledgerDays) seen.add('Journalator')
  if (context?.attune) seen.add('Attune')
  if (populated(char?.bags) || populated(char?.bank) || char?.equipment?.length ||
      char?.cashSource === 'SavedVariables:BagBrother') seen.add('BagBrother')
  if (Array.isArray(char?.questieCompleted)) seen.add('Questie')
  if (db?.source === 'QuestieDB (Forever) TOC data' || populated(db?.quests)) seen.add('QuestieDB')
  const prices = latestPrices(current)
  // Keep the legacy empty-list scan hint. An unlabelled quote proves no provider.
  const emptyLegacy = prices && !prices.source && !prices.prices?.length
  if (prices?.source === 'Auctionator' || emptyLegacy || snapshot?.markets?.[char?.market] ||
      populated(snapshot?.auctionHistory?.[char?.market]) || populated(snapshot?.auctionPostings?.[char?.postingAccount])) seen.add('Auctionator')
  if (char?.savedRecipes || populated(snapshot?.auctionItems?.vendor)) seen.add('DungeonsForeverProf')
  if (snapshot?.rep_quests?.length || populated(snapshot?.factions)) seen.add('DungeonsForeverFaction')
  if (populated(snapshot?.quest_rewards)) seen.add('DungeonsForeverQuest')
  if (populated(snapshot?.talentTrees) || populated(snapshot?.knowledge?.rotations)) seen.add('DungeonsForeverClass')
  if (populated(snapshot?.knowledge?.ranks)) seen.add('DungeonsForeverPvP')
  if (populated(snapshot?.knowledge?.petAbilities)) seen.add('Tamed')
  const loaded = auctionatorLoaded(current, prices)
  if (loaded) seen.add('Auctionator')
  else if (loaded === false) seen.delete('Auctionator')
  if (populated(snapshot?.knowledge?.raids) || populated(snapshot?.knowledge?.encountersZh)) seen.add('AtlasLootClassic_DungeonsAndRaids')
  return seen
}

function summary(seen, observed) {
  const absent = observed ? 'missing' : 'unknown'
  const groups = {detected: {}, [absent]: {}}
  for (const [addon, {unlocks}] of Object.entries(addons)) groups[seen.has(addon) ? 'detected' : absent][addon] = unlocks
  return groups
}

const AUCTIONATOR_API = 'Auctionator.API.v1.GetAuctionPriceByItemID'
// Without Auctionator there is no scan button, so installing it comes first.
export const scanMarks = (c, houses = ['faction']) => steps(c?.client?.data?.caps?.[AUCTIONATOR_API] === false && 'install:Auctionator', houses.map(house => 'auction_scan:' + house))
const scanStep = 'Run a full scan in the auction house, then close the auction house window.' + steps('auction_scan:faction')
// The addon reads the game's own full scan list, whichever addon asked for it. Page-by-page scans never fill that list.
const otherScanner = c => 'Another auction addon also works if it uses the game\'s full scan' + (loadedAddonVersion(c)?.localeCompare('0.4.32', 'en', {numeric: true}) >= 0 ? '. ' : ', with ForeverLink addon 0.4.32 or later. ') +
  'If its scans do not arrive, scan with Auctionator.'
const alternateScan = 'In Auctionator\'s options under Advanced, turn on "Use alternate slower scan mode by default" (默认使用较慢的备用扫描模式)'
const depthStep = 'The last scan was Auctionator\'s quick scan, which has only the lowest price and total quantity. For the quantity at each price: ' +
  alternateScan + ', run a full scan, then close the auction house window.' + steps('scan_detail', 'auction_scan:faction')
// Addons before 0.4.51 cannot read Auctionator's default quick scan, so a plain full scan would never arrive.
// A later addon says when it read a scan and could not keep it. Only a failure newer than every kept scan counts.
export function scanProblem(c) {
  const version = loadedAddonVersion(c)
  if (version && version.localeCompare('0.4.51', 'en', {numeric: true}) < 0) return `The loaded ForeverLink addon is ${version}, which cannot read Auctionator's default quick scan. Update the ForeverLink addon to 0.4.51 or later and restart the game. Or: ${alternateScan}. Then run a full scan and close the auction house window.` + steps('update_addon', 'auction_scan:faction')
  const kept = Math.max(0, ...['ahScan', 'ahScanNeutral'].map(key => c?.sections?.[key]?.data?.at ?? 0))
  const failed = (c?.sections?.readFailures?.data?.rows ?? []).filter(row => row.kind === 'scan' && row.at > kept).sort((a, b) => b.at - a.at)[0]
  if (!failed) return
  return `The full scan at ${new Date(failed.at * 1000).toISOString()} reached ForeverLink but was not kept: ` + ({
    closed: 'the window closed before it was read.', changed: 'the listings changed while it was read.',
  }[failed.reason] ?? (failed.listed === undefined || failed.read === undefined ? 'too many listings came without an item or a price.' : `${failed.listed - failed.read} of ${failed.listed} listings came without an item or a price.`)) +
    ' Run a full scan again, wait 10 seconds after it ends, then close the auction house window.' + scanMarks(c)
}
export const scanStepFor = (c, house = 'faction') => (scanProblem(c) ?? scanStep).replaceAll(steps('auction_scan:faction'), steps('auction_scan:' + house))
const questStep = 'Log in on this character with Questie enabled and /reload.' + steps('enable:Questie')
const gearStep = 'Open the DungeonsForever gear panel on this character with an active talent build.' + steps('gear_library')
const attuneStep = 'Open Attune on this character and /reload.' + steps('attune')
const ledgerStep = 'Sell an item to a vendor or loot some coin on this character, then /reload.' + steps('ledger')
const visitBank = 'Open the bank on this character.' + steps('bank')

const helperSetup = 'On the Mac or Windows PC where you play, install the ForeverLink helper from https://wowforeverlink.com. It also installs the addon. ' +
  'Then click Connect in your AI app and choose Approve on this computer. Log in to WoW and type /reload.' + steps('helper_install')
const needsHelper = 'Needs the ForeverLink addon and desktop helper'
const armoryData = 'This connection has only public Armory data.'
// Reads the public Armory answers in full, or that have nothing to do with the player's own game data.
const armoryAnswers = new Set(['armory', 'official_news'])
// Income states with no total, where the player can do something about Journalator.
const ledgerSteps = new Set(['not_installed', 'not_saved', 'nothing_recorded', 'no_entries_for_character'])

// Name the missing source in the result's main reason, then decorate it before MCP pagination.
// Never attach one hint per item.
export function addAddonHints(out, name, args, {snapshot, live, db, gear, armoryOnly, demo, syncPaused}, id, now = Date.now() / 1000) {
  const char = snapshot?.characters?.find(row => row.id === id)
  const current = live?.characters?.[id]
  const sections = current?.sections
  const armory = armoryOnly && !char && !current
  // Most successful reads need no addon checks, especially compact single-fact queries.
  let seen
  const detected = key => (seen ??= detectedAddons(snapshot, char, current, db)).has(key)
  // The same feed also accompanies ordinary gameplay answers. Keep release guidance on connection views.
  const feed = out.feed ?? out.live?.feed
  if (feed?.say) {
    if (name !== 'whoami' && name !== 'live_status' || demo || syncPaused) delete feed.say
    else if (args.lang === 'zh') feed.say = updateNotice(feed.companionVersion, loadedAddonVersion(current), true)
  }
  const hints = []
  if (name === 'whoami' || name === 'live_status') {
    const target = name === 'whoami' ? out.sources : out
    target.optionalAddons = summary(detectedAddons(snapshot, char, current, db), !!char)
    if (name === 'whoami' && out.status === 'unknown' && !out.reason && !char && !current) out.reason = armory ? `${needsHelper}. ${armoryData}` + steps('helper_install') : firstData
    if (name === 'whoami' && id && !populated(target.auctionFullScans))
      target.auctionScansReason = 'No full auction scan has reached ForeverLink. ' + need('Auctionator', scanStepFor(current))
    return
  }
  if (['ambiguous', 'not_found', 'not_in_forever', 'not_yet_available', 'unverified_for_forever'].includes(out.status)) return

  function capture(addon, step, unlocks = addons[addon].unlocks) {
    if (armory) return needHelper()
    hints.push({addon, action: 'capture', step, unlocks})
  }
  // Queue the setup hint and return the sentence for the result's main reason. A save shows that an addon
  // is installed. Without one, never guess: a disabled addon and an absent one look the same.
  // gap replaces the step in the sentence, when the hint alone should carry the step.
  function need(addon, step, gap) {
    const info = addons[addon]
    const label = info.package && info.package !== addon && addon !== 'QuestieDB' ? `${info.package} (${addon})` : info.package ?? addon
    if (armory) {
      needHelper()
      return `${needsHelper}, then the ${label} addon. ${armoryData}` + steps('helper_install')
    }
    if (detected(addon)) {
      if (step) capture(addon, step)
      return `${label} is installed` + (gap ? `, but ${gap}` + sameSteps(step ?? '') : step ? '. ' + step : ', but it supplied no data for this.')
    }
    const install = addon === 'Questie' && name === 'quest_chain' ? 'Questie (includes QuestieDB)' : addon === 'QuestieDB' ? 'Questie (QuestieDB)' : label
    const marks = steps('install:' + (info.package ?? addon)) +
      // A new addon has nothing to show until its own step is done, or until the game saves its file.
      (step ? sameSteps(step).replace(steps('enable:Questie'), steps('save')) : '')
    hints.push({addon, action: char ? 'install' : 'check', ...info, step: (char
      ? `Install ${install} and enable it. Then restart the game: /reload does not load a new addon.`
      : `If ${install} is not installed, install it. Enable it, then restart the game.`) + marks})
    const evidence = addon === 'Auctionator' && auctionatorLoaded(current) === false ? 'It was not loaded at the last login.'
      : char ? 'No data from it was found.' : 'It is not known whether you have it.'
    return `Needs the ${label} addon, installed and enabled. ${evidence}` + (addon === 'Auctionator' && step ? ' ' + otherScanner(current) : '') + marks
  }
  function needHelper() {
    if (!hints.length) hints.push({addon: 'ForeverLink', action: 'install', url: 'https://wowforeverlink.com', step: helperSetup,
      unlocks: 'Your own bags, bank, gold, quests, professions, auctions and combat'})
  }
  function needQuestDatabase(missing = 'QuestieDB') {
    if (!detected('Questie') && !detected('QuestieDB')) return need(missing)
    const step = 'Enable QuestieDB in Questie for Forever, type /reload and recheck character sources after sync.' + steps('enable:Questie')
    capture('QuestieDB', step)
    return 'Questie is installed. ' + step
  }
  function recipes(reason) {
    if (/nothing to open|没有配方可读/.test(reason)) return
    capture('ForeverLink', 'Open the crafting profession window on this character to capture learned recipes.' + steps('recipes'), 'Learned recipes')
  }

  const context = char?.context
  const hasHistory = Boolean(completedQuests(char, current))
  const scan = house => fullScan(current, snapshot, char, house)?.at > 0
  const say = (key, ...parts) => {
    const text = parts.filter(Boolean).join(' ')
    if (text) out[key] = text
  }
  // A scan of the other house is worth saying: the player did scan.
  const heard = (house, text) => {
    const {code, text: said} = scanState(current, snapshot, char, now, house)
    return code === 'other_house' && text ? said + ' ' + text : text
  }
  const prices = (house = 'faction') => {
    // A scan without a listing isn't evidence of a missing addon.
    if (scan(house) || populated(snapshot?.markets?.[char?.market]) ||
        priceSections.some(key => sections?.[key]?.data?.prices?.some(p => p.min > 0))) return
    return heard(house, need('Auctionator', scanStepFor(current, house)))
  }
  // A price from an old scan is still shown with its age. Only a new scan can replace it.
  const refresh = house => {
    if (!armory && fullScan(current, snapshot, char, house)?.at < now - 86400)
      out.refreshPrice = `The newest full scan of the ${house} auction house is over 24 hours old. ` + scanStepFor(current, house)
  }
  // ForeverLink 0.4.32 records an Auctionator full scan directly; DungeonsForeverProf is only an alternative.
  const depth = () => {
    if (!scan('faction')) return heard('faction', need('Auctionator', scanStepFor(current)))
    if (summaryScan(fullScan(current, snapshot, char, 'faction'))) capture('Auctionator', depthStep)
  }
  const ledger = () => {
    const data = context?.ledger
    // The addon's own totals already answer, or say that Journalator could not be read in the game.
    if (sections?.ledgerDays?.data.days.length || current?.unavailable?.ledgerDays) return
    if (char && !data?.entries?.length && (!data?.observed_from || data.other_entries > 0) && !data?.unreadable_archives)
      need('Journalator', ledgerStep)
  }
  const bindings = () => context?.bindings ? undefined : need('Syndicator', 'Log in, open the bank and mailbox, then /reload.' + steps('bank', 'mailbox', 'save'))
  // The addon reads the game's own list, so Questie is only suggested when the loaded addon is too old for that.
  const history = () => {
    const {needs} = journalNeeds(current, 'completedQuests')
    return current?.client && !/0\.4\.66/.test(needs) ? needs : need('Questie', questStep)
  }
  const lead = (text, addon) => addon && text + ' ' + addon

  switch (name) {
    case 'price':
      if (out.status === 'unknown' && out.item) say('why', out.why, scan('neutral') ? '' : prices())
      else if (out.warnings?.some(warning => warning.code === 'stale_price')) refresh('faction')
      break
    case 'price_history':
      if (out.series) refresh(args.house === 'neutral' ? 'neutral' : 'faction')
      if (out.series && !Object.values(out.series).some(row => row.latest || row.quote || row.days.length || row.newestScan))
        say('why', prices(args.house === 'neutral' ? 'neutral' : 'faction'))
      break
    case 'inventory_lookup':
      if (out.item && out.quote?.copper == null && !scan('neutral')) say('why', lead('No price.', prices()))
      else if (out.quote?.stale && out.quote.kind !== 'reference') refresh('faction')
      break
    case 'vendor_flips': {
      const unscanned = out.buyAndVendor?.status === 'unknown' && prices()
      // The addon and the client records also supply vendor prices, so one of those is enough.
      const vendor = !armory && out.buyAndVendor?.status === 'unknown' &&
        !(unscanned && Object.values(vendorFacts(current, char, snapshot)).some(fact => fact.sell > 0)) && need('DungeonsForeverProf')
      say('why', unscanned || lead('Vendor prices are unknown.', vendor))
      break
    }
    case 'gear_upgrades':
      if (out.upgradeStatus === 'unknown') out.upgradeReason = need('DungeonsForeverGear', gearStep) +
        (armory ? '' : ' Equipped and owned gear use recorded captures.')
      if (out.slots?.some(slot => slot.upgrades?.some(row => row.quest))) {
        if (!hasHistory) say('why', lead('Completed quests are unknown.', history()))
        else if (!populated(db?.quests)) needQuestDatabase()
      }
      break
    case 'upgrade_per_gold':
      if (out.status === 'unknown') {
        // An older addon cannot send item stats, so its update comes first. The scan needs no gear addon.
        const scanned = out.auctionGear
        delete out.auctionGear
        if (scanned?.addonUpdate || scanned?.tooLarge || scanned?.step && out.factionFullScan && !out.step) {
          delete out.step
          out.reason = scanned.step
          break
        }
        const catalog = armory && !gear?.items && !out.upgrades && need('DungeonsForeverGear', gearStep)
        // The scan step has its own field once Auctionator is there to follow it.
        const listed = out.factionFullScan && !out.step ? '' : depth()
        const ready = detected('Auctionator') || !listed
        if (!ready) delete out.step
        say('reason', catalog || (ready && out.reason), !ready && !(armory && catalog) && listed)
      }
      break
    case 'my_auctions': {
      const unpriced = out.listings?.some(row => !row.lowest) && prices()
      if (out.recentResults?.some(row => row.status === 'bought' && row.pricePaid == null)) ledger()
      say('why', lead('Current lowest prices are unknown.', unpriced) ||
        (!hints.length && out.listings?.length && !out.recentPostings?.length && !detected('Auctionator') &&
          lead('Past postings are unknown.', need('Auctionator'))) || out.why)
      break
    }
    case 'professions':
      if (out.recipes?.status === 'unknown') recipes(out.recipes.reason)
      else if (Object.values(out.recipes ?? {}).some(p => p.recipes?.some(r =>
        r.reagents.some(m => m.quantity != null && m.unitCopper == null)))) say('why', lead('Reagent prices are unknown.', prices()))
      break
    case 'craft_plan': {
      const plans = out.plans ?? (out.product ? [out] : [])
      if (out.status === 'unknown' && !populated(current?.recipes) && !populated(char?.savedRecipes?.professions)) {
        recipes(out.reason)
        if (hints.length) depth()
      }
      // Neutral materials can price a recipe, but a missing faction quote still hides half of where it could sell.
      const costed = plans.every(p => !p.reagentsComplete || p.reagentCostCopper != null)
      const sellable = plans.filter(p => p.product.item && p.product.bindOnPickup !== true)
      if (!costed || sellable.length && sellable.every(p => !p.product.auction) ||
          sellable.some(p => p.product.bindOnPickup === false && !p.product.auction && !p.product.neutralAuction)) {
        const unscanned = lead(costed ? 'Faction auction prices are unknown.' : 'Auction prices are unknown.', prices())
        say('why', unscanned || out.why)
        if (unscanned && out.counts?.priced === 0) Object.assign(out.counts, {profitableBuyingAll: null, vendorFlips: null})
      }
      if (!hints.length && plans.some(p => p.missingDepth || p.warnings.some(w => (w.code ?? w) === 'unknown_depth'))) depth()
      if (!hints.length && plans.some(p => p.reagentsComplete && p.reagentCostCopper == null)) refresh('faction')
      break
    }
    case 'quests':
      if (!hasHistory && !armory) say('why', lead('Completed quests are unknown.', history()))
      break
    case 'summary': {
      const [row] = out.characters ?? []
      if (row && Object.hasOwn(row, 'questCount') && !hasHistory) Object.assign(row, {why: lead('Completed quests are unknown.', history())})
      break
    }
    case 'quest_chain':
      if (!populated(db?.quests)) say('reason', lead('The quest chain is unknown.', needQuestDatabase('Questie')), armory ? '' : out.reason)
      else if (!hasHistory) say('reason', lead('Completed steps are unknown.', history()), out.reason)
      break
    case 'character':
      if ((!args.section || args.section === 'questieCompleted') && !hasHistory && !armory) {
        out.questieCompleted = null
        say('why', lead('Completed quests are unknown.', history()))
      }
      if (args.section === 'questieCompleted' && armory) say('why', history())
      if (args.section === 'savedRecipes' && !char?.savedRecipes) {
        if (populated(current?.recipes)) say('why', 'ForeverLink already read your learned recipes. Use professions with view recipes.')
        else say('why', need('DungeonsForeverProf', 'Open a crafting profession window and /reload to save recipes.' + steps('recipes', 'save')))
      }
      if (armory) break
      if ((!args.section || args.section === 'bags') && !Array.isArray(sections?.bags?.data?.items) && !populated(char?.bags))
        capture('ForeverLink', 'Log in to this character with ForeverLink enabled.' + readAgain(current), 'Bags')
      if (args.section === 'bank' && out.bank?.status === 'unknown')
        capture('ForeverLink', visitBank, 'Personal bank')
      break
    case 'attunements':
      if (!context?.attune) say('reason', lead('Attunement progress is unknown.', need('Attune', attuneStep)))
      if (out.key_items?.some(row => row.owned == null)) say('key_items_why', armory ? '' : bindings())
      break
    case 'reputation_plan':
      if (out.status === 'unknown' && !out.factions) say('reason', need('DungeonsForeverFaction'), !armory && 'For standing, use journal with view standing.')
      else if (out.factions?.length && !snapshot?.rep_quests?.length && out.factions.some(row => !row.quests?.length)) {
        const text = need('DungeonsForeverFaction')
        if (out.factions.some(row => !row.quests)) say('reason', lead('Reputation quests are unknown.', text))
      }
      if (out.factions?.some(row => row.quests?.length)) {
        if (!hasHistory) say('why', lead('Completed quests are unknown.', history()))
        // The addon's own bag and bank captures count materials, so another addon is not needed.
        if (out.factions.some(row => row.quests?.some(q => q.requirements.some(r => r.owned == null))))
          capture('ForeverLink', visitBank, 'Owned materials')
      }
      break
    case 'next_steps':
      if (out.groups?.some(group => group.steps.some(step => step.kind === 'turn_in'))) {
        if (!populated(snapshot?.quest_rewards)) say('why', lead('Item and reputation rewards are unknown.', need('DungeonsForeverQuest')))
        if (!populated(db?.quests)) needQuestDatabase()
      }
      if (out.byLevel && !out.byLevel.zones && !hints.length) say('why', lead('Quest zones are unknown.', needQuestDatabase()))
      if (char && !out.count && !context?.attune && !out.byLevel) need('Attune', attuneStep)
      break
    case 'income':
      if (armory) {
        delete out.ledger
        say('reason', need('Journalator'))
        break
      }
      if (out.status === 'unknown' && ledgerSteps.has(out.ledger?.status)) {
        const text = need('Journalator', ledgerStep, 'it has recorded nothing on this character yet.')
        if (['not_installed', 'not_saved'].includes(out.ledger.status)) say('reason', text)
        // Another trace of the addon outranks the missing save.
        if (out.ledger.status === 'not_installed' && detected('Journalator')) out.ledger.status = 'nothing_recorded'
      }
      if (!out.runs) say('runs_why', need(detected('DungeonsForever') ? 'DungeonsForever' : 'NovaInstanceTracker',
        'Enter and leave a dungeon on this character, then /reload.' + steps('dungeon'), 'no dungeon visit is saved for this character.'))
      break
    case 'net_worth':
      if (args.focus === 'cash') {
        if (out.cash_copper === null) say('why', 'Gold has not been read yet.' + readAgain(current))
      } else {
        if (!char) say('reason', out.cash_copper != null && 'Cash only. Inventory value is unknown.', bindings())
        else if (out.inventory_copper == null) say('inventory_why', bindings())
        if (out.unpriced_item_types) prices()
        if (out.goal && out.goal.avg_daily_net_copper == null) ledger()
      }
      break
    case 'farm_report':
      if (out.totals.missing && !out.why.includes('Journalator')) say('why', out.why, need('Journalator', ledgerStep, 'it has no entries for this character.'))
      if ([...out.sessions, ...out.shortSessions].some(s => s.unpricedItemTypes)) prices()
      break
    case 'raid_ready': {
      if (out.pet?.family && !out.pet.possibleAbilities) Object.assign(out.pet, {possibleAbilities: null, why: lead('Family abilities are unknown.', need('Tamed'))})
      const missingKey = a => a?.item && a.owned == null
      if (missingKey(out.attunement) || (!out.raid && out.raids?.some(r => missingKey(r.attunement)))) say('why', lead('Key ownership is unknown.', bindings()))
      break
    }
    case 'loadout_audit':
      if (out.status === 'known' && (sections?.player?.data?.class ?? char?.job) === 'HUNTER') {
        if (!populated(snapshot?.knowledge?.rotations)) say('why', lead('Missing and unlearned abilities were not fully checked.', need('DungeonsForeverClass')))
        if (!snapshot?.knowledge?.spells?.length) {
          const text = lead('Unlearned abilities were not checked.', need('DungeonsForeverSpell'))
          if (!out.why) say('why', text)
        }
      }
      break
    case 'talents':
      if (out.groups?.some(g => g.trees.length === 1 && g.trees[0].talents.length)) say('why', lead('Talents are not split into trees.', need('DungeonsForeverClass')))
      break
    case 'pvp_status':
      if (Number.isFinite(out.rank) && !out.nextRank && !populated(snapshot?.knowledge?.ranks))
        say('why', lead('Points for the next rank are unknown.', need('DungeonsForeverPvP')))
      break
  }
  // Without an addon connection, every other gap has the same single cause.
  if (armory && !armoryAnswers.has(name) && (out.status !== 'known' || (name === 'character' && !args.section) || ['raid_ready', 'summary', 'talents'].includes(name))) {
    needHelper()
    const text = `${needsHelper}. ${armoryData}` + steps('helper_install')
    for (const section of ['bags', 'bank', 'mail']) if (out[section]?.status === 'unknown' && args.section === section) out[section].why = text
    if (out.recipes?.status === 'unknown') out.recipes.reason = text
    if (out.legacy?.status === 'unknown') {
      const {challenges, rewardTrack, ...legacy} = out.legacy
      out.legacy = {...legacy, reason: text, ...(challenges?.status === 'unknown' ? {challenges: {...challenges, reason: text}} : {}),
        ...(rewardTrack?.status === 'unknown' ? {rewardTrack: {status: 'unknown', why: text}} : {})}
    }
    if (out.status === 'unknown' && ![out.reason, out.why].some(value => value?.startsWith(needsHelper) || value?.includes(armoryData))) {
      out.reason = text
      delete out.why
    }
  }
  // Before the first character arrives, no optional addon can be the reason. Its own step comes after the login.
  if (!char && !current && !armory && !armoryAnswers.has(name) && (out.status === 'unknown' || hints.length)) {
    const key = out.reason || !out.why ? 'reason' : 'why'
    out[key] = [firstData, out[key]].filter(Boolean).join(' ')
    hints.unshift({addon: 'ForeverLink', action: 'capture', step: firstData, unlocks: 'Your character'})
  }
  // A missing name index only affects an English read if a client label survived untranslated.
  if (args.lang !== 'zh' && char && !hints.length) {
    const untranslated = label => /[\u3400-\u9fff]/.test(label)
    if (name === 'character') {
      if (untranslated(out.location?.location?.zone)) need('Leatrix_Maps')
      if (['bags', 'bank', 'mail'].includes(args.section) && out[args.section]?.items?.some(row => untranslated(row.name)))
        need('EnglishLinks')
    }
    if (name === 'gear_upgrades' && out.slots?.some(slot => slot.upgrades?.some(row => untranslated(row.source))))
      need('DungeonsForeverGear')
    if (name === 'reputation' && out.factions?.some(row => untranslated(row.faction))) need('AtlasLootClassic_Factions')
    if ((name === 'dungeon_log' && out.events.some(e => ['bosskill', 'encounter'].includes(e.kind) && untranslated(e.name))) ||
        (name === 'my_combat' && out.encounters?.some(e => untranslated(e.encounter))) ||
        (name === 'raid_combat' && untranslated(out.encounter?.name))) need('AtlasLootClassic_DungeonsAndRaids')
  }
  if (hints.length) out.addonHint = hints[0]
  if (hints.length > 1) out.additionalAddonHints = hints.slice(1)
}
