import {completedQuests} from './journals.mjs'
import {activeGearAdvice, activeSpecs} from './live-schema.mjs'
import {canonicalClass} from './character-records.mjs'
import {enchantName, english, gearSource, placeName} from './name-catalog.mjs'
import {ENCHANT_RULE, enchantEffect} from './enchant-effects.mjs'
import {addEnchantOptions} from './enchant-options.mjs'
import shippedSets from '../data/item_sets.json' with {type: 'json'}
import gearFacts from '../data/gear_facts.json' with {type: 'json'}
import {bisRoute, bisTable, statsText} from './bis-table.mjs'
import {canTrade} from './feasibility.mjs'
import {zoneBonus} from './biomes.mjs'
import {preRaidRequest} from './pre-raid.mjs'
import {observedDrops, preRaidSources, rankReward} from './pre-raid-sources.mjs'
import {blockedInstance, blockedQuest, classicOrigin, closedQuest, developerItem, unavailableInstance, unconfirmedRaid} from './forever-content.mjs'
// gear_upgrades: compares the character's equipped items with DungeonsForeverGear's item list
// (item level, slot, source, BiS rank) and links quest rewards to quest_chain progress.
import { logState, questChain, questAllowedFor, questsSeen } from './quest-tools.mjs'
import { characterLevelObservation, englishItem, factionListings, fullScan, inventoryCapture, mailboxCapture, priceBook, vendorFacts } from './live-tools.mjs'
import { scanMarks, scanStepFor } from './addon-hints.mjs'
import { scanState } from './causes.mjs'
import {readAgain, steps} from './player-steps.mjs'

export const gearTools = [{
  name: 'gear_upgrades',
  title: 'Gear upgrades',
  description: 'Compare equipped gear, usable items already in the bags and bank, and upgrades to obtain. Shows applied enchants with their effect, enchanting options for unenchanted slots, item level, BiS rank and quest reward progress. ' + ENCHANT_RULE,
  inputSchema: {type: 'object', properties: {
    id: {type: 'string', description: 'Character id from summary. Omit for the character currently or last played.'},
    where: {type: 'string', description: 'Zone, dungeon or boss name in Chinese as the game shows it (for example 海加尔山, 黑石塔下层). Part is fine.'},
    source: {type: 'string', enum: ['any', 'quest', 'drop', 'vendor', 'crafted', 'world'], description: 'Where the item comes from. Default any.'},
    slot: {type: 'string', description: 'Only this slot: head, neck, shoulder, back, chest, wrist, hands, waist, legs, feet, finger, trinket, weapon, ranged.'},
    maxRequiredLevel: {type: 'integer', description: 'Highest required level to include. Default the character level + 2, at most 60.'},
    perSlot: {type: 'integer', description: 'Total owned and acquisition options per slot, default 3.'},
    includeDoneQuests: {type: 'boolean', description: 'Also list rewards of quests already turned in. Default false.'},
    lang: {type: 'string', enum: ['zh', 'en'], description: 'Name language. Defaults to English. zh gives Chinese names where available.'},
  }, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
}, {
  name: 'upgrade_per_gold', title: 'Auction upgrades per gold',
  description: 'Show equipped gear and enchants with their effect, and rank usable bind-on-equip upgrades by item-level gain per gold from recent faction listings. Listing prices can change. ' + ENCHANT_RULE,
  inputSchema: {type: 'object', properties: {
    id: {type: 'string', description: 'Character ID from summary. Omit for the owner.'},
    lang: {type: 'string', enum: ['zh', 'en']},
    limit: {type: 'integer', minimum: 1, maximum: 10},
  }, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
}]
export const gearToolNames = new Set(gearTools.map(t => t.name))

// Inventory slot ids -> group compared together.
export const INV = {1: 'head', 2: 'neck', 3: 'shoulder', 4: 'shirt', 5: 'chest', 6: 'waist', 7: 'legs', 8: 'feet', 9: 'wrist', 10: 'hands',
  11: 'finger', 12: 'finger', 13: 'trinket', 14: 'trinket', 15: 'back', 16: 'main', 17: 'off', 18: 'ranged', 19: 'tabard'}
const GEAR_SLOT = {Head: 'head', Neck: 'neck', Shoulder: 'shoulder', Chest: 'chest', Waist: 'waist', Legs: 'legs', Feet: 'feet',
  Wrist: 'wrist', Hands: 'hands', Finger: 'finger', Trinket: 'trinket', Back: 'back', 'Two-Hand': 'main', 'Main Hand': 'main',
  'One-Hand': 'main', 'Off Hand': 'off', 'Held In Off-hand': 'off', Shield: 'off', Ranged: 'ranged', Thrown: 'ranged', Relic: 'ranged'}
const LINK_SLOT = {INVTYPE_HEAD: 'head', INVTYPE_NECK: 'neck', INVTYPE_SHOULDER: 'shoulder', INVTYPE_BODY: 'shirt',
  INVTYPE_CLOAK: 'back', INVTYPE_CHEST: 'chest', INVTYPE_ROBE: 'chest', INVTYPE_WAIST: 'waist', INVTYPE_LEGS: 'legs',
  INVTYPE_FEET: 'feet', INVTYPE_WRIST: 'wrist', INVTYPE_HAND: 'hands', INVTYPE_FINGER: 'finger', INVTYPE_TRINKET: 'trinket',
  INVTYPE_WEAPON: 'main', INVTYPE_WEAPONMAINHAND: 'main', INVTYPE_2HWEAPON: 'main', INVTYPE_WEAPONOFFHAND: 'off',
  INVTYPE_HOLDABLE: 'off', INVTYPE_SHIELD: 'off', INVTYPE_RANGED: 'ranged', INVTYPE_RANGEDRIGHT: 'ranged',
  INVTYPE_THROWN: 'ranged', INVTYPE_RELIC: 'ranged', INVTYPE_TABARD: 'tabard'}
const SLOT_ZH = {head: '头部', neck: '项链', shoulder: '肩部', chest: '胸部', waist: '腰部', legs: '腿部', feet: '脚', wrist: '手腕',
  hands: '手', finger: '戒指', trinket: '饰品', back: '披风', main: '主手/双手', off: '副手', ranged: '远程', shirt: '衬衣', tabard: '战袍'}
const ARMOR_ZH = {0: '其他', 1: '布甲', 2: '皮甲', 3: '锁甲', 4: '板甲', 6: '盾牌', 7: '圣契', 8: '神像', 9: '图腾'}
const NO_ARMOR_TYPE = new Set(['Back', 'Neck', 'Finger', 'Trinket']) // every class wears these; cloaks are all cloth
const ARMOR_EN = {0: 'misc', 1: 'cloth', 2: 'leather', 3: 'mail', 4: 'plate', 6: 'shield', 7: 'libram', 8: 'idol', 9: 'totem'}

// Classic proficiencies: armor subclasses and weapon subclasses each class can equip.
const CAN = {
  WARRIOR: {a: [0, 1, 2, 3, 4, 6], w: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 13, 15, 16, 18]},
  PALADIN: {a: [0, 1, 2, 3, 4, 6, 7], w: [0, 1, 4, 5, 6, 7, 8]},
  HUNTER: {a: [0, 1, 2, 3], w: [0, 1, 2, 3, 6, 7, 8, 10, 13, 15, 16, 18]},
  ROGUE: {a: [0, 1, 2], w: [2, 3, 4, 7, 13, 15, 16, 18]},
  PRIEST: {a: [0, 1], w: [4, 10, 15, 19]},
  SHAMAN: {a: [0, 1, 2, 3, 6, 9], w: [0, 1, 4, 5, 10, 13, 15]},
  MAGE: {a: [0, 1], w: [7, 10, 15, 19]},
  WARLOCK: {a: [0, 1], w: [7, 10, 15, 19]},
  DRUID: {a: [0, 1, 2, 8], w: [4, 5, 10, 13, 15]},
}
// Bows, guns and crossbows use ammo. An unknown class may use it.
export const shootsAmmo = job => CAN[job]?.w.some(subclass => [2, 3, 18].includes(subclass)) ?? true
const CLASS_ID = {WARRIOR: 1, PALADIN: 2, HUNTER: 3, ROGUE: 4, PRIEST: 5, SHAMAN: 7, MAGE: 8, WARLOCK: 9, DRUID: 11}
const RANK_KEY = {head: ['head'], neck: ['neck'], shoulder: ['shoulder'], back: ['back'], chest: ['chest'], wrist: ['wrist'],
  hands: ['hands'], waist: ['waist'], legs: ['legs'], feet: ['feet'], finger: ['finger', 'finger2'], trinket: ['trinket', 'trinket2'],
  main: ['main'], off: ['off'], ranged: ['ranged']}
const SLOT_ARG = {weapon: ['main', 'off'], ring: ['finger'], cloak: ['back']}
// Translate inventory positions to the profession catalog's enchantSlot keys.
const ENCHANT_SLOT = {1: 'head', 2: 'neck', 3: 'shoulder', 5: 'chest', 6: 'waist', 7: 'legs', 8: 'boots',
  9: 'bracer', 10: 'gloves', 11: 'ring', 12: 'ring', 15: 'cloak', 18: 'ranged'}
const CLASSIC_ENCHANT_SLOTS = ['head', 'legs', 'chest', 'cloak', 'bracer', 'gloves', 'boots', 'weapon_1h', 'weapon_2h', 'shield', 'ranged']
const SCOPE_WEAPONS = [2, 3, 18] // bow, gun, crossbow

function enchantSlots(slot, row, detail) {
  const loc = detail.equipLoc, type = loc ? null : row?.[6]
  if (slot === 16) return [type === 'Two-Hand' || loc === 'INVTYPE_2HWEAPON' ? 'weapon_2h' : 'weapon_1h']
  if (slot === 17) {
    if (type === 'Shield' || loc === 'INVTYPE_SHIELD') return ['shield']
    if (type === 'Held In Off-hand' || loc === 'INVTYPE_HOLDABLE') return ['offhand']
    return (!loc && row?.[4] === 2) || loc === 'INVTYPE_WEAPON' || loc === 'INVTYPE_WEAPONOFFHAND' ? ['weapon_1h'] : []
  }
  if (slot === 18) {
    const subclass = detail.subclass ?? (row?.[4] === 2 ? row[5] : null)
    // Old saves sometimes contain only the applied scope ID, without a weapon subclass.
    if (!SCOPE_WEAPONS.includes(subclass) && !(subclass == null && (detail.enchant?.id ?? detail.enchant) === 664)) return []
  }
  return ENCHANT_SLOT[slot] ? [ENCHANT_SLOT[slot]] : []
}

function sourceKind(src) {
  if (src.startsWith('任务奖励')) return 'quest'
  if (src.startsWith('商人')) return 'vendor'
  if (src.includes('专业制作')) return 'crafted'
  if (src.startsWith('世界掉落')) return 'world'
  return src ? 'drop' : 'unknown'
}

// Client levels and acquisition types supersede addon tuples. A conflicting
// quest ID or translated boss label cannot follow the old source into a plan.
const originLabels = {crafted: '专业制作', quest: '任务奖励', vendor: '商人出售', world: '世界掉落', drop: '首领掉落'}
function gearRow(row, fact) {
  if (!fact || !row) return row
  const result = [...row]
  result[2] = fact.itemLevel ?? row[2]
  result[3] = fact.requiredLevel ?? row[3]
  if (fact.sourceKind && fact.sourceKind !== sourceKind(row[7] ?? '')) {
    result[7] = originLabels[fact.sourceKind]
    result[8] = null
  }
  return result
}

// A name lookup may resolve an equipped piece even when no gear catalog is installed.
export function gearIdentity(snapshot, char, player, db, item) {
  const row = gearRow(db?.gear?.items?.[item], db?.foreverItems?.[item])
  const lootSource = observedDrops(player).get(item)
  const eq = equipped(char, player, snapshot)
  const worn = eq?.items.find(detail => detail.id === item)
  const slot = INV[worn?.slot] ?? GEAR_SLOT[row?.[6]]
  if (!slot) return {}
  return {kind: 'gear', slot, ...(row ? {...classicOrigin, catalogNote: 'Addon gear fields unverified for Forever.'} : {}), ...(worn ? {equippedSlot: worn.slot} : {}),
    ...(lootSource ? {sourceKind: 'drop', gearSource: lootSource.instance, lootSource} : row?.[7] ? {sourceKind: sourceKind(row[7]), gearSource: row[7]} : {})}
}

function usable(row, job) {
  const can = CAN[job]
  if (!can) return false
  const [, , , , cls, sub, , , , mask] = row
  if (mask && CLASS_ID[job] && Math.floor(mask / 2 ** (CLASS_ID[job] - 1)) % 2 !== 1) return false
  return cls === 4 ? can.a.includes(sub) : can.w.includes(sub)
}

// Apply proficiency changes to body armor only. Weapon subclasses share
// numeric IDs with armor, so they must stay on the class's weapon table.
const bodyArmor = new Set(['Head', 'Shoulder', 'Chest', 'Waist', 'Legs', 'Feet', 'Wrist', 'Hands'])
const weaponSlots = new Set(['One-Hand', 'Two-Hand', 'Main Hand', 'Off Hand', 'Ranged', 'Thrown'])
function preRaidFit(row, job, level, zh) {
  const [, , , , cls, sub, slot] = row
  // usable() already checked the class mask and subclass proficiency.
  if (weaponSlots.has(slot)) return cls === 2 ? {} : null
  if (cls !== 4) return null
  if (!bodyArmor.has(slot)) return {}
  const preferred = job === 'WARRIOR' || job === 'PALADIN' ? (level >= 40 ? 4 : 3)
    : job === 'HUNTER' || job === 'SHAMAN' ? (level >= 40 ? 3 : 2)
    : job === 'ROGUE' || job === 'DRUID' ? 2 : 1
  if (!(sub >= 1 && sub <= preferred)) return null
  const types = zh ? ARMOR_ZH : ARMOR_EN
  return {armor: types[sub], ...(sub < preferred ? {armorFallback: true, preferredArmor: types[preferred]} : {})}
}

// The catalog writes 0 or 1 when an item states no level requirement. Use the quest's own level,
// since some level 60 quests can be picked up at level 1, or the usual five-level gap between an item's level and the level that can wear it.
function likelyLevel(row, quest) {
  if (row[3] > 1) return row[3]
  if (quest?.rl > 0 || quest?.l > 0) return Math.min(60, Math.max(quest.rl ?? 0, (quest.l ?? 0) - 5))
  return Number.isFinite(row[2]) ? Math.min(60, row[2] - 5) : 0
}

// An empty comparison looks the same as missing data, so say what ruled the candidates out.
const SKIPPED = {level: 'need a higher level', gain: 'are no higher in item level than the equipped piece',
  quest: 'are rewards of quests already completed or closed to this character', filter: 'do not match the source or place filter',
  developer: 'are internal test items'}
function noUpgrades(skipped) {
  const parts = Object.entries(SKIPPED).filter(([key]) => skipped[key]).map(([key, text]) => `${skipped[key]} ${text}`)
  return 'The gear data loaded and was compared, but no listed item qualifies as an upgrade' +
    (parts.length ? `: ${parts.join(', ')}.` : ' for this class and these slots.')
}

// Names outside the gear row arrive separately, so primeGearIndex cannot cover them.
const developerNamed = (db, item) => developerItem(db?.foreverItems?.[item]?.name, db?.items?.[item]?.n, db?.items?.[item]?.zn, db?.names?.items?.[item])

const gearIndexes = new WeakMap()

export function primeGearIndex(gear) {
  if (!gear?.items) return null
  if (gearIndexes.has(gear)) return gearIndexes.get(gear)
  const bySlot = new Map()
  const entries = Object.entries(gear.items).flatMap(([id, row]) => {
    const slot = GEAR_SLOT[row[6]]
    if (!slot) return []
    const entry = [id, row, slot, sourceKind(row[7] || '')]
    if (!bySlot.has(slot)) bySlot.set(slot, [])
    bySlot.get(slot).push(entry)
    return [entry]
  })
  const index = {entries, bySlot, developer: new Set(entries.filter(([, row]) => developerItem(row[0])).map(([id]) => Number(id)))}
  gearIndexes.set(gear, index)
  return index
}

// Best BiS rank per spec for this class, e.g. {bm: 1, mm: 2}.
function bisRank(gear, job, slot, itemId) {
  const out = {}
  for (const [spec, slots] of Object.entries(gear.rank?.[String(job).toLowerCase()] || {})) {
    for (const k of RANK_KEY[slot] || []) {
      for (const [id, r] of slots[k] || []) if (id === itemId && (out[spec] === undefined || r < out[spec])) out[spec] = r
    }
  }
  return Object.keys(out).length ? out : null
}

// Compare the newest usable addon record with the BagBrother equipment list.
function equipped(snapChar, liveChar, snapshot, liveOnly) {
  const live = liveChar?.sections?.equip
  const saved = !liveOnly && snapChar?.readiness?.equip
  const useSaved = Array.isArray(saved?.data?.items) &&
    (!Array.isArray(live?.data?.items) || saved.eventTime > (live.eventTime ?? 0))
  const sec = useSaved ? saved : live
  const bagBrother = !liveOnly && snapChar?.equipment?.length ? snapChar.equipment : null
  const savedKey = snapChar?.id ? snapChar.id.split('-')[0] + '-BagBrother' : null
  const savedAt = Date.parse(snapshot?.savedUTC?.[savedKey]) / 1000 || 0
  const liveItems = Array.isArray(sec?.data?.items) ? sec.data.items.map(([slot, id, capture]) => {
    const detail = typeof capture === 'number' ? {itemLevel: capture} : capture ?? {}
    return {...detail, slot, id, ...(!detail.enchantUnknown ? {enchant: detail.enchant || null} : {})}
  }) : null
  if (liveItems && (!bagBrother || (sec.eventTime || 0) >= savedAt)) {
    const from = useSaved || sec.source === 'savedvariables' ? 'ForeverLink saved equipment' : 'ForeverLink live equipment'
    const src = useSaved ? 'Owner snapshot/ForeverLink/equip' : (sec.source || 'ForeverLink') + '/equip'
    const at = sec.eventTime ? new Date(sec.eventTime * 1000).toISOString() : null
    return {items: liveItems, from, src, at}
  }
  if (bagBrother) return {items: withLiveDetail(bagBrother, liveItems), from: 'BagBrother saved equipment',
    src: 'SavedVariables:BagBrother', at: snapshot?.savedUTC?.[savedKey] ?? null,
    note: 'Saved at /reload, logout or exit; items swapped since then are not shown.'}
  return null
}

export function missingEquipment(liveChar) {
  const reason = liveChar?.unavailable?.equip ? 'The addon reported equipment collection was unavailable.'
    : 'No equipment has been captured.'
  return `Gear data is unavailable. ${reason} Log in to this character with ForeverLink enabled, run /reload and then /flk sync, ` +
    'and check character sources for an equip timestamp and a reporting helper.' + readAgain(liveChar)
}

// BagBrother saves a bare item link: no item level, name or equip location. It usually saves at logout, shortly
// after the last live equip record, so it wins on time. The live detail of the same item in the same slot is still
// valid; durability is not carried over because it can change after that record. The saved enchant wins when the
// link carried one; the live one fills in only when the link was collapsed to a bare item ID.
const LIVE_ITEM_DETAIL = ['itemLevel', 'quality', 'name', 'equipLoc', 'subclass', 'setID', 'setName']
const LINK_DETAIL = ['displayName', 'suffixID', 'suffixName', 'stats']
function withLiveDetail(saved, live) {
  if (!live?.length) return saved
  const bySlot = new Map(live.map(row => [row.slot, row]))
  return saved.map(row => {
    const match = bySlot.get(row.slot)
    if (!match || row.id == null || match.id !== row.id) return row
    const out = {...row}
    for (const key of LIVE_ITEM_DETAIL) if (out[key] === undefined && match[key] !== undefined) out[key] = match[key]
    if ((row.suffixID ?? 0) === (match.suffixID ?? 0)) {
      for (const key of LINK_DETAIL) if (out[key] === undefined && match[key] !== undefined) out[key] = match[key]
    }
    if (out.enchant === undefined && !match.enchantUnknown) out.enchant = match.enchant
    if (out.enchant != null && out.enchant === match.enchant && match.enchantText) out.enchantText = match.enchantText
    return out
  })
}

const itemAttributes = ({suffixID, suffixName, stats, setID, setName}) => ({
  ...(Number.isSafeInteger(suffixID) && suffixID !== 0 ? {suffixID, ...(suffixName ? {suffixName} : {})} : {}),
  ...(stats && Object.keys(stats).length ? {stats} : {}),
  ...(Number.isSafeInteger(setID) && setID > 0 ? {setID, ...(setName ? {setName} : {})} : {}),
})

function itemName(gear, db, snapshot, char, id, lang, clientName) {
  const items = snapshot?.auctionItems
  const saved = char?.savedRecipes
  const zh = (clientName && !english(clientName) ? clientName : null) || db?.foreverItems?.[id]?.name ||
    items?.itemNamesZh?.[id] || saved?.itemNamesZh?.[id] || db?.items?.[id]?.zn || gear?.items?.[id]?.[0]
  const en = englishItem(db, id, clientName, items?.itemNames?.[id], saved?.itemNames?.[id],
    db?.items?.[id]?.n, db?.names?.items?.[id], english(gear?.items?.[id]?.[0]), clientName, zh)
  if (lang === 'zh') return zh || (clientName && !english(clientName) ? clientName : null) || en || null
  return en || null
}

export const RARITIES = ['poor', 'common', 'uncommon', 'rare', 'epic', 'legendary', 'artifact', 'heirloom', 'token']

export function equipmentLoadout(gear, db, snapshot, snapChar, liveChar, lang = 'en', liveOnly = false, includeEnchants = true) {
  const eq = equipped(snapChar, liveChar, snapshot, liveOnly)
  if (!eq) return null
  const stamp = {src: eq.src, as_of: eq.at}
  const items = eq.items.map(detail => {
    const {slot, id, count, cur, max, itemLevel, quality, equipLoc, subclass, why} = detail
    const keys = enchantSlots(slot, gear?.items?.[id], detail)
    const enchantId = includeEnchants ? detail.enchant : undefined
    const enchant = Number.isSafeInteger(enchantId) && enchantId > 0 ? {
      id: enchantId, ...enchantEffect(detail.enchantText), source: eq.from, ...stamp,
    } : enchantId === null ? 'none' : undefined
    const enchantLabel = enchant && typeof enchant === 'object' ? enchantName(db, enchantId, lang, keys) : null
    if (enchantLabel) enchant.name = enchantLabel
    // The game's own tooltip line for the applied enchant, as captured.
    if (enchant && typeof enchant === 'object' && detail.enchantText) enchant.text = detail.enchantText
    const suffixID = Number.isSafeInteger(detail.suffixID) && detail.suffixID !== 0 ? detail.suffixID : null
    const displayName = typeof detail.displayName === 'string' ? detail.displayName.slice(0, 320) : null
    const name = (suffixID && displayName) || itemName(gear, db, snapshot, snapChar, id, lang, detail.name || displayName)
    return {slot, id, name, ...itemAttributes(detail),
      ...(count != null ? {count} : {}), ...(cur != null ? {cur} : {}), ...(max != null ? {max} : {}),
      ...(Number.isFinite(itemLevel) && itemLevel > 0 ? {itemLevel} : {}),
      ...(RARITIES[quality] ? {quality, rarity: RARITIES[quality]} : {}),
      ...(equipLoc ? {equipLoc} : {}), ...(subclass != null ? {subclass} : {}),
      ...(enchant !== undefined ? {enchant} : {}), ...(why ? {why} : {}), ...stamp}
  })
  const {from, at, note} = eq
  return {items, source: {from, at, ...(note ? {note} : {}), ...stamp}}
}

function enchantSummary(items, db, gear, lang, itemName, job, input, now) {
  const supported = new Set([...CLASSIC_ENCHANT_SLOTS, ...(db?.names?.enchantSlots ?? []), 'neck'])
  const enchanted = [], unenchanted = [], targets = []
  for (const row of items) {
    const {slot, id, enchant, src, as_of} = row
    const slotName = lang === 'zh' ? SLOT_ZH[INV[slot]] : INV[slot]
    const keys = enchantSlots(slot, gear?.items?.[id], row)
    const slotKey = keys[0]
    const group = {slot, slotName, ...(slotKey ? {slotKey} : {}), src, as_of}
    if (enchant && enchant !== 'none') {
      group.enchant = enchant
      enchanted.push(group)
    } else if (enchant === 'none' && id && supported.has(slotKey)) unenchanted.push(group)
    else continue
    if (slotKey && id) {
      const label = gearRow(gear?.items?.[id], db?.foreverItems?.[id])?.[7]
      targets.push({group, slotKey, target: {kind: 'gear', item: id, name: row.name, slot, src, as_of,
        ...(label ? {sourceKind: sourceKind(label), ...classicOrigin} : {})}})
    }
  }
  const summary = {enchanted, unenchanted, rule: ENCHANT_RULE + ' ' + UNKNOWN_NOTE}
  if (input && targets.length) addEnchantOptions(summary, targets, input, now, itemName, job, lang)
  return summary
}
// Worn items in an enchantable slot whose capture says they carry no enchant.
export function enchantGaps(gear, db, snapshot, snapChar, liveChar, lang) {
  const loadout = equipmentLoadout(gear, db, snapshot, snapChar, liveChar, lang)
  if (!loadout?.items.some(item => item.enchant)) return null
  const nameOf = new Map(loadout.items.map(item => [item.slot, item.name]))
  return {missing: enchantSummary(loadout.items, db, gear, lang).unenchanted.map(({slot, slotName}) => ({slot: slotName, item: nameOf.get(slot)})),
    src: loadout.source.src, as_of: loadout.source.as_of}
}
const UNKNOWN_NOTE = 'Check unknown effects and reagents in game. Unknown prices and missing options are not zero. ' +
  'Options are enchants or scopes for target gear. Costs use copper per craft. A different stat does not prove higher DPS.'

const NO_CATALOG = 'Upgrade suggestions and BiS ranks need the DungeonsForever (DungeonsForeverGear) addon, installed and enabled. ' +
  'Equipped and owned gear use recorded captures.'

export const IN_GAME_GEAR = 'DungeonsForeverGear (in game)'

// Ranks are not item levels. Only compare ranks within the captured spec and
// slot, keeping unknown gains null and using the existing inventory observations.
function rankedOptions(advice, group, current, owned, name, source, args, eligible, db, drops, fromQuest, breaksSet) {
  const clientItems = db?.foreverItems
  const {spec, slots} = advice.data
  const rows = slots[group] ?? []
  // The short in-game ranking lacks the weapon subclass needed to verify proficiency.
  if (eligible && ['main', 'off', 'ranged'].includes(group)) return []
  const equipped = current.map(item => item.item)
  const capacity = group === 'finger' || group === 'trinket' ? 2 : 1
  const worst = current.length < capacity ? Infinity : Math.max(...current.map(item => item.bis?.[spec] ?? Infinity))
  const preRaid = preRaidRequest('gear_upgrades', args)
  const where = preRaid ? '' : String(args.where || '').trim().toLowerCase()
  const upgrades = []
  for (const [item, rank, label] of rows) {
    if (rank >= worst || equipped.includes(item)) continue
    const have = owned.get(item)
    if (!have && (developerNamed(db, item) || developerItem(name(item)))) continue
    const fact = clientItems?.[item], lootSource = drops.get(item)
    const origin = lootSource?.instance ?? (fact?.sourceKind ? originLabels[fact.sourceKind] : label)
    const from = source(item, origin) || null
    const kind = lootSource ? 'drop' : fact?.sourceKind ?? sourceKind(label || '')
    const quest = have ? null : fromQuest(item), breaks = breaksSet(group, item, have)
    const route = eligible && !have && eligible(item, origin)
    if (eligible && !have && !route) continue
    if (!have && (blockedInstance(origin) || (args.source && args.source !== 'any' && kind !== args.source && !(quest && args.source === 'quest')) ||
        (where && !origin?.toLowerCase().includes(where) && !from?.toLowerCase().includes(where)))) continue
    const bonus = zoneBonus(item, have?.stats)
    upgrades.push({item, name: have?.name ?? name(item), slot: group, ...(bonus ? {zoneBonus: bonus} : {}), bis: {[spec]: rank}, gain: null,
      ...(quest ? {fromQuest: quest} : {}), ...(breaks ? {breaksSet: breaks} : {}),
      itemLevel: have?.itemLevel ?? fact?.itemLevel ?? null, ...classicOrigin,
      ...(fact ? {clientSource: fact.source} : {}), ...(lootSource ? {lootSource} : {}),
      ...(have ? {owned: true, location: have.location, sourceKind: 'owned', src: have.src, as_of: have.as_of,
        ...itemAttributes(have)} : {sourceKind: kind, source: from, ...(route ? {route} : {}), src: IN_GAME_GEAR})})
    if (upgrades.length >= Math.max(1, Math.floor(args.perSlot || 3))) break
  }
  return upgrades
}

function ownedGear(gear, bags, bank, name, advice, clientItems) {
  // Older helpers retain stack IDs even when they strip gear details.
  const rankedSlots = new Map()
  for (const [slot, rows] of Object.entries(advice?.data?.slots ?? {})) {
    for (const [item] of rows) rankedSlots.set(item, slot)
  }
  const bySlot = {}, byItem = new Map()
  for (const [location, capture] of [['bags', bags], ['bank', bank]]) {
    if (!capture) continue
    const remaining = new Map(capture.counts)
    const add = (item, count, detail = {}, stamp = capture.meta) => {
      const fact = clientItems?.[item]
      const catalog = gearRow(gear?.items?.[item], fact)
      const slot = LINK_SLOT[detail.equipLoc] ?? GEAR_SLOT[catalog?.[6]] ?? rankedSlots.get(item)
      if (!slot) return
      const label = (detail.suffixID && detail.displayName) || name(item, detail.name ?? detail.displayName)
      const row = {item, name: label, count, location, ...(fact ? {clientSource: fact.source} : {}),
        ...((!detail.itemLevel && catalog?.[2] || !detail.equipLoc) ? classicOrigin : {}), itemLevel: detail.itemLevel ?? catalog?.[2] ?? null,
        ...itemAttributes(detail), src: stamp.src, as_of: stamp.as_of}
      ;(bySlot[slot] ??= []).push(row)
      if (!byItem.has(item)) byItem.set(item, row)
    }
    for (const [item, count, detail] of capture.gear ?? []) {
      const available = remaining.get(item) ?? 0
      if (count <= 0 || count > available) continue
      add(item, count, detail, capture.gearMeta)
      remaining.set(item, available - count)
    }
    for (const [item, count] of remaining) if (count > 0) add(item, count)
  }
  return {bySlot, byItem}
}

// Sets whose worn pieces reach a bonus. A set without known bonuses is named with its worn count only.
const reached = set => (set.bonuses ?? []).filter(row => row.threshold <= set.equippedCount)
const activeSetRows = sets => sets.filter(set => reached(set).length || (!set.bonuses && set.equippedCount > 1)).map(set => ({
  setID: set.setID, name: set.name, equipped: set.equippedCount,
  bonuses: set.bonuses ? reached(set).map(row => `${row.threshold}: ${row.effect ?? 'not verified for Forever'}`) : null,
  ...(set.bonuses ? {} : {why: 'Bonuses not known. Check in game before swapping a piece.'})}))

// The bonuses that end when item replaces what is worn in group g. With two rings or trinkets the other position may be the one to go.
function setBreaks(sets, worn, catalog, twoHand) {
  const inSet = (set, item) => set.pieces.some(piece => piece.item === item && piece.locations.includes('equipped'))
  return (g, item, detail) => {
    const pair = g === 'finger' || g === 'trinket'
    const out = worn.filter(row => INV[row.slot] === g || (g === 'main' && INV[row.slot] === 'off' && twoHand(item, detail)))
    return sets.flatMap(set => {
      const lost = out.filter(row => inSet(set, row.id)).length
      const removed = pair ? Number(out.length > 1 && lost === out.length) : lost
      const joins = !inSet(set, item) && (detail?.setID === set.setID || catalog[set.setID]?.items?.includes(item))
      const left = set.equippedCount - removed + Number(joins)
      return removed ? reached(set).filter(row => row.threshold > left).map(row => `${set.name ?? set.setID} (${row.threshold}${set.verified ? '' : ', unverified'})`) : []
    }).join('; ') || null
  }
}

// Rewards of the quests in the log, with the objectives still open. The reward addon's own rows win over the shipped ones.
function loggedRewards(log, rewards) {
  const byItem = new Map(), byQuest = new Map()
  const stamp = {src: (log?.source || 'ForeverLink') + '/quests', as_of: log?.eventTime ? new Date(log.eventTime * 1000).toISOString() : null}
  for (const q of log?.data?.quests ?? []) {
    const quest = q.id ?? q.questID, state = logState(q)
    if (!quest || state === 'failed' || blockedQuest(quest, q.title) || blockedInstance(q.zone)) continue
    const missing = (q.objectives ?? []).filter(row => row.done === false && row.objectiveText).map(row => row.objectiveText)
    const row = {quest, name: q.title ?? null, state, ...(state === 'in_log' && missing.length ? {missing} : {}), ...stamp}
    byQuest.set(quest, row)
    const {items = [], choice_count: choices = 0} = rewards?.[quest] ?? {items: gearFacts.questRewards.items[quest]}
    items.forEach((item, i) => { if (!byItem.has(item)) byItem.set(item, choices > 1 && i < choices ? {...row, choice: true} : row) })
  }
  return (item, quest) => byItem.get(item) ?? byQuest.get(quest) ?? null
}

// Better items the player already owns that item levels and ranks do not show: ammunition, and worn items without a combat use.
function ownedFixes({ammo, level, captures, worn, owned, name}) {
  const rows = []
  const kind = ['arrow', 'bullet'].find(key => gearFacts.ammo[key][ammo?.id])
  if (kind && ammo.usesAmmo !== false) {
    const table = gearFacts.ammo[kind]
    const stock = Object.entries(table).flatMap(([id, [dps, required]]) => {
      const have = Object.fromEntries(Object.entries(captures).flatMap(([place, capture]) => {
        const count = capture?.counts.get(Number(id))
        return count ? [[place, count]] : []
      }))
      return dps > table[ammo.id][0] && required <= (level ?? 0) && Object.keys(have).length ? [{item: Number(id), name: name(Number(id)), dps, have}] : []
    }).sort((a, b) => b.dps - a.dps)
    if (stock.length) rows.push({issue: 'weaker ammo equipped', equipped: {item: ammo.id, name: name(ammo.id), dps: table[ammo.id][0]}, better: stock[0]})
  }
  for (const row of worn) {
    const use = gearFacts.utility.items[row.id]
    if (!use) continue
    const others = (owned[INV[row.slot]] ?? []).filter(item => !gearFacts.utility.items[item.item] &&
      Object.keys(item.stats ?? {}).some(stat => !/resist|armor|regen|_vs_/.test(stat)))
      .sort((a, b) => (b.itemLevel ?? 0) - (a.itemLevel ?? 0)).slice(0, 5)
    rows.push({issue: 'no combat use: ' + use, slot: row.slot, item: row.id, name: row.name,
      ...(others.length ? {owned: others.map(item => `${item.name ?? item.item} (${item.location}): ${statsText(item.stats)}`)} : {})})
  }
  return rows.length ? {rows, src: gearFacts.ammo.source, as_of: gearFacts.ammo.as_of} : null
}

function ownedSets(catalog, equipped, bags, bank, name, lang) {
  const idByItem = new Map(Object.entries(catalog).flatMap(([id, set]) => (set.items ?? []).map(item => [item, Number(id)])))
  const sets = new Map()
  const add = (location, item, detail, stamp) => {
    const setID = detail?.setID ?? idByItem.get(item)
    if (!Number.isSafeInteger(setID) || setID <= 0) return
    const entry = sets.get(setID) ?? {setID, capturedName: detail?.setName, pieces: new Map()}
    entry.capturedName ??= detail?.setName
    sets.set(setID, entry)
    const piece = entry.pieces.get(item) ?? {item, name: detail?.name ?? name(item), locations: [], ...stamp}
    if (!piece.locations.includes(location)) piece.locations.push(location)
    entry.pieces.set(item, piece)
  }
  for (const row of equipped ?? []) add('equipped', row.id, row, {src: row.src, as_of: row.as_of})
  for (const [location, capture] of [['bags', bags], ['bank', bank]]) {
    if (!capture) continue
    const details = new Map((capture.gear ?? []).map(([item, , detail]) => [item, detail]))
    const {src, as_of} = capture.meta
    for (const item of capture.counts.keys()) add(location, item, details.get(item), {src, as_of})
  }
  return [...sets.values()].map(({setID, capturedName, pieces}) => {
    const set = catalog[setID]
    const found = [...pieces.values()]
    const equippedCount = equipped ? found.filter(piece => piece.locations.includes('equipped')).length : null
    // An uploaded verification flag alone does not identify a Forever source.
    const verified = set?.verified === true && (set === shippedSets[setID] ||
      /^https:\/\/(?:endgametools\.com\/en\/wow-forever\/items|forever-tool\.com\/en\/item-sets)\/\d+\/?$/.test(set.source))
    return {setID, name: (lang === 'zh' ? set?.nameZh : undefined) ?? set?.name ?? capturedName ?? null,
      verified, ownedCount: found.length, equippedCount, pieces: found,
      ...(set?.source ? {bonusSource: set.source} : {}),
      ...(set?.bonuses?.length ? {bonuses: set.bonuses.map(([threshold, effect]) => ({
        threshold, ...(verified ? {effect, active: equippedCount === null ? null : equippedCount >= threshold} : {}),
      }))} : {}),
      ...(!verified ? {note: 'Set bonuses unverified for Forever. Check in game.'} : {})}
  })
}

// The linked profile uses named slots, including left/right rings and trinkets.
// Keep its original rows for the existing equipment output and compare by inventory slot.
const armorySlots = {head: 1, neck: 2, shoulder: 3, shoulders: 3, shirt: 4, chest: 5, waist: 6, legs: 7, feet: 8,
  wrist: 9, wrists: 9, hand: 10, hands: 10, leftfinger: 11, rightfinger: 12, lefttrinket: 13, righttrinket: 14,
  finger1: 11, finger2: 12, trinket1: 13, trinket2: 14, back: 15, mainhand: 16, offhand: 17, ranged: 18, tabard: 19}

function armoryLoadout(armory, job, now) {
  if (armory?.status !== 'known') return null
  const profile = armory.data
  const profileClass = canonicalClass(profile.class)
  const addonClass = canonicalClass(job)
  if (addonClass && profileClass && addonClass !== profileClass) return null
  const at = armory.as_of ?? null
  const captured = Date.parse(at) / 1000
  const stamp = {src: 'armory', as_of: at}
  const items = profile.gear.flatMap(row => {
    const slot = Object.hasOwn(INV, row.slot) ? Number(row.slot) : armorySlots[String(row.slot).replace(/[_ -]/g, '').toLowerCase()]
    if (!Number.isInteger(slot) || !(row.id > 0)) return []
    return [{...row, slot, ...stamp, enchant: row.enchant ? {...row.enchant, ...stamp} : undefined}]
  })
  if (!items.length) return null
  return {items, job: (profileClass ?? addonClass)?.toUpperCase(), level: profile.level, source: {...stamp, from: 'Blizzard Armory', at,
    ageSeconds: captured > 0 && captured <= now ? Math.round(now - captured) : null,
    note: 'The linked Armory profile updates after logout. Gear may have changed since then.'}}
}

const MAX_CHAINS = 20
function addZoneBonus(row) {
  const bonus = zoneBonus(row.item, row.stats)
  if (bonus) row.zoneBonus = bonus
}

export function gearUpgrades(gear, db, snapshot, live, args = {}, now = Date.now() / 1000, defaultId = null, rewardQuests = null, listings = null, armory = null, input = {}) {
  const preRaid = preRaidRequest('gear_upgrades', args)
  if (preRaid) args = {...args, perSlot: 10}
  const excluded = blockedInstance(args.where)
  if (excluded) return unavailableInstance(excluded)
  const id = args.id || defaultId
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  const liveChar = live?.characters?.[id] || null
  const p = liveChar?.sections?.player?.data
  const addonJob = p?.class ?? snapChar?.job
  const zh = args.lang !== 'en'
  const lang = zh ? 'zh' : 'en'
  const drops = observedDrops(liveChar)
  const fromQuest = listings || rewardQuests ? () => null : loggedRewards(liveChar?.sections?.quests, snapshot?.quest_rewards)
  const eligible = preRaid && preRaidSources(db, gear, snapshot, liveChar, snapChar, armory?.data?.faction, drops)
  const advice = !gear?.items && !listings && activeGearAdvice(liveChar, addonJob)
  const addon = equipmentLoadout(gear, db, snapshot, snapChar, liveChar, lang, false, !preRaid)
  const eq = addon?.items.length ? addon : armoryLoadout(armory, addonJob, now) ?? addon
  const job = eq?.job ?? addonJob ?? null
  const level = characterLevelObservation(snapChar, liveChar).level ?? eq?.level ?? null
  const noGear = {status: 'unknown', reason: missingEquipment(liveChar)}
  const name = (itemId, captured) => itemName(gear, db, snapshot, snapChar, itemId, lang, captured)
  const wantSlots = args.slot ? (SLOT_ARG[args.slot] || [args.slot]) : null
  const considerOwned = !listings && rewardQuests === null
  const bags = considerOwned ? inventoryCapture(snapshot, snapChar, liveChar, 'bags', now) : null
  const bank = considerOwned ? inventoryCapture(snapshot, snapChar, liveChar, 'bank', now) : null
  const {bySlot: ownedBySlot, byItem: owned} = ownedGear(gear, bags, bank, name, advice, db?.foreverItems)
  const setCatalog = {...db?.itemSets, ...shippedSets}
  const allSets = rewardQuests === null ? ownedSets(setCatalog, eq?.items, bags, bank, name, lang) : []
  const sets = considerOwned && !preRaid ? allSets : []
  const activeSets = activeSetRows(allSets)
  const breaksSet = setBreaks(allSets, eq?.items ?? [], setCatalog, (item, detail) =>
    detail?.equipLoc ? detail.equipLoc === 'INVTYPE_2HWEAPON' : gear?.items?.[item]?.[6] === 'Two-Hand')
  for (const row of Object.values(ownedBySlot).flat()) addZoneBonus(row)
  const ownedInSlot = g => ownedBySlot[g]?.length ? {owned: ownedBySlot[g]} : {}
  const inventorySources = {...(bags ? {bags: bags.meta} : {}), ...(bank ? {bank: bank.meta} : {})}
  if (!eq || (preRaid && !eq.items.length)) {
    const slots = Object.keys(SLOT_ZH).filter(g => (!wantSlots || wantSlots.includes(g)) && ownedBySlot[g])
      .map(g => ({slot: zh ? SLOT_ZH[g] : g, current: [], ...ownedInSlot(g)}))
    if (slots.length || sets.length) return {character: id, ...noGear, slots, ...(sets.length ? {sets} : {}), sources: inventorySources}
    return gear?.items ? {character: id, ...noGear} : noGear
  }
  const eqItems = wantSlots ? eq.items.filter(row => wantSlots.includes(INV[row.slot])) : eq.items
  const enchants = listings || preRaid ? null : {
    ...enchantSummary(eqItems, db, gear, lang, name, job, {...input, db, snapshot, live, owner: id}, now), src: eq.source.src, as_of: eq.source.at}

  const fixes = considerOwned && !preRaid ? ownedFixes({ammo: !wantSlots || wantSlots.includes('ranged') ? liveChar?.sections?.bags?.data?.ammo : null,
    level, captures: {bags, bank, mail: mailboxCapture(liveChar, now)}, worn: eqItems, owned: ownedBySlot, name}) : null
  const extras = {...(activeSets.length ? {activeSets} : {}), ...(fixes ? {ownedFixes: fixes} : {})}

  const source = (itemId, fallback) => {
    const drop = drops.get(Number(itemId))
    if (drop) return zh ? drop.instance : placeName(db, drop.instance)
    const fact = db?.foreverItems?.[itemId]
    if (fact?.sourceKind && sourceKind(gear?.items?.[itemId]?.[7] ?? '') !== fact.sourceKind) {
      return zh ? originLabels[fact.sourceKind] : fact.sourceKind
    }
    return zh ? fallback : gearSource(db, itemId, fallback)
  }
  const info = (itemId, displayName = name(itemId), owned = false) => {
    const fact = db?.foreverItems?.[itemId]
    const r = gearRow(gear?.items?.[itemId], fact)
    if (!r) return {item: itemId, name: displayName, itemLevel: null}
    return {item: itemId, name: displayName, ...(fact ? {clientSource: fact.source} : {}),
      ...(!owned && drops.has(Number(itemId)) ? {lootSource: drops.get(Number(itemId))} : {}), itemLevel: r[2], quality: r[1], requiredLevel: r[3],
      ...(r[4] === 4 && r[5] && !NO_ARMOR_TYPE.has(r[6]) ? {armor: (zh ? ARMOR_ZH : ARMOR_EN)[r[5]]} : {}),
      // An unknown drop source is left out rather than sent as null.
      ...(owned ? {} : {...(source(itemId, r[7]) ? {source: source(itemId, r[7])} : {}), ...(zh ? {} : {src: 'DungeonsForeverGear'})})}
  }

  // Current items per slot group.
  const current = {}
  const rankFor = (g, item) => {
    if (!advice) return gear ? bisRank(gear, job, g, item) : null
    const match = advice.data.slots[g]?.find(([id]) => id === item)
    return match ? {[advice.data.spec]: match[1]} : null
  }
  for (const row of eqItems) {
    const {slot, id: itemId, itemLevel, name, enchant, src, as_of} = row
    const g = INV[slot]
    if (!g) continue
    const item = info(itemId, name)
    if (gear?.items?.[itemId] || advice) Object.assign(item, classicOrigin)
    if (Number.isFinite(itemLevel) && itemLevel > 0) item.itemLevel = itemLevel
    const bis = rankFor(g, itemId)
    ;(current[g] ||= []).push({...item, slot, ...itemAttributes(row), ...(row.weapon ? {weapon: row.weapon} : {}), ...(enchant !== undefined ? {enchant} : {}),
      ...(bis ? {bis} : {}), ...(itemLevel > 0 ? {itemLevelSource: src} : {}), src, as_of})
    addZoneBonus(current[g].at(-1))
  }
  // The ranked options of every slot in one printable table. candidates are the items that are not worn.
  const bisFor = (candidates, twoHand, ranked, specs, progress, stamp) => {
    const worn = Object.entries(current).flatMap(([group, rows]) => rows.flatMap(row => row.bis
      ? [{group, item: row.item, name: row.name, ranks: row.bis, label: drops.get(row.item)?.instance ?? gear?.items?.[row.item]?.[7], source: row.source, have: 'equipped'}] : []))
    const factions = new Set([...Object.values(db?.names?.factionIds ?? {}), ...(liveChar?.sections?.rep?.data?.factions ?? []).map(row => row.name)]
      .filter(Boolean).map(text => String(text).toLowerCase()))
    const side = String(p?.faction ?? snapChar?.faction ?? armory?.data?.faction ?? '').toLowerCase()
    const rows = [...worn, ...candidates].flatMap(row => {
      const names = [row.name, gear?.items?.[row.item]?.[0]]
      const reward = !row.have && side && rankReward(row.item, [row.label, ...names].filter(Boolean))
      if (reward && reward.alliance !== reward.horde && !reward[side]) return []
      const {fromQuest} = row
      return [{...row, slot: zh ? SLOT_ZH[row.group] : row.group, diff: row.diff ?? null, bonus: zoneBonus(row.item),
        ...(row.have === 'equipped' ? {} : {breaksSet: breaksSet(row.group, row.item, owned.get(row.item))}),
        ...(fromQuest ? {source: '|' + (fromQuest.name ?? fromQuest.quest)} : {}),
        kind: fromQuest ? 'quest' : bisRoute({item: row.item, kind: row.kind ?? (drops.has(row.item) ? 'drop' : sourceKind(row.label ?? '')), label: row.label, names, factions}),
        unconfirmed: !row.have && unconfirmedRaid(row.label)}]
    })
    const zoneItems = new Map()
    for (const row of [...Object.values(current).flat().map(row => ({...row, location: 'equipped'})), ...(wantSlots ?? Object.keys(SLOT_ZH)).flatMap(g => ownedBySlot[g] ?? [])]) {
      if (row.zoneBonus && !zoneItems.has(row.item)) zoneItems.set(row.item, {item: row.item, name: row.name, have: row.location, bonus: row.zoneBonus, stats: row.stats})
    }
    return bisTable({candidates: rows, specs, limit: wantSlots ? 8 : 3, progress, zoneItems: [...zoneItems.values()], ...stamp,
      slots: Object.keys(RANK_KEY).filter(g => (!wantSlots || wantSlots.includes(g)) && !(g === 'off' && twoHand)).map(g =>
        ({group: g, slot: zh ? SLOT_ZH[g] : g, capacity: g === 'finger' || g === 'trinket' ? 2 : 1, ranked: ranked(g)}))})
  }
  if (advice) {
    const slots = []
    const twoHand = eq.items.some(row => row.slot === 16 && row.equipLoc === 'INVTYPE_2HWEAPON')
    for (const g of Object.keys(SLOT_ZH)) {
      if (wantSlots && !wantSlots.includes(g)) continue
      const upgrades = g === 'off' && twoHand ? [] : rankedOptions(advice, g, current[g] ?? [], owned, name, source, args, eligible, db, drops, fromQuest, breaksSet)
      if (upgrades.length || current[g] || ownedBySlot[g]) {
        slots.push({...(preRaid ? {group: g} : {}), slot: zh ? SLOT_ZH[g] : g, current: current[g] ?? [], ...ownedInSlot(g), upgrades})
      }
    }
    const upgradesFound = slots.reduce((sum, row) => sum + row.upgrades.length, 0)
    const spec = advice.data.spec
    const bis = preRaid ? null : bisFor(Object.entries(advice.data.slots).flatMap(([g, rows]) => (wantSlots && !wantSlots.includes(g)) || (g === 'off' && twoHand) ? []
      : rankedOptions(advice, g, current[g] ?? [], owned, name, source, {...args, perSlot: rows.length}, null, db, drops, fromQuest, breaksSet).map(row =>
        ({group: g, item: row.item, name: row.name, ranks: row.bis, source: row.source, fromQuest: row.fromQuest, ...(row.owned ? {have: row.location} : {kind: row.sourceKind, needsLevel: null}),
          label: row.lootSource?.instance ?? rows.find(([item]) => item === row.item)?.[2]}))),
    twoHand, g => !!advice.data.slots[g]?.length, [spec], () => ({}), {src: IN_GAME_GEAR, as_of: new Date(advice.eventTime * 1000).toISOString()})
    return {character: id, status: 'known', class: job, level, ...(preRaid ? {} : {upgradesFound, ...(upgradesFound ? {} : {upgradeReason:
      'The in-game ranking loaded, but it lists at most five items per slot and no obtainable one ranks above the equipped gear' +
      (args.where || args.source && args.source !== 'any' ? ' and matches the source or place filter.' : '.')})}), ...(bis ? {bis} : {}), ...extras, enchants, slots, ...(sets.length ? {sets} : {}),
      sources: {equipment: eq.source, ...inventorySources, items: {from: IN_GAME_GEAR, spec: advice.data.spec,
        as_of: new Date(advice.eventTime * 1000).toISOString(),
        note: 'Up to five ranked items per slot. Required levels and item-level gains are unverified. Check usability in game.'}}}
  }
  // Equipment is known without a gear catalog; only the upgrade comparison is missing.
  if (!gear?.items) return {character: id, status: 'known', upgradeStatus: 'unknown', upgradeReason: NO_CATALOG, ...extras,
    ...(listings ? {equipment: eqItems} : {...(sets.length ? {sets} : {}), enchants,
      slots: Object.keys(SLOT_ZH).filter(g => (!wantSlots || wantSlots.includes(g)) && (current[g] || ownedBySlot[g])).map(g =>
        ({slot: zh ? SLOT_ZH[g] : g, current: current[g] ?? [], ...ownedInSlot(g)}))}),
    sources: {equipment: eq.source, ...inventorySources}}
  // A two-hander in the main hand also fills the off hand.
  const twoHand = eq.items.some(x => x.slot === 16 &&
    (x.equipLoc ? x.equipLoc === 'INVTYPE_2HWEAPON' : gear.items[x.id]?.[6] === 'Two-Hand'))

  const maxReq = preRaid ? Math.min(level ?? 0, args.maxRequiredLevel ?? Infinity)
    : args.maxRequiredLevel ?? Math.min(60, (level || 60) + (listings ? 0 : 2))
  const where = preRaid ? '' : String(args.where || '').trim()
  const kind = args.source && args.source !== 'any' ? args.source : null
  const done = new Set(completedQuests(snapChar, liveChar, snapshot, db)?.ids)
  // Without quest data every reward is kept; with it, rewards of quests this race or class cannot take are dropped.
  const questChar = eq.source.src === 'armory' ? {race: armory.data.race, faction: armory.data.faction, ...snapChar, job, level} : snapChar
  const questOk = db?.quests ? questAllowedFor(db, questChar, liveChar) : q => !closedQuest(q) || questsSeen(liveChar).has(q)
  const inLog = new Set((liveChar?.sections?.quests?.data?.quests || []).map(q => q.questID ?? q.id).filter(Boolean))
  for (const quest of inLog) done.delete(quest)
  const worst = g => {
    const cur = current[g] || []
    const n = g === 'finger' || g === 'trinket' ? 2 : 1
    if (cur.length < n) return 0 // empty slot
    if (cur.some(x => !Number.isFinite(x.itemLevel) || x.itemLevel <= 0)) return null
    return Math.min(...cur.map(x => x.itemLevel))
  }
  const baseBySlot = Object.fromEntries(Object.keys(SLOT_ZH).map(g => [g, worst(g)]))
  const perSlot = Math.max(1, Math.min(10, Math.floor(args.perSlot || 3)))
  const ownedUpgrade = item => Number(Boolean(item.owned && item.gain > 0))
  const order = (a, b) => ownedUpgrade(b) - ownedUpgrade(a) ||
    Number(a.gain === null) - Number(b.gain === null) ||
    a._rank - b._rank || a._unsourced - b._unsourced || (b.gain ?? 0) - (a.gain ?? 0) || (b.quality ?? 0) - (a.quality ?? 0) || a.item - b.item
  // Quest follow-up and auction rankings use acquisition candidates.
  const bySlot = {}
  const auctionUpgrades = [], ranked = []
  const skipped = {level: 0, gain: 0, quest: 0, filter: 0, developer: 0}
  const index = primeGearIndex(gear)
  const entries = listings ? Object.keys(listings).filter(id => Object.hasOwn(gear.items, id)).map(id => [id, gear.items[id]])
    : wantSlots ? wantSlots.flatMap(g => index.bySlot.get(g) || []) : index.entries
  for (const [itemId, raw, g = GEAR_SLOT[raw[6]]] of entries) {
    const fact = db?.foreverItems?.[itemId]
    const lootSource = drops.get(Number(itemId))
    const r = gearRow(raw, fact)
    const k = lootSource ? 'drop' : sourceKind(r[7] || '')
    const origin = lootSource?.instance ?? r[7]
    if (!g || (listings && wantSlots && !wantSlots.includes(g))) continue
    if (!usable(r, job)) continue
    if (r[3] > maxReq) { skipped.level++; continue }
    const item = Number(itemId), ownedItem = owned.get(item)
    if (ownedItem && r[3] > (level ?? 0)) continue
    if (g === 'off' && twoHand) continue
    if ((current[g] || []).some(x => x.item === item)) continue
    if (!ownedItem && (index.developer.has(item) || developerNamed(db, item))) { skipped.developer++; continue }
    const base = baseBySlot[g]
    const itemLevel = ownedItem?.itemLevel ?? r[2]
    const gain = base === null || !Number.isFinite(itemLevel) ? null : itemLevel - base
    if (preRaid && (ownedItem || !(gain > 0) || !(level > 0) || !Number.isFinite(r[3]))) continue
    const logged = ownedItem ? null : fromQuest(item, r[8])
    const marks = () => {
      const breaks = breaksSet(g, item, ownedItem)
      return {...(logged ? {fromQuest: logged} : {}), ...(breaks ? {breaksSet: breaks} : {})}
    }
    let quest = null
    if (!ownedItem) {
      if (where && !origin?.includes(where) && (zh || !source(itemId, r[7])?.toLowerCase().includes(where.toLowerCase()))) { skipped.filter++; continue }
      if (kind && k !== kind && !(logged && kind === 'quest')) { skipped.filter++; continue }
      // The catalog can index a shared reward under the other faction's quest.
      if (blockedInstance(origin)) continue
      quest = logged ? logged.quest : lootSource || (fact?.sourceKind && fact.sourceKind !== 'quest') ? null
        : rewardQuests?.get(item)?.find(q => questOk(q) && !done.has(q)) ?? (r[8] || null)
      if (blockedQuest(quest, db?.quests?.[quest]?.n)) continue
      if (quest && !logged && (!questOk(quest) || (done.has(quest) && !args.includeDoneQuests))) { skipped.quest++; continue }
      if (likelyLevel(r, db?.quests?.[quest]) > maxReq) { skipped.level++; continue }
    }
    // Keep every measurable candidate until the auction join. The ordinary
    // spec shortlist and value view each have their own unrelated display caps.
    if (preRaid) {
      const fit = preRaidFit(r, job, level, zh)
      if (!fit) continue
      const route = eligible(item, origin, quest)
      if (!route) continue
      const candidates = bySlot[g] ??= []
      candidates.push({item, itemLevel, gain, ...(lootSource ? {lootSource} : {}), ...(fact ? {clientSource: fact.source} : {}), ...fit, name: name(item), source: source(itemId, r[7]), route,
        sourceKind: route === 'market' ? k : route, ...(quest ? {quest} : {}), ...marks()})
      continue
    }
    if (listings) {
      if (gain > 0) {
        const p = listings[itemId]
        auctionUpgrades.push({item, ...classicOrigin, ...(fact ? {clientSource: fact.source} : {}), name: name(item), slot: r[6], itemLevelGain: gain,
          priceCopper: p.copper, gainPerGold: gain * 10000 / p.copper, seenAt: p.seen ?? p.day ?? null,
          priceSource: p.source, ...marks()})
      }
      continue
    }
    const bis = bisRank(gear, job, g, item)
    if (gain !== null && gain <= 0 && !bis) { skipped.gain++; continue }
    const rankedRow = {item, name: ownedItem?.name ?? name(item), source: ownedItem ? null : source(itemId, r[7]), label: origin, kind: k,
      have: ownedItem?.location ?? null, diff: base ? gain : null, quest, fromQuest: logged, needsLevel: r[3] > (level || 0) ? r[3] : null}
    if (bis) ranked.push({...rankedRow, group: g, ranks: bis})
    // One-hand weapons are filed under the main hand, but the ranking can place them in the off hand.
    if (g === 'main' && r[6] === 'One-Hand' && !twoHand && !(current.off ?? []).some(x => x.item === item)) {
      const ranks = bisRank(gear, job, 'off', item)
      if (ranks) ranked.push({...rankedRow, group: 'off', ranks, diff: baseBySlot.off ? itemLevel - baseBySlot.off : null})
    }
    const bestRank = bis ? Math.min(...Object.values(bis)) : 99
    const candidates = bySlot[g] ??= []
    // A BiS rank is evidence in itself, so a missing source only decides within one rank.
    const score = {item, gain, _rank: bestRank, _unsourced: Number(!ownedItem && !quest && k === 'unknown'), quality: r[1], ...(ownedItem ? {owned: true} : {})}
    if (candidates.length === perSlot && order(score, candidates.at(-1)) >= 0) continue
    candidates.push({...info(item, ownedItem?.name, Boolean(ownedItem)), ...classicOrigin, itemLevel, slot: r[6], ...score, bis,
      ...(ownedItem ? {...itemAttributes(ownedItem), location: ownedItem.location, src: ownedItem.src, as_of: ownedItem.as_of,
        sourceKind: 'owned'} : {sourceKind: k}),
      ...(base === null ? {current_unknown: true} : {}),
      ...(quest ? {quest, questState: done.has(quest) ? 'done' : inLog.has(quest) ? 'in_log' : null} : {}),
      ...marks(), ...(r[3] > (level || 0) ? {needsLevel: r[3]} : {})})
    candidates.sort(order)
    if (candidates.length > perSlot) candidates.pop()
  }
  if (listings) return {character: id, status: 'known', equipment: eqItems, ...extras, sources: {equipment: eq.source}, upgrades: auctionUpgrades
    .sort((a, b) => b.gainPerGold - a.gainPerGold || a.priceCopper - b.priceCopper || a.item - b.item)
    .slice(0, Math.max(1, Math.min(10, args.limit || 5)))}
  const slots = []
  for (const g of Object.keys(SLOT_ZH)) {
    if (wantSlots && !wantSlots.includes(g)) continue
    const list = bySlot[g] || []
    if (!list.length && !current[g]?.length && !ownedBySlot[g]?.length) continue
    slots.push({...(preRaid ? {group: g} : {}), slot: zh ? SLOT_ZH[g] : g, current: current[g] || [], ...ownedInSlot(g), upgrades: preRaid ? list : list.map(({_rank, _unsourced, ...x}) => x)})
  }

  // Chain progress and pickup place for the quest rewards shown.
  const chains = {}
  const loadChains = quests => {
    if (preRaid || !db?.quests) return chains
    for (const q of new Set(quests.filter(Boolean))) {
      if (Object.keys(chains).length >= MAX_CHAINS) break
      if (chains[q]) continue
      const c = questChain(db, snapshot, live, {id, quest: String(q), lang: args.lang}, now, defaultId)
      if (!c?.steps) continue
      const nx = c.next?.[0]
      chains[q] = {...classicOrigin, name: c.target?.name, done: c.doneCount, steps: c.stepCount,
        next: nx ? {quest: nx.quest, name: nx.name, state: nx.state, pickUpFrom: nx.pickUpFrom, turnInTo: nx.turnInTo} : null}
    }
    return chains
  }
  // The table's quests come first: it is the part every reader sees.
  const rankSlots = gear.rank?.[String(job).toLowerCase()]
  const active = activeSpecs(liveChar, job).filter(spec => rankSlots?.[spec])
  const bis = rankSlots && !preRaid && rewardQuests === null ? bisFor(ranked, twoHand,
    g => (active.length ? active : Object.keys(rankSlots)).some(spec => RANK_KEY[g].some(key => rankSlots[spec][key]?.length)),
    active.length ? active : null, loadChains, {version: gear.version, src: 'DungeonsForeverGear', as_of: gear.as_of ?? null}) : null
  loadChains(slots.flatMap(s => s.upgrades.map(u => u.quest)))
  for (const s of slots) for (const u of s.upgrades) addZoneBonus(u)
  for (const s of slots) for (const u of s.upgrades) if (chains[u.quest]) u.chain = chains[u.quest]

  const upgradesFound = slots.reduce((sum, row) => sum + row.upgrades.length, 0)
  return {
    character: id, class: job, level, maxRequiredLevel: maxReq,
    ...(preRaid ? {} : {upgradesFound, ...(upgradesFound ? {} : {upgradeReason: noUpgrades(skipped)})}), ...(eq.source.src === 'armory' ? {status: 'known'} : {}),
    ...(where ? {where} : {}), ...(kind ? {source: kind} : {}),
    ...(bis ? {bis} : {}), ...extras, enchants, slots, ...(sets.length ? {sets} : {}),
    sources: {
      equipment: eq.source,
      ...inventorySources,
      items: {from: 'DungeonsForeverGear addon data', version: gear.version,
        note: 'Gain compares item levels. Stats are available when captured from an owned item link. Check uncaptured stats and equip effects in game.'},
      completed: {from: 'Questie completed-quest history', note: 'Quests turned in since the last /reload still show as not done.'},
    },
  }
}

// Says whether the faction house full scan this view needs has arrived, so an empty answer names the next step.
function factionScanNote(c, snapshot, char, now, {at} = scanState(c, snapshot, char, now)) {
  if (!(at > 0)) return {factionFullScan: null, step: 'No full scan of the faction auction house has reached ForeverLink. Use a faction auction house (not the neutral one) and keep the helper running so it uploads. ' + scanStepFor(c)}
  return {factionFullScan: new Date(at * 1000).toISOString(), ...(now - at > 86400 ? {step: 'The newest faction full scan is over 24 hours old. Run a new full scan at a faction auction house and close the window.' + steps('auction_scan:faction')} : {})}
}

export function upgradePerGold(gear, db, snapshot, live, args = {}, now = Date.now() / 1000, defaultId = null) {
  const id = args.id || snapshot?.characters?.find(c => c.context)?.id || defaultId
  const char = snapshot?.characters?.find(c => c.id === id)
  const c = live?.characters?.[id]
  const facts = vendorFacts(c, char, snapshot)
  // A current auction listing proves the item is not soulbound, so catalogued gear needs no bind fact; DungeonsForeverProf
  // only knows bind types for profession items. Skip only items known to bind on pickup.
  const wanted = Object.keys(gear?.items || {}).filter(item => canTrade(facts[item]) !== false)
  const {listings} = factionListings(c, snapshot, char, now, wanted)
  // Without a recent ForeverLink full scan, use recent addon prices. They carry no
  // quantity and may not name the house, so each row says where its price came from.
  const fallback = Object.keys(listings).length ? null : Object.fromEntries(Object.entries(
    priceBook(c, snapshot, char, now, 'faction', wanted)).filter(([item, p]) => canTrade(facts[item]) !== false &&
    p.kind === 'lowest' && p.copper > 0 && (p.source === 'Auctionator SavedVariables' || p.source?.endsWith(' (addon read)')) && p.ageDays != null && p.ageDays <= 1 &&
    (p.house === 'faction' || p.house === 'house-unknown')))
  if (fallback && Object.keys(fallback).length) {
    const out = gearUpgrades(gear, db, snapshot, live, {...args, id}, now, id, null, fallback)
    const provider = Object.values(fallback).every(p => p.source.startsWith('Auctionator')) ? 'Auctionator' : 'addon'
    const note = {priceNote: `No ForeverLink full scan of the faction auction house in the last 24 hours, so these prices are ${provider} lowest prices from the last day. They have no listing quantity and may not say which auction house. Check the listing before buying.`,
      ...factionScanNote(c, snapshot, char, now)}
    if (out.upgrades?.length) return {...out, ...note}
  }
  if (!Object.keys(listings).length) {
    const eq = equipmentLoadout(gear, db, snapshot, char, c, args.lang), scan = scanState(c, snapshot, char, now)
    return {character: id, status: 'unknown',
      reason: scan.code === 'arrived' ? 'No bind-on-equip items with a lowest faction listing and quantity observed in the last 24 hours.' : scan.text + scanMarks(c),
      ...factionScanNote(c, snapshot, char, now),
      ...(eq ? {equipment: eq.items, sources: {equipment: eq.source}} : {})}
  }
  const out = gearUpgrades(gear, db, snapshot, live, {...args, id}, now, id, null, listings)
  if (out.upgrades && !out.upgrades.length) return {...out, reason: 'No observed listings with a positive, measurable item-level gain.'}
  return out
}
