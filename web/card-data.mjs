import {parseLuaLiteral, MAX_FILE_BYTES} from './lua-literal.mjs'
import {defaultRaid} from './raid-profiles.mjs'
import {CLASSIC_ENCHANT_SLOTS, enchantSlots, observedDurability, observedPet, raidChecklist} from './shared/readiness-checks.mjs'
import {estimateFire} from './resistance.mjs'

const WRONG_FILE = 'Pick ForeverLink.lua from the account SavedVariables folder. See the Windows and macOS paths below.'
const text = value => typeof value === 'string' && value.trim() ? value.trim() : null
const number = value => Number.isFinite(value) && value >= 0 ? value : null
const key = value => text(value)?.normalize('NFC') ?? null

function body(entry) {
  try {
    const row = JSON.parse(entry?.get('body'))
    return row && typeof row === 'object' && !Array.isArray(row) ? row : null
  } catch {
    return null
  }
}

function isTable(value) {
  return value instanceof Map
}

export function parseSave(source) {
  const globals = parseLuaLiteral(source)
  const account = globals.get('ForeverLinkDB')
  const character = globals.get('ForeverLinkCharDB')
  if (!isTable(account) && !isTable(character)) throw new Error(WRONG_FILE)
  if (!isTable(account)) return {kind: 'character'}

  const records = account.get('last')
  const playerRecord = isTable(records) && records.get('player')
  const player = isTable(playerRecord) && body(playerRecord)
  const owner = playerRecord instanceof Map ? key(playerRecord.get('owner')) : null
  const name = player ? key(player.name) ?? owner?.split('-')[0] : null
  const savedOwner = owner ?? (key(player?.realm) ? name + '-' + key(player.realm) : name)
  if (!name || (owner && owner !== name && !owner.startsWith(name + '-'))) {
    throw new Error('This ForeverLink save has no usable character capture. Run /reload on your character and pick the account file.')
  }

  const section = kind => {
    const row = records.get(kind)
    if (!isTable(row)) return null
    const observedOwner = key(row.get('owner'))
    // Account sections can outlive a character switch. Ownerless data cannot establish ownership.
    if (!observedOwner || observedOwner !== savedOwner) return null
    const unavailable = records.get(kind + '.unavailable')
    if (isTable(unavailable) && key(unavailable.get('owner')) === observedOwner &&
        (number(unavailable.get('t')) ?? -1) >= (number(row.get('t')) ?? 0)) return null
    return body(row)
  }

  return {
    kind: 'account',
    character: {name, level: number(player.level), race: text(player.race), class: text(player.class)},
    bags: section('bags'), bank: section('bank'), equip: section('equip'), stats: section('stats'),
    repair: section('repair'), pet: section('pet'), rep: section('rep'),
    capturedAt: number(playerRecord.get('t')) || null,
  }
}

export async function readSave(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error('This file is over the 16 MB limit.')
  try {
    return parseSave(await file.text())
  } catch (error) {
    if (error.message === WRONG_FILE || error.message.startsWith('This ForeverLink save')) throw error
    throw new Error(`Could not read this save. ${error.message} ${WRONG_FILE}`)
  }
}

function itemCounts(items) {
  if (!Array.isArray(items)) return null
  const counts = new Map()
  for (const row of items) {
    if (!Array.isArray(row)) continue
    const [id, count] = row
    if (Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(count) && count > 0) {
      counts.set(id, (counts.get(id) ?? 0) + count)
    }
  }
  return counts
}

function equipmentRows(items) {
  if (!Array.isArray(items)) return null
  const slots = new Map()
  for (const row of items) {
    if (!Array.isArray(row)) continue
    const [slot, id] = row
    if (Number.isInteger(slot) && slot >= 1 && slot <= 19 && Number.isSafeInteger(id) && id > 0) slots.set(slot, row)
  }
  return [...slots.values()]
}

const supportedEnchants = new Set([...CLASSIC_ENCHANT_SLOTS, 'neck'])
const enchantable = {1: 'Head', 2: 'Neck', 5: 'Chest', 7: 'Legs', 8: 'Feet', 9: 'Wrists',
  10: 'Hands', 15: 'Cloak', 16: 'Main hand', 17: 'Off hand', 18: 'Ranged scope'}

function enchantStatus(items) {
  const known = (items ?? []).filter(([slot, , detail]) => {
    if (!Object.hasOwn(enchantable, slot) || !detail || typeof detail !== 'object' || detail.enchantUnknown) return false
    return enchantSlots(slot, null, detail).some(key => supportedEnchants.has(key))
  })
  return known.length ? known.filter(([, , detail]) => detail.enchant == null || detail.enchant === 0)
    .map(([slot]) => enchantable[slot]) : null
}

function amuletStatus(item, bags, bank, equipped) {
  if (!item) return null
  if (bags?.has(item)) return 'In bags'
  if (equipped?.some(([, id]) => id === item)) return 'Equipped'
  if (bank?.has(item)) return 'In bank'
  return bags !== null && bank !== null && equipped !== null ? 'Missing' : 'Not observed'
}

export function buildReadiness(save, raid = defaultRaid) {
  const {character} = save
  const hunter = character.class?.toUpperCase() === 'HUNTER'
  const bags = itemCounts(save.bags?.items)
  const bank = itemCounts(save.bank?.items)
  const equipped = equipmentRows(save.equip?.items)
  const amulet = amuletStatus(raid.attunement.item, bags, bank, equipped)
  const durability = observedDurability(equipped && {items: equipped})
  const pet = hunter ? observedPet(save.pet) : null
  const ammo = hunter ? save.bags?.ammo : null
  const missingEnchants = enchantStatus(equipped)
  const repair = number(save.repair?.copper)
  const currentFire = save.stats?.resistances?.fire
  const fire = estimateFire(Number.isFinite(currentFire) ? currentFire : null, character.level, equipped, bags, bank)
  const meetsLevel = character.level == null ? null : character.level >= raid.level
  const carried = amulet === 'In bags' ? 1 : amulet === 'Missing' || amulet === 'In bank' || amulet === 'Equipped' ? 0 : null
  const checks = new Map(raidChecklist({meetsLevel, attunement: {...raid.attunement, owned: carried},
    durability, ammo, pet}).map(({check, status}) => [check, status]))
  const blockers = []
  const fixes = []
  if (checks.get('level') === 'unknown') blockers.push('Level capture needed')
  if (checks.get('level') === 'needs_level') blockers.push(`Requires level ${raid.level}`)
  if (checks.get('attunement') === 'unknown') blockers.push('Drakefire Amulet not observed')
  if (amulet === 'Missing') blockers.push('Obtain the Drakefire Amulet')
  if (amulet === 'In bank') fixes.push('Move Drakefire Amulet to bags')
  if (amulet === 'Equipped') fixes.push('Carry Drakefire Amulet in bags')
  if (checks.get('durability') === 'repair') fixes.push('Repair gear below 50%')
  if (checks.get('ammo') === 'empty') fixes.push('Restock ammunition')
  if (checks.get('pet') === 'call_pet') fixes.push('Summon your pet')
  if (checks.get('pet') === 'feed_pet') fixes.push('Feed your pet')
  if (missingEnchants?.length) fixes.push('Enchant equipped gear')
  const verdict = blockers.length ? 'Not ready' : fixes.length ? `Almost ready (${fixes.length} ${fixes.length === 1 ? 'fix' : 'fixes'})` : 'Ready'
  const factions = Array.isArray(save.rep?.factions) ? save.rep.factions : []
  const gate = raid.gates?.map(({faction, after_bosses, item}) => ({
    faction, after_bosses, item, standing: number(factions.find(row => row?.name === faction)?.standing),
  }))[0] ?? null

  return {character, raid, amulet, durability, repair, fire, missingEnchants, gate, verdict,
    tone: blockers.length ? 'blocked' : fixes.length ? 'pending' : 'ready',
    actions: [...blockers, ...fixes], ammo: ammo?.usesAmmo === false ? {required: false} :
      number(ammo?.count) != null ? {required: true, count: ammo.count} : null,
    pet: pet?.present === false ? {present: false} :
      [1, 2, 3].includes(pet?.happiness) ? {present: true, happiness: pet.happiness} : null}
}
