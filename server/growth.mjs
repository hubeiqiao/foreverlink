import {dayOf, foldGrowth, TOTALS} from './growth-record.mjs'
import {money} from './auction-economics.mjs'
import {INV} from './gear-tools.mjs'
import {historyNeeds} from './histories.mjs'
import {legacyChallengeProgress} from './legacy-challenges.mjs'
import {factionName, byKey, english, englishStanding} from './name-catalog.mjs'
import {placeOfBoss} from './instance-names.mjs'
import {profName} from './live-tools.mjs'
import {statisticsDetail} from './statistics.mjs'
import {chart, gold, goldByDay} from './visuals.mjs'
import {readAgain, steps} from './player-steps.mjs'
import titles from '../data/achievement-titles.json' with {type: 'json'}

// How the character grew: dated milestones, then and now, and series for charts. It joins the server's own daily record
// (server/growth-record.mjs) with what the addon and the game date themselves. Only this character, only what was read.
const NAMES = new Set(['growth', 'milestones', 'journey', 'timeline', 'trajectory', '成长', '成长轨迹', '成长记录', '里程碑'])
export const isGrowthSection = section => typeof section === 'string' && NAMES.has(section.trim().toLowerCase())
export const growthPointer = '成长轨迹|成长|时间线|growth|journey|timeline → first character {"view":"detail","section":"growth"}: dated milestones, then and now, and charts. Never build a timeline from other views or from memory.'

const SHOWN = 30
const SLOT_ZH = {head: '头部', neck: '颈部', shoulder: '肩部', chest: '胸部', waist: '腰部', legs: '腿部', feet: '脚', wrist: '手腕', hands: '手', finger: '手指',
  trinket: '饰品', back: '背部', main: '主手', off: '副手', ranged: '远程'}
const SLOT_EN = {main: 'main hand', off: 'off hand'}
const STANDING_ZH = ['仇恨', '敌对', '冷淡', '中立', '友善', '尊敬', '崇敬', '崇拜']
const date = at => new Date(at * 1000).toISOString().slice(0, 10)
const iso = at => new Date(at * 1000).toISOString()
const key = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// "Onyxia kills (Onyxia's Lair)" and "消灭奥妮克希亚（…）" name the boss and its place.
function bossOf(id, zh) {
  const [en = '', cn = ''] = titles.titles[id] ?? []
  const part = zh ? /^(?:消灭|杀死)(.+?)[（(](.+)[)）]$/.exec(cn) : /^(.+?) kills \((.+)\)$/i.exec(en)
  return part ? {name: part[1], place: part[2]} : {name: (zh && cn) || en || '#' + id}
}
const statisticsNaming = name => [...placeOfBoss.keys()].filter(id => [false, true].some(zh => key(bossOf(id, zh).name) === key(name)))

// The first time each item was seen worn. The kept gear changes (14 days) give the moment, the daily record gives the day.
function newGear(record, events) {
  const seen = new Set(), rows = []
  for (const [i, {eventTime, data}] of events.entries()) for (const [slot, id] of data?.items ?? []) {
    if (!(id > 0) || seen.has(id) || slot === 4 || slot === 19) continue
    seen.add(id)
    if (i) rows.push({at: eventTime, slot, id})
  }
  for (const [at, from, kind, slot, , id] of record?.log ?? []) if (kind === 'gear' && !seen.has(id)) rows.push({at, from, slot, id})
  // An item that the record already knew before was not new at that moment.
  const before = new Map((record?.log ?? []).filter(row => row[2] === 'gear').map(row => [row[5], row[0]]))
  const since = record?.kinds.gear?.since ?? Infinity
  return rows.filter(row => row.at < since || before.has(row.id) || !record.worn.includes(row.id))
}

function milestones({record, c, saved, snapshot, db, lang, itemName, events, encounters, now}) {
  const zh = lang === 'zh', t = (cn, en) => zh ? cn : en, out = []
  // after: the last read without it. The change came between the two, so one day alone would claim too much.
  const add = (at, kind, what, from) => out.push({at, kind, what, ...(from && dayOf(from) < dayOf(at) ? {after: date(from)} : {})})
  const levels = new Map((record?.log ?? []).filter(row => row[2] === 'level').map(([at, from, , , , level]) => [level, [at, from]]))
  for (const [level, at] of c?.sections?.timeLedger?.data.levels ?? []) levels.set(level, [at])
  const top = Math.max(0, ...levels.keys())
  // Every level is in the chart. The list keeps the round ones and the newest.
  for (const [level, [at, from]] of levels) if (level % 10 === 0 || level === top) add(at, 'level', t(`升到 ${level} 级`, `Reached level ${level}`), from)

  const lifetime = new Map(c?.sections?.statistics?.data.rows ?? []), readAt = c?.sections?.statistics?.eventTime ?? 0
  const kills = new Map()
  for (const row of [...encounters].filter(row => row.success === true).sort((a, b) => a.eventTime - b.eventTime)) {
    const known = kills.get(String(row.id)) ?? {name: row.encounter, at: row.eventTime, count: 0, last: 0}
    kills.set(String(row.id), {...known, count: known.count + 1, last: row.eventTime})
  }
  for (const [id, [at, name]] of Object.entries(record?.boss ?? {})) if (!(kills.get(id)?.at <= at)) kills.set(id, {...kills.get(id), name, at})
  const told = new Set(), unproven = new Map()
  const firstKill = stat => {
    const {name, place} = bossOf(stat, zh)
    return t(`首次击杀 ${name}`, `First kill: ${name}`) + (place ? t(`（${place}）`, ` (${place})`) : '')
  }
  for (const [at, from, kind, id] of record?.log ?? []) {
    if (kind !== 'kill') continue
    const fight = [...kills.values()].find(row => row.at > from - 600 && row.at <= at && statisticsNaming(row.name).includes(Number(id)))
    if (fight) told.add(fight)
    add(fight?.at ?? at, 'boss', firstKill(Number(id)), fight ? undefined : from)
  }
  for (const row of kills.values()) {
    if (!row.name || told.has(row)) continue
    const ids = statisticsNaming(row.name)
    // The game counted exactly the kills on record, so there was none before them.
    const first = ids.length === 1 && row.count > 0 && row.last <= readAt && lifetime.get(ids[0]) === row.count
    const name = zh ? snapshot?.knowledge?.encountersZh?.[row.name] ?? row.name : byKey(db?.names?.bosses, row.name) ?? row.name
    if (first) add(row.at, 'boss', firstKill(ids[0]))
    else unproven.set(dayOf(row.at), [...unproven.get(dayOf(row.at)) ?? [], {at: row.at, name}])
  }
  // One dungeon can bring a dozen of these, and the player may have killed them all before. One line per day.
  for (const rows of unproven.values()) {
    const names = rows.sort((a, b) => b.at - a.at).slice(0, 4).map(row => row.name)
    add(rows[0].at, 'boss', t('有记录以来首次击杀 ', 'First kill on record: ') + names.join(t('、', ', '))
      + (rows.length > names.length ? t(` 等，共 ${rows.length} 场`, ` and ${rows.length - names.length} more`) : ''))
  }

  for (const {at, from, slot, id} of newGear(record, events)) {
    const place = INV[slot] ?? 'gear'
    add(at, 'gear', t(`首次见到穿上 ${itemName(id) ?? '物品 #' + id}（${SLOT_ZH[place] ?? '装备'}）`, `First seen wearing ${itemName(id) ?? 'item #' + id} (${SLOT_EN[place] ?? place})`), from)
  }
  const factions = new Map((c?.sections?.rep?.data?.factions ?? []).map(row => [String(row.id), row]))
  const faction = id => zh ? factions.get(id)?.name ?? '#' + id : factionName(snapshot, db, id, factions.get(id)?.name) ?? '#' + id
  const standing = n => zh ? STANDING_ZH[n - 1] : englishStanding(n)
  const steps = new Map((saved?.context?.attune ?? []).map(row => [row.id, (zh && row.nameZh) || row.name]))
  for (const [at, from, kind, id, was, value] of record?.log ?? []) {
    if (kind === 'rep' && standing(value)) add(at, 'reputation', faction(id) + t('：', ': ') + (standing(was) ? standing(was) + ' → ' : '') + standing(value), from)
    if (kind === 'skill') {
      const passed = [300, 225, 150, 75].find(step => value >= step && (was ?? 0) < step), name = skillName(c, id, lang, db)
      if (was === null) add(at, 'profession', t(`学会 ${name}`, `Learned ${name}`), from)
      else if (passed) add(at, 'profession', t(`${name} 达到 ${passed}`, `${name} reached ${passed}`), from)
    }
    if (kind === 'pvp') add(at, 'pvp', t(`PvP 军衔达到 ${value}`, `PvP rank ${value}`), from)
    if (kind === 'attune' && steps.get(id)) add(at, 'attunement', t(`完成开门任务：${steps.get(id)}`, `Attunement done: ${steps.get(id)}`), from)
  }
  // The game dates these itself, so they can be older than the record.
  const legacy = c?.sections?.legacyChallenges ? legacyChallengeProgress(c, zh ? 'zh' : 'en').items ?? [] : []
  for (const row of legacy) if (row.completed && row.date) out.push({date: row.date, at: Date.parse(row.date) / 1000, kind: 'legacy', what: t('传承挑战：', 'Legacy challenge: ') + row.title + (row.accountWide && !row.wasEarnedByMe ? t('（账号共享）', ' (account-wide)') : '')})
  return out.filter(row => row.at <= now + 86400).sort((a, b) => b.at - a.at).map(({at, ...row}) => ({date: date(at), ...row}))
}

const skillName = (c, line, lang, db) => {
  const row = c?.sections?.skills?.data?.skills?.find(row => String(row.skillLine) === String(line))
  return profName(row?.name ?? '#' + line, {lang}, db, Number(line))
}

// The first read against now. A value without a first read has no "then" and is left out.
function change({record, c, lang, db, snapshot}) {
  const zh = lang === 'zh', rows = [], {first, kinds, days} = record
  const put = (what, then, now, show = n => n) => { if (then != null && now != null && then !== now) rows.push({what, then: show(then), now: show(now)}) }
  const start = i => days.find(row => row[i] !== null)?.[i], last = i => days.findLast(row => row[i] !== null)?.[i]
  put(zh ? '等级' : 'Level', first.level?.[0], kinds.level?.now[0])
  put(zh ? '金币' : 'Gold', start(2), last(2), money)
  put(zh ? '装备等级' : 'Item level', start(3), last(3))
  for (const [line, rank] of Object.entries(first.skill ?? {})) put(skillName(c, line, lang, db), rank, kinds.skill?.now[line])
  for (const id of TOTALS) put(titles.titles[id]?.[zh ? 1 : 0] ?? '#' + id, first.total?.[id], kinds.total?.now[id])
  const gains = (c?.sections?.rep?.data?.factions ?? []).filter(row => Number.isSafeInteger(row.value) && Number.isSafeInteger(first.rep?.[row.id]) && row.value !== first.rep[row.id])
    .sort((a, b) => Math.abs(b.value - first.rep[b.id]) - Math.abs(a.value - first.rep[a.id])).slice(0, 5)
  const reputation = gains.map(row => ({faction: zh ? row.name : factionName(snapshot, db, row.id, row.name), gained: row.value - first.rep[row.id]}))
  return {since: iso(Math.min(...Object.values(kinds).map(row => row.since))), rows, ...(reputation.length ? {reputation} : {})}
}

function charts({record, c, lang, db, now}) {
  const zh = lang === 'zh', t = (cn, en) => zh ? cn : en, day = t('日期', 'day')
  const levels = new Map((record?.days ?? []).filter(row => row[1]).map(([at, level]) => [level, at]).reverse())
  for (const [level, at] of c?.sections?.timeLedger?.data.levels ?? []) levels.set(level, at)
  const series = i => (record?.days ?? []).filter(row => row[i] !== null).map(row => [date(row[0]), row[i]])
  const moved = rows => new Set(rows.map(row => row[1])).size > 1 ? rows : []
  const skills = (record?.log ?? []).filter(row => row[2] === 'skill' && row[4] !== null)
  const starts = Object.entries(record?.first.skill ?? {}).filter(([line]) => skills.some(row => row[3] === line)).map(([line, rank]) => [record.kinds.skill.since, line, rank])
  return [
    ...chart('line', t('升级', 'Level'), [day, t('等级', 'level')], [...levels].sort((a, b) => a[1] - b[1]).map(([level, at]) => [date(at), level])),
    ...chart('line', t('身上的金币', 'Gold on hand'), [day, t('金', 'gold')], moved(series(2)).map(([at, copper]) => [at, gold(copper)])),
    ...chart('bar', t('每日净收入', 'Net gold per day'), [day, t('金', 'gold')], goldByDay(c, now)),
    ...chart('line', t('装备等级', 'Item level'), [day, t('装备等级', 'item level')], moved(series(3))),
    ...chart('line', t('专业技能', 'Professions'), [day, t('专业', 'profession'), t('等级', 'rank')],
      [...starts, ...skills.map(([at, , , line, , rank]) => [at, line, rank])].map(([at, line, rank]) => [date(at), skillName(c, line, lang, db), rank])),
  ]
}

// growth is undefined where no daily record is kept, and null before its first write.
export function growthDetail({c, saved, snapshot, db, lang, now, itemName, growth, farm, combat}) {
  const stored = growth ?? null
  // What changed since the last write is not saved yet, so add it to this answer.
  const record = growth === undefined ? null : foldGrowth(stored, c, saved, [], now)
  const input = {record, c, saved, snapshot, db, lang, now, itemName, events: (farm?.events ?? []).filter(row => row.kind === 'equip').sort((a, b) => a.eventTime - b.eventTime), encounters: combat?.encounters ?? []}
  const all = milestones(input), drawn = charts(input), compared = stored ? change(input) : null
  const missing = {
    ...(c?.sections?.timeLedger?.data ? {} : {goldLevelsAndQuestsByDay: historyNeeds(c, 'ten minutes of play' + steps('play'))}),
    ...(c?.sections?.statistics ? {} : {firstBossKillsAndLifetimeCounts: statisticsDetail(c, 'statistics', lang).needs}),
    ...(c?.sections?.equip ? {} : {gear: 'a read of the worn gear at login' + readAgain(c)}),
  }
  const ledger = c?.sections?.timeLedger
  const as_of = Math.max(0, ...['player', 'equip', 'statistics', 'skills', 'rep', 'timeLedger'].map(kind => c?.sections?.[kind]?.eventTime ?? 0))
  const found = all.length || drawn.length || compared?.rows.length || compared?.reputation
  const since = record && Math.min(...Object.values(record.kinds).map(row => row.since))
  return {record, charts: drawn, growth: {
    status: found ? 'known' : 'unknown', src: 'ForeverLink/growth', as_of: as_of ? iso(as_of) : null,
    ...(found ? {} : {why: 'No change is on record yet.', needs: record ? 'time: the record starts with this character’s values of today. Play as usual and ask again tomorrow.' : 'play with the ForeverLink addon' + steps('login')}),
    covers: {...(since ? {dailyRecordSince: iso(since)} : growth === undefined ? {dailyRecord: 'Not kept in local mode. ForeverLink Cloud and a self-hosted server keep it.'} : {}),
      ...(ledger?.data ? {playHistorySince: iso(ledger.data.since)} : {}), gearChangesAndBossFights: 'last 14 days, and what the daily record kept'},
    milestones: all.slice(0, SHOWN), ...(all.length > SHOWN ? {olderMilestones: all.length - SHOWN} : {}),
    ...(compared?.rows.length || compared?.reputation ? {thenAndNow: compared} : {}),
    ...(Object.keys(missing).length ? {notRecorded: missing} : {}),
    notes: ['Tell it as a story in order of time: milestones as a dated list (a timeline diagram is too small to read on a phone), then and now, then what is next. Say since when it covers. Before that is unknown, so never call it no progress.',
      'Days are UTC. after means the change came between that day and date. First on record says nothing about earlier kills, and an item first seen worn may be older.',
      'One answer covers one computer. If the player uses two, days on the other are missing here and its changes carry the day this one saw them.',
      ...(all.some(row => row.kind === 'attunement') ? ['Attunement steps come from the Attune addon and are unverified for Forever.'] : [])],
  }}
}
