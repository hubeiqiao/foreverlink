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
const allianceRewards = new Set([16468, 16467, 16462, 18833]) // rank vendor without a currency field
const raidOnly = [22736] // Naxxramas, per the owner's 60773d8 review of an unidentified drop
const raidGate = /\b(?:brood of nozdormu|signet ring of the bronze dragonflight|bindings of the windseeker|frozen runes?|core leather)\b|诺兹多姆的子嗣|青铜龙军团的徽记之戒|逐风者禁锢之颅|冰冻符文|熔火犬皮/i
// Match possessive item names and standalone vendor titles. A title inside
// a longer boss name (e.g. a name ending in 将军) does not identify a reward.
const allianceRank = /(?:^|[|·])\s*(?:(?:(?:field |grand )?marshal|lieutenant commander|knight[- ](?:captain|lieutenant))(?:['’]s\s|$)|(?:大?元[帅帥]|少校|[骑騎]士[队隊][长長]|中尉)(?:的|$))/i
const hordeRank = /(?:^|[|·])\s*(?:(?:(?:high )?warlord|general|blood guard|legionnaire|champion)(?:['’]s\s|$)|(?:(?:高[阶階])?督[军軍]|[将將][军軍]|勇士|[军軍][团團]士兵|血[卫衛]士)(?:的|$))/i
const rankLabel = /\bpvp\s+rank\b|[军軍][衔銜]/i
const side = value => /^(?:alliance|联盟|聯盟|ally|a)$/i.test(value) ? 'alliance'
  : /^(?:horde|部落|h)$/i.test(value) ? 'horde' : null
const unknownDrop = /^(?:(?:boss\s*)?(?:drop|loot)|(?:首[领領]|物品)?掉落|(?:unknown(?: source| drop| boss)?|no source|n\/a)|未知(?:[来來]源|掉落|首[领領])?|[来來]源未知|[?？-]+)$/i
const pattern = /^(?:pattern|plans|schematic|design|recipe|formula|图样|设计图|结构图|配方|公式)\s*[:：]\s*(.+)$/i
const normalized = value => value.trim().toLowerCase()

// The side whose PvP rank an item needs. Both flags are false when only the rank is named.
export function rankReward(item, text) {
  const alliance = allianceRewards.has(item) || text.some(s => allianceRank.test(s))
  const horde = text.some(s => hordeRank.test(s))
  if (!alliance && !horde && !text.some(s => rankLabel.test(s))) return null
  return {alliance: alliance || text.some(s => /\balliance\b|[联聯]盟/i.test(s)), horde: horde || text.some(s => /\bhorde\b|部落/i.test(s))}
}

// A created item or a quest reward pushed into bags is not a drop.
export function observedDrops(character) {
  const rows = new Map()
  for (const {kind, data, eventTime} of character?.events ?? []) {
    if (kind !== 'loot' || !data?.id || !data.instance || (data.origin && data.origin !== 'loot')) continue
    if (rows.has(data.id) && rows.get(data.id).at >= eventTime) continue
    rows.set(data.id, {instance: data.instance, at: eventTime ?? 0, src: 'ForeverLink/loot',
      as_of: eventTime > 0 ? new Date(eventTime * 1000).toISOString() : null})
  }
  return rows
}

export function preRaidSources(db, gear, snapshot, character, saved, armoryFaction, drops = observedDrops(character)) {
  const sections = character?.sections
  const faction = side(sections?.player?.data?.faction) ?? side(saved?.faction) ?? side(armoryFaction)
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
  const raidItems = new Set([...raidRewards, ...raidCrafts, ...raidOnly]), dungeonItems = new Set()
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
  }
  const observedDungeon = id => dungeon(drops.get(id)?.instance)
  for (const [id, {instance}] of drops) {
    if (raid(instance)) raidItems.add(id)
    else if (dungeon(instance)) {
      raidItems.delete(id)
      dungeonItems.add(id)
    }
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
    if (observedDungeon(id)) return false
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
    if (observedDungeon(item)) return 'drop'
    if (raidItem(item)) return null
    const labels = [label, gearSource(db, item, label)].filter(Boolean)
    if (labels.some(raidText)) return null
    const ids = rewards.get(item)
    if (quest ? raidQuest(quest) : ids?.length && ids.every(id => raidQuest(id))) return null
    const text = [...labels, ...names(item)]
    const reward = rankReward(item, text)
    if (reward) {
      // Unresolved or contradictory rank labels must not fall through to a
      // gold vendor, an auction listing or the opposite faction's shortlist.
      const {alliance: a, horde: h} = reward
      return a !== h && (a ? 'alliance' : 'horde') === faction ? 'pvp' : null
    }
    if (quest || labels.some(s => /任务奖励|任務獎勵|\bquest\b/i.test(s))) return 'quest'
    if (labels.some(s => /商人|商店|\bvendor\b/i.test(s))) return 'vendor'
    // The mixed loot index alone does not establish a named acquisition source.
    if (!labels.some(s => s.split(/[|·]/).some(part => part.trim() && !unknownDrop.test(part.trim())))) return null
    if (dungeonItems.has(item) || labels.some(dungeon)) return 'drop'
    // A bare zone and boss is not enough to establish a dungeon source.
    if (labels.some(s => /首领掉落|首領掉落|boss\s*(?:drop|loot)/i.test(s))) return null
    return 'market'
  }
}
