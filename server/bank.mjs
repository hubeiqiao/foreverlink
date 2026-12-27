// Helpers predating the readability check can send items: [] for a closed or loading bank.
// Only the addon can verify an empty bank. Old positive item/count pairs remain usable.
const positive = n => Number.isSafeInteger(n) && n > 0
export function readableBank(section) {
  const {items, emptySlots, gear} = section?.data ?? {}
  if (!Number.isFinite(section?.eventTime) || section.eventTime <= 0 || section.eventTime >= 1e11 ||
      !Array.isArray(items)) return false
  return items.length ? items.every(row => Array.isArray(row) && row.length === 2 && row.every(positive))
    : positive(emptySlots) && !gear?.length
}

// Compare the observation, never the enclosing upload or logout time. Two log lines
// can establish order within a second. A replay from SavedVariables cannot.
export function mergeBank(sections, previous) {
  const next = sections.bank
  if (!readableBank(next)) delete sections.bank
  if (!readableBank(previous)) return
  const laterLine = Number.isFinite(next?.lineTime) && Number.isFinite(previous.lineTime) &&
    next.lineTime > previous.lineTime
  if (!sections.bank || previous.eventTime > next.eventTime ||
      (previous.eventTime === next.eventTime && !laterLine)) sections.bank = previous
}

// Early helpers stopped at 11. Keep an empty container 5 as the layout marker after
// removing its reagent counts, including when this document is read back from storage.
// Container -1 is the keyring. Helpers took it for an old bank layout, stopped at 11 too and counted the reagent bag (5)
// as a bank tab, so every reagent in it was there twice.
export const partialBank = bank => bank && Object.hasOwn(bank, '5')
const keyring = bank => Object.hasOwn(bank, '-1') && Object.keys(bank).some(slot => Number(slot) >= 5)

// BagBrother dates the whole file. Empty tab tables carry no evidence that any slot
// was read, and unsupported item representations cannot establish absence either.
export function savedBank(character) {
  let bank = character?.bank
  if (!bank || typeof bank !== 'object' || Array.isArray(bank)) return
  if (keyring(bank)) {
    const {'-1': keys, ...tabs} = bank
    bank = tabs
  }
  if (partialBank(bank)) bank = {...bank, 5: []}
  let found = false
  for (const rows of Object.values(bank)) {
    if (!Array.isArray(rows) || !rows.every(row => positive(row?.id) && positive(row.count))) return
    if (rows.length) found = true
  }
  if (found) return bank
}

export function savedBankAt(snapshot, character) {
  if (snapshot?.characters?.[0]?.id === character.id && Object.hasOwn(snapshot, 'bankSavedAt')) return snapshot.bankSavedAt
  return snapshot?.savedUTC?.[character.id.split('-')[0] + '-BagBrother'] ?? null
}

// A helper may reorder slots, change property order or add empty tabs at logout.
// Only the occupied slots describe this character's saved contents.
const contents = bank => Object.entries(bank).flatMap(([tab, rows]) =>
  rows.map(row => JSON.stringify([tab, row.slot, row.id, row.count, row.enchant, row.suffixID]))).sort().join('\n')

// Store a separate date only when carrying the bank forward. Cash, equipment and
// bags still use the new file date. Never borrow a sibling's saved inventory.
export function mergeSavedBank(snapshot, previous) {
  const owner = snapshot.characters[0], prior = previous?.characters?.[0]
  delete snapshot.bankSavedAt
  // The reagent bag goes back to the bags.
  if (owner.bank && keyring(owner.bank) && owner.bank[5]?.length && owner.bags && !Object.hasOwn(owner.bags, '5')) owner.bags = {...owner.bags, 5: owner.bank[5]}
  const bank = savedBank(owner)
  if (bank) owner.bank = bank
  else delete owner.bank
  const priorBank = owner.id === prior?.id && savedBank(prior)
  if (!priorBank) return
  const before = savedBankAt(previous, prior), after = savedBankAt(snapshot, owner)
  if (bank && partialBank(priorBank) && !partialBank(bank)) return
  if (!bank || (partialBank(bank) && !partialBank(priorBank)) ||
      (Date.parse(before) || 0) > (Date.parse(after) || 0) || contents(bank) === contents(priorBank)) {
    owner.bank = priorBank
    if (before !== after) snapshot.bankSavedAt = before
  }
}
