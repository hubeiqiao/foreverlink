import {unreadWhy} from './character-panels.mjs'
import titles from '../data/achievement-titles.json' with {type: 'json'}
import catalog from '../data/statistics.json' with {type: 'json'}
import {BOSS_KILLS, placeOfBoss, placesFor, textMatches} from './instance-names.mjs'
import {loadedAddonVersion} from './live-tools.mjs'
import {newerAddon, readAgain} from './player-steps.mjs'

// The game's own Statistics tab (Character > Statistics), read by the addon. The counts belong to the character, so they
// cover every computer and every fight, logged or not.
const OTHER = {en: 'Other', zh: '其他'}
// Money the client may return as a bare copper amount.
const MONEY = new Set([326, 328, 331, 332, 333, 334, 753, 919, 921, 1146, 1147, 1148, 1150])
// These name something, so an untouched one is "none", not a count of zero.
const TEXT = new Set([1125, 1336, 1339, 1458, 1489, 1716, 1719, 2396, 2397])
function needs(c) {
  const version = loadedAddonVersion(c)
  const needs = version && version.localeCompare('0.4.65', 'en', {numeric: true}) >= 0
    ? 'the first read of the Statistics tab. The addon reads it within a minute of login, outside combat' + readAgain(c)
    : newerAddon(version, '0.4.65')
  return {why: unreadWhy(needs), needs}
}
const groupOf = new Map(catalog.categories.flatMap(group => group.ids.map(id => [id, group])))

export const isStatisticsSection = section =>
  typeof section === 'string' && (section === 'statistics' || section.startsWith('statistics.'))

const money = copper => [[1e4, 'g'], [100, 's'], [1, 'c']].map(([unit, mark], i) => [Math.floor(copper / unit) % (i ? 100 : Infinity), mark])
  .filter(([n]) => n).map(([n, mark]) => n + mark).join(' ') || 0
const label = (id, lang) => titles.titles[id]?.[lang === 'zh' ? 1 : 0] ?? `Statistic ${id}`

// Every row the tab listed, in the tab's groups. A new statistic without a known name still shows, under Other.
function rowsOf(c, lang) {
  const section = c?.sections?.statistics
  if (!section) return null
  return {meta: {src: (section.source || 'ForeverLink') + '/statistics', as_of: new Date(section.eventTime * 1000).toISOString()},
    rows: section.data.rows.map(([id, value]) => ({id, group: groupOf.get(id) ?? OTHER, name: label(id, lang), titles: titles.titles[id] ?? [],
      value: TEXT.has(id) && value === 0 ? 'none' : MONEY.has(id) && typeof value === 'number' ? money(value) : value}))}
}
// Two statistics can share an English name, so the second one shows its ID.
const put = (out, {id, name, value}) => { out[name in out ? `${name} [${id}]` : name] = value }
const about = (row, query) => {
  const places = placesFor(query), place = placeOfBoss.get(row.id)
  return place && places.length ? places.includes(place) : String(row.id) === query.trim() || row.titles.some(title => textMatches(query, title))
}

export function statisticsDetail(c, requested, lang) {
  const stats = rowsOf(c, lang)
  if (!stats) return {status: 'unknown', ...needs(c)}
  const query = requested.slice('statistics.'.length)
  const groups = {}
  for (const row of stats.rows.filter(row => !query || about(row, query) || [row.group.en, row.group.zh].some(name => textMatches(query, name)))) {
    put(groups[lang === 'zh' ? row.group.zh : row.group.en] ??= {}, row)
  }
  return {status: Object.keys(groups).length ? 'known' : 'not_found', ...stats.meta,
    note: 'Everything the game’s Statistics tab lists for this character, over its lifetime.', groups}
}

// Drop chances are not in the game's data, and none are stored here. The answer says how to work them out.
export const DROP_ODDS = 'Drop rates are not in the game data. To judge luck, take the player\'s kills of the boss and a Forever drop rate from a guide you cite: the chance of no drop so far is ' +
  '(1 - rate) ^ kills. Earlier misses do not improve the next kill\'s chance. If the kills or a cited rate are missing, say which one, and never fill in a number.'

// Boss kills only. A filter also shows a boss with no kills yet.
export function lifetimeBossKills(c, lang, filter) {
  const stats = rowsOf(c, lang)
  if (!stats) return needs(c)
  const kills = {}
  for (const row of stats.rows) if (row.group.id === BOSS_KILLS && (filter ? about(row, filter) : row.value)) put(kills, row)
  return {...stats.meta, kills, ...(filter && !Object.keys(kills).length ? {note: 'The Statistics tab has no boss under this name. It counts one or two bosses per dungeon. Lifetime kills of any other boss are unknown, not zero. measuredFights covers only the last 14 days.'} : {}),
    ...(filter ? {dropOdds: DROP_ODDS} : {})}
}
