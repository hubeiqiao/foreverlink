// What the player's own damage spells do now, from the client's spell tables and the spell power, crit and haste
// that were read in game. An estimate for choosing between spells while leveling, never a measured number.
import table from '../data/spell-damage.json' with {type: 'json'}

const SCHOOLS = [[2, 'holy'], [4, 'fire'], [8, 'nature'], [16, 'frost'], [32, 'shadow'], [64, 'arcane']]
const GCD = 1.5
const known = value => typeof value === 'number' && Number.isFinite(value)
const round = value => Math.round(value * 10) / 10

function amount([base, perLevel, coefficient], levels, power) { return base + perLevel * levels + coefficient * power }

// Null when a number it needs was not read. A spell of two schools takes the lower of the two powers.
export function spellDamage(id, {level, power, crit, haste}) {
  const row = Object.hasOwn(table.spells, id) ? table.spells[id] : null
  if (!row || !known(level)) return null
  const [mask, castTime, mana, spellLevel, maxLevel, direct, periodic] = row
  // The client marks a ranged shot without a cast bar with a large negative time.
  const castMs = Math.max(0, castTime)
  const powers = SCHOOLS.filter(([bit]) => mask & bit).map(([, name]) => power?.[name])
  if (!powers.length || !powers.every(known)) return null
  const levels = Math.max(0, Math.min(level, maxLevel || level) - spellLevel), bonus = Math.min(...powers)
  const hit = direct ? amount(direct, levels, bonus) : 0
  const ticks = periodic ? periodic[3] : 0, tick = periodic ? amount(periodic, levels, bonus) : 0
  // Only the direct part can crit, for half again the damage.
  const total = hit * (1 + 0.5 * Math.min(100, Math.max(0, crit ?? 0)) / 100) + tick * ticks
  const seconds = Math.max(GCD, castMs / 1000 / (1 + Math.max(0, haste ?? 0) / 100))
  return {...(direct ? {hit: round(hit)} : {}), ...(periodic ? {overTime: round(tick * ticks), ticks} : {}), average: round(total),
    castSeconds: round(castMs / 1000), perSecondCasting: round(total / seconds), ...(mana ? {mana, damagePerMana: round(total / mana)} : {})}
}

export function spellEstimates(c, nameOf, limit = 10) {
  const stats = c?.sections?.stats?.data, tabs = c?.sections?.spellbook?.data?.tabs, level = c?.sections?.player?.data?.level
  if (!Array.isArray(tabs) || !stats?.spellPower) return {}
  const input = {level, power: stats.spellPower, crit: stats.spellCrit, haste: stats.haste?.spell}, seen = new Set()
  const spells = tabs.flatMap(tab => tab.spells ?? []).flatMap(row => {
    const value = !seen.has(row.id) && spellDamage(row.id, input)
    seen.add(row.id)
    return value ? [{...nameOf(row), ...(row.rank ? {rank: row.rank} : {}), ...value}] : []
  }).sort((a, b) => b.perSecondCasting - a.perSecondCasting)
  if (!spells.length) return {}
  const speed = stats.attackSpeed?.main, swing = stats.mainDamage
  const weapon = known(speed) && speed > 0 && known(swing?.min) && known(swing?.max)
    ? {weaponSwing: {min: round(swing.min), max: round(swing.max), seconds: round(speed),
      perSecond: round((swing.min + swing.max) / 2 * (1 + 0.5 * Math.min(100, Math.max(0, stats.meleeCrit ?? 0)) / 100) / speed)}} : {}
  return {spellEstimates: {source: `${table.source} ${table.build}`, basis: 'estimate',
    using: {level, spellPower: stats.spellPower, spellCrit: stats.spellCrit ?? null, spellHaste: stats.haste?.spell ?? null},
    spells: spells.slice(0, limit), ...weapon,
    note: 'Computed for the highest ranks this player knows, with the current buffs in spell power, crit and haste. Before talents, resists and misses. ' +
      'crit counts as half again the damage of the direct hit. perSecondCasting is one cast after another and at least 1.5 s each, so a spell over time counts in full only when the target lives through it. ' +
      'weaponSwing is the white damage in the form the player was in at that read, before the target’s armor and without abilities such as Maul, so do not compare it as if it were exact. ' +
      'Compare spells by perSecondCasting and damagePerMana, say that it is an estimate, and never ask the player to read a tooltip or a combat log for these numbers.'}}
}
