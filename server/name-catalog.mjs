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

// Item names typed by players differ from catalog names in case, spacing and apostrophe style.
export function itemNameKey(value) {
  if (typeof value !== 'string') return ''
  return value.normalize('NFKC').replace(/[‘’‛ʼ`´]/g, '\'').replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ').trim().toLowerCase()
}

// A random-suffix item ("Name of the Monkey") is listed and priced under its base item.
// Strip one trailing "of ..." phrase at a time, longest base first.
export function itemNameBases(key) {
  const bases = []
  let rest = key
  for (let at = rest.lastIndexOf(' of '); at > 0; at = rest.lastIndexOf(' of ')) {
    rest = rest.slice(0, at)
    bases.push(rest)
  }
  return bases
}

function editDistance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let previous = Array.from({length: b.length + 1}, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, row[j])
    }
    if (best > limit) return limit + 1
    previous = row
  }
  return previous[b.length]
}

// Close names for a term that matched nothing: near spellings, then names that contain every word of the term.
export function itemNameSuggestions(key, entries, limit = 5) {
  if (!key) return []
  const words = key.split(' ').filter(word => word.length > 1)
  const base = itemNameBases(key).at(-1) ?? key
  const budget = Math.max(2, Math.floor(key.length / 5))
  const best = new Map()
  for (const [id, name, nameKey] of entries) {
    if (!nameKey) continue
    let score = editDistance(key, nameKey, budget)
    if (score > budget && base !== key) score = editDistance(base, nameKey, budget)
    if (score > budget) {
      if (words.length && words.every(word => nameKey.includes(word))) score = budget + 1 + nameKey.length / 100
      else if (nameKey.length > 3 && key.includes(nameKey)) score = budget + 2 + (key.length - nameKey.length) / 100
      else continue
    }
    const old = best.get(id)
    if (!old || score < old.score || (score === old.score && !cjk.test(name) && cjk.test(old.name))) best.set(id, {id, name, score})
  }
  return [...best.values()].sort((a, b) => a.score - b.score || a.name.length - b.name.length || a.id - b.id)
    .slice(0, limit).map(({id, name}) => ({item: id, name}))
}
