import registry from '../data/forever_content.json' with {type: 'json'}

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
// Gear sources can contain a boss, an instance alias and a difficulty.
const raidNames = entries.filter(row => row.kind === 'raid').flatMap(row => [row.name, ...row.aliases])
  .concat(['海加尔峰', '海加尔山之巅', '深穴', '奥妮克希亚', '团队副本', '团本']).map(key)
export function raidSource(value) {
  if (!value) return false
  const normalized = key(value)
  const tokens = value.toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return tokens.includes('raid') || raidNames.some(alias => /^[a-z]{2,3}$/.test(alias)
    ? tokens.includes(alias) : normalized.includes(alias))
}
export const blockedQuest = (value, name) => removedQuest.get(String(value)) ?? blockedInstance(name)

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
  if (namedInstance) safe.forever_verified = verifiedInstance(namedInstance)
  return safe
}
