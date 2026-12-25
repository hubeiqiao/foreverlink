import {characterExperience, englishItem, itemNames, loadedAddonVersion} from './live-tools.mjs'
import {textMatches} from './instance-names.mjs'
import {english, placeName} from './name-catalog.mjs'
import {addLoot} from './history-schema.mjs'
import {unread} from './character-panels.mjs'
import {newerAddon, steps} from './player-steps.mjs'

// Small histories that the addon keeps for one character and sends whole (docs/OLD-HELPERS.md). What nobody recorded is
// unknown, so every answer says since when its history covers.
export const HISTORY_ADDON = '0.4.67'
const iso = t => Number.isFinite(t) && t > 0 && t < 1e11 ? new Date(t * 1000).toISOString() : null
// A header without data is no history.
const stored = (c, kind) => c?.sections?.[kind]?.data ? c.sections[kind] : undefined
const source = (section, kind) => ({src: (section.source || 'ForeverLink') + '/' + kind, as_of: iso(section.eventTime)})

// Why there is no history yet: an older addon, or nothing to record so far.
export function historyNeeds(c, nothingYet) {
  const version = loadedAddonVersion(c)
  return version && version.localeCompare(HISTORY_ADDON, 'en', {numeric: true}) >= 0 ? nothingYet
    : newerAddon(version, HISTORY_ADDON, ', which records this from the day it is installed') + '. Earlier play cannot be recovered.'
}

const npcName = (db, id, lang) => {
  const npc = db?.npcs?.[id]
  return (lang === 'en' ? npc?.n : npc?.zn || npc?.n) || null
}

// The boss health the client reported at each wipe.
export function wipeHealth(c, db, lang) {
  const section = stored(c, 'bossHealth')
  const rows = section?.data.rows ?? []
  // The client documents a percentage. If every value ever seen is 1 or less, it could be a fraction instead: say nothing.
  const readable = rows.some(row => row.units.some(([, left]) => left > 1))
  const show = row => row.units.map(([creature, left]) => ({creature, ...(npcName(db, creature, lang) ? {name: npcName(db, creature, lang)} : {}), remainingPct: left}))
  const usable = readable ? rows : []
  const same = row => row.units.map(([creature]) => creature).sort((a, b) => a - b).join()
  const average = row => row.units.reduce((sum, [, left]) => sum + left, 0) / row.units.length
  return {
    // The addon and the combat log stamp the same moment with clocks of whole seconds and milliseconds.
    of(id, at) {
      const row = usable.filter(row => row.id === id && Math.abs(row.at - at) <= 5).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0]
      return row && show(row)
    },
    best(id, from = 0) {
      const attempts = usable.filter(row => row.id === id && row.at >= from).sort((a, b) => b.at - a.at)
      if (!attempts.length) return
      // Attempts that ended with other bosses engaged, such as a later phase, are not comparable by health.
      const alike = attempts.filter(row => same(row) === same(attempts[0]) && row.difficulty === attempts[0].difficulty)
      const best = alike.reduce((a, b) => average(b) < average(a) ? b : a)
      return {at: iso(best.at), bosses: show(best), comparedWipes: alike.length,
        ...(alike.length < attempts.length ? {otherWipes: attempts.length - alike.length,
          note: 'otherWipes ended with a different set of bosses or difficulty and are not compared.'} : {})}
    },
    meta: section ? {...source(section, 'bossHealth'), since: iso(section.data.since),
      note: 'Boss health left at each wipe, as the game reported it when the pull ended. The game reports none for many bosses, so a wipe without it is unknown.'}
      : unread(historyNeeds(c, 'nothing the player can do: the game reported no boss health for the wipes so far. How close they came is unknown')),
  }
}

export const isLootSection = section => typeof section === 'string' && (section === 'loot' || section.startsWith('loot.'))
export const isHistorySection = section => isLootSection(section) || ['progress', 'leveling', 'levelling', 'xp', 'experience', 'timeLedger'].includes(section)

// Experience from each level to the next, 1 to 59. https://warcraft.wiki.gg/wiki/Experience_to_level (original curve, 4,084,700 in all).
// Used only when the character's own requirement at its level is the same number.
const XP_TO_NEXT = [400, 900, 1400, 2100, 2800, 3600, 4500, 5400, 6500, 7600, 8800, 10100, 11400, 12900, 14400, 16000, 17700, 19400, 21300, 23200, 25200, 27300, 29400, 31700, 34000, 36400, 38900, 41400, 44300, 47400, 50800, 54500, 58600, 62800, 67100, 71600, 76100, 80800, 85700, 90700, 95800, 101000, 106300, 111800, 117500, 123200, 129100, 135100, 141200, 147500, 153900, 160400, 167100, 173900, 180800, 187900, 195000, 202300, 209800]
const MIN_SECONDS = 1800
const hours = seconds => Math.round(seconds / 360) / 10
const total = (rows, i) => rows.reduce((sum, row) => sum + (row[i] ?? 0), 0)
const perHour = (value, seconds) => seconds > 0 ? Math.round(value / seconds * 3600) : null

function pace(data, level) {
  // The newest ten hours near this level. Older levels had other monsters and other quests.
  const rows = []
  let seconds = 0
  for (const row of [...data.rows].reverse()) {
    if (row[5] === null || !row[3] || row[2] < level - 2 || row[2] > level) continue
    if (seconds >= 10 * 3600) break
    rows.push(row)
    seconds += row[3]
  }
  const xp = total(rows, 5), gaining = rows.filter(row => row[5] > 0)
  const rested = rows.every(row => row[6] !== null) ? Math.round(total(rows, 6) / 2) : null
  return rows.length ? {seconds, xp, rested, quests: total(rows, 7), gainingSeconds: total(gaining, 3), from: rows.at(-1)[0] * 3600} : null
}
// Fastest to slowest: every active hour like the ones with a gain, or like all of them, without the rested bonus.
function estimate(speed, needed) {
  const plain = speed ? speed.xp - (speed.rested ?? 0) : 0
  if (!speed || speed.seconds < MIN_SECONDS || plain <= 0) return {status: 'unknown', why: 'Needs at least 30 minutes of recorded active play with experience near this level.'}
  return {activeHours: [speed.gainingSeconds, speed.seconds].map(seconds => hours(needed / plain * seconds))}
}

export function paceSummary(c) {
  const section = stored(c, 'timeLedger'), now = characterExperience(c)
  const speed = section && now && pace(section.data, now.level)
  const next = speed && estimate(speed, now.xpToLevel)
  if (!next?.activeHours) return
  return {xpPerActiveHour: perHour(speed.xp, speed.seconds), nextLevelActiveHours: next.activeHours, basedOnActiveHours: hours(speed.seconds),
    since: iso(section.data.since), more: 'character view detail, section progress'}
}

export function recordedGold(c, now, days = 30) {
  const section = stored(c, 'timeLedger')
  const rows = section?.data.gold.filter(row => (row[0] + 1) * 86400 > now - days * 86400) ?? []
  if (!rows.length) return section ? undefined : unread(historyNeeds(c, 'the first gold change' + steps('play')))
  const [quests, lootedCoins, vendorSales, vendorCosts, mailReceived, mailSent, auctionHouse, net] = Array.from({length: 8}, (_, i) => total(rows, i + 1))
  return {...source(section, 'timeLedger'), since: iso(section.data.since), days: new Set(rows.map(row => row[0])).size, net,
    bySource: Object.fromEntries(Object.entries({quests, lootedCoins, vendorSales, vendorCosts, mailReceived, mailSent, auctionHouse,
      other: net - quests - lootedCoins - vendorSales - vendorCosts - mailReceived - mailSent - auctionHouse}).filter(([, copper]) => copper !== 0)),
    note: 'Copper, by the window that was open. Only sources with a recorded change are listed. vendorCosts include repairs. Auction sales arrive by mail, so they are in mailReceived. ' +
      'other is trainers, flights, trades and changes without a window. Do not add this to Journalator’s totals: both count the same gold.'}
}

export function progressDetail(c, db, lang, now) {
  const section = stored(c, 'timeLedger')
  if (!section) return unread(historyNeeds(c, 'ten minutes of play' + steps('play')))
  const {data} = section, current = characterExperience(c), level = current?.level
  const speed = current && pace(data, level)
  const label = key => {
    const kind = key[0] === 'i' ? 'instances' : 'maps'
    const name = data.places[key] ?? null
    return name && lang === 'en' ? placeName(db, name, key.slice(1), kind) : name ?? (key === '?' ? null : key)
  }
  const rate = rows => {
    const readable = rows.filter(row => row[5] !== null), withGold = rows.filter(row => row[8] !== null)
    return {activeMinutes: Math.round(total(rows, 3) / 60),
      ...(readable.length ? {xpPerActiveHour: perHour(total(readable, 5), total(readable, 3))} : {}),
      ...(withGold.length ? {copperPerActiveHour: perHour(total(withGold, 8), total(withGold, 3))} : {})}
  }
  const groups = Map.groupBy ? Map.groupBy(data.rows, row => row[1]) : data.rows.reduce((map, row) => map.set(row[1], [...map.get(row[1]) ?? [], row]), new Map())
  const places = [...groups].filter(([key, rows]) => key !== '?' && total(rows, 3) >= 1200).map(([key, rows]) =>
    ({place: label(key), levels: [...new Set([Math.min(...rows.map(row => row[2])), Math.max(...rows.map(row => row[2]))])], ...rate(rows)}))
    .sort((a, b) => (b.xpPerActiveHour ?? -1) - (a.xpPerActiveHour ?? -1) || (b.copperPerActiveHour ?? 0) - (a.copperPerActiveHour ?? 0)).slice(0, 10)
  const curve = current && XP_TO_NEXT[level - 1] === current.xpMax
  const toSixty = curve ? XP_TO_NEXT.slice(level - 1).reduce((sum, xp) => sum + xp, -current.xp) : null
  const questName = id => (lang === 'en' ? db?.quests?.[id]?.n : db?.quests?.[id]?.zn || db?.quests?.[id]?.n) || null
  const gold = recordedGold(c, now)
  return {status: 'known', ...source(section, 'timeLedger'), since: iso(data.since),
    recorded: {activeHours: hours(total(data.rows, 3)), afkHours: data.rows.every(row => row[4] === null) ? null : hours(total(data.rows, 4))},
    ...(speed ? {pace: {from: iso(speed.from), activeHours: hours(speed.seconds), xpGained: speed.xp, xpPerActiveHour: perHour(speed.xp, speed.seconds),
      xpPerHourWhileGaining: perHour(speed.xp, speed.gainingSeconds), fromQuests: speed.quests, restedBonus: speed.rested}} : {}),
    ...(current ? {nextLevel: {level: level + 1, xpNeeded: current.xpToLevel, ...estimate(speed, current.xpToLevel)},
      level60: curve ? {xpNeeded: toSixty, ...estimate(speed, toSixty)}
        : {status: 'unknown', why: 'This character’s experience requirement differs from the known table, so the total to 60 is not known.'}} : {}),
    places, levelUps: [...data.levels].reverse().slice(0, 20).map(([level, at, seconds]) => ({level, at: iso(at), hoursOnline: seconds === null ? null : hours(seconds)})),
    recentQuests: [...data.quests].reverse().slice(0, 10).map(([id, at, xp, copper]) => ({id, ...(questName(id) ? {name: questName(id)} : {}), at: iso(at), xp, copper})),
    recentHours: [...data.rows].reverse().slice(0, 12).map(row => ({hour: iso(row[0] * 3600), place: label(row[1]), level: row[2],
      afkMinutes: row[4] === null ? null : Math.round(row[4] / 60), ...rate([row])})),
    ...(gold ? {gold} : {}),
    notes: ['Estimates are ranges of active play without the rested bonus: every hour like the recorded hours with experience, or like all recorded hours, towns included. When restedBonus is null the client did not tell, and the bonus is still in the estimate. The pace changes with level, so level60 is rough.',
      'AFK time is counted apart. The client marks a player as AFK only after about five minutes without input, so short breaks count as active.',
      'A place gets the experience of quests handed in there, also when the work was done elsewhere. hoursOnline is the recorded time on the level before, null when its start was not recorded.',
      'The ledger cannot tell group play from solo play or what the player was doing, and play before since is not in it. Play on several computers is added up. After a client crash, hours and days that were played again from an older save keep one of the two versions, not their sum, so totals are a lower limit.']}
}

// What this player found in the corpses they looted. `loot.<creature or item>` takes a name or an ID.
export function lootDetail(c, saved, snapshot, db, lang, requested) {
  const section = stored(c, 'lootLedger'), lost = c?.unavailable?.lootLedger
  // The addon reports this when the client has no function that names the corpse behind a loot slot.
  const stopped = lost && !(lost.eventTime < section?.eventTime) && {reason: 'This game client does not tell which corpse an item came from, so loot by creature cannot be recorded. Looting more corpses will not help.'}
  if (!section) return stopped ? {status: 'unknown', why: stopped.reason} : unread(historyNeeds(c, 'the first corpses you loot' + steps('play')))
  const {since, names} = section.data, skipped = section.data.files.reduce((sum, row) => sum + row[3], 0)
  const counts = new Map()
  for (const [creature, , , open, closed] of section.data.rows) counts.set(creature, addLoot(counts.get(creature), addLoot(open, closed)))
  const rows = [...counts].map(([creature, loot]) => [creature, ...loot]).sort((a, b) => b[2] - a[2])
  const known = itemNames(c, saved, {lang}, db, lang === 'en' ? snapshot?.auctionItems?.itemNames : {})
  const itemName = id => (lang === 'en' ? englishItem(db, id, known[id]) : known[id]) || null
  const creatureName = id => (lang === 'en' ? english(db?.npcs?.[id]?.n, names[id]) : names[id] || db?.npcs?.[id]?.zn) || names[id] || npcName(db, id, lang)
  const percent = (part, all) => Math.round(part / all * 1000) / 10
  const named = (id, name) => ({id, ...(name ? {name} : {})})
  const found = (item, row) => ({corpsesWithIt: item[1], count: item[2], percentOfCorpses: percent(item[1], row[2])})
  const show = (row, limit) => ({...named(row[0], creatureName(row[0])), since: iso(row[1] * 86400), corpsesLootedByYou: row[2], ...(row[3] ? {inGroup: row[3]} : {}),
    ...(row[4] ? {incomplete: true} : {}), items: [...row[5]].sort((a, b) => b[1] - a[1]).slice(0, limit).map(item => ({...named(item[0], itemName(item[0])), ...found(item, row)})),
    ...(row[5].length > limit ? {moreItems: row[5].length - limit} : {})})
  const meta = {...source(section, 'lootLedger'), ...(stopped ? {recordingStopped: stopped.reason} : {}), since: iso(since), creaturesRecorded: rows.length, windowsLeftOut: skipped,
    note: 'Corpses this player looted, never kills: a corpse without loot cannot be opened and is not counted. windowsLeftOut could not be matched to a corpse. ' +
      'inGroup corpses may have lost items to other players or rolls. incomplete means more kinds of items dropped than are listed, so a missing item is unknown there. ' +
      'Counts from several computers or saved files are added up. They are a lower limit: after a client crash, a creature that was already in the older save keeps the larger of its two counts, not their sum.',
    luck: 'To say how unlucky the player is, use a cited drop rate for WoW Forever: the chance of no drop in N corpses is (1 - rate)^N. Without a cited rate, give the counts and say that luck cannot be judged. Drop rates are often per kill, and the kills are not known.'}
  const query = requested.slice('loot.'.length).trim()
  if (!query) return {status: 'known', ...meta, creatures: rows.slice(0, 15).map(row => show(row, 5)),
    ...(rows.length > 15 ? {moreCreatures: rows.length - 15} : {}), more: 'section loot.<creature or item> shows all of its items or creatures.'}
  const matches = (id, ...labels) => String(id) === query || labels.some(label => textMatches(query, label))
  const creatures = rows.filter(row => matches(row[0], names[row[0]], db?.npcs?.[row[0]]?.n, db?.npcs?.[row[0]]?.zn))
  const items = rows.flatMap(row => row[5].filter(item => matches(item[0], known[item[0]], db?.items?.[item[0]]?.n, db?.items?.[item[0]]?.zn)).map(item => [item, row]))
    .sort((a, b) => b[0][1] - a[0][1])
  return creatures.length || items.length ? {status: 'known', ...meta,
    ...(creatures.length ? {creatures: creatures.slice(0, 5).map(row => show(row, 40)), ...(creatures.length > 5 ? {moreCreatures: creatures.length - 5} : {})} : {}),
    ...(items.length ? {items: items.slice(0, 25).map(([item, row]) => ({...named(item[0], itemName(item[0])), creature: named(row[0], creatureName(row[0])), ...found(item, row), corpsesLootedByYou: row[2]})),
      ...(items.length > 25 ? {moreSources: items.length - 25} : {})} : {})}
    : {status: 'not_found', ...meta, note: 'No recorded creature or item has this name. That is unknown, not zero: ask for the creature to see how many of its corpses were looted.'}
}
