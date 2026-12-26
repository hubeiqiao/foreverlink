// The player's ordinary fights from the game's damage meter, grouped by the spell or attack that did most of the damage,
// so that two ways to level can be compared.
import release from '../data/helper-release.json' with {type: 'json'}
import {steps} from './player-steps.mjs'

const SINCE = '0.4.76', before = version => version.localeCompare(SINCE, 'en', {numeric: true}) < 0
const sum = values => values.reduce((a, b) => a + b, 0)
const round = value => Math.round(value * 10) / 10
const mean = values => values.length ? round(sum(values) / values.length) : null
const read = (rows, key) => rows.map(key).filter(Number.isFinite)
const manaUsed = f => Number.isFinite(f.mana) && Number.isFinite(f.manaEnd) ? Math.max(0, f.mana - f.manaEnd) : undefined

export function mobFights(c, nameOf, version) {
  const sec = c?.sections?.mobfights, fights = sec?.data?.fights ?? []
  if (!fights.length) {
    const old = typeof version === 'string' && before(version)
    // Never send a player to a version that nobody can download yet.
    if (old && before(release.version)) return null
    return {status: 'unknown', reason: (old ? `The loaded ForeverLink addon is ${version}. Version ${SINCE} or later reads ordinary fights from the game’s damage meter.`
      : 'No ordinary fight was read from the game’s damage meter yet.') + steps(old && 'update_addon', 'mob_fight')}
  }
  const groups = new Map()
  for (const f of fights) {
    const main = f.done.spells[0]?.[0] ?? 0, key = main + (f.group ? ':group' : '')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(f)
  }
  const at = f => new Date((f.start + f.secs) * 1000).toISOString()
  const styles = [...groups.values()].sort((a, b) => b.length - a.length).slice(0, 6).map(rows => ({
    mostDamageFrom: nameOf({id: rows[0].done.spells[0]?.[0] ?? null}), ...(rows[0].group ? {inGroup: true} : {}), fights: rows.length,
    averageSeconds: mean(rows.map(f => f.secs)), dps: round(sum(rows.map(f => f.done.total)) / sum(rows.map(f => f.secs))),
    averageDamage: mean(rows.map(f => f.done.total)), averageDamageTaken: mean(read(rows, f => f.taken)), averageManaUsed: mean(read(rows, manaUsed)),
    playerLevels: [...new Set(read(rows, f => f.level))].sort((a, b) => a - b), averageCreatureLevel: mean(read(rows, f => f.foeLevel))}))
  return {status: 'known', src: 'ForeverLink/mobfights', as_of: new Date(sec.eventTime * 1000).toISOString(), from: at(fights.at(-1)), count: fights.length, styles,
    latest: fights.slice(0, 6).map(f => ({endedAt: at(f), seconds: f.secs, ...(f.foe ? {creature: f.foe} : {}), ...(f.foeLevel ? {creatureLevel: f.foeLevel} : {}),
      damage: f.done.total, dps: round(f.done.total / f.secs), abilities: f.done.spells.map(([id, damage]) => ({...nameOf({id}), damage})),
      ...(f.casts ? {casts: f.casts.map(([id, count]) => ({...nameOf({id}), casts: count}))} : {}),
      ...(f.taken !== undefined ? {damageTaken: f.taken} : {}), ...(manaUsed(f) !== undefined ? {manaUsed: manaUsed(f)} : {})})),
    note: 'The newest fights outside boss encounters, own character and pet only. styles groups them by what did most of the damage. A fight can hold more than one creature: creature is the target at its start. ' +
      'Time between fights, drinking and walking are not in it, and manaUsed is the net change. Compare styles only at a similar player and creature level, and call fewer than five fights a style a first impression.'}
}
