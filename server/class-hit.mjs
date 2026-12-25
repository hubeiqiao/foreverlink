import {canonicalClass} from './character-records.mjs'
import {loadedAddonVersion} from './live-tools.mjs'
import {newerAddon, nextRead} from './player-steps.mjs'

// Which attacks a class makes decides which hit chance answers "do I have enough hit". A Hunter shoots, a caster casts,
// and a Warrior or Rogue swings. Any other class can do several, so each one is returned with its own label.
const ATTACKS = {hunter: ['ranged'], mage: ['spell'], warlock: ['spell'], priest: ['spell'], warrior: ['melee'], rogue: ['melee'],
  druid: ['melee', 'spell'], paladin: ['melee', 'spell'], shaman: ['melee', 'spell']}
const SHEET = '0.4.66'
export const WEAPON_SKILL_NOTE = 'Apply the weapon skill penalty on raid bosses.'
const number = value => Number.isFinite(value) ? value : null
const round = value => Math.round(value * 100) / 100

export const attacksOf = (c, char) => ATTACKS[canonicalClass(c?.sections?.player?.data?.class ?? char?.job)] ?? ['melee', 'ranged', 'spell']

export function hitNeeds(c) {
  const version = loadedAddonVersion(c)
  return version && version.localeCompare(SHEET, 'en', {numeric: true}) >= 0
    ? 'the next read of the character sheet, at login or after an equipment or buff change, outside combat' + nextRead(c, 'stats')
    : newerAddon(version, SHEET)
}

// The character sheet adds the rating bonus to the modifier. Addons before 0.4.66 sent both parts for melee and ranged,
// but never the spell modifier, so spell hit from them stays unknown.
function read(data, attack) {
  const sheet = number(data?.hit?.[attack])
  if (sheet !== null) return sheet
  const parts = {melee: [data?.hitModifier, data?.ratingBonus?.meleeHit], ranged: [data?.rangedHitModifier, data?.ratingBonus?.rangedHit]}[attack]
  return parts?.every(Number.isFinite) ? round(parts[0] + parts[1]) : null
}

// Null when this capture has none of the hit chances the class uses.
export function classHit(data, attacks, needs) {
  const values = attacks.map(attack => [attack, read(data, attack)])
  if (values.every(([, value]) => value === null)) return null
  // Only a second swing speed means there is an off-hand weapon.
  const offhand = attacks.includes('melee') && number(data.attackSpeed?.off) !== null ? number(data.hit?.offhand) : null
  const missing = values.filter(([, value]) => value === null).map(([attack]) => attack)
  const single = values.length === 1
  return {partial: missing.length > 0, hit: {attack: single ? attacks[0] : 'depends_on_build', totalPercent: single ? values[0][1] : null,
    byAttack: {...Object.fromEntries(values), ...(offhand !== null ? {offhand} : {})},
    ...(missing.length ? {unknown: missing, needs} : {}), note: noteFor(attacks)}}
}

export const unknownHit = (attacks, needs) => ({attack: attacks.length === 1 ? attacks[0] : 'depends_on_build', totalPercent: null, unknown: attacks, needs, note: noteFor(attacks)})

function noteFor(attacks) {
  return (attacks.length > 1 ? 'Hit differs by attack. Use the byAttack value for the attacks this build makes. ' : '') +
    'Hit chance as on the character sheet, in percent. Talents that add hit to only some spells or abilities may not be in it.' +
    (attacks.includes('melee') || attacks.includes('ranged') ? ` ${WEAPON_SKILL_NOTE}` + (attacks.includes('spell') ? ' That penalty is for weapon attacks, not spells.' : '') : '') +
    ' Search a current Forever guide for the cap.'
}
