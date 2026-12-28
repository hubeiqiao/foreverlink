import {canonicalClass} from './character-records.mjs'
import {steps} from './player-steps.mjs'

// The GearScore players see in TacoTip and similar addons. They use the GearScoreLite formula:
// (item level - offset) / divisor * slot weight * scale, floored per item. These are its constants below item level 100.
// Enchants, stats and class fit do not count. The numbers were compared with the MIT-licensed SimpleGearScore and TacoTip.
const SCALE = 1.8618
const CURVE = {2: [8, 2], 3: [0.75, 1.8], 4: [0.25, 1.6275]}
const LEGENDARY = 1.3
const WEIGHT = {1: 1, 2: 0.5625, 3: 0.75, 5: 1, 6: 0.75, 7: 1, 8: 0.75, 9: 0.5625, 10: 0.75, 11: 0.5625, 12: 0.5625,
  13: 0.5625, 14: 0.5625, 15: 0.5625, 16: 1, 17: 1, 18: 0.3164}
const MAIN = 16, OFF = 17, RANGED = 18
const twoHanded = row => row?.equipLoc === 'INVTYPE_2HWEAPON'

export function itemScore(quality, itemLevel, weight) {
  const curve = CURVE[Math.min(quality, 4)]
  if (!curve) return 0
  return Math.max(0, Math.floor((itemLevel - curve[0]) / curve[1] * weight * SCALE * (quality === 5 ? LEGENDARY : 1)))
}

const NOTE = 'GearScore by the GearScoreLite formula, which TacoTip also uses: item level, quality and slot only. Enchants, stats and whether an item suits ' +
  'the class do not count, so never judge an upgrade by it alone. Computed here, so an addon can show a point or two more or less.'

// Nothing is guessed: one worn item without a level or a quality makes the total unknown.
export function gearScore(items, job) {
  const worn = (items ?? []).filter(row => WEIGHT[row.slot] && row.id > 0)
  if (!worn.length) return
  const hunter = canonicalClass(job) === 'hunter'
  const bySlot = new Map(worn.map(row => [row.slot, row]))
  const unread = worn.filter(row => !(row.itemLevel > 0) || !Number.isInteger(row.quality) || row.slot === MAIN && !row.equipLoc)
  if (!canonicalClass(job) || unread.length) return {status: 'unknown', value: null,
    why: (unread.length ? `Not every worn item was read in full: ${unread.map(row => row.name ?? `item ${row.id}`).join(', ')}.` : 'The class of this character was not read.') + steps('reload')}
  // Hunters count the ranged weapon instead of the melee ones, and only while they wear one.
  const factor = slot => !hunter || !bySlot.has(RANGED) ? 1 : slot === RANGED ? 5.3224 : slot === MAIN || slot === OFF ? 0.3164 : 1
  const both = bySlot.has(MAIN) && bySlot.has(OFF)
  const rows = worn.map(row => {
    const weapon = (row.slot === MAIN || row.slot === OFF) && twoHanded(row)
    return {slot: row.slot, name: row.name, points: itemScore(row.quality, row.itemLevel, weapon ? 2 : WEIGHT[row.slot]) * factor(row.slot) * (weapon && both ? 0.5 : 1)}
  })
  return {status: 'known', value: Math.floor(rows.reduce((sum, row) => sum + row.points, 0)),
    perItem: rows.map(row => ({...row, points: Math.floor(row.points)})), note: NOTE}
}
