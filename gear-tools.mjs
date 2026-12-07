import {gearSource} from './name-catalog.mjs'
import {blockedInstance, blockedQuest, classicOrigin, unavailableInstance} from './forever-content.mjs'
// gear_upgrades: compares the character's equipped items with DungeonsForeverGear's item list
// (item level, slot, source, BiS rank) and links quest rewards to quest_chain progress.
import { questChain, questAllowedFor } from './quest-tools.mjs'
import { englishItem, priceBook, vendorFacts } from './live-tools.mjs'

export const gearTools = [{
  name: 'gear_upgrades',
  title: 'Gear upgrades',
  description: 'Use when the player asks which items would upgrade their gear, what a zone, dungeon or quest line offers for them, or which equipped slot is weakest. Compares equipped items by item level and DungeonsForeverGear BiS rank (no stats), filtered to what this class can use. Quest rewards come with chain progress and where to pick up the next step.',
  inputSchema: {type: 'object', properties: {
    id: {type: 'string', description: 'Character id from summary. Omit for the character currently or last played.'},
    where: {type: 'string', description: 'Zone, dungeon or boss name in Chinese as the game shows it (for example 海加尔山, 黑石塔下层). Part is fine.'},
    source: {type: 'string', enum: ['any', 'quest', 'drop', 'vendor', 'crafted', 'world'], description: 'Where the item comes from. Default any.'},
    slot: {type: 'string', description: 'Only this slot: head, neck, shoulder, back, chest, wrist, hands, waist, legs, feet, finger, trinket, weapon, ranged.'},
    maxRequiredLevel: {type: 'integer', description: 'Highest required level to include. Default the character level + 2, at most 60.'},
    perSlot: {type: 'integer', description: 'Candidates per slot, default 3.'},
    includeDoneQuests: {type: 'boolean', description: 'Also list rewards of quests already turned in. Default false.'},
    lang: {type: 'string', enum: ['zh', 'en'], description: 'Name language. Defaults to English. Pass zh for available Chinese names.'},
  }, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
}, {
  name: 'upgrade_per_gold', title: 'Auction upgrades per gold',
  description: 'Rank usable bind-on-equip upgrades by item-level gain per gold from the latest observed faction auction listings. Listing prices can change.',
  inputSchema: {type: 'object', properties: {
    id: {type: 'string', description: 'Character ID from summary. Omit for the owner.'},
    lang: {type: 'string', enum: ['zh', 'en']},
    limit: {type: 'integer', minimum: 1, maximum: 10},
  }, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
}]
export const gearToolNames = new Set(gearTools.map(t => t.name))

// Inventory slot ids -> group compared together.
const INV = {1: 'head', 2: 'neck', 3: 'shoulder', 5: 'chest', 6: 'waist', 7: 'legs', 8: 'feet', 9: 'wrist', 10: 'hands',
  11: 'finger', 12: 'finger', 13: 'trinket', 14: 'trinket', 15: 'back', 16: 'main', 17: 'off', 18: 'ranged'}
const GEAR_SLOT = {Head: 'head', Neck: 'neck', Shoulder: 'shoulder', Chest: 'chest', Waist: 'waist', Legs: 'legs', Feet: 'feet',
  Wrist: 'wrist', Hands: 'hands', Finger: 'finger', Trinket: 'trinket', Back: 'back', 'Two-Hand': 'main', 'Main Hand': 'main',
  'One-Hand': 'main', 'Off Hand': 'off', 'Held In Off-hand': 'off', Shield: 'off', Ranged: 'ranged', Thrown: 'ranged', Relic: 'ranged'}
const SLOT_ZH = {head: '头部', neck: '项链', shoulder: '肩部', chest: '胸部', waist: '腰部', legs: '腿部', feet: '脚', wrist: '手腕',
  hands: '手', finger: '戒指', trinket: '饰品', back: '披风', main: '主手/双手', off: '副手', ranged: '远程'}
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
const CLASS_ID = {WARRIOR: 1, PALADIN: 2, HUNTER: 3, ROGUE: 4, PRIEST: 5, SHAMAN: 7, MAGE: 8, WARLOCK: 9, DRUID: 11}
const RANK_KEY = {head: ['head'], neck: ['neck'], shoulder: ['shoulder'], back: ['back'], chest: ['chest'], wrist: ['wrist'],
  hands: ['hands'], waist: ['waist'], legs: ['legs'], feet: ['feet'], finger: ['finger', 'finger2'], trinket: ['trinket', 'trinket2'],
  main: ['main'], off: ['off'], ranged: ['ranged']}
const SLOT_ARG = {weapon: ['main', 'off'], ring: ['finger'], cloak: ['back']}

function sourceKind(src) {
  if (src.startsWith('任务奖励')) return 'quest'
  if (src.startsWith('商人')) return 'vendor'
  if (src.includes('专业制作')) return 'crafted'
  if (src.startsWith('世界掉落')) return 'world'
  return src ? 'drop' : 'unknown'
}

function usable(row, job) {
  const can = CAN[job]
  if (!can) return false
  const [, , , , cls, sub, , , , mask] = row
  if (mask && CLASS_ID[job] && Math.floor(mask / 2 ** (CLASS_ID[job] - 1)) % 2 !== 1) return false
  return cls === 4 ? can.a.includes(sub) : can.w.includes(sub)
}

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
  const index = {entries, bySlot}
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

// Equipped items: live ForeverLink equip section when newer than the BagBrother snapshot.
function equipped(snapChar, liveChar, snapshot) {
  const sec = liveChar?.sections?.equip
  const savedKey = snapChar?.id ? snapChar.id.split('-')[0] + '-BagBrother' : null
  const savedAt = Date.parse(snapshot?.savedUTC?.[savedKey]) / 1000 || 0
  if (sec?.data?.items && (sec.eventTime || 0) >= savedAt) {
    return {items: sec.data.items.map(([slot, id, itemLevel]) => ({slot, id, itemLevel})), from: 'ForeverLink live equipment',
      at: sec.eventTime ? new Date(sec.eventTime * 1000).toISOString() : null}
  }
  if (snapChar?.equipment) return {items: snapChar.equipment, from: 'BagBrother saved equipment', at: snapshot?.savedUTC?.[savedKey] ?? null,
    note: 'Saved at /reload, logout or exit; items swapped since then are not shown.'}
  return null
}

export function gearUpgrades(gear, db, snapshot, live, args = {}, now = Date.now() / 1000, defaultId = null, rewardQuests = null, listings = null) {
  const excluded = blockedInstance(args.where)
  if (excluded) return unavailableInstance(excluded)
  if (!gear?.items) return {status: 'unknown', reason: 'Gear data is unavailable. The companion reads it from DungeonsForeverGear when installed.'}
  const id = args.id || defaultId
  const snapChar = snapshot?.characters?.find(x => x.id === id) || null
  const liveChar = live?.characters?.[id] || null
  const p = liveChar?.sections?.player?.data
  const job = p?.class ?? snapChar?.job ?? null
  const level = p?.level ?? snapChar?.level ?? null
  const zh = args.lang !== 'en'
  const eq = equipped(snapChar, liveChar, snapshot)
  if (!eq) return {character: id, status: 'unknown', reason: 'No equipment recorded for this character yet. /reload once so BagBrother or ForeverLink saves it.'}

  const name = itemId => {
    const fallback = gear.items[itemId]?.[0]
    if (zh) return fallback || db?.items?.[itemId]?.zn || db?.items?.[itemId]?.n || null
    return englishItem(db, itemId, snapshot?.auctionItems?.itemNames?.[itemId], snapChar?.savedRecipes?.itemNames?.[itemId],
      db?.items?.[itemId]?.n, fallback, snapshot?.auctionItems?.itemNamesZh?.[itemId]) || null
  }
  const source = (itemId, fallback) => zh ? fallback : gearSource(db, itemId, fallback)
  const info = itemId => {
    const r = gear.items[itemId]
    if (!r) return {item: itemId, name: name(itemId), itemLevel: null}
    return {item: itemId, name: name(itemId), itemLevel: r[2], quality: r[1], requiredLevel: r[3],
      ...(r[4] === 4 && r[5] && !NO_ARMOR_TYPE.has(r[6]) ? {armor: (zh ? ARMOR_ZH : ARMOR_EN)[r[5]]} : {}), source: source(itemId, r[7]) || null, ...(zh ? {} : {src: 'DungeonsForeverGear'})}
  }

  // Current items per slot group.
  const current = {}
  for (const {slot, id: itemId, itemLevel} of eq.items) {
    const g = INV[slot]
    if (!g) continue
    const item = info(itemId)
    if (Number.isFinite(itemLevel) && itemLevel > 0) item.itemLevel = itemLevel
    ;(current[g] ||= []).push({...item, bis: bisRank(gear, job, g, itemId)})
  }
  // A two-hander in the main hand also fills the off hand.
  const twoHand = (current.main || []).some(x => gear.items[x.item]?.[6] === 'Two-Hand')

  const wantSlots = args.slot ? (SLOT_ARG[args.slot] || [args.slot]) : null
  const maxReq = args.maxRequiredLevel ?? Math.min(60, (level || 60) + (listings ? 0 : 2))
  const where = String(args.where || '').trim()
  const kind = args.source && args.source !== 'any' ? args.source : null
  const done = new Set(snapChar?.questieCompleted || [])
  // Without quest data every reward is kept; with it, rewards of quests this race or class cannot take are dropped.
  const questOk = db?.quests ? questAllowedFor(db, snapChar, liveChar) : () => true
  const inLog = new Set((liveChar?.sections?.quests?.data?.quests || []).map(q => q.questID ?? q.id).filter(Boolean))
  const worst = g => {
    const cur = current[g] || []
    const n = g === 'finger' || g === 'trinket' ? 2 : 1
    if (cur.length < n) return 0 // empty slot
    if (cur.some(x => !Number.isFinite(x.itemLevel) || x.itemLevel <= 0)) return null
    return Math.min(...cur.map(x => x.itemLevel))
  }
  const baseBySlot = Object.fromEntries(Object.keys(SLOT_ZH).map(g => [g, worst(g)]))
  const perSlot = Math.max(1, Math.min(10, Math.floor(args.perSlot || 3)))
  const order = (a, b) => Number(a.gain === null) - Number(b.gain === null) ||
    a._rank - b._rank || (b.gain ?? 0) - (a.gain ?? 0) || b.quality - a.quality

  const bySlot = {}
  const auctionUpgrades = []
  const index = listings ? null : primeGearIndex(gear)
  const entries = listings ? Object.keys(listings).filter(id => Object.hasOwn(gear.items, id)).map(id => [id, gear.items[id]])
    : wantSlots ? wantSlots.flatMap(g => index.bySlot.get(g) || []) : index.entries
  for (const [itemId, r, g = GEAR_SLOT[r[6]], k = sourceKind(r[7] || '')] of entries) {
    if (!g || (listings && wantSlots && !wantSlots.includes(g))) continue
    if (r[3] > maxReq || !usable(r, job)) continue
    if (where && !r[7]?.includes(where) && (zh || !source(itemId, r[7])?.toLowerCase().includes(where.toLowerCase()))) continue
    if (kind && k !== kind) continue
    if (g === 'off' && twoHand) continue
    if ((current[g] || []).some(x => x.item === Number(itemId))) continue
    // The catalog can index a shared reward under the other faction's quest.
    if (blockedInstance(r[7])) continue
    const quest = rewardQuests?.get(Number(itemId))?.find(q => questOk(q) && !done.has(q)) ?? (r[8] || null)
    if (blockedQuest(quest, db?.quests?.[quest]?.n)) continue
    if (quest && (!questOk(quest) || (done.has(quest) && !args.includeDoneQuests))) continue
    const base = baseBySlot[g]
    const gain = base === null || !Number.isFinite(r[2]) ? null : r[2] - base
    if (listings) {
      if (gain > 0) {
        const p = listings[itemId]
        auctionUpgrades.push({item: Number(itemId), name: name(itemId), slot: r[6], itemLevelGain: gain,
          priceCopper: p.copper, gainPerGold: gain * 10000 / p.copper, seenAt: p.seen})
      }
      continue
    }
    const bis = bisRank(gear, job, g, Number(itemId))
    if (gain !== null && gain <= 0 && !bis) continue
    const bestRank = bis ? Math.min(...Object.values(bis)) : 99
    const candidates = bySlot[g] ??= []
    const score = {gain, _rank: bestRank, quality: r[1]}
    if (candidates.length === perSlot && order(score, candidates.at(-1)) >= 0) continue
    candidates.push({...info(Number(itemId)), ...classicOrigin, slot: r[6], ...score, bis, sourceKind: k,
      ...(base === null ? {current_unknown: true} : {}),
      ...(quest ? {quest, questState: done.has(quest) ? 'done' : inLog.has(quest) ? 'in_log' : null} : {}),
      ...(r[3] > (level || 0) ? {needsLevel: r[3]} : {})})
    candidates.sort(order)
    if (candidates.length > perSlot) candidates.pop()
  }
  if (listings) return {character: id, status: 'known', upgrades: auctionUpgrades
    .sort((a, b) => b.gainPerGold - a.gainPerGold || a.priceCopper - b.priceCopper || a.item - b.item)
    .slice(0, Math.max(1, Math.min(10, args.limit || 5)))}
  const slots = []
  for (const g of Object.keys(SLOT_ZH)) {
    if (wantSlots && !wantSlots.includes(g)) continue
    const list = bySlot[g] || []
    if (!list.length && !(current[g] || []).length) continue
    slots.push({slot: zh ? SLOT_ZH[g] : g, current: current[g] || [], upgrades: list.map(({_rank, ...x}) => x)})
  }

  // Chain progress and pickup place for the quest rewards shown (at most 20 chains).
  const chains = {}
  if (db?.quests) {
    const quests = [...new Set(slots.flatMap(s => s.upgrades.map(u => u.quest)).filter(Boolean))].slice(0, 20)
    for (const q of quests) {
      const c = questChain(db, snapshot, live, {id, quest: String(q), lang: args.lang}, now, defaultId)
      if (!c?.steps) continue
      const nx = c.next?.[0]
      chains[q] = {name: c.target?.name, done: c.doneCount, steps: c.stepCount,
        next: nx ? {quest: nx.quest, name: nx.name, state: nx.state, pickUpFrom: nx.pickUpFrom, turnInTo: nx.turnInTo} : null}
    }
  }
  for (const s of slots) for (const u of s.upgrades) if (chains[u.quest]) u.chain = chains[u.quest]

  return {
    character: id, class: job, level, maxRequiredLevel: maxReq,
    ...(where ? {where} : {}), ...(kind ? {source: kind} : {}),
    slots,
    sources: {
      equipment: {from: eq.from, at: eq.at, ...(eq.note ? {note: eq.note} : {})},
      items: {from: 'DungeonsForeverGear addon data', version: gear.version,
        note: 'Item level, slot, armor type, source and BiS rank only, no stats: gain is item level above the weaker equipped item in that slot. Check the tooltip for the stats your spec needs before choosing.'},
      completed: {from: 'Questie completed-quest history', note: 'Quests turned in since the last /reload still show as not done.'},
    },
  }
}

export function upgradePerGold(gear, db, snapshot, live, args = {}, now = Date.now() / 1000, defaultId = null) {
  const id = args.id || snapshot?.characters?.find(c => c.context)?.id || defaultId
  const char = snapshot?.characters?.find(c => c.id === id)
  const c = live?.characters?.[id]
  const facts = vendorFacts(c, char, snapshot)
  const wanted = Object.keys(facts).filter(item => facts[item].bind === 2)
  const listings = Object.fromEntries(Object.entries(priceBook(c, snapshot, char, now, 'faction', wanted)).filter(([item, p]) =>
    facts[item]?.bind === 2 && p.house === 'faction' && p.kind === 'lowest' && p.unitsAtLowest > 0 &&
    p.ageSeconds != null && p.ageSeconds <= 86400))
  if (!Object.keys(listings).length) return {character: id, status: 'unknown',
    reason: 'No bind-on-equip items with a lowest faction listing and quantity observed in the last 24 hours.'}
  const out = gearUpgrades(gear, db, snapshot, live, {...args, id}, now, id, null, listings)
  if (out.upgrades && !out.upgrades.length) return {...out, reason: 'No observed listings with a positive, measurable item-level gain.'}
  return out
}
