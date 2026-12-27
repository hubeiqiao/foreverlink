// The player's ordinary fights from the game's damage meter, grouped by the spell or attack that did most of the damage,
// so that two ways to level can be compared.
import release from '../data/helper-release.json' with {type: 'json'}
import {meterOff, meterUnreported} from './causes.mjs'
import {steps} from './player-steps.mjs'

const SINCE = '0.4.76', before = version => version.localeCompare(SINCE, 'en', {numeric: true}) < 0
const sum = values => values.reduce((a, b) => a + b, 0)
const round = value => Math.round(value * 10) / 10
const mean = values => values.length ? round(sum(values) / values.length) : null
const read = (rows, key) => rows.map(key).filter(Number.isFinite)
const manaUsed = f => Number.isFinite(f.mana) && Number.isFinite(f.manaEnd) ? Math.max(0, f.mana - f.manaEnd) : undefined

// page: {offset, limit} lists the fights one by one instead of the styles.
export function mobFights(c, nameOf, version, page) {
  const sec = c?.sections?.mobfights, fights = sec?.data?.fights ?? []
  if (!fights.length) {
    const old = typeof version === 'string' && before(version)
    // Never send a player to a version that nobody can download yet.
    if (old && before(release.version)) return null
    return {status: 'unknown', reason: (old ? `The loaded ForeverLink addon is ${version}. Version ${SINCE} or later reads ordinary fights from the game’s damage meter.`
      : 'No ordinary fight was read from the game’s damage meter yet. ' + (c?.sections?.ownfights?.data?.status === 'unavailable' ? meterOff(c.sections.ownfights.data)
        : c?.sections?.ownfights ? 'It records the next fights.' : meterUnreported)) + steps(old && 'update_addon', 'mob_fight')}
  }
  const at = f => new Date((f.start + f.secs) * 1000).toISOString()
  const row = f => ({endedAt: at(f), seconds: f.secs, ...(f.level ? {level: f.level} : {}), ...(f.foe ? {creature: f.foe} : {}), ...(f.foeLevel ? {creatureLevel: f.foeLevel} : {}),
    ...(f.group ? {inGroup: true} : {}), damage: f.done.total, dps: round(f.done.total / f.secs), abilities: f.done.spells.map(([id, damage]) => ({...nameOf({id}), damage})),
    ...(f.casts ? {casts: f.casts.map(([id, count]) => ({...nameOf({id}), casts: count}))} : {}),
    ...(f.taken !== undefined ? {damageTaken: f.taken} : {}), ...(manaUsed(f) !== undefined ? {manaUsed: manaUsed(f)} : {})})
  const head = {status: 'known', src: 'ForeverLink/mobfights', as_of: new Date(sec.eventTime * 1000).toISOString(), from: at(fights.at(-1)), count: fights.length}
  if (page) {
    const start = Math.max(0, page.offset || 0), end = start + Math.max(1, Math.min(page.limit || 8, 8))
    return {...head, fights: fights.slice(start, end).map(row), ...(end < fights.length ? {nextOffset: end} : {}),
      note: 'Newest first, own character and pet only. creature is the target at the start of the fight, and a fight can hold more than one. manaUsed is the net change. Pass nextOffset as offset for older fights.'}
  }
  const groups = new Map()
  for (const f of fights) {
    const main = f.done.spells[0]?.[0] ?? 0, key = main + (f.group ? ':group' : '')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(f)
  }
  const styles = [...groups.values()].sort((a, b) => b.length - a.length).slice(0, 6).map(rows => ({
    mostDamageFrom: nameOf({id: rows[0].done.spells[0]?.[0] ?? null}), ...(rows[0].group ? {inGroup: true} : {}), fights: rows.length,
    averageSeconds: mean(rows.map(f => f.secs)), dps: round(sum(rows.map(f => f.done.total)) / sum(rows.map(f => f.secs))),
    averageDamage: mean(rows.map(f => f.done.total)), averageDamageTaken: mean(read(rows, f => f.taken)), averageManaUsed: mean(read(rows, manaUsed)),
    playerLevels: [...new Set(read(rows, f => f.level))].sort((a, b) => a - b), averageCreatureLevel: mean(read(rows, f => f.foeLevel))}))
  return {...head, styles, latest: fights.slice(0, 6).map(row),
    ...(fights.length > 6 ? {more: 'For every fight one by one with damage, dps, casts and creature level, call combat view encounters with encounter "ordinary".'} : {}),
    note: 'The newest fights outside boss encounters, own character and pet only. styles groups them by what did most of the damage. A fight can hold more than one creature: creature is the target at its start. ' +
      'Time between fights, drinking and walking are not in it, and manaUsed is the net change. Compare styles only at a similar player and creature level, and call fewer than five fights a style a first impression.'}
}
