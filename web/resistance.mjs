// Forever item tooltips and level requirements. See docs/CARD.md for sources.
const fireGear = [
  {id: 16309, name: 'Drakefire Amulet', slot: 'neck', fire: 15, level: 50, unique: true},
  {id: 12065, name: 'Ward of the Elements', slot: 'trinket', fire: 7, level: 1, unique: true},
  {id: 11311, name: 'Emberscale Cape', slot: 'cloak', fire: 4, level: 42},
  {id: 12905, name: 'Wildfire Cape', slot: 'cloak', fire: 20, level: 56},
]
const byId = new Map(fireGear.map(item => [item.id, item]))
const slots = {neck: [2], trinket: [13, 14], cloak: [15]}
const cloakEnchant = {name: 'Greater Fire Resistance', kind: 'enchant', fire: 15}
const cloakEnchantFire = new Map([[0, 0], [2619, 15]])

function replaceableFire(worn, current) {
  if (!worn) return 0
  const [slot, id, detail] = worn
  const base = byId.get(id)?.fire
  if (base == null) return current === 0 ? 0 : null
  if (slot === 13 || slot === 14) return base
  if (!detail || typeof detail !== 'object' || detail.enchantUnknown) return current === 0 ? base : null
  const enchant = cloakEnchantFire.get(detail.enchant ?? 0)
  return enchant != null ? base + enchant : current === 0 ? base : null
}

// Keep captured resistance as the baseline and subtract the known resistance of each swapped-out slot.
export function estimateFire(current, level, equipment, bags, bank) {
  const items = []
  let enchant = null
  let partial = bags === null || bank === null
  const wornBySlot = new Map(equipment?.map(row => [row[0], row]))
  const canEstimate = current != null && (equipment != null || current === 0)
  const candidates = fireGear.flatMap(item => {
    const inBags = bags?.get(item.id) ?? 0
    const count = inBags + (bank?.get(item.id) ?? 0)
    if (!count || (level == null && item.level > 1) || (level != null && level < item.level)) return []
    return [{...item, inBags, count}]
  }).sort((a, b) => b.fire - a.fire)

  if (canEstimate) for (const [group, positions] of Object.entries(slots)) {
    const worn = positions.map(position => wornBySlot.get(position))
    const available = positions.map((position, index) => ({
      position, fire: replaceableFire(worn[index], current),
    })).filter(slot => slot.fire != null).sort((a, b) => a.fire - b.fire)
    let swappedCloak = false

    for (const item of candidates.filter(row => row.slot === group)) {
      const copies = item.unique ? Number(!worn.some(row => row?.[1] === item.id)) : item.count
      for (let copy = 0; copy < copies && available.length; copy++) {
        const slot = available[0]
        if (item.fire <= slot.fire) break
        items.push({id: item.id, name: item.name, kind: copy < item.inBags ? 'bags' : 'bank',
          gain: item.fire - slot.fire})
        available.shift()
        if (group === 'cloak') swappedCloak = true
      }
    }
    if (group !== 'cloak') continue
    const detail = worn[0]?.[2]
    const recordedEnchant = detail && typeof detail === 'object' && !detail.enchantUnknown
      ? cloakEnchantFire.get(detail.enchant ?? 0) : undefined
    if (swappedCloak || (worn[0] && (recordedEnchant === 0 || (current === 0 && recordedEnchant == null)))) {
      enchant = {...cloakEnchant, gain: cloakEnchant.fire}
    }
  }
  if (!canEstimate || (current !== 0 && candidates.some(item =>
    slots[item.slot].some(slot => replaceableFire(wornBySlot.get(slot), current) == null)))) partial = true

  const ownedGain = items.reduce((sum, item) => sum + item.gain, 0)
  const withOwned = canEstimate && (bags !== null || bank !== null) ? current + ownedGain : null
  return {current, items, enchant, ownedGain, withOwned, partial,
    reachable: withOwned == null ? null : withOwned + (enchant?.gain ?? 0)}
}
