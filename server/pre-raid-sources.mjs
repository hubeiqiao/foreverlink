import {dungeonSource, raidSource} from './forever-content.mjs'
import {recipeSets} from './live-tools.mjs'
import {gearSource} from './name-catalog.mjs'

// A quest can be offered in a city even when its turn-in comes from a raid.
const token = /\b(?:hakkari bijous?|(?:zulian|razzashi|hakkari|gurubashi|vilebranch|witherbark|sandfury|skullsplitter|bloodscalp) coins?|qiraji (?:bindings|drape|ring|hilt|armaments|regalia))\b|哈卡莱宝石|(?:祖利安|拉扎什|哈卡莱|古拉巴什|邪枝|枯木|沙怒|碎颅|血顶)硬币|其拉(?:帝王|命令|统御|装饰|军用|祭祀)/i

// Exceptions from the owner's 916a714 in-game verification. See PERSONAL-PLANS.md.
// These edges are absent from the catalog when only the finished item is known.
const raidQuests = new Set([7787, 8751, 8756]) // MC bindings and two AQ reputation turn-ins
const raidRewards = [19019, 21200, 21205] // rank-only captures omit the quest ID
const raidCrafts = [22652, 22654, 22655, 22658, 19162] // Naxx recipes/runes and MC leather
const rankRewards = new Set([16468, 16467, 16462, 18833]) // rank vendor without a currency field
const raidGate = /\b(?:brood of nozdormu|signet ring of the bronze dragonflight|bindings of the windseeker|frozen runes?|core leather)\b|诺兹多姆的子嗣|青铜龙军团的徽记之戒|逐风者禁锢之颅|冰冻符文|熔火犬皮/i
const rankLabel = /\b(?:(?:field )?marshal|grand marshal|high warlord|warlord|general|lieutenant commander|blood guard|knight[- ](?:captain|lieutenant)|legionnaire|champion)(?:['’]s)\s|\bpvp\s+rank\b|军衔|軍銜|(?:大元帅|元帅|高阶督军|督军|将军|少校|骑士队长|中尉|勇士|军团士兵|血卫士)的/i
const pattern = /^(?:pattern|plans|schematic|design|recipe|formula|图样|设计图|结构图|配方|公式)\s*[:：]\s*(.+)$/i
const normalized = value => value.trim().toLowerCase()

export function preRaidSources(db, gear, snapshot, character, saved) {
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
  const raidItems = new Set([...raidRewards, ...raidCrafts]), dungeonItems = new Set()
  for (const [name, row] of Object.entries(snapshot?.knowledge?.raids ?? {})) {
    const index = raid(name) ? raidItems : dungeon(name) ? dungeonItems : null
    if (index) for (const item of row.items ?? []) index.add(item)
  }
  const observedNames = new Map()
  for (const key of ['pricesSaved', 'pricesNeutral', 'prices']) {
    for (const {id, name} of sections?.[key]?.data?.prices ?? []) if (name) observedNames.set(id, name)
  }
  for (const {kind, data} of character?.events ?? []) {
    if (kind !== 'loot' || !data?.id) continue
    if (data.name) observedNames.set(data.id, data.name)
    if (raid(data.instance)) raidItems.add(data.id)
    else if (dungeon(data.instance)) dungeonItems.add(data.id)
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
  const raidText = value => raid(value) || (typeof value === 'string' && (token.test(value) || raidGate.test(value)))
  const raidEntity = row => raid(row?.at?.[0]) || raid(row?.n) || raid(row?.zn)
  const raidNpc = id => raidEntity(db?.npcs?.[id])
  const names = id => [observedNames.get(id), gear?.items?.[id]?.[0], db?.items?.[id]?.n, db?.items?.[id]?.zn, db?.names?.items?.[id],
    snapshot?.auctionItems?.itemNames?.[id], snapshot?.auctionItems?.itemNamesZh?.[id],
    saved?.savedRecipes?.itemNames?.[id], saved?.savedRecipes?.itemNamesZh?.[id]].filter(Boolean)
  // Only link an actual pattern drop to its exact product name. Recipe spell
  // IDs and item IDs use different namespaces.
  const raidPatterns = new Set()
  for (const [id, item] of Object.entries(db?.items ?? {})) {
    if (item.d?.length && (pattern.test(item.n) || pattern.test(item.zn)) && item.d.every(raidNpc)) raidItems.add(Number(id))
  }
  for (const id of raidItems) for (const name of names(id)) {
    const product = name.match(pattern)?.[1]
    if (product) raidPatterns.add(normalized(product))
  }
  const raidName = name => raidText(name) || (raidPatterns.size > 0 && raidPatterns.has(normalized(name)))
  const raidItem = id => {
    const item = db?.items?.[id]
    return raidItems.has(id) || raidText(gear?.items?.[id]?.[7]) || raidText(db?.names?.gearSources?.[id]) ||
      names(id).some(raidName) || (item?.d?.length > 0 && item.d.every(raidNpc))
  }
  // Walk the reverse reagent graph once. A newly discovered dependency reaches
  // all consumers, including cycles and intermediates shared by multiple crafts.
  const products = new Map()
  for (const set of Object.values(recipeSets(character, saved))) for (const r of set.data.recipes ?? []) {
    if (!r.item) continue
    if ([r.name, r.nameZh].some(name => name && raidName(name))) raidItems.add(r.item)
    for (const [reagent] of r.mats ?? []) {
      if (!products.has(reagent)) products.set(reagent, new Set())
      products.get(reagent).add(r.item)
    }
  }
  for (const id of products.keys()) if (raidItem(id)) raidItems.add(id)
  // Set iteration also visits newly added products, at most once per ID.
  for (const id of raidItems) for (const product of products.get(id) ?? []) raidItems.add(product)
  const checked = new Map()
  function raidQuest(id, depth = 0) {
    if (raidQuests.has(id)) return true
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
    if (raidItem(item)) return null
    const labels = [label, gearSource(db, item, label)].filter(Boolean)
    if (labels.some(raidText)) return null
    const ids = rewards.get(item)
    if (quest ? raidQuest(quest) : ids?.length && ids.every(id => raidQuest(id))) return null
    if (rankRewards.has(item) || [...labels, ...names(item)].some(s => rankLabel.test(s))) return 'pvp'
    if (quest || labels.some(s => /任务奖励|任務獎勵|\bquest\b/i.test(s))) return 'quest'
    if (labels.some(s => /商人|商店|\bvendor\b/i.test(s))) return 'vendor'
    if (dungeonItems.has(item) || labels.some(dungeon)) return 'drop'
    // A bare zone and boss is not enough to establish a dungeon source.
    if (labels.some(s => /首领掉落|首領掉落|boss\s*(?:drop|loot)/i.test(s))) return null
    return 'market'
  }
}
