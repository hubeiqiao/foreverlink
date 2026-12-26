import {blockedInstance, blockedQuest, closedQuest, instanceInfo, questRule} from './forever-content.mjs'
import {placesFor} from './instance-names.mjs'
import {ROTATING_WEEKLIES, logState, questAllowedFor, questsSeen} from './quest-tools.mjs'
import {completedQuests, journalNeeds} from './journals.mjs'

// "Which Stratholme quests have I done and which are left?" The quest catalog files a quest under one place, so a
// dungeon or a zone can be ticked off against the completed quests.
const ROWS = 80
const key = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
// "Stratholme quests", "斯坦索姆任务": the word says a list is wanted, not one quest.
const WORDS = /\s*(?:quests?|任务)\s*$/iu, KIND = /(?<=.)\s*(?:dungeon|副本|地下城)$/iu
const ALL = new Set(['dungeon', 'dungeons', 'alldungeon', 'alldungeons', '副本', '地下城', '所有副本', '全部副本', '全部地下城'])
const plain = zone => String(zone).replace(/^the\s+/i, '').replace(/^stockade$/i, 'Stormwind Stockade')
// The catalog writes "The Deadmines" and "The Stockade", and files both wings of Blackrock Spire under one name.
const isPlace = (place, zone) => place.keys.has(key(zone)) || place.keys.has(key(plain(zone))) || Boolean(place.stored?.includes(key(zone)))
const isDungeon = zone => instanceInfo(zone)?.kind === 'dungeon' || placesFor(plain(zone)).some(place => isPlace(place, zone))
const isRaid = zone => instanceInfo(zone)?.kind === 'raid'

/** The places a question names, or null when it names a quest. chain: the name also stands for an attunement chain. */
export function checklistPlaces(db, query, chain) {
  const text = String(query ?? '').trim(), asked = WORDS.test(text), whole = text.replace(WORDS, '')
  const everywhere = ALL.has(key(whole)), name = everywhere ? whole : whole.replace(KIND, '')
  const zones = [...new Set(Object.values(db?.quests ?? {}).map(q => q.z).filter(z => z && !blockedInstance(z)))]
  if (asked && everywhere) return {zones: zones.filter(z => isDungeon(z) && !isRaid(z)), all: true}
  const wanted = key(name)
  if (!wanted) return null
  const direct = zones.filter(z => key(z) === wanted || key(db.zonesZh?.[z]) === wanted)
  // Scholomance, UBRS and 黑上 are also attunement chains, so only the word "quests" makes them a place. A raid has
  // little else than its attunement.
  if (!asked && (chain || !direct.length)) return null
  const places = direct.length ? [] : placesFor(name)
  const named = direct.length ? direct : zones.filter(z => places.some(place => isPlace(place, z)))
  return named.length && !(chain && named.every(isRaid)) ? {zones: named} : null
}

export function questChecklist(db, {zones, all}, {snapshot, char, live, id, lang}) {
  const zh = lang !== 'en'
  const history = completedQuests(char, live, snapshot, db), done = new Set(history?.ids)
  const log = new Map((live?.sections?.quests?.data?.quests ?? []).map(q => [q.id ?? q.questID, q]))
  const seen = questsSeen(live), allowed = questAllowedFor(db, char, live)
  const level = live?.sections?.player?.data?.level ?? char?.level ?? null
  const weekly = new Set(ROTATING_WEEKLIES.flatMap(set => set.quests.map(q => q.id)))
  const wanted = new Set(zones)
  const groups = new Map(zones.map(zone => [zone, {completed: [], inLog: [], notDone: []}]))
  for (const [text, q] of Object.entries(db.quests)) {
    const quest = Number(text)
    if (!wanted.has(q.z) || blockedQuest(quest, q.n)) continue
    const group = groups.get(q.z), name = (zh && q.zn) || q.n
    if (log.has(quest)) group.inLog.push({quest, name, state: logState(log.get(quest))})
    else if (done.has(quest)) group.completed.push({quest, name})
    // The other branch of a finished quest can no longer be taken, and a rotating weekly has its own view.
    else if (allowed(quest) && !weekly.has(quest) && !(q.ex ?? []).some(other => done.has(other) || log.has(other)) && (!closedQuest(quest) || seen.has(quest))) {
      const first = !history ? [] : [...(q.pg ?? []).filter(p => !done.has(p)), ...(q.p1?.length && !q.p1.some(p => done.has(p)) ? q.p1.slice(0, 1) : [])]
      group.notDone.push({quest, name, level: q.l, ...(level !== null && q.rl > level ? {needsLevel: q.rl} : {}),
        ...(first.length ? {after: first.map(p => ({quest: p, name: (zh && db.quests[p]?.zn) || db.quests[p]?.n || null}))} : {}), ...(q.repeatable ? {repeatable: true} : {})})
    }
  }
  const page = rows => rows.sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.quest - b.quest).slice(0, ROWS)
  const label = zone => (zh && db.zonesZh?.[zone]) || zone
  const places = [...groups].filter(([, g]) => g.completed.length + g.inLog.length + g.notDone.length).map(([zone, g]) => ({place: label(zone),
    ...(history ? {completedCount: g.completed.length} : {}), notDoneCount: history ? g.notDone.length : null,
    // Every dungeon at once keeps finished quests to their names.
    ...(history ? {completed: all ? page(g.completed).map(q => q.name) : page(g.completed)} : {}), inLog: g.inLog,
    [history ? 'notDone' : 'questsHere']: all ? page(g.notDone).map(({quest, name, needsLevel, after}) => ({quest, name, ...(needsLevel ? {needsLevel} : {}), ...(after ? {after} : {})})) : page(g.notDone)}))
  return {character: id, status: history ? 'known' : 'unknown', view: 'quest_checklist', level, places,
    ...(history ? {completedFrom: history.from, ...(history.as_of ? {completedAsOf: history.as_of} : {})}
      : {completed: {...journalNeeds(live, 'completedQuests')}, reason: 'Which quests are done was not read, so questsHere lists every quest of the place and none of them is known to be open or finished.'}),
    questRule: questRule(zh),
    note: 'Only quests the catalog files under this place, for this race and class. A quest that sends the player here from another zone can be filed there instead, so do not call the list complete. ' +
      'after names a quest to finish first. The game keeps no completion dates.'}
}

export const CHECKLIST_HINT = 'For the quests of a place, call journal view chain with quest set to a place and the word quests: "Stratholme quests" or "Tanaris quests" for one place, "dungeon quests" for every dungeon. It lists completed, in the log and not done.'
