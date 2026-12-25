import {characterCurrencies, loadedAddonVersion} from './live-tools.mjs'
import {byKey, english} from './name-catalog.mjs'
import {newerAddon, nextRead, steps} from './player-steps.mjs'

// Fields of the game's character panels that addon 0.4.66 added to older records. When one is absent, the answer
// says what brings it. It is never shown as zero, as an empty list or as "one spec".
const PANELS = '0.4.66'
const HOW = {
  skills: 'the next read of the Skills panel, at login or after a skill rises, outside combat. The game may also hide it',
  talents: 'the next read of both talent groups, at login or after a talent change, outside combat. The game may also hide it',
  stats: 'the next read of the character sheet, at login or after an equipment or buff change, outside combat. The game hides some numbers in combat, boss fights and PvP matches',
  pvp: 'the next read of the PvP rank panel. Open it in game, outside combat',
  meta: 'the next read of the Currency tab, at login or after a currency changes, outside combat',
  rep: 'the next read of the Reputation panel, at login or after a reputation changes, outside combat',
  spellbook: 'the next read of the spellbook, at login or after learning a spell, outside combat',
  actionbars: 'the next read of the action bars, at login or after a button or key changes, outside combat',
}
// An unknown value says why it is missing and what brings it.
export const unreadWhy = needs => /^ForeverLink addon /.test(needs) ? 'The loaded addon does not read this.' : 'Not read yet.'
export const unread = needs => ({status: 'unknown', why: unreadWhy(needs), needs})
export function panelNeeds(c, kind, since66 = true) {
  const version = loadedAddonVersion(c)
  return !since66 || version && version.localeCompare(PANELS, 'en', {numeric: true}) >= 0 ? HOW[kind] + (kind === 'pvp' ? steps('pvp') : nextRead(c, kind))
    : newerAddon(version, PANELS)
}
// The numbers of the character sheet by the addon that first read them. A hidden number is left out of the record.
const FIRST_STATS = ['attributes', 'meleeAP', 'rangedAP', 'meleeCrit', 'rangedCrit', 'armor', 'resistances', 'healthMax']
const SHEET_STATS = ['dodge', 'parry', 'block', 'defense', 'spellPower', 'spellHealing', 'spellCrit', 'hit', 'haste', 'expertise',
  'armorPenetration', 'spellPenetration', 'mainDamage', 'itemLevel']
const PARTS = {attributes: ['strength', 'agility', 'stamina', 'intellect', 'spirit'], spellPower: ['holy', 'fire', 'nature', 'frost', 'shadow', 'arcane'],
  resistances: ['holy', 'fire', 'nature', 'frost', 'shadow', 'arcane'], hit: ['melee', 'offhand', 'ranged', 'spell'], haste: ['melee', 'ranged', 'spell'],
  meleeAP: ['base'], rangedAP: ['base'], defense: ['base', 'modifier'], itemLevel: ['equipped', 'overall']}
export function unreadStats(c, data) {
  const gaps = keys => keys.flatMap(key => data[key] === undefined ? [key]
    : (PARTS[key] ?? []).filter(part => data[key][part] === undefined).map(part => key + '.' + part))
  const first = gaps(FIRST_STATS), sheet = gaps(SHEET_STATS)
  if (!first.length && !sheet.length) return null
  const {why, needs} = unread(panelNeeds(c, 'stats', sheet.length > 0))
  return {fields: [...first, ...sheet].join(', '), why, needs}
}
// Only addons with the full sheet leave out one hidden number. In an older record, a missing first number has no known step.
export const statNeeds = (c, stat) => {
  const key = stat.split('.')[0]
  return FIRST_STATS.includes(key) ? c?.sections?.stats?.data.dodge !== undefined ? panelNeeds(c, 'stats', false) : null
    : [...SHEET_STATS, 'blockValue', 'offDamage', 'attributeBuffs'].includes(key) ? panelNeeds(c, 'stats') : null
}
export const professionsLoading = 'The professions had not loaded at the last read, so whether there are any is unknown. ' +
  'ForeverLink reads them again half a minute after login and when a skill changes.'
const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null
const stamp = (sec, kind) => ({src: (sec.source || 'ForeverLink') + '/' + kind, as_of: iso(sec.eventTime)})

// Skill line IDs from the client's own Skills panel.
const WEAPONS = {43: 'Swords', 44: 'Axes', 45: 'Bows', 46: 'Guns', 54: 'Maces', 55: 'Two-Handed Swords', 136: 'Staves', 160: 'Two-Handed Maces',
  162: 'Unarmed', 172: 'Two-Handed Axes', 173: 'Daggers', 176: 'Thrown', 226: 'Crossbows', 228: 'Wands', 229: 'Polearms', 3014: 'Feral Combat'}
const DEFENSE = 95
const OTHER = {[DEFENSE]: 'Defense', 762: 'Riding'}

export function skillsDetail(c, lang, db) {
  const sec = c?.sections?.skills
  if (!sec) return unread(panelNeeds(c, 'skills'))
  const {skills, other, collapsed} = sec.data
  const row = ({name, rank, max, skillLine, bonus}) => ({
    skill: (lang === 'zh' ? undefined : english(byKey(db?.names?.skills, skillLine), WEAPONS[skillLine], OTHER[skillLine])) ?? name,
    rank, max: max ?? null, ...(bonus ? {bonus, total: rank + bonus} : {})})
  const pick = test => other.filter(test).map(row)
  return {status: other ? 'known' : 'partial', ...stamp(sec, 'skills'),
    professions: skills ? skills.map(row) : {status: 'unknown', reason: professionsLoading},
    ...(other ? {weapons: pick(s => WEAPONS[s.skillLine]), defense: pick(s => s.skillLine === DEFENSE)[0] ?? null,
      other: pick(s => !WEAPONS[s.skillLine] && s.skillLine !== DEFENSE)}
      : {weaponsAndDefense: unread(panelNeeds(c, 'skills'))}),
    ...(collapsed?.length ? {collapsedGroups: collapsed, note: 'Skills inside a collapsed group can be missing. Expand it in the game\'s Skills panel to include them.' + steps('expand:skills')} : {})}
}

export function currenciesDetail(c) {
  return characterCurrencies(c) ?? unread(panelNeeds(c, 'meta'))
}
