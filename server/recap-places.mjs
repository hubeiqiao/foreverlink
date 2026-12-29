// Statistics IDs identify counters, not ENCOUNTER_END IDs or NPCs. Require an exact
// localized boss and place pair. Partial name searches can cross dungeon wings.
import titles from '../data/achievement-titles.json' with {type: 'json'}
import {instanceInfo} from './forever-content.mjs'
import {placeOfBoss} from './instance-names.mjs'

const key = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const places = new Map(), names = new Map(), bosses = new Map()
for (const [statistic, {en: instance, wing}] of placeOfBoss) {
  // 6786 says Whitemane in Scarlet Monastery in English but another boss
  // in Scarlet Halls in Chinese. 15031 duplicates both titles of 1097.
  if (statistic === 6786 || statistic === 15031) continue
  const [en, zh] = titles.titles[statistic]
  const name = en.match(/^(.+) kills \(/i)?.[1]
  const [, nameZh, instanceZh] = zh.match(/^(?:消灭|杀死)(.+)（(.+)）$/u) ?? []
  if (!name || !nameZh) continue
  names.set(instance, instanceZh)
  for (const s of [instance, instanceZh]) places.set(key(s), instance)
  const row = {statistic, instance, name, nameZh}
  for (const s of [name, nameZh]) {
    bosses.set(instance + '/' + key(s), row)
    if (wing) bosses.set('Blackrock Spire/' + key(s), row)
  }
}
for (const s of ['Blackrock Spire', '黑石塔']) places.set(key(s), 'Blackrock Spire')
names.set('Blackrock Spire', '黑石塔')

export const place = s => places.get(key(s)) ?? instanceInfo(s)?.name ?? s?.trim()
export const chinesePlace = s => names.get(s) ?? instanceInfo(s)?.aliases.find(a => /\p{Script=Han}/u.test(a))
export const knownInstance = s => names.has(s) || instanceInfo(s)?.status === 'confirmed'
export const counter = (instance, name) => bosses.get(instance + '/' + key(name))
