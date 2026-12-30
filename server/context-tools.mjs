import {completedQuests} from './journals.mjs'
import {englishQuest, englishStanding, factionName, placeName} from './name-catalog.mjs'
import {blockedInstance, blockedQuest, classicOrigin, closedQuest, questOrigin, questRule, foreverRaids, gateBeforeOpen, instanceInfo, raidGateFor, raidSummary} from './forever-content.mjs'
import { characterCashObservation, characterCurrencies, characterLevelObservation, defaultCharacter, feedStatus, loadedAddonVersion, locationObservation, englishItem, itemNames, mailboxCapture, ownAuctionData, ownListingPricer, pendingAuctionSales, priceBook, restedXpGuide, turnoverFor, vendorFacts } from './live-tools.mjs'
import { gearUpgrades } from './gear-tools.mjs'
import {auctionPurchases} from './auction-purchases.mjs'
import {canTrade} from './feasibility.mjs'
import {recordedGold} from './histories.mjs'
import {ownedCounter, sumKnown, unboundStock} from './known.mjs'
import {saleCutPercent} from './auction-deposits.mjs'
import { primeQuestIndex, questAllowedFor, questsSeen } from './quest-tools.mjs'
import {readAgain, steps} from './player-steps.mjs'

const DAY = 86400
const HOUR = 3600
const KEY_NAMES = {12344: 'Seal of Ascension', 12219: 'Unadorned Seal of Ascension',
  16309: 'Drakefire Amulet', 11000: 'Shadowforge Key', 13704: 'Skeleton Key', 7146: 'The Scarlet Key'}
const STANDINGS_ZH = ['仇恨', '敌对', '冷淡', '中立', '友善', '尊敬', '崇敬', '崇拜']
const WINDOW_LIMIT = 5
const iso = t => Number.isFinite(t) ? new Date(t * 1000).toISOString() : null
const copper = v => Number.isFinite(v) ? Math.round(v) : null
const sum = (rows, get) => rows.reduce((n, row) => n + (get(row) ?? 0), 0)
const pageSize = args => Math.min(25, Math.max(1, Math.floor(args.limit || 12)))
const offset = args => Math.max(0, Math.floor(args.offset || 0))
const limit = (rows, args) => rows.slice(offset(args), offset(args) + pageSize(args))
const latest = (...times) => times.filter(t => Number.isFinite(Date.parse(t))).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null
const term = v => String(v || '').trim().toLowerCase()
const language = {type: 'string', enum: ['zh', 'en'], description: 'Item and place name language. Defaults to English.'}

const tool = (name, title, description, extra = {}) => ({
  name, title, description,
  inputSchema: {type: 'object', additionalProperties: false, properties: {
    id: {type: 'string', description: 'Owner character ID from summary. Omit for the owner.'},
    lang: language,
    limit: {type: 'integer', minimum: 1, maximum: 25, description: 'Maximum rows per main list. Default 12.'},
    ...extra,
  }},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
})

const page = {type: 'integer', minimum: 0, description: 'Skip this many rows in the main list.'}
export const contextTools = [
  tool('net_worth', 'Net worth', 'Estimate the owner’s cash, last seen own auction buyouts, and unbound inventory using observed auction prices and vendor values. Shows captured currency balances, the private gold goal and a seven-day ledger ETA.'),
  tool('income', 'Income and expenses', 'Read the owner’s 30-day gold ledger. Shows income and costs by kind, UTC day, and play session, with cash per hour for measured instance windows and the five-entry lockout window.'),
  tool('attunements', 'Attunements and keys', 'Read saved attunement completion, the next steps and their IDs and locations, and owned key items such as the Seal of Ascension. Use search or offset to browse.', {
    search: {type: 'string', description: 'Match an attunement name, group or ID.'}, offset: page,
  }),
  tool('reputation_plan', 'Reputation plan', 'Find observed faction standing and reputation to the next level. Shows applicable turn-ins, reputation gains or losses, owned requirements and observed auction quotes.', {
    faction: {type: 'string', description: 'Match a faction name or numeric ID.'}, offset: page,
    repeatable_only: {type: 'boolean', description: 'Show only quests Questie marks repeatable.'},
  }),
  tool('next_steps', 'Next steps by zone', 'Rank ready quest turn-ins, reputation quests, gear upgrades and attunement steps by the owner’s goals, grouped by zone or instance.'),
]
export const contextToolNames = new Set(contextTools.map(t => t.name))

// The amulet is worn or carried. Every other item here can sit on the key ring.
const NECK = 16309
// One owned item counts even when a place is unread: "owned" is then the least the character has.
export const ownsKey = own => item => {
  const {owned, atLeast} = own(item, {key: item !== NECK})
  return owned ?? atLeast
}

function makeNames(snapshot, char, c, args, db, gear) {
  const names = itemNames(c, char, args)
  const list = snapshot.auctionItems
  return id => args.lang === 'en'
    ? englishItem(db, id, names[id], list?.itemNames?.[id], db?.items?.[id]?.n, gear?.items?.[id]?.[0], KEY_NAMES[id], list?.itemNamesZh?.[id]) || null
    : list?.itemNamesZh?.[id] || db?.items?.[id]?.zn || gear?.items?.[id]?.[0] || names[id] ||
      list?.itemNames?.[id] || db?.items?.[id]?.n || KEY_NAMES[id] || null
}

function quote(book, item) {
  const p = book[item]
  return p?.copper > 0 && !p.stale ? p : null
}

// What the goods bring for certain enough to say "at least": the vendor price, or the auction price after the cut for
// the units that the known sales rate sells within this many days. An asking price alone proves nothing.
const PROVEN_DAYS = 7
function provenGoods({lots, stock, own, book, vendor, now}) {
  const left = new Map()
  let vendorCopper = 0, auctionCopper = 0
  const add = (item, units, house, asked) => {
    const key = house + ':' + item, sell = vendor[item]?.sell > 0 ? vendor[item].sell : 0
    const p = quote(book, item), seen = p && (!p.house || p.house === house) ? p.copper : null
    if (!left.has(key)) left.set(key, Math.floor((turnoverFor(own, item, house, now, null, seen ? p : null).salesPerDay ?? 0) * PROVEN_DAYS))
    const sold = own.results.filter(r => r.item === item && r.house === house && r.status === 'sold' && r.gross > 0 && r.quantity > 0).map(r => r.gross / r.quantity)
    const price = Math.min(...[asked, seen ?? (sold.length ? Math.min(...sold) : null)].filter(value => value > 0))
    // Without a quote or an own sale the asking price is the only price known.
    const net = seen || sold.length ? price * (1 - saleCutPercent[house] / 100) : 0
    const sells = net > sell ? Math.min(units, left.get(key)) : 0
    left.set(key, left.get(key) - sells)
    auctionCopper += sells * net
    vendorCopper += (units - sells) * sell
  }
  for (const {item, quantity, house, unitCopper, bidOnly} of lots) if (!bidOnly) add(item, quantity, house, unitCopper)
  for (const [item, units] of stock) if (canTrade(vendor[item]) !== false) add(item, units, 'faction', null)
  return {vendor_copper: Math.round(vendorCopper), auction_copper: Math.round(auctionCopper)}
}

function netWorth({snapshot, live, ctx, char, c, now, args, name, book, stock}) {
  const [cash, cashAt, cashSource] = characterCashObservation(snapshot, char, c)
  const own = ownAuctionData(live, char?.id ?? args.id, c, snapshot, char, now), {houses} = own
  const active = Object.fromEntries(Object.entries(houses).filter(([, h]) => h.at <= now && h.at > now - 2 * DAY))
  const lotPrice = ownListingPricer(live, char?.id ?? args.id, c, snapshot, char, now)
  const lots = Object.entries(active).flatMap(([house, h]) => h.items.map(r => ({...r, house, ...(r.buyout === 0 ? {bidOnly: true} : lotPrice(r, house, h.at))})))
  // A lot without a buyout sells for its highest bid, which nobody knows yet. It is left out, never worth 0.
  const bidOnly = lots.filter(r => r.bidOnly).length, priced = lots.filter(r => !r.bidOnly)
  const unknownLots = priced.filter(r => r.lotCopper === null).length
  const auctions = Object.keys(active).length && !unknownLots && !(bidOnly && !priced.length) ? sum(priced, r => r.lotCopper) : null
  const vendor = vendorFacts(c, char, snapshot)
  let unpriced = 0
  const items = []
  for (const [item, qty] of ctx.bindings ? stock : []) {
    if (canTrade(vendor[item]) === false) continue
    const p = quote(book, item)
    const unit = p?.copper ?? vendor[item]?.sell
    if (!(unit > 0)) {
      unpriced++
      continue
    }
    items.push({item, name: name(item), qty, value_copper: copper(unit * qty),
      source: p?.source ?? (vendor[item].sellObserved ? 'vendor sell' : 'catalog vendor price (unconfirmed)'), ...(p ? {quote_kind: p.kind, quote_as_of: p.seen ?? p.day ?? null} : {})})
  }
  const inventory = ctx.bindings ? sum(items, x => x.value_copper) : null
  // Without the cash there is no net worth to name. Without another part the total is the least it can be.
  const mailGold = mailboxCapture(c, now)?.money || 0
  const {known, missing} = sumKnown({cash, auctions, inventory, ...(mailGold ? {mail: mailGold} : {})})
  const total = missing.includes('cash') ? null : known
  const goods = provenGoods({lots, stock: ctx.bindings ? stock : [], own, book, vendor, now})
  const proven = total === null ? null : cash + mailGold + goods.vendor_copper + goods.auction_copper
  const least = total !== null && (missing.length > 0 || bidOnly > 0 || proven < total)
  const goal = snapshot.goals || {}
  const target = goal.gold_target_copper > 0 ? goal.gold_target_copper : null
  const remaining = target != null && proven != null ? Math.max(0, target - proven) : null
  const {source, entries, days, daily} = ledgerView({ctx, c, now})
  const today = Math.floor(now / DAY)
  const week = days ? days.filter(d => d.day > today - 7).map(d => ({day: d.day, gold_copper: sum(Object.values(d.kinds), n => n)}))
    : entries.filter(e => e.t > now - 7 * DAY).map(e => ({...e, day: Math.floor(e.t / DAY)}))
  const average = week.length ? sum(week, e => e.gold_copper) / 7 : null
  return {
    as_of: latest(cashAt, ctx.saved_at?.bindings, days ? iso(daily.at) : ctx.saved_at?.ledger,
      ...Object.values(active).map(h => iso(h.at))),
    cash_copper: copper(cash), cash_as_of: cashAt, cash_source: cashSource,
    auctions_copper: copper(auctions), ...(unknownLots ? {auctions_unknown_lots: unknownLots,
      auctions_why: 'The stack price of these listings could be per unit or in total, and nothing dated settles it.'} : {}),
    ...(bidOnly ? {auctions_bid_only_lots: bidOnly, auctions_bid_only_why: 'These listings have no buyout price. Their worth is unknown and not in the total.'} : {}), auctions_as_of: Object.fromEntries(Object.entries(houses).map(([k, h]) => [k, iso(h.at)])),
    ...(mailGold ? {mail_gold_copper: mailGold} : {}),
    inventory_copper: inventory, inventory_as_of: ctx.saved_at?.bindings ?? null,
    inventory: ctx.bindings ? limit(items.sort((a, b) => b.value_copper - a.value_copper), args) : null,
    unpriced_item_types: ctx.bindings ? unpriced : null, total_copper: total, total_basis: 'asking_prices',
    proven: proven === null ? null : {copper: proven, ...goods, window_days: PROVEN_DAYS,
      why: `Give this figure first and measure any gold target from it. Cash, vendor value, and auction value after the cut only for what the recent sales rate sells in ${PROVEN_DAYS} days. The rest of total_copper is asking prices, which nobody may pay.`},
    ...(missing.length ? {total_missing: missing, total_why: total === null ? 'The cash was not read, so there is no total.' : 'A lower bound: the parts in total_missing were not read and are not in it.'} : {}),
    goal: target == null ? null : {target_copper: target, remaining_copper: remaining,
      basis: 'proven', percent: proven == null ? null : Math.round(1000 * proven / target) / 10, deadline: goal.deadline ?? null,
      ...(least ? {lower_bound: true, lower_bound_why: 'Counted from proven.copper, so at least this percent is reached and at most remaining_copper is left.'} : {}),
      avg_daily_net_copper: copper(average), eta_days: remaining === 0 ? 0
        : remaining != null && average > 0 && (days || !ctx.ledger.unreadable_archives) ? Math.round(remaining / average * 100) / 100 : null,
      ledger_days_with_events: source || week.length ? new Set(week.map(e => e.day)).size : null},
    notes: 'total_copper values listings and items at asking prices, not at what they will bring. The goal and its ETA use proven.copper. Each place counts from its newest read, and inventory_as_of dates the binding record. Inventory includes only unbound stacks with a price. ETA divides observed seven-day net by seven.',
  }
}

function runWindow(runs, now) {
  if (!runs) return null
  const times = runs.entries.filter(r => r.counts_toward_window !== false && r.enter > now - HOUR && r.enter <= now)
    .map(r => r.enter).sort((a, b) => a - b)
  const complete = runs.unattributed_until ? runs.unattributed_until <= now : runs.window?.complete !== false
  return {entries: times.length, complete, minutes_until_next_slot: !complete ? null
    : times.length < WINDOW_LIMIT ? 0 : Math.ceil((times.at(-WINDOW_LIMIT) + HOUR - now) / 60)}
}

// First addon release that sends its own daily totals from Journalator.
const DAILY_TOTALS_ADDON = '0.4.61'
const LEDGER_SOURCE = {helper: 'Journalator entries read by the ForeverLink helper', addon: 'Journalator daily totals from the ForeverLink addon'}
const ledgerReason = {unreadable: 'Journalator’s records could not be read.', not_installed: 'Income history needs the Journalator addon.',
  not_saved: 'No saved game data has reached ForeverLink yet.',
  nothing_recorded: 'Journalator is installed, but it has recorded nothing on this character yet.', no_entries_for_character: 'Journalator has no recent entries for this character.',
  empty: 'Journalator has no entries from the last 30 days.',
  unmatched: 'No Journalator entry was matched to this character. Income is unknown, not zero.'}

// The totals that the addon counted itself. Released helpers cannot match the rows of current Journalator versions.
function addonLedger(c, now) {
  const row = c?.sections?.ledgerDays
  if (!row || !(row.eventTime > now - 30 * DAY) || c.unavailable?.ledgerDays?.eventTime >= row.eventTime) return null
  const {from, recorded, days} = row.data
  const first = Math.floor(now / DAY) - 29
  return {at: row.eventTime, from: Math.max(from, first * DAY), recorded, unread: row.data.unread, whole: from <= first * DAY,
    days: days.filter(d => d.day >= first && d.day * DAY <= now)}
}

// One source per answer, never the sum of both. The helper's entries carry more detail, so they win when they are complete.
export function ledgerView({ctx, c, now}) {
  const {ledger, saved_at} = ctx
  const entries = (ledger?.entries || []).filter(e => e.t >= now - 30 * DAY && e.t <= now).sort((a, b) => a.t - b.t)
  const helper = !!ledger && !ledger.unreadable_archives && (entries.length > 0 || !!ledger.observed_from && ledger.other_entries === 0)
  const daily = addonLedger(c, now)
  // A helper can match old rows and drop every newer one. Then the addon has a day that the save should also have.
  const last = Math.floor((entries.at(-1)?.t ?? 0) / DAY)
  const saved = Date.parse(saved_at?.ledger) / 1000
  const missed = daily?.days.some(d => d.day > last && (!entries.length || (d.day + 1) * DAY <= saved))
  if (helper && !missed) return {source: 'helper', entries, days: null, daily}
  if (daily && (daily.days.length || daily.recorded || daily.whole)) return {source: 'addon', entries: [], days: daily.days, daily}
  return {source: null, entries, days: null, daily}
}

// Why there is no total, or what a total cannot show. The detail adds to ledgerReason and never repeats it.
// addAddonHints names the addon and carries the in-game step.
function ledgerNote({ctx, c}, {source, daily}) {
  const {ledger, saved_at} = ctx
  const covers = daily && {covers_from: iso(daily.from), covers_until: iso(daily.at)}
  if (source === 'addon') return {status: daily.days.length ? 'daily_totals' : 'empty', ...covers,
    detail: (daily.days.length ? '' : 'Journalator was read in the game. That is a measured zero. ') +
      'The ForeverLink addon added up Journalator’s entries by UTC day and type. Daily totals cannot show play sessions, items, single transactions or income per dungeon run.' +
      (daily.whole ? '' : ' Days before covers_from are not included.') +
      (daily.unread ? ` ${daily.unread} entries had an amount that could not be read. They are not in the totals.` : '')}
  if (source === 'helper') return ledger.entries?.length ? undefined
    : {status: 'empty', detail: 'The Journalator save was read. That is a measured zero.'}
  if (daily) return {status: 'nothing_recorded', ...covers,
    detail: 'It counts from the first sale, loot or cost.'}
  if (c?.unavailable?.ledgerDays) return {status: 'unreadable', detail: 'Journalator is running. Income is unknown, not zero. Journalator’s own window has the totals.'}
  if (ledger?.unreadable_archives) return {status: 'unreadable', detail: 'Part of the saved Journalator archive could not be read, so totals are incomplete.'}
  if (!saved_at) return {status: 'not_saved', detail: 'Type /reload in game, then ask again.' + steps(!c && 'login', 'save')}
  if (!ledger && !saved_at.ledger) return {status: 'not_installed', detail: 'Journalator records only while it is enabled, so earlier income cannot be recovered.'}
  if (ledger?.other_entries > 0) return {status: 'no_entries_for_character', otherEntries: ledger.other_entries,
    detail: 'The entries from the last 30 days carry other character names.'}
  if (!ledger?.observed_from) return {status: 'nothing_recorded', detail: (Date.parse(saved_at.ledger) ? `Its save was found and was read at ${saved_at.ledger}. ` : '') + 'It counts from the first sale, loot or cost.'}
  const version = loadedAddonVersion(c)
  const current = version && version.localeCompare(DAILY_TOTALS_ADDON, 'en', {numeric: true}) >= 0
  return {status: 'unmatched', detail: 'The Journalator save was found and read. ' +
    (current ? 'Log in on this character with Journalator enabled, wait a minute and ask again.' + steps('enable:Journalator')
      : `Update the ForeverLink addon to ${DAILY_TOTALS_ADDON} or later and log in on this character. It then reads Journalator’s totals in the game, including days already recorded.` + steps('update_addon')) +
    ' Journalator’s own window also has the totals.'}
}

// Without Journalator, the auction mail that ForeverLink read still has the exact prices paid and received.
function auctionMoney({ctx, c, now, args, db, zh}) {
  const section = c?.sections?.auctionResults
  const bought = auctionPurchases(c, {context: ctx}, now)
  const sold = (section?.data?.items ?? []).filter(r => r.status === 'sold' && r.net > 0 && r.at >= now - 30 * DAY && r.at <= now)
  if (!bought.length && !sold.length) return {}
  const paid = bought.filter(r => r.pricePaid)
  const row = r => ({at: iso(r.at), item: r.item, name: zh ? db?.items?.[r.item]?.zn ?? r.name : englishItem(db, r.item, r.name), quantity: r.quantity ?? null})
  const newest = rows => limit([...rows].sort((a, b) => b.at - a.at), args)
  return {auctionMail: {src: 'ForeverLink/auctionResults', as_of: iso(section?.eventTime),
    paidCopper: sum(paid, r => r.pricePaid), receivedCopper: sum(sold, r => r.net), includesReturnedDeposits: true,
    purchases: newest(bought).map(r => ({...row(r), pricePaid: r.pricePaid})), sales: newest(sold).map(r => ({...row(r), net: r.net})),
    ...(bought.length > paid.length ? {withoutPrice: bought.length - paid.length} : {}),
    note: 'From auction letters ForeverLink read in the last 30 days, with the exact price paid. Letters opened before ForeverLink was installed are missing, so this is not all income or spending.'}}
}

function income({ctx, c, now, args, db, zh}) {
  const view = ledgerView({ctx, c, now})
  const {entries, days} = view
  const ledgerKnown = view.source !== null
  const note = ledgerNote({ctx, c}, view)
  const ledgerAt = days ? iso(view.daily.at) : ctx.saved_at?.ledger ?? (!ledgerKnown && view.daily ? iso(view.daily.at) : null)
  // An unreadable archive can still leave some entries.
  const seen = ledgerKnown || entries.length > 0
  const byKind = {}
  const byDay = new Map()
  const sessions = []
  for (const e of entries) {
    byKind[e.kind] = (byKind[e.kind] ?? 0) + e.gold_copper
    const day = iso(e.t).slice(0, 10)
    if (!byDay.has(day)) byDay.set(day, {day, net_copper: 0, by_kind: {}})
    const daily = byDay.get(day)
    daily.net_copper += e.gold_copper
    daily.by_kind[e.kind] = (daily.by_kind[e.kind] ?? 0) + e.gold_copper
    if (!sessions.length || e.t - sessions.at(-1).end > 30 * 60) sessions.push({start: e.t, end: e.t, net_copper: 0, entries: 0})
    const session = sessions.at(-1)
    session.end = e.t
    session.net_copper += e.gold_copper
    session.entries++
  }
  for (const {day, kinds} of days ?? []) {
    byDay.set(day, {day: iso(day * DAY).slice(0, 10), net_copper: sum(Object.values(kinds), n => n), by_kind: kinds})
    for (const [kind, copper] of Object.entries(kinds)) byKind[kind] = (byKind[kind] ?? 0) + copper
  }

  const runs = (ctx.runs?.entries || []).filter(r => r.enter >= now - 30 * DAY && r.enter <= now)
    .sort((a, b) => b.enter - a.enter)
  const measured = runs.filter(r => r.leave > r.enter && r.leave <= now)
  const runTotals = new Map()
  for (const e of entries) {
    const r = measured.find(r => e.t >= r.enter && e.t < r.leave)
    if (r) runTotals.set(r, (runTotals.get(r) ?? 0) + e.gold_copper)
  }
  return {
    as_of: latest(ledgerAt, ctx.saved_at?.runs, ctx.saved_at?.nit, iso(ctx.runs?.owner_observation_at)),
    ledger_as_of: ledgerAt, runs_as_of: latest(ctx.saved_at?.runs, ctx.saved_at?.nit, iso(ctx.runs?.owner_observation_at)),
    status: ledgerKnown ? 'known' : 'unknown', ...(ledgerKnown ? {ledger_source: LEDGER_SOURCE[view.source]} : {}),
    ...(note ? {ledger: note, ...(ledgerReason[note.status] ? {reason: ledgerReason[note.status]} : {})} : {}),
    net_copper: ledgerKnown ? sum(Object.values(byKind), n => n) : null,
    by_kind: seen ? byKind : null, by_day: seen ? limit([...byDay.values()].reverse(), args) : null,
    repair_cost_copper: ledgerKnown ? 0 - (byKind.Repairing ?? 0) - (byKind.VendorRepairs ?? 0) : null,
    taxi_cost_copper: ledgerKnown ? 0 - (byKind.Taxis ?? 0) : null,
    sessions: days || !seen ? null : limit(sessions.reverse(), args).map(s => ({...s, start: iso(s.start), end: iso(s.end)})),
    // Without a run tracker, visits are unknown. A tracker with no visits is a measured empty list.
    runs: !ctx.runs ? null : limit(runs, args).map(r => {
      const duration = r.leave <= now && r.leave > r.enter ? r.leave - r.enter : null
      const covered = view.source === 'helper' && Number.isFinite(ctx.ledger.observed_from) && ctx.ledger.observed_from <= r.enter
      const net = covered && duration ? (runTotals.get(r) ?? 0) : null
      return {instance: zh ? r.instance : placeName(db, r.instance, r.instanceID, 'instances'), enter: iso(r.enter), leave: iso(r.leave), net_copper: net,
        copper_per_hour: net != null ? copper(net * HOUR / duration) : null}
    }),
    ...(ledgerKnown ? {} : auctionMoney({ctx, c, now, args, db, zh})),
    window: runWindow(ctx.runs, now), unreadable_archives: ctx.ledger?.unreadable_archives ?? null,
    notes: 'Sessions use a 30-minute gap between ledger events. Instance rates use observed cash flows during recorded enter and leave times.',
  }
}

function attuneStep(step, ctx, name, zh) {
  const {nameZh, locationZh, ...row} = step
  const item = String(row.type).toLowerCase() === 'item' && row.wowhead
  return {...row, name: (zh && nameZh) || (item && name(item)) || row.name,
    location: (zh && locationZh) || row.location,
    ...(item ? {owned: ctx.own ? ownsKey(ctx.own)(item) : null} : {})}
}

function catalogAttunement(a, db, snapshot) {
  const entry = instanceInfo(a.name) ?? instanceInfo(a.nameZh)
  const identifiers = (a.next || []).map(s => s.wowhead)
  const catalog = db?.source === 'QuestieDB (Forever) TOC data'
  return entry?.kind === 'dungeon' && entry.status === 'confirmed' && catalog &&
    (identifiers.some(id => db.quests?.[id] || db.items?.[id]) ||
     a.key_items?.some(id => db.items?.[id] || snapshot.quest_rewards &&
       Object.values(snapshot.quest_rewards).some(row => row.items?.includes(id))))
}

// A shared identifier is useful for navigation but cannot validate a requirement.
const attunementEvidence = {...classicOrigin, status: 'unverified_for_forever',
  why: 'Classic Attune and Wowhead IDs do not establish Forever requirements or costs.'}

function supportedAttune(a) {
  if ([a.name, a.nameZh].some(blockedInstance)) return false
  const raid = instanceInfo(a.name) ?? instanceInfo(a.nameZh)
  return raid?.attunement?.status !== 'not_required'
}

function attunements({ctx, args, name, zh, db, snapshot, now}) {
  const search = term(args.search)
  const list = (ctx.attune || []).filter(a => supportedAttune(a) &&
    [a.name, a.nameZh, a.group, a.id].some(s => term(s).includes(search)))
    .sort((a, b) => (b.group === 'KEYS' || b.group === 'RAIDS') - (a.group === 'KEYS' || a.group === 'RAIDS') ||
      (b.percent > 0 && b.percent < 100) - (a.percent > 0 && a.percent < 100) ||
      (a.percent === 100) - (b.percent === 100) || b.percent - a.percent)
  const raidAccess = foreverRaids.filter(r => !search || [r.name, ...r.aliases].some(n => term(n).includes(search)))
    .map(r => raidSummary(r, now, ownsKey(ctx.own)))
  return {as_of: latest(ctx.saved_at?.attune, ctx.saved_at?.bindings),
    attune_as_of: ctx.saved_at?.attune ?? null, inventory_as_of: ctx.saved_at?.bindings ?? null,
    // Raid access is published. Only Attune's save says what this character finished.
    status: !ctx.attune ? raidAccess.length ? 'partial' : 'unknown' : raidAccess.length || list.length ? 'known' : 'unknown',
    count: ctx.attune ? list.length : null, raid_access: raidAccess,
    attunements: !ctx.attune ? null : limit(list, args).map(a => {
      const evidence = attunementEvidence
      return {id: a.id, name: (zh && a.nameZh) || a.name, group: a.group, ...evidence,
        ...(a.group === 'RAIDS' && !evidence.forever_verified ? {addon_percent: a.percent} : {percent: a.percent}),
        next: (a.group === 'RAIDS' ? [] : a.next || []).filter(s => !blockedQuest(s.wowhead, s.name) && !blockedInstance(s.location))
          .slice(0, 4).map(s => ({...attuneStep(s, ctx, name, zh), ...classicOrigin})),
        ...(a.key_items ? {key_items: a.key_items} : {}), ...(a.hidden_in_addon ? {hidden_in_addon: true} : {})}
    }),
    key_items: Object.keys(KEY_NAMES).map(Number).map(item => ({item, name: name(item), owned: ownsKey(ctx.own)(item), ...classicOrigin})),
  }
}

function locateZone(db, zone, zh) {
  if (!zone) return null
  if (zh) return db?.zonesZh?.[zone] || zone
  return placeName(db, zone)
}

function npcInfo(snapshot, db, id, zh) {
  const n = db?.npcs?.[id]
  const saved = snapshot.rep_npcs?.[id]
  const place = n?.at?.[0] || saved?.place?.split(' · ')[0] || (saved?.map ? `Map ${saved.map}` : null)
  return {id, ...(n ? questOrigin(db) : classicOrigin), name: (zh && (n?.zn || saved?.name)) || n?.n || saved?.name || null,
    zone: locateZone(db, place, zh), x: n?.at?.[1] ?? saved?.x ?? null, y: n?.at?.[2] ?? saved?.y ?? null}
}

const factionSide = value => ({a: 'alliance', ally: 'alliance', h: 'horde'}[term(value)] ?? term(value))

function eligibleReputationQuests({snapshot, char, c, db}) {
  const completed = new Set(completedQuests(char, c, snapshot, db)?.ids)
  const player = c?.sections?.player?.data
  const level = player?.level ?? char.level
  const faction = factionSide(player?.faction ?? char.faction)
  const inLog = new Set((c?.sections?.quests?.data?.quests || []).map(q => q.id ?? q.questID))
  const questAllowed = questAllowedFor(db, char, c)
  const hints = new Map()
  for (const row of snapshot.rep_quests || []) {
    const side = factionSide(row.side)
    if ((side && side !== 'both' && side !== faction) || (row.level > 0 && !(level >= row.level))) continue
    for (const id of row.ids) {
      const earlier = hints.get(id)
      hints.set(id, earlier ? {...earlier, rep: {...earlier.rep, ...row.rep},
        requirements: earlier.requirements?.length ? earlier.requirements : row.requirements} : row)
    }
  }
  const ids = new Set(hints.keys())
  for (const id of primeQuestIndex(db, false)?.repIds || []) ids.add(id)
  const eligible = new Map(), closed = new Map(), seen = questsSeen(c), known = completedQuests(char, c, snapshot, db)
  const quests = primeQuestIndex(db, false)?.quests
  for (const id of ids) {
    const info = db?.quests?.[id]
    if (completed.has(id) && !info?.repeatable) continue
    // Not open in Forever, and the game never showed it to this character.
    const shut = !seen.has(id) && !completed.has(id) && closedQuest(id)
    if (shut) {
      if (shut.content) closed.set(id, {info, rep: {...Object.fromEntries(info?.rp || []), ...hints.get(id)?.rep}})
      continue
    }
    if (!inLog.has(id) && info?.ex?.some(q => completed.has(q))) continue
    if (info && (!questAllowed(id) || (info.rl > 0 && !(level >= info.rl)) ||
        (info.maxl > 0 && !(level <= info.maxl)))) continue
    const hint = hints.get(id)
    const rep = {...Object.fromEntries(info?.rp || []), ...hint?.rep}
    // Steps that must come first. Only known when the completed quests are.
    const missing = !known || inLog.has(id) || seen.has(id) ? [] : [...(info?.pg || []).filter(q => !completed.has(q)),
      ...(info?.p1?.length && !info.p1.some(q => completed.has(q)) ? info.p1.slice(0, 1) : [])]
    eligible.set(id, {info, rep, hint, inLog: inLog.has(id), seen: seen.has(id) || completed.has(id),
      after: missing.map(q => ({quest: q, info: quests?.[q]}))})
  }
  eligible.closed = closed
  return eligible
}

// Named, so an assistant that finds them in another database knows they are not a tip.
function notOpenQuests(closed, faction, zh) {
  const names = [...closed ?? []].filter(([, q]) => q.rep[faction] > 0).map(([, {info}]) => (zh && info?.zn) || info?.n).filter(Boolean)
  return names.length ? {notOpenInForever: {count: names.length, examples: [...new Set(names)].slice(0, 12)}} : {}
}

function reputationPlan(view, eligible = eligibleReputationQuests(view)) {
  const {snapshot, ctx, c, args, db, name, book, zh} = view
  const savedAt = ctx.saved_at?.reputation
  const live = c?.sections?.rep
  const liveAt = iso(live?.eventTime)
  const saved = (ctx.reputation || []).map(f => [f, savedAt])
  const factions = new Map(saved.map(pair => [pair[0].id ?? pair[0].name, pair]))
  for (const f of live?.data?.factions || []) {
    const id = f.id || Number(Object.keys(snapshot.factions || {}).find(k => snapshot.factions[k] === f.name ||
      snapshot.factions_en?.[k] === f.name)) || null
    if (!factions.has(id ?? f.name) || (liveAt || '') >= (savedAt || '')) factions.set(id ?? f.name, [{...f, id}, liveAt])
  }
  const rows = []
  for (const [f, at] of factions.values()) {
    const displayFaction = zh ? snapshot.factions?.[f.id] || f.name : factionName(snapshot, db, f.id, f.name)
    if (args.faction && ![displayFaction, f.name, snapshot.factions?.[f.id], snapshot.factions_en?.[f.id], f.id]
      .some(v => term(v).includes(term(args.faction)))) continue
    const toNext = f.standing === 8 || !Number.isFinite(f.max) || f.max <= f.min ? null
      : Math.max(0, f.max - f.value)
    const matches = [...eligible].filter(([, q]) => {
      const reward = q.rep[f.id]
      if (args.repeatable_only && !q.info?.repeatable) return false
      return reward == null ? q.hint?.faction === f.id : reward > 0
    })
    matches.sort(([, a], [, b]) => Number(b.inLog) - Number(a.inLog) ||
      (b.rep[f.id] ?? 0) - (a.rep[f.id] ?? 0))
    // Asked about one faction, the player wants every quest left, not the first few.
    const quests = matches.slice(0, args.faction ? 25 : 5).map(([quest, {info, rep, hint, inLog, seen, after}]) => {
      const turnIn = (info?.f?.npc || hint?.finish || []).slice(0, 3).map(id => npcInfo(snapshot, db, id, zh))
      const client = db?.foreverQuests?.[quest]
      const requirements = (client?.requirements ?? hint?.requirements ?? []).map(r => [r, ctx.own(r.item, {key: false})]).map(([r, have]) => ({
        item: r.item, ...(client?.requirements ? {source: client.source, forever_verified:true} : classicOrigin),
        name: (zh && client?.requirements && r.nameZh) || name(r.item) || r.nameZh, qty: r.qty, owned: have.owned,
        ...(have.owned === null && have.atLeast ? {owned_at_least: have.atLeast} : {}),
        ah_unit_copper: quote(book, r.item)?.copper ?? null,
      }))
      const ready = requirements.length > 0 && requirements.every(r => (r.owned ?? r.owned_at_least ?? 0) >= r.qty)
      return {quest, ...questOrigin(db, seen), name: (zh && info?.zn) || info?.n || null, rep_per_turn_in: rep[f.id] ?? null, rep,
        zone: turnIn.find(n => n.zone)?.zone || locateZone(db, info?.z, zh), turn_in: turnIn,
        start_npc_ids: (info?.s?.npc || hint?.start || []).slice(0, 3), requirements: requirements.slice(0, 5),
        ...(requirements.length > 5 ? {requirementsTotal: requirements.length} : {}),
        ...(inLog ? {in_log: true} : {}), ...(after.length ? {first_do: after.slice(0, 3).map(({quest, info}) => ({quest, name: (zh && info?.zn) || info?.n || null}))} : {}),
        ...(info?.repeatable ? {repeatable: true} : {}),
        ...(ready ? {materials_owned: true} : {})}
    })
    const standing = (zh ? STANDINGS_ZH[f.standing - 1] : englishStanding(f.standing)) ?? f.label ?? f.standing
    rows.push({id: f.id, faction: displayFaction, standing, to_next: toNext, as_of: at ?? null, quests, ...(matches.length > quests.length ? {questsTotal: matches.length} : {}),
      ...(args.faction ? notOpenQuests(eligible.closed, f.id, zh) : {})})
  }
  // With no quest catalog at all, an empty list would claim that no quest gives this reputation.
  if (!snapshot.rep_quests?.length && !Object.keys(db?.quests ?? {}).length && !eligible.size) for (const row of rows) row.quests = null
  rows.sort((a, b) => (b.quests?.length ?? 0) - (a.quests?.length ?? 0) || a.faction.localeCompare(b.faction))
  const gate = !rows.length && args.faction && raidGateFor(args.faction)
  const pending = gate && gateBeforeOpen(gate.raid, gate.gate, view.now)
  if (pending) return {as_of: latest(savedAt, liveAt, ctx.saved_at?.bindings), status: 'not_yet_available',
    faction: gate.gate.faction, raid: gate.raid.name, available_from: pending.available_from,
    reason: pending.why, count: 0, factions: []}
  return {as_of: latest(savedAt, liveAt, ctx.saved_at?.bindings), status: rows.length ? 'known' : 'unknown',
    count: rows.length, ...(rows.some(row => row.quests?.length) ? {questRule: questRule(zh)} : {}), factions: limit(rows, args), collapsed_groups: live?.data?.collapsed?.slice(0, 12) || []}
}

const categoryOrder = ['gold', 'gear', 'rep', 'attunement']

function questRewardItems(snapshot, quest, name) {
  const reward = snapshot.quest_rewards?.[quest]
  return (reward?.items || []).slice(0, 6).map((item, i) => ({
    item, name: name(item), choice: i < reward.choice_count,
  }))
}

// Quest catalog zones that need a group or a queue, so they are not places to quest alone.
const groupZone = /stockade|deadmines|shadowfang keep|blackfathom|gnomeregan|razorfen|scarlet monastery|uldaman|zul'farrak|maraudon|atal'hakkar|sunken temple|blackrock (?:depths|spire)|stratholme|scholomance|dire maul|ragefire|wailing caverns|alterac valley|warsong gulch|arathi basin/i
const questLogStep = 'Log in on this character with ForeverLink enabled. The quest log is read automatically, then ask again.'

// Without a quest log, the level still places the character: zones with the most quests it can take
// now. Each attribute carries its own capture time, because they can come from different sessions.
function levelZones({snapshot, char, c, now, args, db, zh}) {
  const {level, level_as_of, level_source} = characterLevelObservation(char, c)
  if (!level) return null
  const player = c?.sections?.player
  const savedAt = snapshot?.savedUTC?.[char?.id?.split('-')[0] + '-BagBrother'] ?? null
  const attribute = (live, saved) => live ? {value: live, src: (player.source || 'ForeverLink') + '/player', as_of: iso(player.eventTime)}
    : saved ? {value: saved, src: 'SavedVariables:BagBrother', as_of: savedAt} : {value: null, as_of: null, why: 'Not captured.' + readAgain(c)}
  const race = attribute(player?.data?.race, char?.race)
  const place = locationObservation(c, args, now, db)
  const where = place?.location?.zone ? place.location : place?.position?.zone ? place.position : null
  const history = completedQuests(char, c, snapshot, db)
  const done = history ? new Set(history.ids) : null
  const quests = primeQuestIndex(db, false)?.quests
  const allowed = questAllowedFor(db, char, c)
  const zones = new Map()
  for (const [key, q] of Object.entries(quests ?? {})) {
    const id = Number(key)
    if (!q.z || q.repeatable || groupZone.test(q.z) || instanceInfo(q.z) || !(q.l >= level - 3 && q.l <= level + 2) || q.rl > level || q.maxl < level ||
        done?.has(id) || !allowed(id)) continue
    const row = zones.get(q.z) ?? {quests: 0, levels: [q.l, q.l]}
    zones.set(q.z, {quests: row.quests + 1, levels: [Math.min(row.levels[0], q.l), Math.max(row.levels[1], q.l)]})
  }
  return {basis: 'No quest log was captured, so this uses the level and the quest catalog.', level, level_as_of, level_source,
    race, class: attribute(player?.data?.class, char?.job), faction: attribute(player?.data?.faction, char?.faction),
    ...(where ? {lastLocation: {zone: where.zone, src: where.source, as_of: where.eventTime}} : {}),
    ...questOrigin(db),
    zones: quests ? [...zones].sort(([, a], [, b]) => b.quests - a.quests).slice(0, 5)
      .map(([zone, row]) => ({zone: locateZone(db, zone, zh), ...row})) : null,
    note: 'Zones with the most quests within 3 levels below and 2 above, for this race and class. ' +
      (done ? 'Completed quests are left out.' : 'Completed quests were not captured, so some may be done.') +
      (race.value ? '' : ' Quests limited to a race are left out, because the race is unknown.') +
      ' Dungeon quests are left out. Prerequisites are not checked.',
    nextAction: questLogStep + steps('reload')}
}

function nextSteps(view) {
  const {snapshot, ctx, char, live, c, now, args, db, gear, name, zh} = view
  const candidates = []
  const current = c?.sections?.quests
  const done = new Set(completedQuests(char, c, snapshot, db)?.ids)
  const eligible = eligibleReputationQuests(view)
  const plan = reputationPlan({...view, args: {lang: args.lang, limit: 25}}, eligible)
  const repByQuest = new Map(plan.factions.flatMap(f => (f.quests ?? []).map(q => [q.quest, q])))
  const readyQuests = (current?.data?.quests || []).filter(q => {
    const id = q.id ?? q.questID
    return !blockedQuest(id, q.title) && !blockedInstance(q.zone) &&
      (q.complete || q.readyForTurnIn) && !q.failed && (!done.has(id) || db?.quests?.[id]?.repeatable || q.readyForTurnIn)
  })
  const readyIds = new Set(readyQuests.map(q => q.id ?? q.questID))
  const rewardQuests = new Map()
  for (const quest of readyIds) {
    const followUp = db?.quests?.[quest]?.nx
    for (const item of snapshot.quest_rewards?.[followUp]?.items || []) {
      if (!rewardQuests.has(item)) rewardQuests.set(item, [])
      rewardQuests.get(item).push(followUp)
    }
  }
  const upgrades = gearUpgrades(gear, db, snapshot, live,
    {id: char.id, lang: args.lang, maxRequiredLevel: c?.sections?.player?.data?.level ?? char.level, perSlot: 2},
    now, char.id, rewardQuests)
  const gearOptions = (upgrades.slots || []).flatMap(slot => slot.upgrades || [])
  const gearByItem = new Map(gearOptions.map(u => [u.item, u]))
  for (const q of readyQuests) {
    const id = q.id ?? q.questID
    const info = db?.quests?.[id]
    const items = questRewardItems(snapshot, id, name)
    const rep = repByQuest.get(id)
    const rewards = {...Object.fromEntries(info?.rp || []), ...eligible.get(id)?.rep}
    const gold = copper(q.rewardMoney ?? q.gold_copper)
    const nextQuest = closedQuest(info?.nx) ? null : info?.nx
    const followUp = db?.quests?.[nextQuest]
    const followUpItems = questRewardItems(snapshot, nextQuest, name).map(item => {
      const upgrade = gearByItem.get(item.item)
      if (!upgrade) return item
      return {...item, item_level_gain: upgrade.gain, bis: upgrade.bis,
        ...(upgrade.current_unknown ? {current_unknown: true} : {})}
    })
    const values = [...(gold > 0 ? ['gold'] : []), ...(items.length || followUpItems.length ? ['gear'] : []),
      ...(Object.values(rewards).some(n => n > 0) ? ['rep'] : [])]
    candidates.push({kind: 'turn_in', quest: id, name: zh ? info?.zn || info?.n || q.title : englishQuest(db, id, q.title),
      where: rep?.zone || locateZone(db, db?.npcs?.[info?.f?.npc?.[0]]?.at?.[0] || info?.z || q.zone, zh),
      categories: values.length ? values : ['unknown'], rankValue: gold ?? 0,
      unlockGain: Math.max(...followUpItems.map(item => item.item_level_gain ?? -Infinity)),
      unlockBis: Math.min(...followUpItems.flatMap(item => Object.values(item.bis || {}))),
      value: {gold_copper: gold, items, ...(items.length ? {rewardOrigin: 'Addon rewards unverified for Forever'} : {}), rep: Object.keys(rewards).length ? rewards : null},
      ...(nextQuest ? {unlocks: {...questOrigin(db), quest: nextQuest, name: (zh && followUp?.zn) || followUp?.n || null,
        objective: ((zh && followUp?.zo) || followUp?.o || '').slice(0, 160) || null,
        rewards: followUpItems}} : {})})
  }
  for (const q of repByQuest.values()) {
    if (readyIds.has(q.quest)) continue
    candidates.push({kind: 'reputation', origin: q.origin, forever_verified: q.forever_verified, quest: q.quest, name: q.name, where: q.zone, categories: ['rep'],
      rankValue: q.rep_per_turn_in ?? 0, ready: q.materials_owned,
      value: {rep: q.rep, requirements: q.requirements}})
  }
  for (const a of (ctx.attune || []).filter(a => supportedAttune(a) && catalogAttunement(a, db, snapshot)))
    for (const raw of a.next.slice(0, 2)) {
    const s = attuneStep(raw, ctx, name, zh)
    if (blockedQuest(s.wowhead, s.name) || blockedInstance(s.location) ||
        (['Quest', 'Turn In'].includes(s.type) && readyIds.has(s.wowhead))) continue
    candidates.push({kind: 'attunement', ...attunementEvidence, name: s.name, where: s.location, categories: ['attunement'],
      rankValue: a.percent, value: {attunement: (zh && a.nameZh) || a.name, percent: a.percent,
        type: s.type, wowhead: s.wowhead, ...(s.cost_copper != null ? {cost_copper: s.cost_copper} : {}),
        ...(a.hidden_in_addon ? {hidden_in_addon: true} : {}), ...(s.owned != null ? {item: {item: s.wowhead, name: s.name, owned: s.owned}} : {})}})
  }

  for (const u of gearOptions) {
    if (readyIds.has(u.quest)) continue
    const q = u.chain?.next
    const source = zh ? u.source?.split(/[·：:]/, 1)[0]
      : u.source?.includes('|') ? u.source.split('|').at(-1).trim() : u.source?.split(/[·：:]/, 1)[0]
    const zone = q?.pickUpFrom?.[0]?.zone || q?.turnInTo?.[0]?.zone || db?.quests?.[u.quest]?.z ||
      (u.sourceKind === 'drop' ? source : null)
    candidates.push({kind: 'gear', ...classicOrigin, name: name(u.item) || u.name, where: locateZone(db, zone, zh), categories: ['gear'],
      rankValue: u.gain ?? -Infinity, value: {...(u.clientSource ? {clientSource:u.clientSource} : {}), ...(u.lootSource ? {lootSource:u.lootSource} : {}),
        item: {item: u.item, name: name(u.item) || u.name, item_level_gain: u.gain,
        ...(u.current_unknown ? {current_unknown: true} : {})}, source: u.source, ...(u.src ? {src: u.src} : {})}})
  }

  const goals = snapshot.goals || {}
  const priorities = [...new Set([...(Array.isArray(goals.priorities) ? goals.priorities : []).filter(p => categoryOrder.includes(p)), ...categoryOrder, 'unknown'])]
  const priority = x => Math.min(...x.categories.map(category => priorities.indexOf(category)))
  const compareUnlocks = (a, b) => {
    if (a.kind !== 'turn_in' || b.kind !== 'turn_in' || priorities[priority(a)] !== 'gear') return 0
    return Number.isFinite(b.unlockGain) - Number.isFinite(a.unlockGain) ||
      a.unlockBis - b.unlockBis || b.unlockGain - a.unlockGain
  }
  // An upgrade with no known place is not a step yet. It is listed apart, so the first step is always somewhere to go.
  const toLocate = candidates.filter(entry => entry.kind === 'gear' && !entry.where)
  const steps = candidates.filter(entry => entry.kind !== 'gear' || entry.where)
  for (const list of [steps, toLocate]) list.sort((a, b) => priority(a) - priority(b) || (b.kind === 'turn_in') - (a.kind === 'turn_in') ||
    Boolean(b.ready) - Boolean(a.ready) || compareUnlocks(a, b) || b.rankValue - a.rankValue)
  const count = pageSize(args)
  const firstOfEachKind = new Map()
  for (const entry of steps) if (!firstOfEachKind.has(entry.kind)) firstOfEachKind.set(entry.kind, entry)
  const selected = new Set([...firstOfEachKind.values()].slice(0, count))
  for (const entry of steps) {
    if (selected.size >= count) break
    selected.add(entry)
  }
  const groups = new Map()
  const ranked = steps.filter(entry => selected.has(entry))
  for (const [i, {where, categories, rankValue, ready, unlockGain, unlockBis, ...item}] of ranked.entries()) {
    const zone = where || null
    if (!groups.has(zone)) groups.set(zone, {where: zone, steps: []})
    groups.get(zone).steps.push({rank: i + 1, ...item, priority: priorities[priority({categories})]})
  }
  return {as_of: latest(iso(current?.eventTime), plan.as_of, ctx.saved_at?.attune, upgrades.sources?.equipment?.at),
    priorities, ...(Array.isArray(goals.priorities) && goals.priorities.length ? {} : {prioritiesNote: 'A default order. The player has not said what matters most.'}),
    count: candidates.length, groups: [...groups.values()],
    ...(toLocate.length ? {gearToLocate: {note: 'Item level upgrades with no known source here. Look up where each one comes from before suggesting it.',
      items: toLocate.slice(0, 3).map(entry => entry.value)}} : {}),
    ...(current?.data?.quests ? {} : (row => row ? {byLevel: row} : {nextAction: questLogStep + readAgain(c)})(levelZones(view))),
    ranking: 'Goal order, then ready quest turn-ins, owned requirements, and recorded value. Gear turn-ins consider unlocked upgrades. Includes the highest-ranked step of each available kind when the limit allows.'}
}

export function contextQuery(snapshot, live, toolName, args = {}, now = Date.now() / 1000, db = null, gear = null) {
  const char = snapshot?.characters?.find(c => c.context && (!args.id || args.id === c.id))
  const id = char?.id ?? args.id ?? (['income', 'net_worth'].includes(toolName) ? live?.currentCharacter : undefined)
  const c = live?.characters?.[id]
  const currencies = toolName === 'net_worth' ? characterCurrencies(c) : undefined
  const balances = currencies ? {currencies} : {}
  const recorded = toolName === 'income' && c ? recordedGold(c, now) : null
  const pending = toolName === 'income' ? {...(recorded ? {recordedGold: recorded} : {}), pendingSales: pendingAuctionSales(c, snapshot,
    char ?? snapshot?.characters?.find(saved => saved.id === id), args, now, db, live, id)} : {}
  const feed = feedStatus(live, c, now)
  if (!char && toolName === 'attunements') {
    return {character: args.id ?? null, feed, ...attunements({ctx: {own: ownedCounter(snapshot, null, live?.characters?.[args.id], now)}, args, name: () => null, db, snapshot: snapshot ?? {}, now})}
  }
  if (!char && toolName === 'net_worth' && id === (snapshot?.characters?.[0]?.id ?? live?.currentCharacter)) {
    const saved = snapshot?.characters?.find(row => row.id === id)
    const [cash, at, source] = characterCashObservation(snapshot, saved, c)
    if (cash !== null) return {character: id, status: 'known', feed, as_of: at, cash_copper: cash,
      cash_as_of: at, cash_source: source, ...balances,
      reason: 'Cash only. No saved game data has reached ForeverLink yet. Type /reload in game, then ask again.' + steps(!c && 'login', 'save')}
  }
  if (!char && toolName === 'next_steps') {
    const owner = id ?? defaultCharacter(live, snapshot)
    const current = live?.characters?.[owner]
    const byLevel = levelZones({snapshot, char: snapshot?.characters?.find(row => row.id === owner), c: current, now, args, db, zh: args.lang !== 'en'})
    return {character: owner ?? null, status: byLevel ? 'partial' : 'unknown', feed: feedStatus(live, current, now),
      as_of: byLevel?.level_as_of ?? null, ...(byLevel ? {count: null, groups: null, byLevel} : {nextAction: questLogStep + readAgain(current)}),
      reason: byLevel ? 'Ranked steps need your saved game data. Type /reload in game, then ask again.' + steps(!current && 'login', 'save') : 'No level or quest log was captured.'}
  }
  if (!char && toolName === 'income') {
    return {character: id ?? null, feed, ...income({ctx: {}, c, now, args, db, zh: args.lang !== 'en'}), ...pending}
  }
  if (!char) return {character: id ?? null, status: 'unknown', feed, as_of: null, ...balances, ...pending,
    reason: 'No saved game data has reached ForeverLink yet. Type /reload in game, then ask again.' + steps(!c && 'login', 'save')}
  const view = {snapshot, ctx: {...char.context, own: ownedCounter(snapshot, char, c, now)}, char, live, c, args, now, db, gear, zh: args.lang !== 'en',
    name: makeNames(snapshot, char, c, args, db, gear), book: {}}
  if (['net_worth', 'reputation_plan', 'next_steps'].includes(toolName)) {
    if (toolName === 'net_worth') {
      const facts = vendorFacts(c, char, snapshot)
      view.stock = unboundStock(snapshot, char, c, now, item => facts[item]?.bind === 0)
    }
    const wanted = toolName === 'net_worth' ? [...new Set([...view.stock.keys(),
      ...Object.values(c?.sections?.auctions?.data?.houses ?? {}).flatMap(house => (house.items ?? []).map(row => row.item))])]
      : [...(snapshot.rep_quests || []), ...Object.values(db?.foreverQuests ?? {})].flatMap(r => (r.requirements || []).map(p => p.item))
    view.book = priceBook(c, snapshot, char, now, 'faction', wanted)
  }
  const run = {net_worth: netWorth, income, attunements, reputation_plan: reputationPlan, next_steps: nextSteps}[toolName]
  if (!run) throw Error('Unknown context tool')
  // A guide the player follows already answers part of "what next". Without one, this list needs no extra note.
  const guide = toolName === 'next_steps' ? restedXpGuide(c, now) : null
  return {character: char.id, feed, ...run(view), ...(guide?.status === 'known' ? {restedXp: guide} : {}), ...balances, ...pending}
}
