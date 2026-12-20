import {dungeonSource, raidSource} from './forever-content.mjs'
import {gearSource} from './name-catalog.mjs'

// A quest can be offered in a city even when its turn-in comes from a raid.
const token = /\b(?:hakkari bijous?|(?:zulian|razzashi|hakkari|gurubashi|vilebranch|witherbark|sandfury|skullsplitter|bloodscalp) coins?|qiraji (?:bindings|drape|ring|hilt|armaments|regalia))\b|哈卡莱宝石|(?:祖利安|拉扎什|哈卡莱|古拉巴什|邪枝|枯木|沙怒|碎颅|血顶)硬币|其拉(?:帝王|命令|统御|装饰|军用|祭祀)/i

export function preRaidSources(db, gear, snapshot, character) {
  const sections = character?.sections
  const raids = new Set(), dungeons = new Set()
  for (const {name, raid} of sections?.lockouts?.data?.lockouts ?? []) {
    if (name && typeof raid === 'boolean') (raid ? raids : dungeons).add(name)
  }
  const position = sections?.pos?.data
  if (position?.instance && ['raid', 'party'].includes(position.instanceType)) {
    (position.instanceType === 'raid' ? raids : dungeons).add(position.instance)
  }
  const observed = (value, places) => !!places.size && typeof value === 'string' &&
    value.split(/[|·]/).some(part => places.has(part.trim()))
  const raid = value => raidSource(value) || observed(value, raids)
  const dungeon = value => dungeonSource(value) || observed(value, dungeons)
  // Despite its name, knowledge.raids also contains dungeon loot tables.
  const raidItems = new Set(), dungeonItems = new Set()
  for (const [name, row] of Object.entries(snapshot?.knowledge?.raids ?? {})) {
    const index = raid(name) ? raidItems : dungeon(name) ? dungeonItems : null
    if (index) for (const item of row.items ?? []) index.add(item)
  }
  const rewards = new Map(), requirements = new Map()
  for (const [quest, row] of Object.entries(snapshot?.quest_rewards ?? {})) {
    for (const item of row.items ?? []) {
      if (!rewards.has(item)) rewards.set(item, [])
      rewards.get(item).push(Number(quest))
    }
  }
  for (const row of snapshot?.rep_quests ?? []) {
    for (const id of row.ids ?? []) if (row.requirements?.length) requirements.set(id, row.requirements)
  }
  const active = new Map((sections?.quests?.data?.quests ?? []).map(q => [q.id, q]))
  const raidText = value => raid(value) || (typeof value === 'string' && token.test(value))
  const raidEntity = row => raid(row?.at?.[0]) || raid(row?.n) || raid(row?.zn)
  const raidNpc = id => raidEntity(db?.npcs?.[id])
  const raidItem = id => {
    const item = db?.items?.[id]
    return raidItems.has(id) || raid(gear?.items?.[id]?.[7]) || raid(db?.names?.gearSources?.[id]) ||
      [item?.n, item?.zn, db?.names?.items?.[id], snapshot?.auctionItems?.itemNames?.[id]].some(raidText) ||
      (item?.d?.length > 0 && item.d.every(raidNpc))
  }
  const checked = new Map()
  function raidQuest(id, depth = 0) {
    if (checked.has(id)) return checked.get(id)
    if (depth > 48) return false
    checked.set(id, false) // break cycles in partial or overlapping chains
    const q = db?.quests?.[id], log = active.get(id)
    const blocked = [q?.n, q?.zn, q?.z, q?.o, q?.zo, db?.names?.quests?.[id], log?.title, log?.zone,
      log?.objectiveSummary].some(raidText) || log?.objectives?.some(o => raidText(o.objectiveText)) ||
      [q?.s, q?.f].some(ref => ref?.item?.some(raidItem) || ref?.npc?.some(raidNpc) ||
        ref?.obj?.some(obj => raidEntity(db?.objects?.[obj]))) ||
      requirements.get(id)?.some(r => raidItem(r.item) || raidText(r.nameZh)) ||
      q?.pg?.some(parent => raidQuest(parent, depth + 1)) ||
      (q?.p1?.length > 0 && q.p1.every(parent => raidQuest(parent, depth + 1)))
    checked.set(id, blocked)
    return blocked
  }
  return (item, label, quest) => {
    if (!label || raidItems.has(item)) return false
    const labels = [label, gearSource(db, item, label)]
    if (labels.some(raidText)) return false
    // Outdoor boss labels can give only the zone and boss. Require a dungeon
    // observation in that case instead of maintaining a list of raid bosses.
    if (labels.some(s => /首领掉落|首領掉落|boss\s*(?:drop|loot)/i.test(s)) &&
        !dungeonItems.has(item) && !labels.some(dungeon)) return false
    const ids = rewards.get(item)
    return quest ? !raidQuest(quest) : !(ids?.length && ids.every(id => raidQuest(id)))
  }
}
