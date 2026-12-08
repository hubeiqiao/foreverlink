export function observedDurability(data) {
  if (!Array.isArray(data?.items)) return null
  const tracked = data.items.filter(Array.isArray).flatMap(([slot, , d]) =>
    Number.isFinite(d?.cur) && Number.isFinite(d.max) && d.max > 0 ? [{slot, percent: Math.round(d.cur / d.max * 100)}] : [])
  return tracked.length ? {observedSlots: tracked.length, lowestPercent: Math.min(...tracked.map(i => i.percent)),
    low: tracked.filter(i => i.percent < 50)} : null
}

export const observedPet = data => typeof data?.present === 'boolean' ? data : null

export function raidChecklist({meetsLevel, attunement, durability, ammo, pet, hit}) {
  return [
    {check: 'level', status: meetsLevel == null ? 'unknown' : meetsLevel ? 'ready' : 'needs_level'},
    {check: 'attunement', status: attunement.status === 'required' && attunement.item
      ? attunement.owned > 0 ? 'ready' : attunement.owned === 0 ? 'missing_item' : 'unknown' : attunement.status},
    {check: 'durability', status: durability ? (durability.low.length ? 'repair' : 'ready') : 'unknown'},
    {check: 'ammo', status: ammo?.usesAmmo === false ? 'not_applicable' :
      ammo?.count == null ? 'unknown' : ammo.count > 0 ? 'observed' : 'empty'},
    {check: 'pet', status: pet?.present === false ? 'call_pet' :
      pet?.happiness == null ? pet ? 'observed' : 'unknown' : pet.happiness < 3 ? 'feed_pet' : 'ready'},
    {check: 'hit', status: hit ? 'observed' : 'unknown'},
  ]
}

// Translate inventory positions to the profession catalog's enchantSlot keys.
const ENCHANT_SLOT = {1: 'head', 2: 'neck', 3: 'shoulder', 5: 'chest', 6: 'waist', 7: 'legs', 8: 'boots',
  9: 'bracer', 10: 'gloves', 11: 'ring', 12: 'ring', 15: 'cloak', 18: 'ranged'}
export const CLASSIC_ENCHANT_SLOTS = ['head', 'legs', 'chest', 'cloak', 'bracer', 'gloves', 'boots', 'weapon_1h', 'weapon_2h', 'shield', 'ranged']
const SCOPE_WEAPONS = [2, 3, 18] // bow, gun, crossbow

export function enchantSlots(slot, row, detail) {
  const loc = detail.equipLoc, type = row?.[6]
  if (slot === 16) return [type === 'Two-Hand' || loc === 'INVTYPE_2HWEAPON' ? 'weapon_2h' : 'weapon_1h']
  if (slot === 17) {
    if (type === 'Shield' || loc === 'INVTYPE_SHIELD') return ['shield']
    if (type === 'Held In Off-hand' || loc === 'INVTYPE_HOLDABLE') return ['offhand']
    return row?.[4] === 2 || loc === 'INVTYPE_WEAPON' || loc === 'INVTYPE_WEAPONOFFHAND' ? ['weapon_1h'] : []
  }
  if (slot === 18 && !SCOPE_WEAPONS.includes(detail.subclass ?? (row?.[4] === 2 ? row[5] : null))) return []
  return ENCHANT_SLOT[slot] ? [ENCHANT_SLOT[slot]] : []
}
