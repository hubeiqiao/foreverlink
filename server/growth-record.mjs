import {placeOfBoss} from './instance-names.mjs'

// One small record per character of how it grew: what each value was when first read, what changed since, and one row
// per day played. The server writes it about once a day, when a later day begins (server/live-do.mjs), so a day keeps its
// last known values. It holds the player's own character only. Nothing is filled in for days or values nobody read.
const DAY = 86400
const DAYS = 180, WORN = 300, BOSSES = 200
const KEEP = {level: 60, skill: 150, gear: 120, rep: 120, kill: 60, attune: 60, pvp: 40}
// Lifetime counts of the game's Statistics tab that show growth at any level: quests, creatures, dungeons and raids, deaths.
export const TOTALS = [98, 107, 932, 933, 934, 64184, 60]

const count = n => Number.isSafeInteger(n) && n >= 0
const time = n => Number.isFinite(n) && n > 1e9 && n < 1e11
export const dayOf = at => Math.floor(at / DAY)

// What a capture says about each kind: when it was read, and the values by ID.
function readings(c, saved) {
  const out = {}, {player, equip, skills, rep, statistics, pvp} = c?.sections ?? {}
  const add = (kind, at, entries) => { if (time(at) && entries.length) out[kind] = {at, now: Object.fromEntries(entries)} }
  if (player?.data?.level > 0) add('level', player.eventTime, [[0, player.data.level]])
  // Shirt and tabard say nothing about growth.
  add('gear', equip?.eventTime, (equip?.data?.items ?? []).filter(([slot, id]) => id > 0 && slot !== 4 && slot !== 19).map(([slot, id]) => [slot, id]))
  add('skill', skills?.eventTime, (skills?.data?.skills ?? []).filter(row => row.kind === 'profession' && row.skillLine && row.rank > 0).map(row => [row.skillLine, row.rank]))
  add('rep', rep?.eventTime, (rep?.data?.factions ?? []).filter(row => row.id && row.standing > 0).map(row => [row.id, row.standing]))
  const counts = new Map(statistics?.data?.rows ?? [])
  add('kill', statistics?.eventTime, [...placeOfBoss.keys()].filter(id => count(counts.get(id))).map(id => [id, counts.get(id)]))
  add('total', statistics?.eventTime, TOTALS.filter(id => count(counts.get(id))).map(id => [id, counts.get(id)]))
  if (count(pvp?.data?.rank)) add('pvp', pvp.eventTime, [[0, pvp.data.rank]])
  const {attune, saved_at} = saved?.context ?? {}
  add('attune', Date.parse(saved_at?.attune) / 1000, (attune ?? []).filter(row => row.id && Number.isFinite(row.percent)).map(row => [row.id, row.percent >= 100 ? 1 : 0]))
  return out
}
const factionValues = c => Object.fromEntries((c?.sections?.rep?.data?.factions ?? []).filter(row => row.id && Number.isSafeInteger(row.value)).map(row => [row.id, row.value]))

// Whether a change of one value is worth a dated line. was is undefined when the value was never read before.
const changed = {
  level: (was, now) => now > was,
  // Skills can load one at a time, so a high rank that was missing before is no new profession.
  skill: (was, now) => was === undefined ? now <= 75 : now !== was,
  // A faction or boss that shows up later may only have been hidden before.
  rep: (was, now) => was !== undefined && now !== was,
  kill: (was, now) => was === 0 && now > 0,
  attune: (was, now) => was === 0 && now === 1,
  pvp: (was, now) => now > was,
}

function money(c) {
  const [best] = ['player', 'bags'].map(kind => c?.sections?.[kind]).filter(row => count(row?.data?.money) && time(row.eventTime)).sort((a, b) => b.eventTime - a.eventTime)
  return best?.data.money ?? null
}

// Which kinds a capture can add to a record that lacks them.
export const newKinds = (record, c, saved, now = Date.now() / 1000) => Object.entries(readings(c, saved))
  .filter(([kind, {at}]) => !record?.kinds[kind] && at <= now + DAY).map(([kind]) => kind)

// Adds one capture. fights: this character's boss kills as [boss ID, name, time]. The record passed in is not changed.
export function foldGrowth(record, c, saved, fights = [], now = Date.now() / 1000) {
  const next = record ? structuredClone(record) : {v: 1, kinds: {}, first: {}, worn: [], log: [], days: [], boss: {}}
  for (const [kind, {at, now: values}] of Object.entries(readings(c, saved))) {
    if (at > now + DAY) continue // a wrong clock must not outlive every later read
    const old = next.kinds[kind]
    if (!old) {
      next.kinds[kind] = {since: at, at, now: values}
      if (kind === 'level' || kind === 'skill' || kind === 'total') next.first[kind] = values
      if (kind === 'rep') next.first.rep = factionValues(c)
      if (kind === 'gear') next.worn = Object.values(values)
      continue
    }
    if (at < old.at) continue
    for (const [key, value] of Object.entries(values)) {
      const was = old.now[key]
      if (kind === 'gear') {
        if (next.worn.includes(value)) continue
        next.worn.push(value)
      } else if (!changed[kind]?.(was, value)) continue
      next.log.push([at, old.at, kind, key, was ?? null, value])
    }
    next.kinds[kind] = {since: old.since, at, now: kind === 'gear' || kind === 'skill' ? values : {...old.now, ...values}}
  }
  for (const [id, name, at] of fights) {
    const old = next.boss[id]
    if (time(at) && at <= now + DAY && (!old || at < old[0])) next.boss[id] = [at, name]
  }
  const at = c?.sections?.player?.eventTime
  if (time(at) && at <= now + DAY) {
    const itemLevel = c.sections.stats?.data?.itemLevel?.equipped
    const row = [at, c.sections.player.data.level ?? null, money(c), itemLevel > 0 ? Math.round(itemLevel * 10) / 10 : null]
    const same = next.days.findIndex(day => dayOf(day[0]) === dayOf(at))
    if (same < 0) next.days.push(row)
    else if (at >= next.days[same][0]) next.days[same] = row.map((value, i) => value ?? next.days[same][i])
    next.days = next.days.sort((a, b) => a[0] - b[0]).slice(-DAYS)
  }
  const kept = {}
  next.log = next.log.reverse().filter(row => (kept[row[2]] = (kept[row[2]] ?? 0) + 1) <= KEEP[row[2]]).reverse()
  next.worn = next.worn.slice(-WORN)
  next.boss = Object.fromEntries(Object.entries(next.boss).sort((a, b) => a[1][0] - b[1][0]).slice(0, BOSSES))
  return Object.keys(next.kinds).length ? next : null
}

// Takes back what may belong to another character with the same helper ID (server/namesakes.mjs).
export function dropGrowth(record, uncertain) {
  const next = structuredClone(record)
  for (const [at, , kind, key, was, value] of [...next.log].reverse()) {
    if (!uncertain(at)) continue
    if (kind === 'gear') next.worn = next.worn.filter(item => item !== value)
    if (was === null) delete next.kinds[kind]?.now[key]
    else if (next.kinds[kind]) next.kinds[kind].now[key] = was
  }
  next.log = next.log.filter(row => !uncertain(row[0]))
  next.days = next.days.filter(row => !uncertain(row[0]))
  next.boss = Object.fromEntries(Object.entries(next.boss).filter(([, [at]]) => !uncertain(at)))
  for (const [kind, row] of Object.entries(next.kinds)) {
    if (uncertain(row.since)) {
      delete next.kinds[kind]
      delete next.first[kind]
      if (kind === 'gear') next.worn = []
    } else if (uncertain(row.at)) row.at = next.log.findLast(entry => entry[2] === kind)?.[0] ?? row.since
  }
  return Object.keys(next.kinds).length ? next : null
}
