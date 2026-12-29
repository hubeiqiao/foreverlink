import {dropEvent} from './dungeon-events.mjs'
import {canTrade} from './feasibility.mjs'
import {locationNames} from './name-catalog.mjs'
import { ledgerView } from './context-tools.mjs'
import { AH_CUT, characterCash, englishItem, feedStatus, itemNames, ownAuctionData, priceBook, turnoverFor, vendorFacts } from './live-tools.mjs'
import {steps} from './player-steps.mjs'

export const FARM_DAYS = 14
const DAY = 86400
const HOUR = 3600
const IDLE = 600
const MIN_SESSION_SECONDS = 10 * 60
const MIN_SAMPLE = 1800
const REPAIR_KINDS = new Set(['Repairing', 'VendorRepairs'])
const RAW_KINDS = new Set(['Looting', 'LootContainers'])
// Explicitly identifiable vendor supplies. Purchases can stock more than the current session uses.
const SUPPLIES = new Set([2512, 2515, 2516, 2519, 3030, 3033, 8067, 8068, 8069, 11284, 11285,
  118, 858, 929, 1710, 3928, 13446, 2455, 3385, 3827, 6149, 13443, 13444])
const iso = t => new Date(t * 1000).toISOString()
const round = n => Math.round(n * 100) / 100
const sum = (rows, get) => rows.reduce((n, row) => n + get(row), 0)
const parts = {quest: 'quest gold', repairs: 'repair costs', consumables: 'vendor supply costs'}
// The parts that no source measured for a whole session. Net values leave them out.
const missingParts = rows => {
  const missing = Object.keys(parts).filter(k => rows.some(r => r.missing.includes(k)))
  return missing.length ? {missing} : {}
}

export const farmTool = {
  name: 'farm_report', title: 'Measured farm sessions',
  description: 'Where the owner earned gold during observed play in the requested recent window. Compare vendor and estimated auction gold per hour, with session duration, costs, confidence and hours of play to the gold goal.',
  inputSchema: {type: 'object', properties: {
    lang: {type: 'string', enum: ['zh', 'en'], description: 'Item names default to English; zh gives Chinese names where available.'},
    days: {type: 'integer', minimum: 1, maximum: FARM_DAYS, default: FARM_DAYS, description: 'Past days to include. Defaults to 14.'},
    limit: {type: 'integer', minimum: 1, maximum: 20, description: 'Maximum rows per session or zone list. Default 8.'},
  }, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
}

function samePlace(a, b) {
  if (!a || !b) return false
  if (a.instance || b.instance) return a.instance === b.instance &&
    (!a.instanceID || !b.instanceID || a.instanceID === b.instanceID)
  return a.zone === b.zone && (!a.mapID || !b.mapID || a.mapID === b.mapID)
}

function ledgerEvents(ctx) {
  return (ctx.ledger?.entries || []).flatMap(e => {
    let kind
    if (RAW_KINDS.has(e.kind) && e.gold_copper > 0) kind = 'ledgerMoney'
    else if (e.kind === 'Questing') kind = 'quest'
    else if (REPAIR_KINDS.has(e.kind) && e.gold_copper < 0) kind = 'paidRepair'
    else if (e.kind === 'Vendoring' && e.source === 'purchase' && SUPPLIES.has(e.item) && e.gold_copper < 0) kind = 'supplies'
    return kind ? [{eventTime: e.t, kind, data: {copper: e.gold_copper}}] : []
  })
}

function windows(ctx, cutoff, now) {
  const runs = (ctx.runs?.entries || []).filter(r => r.instance && r.enter < r.leave && r.leave >= cutoff && r.leave <= now)
    .sort((a, b) => a.enter - b.enter)
  // Shared and per-character sources can report overlapping copies. Keep one window for attribution.
  const nonOverlapping = []
  for (const run of runs) if (run.enter >= (nonOverlapping.at(-1)?.leave ?? cutoff - 30 * DAY)) nonOverlapping.push(run)
  return nonOverlapping
}

function groupSessions(history, ctx, cutoff, now) {
  // Older location and gear samples can give context to observations just inside the window.
  const timeline = [...history, ...ledgerEvents(ctx)].filter(e => e.eventTime <= now &&
    (e.eventTime >= cutoff || e.kind === 'location' || e.kind === 'equip'))
    .sort((a, b) => a.eventTime - b.eventTime || Number(b.kind === 'location') - Number(a.kind === 'location'))
  const runs = windows(ctx, cutoff, now)
  const visits = new Map()
  const deltas = [], quotes = [], costs = []
  let previousGear = new Map(), gearSince = Infinity
  let location, visit = 0, runIndex = 0
  for (const {eventTime: at, kind, data = {}} of timeline) {
    while (runs[runIndex]?.leave <= at) runIndex++
    const run = runs[runIndex]?.enter <= at ? runs[runIndex] : null
    if (kind === 'location') {
      if (!samePlace(location, data)) visit++
      location = data
      continue
    }
    if (kind === 'equip') {
      const next = new Map()
      let lost = 0
      for (const [slot, id, enchant, cur, max] of data.items || []) {
        const old = previousGear.get(slot)
        if (old?.id === id && old.enchant === enchant && old.max === max) lost += Math.max(0, old.cur - cur)
        next.set(slot, {id, enchant, cur, max})
        if (Number.isFinite(cur)) gearSince = Math.min(gearSince, at)
      }
      previousGear = next
      if (lost > 0 && at >= cutoff) deltas.push({at, lost})
      continue
    }
    if (kind === 'repair') {
      if (data.copper > 0 && data.missing > 0) quotes.push({at, perPoint: data.copper / data.missing})
      continue
    }
    if (kind === 'paidRepair' || kind === 'supplies') {
      costs.push({at, kind, copper: -data.copper})
      continue
    }
    const ledger = kind === 'ledgerMoney' || kind === 'quest'
    if (!['moneyLoot', 'loot', 'encounter', 'death', 'ledgerMoney', 'quest'].includes(kind)) continue
    const place = run ? {zone: run.instance, instance: run.instance,
      instanceID: location?.instance === run.instance ? location.instanceID : undefined} : location
    if (!place?.zone && !place?.instance) continue
    const key = run || visit
    if (!visits.has(key)) visits.set(key, [])
    visits.get(key).push({at, kind, data, place, run, ledger})
  }
  const sessions = []
  for (const rows of visits.values()) {
    const evidence = rows.filter(r => !r.ledger)
    let nearby = 0, session = null
    for (const {at, kind, data, place, run, ledger} of rows) {
      while (evidence[nearby]?.at < at - IDLE) nearby++
      // Ledger events have no zone. Attach them only in a known run or near live evidence in the same visit.
      if (ledger && !run && !(evidence[nearby]?.at <= at + IDLE)) continue
      if (!session || at - session.end > IDLE) {
        session = {place, run, start: at, end: at, events: []}
        sessions.push(session)
      }
      session.end = at
      session.place = {...session.place, ...place}
      session.events.push({at, kind, data})
    }
  }
  sessions.sort((a, b) => a.start - b.start)
  let costIndex = 0, deltaIndex = 0, quoteIndex = 0
  for (const s of sessions) {
    if (s.run && (s.end > s.start || s.run.leave - s.run.enter <= IDLE)) {
      if (s.start - s.run.enter <= IDLE) s.start = Math.max(cutoff, s.run.enter)
      if (s.run.leave - s.end <= IDLE) s.end = s.run.leave
    }
    s.costs = []
    while (costs[costIndex]?.at <= s.end) {
      const cost = costs[costIndex++]
      if (cost.at >= s.start) s.costs.push(cost)
    }
    s.durabilityLost = 0
    while (deltas[deltaIndex]?.at <= s.end) {
      const delta = deltas[deltaIndex++]
      if (delta.at >= s.start) s.durabilityLost += delta.lost
    }
    // Wear is known only from a gear sample taken before the session.
    if (!s.durabilityLost && gearSince > s.start) s.durabilityLost = null
    const distance = q => Math.abs((q?.at ?? Infinity) - s.end)
    while (quotes[quoteIndex + 1] && distance(quotes[quoteIndex + 1]) <= distance(quotes[quoteIndex])) quoteIndex++
    s.repairRate = distance(quotes[quoteIndex]) <= DAY ? quotes[quoteIndex].perPoint : null
  }
  return sessions
}

function rawCopper(rows) {
  let total = 0, at = -Infinity, live = 0, ledger = 0
  for (const row of rows) {
    if (row.kind !== 'moneyLoot' && row.kind !== 'ledgerMoney') continue
    if (row.at - at > 5) {
      total += Math.max(live, ledger)
      at = row.at
      live = ledger = 0
    }
    if (row.kind === 'moneyLoot') live += row.data.copper
    else ledger += row.data.copper
  }
  return total + Math.max(live, ledger)
}

function valueLoot({id, count, bind, vendor, name}, {facts, book, names, days, sales, sellable, now, db, zh}) {
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(count) || count <= 0) return null
  const fact = facts[id]
  const unitVendor = vendor ?? fact?.sell
  const vendorCopper = Number.isFinite(unitVendor) ? unitVendor * count : null
  const p = book[id]
  const auction = canTrade({bind: bind ?? fact?.bind, bop: fact?.bop}) && p?.kind === 'lowest' &&
    p.house === 'faction' && !p.stale && p.copper > 0
  const askingCopper = auction ? Math.floor(p.copper * count * (1 - AH_CUT)) : vendorCopper
  // An asking price is income only for what the house can sell. The rest counts at the vendor.
  const share = auction ? sellable(id, p) : 0
  const ahCopper = share > 0 ? Math.floor(askingCopper * share + (vendorCopper ?? 0) * (1 - share)) : vendorCopper
  const historyDays = (days[id] || []).filter(([day]) => day >= Math.floor((now - 30 * DAY) / DAY) && day <= Math.floor(now / DAY)).length
  const sale = sales[id]
  const resolved = sale ? sale.sold + sale.expired + sale.cancelled : 0
  const sellThrough = !auction ? null : resolved >= 5
    ? (sale.sellThroughRate < 0.5 ? 'low_observed_sell_through' : 'observed')
    : historyDays < 3 ? 'limited_history' : 'unmeasured'
  return {id, name: (zh ? name || names[id] || db?.items?.[id]?.zn : englishItem(db, id, name, names[id])) || null, count, vendorCopper, ahCopper, askingCopper, sellThrough}
}

// The part of an item's loot in the window that its own sales or its measured house can take in that time.
function sellableShare(own, looted, days, now) {
  const shares = new Map()
  return (id, quote) => {
    if (!shares.has(id)) shares.set(id, Math.min(1, (turnoverFor(own, id, 'faction', now, null, quote).salesPerDay ?? 0) * days / looted.get(id)))
    return shares.get(id)
  }
}

function totals(rows, rateEligible = true) {
  const items = new Map()
  for (const r of rows) for (const item of r.items) {
    const prev = items.get(item.id)
    if (!prev) items.set(item.id, {...item})
    else {
      prev.count += item.count
      for (const k of ['vendorCopper', 'ahCopper', 'askingCopper']) if (item[k] != null) prev[k] = (prev[k] ?? 0) + item[k]
      prev.sellThrough ??= item.sellThrough
    }
  }
  const seconds = sum(rows, r => r.seconds)
  const {vendor, ah, ahAsking} = Object.fromEntries(['vendor', 'ah', 'ahAsking'].map(k => [k, sum(rows, r => r.copper[k])]))
  const sorted = [...items.values()].sort((a, b) => Math.max(b.ahCopper, b.vendorCopper) - Math.max(a.ahCopper, a.vendorCopper))
  return {
    minutes: round(seconds / 60), goldPerHour: {
      vendor: rateEligible && seconds ? round(vendor * HOUR / seconds / 10000) : null,
      ah: rateEligible && seconds ? round(ah * HOUR / seconds / 10000) : null,
      ahAsking: rateEligible && seconds ? round(ahAsking * HOUR / seconds / 10000) : null,
    },
    deaths: sum(rows, r => r.deaths),
    ...missingParts(rows),
    unpricedItemTypes: sorted.filter(i => i.vendorCopper == null && i.askingCopper == null).length,
    topItems: sorted.filter(i => i.vendorCopper > 0 || i.askingCopper > 0).slice(0, 5),
  }
}

function valueSession(s, prices, covers) {
  const items = s.events.filter(e => e.kind === 'loot').map(e => valueLoot(e.data, prices)).filter(Boolean)
  const rawLoot = rawCopper(s.events)
  const covered = covers(s)
  // Entries that were found count, but only full coverage makes their absence a zero.
  const recorded = copper => copper || (covered ? 0 : null)
  const quest = recorded(sum(s.events.filter(e => e.kind === 'quest'), e => e.data.copper))
  const actual = sum(s.costs.filter(e => e.kind === 'paidRepair'), e => e.copper)
  const estimated = s.durabilityLost === 0 ? 0 : s.durabilityLost == null || s.repairRate == null ? null
    : Math.round(s.repairRate * s.durabilityLost)
  const repairs = actual || (estimated ?? recorded(0))
  const consumables = recorded(sum(s.costs.filter(e => e.kind === 'supplies'), e => e.copper))
  const cash = rawLoot + quest - repairs - consumables
  return {
    ...s, items, seconds: s.end - s.start, deaths: s.events.filter(e => e.kind === 'death').length,
    repairSource: actual ? 'ledger' : estimated != null ? 'durability_estimate' : covered ? 'ledger' : null,
    missing: covered ? [] : Object.keys(parts).filter(k => k !== 'repairs' || estimated == null),
    copper: {rawLoot, quest, repairs, consumables,
      vendor: cash + sum(items, i => i.vendorCopper ?? 0), ah: cash + sum(items, i => i.ahCopper ?? 0), ahAsking: cash + sum(items, i => i.askingCopper ?? 0)},
  }
}

function goal(snapshot, c, char, zones, week) {
  const target = snapshot?.goals?.gold_target_copper > 0 ? snapshot.goals.gold_target_copper : null
  const [cash] = characterCash(snapshot, char, c)
  const rate = (rows, kind) => sum(rows, s => s.copper[kind]) * HOUR / sum(rows, s => s.seconds)
  const best = kind => Math.max(...[...zones.values()].map(rows => rate(rows, kind)))
  const missing = missingParts([...zones.values()].flat())
  // Only the player knows the target. Give the rates it needs and ask, never assume one.
  if (!target) {
    const measured = toRate => Object.fromEntries(['vendor', 'ah'].map(k => [k, Number.isFinite(toRate(k)) ? Math.round(toRate(k)) : null]))
    return {status: 'no_goal', cash_copper: cash, copper_per_hour: {best: measured(best), average7Days: measured(k => rate(week, k))}, ...missing,
      ask: 'No gold goal is saved. If a goal matters to the question, ask how much gold the player wants and by when. Hours needed = (goal - cash_copper) / copper_per_hour.'}
  }
  const remaining = cash == null ? null : Math.max(0, target - cash)
  const hours = copperPerHour => remaining === 0 ? 0
    : remaining != null && copperPerHour > 0 ? round(remaining / copperPerHour) : null
  const outlets = toHours => Object.fromEntries(['vendor', 'ah'].map(k => [k, hours(toHours(k))]))
  return {target_copper: target, cash_copper: cash, remaining_copper: remaining,
    hours_at_best_rate: outlets(best),
    hours_at_7_day_average: outlets(k => rate(week, k)),
    ...missing,
  }
}

// Why Journalator, once it recorded something, still leaves sessions without a ledger. addAddonHints covers the rest.
function ledgerGap(view, ledger, c, older) {
  if (view.source === 'addon') return 'Journalator’s daily totals cannot be split into farm sessions.'
  if (c?.unavailable?.ledgerDays || ledger?.unreadable_archives) return 'Journalator’s records could not be read.'
  if (view.source === 'helper') return older ? 'The saved Journalator entries are older than some sessions. Type /reload to save the newer ones.' + steps('save')
    : 'Journalator’s entries start after some sessions began.'
  return ledger?.observed_from && !(ledger.other_entries > 0) ? 'No Journalator entry was matched to this character.' : null
}

export function farmReport(snapshot, live, history, args = {}, now = Date.now() / 1000, id = null, db = null) {
  const char = snapshot?.characters?.find(x => id ? x.id === id : x.context)
  id ??= char?.id ?? null
  const c = live?.characters?.[id]
  const ctx = char?.context || {}
  const feed = feedStatus(live, c, now)
  const days = Number.isSafeInteger(args.days) ? Math.max(1, Math.min(FARM_DAYS, args.days)) : FARM_DAYS
  const cutoff = now - days * DAY
  // Filter before pricing, turnover denominators and session boundaries.
  const original = history
  const ring = new Map((c?.events ?? []).filter(e => e.kind === 'loot' && e.key).map(e => [e.key, e]))
  history = history.filter(e => {
    if (e.kind !== 'loot') return true
    const live = ring.get(e.key)
    if (!live) return dropEvent(e)
    return live.eventTime === e.eventTime && live.data.id === e.data.id && live.data.count === e.data.count &&
      dropEvent(live) && (!e.recent || dropEvent(e))
  })
  const wanted = [...new Set(history.filter(e => e.kind === 'loot' && e.eventTime >= cutoff && e.eventTime <= now).map(e => e.data?.id))]
  const looted = new Map(), own = ownAuctionData(live, id, c, snapshot, char, now)
  for (const {kind, eventTime, data} of history) if (kind === 'loot' && eventTime >= cutoff && eventTime <= now && data?.count > 0) looted.set(data.id, (looted.get(data.id) ?? 0) + data.count)
  const prices = {sellable: sellableShare(own, looted, days, now), facts: vendorFacts(c, char, snapshot), book: priceBook(c, snapshot, char, now, 'faction', wanted),
    names: itemNames(c, char, args, null, args.lang === 'en' ? snapshot?.auctionItems?.itemNames : {}), db, zh: args.lang !== 'en', days: live?.priceHistory?.[id]?.faction || {},
    sales: own.byHouse.faction, now}
  const view = ledgerView({ctx, c, now})
  const savedAt = Date.parse(ctx.saved_at?.ledger) / 1000
  const covers = s => view.source === 'helper' && !(ctx.ledger.observed_from > s.start) && !(savedAt < s.end)
  const sessions = groupSessions(history, ctx, cutoff, now).map(s => valueSession(s, prices, covers))
  const measured = sessions.filter(s => s.seconds >= MIN_SESSION_SECONDS)
  const seconds = sum(measured, s => s.seconds)
  const zones = new Map()
  for (const s of measured) {
    const p = s.place
    const key = p.instance ? `instance:${p.instance}` : `zone:${p.mapID ?? p.zone}`
    if (!zones.has(key)) zones.set(key, [])
    zones.get(key).push(s)
  }
  const bestFirst = (a, b) => (b.goldPerHour.ah ?? -Infinity) - (a.goldPerHour.ah ?? -Infinity) || b.minutes - a.minutes
  const limit = Math.max(1, Math.min(20, args.limit || 8))
  const session = (s, rated) => ({...(prices.zh ? s.place : locationNames(db, s.place)), start: iso(s.start), end: iso(s.end),
    ...totals([s], rated), copper: s.copper, repairSource: s.repairSource, durabilityLost: s.durabilityLost,
    ...(!rated ? {tooShort: true} : {})})
  const copper = Object.fromEntries(['rawLoot', 'quest', 'repairs', 'consumables', 'vendor', 'ah', 'ahAsking']
    .map(k => [k, sessions.some(s => s.copper[k] != null) ? sum(sessions, s => s.copper[k]) : null]))
  const {missing} = missingParts(sessions)
  return {
    character: id, status: sessions.length ? 'known' : 'unknown', feed,
    ...(sessions.length ? {} : {reason: 'No recent owner farming activity with a known zone or instance.' + steps('play')}),
    as_of: sessions.length ? iso(Math.max(...sessions.map(s => s.end))) : null,
    ...(history.length < original.length ? {itemCoverage: prices.zh ? '只统计来源明确的掉落，其他物品和来源未知的记录未计入。'
      : 'Only identified drops count. Other receipts and items of unknown origin are excluded.'} : {}),
    sample: {days, sessions: sessions.length, measuredSessions: measured.length, minutes: round(seconds / 60),
      lowConfidence: seconds < MIN_SAMPLE, ...(seconds < MIN_SAMPLE ? {warning: 'Under 30 minutes of measured farming.'} : {})},
    ...(missing ? {why: ['Net values leave out what was not measured: ' + missing.map(k => parts[k]).join(', ') + '.',
      ledgerGap(view, ctx.ledger, c, sessions.some(s => savedAt < s.end))].filter(Boolean).join(' ')} : {}),
    totals: {copper, ...(missing ? {missing} : {})},
    sessions: measured.map(s => session(s, true)).sort(bestFirst).slice(0, limit),
    shortSessions: sessions.filter(s => s.seconds < MIN_SESSION_SECONDS).sort((a, b) => b.end - a.end)
      .slice(0, limit).map(s => session(s, false)),
    zones: [...zones.values()].map(rows => ({...(prices.zh ? rows[0].place : locationNames(db, rows[0].place)), sessions: rows.length, ...totals(rows)})).sort(bestFirst).slice(0, limit),
    vs_goal: goal(snapshot, c, char, zones, days >= 7 ? measured.filter(s => s.start >= now - 7 * DAY) : []),
    ...(c?.sections?.timeLedger?.data || c?.sections?.lootLedger?.data ? {more: ['character view detail:',
      c.sections.timeLedger?.data && 'section progress has experience and gold per active hour by place.',
      c.sections.lootLedger?.data && 'section loot has corpses looted and drops per creature, loot.<creature or item> one of them. Kills per creature are not recorded.'].filter(Boolean).join(' ')} : {}),
    ledger_as_of: ctx.saved_at?.ledger ?? null,
    notes: 'ah counts an observed faction price, minus the 5% cut, only for units that own sales or falling supply show the house can take, else the vendor price. ahAsking and askingCopper count every unit at its asking price: a wish, not income. Costs reflect matched ledger entries or estimated wear. Sessions under 10 minutes count toward totals only. Net values and hourly rates leave out each part listed in missing.',
  }
}
