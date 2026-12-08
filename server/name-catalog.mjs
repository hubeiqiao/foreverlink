import {instanceInfo} from './forever-content.mjs'

const cjk = /[\u3400-\u9fff]/
const STANDINGS = ['Hated', 'Hostile', 'Unfriendly', 'Neutral', 'Friendly', 'Honored', 'Revered', 'Exalted']
export const englishStanding = standing => STANDINGS[standing - 1]
export const english = (...names) => names.find(n => typeof n === 'string' && n.trim() && !cjk.test(n))
export const byKey = (table, key) => table && Object.hasOwn(table, key) ? table[key] : undefined

export function englishQuest(db, id, fallback) {
  const quest = db?.quests?.[id]
  return english(quest?.n, db?.names?.quests?.[id]) || fallback || quest?.n || quest?.zn
}

export function placeName(db, value, id, kind = 'places') {
  if (!value || !cjk.test(value)) return value
  return english(byKey(db?.names?.[kind], id), byKey(db?.names?.places, value),
    instanceInfo(value)?.name, Object.keys(db?.zonesZh || {}).find(k => db.zonesZh[k] === value)) || value
}

export function locationNames(db, row) {
  const out = {...row}
  if (typeof row.instance === 'string') out.instance = placeName(db, row.instance, row.instanceID, 'instances')
  if (row.zone) {
    const sameInstance = typeof row.instance === 'string' && row.instance === row.zone
    out.zone = sameInstance ? out.instance : placeName(db, row.zone)
  }
  if (row.map) out.map = placeName(db, row.map, row.mapID, 'maps')
  for (const key of ['subzone', 'localMap']) if (row[key]) out[key] = placeName(db, row[key])
  return out
}

export function factionName(snapshot, db, id, value) {
  const matches = Object.keys(snapshot?.factions || {}).filter(k => snapshot.factions[k] === value)
  const alias = matches.length === 1 ? english(snapshot.factions_en?.[matches[0]], db?.names?.factionIds?.[matches[0]]) : null
  return english(snapshot?.factions_en?.[id], db?.names?.factionIds?.[id], alias, byKey(db?.names?.labels, value)) || value
}

export function gearSource(db, item, value) {
  if (!value) return value
  const source = english(db?.names?.gearSources?.[item]) || value
  return source.split('|').map(part => {
    const key = part.trim()
    return english(byKey(db?.names?.bosses, key), byKey(db?.names?.labels, key)) || placeName(db, part)
  }).join('|')
}

export function spellName(db, id, fallback) {
  return english(db?.names?.spells?.[id]) || fallback
}

export function enchantName(db, id, lang = 'en', slots = []) {
  const record = byKey(db?.names?.enchants, id)
  if (!record) return null
  const variant = slots.map(slot => byKey(record.variants, slot)).find(Boolean) ?? record
  return (lang === 'zh' ? variant.nameZh || variant.name : variant.name) || null
}
