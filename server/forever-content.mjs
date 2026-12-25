import registry from '../data/forever_content.json' with {type: 'json'}
import questRegistry from '../data/forever_quests.json' with {type: 'json'}

export const classicOrigin = {origin: 'classic-addon-data', forever_verified: false}
export const foreverRaids = registry.raids.filter(raid => raid.status === 'confirmed')

const key = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const entries = [...registry.raids.map(row => ({...row, kind: 'raid'})),
  ...registry.dungeons.map(row => ({...row, kind: 'dungeon'})), ...registry.not_in_forever.map(row => ({...row, kind: 'raid'}))]
const content = new Map(entries.flatMap(row => [row.name, ...row.aliases].map(alias => [key(alias), row])))
const removed = registry.not_in_forever.flatMap(row => [row.name, ...row.aliases]
  .map(alias => ({alias: key(alias), row})))
const removedQuest = new Map(registry.not_in_forever.flatMap(row => row.quest_ids.map(id => [String(id), row])))

export const instanceInfo = value => typeof value === 'string' ? content.get(key(value)) : undefined
export const verifiedInstance = value => instanceInfo(value)?.status === 'confirmed'
export function blockedInstance(value) {
  if (typeof value !== 'string') return undefined
  const normalized = key(value)
  const direct = content.get(normalized)
  if (direct) return direct.status === 'removed' ? direct : undefined
  const words = value.toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return removed.find(({alias}) => alias.length >= 4 ? normalized.includes(alias) : words.includes(alias))?.row
}
// Gear labels mix instance names, zones, bosses and difficulty. Match
// abbreviations as tokens so that e.g. "MC" cannot match inside another name.
function sourceMatcher(rows, extra) {
  const names = rows.flatMap(row => [row.name, ...row.aliases])
    .concat(extra).map(key)
  return value => {
    if (typeof value !== 'string' || !value) return false
    const normalized = key(value)
    const tokens = value.toLowerCase().split(/[^\p{L}\p{N}]+/u)
    return names.some(alias => /^[a-z]{2,3}$/.test(alias) ? tokens.includes(alias) : normalized.includes(alias))
  }
}
const ofKind = kind => entries.filter(row => row.kind === kind)
const raidLabel = sourceMatcher(ofKind('raid'), ["Ahn'Qiraj", '安其拉', '海加尔峰', '海加尔山之巅', '深穴', '奥妮克希亚',
  '团队副本', '团本', '世界首领', '世界BOSS', '世界领袖', 'world boss'])
export function raidSource(value) {
  return typeof value === 'string' && (raidLabel(value) || /\braid\b|\bouro\b|(?:^|[|·\s])奥罗(?:$|[|·\s])|\b(?:azuregos|lord kazzak|emeriss|lethon|taerar|ysondre)\b|艾索雷葛斯|卡扎克|艾莫莉丝|莱索恩|泰拉尔|伊森德雷/i.test(value))
}
// Older dungeon names and client translations absent from the release registry.
export const dungeonSource = sourceMatcher(ofKind('dungeon'), ['Scholomance', 'Dire Maul', '通灵学院', '厄运之槌', '斯坦索姆',
  '沉没的神庙', 'Sunken Temple', 'Zul\'Farrak', '祖尔法拉克', 'Maraudon', '玛拉顿'])
// Classic raids that no Forever announcement confirms yet.
export const unconfirmedRaid = sourceMatcher(entries.filter(row => row.status === 'unconfirmed'), ["Ahn'Qiraj", '安其拉'])
export const blockedQuest = (value, name) => removedQuest.get(String(value)) ?? blockedInstance(name)

// Quests in the Forever quest data that the game does not offer: their content is not open, Forever replaced them, or
// nobody ever finished them (test quests and duplicates).
const closedQuests = new Map([...questRegistry.unused.map(id => [id, {status: 'not_in_forever'}]),
  ...questRegistry.replaced.map(id => [id, {status: 'replaced_in_forever'}]),
  ...questRegistry.notOpen.flatMap(({quests, content, contentZh}) => quests.map(id => [id, {status: 'not_open_in_forever', content, contentZh}]))])
export const closedQuest = id => closedQuests.get(Number(id))
const notOpenNames = zh => questRegistry.notOpen.map(row => zh ? row.contentZh : row.content).join(zh ? '、' : ', ')
export const forever = 'World of Warcraft: Forever (魔兽世界：无限)'
export const questRule = zh => `The game is ${forever}, never Classic Era, Anniversary or 怀旧服. Suggest only quests listed here. ` +
  `Quest databases, including ones labelled Forever, also list quests that are not open: ${notOpenNames(zh)}. Never offer those as "check whether it is open".`

// Where a quest row comes from. What the game itself showed this character is proof. The rest is a Forever database.
export const questOrigin = (db, seen) => seen ? {origin: 'live-game', forever_verified: true}
  : /\(Forever\)/.test(db?.source ?? '') ? {origin: 'forever-quest-data', forever_verified: false} : classicOrigin

export const closedQuestAnswer = (id, name, row) => ({quest: Number(id), ...(name ? {name} : {}), status: row.status, ...(row.content ? {content: row.content} : {}),
  forever_verified: false, checked_at: questRegistry.verified_at, source: questRegistry.source,
  reason: row.content ? `This quest belongs to ${row.content}, which is not open in ${forever}. Do not suggest it or its materials.`
    : row.status === 'not_in_forever' ? `This is an unused entry in the quest data. No player can get it in ${forever}. Do not suggest it.`
    : `${forever} replaced this quest with a new one of its own. Search the quest by name for the current version.`})

export function unavailableInstance(row) {
  return {requested_instance: row.name, status: 'not_in_forever', reason: row.why, forever_verified: false, source: row.source}
}

export function raidSummary(raid, now, owned = null) {
  const attunement = raid.attunement?.item && typeof owned === 'function'
    ? {...raid.attunement, owned: owned(raid.attunement.item)} : raid.attunement
  return {...raid, ...(attunement ? {attunement} : {}),
    availability: now >= Date.parse(raid.opens_at) / 1000 ? 'available' : 'announced', forever_verified: true}
}

// A raid's reputation gate cannot have observed standing before the raid opens.
export function gateBeforeOpen(raid, gate, now) {
  if (!(now < Date.parse(raid.opens_at) / 1000)) return null
  return {gate_status: 'not_yet_available', available_from: raid.opens_at,
    why: `${raid.name} opens ${raid.opens_at}; no ${gate.faction} standing can be earned before then.`}
}

export function raidGateFor(faction, norm = v => String(v ?? '').toLowerCase().trim()) {
  for (const raid of foreverRaids) for (const gate of raid.gates || []) {
    if (norm(gate.faction).includes(norm(faction)) && norm(faction)) return {raid, gate}
  }
  return null
}

// Final guard for raw character detail, legacy tool names, nested routes, histories and imported sources.
const instanceFields = ['instance', 'raid', 'dungeon', 'zone', 'location', 'locationZh', 'where', 'source',
  'name', 'nameZh', 'title', 'attunement', 'place', 'group']
export function guardForever(value) {
  if (Array.isArray(value)) return value.flatMap(row => {
    const checked = guardForever(row)
    return checked === undefined ? [] : [checked]
  })
  if (!value || typeof value !== 'object') {
    return typeof value === 'string' && instanceInfo(value)?.status === 'removed' ? undefined : value
  }
  if (instanceFields.some(field => blockedInstance(value[field])) ||
      blockedQuest(value.quest ?? value.questId ?? value.questID)) return undefined
  const safe = Object.fromEntries(Object.entries(value).flatMap(([field, data]) => {
    if (blockedInstance(field)) return []
    let checked = guardForever(data)
    if (field === 'questieCompleted' && Array.isArray(checked)) checked = checked.filter(id => !blockedQuest(id))
    if (field === 'attune' && Array.isArray(checked)) checked = checked.flatMap(row => {
      if (instanceInfo(row.name)?.attunement?.status === 'not_required') return []
      const {percent, next, ...chain} = row
      return [{...chain, ...classicOrigin, addon_percent: percent, status: 'unverified_for_forever',
        why: 'Classic addon progress does not establish Forever requirements or availability.'}]
    })
    return checked === undefined ? [] : [[field, checked]]
  }))
  const namedInstance = ['instance', 'raid', 'dungeon'].map(field => safe[field]).find(name => typeof name === 'string')
  if (namedInstance && safe.forever_verified == null) safe.forever_verified = verifiedInstance(namedInstance)
  return safe
}

// Client data ships internal items under names such as "DNT HEAD", "OLDSquire's Belt" or "Fishing Pole (JEFFTEST)".
// Upper-case markers stay case-sensitive so "Old Guard Retaliator" or "Unused Scraping Vial" are kept.
const developerNames = [
  /(?<![A-Za-z0-9])(?:DNT|DND|OLD|QA|DEP|UNUSED|[A-Z]*TEST)(?![A-Za-z0-9])|^(?:zz)?OLD(?=[A-Z][a-z])/,
  /(?<![a-z0-9])(?:dnt|deprecated)(?![a-z0-9])|^template item$/i,
  /(?<![a-z0-9])(?<!(?:\b(?:of|the|an?|final|first|last)|['’]s) )test(?![a-z0-9'’])(?! (?:of|subject|pilot|tube)\b)/i,
  /[[(（【] *(?:tmp|ph|old|qa|旧|舊|废弃|廢棄|弃用|棄用) *[\])）】]/i,
  /(?<!\p{Script=Han})(?:测试|測試)(?![者员員])|(?:测试|測試)(?!\p{Script=Han})|已(?:废弃|廢棄|弃用|棄用)/u,
  // Internal items whose names carry no marker. Match the whole name only.
  /^(?:90 Green Warrior Cloak|Aura Proc Damage Sword|Durability (?:Boots|Bow|Cloak|Gloves|Hat|Shield|Staff|Sword)|Twain Random Sword(?: FOO)?)$/,
]
export const developerItem = (...names) => names.some(name => typeof name === 'string' && developerNames.some(re => re.test(name)))
