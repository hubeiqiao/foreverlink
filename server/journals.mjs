import {blockedQuest} from './forever-content.mjs'
import {unread} from './character-panels.mjs'
import {loadedAddonVersion} from './live-tools.mjs'
import {byKey, english, spellName} from './name-catalog.mjs'
import {ROTATING_WEEKLIES} from './quest-tools.mjs'
import {newerAddon, readAgain, steps} from './player-steps.mjs'

// The game's own journals and logs, read by the addon since 0.4.66: completed quests, quest details, collections,
// flight points, lockouts and bids. Each list has its own capture time. A list that was not read says what it needs.
const VERSION = '0.4.66'
const iso = at => new Date(at * 1000).toISOString()
const stamp = (section, kind) => ({src: (section.source || 'ForeverLink') + '/' + kind, as_of: iso(section.eventTime)})
const LOGIN = 'The addon reads it within a few minutes of login, outside combat. Without it, the game did not offer it.'
const READS = {
  toyList: 'The addon reads the Toy Box within a few minutes of login, outside combat. Without it, the game did not offer it.',
  lockoutDetail: 'The addon reads it when the game sends the lockouts, soon after login.',
  auctionBids: 'Open the Bids tab in the auction house.' + steps('own_auctions:bids'),
}
export function journalNeeds(c, kind) {
  const version = loadedAddonVersion(c)
  return unread(version && version.localeCompare(VERSION, 'en', {numeric: true}) >= 0 ? (READS[kind] ?? LOGIN) + (kind === 'auctionBids' ? '' : readAgain(c))
    : newerAddon(version, VERSION) + (kind === 'auctionBids' ? steps('own_auctions:bids') : ''))
}
const journal = (c, kind) => {
  const section = c?.sections?.[kind]
  return section && !(c.unavailable?.[kind]?.eventTime >= section.eventTime) ? section : null
}

export const questieSavedAt = (snapshot, id) => {
  const at = snapshot?.savedUTC?.[id?.split('-')[0] + '-Questie']
  return typeof at === 'string' && Number.isFinite(Date.parse(at)) ? at : null
}

// The game's list, read by the addon, and Questie's saved history. The game can load its list late, and a save can be
// older or newer, so a quest that either one has is completed. Only a quest that can be done again follows the newer one.
export function completedQuests(char, c, snapshot, db) {
  const full = journal(c, 'completedQuests')
  const questie = Array.isArray(char?.questieCompleted) ? {ids: char.questieCompleted, src: 'SavedVariables:Questie', as_of: null, from: 'Questie completed-quest history'} : null
  if (!full) return questie
  const added = journal(c, 'completedQuestsNew')
  const current = added?.data.base === full.data.base && added.eventTime >= full.eventTime ? added : null
  const listed = ids => [...new Set(ids)].filter(id => !blockedQuest(id)).sort((a, b) => a - b)
  const game = {ids: listed([...full.data.ids, ...current?.data.ids ?? []]), ...stamp(current ?? full, 'completedQuests'), from: 'ForeverLink completed quests'}
  if (!questie) return game
  const savedAt = questieSavedAt(snapshot, char.id)
  const saved = {...questie, ids: listed(questie.ids), as_of: savedAt && iso(Date.parse(savedAt) / 1000)}
  const [newer, older] = saved.as_of > game.as_of ? [saved, game] : [game, saved]
  const again = new Set([...ROTATING_WEEKLIES.flatMap(set => set.quests.map(row => row.id)),
    ...(journal(c, 'questDetail')?.data.rows ?? []).filter(row => row.frequency).map(row => row.id)])
  const repeats = id => again.has(id) || db?.quests?.[id]?.repeatable === true
  const have = new Set(newer.ids)
  const missing = older.ids.filter(id => !have.has(id) && !repeats(id))
  const only = (list, other) => { const ids = new Set(other.ids); return list.ids.filter(id => !ids.has(id) && !repeats(id)).length }
  const ids = listed([...newer.ids, ...missing])
  const differ = {onlyForeverLink: only(game, saved), onlyQuestie: only(saved, game)}
  return {ids, src: newer.src, as_of: newer.as_of, from: `${game.from} and ${saved.from}`,
    lists: [game, saved].map(({ids, src, as_of}) => ({src, count: ids.length, ...(as_of ? {as_of} : {})})),
    ...(differ.onlyForeverLink + differ.onlyQuestie > Math.max(25, ids.length / 20)
      ? {differ: {...differ, note: 'The two lists differ. A quest in either one counts as completed.'}} : {})}
}
export function completedSummary(snapshot, char, c, id, db) {
  const done = completedQuests(char, c, snapshot, db)
  const as_of = done?.as_of ?? questieSavedAt(snapshot, id)
  return done ? {count: done.ids.length, src: done.src, ...(as_of ? {as_of} : {}), ...(done.lists ? {lists: done.lists} : {}), ...(done.differ ? {differ: done.differ} : {})}
    : journalNeeds(c, 'completedQuests')
}

const REPEATS = {1: 'daily', 2: 'weekly', 3: 'on a schedule'}
const TAGS = {1: ['Group', '组队'], 41: ['PvP', 'PvP'], 62: ['Raid', '团队'], 81: ['Dungeon', '地下城'], 82: ['World Event', '世界事件'], 83: ['Legendary', '传说'], 84: ['Escort', '护送']}
// One row per quest in the log, keyed by quest ID. nameOf names an item from the server's catalogs.
export function questDetails(c, lang, nameOf, savedLevel) {
  const section = journal(c, 'questDetail')
  if (!section) return {rows: new Map(), questDetail: journalNeeds(c, 'questDetail')}
  const {logged, read, collapsed, rows = []} = section.data
  const items = list => list.map(([id, count, name]) => ({id, name: nameOf(id, name) ?? null, ...(count > 1 ? {count} : {})}))
  const hidden = logged > read ? logged - read : 0
  // Some clients report zero for every reward while leveling. Keep the
  // other rewards, and preserve individual zeros in a working XP feed.
  const level = c.sections.player?.data?.level ?? savedLevel
  const unknownXP = level > 0 && level < 60 && rows.every(row => row.xp == null || row.xp === 0)
  return {
    rows: new Map(rows.map(row => {
      const tag = TAGS[row.tagID]?.[lang === 'zh' ? 1 : 0] ?? row.tag
      return [row.id, {
        ...(row.frequency ? {repeats: REPEATS[row.frequency] ?? 'yes'} : {}), ...(tag ? {tag} : {}), ...(row.group ? {suggestedGroup: row.group} : {}),
        ...('tracked' in row ? {tracked: row.tracked} : {}), ...('shareable' in row ? {shareable: row.shareable} : {}),
        rewards: row.xp == null ? 'not loaded by the game' : {xp: unknownXP ? null : row.xp, copper: row.money ?? null,
          ...(row.items?.length ? {items: items(row.items)} : {}), ...(row.choices?.length ? {chooseOne: items(row.choices)} : {})},
      }]
    })),
    questDetail: stamp(section, 'questDetail'),
    ...(hidden ? {questsNotRead: {count: hidden, why: collapsed ? 'They sit under collapsed headers in the quest log. Expand them once to record the rest.' + steps('expand_quests')
      : 'The game counts them but did not list them.'}} : {}),
  }
}

export const isCollectionSection = section => typeof section === 'string' && /^collections(?:\.\w+)?$/.test(section)
// Which lists a section asks for: collections for all, collections.toys for one.
const LISTS = {mountList: /^mounts?$|^坐骑$/, petList: /pets?$|^宠物$/i, toyList: /^toys?$|^玩具$/, appearances: /^appearances?$|^transmog$|^外观$/}
const SHORT = {mountList: 'mounts', petList: 'pets', toyList: 'toys'}
export function collectionLists(c, section, db, lang, nameOf, offset = 0) {
  const wanted = section.slice('collections.'.length)
  const kinds = Object.keys(LISTS).filter(kind => LISTS[kind].test(wanted))
  // One list pages on its own. All of them together show the first rows of each.
  const start = kinds.length && Number.isSafeInteger(offset) && offset > 0 ? offset : 0, size = kinds.length ? 60 : 20
  const page = (kind, rows, row) => ({items: rows.slice(start, start + size).map(row), ...(rows.length > start + size
    ? kinds.length ? {nextOffset: start + size} : {more: `section collections.${SHORT[kind]}`} : {})})
  const name = (id, seen) => (lang === 'zh' ? seen : spellName(db, id, seen)) ?? null
  const build = {
    mountList: ({total, unread, rows = []}) => ({count: total ?? null, ...(unread ? {notRead: unread} : {}), ...(rows.length < total ? {listed: rows.length} : {}),
      ...page('mountList', rows, ([spell, seen]) => ({spell, name: name(spell, seen)}))}),
    petList: ({total, rows = []}) => {
      // Equal pets share a row.
      const listed = rows.reduce((sum, row) => sum + (row[3] ?? 1), 0)
      return {count: total ?? null, ...(listed < total ? {listed} : {}), ...page('petList', rows,
        ([species, name, level, count]) => ({species, name: name ?? null, ...(level ? {level} : {}), ...(count > 1 ? {count} : {})}))}
    },
    toyList: ({total, of, listed, rows = []}) => ({count: total ?? null, total: of ?? null,
      ...(listed ? {...(rows.length < total ? {listed: rows.length} : {}), ...page('toyList', rows, ([id, seen]) => ({id, name: nameOf(id, seen) ?? null}))}
        : total ? {list: 'Not available. The game lists toys only through the Toy Box and its search and filter, and this read did not show every toy.'} : {items: []})}),
    appearances: ({rows = []}) => ({categories: rows.map(([, category, collected, total]) => ({category, collected, total}))}),
  }
  return {...Object.fromEntries((kinds.length ? kinds : Object.keys(LISTS)).map(kind => {
    const found = journal(c, kind)
    return [kind, found ? {...build[kind](found.data), ...stamp(found, kind)} : journalNeeds(c, kind)]
  })), ...(kinds.length ? {} : {notRead: 'Heirlooms: the game lists them only through the player\'s own filter.'})}
}
// The counts and the lists are read at different times, and a journal can load late. The newer one answers.
export function newerCounts(c) {
  const at = c?.sections?.collections?.eventTime, out = {}, countsFrom = {}
  for (const [kind, field] of [['mountList', 'mounts'], ['petList', 'battlePets'], ['toyList', 'toys']]) {
    const list = journal(c, kind)
    if (list?.data.total == null || list.data.unread || !(list.eventTime > at)) continue
    if (list.data.total !== c.sections.collections.data?.[field]) [out[field], countsFrom[field]] = [list.data.total, stamp(list, kind)]
  }
  return Object.keys(out).length ? {...out, countsFrom} : {}
}
export const collectionSources = lists => Object.values(lists ?? {}).filter(list => list?.src && list.as_of)

// Known points come from the world map and from the flight maps the player opened.
export function flightMap(c, visited, asked) {
  const section = journal(c, 'flightMap')
  if (!section) return asked || visited.nodes ? {...visited, undiscovered: journalNeeds(c, 'flightMap')} : visited
  const {total, rows = []} = section.data
  const known = new Map((visited.nodes ?? []).map(({id, name}) => [id, {id, name}]))
  for (const [id, name, discovered] of rows) if (discovered) known.set(id, {id, name})
  return {status: 'known', nodes: [...known.values()], undiscovered: rows.filter(([id, , discovered]) => !discovered && !known.has(id)).map(([id, name]) => ({id, name})),
    ...(rows.length < total ? {listed: rows.length, total} : {}), ...stamp(section, 'flightMap'),
    note: 'From the world map, without the other faction\'s flight points.'}
}

export function lockoutDetails(c, list, now, db, lang) {
  const section = journal(c, 'lockoutDetail')
  if (!section) return {list, worldBosses: journalNeeds(c, 'lockoutDetail')}
  const boss = name => lang === 'zh' ? name : english(byKey(db?.names?.bosses, name)) || name
  const {rows = [], world} = section.data
  const used = new Set()
  const more = ([, , maxPlayers, extended, bosses]) => ({...(maxPlayers ? {maxPlayers} : {}), extended: extended === 1,
    ...(bosses ? {bossList: bosses.map(([name, killed]) => ({name: boss(name), killed: killed === 1}))} : {})})
  const merged = list.map(row => {
    const i = rows.findIndex(([name, difficulty], i) => !used.has(i) && name === row.name && difficulty === (row.difficulty ?? ''))
    if (i < 0) return row
    used.add(i)
    return {...row, ...more(rows[i])}
  })
  // An extended instance whose own lockout has run out is only in the detail.
  const extended = rows.filter((row, i) => !used.has(i) && row[3] === 1).map(row => ({name: row[0], difficulty: row[1] || null, locked: false, ...more(row)}))
  return {list: [...merged, ...extended], detail: stamp(section, 'lockoutDetail'),
    worldBosses: world ? {list: world.filter(([, , at]) => at > now).map(([id, name, at]) => ({id, name: boss(name), resetAt: iso(at)}))}
      : {status: 'unknown', why: 'This client does not report world boss lockouts.'}}
}

const HOURS = 3600, LONGEST_AUCTION = 48 * HOURS
const BANDS = ['under 30 minutes', '30 minutes to 2 hours', '2 to 12 hours', 'over 12 hours']
// Bids seen in the Auctions and Bids tabs. keep limits them to the item asked about.
export function auctionBids(c, now, nameOf, keep = () => true, houses = []) {
  const section = journal(c, 'auctionBids')
  const own = new Map((section?.data.own ?? []).map(([house, at, rows, full]) => [house, {at, full: full !== 0, rows: rows.map(row => [...row])}]))
  // Two equal listings can hold different bids, so each row is used once.
  const bidOn = (house, {item, quantity, buyout}) => {
    const rows = own.get(house)?.rows ?? []
    const i = rows.findIndex(row => row[0] === item && row[1] === quantity && row[2] === (buyout ?? 0))
    return i < 0 ? undefined : rows.splice(i, 1)[0][3]
  }
  const seen = (section?.data.bids ?? []).filter(([, at]) => now - at < LONGEST_AUCTION)
  const src = section && stamp(section, 'auctionBids').src
  return {
    bidOn,
    // What a listing without bidCopper means, for each house with listings.
    listingBids: own.size ? {houses: [...new Set([...own.keys(), ...houses])].map(house => {
      const read = own.get(house)
      return {house, withoutBidCopper: read?.full ? 'no bid' : 'unknown',
        ...(read ? {...(read.full ? {} : {why: (section.data.partialHouses ?? []).includes(house) ? 'The game had not finished listing your auctions here, so some auctions and bids may be missing. Open the Auctions tab and wait a few seconds.'
            : 'This house had more bids than one record holds.'}), src, as_of: iso(read.at)}
          : {why: 'The bids of this house were not read.', needs: 'Open your Auctions tab in this auction house.' + steps('own_auctions')})}
    })} : undefined,
    myBids: seen.length ? {list: seen.flatMap(([house, at, , rows]) => rows.filter(([item]) => keep({item})).map(([item, name, bid, next, buyout, leads, band]) => ({
      item, name: nameOf(item, name) ?? null, house, bidCopper: bid || null, ...(next ? {nextBidCopper: next} : {}), ...(buyout ? {buyoutCopper: buyout} : {}),
      ...(leads >= 0 ? {youLead: leads === 1} : {}), ...(BANDS[band] ? {timeLeft: BANDS[band]} : {}), seenAt: iso(at)}))),
    ...(seen.some(([, , full]) => !full) ? {incomplete: 'The Bids tab had more rows than are listed here.'} : {}), src, as_of: iso(Math.max(...seen.map(([, at]) => at)))}
      : journalNeeds(c, 'auctionBids'),
  }
}
