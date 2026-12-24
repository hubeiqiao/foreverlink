import titles from '../data/achievement-titles.json' with {type: 'json'}
import catalog from '../data/statistics.json' with {type: 'json'}
import {instanceInfo} from './forever-content.mjs'

// Dungeon and raid names in both languages, from the game's own boss-kill statistics, plus what players call them.
export const BOSS_KILLS = 14821
const ALIASES = {
  ubrs: ['Upper Blackrock Spire'], '黑上': ['Upper Blackrock Spire'], lbrs: ['Lower Blackrock Spire'], '黑下': ['Lower Blackrock Spire'],
  brs: ['Upper Blackrock Spire', 'Lower Blackrock Spire'], brd: ['Blackrock Depths'], strat: ['Stratholme'], stsm: ['Stratholme'],
  scholo: ['Scholomance'], dm: ['Dire Maul', 'Deadmines'], vc: ['Deadmines'], st: ['Sunken Temple'], mara: ['Maraudon'], zf: ["Zul'Farrak"],
  ulda: ['Uldaman'], sm: ['Scarlet Monastery'], rfk: ['Razorfen Kraul'], rfd: ['Razorfen Downs'], gnomer: ['Gnomeregan'], bfd: ['Blackfathom Deeps'],
  sfk: ['Shadowfang Keep'], wc: ['Wailing Caverns'], rfc: ['Ragefire Chasm'], stocks: ['Stormwind Stockade'], stockades: ['Stormwind Stockade'],
}
const key = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const cjk = /\p{Script=Han}/u
const inside = title => title.match(/[(（]([^()（）]+)[)）]\s*$/)?.[1]
const byName = new Map()
export const placeOfBoss = new Map()
for (const id of catalog.categories.find(group => group.id === BOSS_KILLS).ids) {
  const [en, zh] = titles.titles[id].map(inside)
  const place = byName.get(key(en)) ?? {en, keys: new Set(), wing: false}
  for (const name of [en, zh]) place.keys.add(key(name))
  byName.set(key(en), place)
  placeOfBoss.set(id, place)
}
// The game and the combat log name both wings alike.
for (const wing of ['Upper Blackrock Spire', 'Lower Blackrock Spire']) Object.assign(byName.get(key(wing)), {wing: true, stored: ['blackrockspire', '黑石塔']})
const places = [...byName.values()]

// Latin text matches from the start of a word, and two or three letters only as a whole word, so "SM" is not "kills Maraudon".
export function textMatches(query, text) {
  const term = key(query)
  if (!term || !text) return false
  if (cjk.test(term)) return key(text).includes(term)
  const words = String(text).normalize('NFKC').toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  return words.some((word, i) => term.length < 4 ? word === term : words.slice(i).join('').startsWith(term))
}
export function placesFor(query) {
  const term = key(query)
  if (!term) return []
  const alias = ALIASES[term] ?? (instanceInfo(query) && [instanceInfo(query).name])
  const known = alias?.map(name => byName.get(key(name))).filter(Boolean)
  if (known?.length) return known
  const exact = places.filter(place => place.keys.has(term))
  if (exact.length) return exact
  if (term.length < (cjk.test(term) ? 2 : 4)) return []
  // "Blackrock Spire" is both wings, and "Dire Maul North" is a part of Dire Maul.
  return places.filter(place => [...place.keys].some(name => name.includes(term) || term.includes(name)))
}
// Whether a stored instance name is the one asked for: true, false, or 'wing' when the name does not say which wing.
export function placeMatches(query, names) {
  const known = names.filter(Boolean)
  if (known.some(name => textMatches(query, name) || (instanceInfo(query) && instanceInfo(name)?.name === instanceInfo(query).name))) return true
  const wanted = placesFor(query)
  if (wanted.some(place => known.some(name => [...place.keys].some(k => key(name).includes(k))))) return true
  const parent = wanted.filter(place => place.stored?.some(stored => known.some(name => key(name) === stored)))
  return parent.length > 1 ? true : parent.length ? 'wing' : false
}
