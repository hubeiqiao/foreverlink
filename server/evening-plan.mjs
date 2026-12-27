import {openListings} from './auction-economics.mjs'
import {farmReport} from './farm-tools.mjs'
import {blockedInstance, instanceInfo} from './forever-content.mjs'
import {legacyChallengeProgress} from './legacy-challenges.mjs'
import {inventoryNames, mailboxCapture, professionCooldowns, recipeNamer} from './live-tools.mjs'
import {lastWeeklyReset, ROTATING_WEEKLIES} from './quest-tools.mjs'

const DAY = 86400, WEEK = 7 * DAY, MAIL_SOON = 3 * DAY
// The addon's time-left buckets: under 30 minutes, 2 hours and 12 hours. The fourth has no upper bound.
const AUCTION_ENDS = {1: 1800, 2: 7200, 3: 43200}
const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null
const round = value => Math.round(value * 10) / 10

function weeklies({c, snapshot, db, level, resetAt, zh}) {
  const {quests, offers} = c?.sections ?? {}
  const log = new Map((quests?.data?.quests ?? []).map(row => [row.id ?? row.questID, row]))
  return ROTATING_WEEKLIES.flatMap(set => {
    const talk = offers?.data?.npcs?.find(row => row.npc === set.npc)
    const offered = (talk?.since ?? talk?.t) >= resetAt ? set.quests.filter(q => talk.q?.includes(q.id)) : []
    const taken = quests?.eventTime >= resetAt ? set.quests.filter(q => log.has(q.id)) : []
    const [quest] = [...taken, ...offered]
    const need = Math.min(...set.quests.map(q => db?.quests?.[q.id]?.rl ?? 60))
    if (!quest && !(level >= need)) return []
    const row = quest && log.get(quest.id)
    const from = row ? quests : talk && quest ? offers : null
    return [{kind: 'weekly_quest', name: quest ? (zh ? quest.zn : undefined) ?? quest.n : set.name,
      status: row ? row.complete || row.readyForTurnIn ? 'ready_to_turn_in' : 'in_log' : quest ? 'offered_this_week' : 'unknown',
      ...(row ? {} : {why: quest ? 'Not in the quest log now. It may be not taken yet or already done this week.' : 'No talk with the quest giver is recorded since the weekly reset, so this week\'s quest is unknown.'}),
      ends: resetAt + WEEK, from, kindOf: row ? 'quests' : 'offers'}]
  })
}

function savedRaids({c, now}) {
  const sec = c?.sections?.lockouts
  return (sec?.data?.lockouts ?? []).filter(row => Number.isFinite(row.resetIn) && sec.eventTime + row.resetIn > now && !blockedInstance(row.name))
    .map(row => ({kind: 'lockout', name: instanceInfo(row.name)?.name ?? row.name, status: 'locked', killed: row.killed ?? null, bosses: row.bosses ?? null,
      ends: sec.eventTime + row.resetIn, from: sec, kindOf: 'lockouts'}))
}

function mail({c, now, nameOf}) {
  const sec = c?.sections?.mail, box = mailboxCapture(c, now)
  if (!box) return []
  const soon = [...box.items].filter(([, row]) => row.daysLeft !== null && row.daysLeft * DAY <= MAIL_SOON).sort((a, b) => a[1].daysLeft - b[1].daysLeft)
  return soon.length ? [{kind: 'mail', name: 'Mailbox', status: 'expires_soon', itemTypes: soon.length, first: soon.slice(0, 3).map(([id, row]) => ({item: id, name: nameOf(id) ?? null, count: row.count})),
    ends: now + soon[0][1].daysLeft * DAY, from: sec, kindOf: 'mail'}] : []
}

function auctions({c, now}) {
  const sec = c?.sections?.auctions
  return Object.entries(openListings(sec?.data?.houses, c?.sections?.auctionResults?.data?.items)).flatMap(([house, {at, items}]) => {
    const ending = items.filter(row => AUCTION_ENDS[row.timeLeft] && at + AUCTION_ENDS[row.timeLeft] > now)
    return ending.length ? [{kind: 'auctions', name: `${house} auction house`, status: 'ends_by', lots: ending.length,
      ends: Math.min(...ending.map(row => at + AUCTION_ENDS[row.timeLeft])), from: {...sec, eventTime: at}, kindOf: 'auctions'}] : []
  })
}

function cooldowns({c, char, now, db, args, nameOf}) {
  const {cooldowns: rows} = professionCooldowns(c, now, args, db, recipeNamer(char, args, db), nameOf).summary
  return rows.filter(row => row.status !== 'unknown').map(({status, name, profession, remainingSecondsNow, estimatedReadyAt, as_of, src}) =>
    ({name, profession, status, ...(status === 'cooling' ? {readyAt: estimatedReadyAt, hoursLeft: round(remainingSecondsNow / 3600)} : {}), src, as_of}))
}

// Everything with a clock, soonest first, plus the player's own rates. Nothing here estimates how long a step takes.
export function eveningPlan({snapshot, live, farm, args, now, db, id}) {
  const char = snapshot?.characters?.find(row => row.id === id), c = live?.characters?.[id]
  const zh = args.lang === 'zh', names = inventoryNames(snapshot, char, c, db, args.lang)
  const level = c?.sections?.player?.data?.level ?? char?.level ?? null
  const resetAt = lastWeeklyReset(now, snapshot?.region ?? live?.region ?? 'US', c?.sections?.offers?.data?.nextWeeklyReset)
  const view = {snapshot, c, char, now, db, args, level, resetAt, zh, nameOf: names.name}
  const deadlines = [...weeklies(view), ...savedRaids(view), ...mail(view), ...auctions(view)].sort((a, b) => a.ends - b.ends)
    .map(({ends, from, kindOf, ...row}) => ({...row, endsAt: iso(ends), hoursLeft: round((ends - now) / 3600),
      ...(from ? {src: (from.source || 'ForeverLink') + '/' + kindOf, as_of: iso(from.eventTime)} : {})}))
  const timers = cooldowns(view)
  const report = farm?.events?.length ? farmReport(snapshot, live, farm.events, {...args, limit: 20}, now, id, db) : null
  const zones = report?.zones ?? []
  const place = row => row.instance ?? row.zone
  const legacy = legacyChallengeProgress(c, zh ? 'zh' : 'en')
  const unread = Object.entries({quests: 'quest log', lockouts: 'raid lockouts', mail: 'mailbox', auctions: 'own auctions', craftCooldowns: 'profession cooldowns', legacyChallenges: 'Legacy challenges'})
    .filter(([kind]) => !c?.sections?.[kind]).map(([, label]) => label)
  return {
    ask: 'Did the player say how much time they have? If not, ask how many minutes before ordering an evening. Then plan deadlines first, and only then groups.',
    deadlines, ...(timers.length ? {cooldowns: timers.slice(0, 6)} : {}),
    ownGoldPerHour: zones.filter(row => row.goldPerHour.vendor !== null).slice(0, 3).map(row => ({place: place(row), ...row.goldPerHour, minutesMeasured: row.minutes, sessions: row.sessions})),
    ...(zones.some(row => row.goldPerHour.ahAsking > row.goldPerHour.ah) ? {goldNote: 'Plan with ah. ahAsking also counts loot nobody is known to buy.'} : {}),
    ownDurations: zones.filter(row => row.instance).slice(0, 5).map(row => ({instance: row.instance, averageMinutes: round(row.minutes / row.sessions), visits: row.sessions})),
    durationNote: 'ownDurations are the player\'s own measured visits in the last 14 days, finished runs or not. The time for any other step is unknown: say so, never estimate it.',
    legacy: legacy.status === 'unknown' ? {status: 'unknown', why: legacy.reason} : {status: legacy.status, nextEasiest: legacy.nextEasiest, src: legacy.src, as_of: iso(legacy.eventTime)},
    ...(unread.length ? {notRead: unread} : {}),
  }
}
