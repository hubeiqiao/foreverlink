// Only the owner projections already used by dungeon_log and growth. Never read raid rows.
import {outdoor, dropEvent as looted} from './dungeon-events.mjs'
import {GAP, inferRuns, pairStarts, sameInstance} from './inferred-runs.mjs'
import {falseStart} from './combat-review.mjs'
import {blockedInstance, instanceInfo} from './forever-content.mjs'
import {place, chinesePlace, counter, knownInstance} from './recap-places.mjs'
import {knownRegion} from './group-data.mjs'
import {byKey, englishStanding, factionName, placeName} from './name-catalog.mjs'
import {steps} from './player-steps.mjs'
import {lastWeeklyReset} from './quest-tools.mjs'

const HOUR = 3600, WEEK = 168 * HOUR
const iso = t => new Date(t * 1000).toISOString()
const short = s => typeof s === 'string' ? [...s.trim().replace(/\p{Cc}/gu, '')].slice(0, 42).join('') : ''
const positive = n => Number.isSafeInteger(n) && n > 0
const sum = (rows, get) => rows.reduce((n, row) => n + (get(row) ?? 0), 0)
const stamp = (src, at) => ({src, as_of: iso(at)})
const validPlace = name => typeof name === 'string' && name.trim() && !outdoor(name) && !blockedInstance(name)
const display = (name, zh, db) => short(zh ? chinesePlace(name) ?? name : placeName(db, name))

function boundary(input, sections, now) {
  const region = knownRegion(input.region, sections.player?.data?.region, input.snapshot?.region, input.live?.region)
  const offers = sections.offers, next = offers?.data?.nextWeeklyReset
  // Don't project a stale reset across many weeks or substitute the US rule for an unknown region.
  const game = Number.isFinite(next) && Math.abs(next - now) <= WEEK &&
    offers.eventTime <= now && next > offers.eventTime && next - offers.eventTime <= WEEK
  if (!game && !['US', 'EU'].includes(region)) return
  return {start: lastWeeklyReset(now, region, game ? next : null), basis: game ? 'ForeverLink/offers' : region + ' weekly schedule'}
}

// A retained event can also be in the live ring. Older farm rows have only kind, time and data.
function observations(input, id, from, now) {
  const live = input.live?.characters?.[id]?.events ?? []
  const farm = id && input.farm?.id === id ? input.farm.events ?? [] : []
  const seen = new Map()
  for (const e of [...farm.map(row => row.recent ?? row), ...live]) {
    if (!(e.eventTime >= from && e.eventTime <= now) || !e.data) continue
    const key = e.key ?? [e.kind, e.eventTime, e.data.id, e.data.count, e.data.copper].join('/')
    seen.set(key, e)
  }
  // Saved deaths duplicate live PLAYER_DEAD events. Keep them as a separate fallback.
  for (const {at, instance} of input.live?.characters?.[id]?.sections?.deaths?.data?.list ?? []) {
    if (at >= from && at <= now && validPlace(instance)) seen.set('saved/' + at, {kind: 'savedDeath', eventTime: at, data: {instance}})
  }
  return [...seen.values()].sort((a, b) => a.eventTime - b.eventTime)
}

// The combat summary, ENCOUNTER_END and BOSS_KILL can all describe the same kill.
// Match across feeds only, by place and boss. A failed end is never evidence of a kill.
function encounters(input, id, events, from, now) {
  const rows = [], starts = []
  for (const {eventTime: at, kind, data: d} of events) {
    if (kind === 'encounter' && d.phase === 'start' && validPlace(d.instance)) {
      starts.push({at, start: at, kind: 'start', instance: place(d.instance), id: d.id, name: d.name, difficulty: d.difficulty, size: d.size})
    }
    if (kind !== 'bosskill' && !(kind === 'encounter' && d.phase === 'end')) continue
    if (!validPlace(d.instance)) continue
    rows.push({at, kind, instance: place(d.instance), id: d.id, name: d.name, success: kind === 'bosskill' || d.success,
      difficulty: d.difficulty, size: d.size})
  }
  if (id && input.combat?.id === id) for (const e of input.combat.encounters ?? []) {
    if (!(e.eventTime >= from && e.eventTime <= now) || !validPlace(e.instance)) continue
    rows.push({at: e.eventTime, kind: 'combat', instance: place(e.instance), id: e.id, name: e.encounter, success: e.success,
      difficulty: e.difficulty, start: e.start, duration: e.duration, deaths: e.deaths})
  }
  const pulls = []
  for (const row of rows.sort((a, b) => a.at - b.at)) {
    let match
    for (let i = pulls.length - 1; i >= 0 && row.at - pulls[i].at <= 5; i--) {
      const p = pulls[i]
      if (p.instance !== row.instance || !(p.id && p.id === row.id || p.name && p.name === row.name)) continue
      if (p.feeds.has(row.kind) && p.at !== row.at) continue
      match = p
      break
    }
    if (!match) pulls.push({...row, feeds: new Set([row.kind])})
    else {
      match.feeds.add(row.kind)
      match.name ??= row.name
      for (const key of ['difficulty', 'size', 'success', 'id']) {
        if (match[key] != null && row[key] != null && match[key] !== row[key]) match.conflict = true
        match[key] ??= row[key]
      }
      if (row.kind === 'combat') Object.assign(match, {start: row.start, deaths: row.deaths, duration: row.duration})
    }
  }
  const paired = pairStarts(pulls, starts, input.live?.characters?.[id]?.sections ?? {}, from)
  for (const p of paired) {
    p.counter = counter(p.instance, p.name)
    if (p.counter) p.instance = p.counter.instance
  }
  return paired.filter(p => !falseStart(p))
}

// A counter alone proves no final-boss order.
const finished = p => !!p.counter && instanceInfo(p.instance)?.boss_count === 1

function windows(ctx, from, now) {
  const distinct = new Map()
  for (const {instance, enter, leave} of ctx.runs?.entries ?? []) {
    if (!validPlace(instance) || !(enter > 0 && enter <= now && (enter >= from || leave > from))) continue
    const name = place(instance)
    distinct.set(JSON.stringify([name, enter, leave]), {instance: name, enter, leave, pulls: [], events: [],
      closed: leave > enter && leave <= now})
  }
  const visits = [...distinct.values()].sort((a, b) => a.enter - b.enter)
  let open
  for (const v of visits) {
    if (open && open.leave > v.enter) open.overlap = v.overlap = true
    if (v.closed && (!open || v.leave > open.leave)) open = v
  }
  return visits
}

// Half-open visits, no timer-based stitching. A reload or a change of log file is not a boundary.
// A short return might be a corpse run. Only a repeated kill distinguishes a fresh route there.
function attach(visits, rows, time, key) {
  let i = 0
  for (const row of rows) {
    const at = row[time]
    while (i < visits.length && visits[i + 1]?.enter <= at) i++
    const v = visits[i]
    if (!v?.closed || v.overlap || !(v.enter <= at && at < v.leave)) continue
    const name = row.instance ?? row.data?.instance
    if (v.instance === 'Blackrock Spire' && ['Upper Blackrock Spire', 'Lower Blackrock Spire'].includes(name)) {
      if (v.wing && v.wing !== name) v.conflict = true
      v.wing = name
    } else if (name && !sameInstance(place(name), v.instance)) {
      if (key === 'pulls' || row.kind === 'encounter') v.conflict = true
      continue
    }
    if (key === 'pulls' && (row.start < v.enter || row.start > at)) v.conflict = true
    v[key].push(row)
  }
}

function route(v, prior) {
  if (!v.closed || v.overlap || v.conflict) return
  const pending = new Set()
  for (const {kind, data} of v.events) if (kind === 'encounter') {
    if (data.phase === 'start') pending.add(data.id)
    if (data.phase === 'end') pending.delete(data.id)
  }
  if (pending.size) return
  const kills = v.pulls.filter(p => p.success === true)
  const ids = kills.map(p => p.id)
  if (prior?.instance === v.instance && (!prior.closed || v.enter - prior.leave < 600) &&
      !prior.pulls.some(p => p.success === true && ids.includes(p.id))) v.returning = true
  if (v.returning || !ids.length || !ids.every(positive) || new Set(ids).size !== ids.length ||
      !v.pulls.at(-1).success || v.pulls.some(p => p.conflict || typeof p.success !== 'boolean')) return
  const mode = key => [...new Set(v.pulls.map(p => p[key]))]
  const difficulty = mode('difficulty'), size = mode('size')
  if (difficulty.length > 1 || size.length > 1 || !(positive(difficulty[0]) || positive(size[0]))) return
  return JSON.stringify([v.instance, difficulty[0], size[0], ids])
}

function deathCount(v) {
  const events = v.events.filter(e => e.kind === 'death').length
  if (events) return {ownDeaths: events, deathScope: 'recorded events'}
  const saved = v.events.filter(e => e.kind === 'savedDeath').length
  if (saved) return {ownDeaths: saved, deathScope: 'saved death list'}
  const pulls = sum(v.pulls, p => p.deaths)
  return pulls ? {ownDeaths: pulls, deathScope: 'recorded boss pulls'} : {}
}

const coins = events => sum(events.filter(e => e.kind === 'moneyLoot' && positive(e.data.copper)), e => e.data.copper)

export function runRecap(input, {id, lang}, now, from) {
  const zh = lang === 'zh', t = (en, cn) => zh ? cn : en
  const ctx = input.snapshot?.characters?.find(c => c.id === id)?.context ?? {}
  const events = observations(input, id, from, now), pulls = encounters(input, id, events, from, now)
  const trackers = windows(ctx, from, now), visits = trackers.filter(v => v.enter >= from)
  attach(visits, events, 'eventTime', 'events')
  attach(visits, pulls, 'at', 'pulls')
  for (const [i, v] of visits.entries()) {
    if (v.wing) v.instance = v.wing
    v.route = route(v, visits[i - 1])
  }
  const inferred = inferRuns(pulls, events, trackers, input.live?.characters?.[id]?.sections ?? {}, from, now)
  const last = pulls.at(-1)
  // Loot can carry an outdoor map name. A drop alone needs a known dungeon or raid.
  const drop = events.findLast(e => e.kind === 'loot' && (!e.data.origin || looted(e)) && knownInstance(place(e.data.instance)))
  let v = visits.at(-1)
  const candidate = inferred.at(-1)
  if (candidate && (!candidate.entry || candidate.entry.enter >= from) && (!v || candidate.first >= v.enter) && candidate.pulls.includes(last)) {
    v = candidate.entry ? {...candidate.entry, instance: candidate.instance, pulls: candidate.pulls, events: candidate.events} : candidate
  }
  // Conflicts and unrecognized places get only the dated fight.
  if (last && !v?.inferred && (!v || last.at >= v.enter && (!v.pulls.includes(last) || v.conflict))) {
    v = {instance: last.instance, pulls: [last], events: [], encounterOnly: true, conflict: v?.conflict}
  }
  if (drop && (!v || drop.eventTime > (v.leave ?? last?.at ?? v.enter) &&
      (!v.encounterOnly && !v.inferred || !sameInstance(place(drop.data.instance), v.instance) || drop.eventTime - last.at > GAP))) {
    v = {instance: place(drop.data.instance), pulls: [], events: [drop], lootOnly: true, unknownOrigin: !looted(drop)}
  }
  const src = v?.inferred ? 'ForeverLink/owner encounters and activity' : v?.lootOnly ? 'ForeverLink/item receipts' : v?.encounterOnly ? 'ForeverLink/owner encounters'
    : 'Owner instance windows / ForeverLink events, deaths and combat'
  if (!v) return {src, as_of: null, status: 'unknown', headline: t('No dated visit or boss fight in this window.', '这段时间没有可核对的副本进出或首领战记录。'),
    why: t('Coverage can have gaps.', '记录可能有缺口。'), next: t('Check the time window and the last sync.', '先核对查询时段和上次同步时间。') + steps('boss_fight')}
  const timed = v.closed && !v.overlap && !v.conflict
  const kills = v.pulls.filter(p => p.success === true && !p.conflict)
  const failed = v.pulls.filter(p => p.success === false && !p.conflict)
  const instance = display(v.instance, zh, input.db), boss = v.pulls.at(-1)
  const end = v.inferred ? Math.max(boss.at, v.events.at(-1)?.eventTime ?? 0, v.corpse ?? 0)
    : timed ? v.leave : boss?.at ?? v.enter ?? drop.eventTime
  const loot = sum(v.events.filter(looted), e => e.data.count), copper = coins(v.events)
  const clear = kills.find(finished), counted = kills.findLast(p => p.counter)
  const countedName = counted && (zh ? counted.counter.nameZh : counted.counter.name)
  const latest = {instance,
    ...(v.inferred ? {inferred: true, ...(v.span ? {firstPull: iso(v.firstPull), lastKill: iso(v.lastKill), spanSeconds: Math.round(v.span)} : {}),
      ...(v.corpse ? {corpseCounterStarted: iso(v.corpse)} : {})} : {}),
    ...(v.enter ? {entered: iso(v.enter)} : {}), ...(timed ? {left: iso(v.leave), seconds: v.leave - v.enter} : {}),
    ...(boss ? {lastFight: iso(boss.at), lastBoss: short(boss.counter ? (zh ? boss.counter.nameZh : boss.counter.name) : zh ? input.snapshot?.knowledge?.encountersZh?.[boss.name] ?? boss.name :
      byKey(input.db?.names?.bosses, boss.name) ?? boss.name), difficulty: boss.difficulty, size: boss.size} : {}),
    ...(kills.length ? {kills: kills.length, bossIds: kills.slice(0, 12).map(p => p.id).filter(positive),
      ...(kills.length > 12 ? {moreBosses: kills.length - 12} : {})} : {}),
    ...(failed.length ? {failedAttempts: failed.length} : {}), ...deathCount(v),
    ...(loot ? {lootUnits: loot} : {}), ...(copper ? {lootedCopper: copper} : {}),
    ...(counted ? {countedBoss: {statistic: counted.counter.statistic, name: countedName, killedAt: iso(counted.at)}} : {}),
    finish: clear ? 'confirmed' : 'unknown', ...(clear ? {finalKill: iso(clear.at), proof: 'Forever one-boss raid, Statistics 1098'} : {})}
  const peers = v.inferred ? inferred : visits
  const when = p => p.first ?? p.enter
  const previous = v.route && peers.findLast(p => when(p) < when(v) && p.route === v.route)
  const reset = boundary(input, input.live?.characters?.[id]?.sections ?? {}, now)
  const previousDeaths = previous && deathCount(previous)
  const comparison = previous && {...(v.inferred ? {inferred: true, previousFirstPull: iso(previous.firstPull),
    previousLastKill: iso(previous.lastKill), previousSpanSeconds: Math.round(previous.span), secondsChange: Math.round(v.span - previous.span)}
    : {previousSeconds: previous.leave - previous.enter, previousEntered: iso(previous.enter), previousLeft: iso(previous.leave),
    secondsChange: latest.seconds - (previous.leave - previous.enter)}),
    ...(latest.deathScope && latest.deathScope === previousDeaths.deathScope ?
      {previousRecordedDeaths: previousDeaths.ownDeaths, recordedDeathsChange: latest.ownDeaths - previousDeaths.ownDeaths} : {})}
  const scope = v.inferred ? (v.span
    ? t('Inferred run. Span measures first recorded pull to last recorded kill only, excluding unobserved entry and exit.',
      '推断的场次。时长仅从首次记录到的开怪算到最后一次记录到的击杀，进出时间未知。')
    : t('Inferred from recorded fights only. No reliable pull-to-kill span.', '仅根据首领战记录推断场次，无法确定从开怪到击杀的时长。'))
    : v.unknownOrigin ? t('Item origin is unknown. No drop confirmed.', '物品来源未知，无法确认是否为掉落。')
    : v.lootOnly ? t('Only the latest loot event is known.', '只能确认最近一次拾取。')
    : boss?.conflict ? t('The fight records conflict. The result is unknown.', '战斗记录相互矛盾，结果无法确定。')
    : v.conflict ? t('The clocks or locations conflict. Only the latest fight is shown.', '时间或地点对不上，只列出最近一场战斗。')
    : v.encounterOnly ? t('Only the latest boss fight is shown. Run boundaries are unclear.', '无法确定副本起止时间，只列出最近一场首领战。')
    : !timed ? t('The exit is missing or the times overlap.', '缺少离开时间或进出时间重叠。')
    : t('Seconds span entry to exit, including breaks, not time from first pull.', '时长从进本算到离开，包含休息时间，并非从开怪算起。')
  const outcome = v.unknownOrigin ? t('item received', '收到物品') : v.lootOnly ? t('loot recorded', '有拾取记录')
    : boss?.conflict ? t('fight result unclear', '战斗结果不明')
    : clear ? t('finished', '已通关')
    : counted ? t(`killed ${countedName}, the boss the game's Statistics count here`, `打败了${countedName}，也就是游戏「统计」里记录的那个首领`)
    : kills.length ? t(`${kills.length} boss kill${kills.length === 1 ? '' : 's'} recorded`, `记录到 ${kills.length} 次首领击杀`)
    : boss?.kind === 'start' ? t('pull recorded, outcome unknown', '已开怪，结果未知')
    : failed.length ? t('unsuccessful pull recorded', '有未击败首领的记录') : t('entry recorded', '有进本记录')
  return {...stamp(src, end), headline: zh ? `${instance}：${outcome}。` : `${instance}: ${outcome}.`, latest,
    ...(comparison ? {comparison, ...(reset && when(v) >= reset.start ? {weekFrom: iso(reset.start),
      [v.inferred ? 'comparableInferredThisWeek' : 'comparableThisWeek']: peers.filter(p => when(p) >= reset.start && p.route === v.route).length} : {})}
      : {reason: v.returning ? t('Possible re-entry. These visits cannot be compared.', '可能是中途返回，无法比较。')
        : t('No comparable earlier run with the same mode and recorded boss order.', '没有可比较的上次记录，需要难度或人数、首领击杀顺序都能对上。')}),
    coverage: scope + t(' Partial records. Missing counts are unknown.', '记录可能不全，缺失的次数无法确定。'),
    next: failed.length || latest.ownDeaths ? t('Review your last boss pull and the hits you took.', '回看上次首领战，看看自己受到了哪些伤害。')
      : clear ? t('Check the lockout before going back.', '下次组队前先看副本锁定时间。')
      : t('Check the boss list and your remaining dungeon quests.', '对照首领记录，看看还有哪些副本任务没交。')}
}

// Compare recorded XP only for the same completed UTC hour slots since each reset.
// Equal calendar spans alone do not establish equal observation coverage.
function compareHours(section, start, now) {
  const data = section?.data, until = Math.floor(now / HOUR) * HOUR
  if (!data || data.files?.length !== 1 || data.since > start - WEEK || section.eventTime < until ||
      section.eventTime > now || start % HOUR || until <= start) return
  const slots = from => data.rows.filter(r => r[0] * HOUR >= from && r[0] * HOUR < from + until - start)
  const here = slots(start), prior = slots(start - WEEK)
  if (!here.length || !prior.length || [...here, ...prior].some(r => r[9] !== data.files[0][0] || r[5] == null)) return
  const keys = (rows, base) => new Set(rows.map(r => r[0] * HOUR - base))
  const current = keys(here, start), before = keys(prior, start - WEEK)
  if (current.size !== before.size || [...current].some(h => !before.has(h))) return
  const xp = rows => sum(rows, r => r[5])
  return {...stamp('ForeverLink/timeLedger', section.eventTime), matchedHours: current.size, until: iso(until),
    previousFrom: iso(start - WEEK), previousUntil: iso(until - WEEK), xpChange: xp(here) - xp(prior),
    xp: xp(here), previousXp: xp(prior)}
}

function playHistory(section, start, end, now) {
  if (!section?.data || !(section.eventTime >= start && section.eventTime <= now)) return
  const until = Math.min(section.eventTime, end)
  const {rows, quests, levels, since} = section.data
  const inside = t => t >= start && t <= until
  const hours = rows.filter(r => inside(r[0] * HOUR))
  const turnIns = quests.filter(q => inside(q[1])).length
  const level = levels.filter(r => inside(r[1])).at(-1)
  const xp = sum(hours, r => r[5]), activeSeconds = sum(hours, r => r[3])
  if (!xp && !activeSeconds && !level && !turnIns) return
  return {...stamp('ForeverLink/timeLedger', until), since: iso(since),
    ...(hours.length ? {lastHour: iso(Math.max(...hours.map(r => r[0])) * HOUR)} : {}),
    ...(activeSeconds ? {activeSeconds} : {}), ...(xp ? {xp} : {}), ...(turnIns ? {turnIns} : {}),
    ...(level ? {reachedLevel: level[0], levelAt: iso(level[1])} : {})}
}

// One dated feed per category. Sold mail includes any returned deposit. Repair quotes
// are not payments and UTC daily totals cannot be split at a regional reset.
function cash(ctx, sections, events, start, now) {
  const entries = (ctx.ledger?.entries ?? []).filter(e => e.t >= start && e.t <= now)
  const mail = (sections.auctionResults?.data?.items ?? []).filter(e => e.at >= start && e.at <= now)
  const total = (kinds, sign) => sum(entries.filter(e => kinds.includes(e.kind) && positive(e.gold_copper * sign)), e => e.gold_copper * sign)
  const receipts = total(['Invoices'], 1), bought = total(['Invoices'], -1)
  const raw = coins(events), vendor = total(['Vendoring'], -1)
  const money = {
    lootedCopper: raw || total(['Looting', 'LootContainers'], 1),
    saleReceiptsCopper: receipts || sum(mail.filter(e => e.status === 'sold' && positive(e.net)), e => e.net),
    vendorSalesCopper: total(['Vendoring'], 1),
    repairsCopper: total(['Repairing', 'VendorRepairs'], -1),
    purchasesCopper: vendor + (bought || sum(mail.filter(e => e.status === 'bought' && positive(e.pricePaid)), e => e.pricePaid)),
  }
  const values = Object.entries(money).filter(([, n]) => n > 0)
  if (!values.length) return
  const sources = []
  if (raw) sources.push(stamp('ForeverLink/moneyLoot', events.findLast(e => e.kind === 'moneyLoot' && positive(e.data.copper)).eventTime))
  const journal = entries.filter(e => (e.kind === 'Invoices' || e.kind === 'Vendoring' ||
    ['Repairing', 'VendorRepairs'].includes(e.kind) || !raw && ['Looting', 'LootContainers'].includes(e.kind)) && e.gold_copper)
  if (journal.length) sources.push(stamp('Journalator', journal.reduce((t, e) => Math.max(t, e.t), 0)))
  const invoices = mail.filter(e => e.status === 'sold' && !receipts && positive(e.net) || e.status === 'bought' && !bought && positive(e.pricePaid))
  if (invoices.length) sources.push(stamp('ForeverLink/auctionResults', Math.max(...invoices.map(e => e.at))))
  return {src: sources.map(s => s.src).join(' + '), as_of: sources.map(s => s.as_of).sort().at(-1),
    ...(sources.length > 1 ? {sources} : {}), ...Object.fromEntries(values),
    ...(money.saleReceiptsCopper ? {includesReturnedDeposits: true} : {})}
}

function latestChange(record, sections, input, start, now, zh) {
  // A change could have happened at any time between reads. Both must be in the week.
  const change = record?.log.filter(([at, from, kind]) => from >= start && from < at && at <= now &&
    ['rep', 'level', 'skill', 'pvp'].includes(kind)).sort((a, b) => b[0] - a[0])[0]
  if (!change) return
  const [at, from, kind, key, was, value] = change
  const common = {...stamp('ForeverLink/growth', at), after: iso(from), kind, was, value}
  if (kind === 'rep') {
    const name = sections.rep?.data?.factions?.find(row => row.id === Number(key))?.name
    return {...common, faction: Number(key), name: short(zh ? name : factionName(input.snapshot, input.db, key, name)),
      standing: zh ? ['仇恨', '敌对', '冷淡', '中立', '友善', '尊敬', '崇敬', '崇拜'][value - 1] : englishStanding(value)}
  }
  if (kind === 'skill') return {...common, skill: Number(key), name: short(sections.skills?.data?.skills?.find(s => s.skillLine === Number(key))?.name)}
  return common
}

// One reset week, from its reset to its end. Everything counts by when it was recorded.
function week(input, id, zh, record, {sections, ctx, history, all, trackers, runs}, start, end, now) {
  const t = (en, cn) => zh ? cn : en, last = end < now
  const within = at => at >= start && (last ? at < end : at <= end)
  const inferred = runs.filter(v => within(v.first))
  const events = history.filter(e => within(e.eventTime)), pulls = all.filter(p => within(p.at))
  const kills = pulls.filter(p => p.success === true && !p.conflict), finishes = kills.filter(finished).length
  const failed = pulls.filter(p => p.success === false && !p.conflict).length
  const visits = trackers.filter(v => within(v.enter))
  let play = playHistory(sections.timeLedger, start, last ? end - 1 : end, now)
  if (!play) {
    const quests = (ctx.ledger?.entries ?? []).filter(e => e.kind === 'Questing' && within(e.t))
    if (quests.length) play = {...stamp('Journalator/Questing', Math.max(...quests.map(e => e.t))), turnIns: quests.length}
  }
  const comparison = !last && play?.xp && compareHours(sections.timeLedger, start, now)
  const money = cash(ctx, sections, events, start, last ? end - 1 : end)
  const change = latestChange(record, sections, input, start, last ? end - 1 : end, zh)
  const drops = events.filter(looted), items = new Map()
  for (const {data} of drops) if (positive(data.id)) {
    const row = items.get(data.id) ?? {id: data.id, name: data.name, count: 0}
    row.count += data.count
    items.set(data.id, row)
  }
  const top = [...items.values()].sort((a, b) => b.count - a.count)[0]
  const item = input.db?.items?.[top?.id]
  const loot = top && {...stamp('ForeverLink/owner loot', drops.at(-1).eventTime), units: sum(drops, e => e.data.count),
    topItem: short((zh ? item?.zn : item?.n) || top.name || '#' + top.id), item: top.id, topUnits: top.count}
  const counted = kills.filter(p => p.counter), lastCounted = counted.at(-1)
  const lastCountedBoss = lastCounted && {...stamp('ForeverLink/owner encounters + Statistics', lastCounted.at),
    statistic: lastCounted.counter.statistic, instance: display(lastCounted.instance, zh, input.db),
    name: zh ? lastCounted.counter.nameZh : lastCounted.counter.name}
  const bosses = (kills.length || failed) ? {...stamp('ForeverLink/owner encounters', pulls.at(-1).at),
    ...(kills.length ? {kills: kills.length} : {}), ...(lastCountedBoss ? {countedKills: counted.length, lastCountedBoss} : {}), ...(finishes ? {finishes} : {}), ...(failed ? {failedAttempts: failed} : {}),
    latestPlace: display(pulls.at(-1).instance, zh, input.db)} : undefined
  const facts = [play, bosses, loot, money, change].filter(Boolean)
  const at = Math.max(visits.at(-1)?.enter ?? 0, inferred.at(-1)?.first ?? 0, ...facts.map(f => Date.parse(f.as_of) / 1000))
  const highlights = [
    inferred.length && t(`${inferred.length} inferred run${inferred.length === 1 ? '' : 's'}`, `推断打了 ${inferred.length} 次副本`),
    play?.reachedLevel && t(`reached level ${play.reachedLevel}`, `升到 ${play.reachedLevel} 级`),
    play?.turnIns && t(`${play.turnIns} quest turn-in${play.turnIns === 1 ? '' : 's'}`, `交了 ${play.turnIns} 个任务`),
    kills.length && t(`${kills.length} boss kill${kills.length === 1 ? '' : 's'}`, `击败首领 ${kills.length} 次`),
    loot && t(`${loot.topItem} × ${loot.topUnits}`, `${loot.topItem} × ${loot.topUnits}`),
    play?.xp && `${play.xp} ${t('XP', '经验')}`,
    visits.length && t(`${visits.length} instance entr${visits.length === 1 ? 'y' : 'ies'}`, `进本 ${visits.length} 次`),
    failed && t('boss attempts', '有首领战记录'), change && t('character progress', '角色有进展'),
    money && t('money activity', '有金币收支记录'), play && t('active play', '有在线活动记录'),
  ].filter(Boolean).slice(0, 2)
  return {at, highlights,
    next: !at ? t('Check the last sync before drawing conclusions.', '先确认上次同步时间。')
      : bosses || visits.length || inferred.length ? t('Review the last run and check your lockouts.', '回看最近一次副本记录，再确认副本锁定时间。')
      : play?.turnIns || play?.reachedLevel ? t('Check which quests are ready to turn in next.', '看看现在有哪些任务可以交。')
      : loot ? t('Compare your farming spots by recorded time and loot.', '按记录到的时长和收获比较采集地点。')
      : money ? t('Check the dated income breakdown.', '按日期查看金币收支明细。')
      : t('Check your latest milestones and next level.', '看看最近的成长记录和升级进度。'),
    fields: {
    ...(inferred.length ? {inferredRuns: inferred.length, lastInferred: {...stamp('ForeverLink/first recorded fight', inferred.at(-1).first),
      instance: display(inferred.at(-1).instance, zh, input.db)}} : {}),
    ...(visits.length ? {visits: visits.length, lastEntry: {...stamp('Owner instance entries', visits.at(-1).enter),
      instance: display(visits.at(-1).instance, zh, input.db)}} : {}),
    play, bosses, loot, money, change, ...(comparison ? {comparison} : {}),
    }}
}

export function weeklyRecap(input, {id, lang}, now, record) {
  const zh = lang === 'zh', t = (en, cn) => zh ? cn : en
  const sections = input.live?.characters?.[id]?.sections ?? {}
  const ctx = input.snapshot?.characters?.find(c => c.id === id)?.context ?? {}
  const reset = boundary(input, sections, now)
  if (!reset) return {src: 'ForeverLink/offers', as_of: null, status: 'unknown',
    headline: t('Weekly reset time unavailable.', '暂时无法确定本周的重置时间。'),
    why: t('No game reset or supported region schedule.', '缺少游戏内的重置时间，也没有可用的地区时间表。'),
    next: t('Check the weekly reset in game.', '先在游戏里确认每周重置时间。')}
  const {start, basis} = reset
  // Two weeks back, so a crossing route is counted only in the week it began.
  const since = now - 2 * WEEK
  const history = observations(input, id, since, now)
  const all = encounters(input, id, history, since, now)
  const trackers = windows(ctx, since, now)
  const runs = inferRuns(all, history, trackers, sections, since, now).filter(v => !v.entry)
  const data = {sections, ctx, history, all, trackers, runs}
  const {at, highlights, next, fields} = week(input, id, zh, record, data, start, now, now)
  const before = week(input, id, zh, record, data, start - WEEK, start, now)
  // Right after a reset the new week holds next to nothing. Then the week that just ended is the story.
  const fresh = before.at && now - start < 2 * 24 * HOUR
  const words = (highlights, en, cn) => t(en + ': ' + highlights.join(', ') + '.', cn + '：' + highlights.join('，') + '。')
  const headline = [fresh && words(before.highlights, 'Recorded last week', '上周记录'),
    at && words(highlights, 'Recorded this week', '本周记录')].filter(Boolean).join(zh ? '' : ' ')
  return {src: 'ForeverLink/weekly observations', as_of: at ? iso(at) : null, reset: iso(start), resetSource: basis, through: iso(now),
    status: at ? 'partial' : 'unknown', ...(!at ? {why: t('Records may be missing.', '记录可能不全。') + steps('play')} : {}),
    headline: headline || t('No dated activity available since reset.', '重置后还没有可核对的活动记录。'),
    ...(fresh ? {lead: t('The week reset less than two days ago. Tell lastWeek first, then this week so far.', '每周重置还不到两天。先讲 lastWeek，再讲本周到现在。')} : {}),
    coverage: t('Partial records only. Gaps are unknown. Visits count entries, inferred runs count first observed fights, kills count by end time. Compare only matched hours.',
      '记录可能不全，空白时段情况未知。进本按进入时间算，推断场次按首次记录的战斗算，击杀按战斗结束时间算。只比较两周都有记录的相同时段。'),
    ...fields,
    ...(before.at ? {lastWeek: {src: 'ForeverLink/weekly observations', as_of: iso(before.at), status: 'partial',
      from: iso(start - WEEK), to: iso(start), ...before.fields}} : {}),
    next: !at && fresh ? before.next : next}
}
