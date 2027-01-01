// The live wire format comes from companion/live.py, including records produced by the addon.
// Project at the Worker boundary before writing state, market observations, or activity history.
import {restoreRecipeColors} from './recipe-colors.mjs'
import {cooldownSkillLine} from './feasibility.mjs'
import {mergeBank} from './bank.mjs'
import {readLayout} from './bag-layout.mjs'
import {gearListingsData, gearReadingData} from './gear-listings.mjs'
import {guildBankData, mergeGuildBank} from './guild-bank.mjs'
import {readClaim} from './namesakes.mjs'
import {historySections, unpackHistory} from './history-schema.mjs'

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const number = value => Number.isFinite(value) ? value : undefined
const text = value => typeof value === 'string' && !/^Player-\d+-[0-9a-f]+$/i.test(value) ? value : undefined
const boolean = value => typeof value === 'boolean' ? value : undefined
export const playerName = value => text(value) && value.length <= 128 && !/[\p{Cc}\p{Cf}|]/u.test(value) &&
  Array.from(value.trim()).length <= 64 ? value.trim() || undefined : undefined
const oneOf = (...values) => value => values.includes(value) ? value : undefined
const nullable = project => value => value === null ? null : project(value)
const list = project => value => Array.isArray(value) ? value.map(project).filter(row => row !== undefined) : undefined
const tuple = (required, ...fields) => value => {
  if (!Array.isArray(value) || value.length < required) return undefined
  const output = value.slice(0, fields.length).map((field, i) => fields[i](field))
  if (output.slice(0, required).includes(undefined)) return undefined
  while (output.length && output.at(-1) === undefined) output.pop()
  return output
}
const shape = fields => value => {
  if (!record(value)) return undefined
  const output = {}
  for (const [key, project] of Object.entries(fields)) {
    if (!Object.hasOwn(value, key)) continue
    const projected = project(value[key])
    if (projected !== undefined) output[key] = projected
  }
  return output
}
const dictionary = (validKey, project) => value => {
  if (!record(value)) return undefined
  const entries = []
  for (const [key, entry] of Object.entries(value)) {
    if (!validKey(key)) continue
    const projected = project(entry, key)
    if (projected !== undefined) entries.push([key, projected])
  }
  return Object.fromEntries(entries)
}

const characterId = value => typeof value === 'string' && /^[\w-]{1,64}$/.test(value) ? value : undefined
const itemKey = key => /^\d{1,16}$/.test(key)
const eventKey = value => typeof value === 'string' && /^[\w:.-]{1,96}$/.test(value) ? value : undefined
const house = oneOf('faction', 'neutral')
const source = oneOf('general.log', 'general.log:console', 'combatlog', 'savedvariables')
const positiveNumber = value => Number.isFinite(value) && value > 0 ? value : undefined
const itemStats = dictionary(key => /^[a-z][a-z0-9_]{0,39}$/.test(key),
  value => Number.isFinite(value) && value !== 0 && Math.abs(value) < 1e6 ? value : undefined)
const stats = value => {
  const entries = Object.entries(itemStats(value) ?? {}).slice(0, 40)
  return entries.length ? Object.fromEntries(entries) : undefined
}
const itemDetail = {suffixID: number, suffixName: text, name: text, displayName: text, equipLoc: text,
  setID: positiveNumber, setName: text, subclass: number, itemLevel: positiveNumber, stats}
// The game's item quality, 0 poor to 8.
const itemQuality = value => Number.isInteger(value) && value >= 0 && value <= 8 ? value : undefined
const equipDetail = shape({...itemDetail, quality: itemQuality, cur: number, max: number, enchant: number, enchantUnknown: boolean, enchantText: text})
const inventoryGear = list(tuple(3, positiveNumber, positiveNumber, shape(itemDetail)))
const equipment = shape({items: list(tuple(2, number, number, equipDetail))})
const stack = tuple(2, number, number)
const bagItemNames = dictionary(key => /^[1-9]\d{0,15}$/.test(key),
  value => text(value) && value.length <= 200 && Array.from(value).length <= 100 ? value : undefined)
// {container, size, used, bag item or 0, bag family or -1}. One bad row makes every total wrong.
const containerRow = row => Array.isArray(row) && row.length === 5 && row.every(Number.isSafeInteger) &&
  row[1] > 0 && row[1] < 1000 && row[2] >= 0 && row[2] <= row[1] && row[3] >= 0 && row[4] >= -1
const containerSlots = value => Array.isArray(value) && value.length && value.length <= 20 && value.every(containerRow) &&
  new Set(value.map(([id]) => id)).size === value.length ? value.map(row => [...row]) : undefined
const attackPower = shape({base: number, pos: number, neg: number})
const spell = shape({id: number, name: text, rank: number})
const macroSpell = shape({id: number, rank: number})
const talent = shape({name: text, spell: number, tree: text, tier: number, col: number, rank: number, max: number})
const petFields = {
  name: text, family: text, level: number, healthMax: number, happiness: number, damagePercent: number, loyaltyRate: number,
  loyalty: value => number(value) ?? text(value), trainingPoints: number, trainingPointsTotal: number, talentPoints: number,
  abilities: list(shape({spell: number, name: text, rank: number, passive: boolean})),
  actionBar: list(shape({slot: number, name: text, spell: number, rank: number, command: text,
    autocastAllowed: boolean, autocastEnabled: boolean})),
  talents: shape({source: oneOf('GetTalentInfo', 'C_Traits'), unspent: number, talents: list(talent),
    status: oneOf('unavailable'), reason: oneOf('no pet talent API')}),
}
const repair = shape({copper: number, missing: number})
const prices = shape({source: oneOf('Auctionator', 'Compatible API'), market: oneOf('faction', 'neutral', 'saved'), prices: list(shape({
  id: number, name: text, min: number, ageDays: number, vendor: number, bind: number, otherHouse: boolean,
}))})
const scanDepth = list(stack)
const scan = shape({at: number, market: house,
  items: list(tuple(5, number, number, number, number, number, scanDepth)),
  ref: list(tuple(3, number, number, number)),
  // Older full scans stored entries under numeric item IDs.
  prices: dictionary(itemKey, tuple(2, nullable(number), nullable(number), number, number, scanDepth)),
})
const objective = shape({objectiveText: text, type: oneOf('monster', 'item', 'object', 'event', 'log', 'spell', 'player',
  'money', 'progressbar', 'reputation'), done: boolean, have: number, need: number})
const positive = value => Number.isSafeInteger(value) && value > 0 ? value : undefined
const whole = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined
// One inbox letter: stock only. A sender name survives only for the account's own characters.
const mailLetter = shape({kind: oneOf('auction_expired', 'auction_cancelled', 'auction_sold', 'auction_outbid', 'auction_won',
  'own_character', 'player', 'system'), days: value => number(value) >= 0 ? value : undefined, money: positive, cod: positive,
  returned: boolean, from: value => typeof value === 'string' && value.length > 0 && value.length <= 64 ? text(value) : undefined,
  items: list(tuple(2, positive, positive))})
const mailRow = value => {
  const row = mailLetter(value)
  if (!row?.kind) return undefined
  if (row.kind !== 'own_character') delete row.from
  return row
}
const bindingKey = value => typeof value === 'string' && /^[\x21-\x7e]{1,40}$/.test(value) ? value : undefined
const bindingCommand = value => typeof value === 'string' && /^[^\p{Cc}\p{Cf}|]{1,80}$/u.test(value) ? value : undefined
const actionSlot = shape({slot: number, type: oneOf('spell', 'item', 'macro'), id: number, name: text})
const achievementEncoder = new TextEncoder()
const achievementText = value => text(value) !== undefined && achievementEncoder.encode(value).byteLength <= 512 ? value : undefined
const achievementQuantity = value => Number.isFinite(value) && Math.abs(value) < 2 ** 53 ? value : undefined
const achievementCriterion = shape({name: achievementText, have: achievementQuantity, need: achievementQuantity})
const openAchievement = shape({id: positive, name: achievementText, category: achievementText,
  done: whole, total: whole, criteriaTruncated: boolean})
const achievementTotals = shape({completed: number, total: number, points: number, openTruncated: boolean})

function achievements(value) {
  const result = achievementTotals(value)
  if (!result || !Array.isArray(value.open)) return result
  // Match the addon budget, including room for the wrapper and truncation flag.
  let remaining = 144 * 1024 - 256
  result.open = []
  for (const source of value.open) {
    const row = openAchievement(source)
    if (!row?.id) continue
    if (result.open.length === 256) {
      result.openTruncated = true
      break
    }
    if (Array.isArray(source.criteria)) {
      row.criteria = source.criteria.slice(0, 64).map(achievementCriterion).filter(entry => entry && Object.keys(entry).length)
      if (source.criteria.length > 64) row.criteriaTruncated = true
    }
    const size = achievementEncoder.encode(JSON.stringify(row)).byteLength + 1
    if (size > remaining) {
      result.openTruncated = true
      break
    }
    result.open.push(row)
    remaining -= size
  }
  return result
}

// Only the active build's shortlist is a live observation. Never accept a catalog
// or arbitrary DFG fields as part of the compatibility carrier.
const gearSpecs = {
  HUNTER: ['bm', 'mm', 'surv'], WARRIOR: ['arms', 'fury', 'prot'], MAGE: ['arcane', 'fire', 'frost'],
  ROGUE: ['assa', 'combat', 'sub'], PRIEST: ['disc', 'holy', 'shadow'], PALADIN: ['holy', 'prot', 'ret'],
  SHAMAN: ['ele', 'enh', 'resto'], WARLOCK: ['affli', 'demo', 'destro'], DRUID: ['balance', 'cat', 'resto', 'bear'],
}
const gearEncoder = new TextEncoder()
const gearSlots = ['head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist',
  'legs', 'feet', 'finger', 'trinket', 'main', 'off', 'ranged']
function gearAdvice(value) {
  if (!record(value) || !record(value.slots) || typeof value.class !== 'string' ||
      !Object.hasOwn(gearSpecs, value.class) || !gearSpecs[value.class].includes(value.spec)) return {}
  const slots = {}
  for (const slot of gearSlots) {
    const rows = value.slots[slot]
    if (!Array.isArray(rows) || rows.length > 5) continue
    const items = new Map()
    for (const row of rows) {
      if (!Array.isArray(row)) continue
      const [id, rank, label] = row
      if (!positive(id) || id > 2147483647 || !positive(rank) || rank > 100 || items.get(id)?.[1] <= rank) continue
      const source = text(label) && label.length <= 64 && !/[\p{Cc}\p{Cf}]/u.test(label) &&
        gearEncoder.encode(label).length <= 64
      items.set(id, source ? [id, rank, label] : [id, rank])
    }
    if (items.size) slots[slot] = [...items.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  }
  return Object.keys(slots).length ? {class: value.class, spec: value.spec, slots} : {}
}

const activePoints = character => {
  const talents = character?.sections?.talents?.data
  const trees = talents?.groups?.find(group => group.group === talents.active)?.trees
  return trees?.length === 3 ? trees.map(t => t.points ?? 0) : null
}

// A talent switch may reach the helper before the sliced gear read finishes.
export function activeGearAdvice(character, job) {
  const capture = character?.sections?.gearAdvice
  const data = capture?.data
  if (!data?.slots || data.class !== job || !positive(capture.eventTime) || capture.eventTime >= 1e11 ||
      character.unavailable?.gearAdvice?.eventTime >= capture.eventTime) return
  const points = activePoints(character)
  if (points) {
    const best = Math.max(...points)
    const spec = gearSpecs[job]?.[points.indexOf(best)]
    if (!best || (spec !== data.spec && !(spec === 'cat' && data.spec === 'bear'))) return
  }
  return capture
}

// The specs the active talents fit: one, both feral roles for a feral druid, or none when no tree leads.
export function activeSpecs(character, job) {
  const advice = activeGearAdvice(character, job)
  if (advice) return [advice.data.spec]
  const points = activePoints(character)
  const best = points ? Math.max(...points) : 0
  if (!best || points.filter(n => n === best).length > 1 || !Object.hasOwn(gearSpecs, job)) return []
  const spec = gearSpecs[job][points.indexOf(best)]
  return spec === 'cat' ? ['cat', 'bear'] : [spec]
}

// The player's own group. Other members carry only a class token and a level: never a name or GUID.
const classToken = value => typeof value === 'string' && /^[A-Z]{2,16}$/.test(value) ? value : undefined
const groupStatus = shape({inGroup: boolean, kind: oneOf('party', 'raid'), size: whole, leader: boolean,
  role: oneOf('TANK', 'HEALER', 'DAMAGER'),
  members: value => Array.isArray(value) ? list(shape({class: classToken, level: number}))(value.slice(0, 39)) : undefined})

// Panels read whole by the addon. One bad value rejects the record, so a partial list never passes as complete.
const every = (project, max, min = 0) => value => {
  if (!Array.isArray(value) || value.length < min || value.length > max) return
  const rows = value.map(project)
  return rows.includes(undefined) ? undefined : rows
}
const strict = (required, optional = {}) => value => {
  if (!record(value)) return
  const out = {}
  for (const [key, project] of Object.entries({...required, ...optional})) {
    if (value[key] === undefined && Object.hasOwn(optional, key)) continue
    out[key] = project(value[key])
    if (out[key] === undefined) return
  }
  return out
}
const pair = (first, second) => value => {
  const row = Array.isArray(value) && value.length === 2 ? [first(value[0]), second(value[1])] : [undefined]
  return row.includes(undefined) ? undefined : row
}
const label = value => typeof value === 'string' ? playerName(value.replace(/\p{Cf}/gu, '')) : undefined
const within = (min, max) => value => Number.isInteger(value) && value >= min && value <= max ? value : undefined
const partialBuffs = every(strict({name: playerName},
  {spellID: within(1, 2147483647), remainingSeconds: within(0, 2147483647)}), 64, 1)
const checkedKinds = ['player', 'equip', 'bags', 'quests', 'skills', 'rep', 'talents', 'stats', 'auras']
function hiddenNow(value) {
  const kinds = every(oneOf('auras', 'stats'), 2)(value?.kinds)
  if (!kinds || new Set(kinds).size !== kinds.length) return
  const readAt = within(1, 1e11 - 1)(value.readAt)
  const rows = kinds.includes('auras') && partialBuffs(value.partialBuffs)
  return readAt && rows ? {kinds, readAt, partialBuffs: rows} : {kinds}
}

// A stats change can resend an older buff observation in a newer envelope.
function reconcileHidden(c) {
  const marker = c?.sections?.hiddenNow
  const at = marker?.data?.readAt
  if (!at) return
  const superseded = c.sections.auras?.eventTime > at || c.unavailable?.auras?.eventTime > at
  if (superseded || !(at <= marker.eventTime)) {
    marker.data = {kinds: marker.data.kinds.filter(kind => !superseded || kind !== 'auras')}
  }
}
const foods = every(label, 16, 1)
const gearSlot = within(1, 19)
// One text of rows and cells, with names by number. A row that does not fit makes the whole record wrong.
const trainingRow = /^\d{1,3},[123],\d{0,3},\d{1,5},\d{0,3},\d{0,9},(\d{1,3}(\.\d{1,3}){0,3})?$/, provenRow = /^\d{1,3},[12],\d{0,3},\d{0,9}$/
const rowText = pattern => value => typeof value === 'string' && value.length <= 16384 && (value === '' || value.split(';').every(row => pattern.test(row))) ? value : undefined
const trainingFields = strict({readAt: positive, pet: strict({family: label, level: positive}, {name: label}), names: every(label, 800), rows: rowText(trainingRow)},
  {hidden: every(oneOf('available', 'unavailable', 'used'), 3, 1), earlier: every(strict({at: positive, family: label, rows: rowText(provenRow)}), 8, 1)})
const beastTraining = value => {
  const data = trainingFields(value), named = at => at >= 1 && at <= data.names.length
  const cells = text => text ? text.split(';').map(row => row.split(',')) : []
  return data && cells(data.rows).every(row => named(row[0]) && (!row[6] || row[6].split('.').every(named))) &&
    (data.earlier ?? []).every(group => cells(group.rows).every(row => named(row[0]))) ? data : undefined
}
const panels = {
  beastTraining,
  stable: strict({readAt: positive, slots: whole, pets: every(strict({slot: positive, name: label, level: whole, family: label},
    {loyalty: label, loyaltyLevel: whole, happiness: within(1, 3), xp: whole, xpNeeded: positive, foods,
      abilities: every(strict({spell: positive}, {name: label, rank: positive}), 32)}), 32)}, {maxSlots: positive, nextCost: positive}),
  gearSets: value => value?.usable === false ? {usable: false} : strict({usable: boolean, sets: every(strict({name: label, worn: boolean, lost: whole,
    items: every(pair(gearSlot, positive), 19)}, {ignored: every(gearSlot, 19)}), 64)})(value),
  titles: strict({current: whole, known: every(pair(positive, label), 1024)}),
  legacyTrack: strict({level: whole, levels: every(strict({level: whole}, {rewards: every(strict({}, {id: positive, name: label, collected: boolean,
    kind: oneOf('item', 'mount', 'spell', 'title', 'transmog', 'transmogSet', 'illusion')}), 32)}), 256, 1)}),
  weaponEnchants: strict({readAt: positive, rows: every(strict({slot: within(16, 18), id: positive}, {expiresAt: positive, charges: positive}), 3)}),
  petCare: value => value?.changed === true ? {changed: true} : strict({name: label, level: whole}, {xp: whole, xpNeeded: positive, foods})(value),
}
const death = shape({at: number, zone: text, instance: text, boss: boolean, bossRead: boolean, maxHealth: number,
  hits: list(shape({before: number, id: number, spell: text, env: text, by: text, player: boolean, amount: number,
    overkill: number, hp: number}))})
// Addons before 0.4.71 wrote boss false when the read failed too. Without the mark, false says nothing.
const deathRow = value => {
  const row = death(value)
  if (row?.boss === false && row.bossRead !== true) delete row.boss
  return row
}
const sections = {
  player: shape({name: playerName, class: text, race: text, faction: text, region: number, level: number, money: number,
    zone: text, subzone: text, xp: number, xpMax: number, rested: whole,
    instance: shape({name: text, type: text, difficultyID: number, difficulty: text, instanceID: number}), group: groupStatus}),
  pos: shape({mapID: number, map: text, x: number, y: number, instance: text, instanceType: text, instanceID: number,
    localMap: text, zone: text, subzone: text}),
  recentDamageTaken: shape({rows: value => Array.isArray(value) ? value.slice(0, 12).flatMap(row => {
    const hit = shape({npc: playerName, spell: playerName, total: positive, hits: positive, lastAt: positiveNumber})(row)
    return hit && Object.keys(hit).length === 5 ? [hit] : []
  }) : undefined}),
  quests: shape({count: number, quests: list(shape({id: number, title: text, level: number, zone: text,
    complete: boolean, failed: boolean, readyForTurnIn: boolean, objectives: list(objective), objectiveSummary: text}))}),
  skills: shape({skills: list(shape({name: text, rank: number, max: number, skillLine: number, bonus: number, kind: text})),
    other: list(shape({name: text, rank: number, max: number, skillLine: number, bonus: number, kind: text})), collapsed: list(text)}),
  bags: shape({money: number, items: list(stack), gear: inventoryGear, itemNames: bagItemNames,
    ammo: shape({id: number, count: number, usesAmmo: boolean}), slots: containerSlots}),
  bank: shape({items: list(stack), gear: inventoryGear, emptySlots: positive, slots: containerSlots,
    itemNames: bagItemNames}),
  guildbank: guildBankData,
  mail: shape({shown: whole, total: whole, unresolved: whole, mails: list(mailRow)}),
  lockouts: shape({lockouts: list(shape({name: text, resetIn: number, difficulty: text, raid: boolean, bosses: number, killed: number}))}),
  prices, pricesNeutral: prices, pricesSaved: prices,
  // Kinds the game hid from the addon at the last read. Their own record keeps the last readable values.
  hiddenNow,
  // When the addon last compared these kinds with the game, which of them arrived, and which reads failed. No values.
  checked: strict({readAt: within(1, 1e11 - 1), kinds: every(oneOf(...checkedKinds), checkedKinds.length)},
    {failed: list(value => typeof value === 'string' && /^[A-Za-z]{1,24}$/.test(value) ? value : undefined)}),
  // The last recipe list or full scan the addon read and did not keep. Counts and a reason code only.
  readFailures: strict({rows: every(strict({kind: oneOf('recipes', 'scan'), at: positive,
    reason: oneOf('combat', 'closed', 'switched', 'timeout', 'changed', 'unreadable')}, {listed: whole, read: whole, id: positive, house: oneOf('faction', 'neutral')}), 16, 1)}),
  equip: equipment, repair, gearAdvice, ledgerDays, guideStep, statistics, ...panels, ...historySections,
  deaths: shape({list: list(deathRow)}),
  rep: shape({factions: list(shape({id: number, name: text, group: text, groupID: number, standing: number, label: text,
    value: number, min: number, max: number})), collapsed: list(text),
    flags: shape({atWar: list(number), inactive: list(number), accountWide: list(number), watched: number})}),
  offers: shape({npcs: list(shape({npc: number, t: number, since: number, lvl: number, q: list(number), full: boolean})),
    nextWeeklyReset: number}),
  talents: shape({active: number, unspent: number, source: oneOf('C_ClassTalents', 'GetTalentInfo'),
    groups: list(shape({group: number, trees: list(shape({name: text, points: number, talents: list(talent)}))})),
    specGroups: positive, unspentGroups: list(tuple(2, number, number)), unreadGroups: list(number)}),
  legacy: shape({available: number, total: number, spent: number, earned: number, max: number, trees: list(shape({id: number, name: text, spent: number,
    nodes: list(shape({id: number, rank: number, max: number, x: number, y: number, needSpent: number, spell: number,
      name: text, desc: text}))}))}),
  legacyChallenges: shape({items: list(shape({id: positive, completed: boolean, date: positive,
    wasEarnedByMe: boolean, accountWide: boolean, criteriaCount: whole,
    criteria: list(shape({i: positive, id: positive, done: boolean, have: number, need: number}))}))}),
  exploration: shape({zones: list(shape({mapID: whole, artID: whole, explored: list(whole)}))}),
  stats: shape({rangedAP: attackPower, meleeAP: attackPower, rangedCrit: number, meleeCrit: number,
    hitModifier: number, rangedHitModifier: number, itemHitPercent: number, armor: number, healthMax: number, manaMax: number,
    rangedDamage: shape({min: number, max: number, speed: number}), attackSpeed: shape({main: number, off: number}),
    attributes: shape({strength: number, agility: number, stamina: number, intellect: number, spirit: number}),
    resistances: shape({holy: number, fire: number, nature: number, frost: number, shadow: number, arcane: number}),
    ratingBonus: shape({meleeHit: number, rangedHit: number, spellHit: number, meleeCrit: number, rangedCrit: number,
      spellCrit: number, meleeHaste: number, rangedHaste: number, spellHaste: number, defense: number,
      expertise: number, dodge: number, parry: number, block: number}),
    dodge: number, parry: number, block: number, blockValue: number, defense: shape({base: number, modifier: number}),
    spellPower: shape({holy: number, fire: number, nature: number, frost: number, shadow: number, arcane: number}),
    spellHealing: number, spellCrit: number, hit: shape({melee: number, offhand: number, ranged: number, spell: number}),
    haste: shape({melee: number, ranged: number, spell: number}), expertise: shape({main: number, off: number, ranged: number}),
    armorPenetration: number, spellPenetration: number, mainDamage: shape({min: number, max: number}), offDamage: shape({min: number, max: number}),
    itemLevel: shape({equipped: number, overall: number}),
    attributeBuffs: shape({strength: number, agility: number, stamina: number, intellect: number, spirit: number})}),
  auras: shape({buffs: list(shape({name: text, spellID: number, remainingSeconds: number}))}),
  meta: shape({bindLocation: text, ridingRank: number, currencies: list(shape({id: number, name: text, quantity: number})),
    hearthCooldown: shape({remainingSeconds: number, ready: boolean}),
    currencyDetails: list(shape({id: number, max: number, weekEarned: number, weekMax: number, accountWide: boolean})), currencyCollapsed: list(text)}),
  travel: shape({flights: shape({at: positive, nodes: list(shape({id: positive, name: text}))}),
    options: list(shape({kind: oneOf('item', 'spell'), id: number, name: text, destination: text,
    remainingSeconds: number, ready: boolean, equipped: boolean, equipCooldownSeconds: number,
    reagentId: number, reagentCount: number, useIn: text}))}),
  pet: shape({present: boolean, ...petFields, lastSeen: shape({seenAt: number, ...petFields}),
    demons: value => Array.isArray(value) ? list(shape({family: text, name: text, level: number, seenAt: number,
      abilities: list(shape({spell: number, name: text, rank: number, passive: boolean}))}))(value.slice(0, 12)) : undefined}),
  pvp: shape({honorableKills: shape({lifetime: number, session: number, yesterday: number, week: number}),
    rank: number, rankName: text, rankProgress: number, weekHonor: number, honor: number, honorMax: number,
    rankPoints: shape({earned: number, threshold: number, level: number}),
    season: shape({number: positive, week: positive, points: whole, weekMaxRank: positive, weekMaxPoints: positive, maxRank: positive, maxPoints: positive, endsAt: positive}),
    nextReward: shape({rank: positive, rewards: list(text)}),
    matches: value => Array.isArray(value) ? list(shape({map: text, startedAt: number, endedAt: number, queueSeconds: number,
      durationSeconds: number, result: oneOf('win', 'loss', 'unknown'), winner: whole, killingBlows: number, honorableKills: number, deaths: number,
      honorGained: number, honorChange: number, rankPointsGained: number, marks: list(tuple(2, number, number)), reputation: list(tuple(2, number, number))}))(value.slice(-20)) : undefined}),
  achievements,
  collections: shape({mounts: number, companionPets: number, battlePets: number, toys: number}),
  played: shape({totalSeconds: number, levelSeconds: number}),
  beat: shape({t: number}),
  ah: shape({market: house, open: number, close: number, zone: text, subzone: text, mapID: number, npc: number}),
  ahScan: scan, ahScanNeutral: scan,
  auctions: shape({houses: dictionary(house, shape({at: number, items: list(shape({
    item: number, quantity: number, buyout: number, unitBuyout: number, timeLeft: number,
  }))}))}),
  auctionPending: shape({notices: list(shape({item: number, name: text, at: number})),
    owned: list(shape({item: number, name: text, quantity: number, gross: number, house: oneOf('faction', 'neutral'), seenAt: number})),
    lots: list(shape({item: number, name: text, quantity: number, buyout: number, house: oneOf('faction', 'neutral'), at: number, lastSeenAt: number}))}),
  auctionResults: shape({items: list(shape({status: oneOf('sold', 'expired', 'cancelled', 'bought'), item: number,
    name: text, quantity: number, gross: number, depositReturned: number, cut: number, net: number, depositLost: number, pricePaid: number,
    at: number, deliveredAt: number, house: oneOf('faction', 'neutral', 'house-unknown'), seenListedAt: number})),
    pendingDeposits: list(shape({item: number, name: text, quantity: number, gross: number, depositReturned: number, at: number}))}),
  actionbars: shape({slots: list(value => {
    const slot = actionSlot(value)
    if (slot?.type === 'macro') delete slot.name
    return slot
  }), bindings: value => Array.isArray(value) ? list(tuple(2, bindingKey, bindingCommand))(value.slice(0, 300)) : undefined,
    other: list(shape({slot: positive, type: value => /^[a-z]{1,32}$/.test(value) ? value : undefined, id: number})),
    stances: list(shape({button: positive, spell: number, name: text}))}),
  macros: shape({items: list(shape({id: number, scope: oneOf('account', 'character'), icon: number,
    spells: list(value => number(value) ?? macroSpell(value)), unresolved: number}))}),
  spellbook: shape({tabs: list(shape({name: text, spells: list(spell)})), passive: list(number),
    lowRanks: list(shape({name: text, ranks: list(row => Array.isArray(row) && positive(row[0]) ? positive(row[1]) ? [row[0], row[1]] : [row[0]] : undefined)})),
    future: list(shape({id: positive, name: text, level: positive, rank: positive})), futureTotal: positive}),
}

const capture = {eventTime: nullable(number), lineTime: nullable(number), observedAt: number, source}
const captured = data => {
  const project = shape({...capture, data})
  return value => record(value?.data) ? project(value) : undefined
}
const recipes = captured(shape({profession: text, rank: number, max: number, skillLine: number, count: number,
  recipes: list(shape({id: number, name: text, item: number, min: number, max: number, mats: list(stack)}))}))
const sinks = ['clog', 'clog-nopad', 'clog-padded', 'chat', 'hiddenchat', 'frame', 'console', 'whisper']
const capabilities = new Set((
  'C_QuestLog.GetQuestObjectives GetQuestLogLeaderBoard C_QuestLog.GetInfo GetProfessions GetSkillLineInfo ' +
  'C_TradeSkillUI.GetAllRecipeIDs C_TradeSkillUI.GetRecipeSchematic GetTradeSkillInfo GetCraftInfo ' +
  'C_Container.GetContainerItemInfo GetSavedInstanceInfo ConsoleEcho C_Log.LogMessage LoggingChat LoggingCombat ' +
  'issecretvalue Auctionator.API.v1.GetAuctionPriceByItemID UnitRangedAttackPower UnitAttackPower GetRangedCritChance ' +
  'GetCritChance GetHitModifier GetRangedHitModifier UnitRangedDamage UnitAttackSpeed UnitStat UnitArmor UnitResistance UnitHealthMax ' +
  'UnitPowerMax UnitManaMax GetCombatRatingBonus GetInventoryItemLink GetInventoryItemDurability GetRepairAllCost ' +
  'C_Item.GetItemStats GetItemStats C_Item.GetItemSetInfo GetItemSetInfo ' +
  'UnitCreatureFamily GetPetHappiness GetPetLoyalty GetPetTalentPoints GetPetTrainingPoints C_PetInfo.GetPetHappiness ' +
  'C_PetInfo.GetPetLoyalty C_PetInfo.GetPetTrainingPoints HasPetSpells GetSpellBookItemName C_SpellBook.HasPetSpells ' +
  'Enum.SpellBookSpellBank.Pet C_Spell.GetSpellSubtext GetPetActionInfo GetUnspentTalentPoints Enum.TraitConfigType ' +
  'C_Traits.GetConfigsByType C_UnitAuras.GetAuraDataByIndex UnitBuff GetBindLocation C_CurrencyInfo.GetCurrencyListInfo ' +
  'GetCurrencyListInfo GetActionInfo GetNumMacros GetMacroInfo GetNumSpellTabs GetSpellTabInfo GetSpellBookItemInfo ' +
  'C_SpellBook.GetNumSpellBookSkillLines C_SpellBook.GetSpellBookItemInfo C_SpellBook.IsSpellBookItemLowRank UnitUsesAmmo ' +
  'UnitGUID GetPVPLifetimeStats GetPVPSessionStats GetPVPYesterdayStats GetPVPThisWeekStats UnitPVPRank GetPVPRankInfo ' +
  'GetPVPRankProgress UnitHonor GetHonorCurrency GetNumCompletedAchievements GetTotalAchievementPoints GetNumCompanions ' +
  'C_MountJournal.GetMountIDs C_MountJournal.GetMountInfoByID C_PetJournal.GetNumPets C_ToyBox.GetNumLearnedToys ' +
  'C_Item.GetDetailedItemLevelInfo GetDetailedItemLevelInfo C_Item.GetItemInfo GetItemInfo ' +
  'C_Container.GetItemCooldown GetItemCooldown GetInventoryItemCooldown C_Spell.GetSpellCooldown GetSpellCooldown ' +
  'GetFlyoutInfo GetFlyoutSlotInfo UnitDetailedThreatSituation ' +
  'GetInboxNumItems GetInboxHeaderInfo GetInboxItem GetInboxItemLink GetInboxInvoiceInfo'
).split(' '))
// Older addons packed the sorted API names into a shorter bit string.
const legacyCapKeys = [...capabilities].sort()
for (const key of ['GetGuildInfo', 'GetCurrentGuildBankTab', 'GetNumGuildBankTabs', 'GetGuildBankTabInfo',
  'GetGuildBankItemInfo', 'GetGuildBankItemLink', 'C_GuildBank.IsGuildBankEnabled']) capabilities.add(key)
const client = captured(shape({version: text, build: number, sinks: list(oneOf(...sinks)),
  caps: dictionary(key => capabilities.has(key), boolean), chatLogging: boolean, combatLogging: boolean}))
const lootFields = {id: number, count: number, name: text, instance: text, vendor: number, bind: number}
const eventTypes = {
  // Addons before 0.4.67 wrote push and created, which released helpers drop.
  loot: shape({...lootFields, origin: oneOf('loot', 'pushed', 'crafted', 'push', 'created'), at: number}),
  encounter: shape({phase: oneOf('start', 'end'), id: number, name: text, difficulty: number, size: number,
    success: boolean, at: number, instance: text}),
  bosskill: shape({id: number, name: text, at: number, instance: text}),
  moneyLoot: shape({copper: number, at: number}),
  death: shape({at: number}),
  skillup: shape({skillId: number, from: number, to: number}),
}
const farmTypes = {
  timeline: shape({}),
  location: shape({zone: text, mapID: number, instance: text, instanceID: number}),
  loot: shape(lootFields),
  moneyLoot: shape({copper: number}),
  encounter: shape({instance: text}),
  death: shape({}),
  equip: shape({items: list(tuple(5, number, number, nullable(number), number, number))}),
  repair,
}
const events = (types, recent) => {
  const projections = Object.fromEntries(Object.entries(types).map(([kind, data]) => [kind,
    shape({...capture, kind: oneOf(kind), key: eventKey, alsoSeenIn: list(source), data, ...(recent ? {recent} : {})})]))
  return list(value => typeof value?.kind === 'string' && Object.hasOwn(projections, value.kind) &&
    record(value.data) ? projections[value.kind](value) : undefined)
}
const liveEvents = events(eventTypes)
const farmEvents = events(farmTypes, row => liveEvents([row])[0])
const combat = shape({key: eventKey, id: number, encounter: text, difficulty: number, instance: text, start: number,
  eventTime: number, duration: number, success: boolean, damage: number, petDamage: number, petDamageObserved: boolean,
  deaths: number, petDeaths: number, ownerEvents: number,
  abilities: list(shape({id: number, name: text, pet: boolean, damage: number})),
  casts: shape({total: number, perMinute: number, petTotal: number, activePct: nullable(number), idleSeconds: number,
    longestGapSeconds: number, longestGapAt: number, abilities: list(shape({id: number, name: text, casts: number, firstAt: number}))}),
  mana: nullable(shape({bucketSeconds: number, pct: list(nullable(number)), minPct: number, below10At: nullable(number),
    gains: shape({count: number, total: number})})),
  manaReason: oneOf('advanced_log_off', 'no_mana_samples'),
  taken: shape({total: number, abilities: list(shape({id: number, name: text, damage: number, hits: number})),
    killedBy: list(shape({id: number, name: text, at: number}))}),
  split: shape({owner: shape({boss: number, adds: number}), pet: shape({boss: number, adds: number})}),
  rank: nullable(shape({rank: number, players: number, sharePct: number})),
  threat: nullable(shape({maxPct: number, aggroCount: number, samples: number})),
  raid: shape({
    players: list(shape({name: text, self: boolean, damage: number, petDamage: number, healing: number, overheal: number,
      absorbs: number, taken: number, interrupts: number, dispels: number, casts: number, activePct: number,
      deaths: list(tuple(2, nullable(number), number)), takenBy: list(tuple(3, number, number, number)),
      interrupted: list(tuple(2, number, number)), avoidable: list(tuple(2, number, number))})),
    totals: shape({damage: number, healing: number, overheal: number, absorbs: number, deaths: number, unattributedPetDamage: number}),
    abilities: list(tuple(4, number, number, number, number)),
    pace: shape({bucketSeconds: number, dps: list(number)}),
    spells: list(tuple(2, number, text)),
  }),
})

// The Durable Object stores each encounter as one row of at most COMBAT_RECORD_BYTES UTF-8 bytes.
export const COMBAT_RECORD_BYTES = 6144
// The group breakdown of one encounter is a separate row of at most RAID_RECORD_BYTES UTF-8 bytes.
export const RAID_RECORD_BYTES = 32768
const pick = (value, keys) => value && typeof value === 'object' ? Object.fromEntries(keys.filter(k => Object.hasOwn(value, k)).map(k => [k, value[k]])) : null
export const combatRecord = e => Number.isFinite(e.duration) && e.duration > 0 && Array.isArray(e.abilities) ? {
  ...Object.fromEntries(['id', 'encounter', 'difficulty', 'instance', 'start', 'eventTime', 'duration', 'success',
    'damage', 'petDamage', 'deaths', 'petDeaths', 'ownerEvents'].map(k => [k, e[k]])),
  ...(typeof e.petDamageObserved === 'boolean' ? {petDamageObserved: e.petDamageObserved} : {}),
  abilities: e.abilities.slice(0, 8).map(a => ({id: a.id, name: a.name, pet: a.pet, damage: a.damage})),
  ...(e.casts ? {casts: {...pick(e.casts, ['total', 'perMinute', 'petTotal', 'activePct', 'idleSeconds', 'longestGapSeconds',
    'longestGapAt']), abilities: (e.casts.abilities ?? []).slice(0, 12).map(a => pick(a, ['id', 'name', 'casts', 'firstAt']))}} : {}),
  ...(e.mana ? {mana: {...pick(e.mana, ['bucketSeconds', 'minPct', 'below10At', 'gains']), pct: (e.mana.pct ?? []).slice(0, 60)}} : {}),
  ...(e.manaReason ? {manaReason: e.manaReason} : {}),
  ...(e.taken ? {taken: {total: e.taken.total, abilities: (e.taken.abilities ?? []).slice(0, 8).map(a => pick(a, ['id', 'name', 'damage', 'hits'])),
    killedBy: (e.taken.killedBy ?? []).slice(0, 3).map(a => pick(a, ['id', 'name', 'at']))}} : {}),
  ...(e.split ? {split: pick(e.split, ['owner', 'pet'])} : {}),
  ...(e.rank ? {rank: pick(e.rank, ['rank', 'players', 'sharePct'])} : {}),
  ...(e.threat ? {threat: pick(e.threat, ['maxPct', 'aggroCount', 'samples'])} : {}),
} : null
// Caps mirror companion/raid_history.py: 40 members, 3 deaths / damage-taken sources / interrupted spells each,
// 6 avoidable abilities, 40 pace points and 96 spell names.
const RAID_PLAYER_FIELDS = ['name', 'self', 'damage', 'petDamage', 'healing', 'overheal', 'absorbs', 'taken', 'interrupts',
  'dispels', 'casts', 'activePct']
const clipText = (value, bytes) => typeof value === 'string' ? new TextDecoder().decode(
  new TextEncoder().encode(value).slice(0, bytes)).replace(/\uFFFD+$/, '') : value
// The group breakdown is stored apart from the owner's summary; undefined means the encounter has none.
export const raidRecord = e => {
  const raid = e?.raid
  if (!raid || !Array.isArray(raid.players) || !raid.players.length) return undefined
  if (!(Number.isFinite(e.duration) && e.duration > 0)) return null
  return {
    ...Object.fromEntries(['id', 'encounter', 'difficulty', 'instance', 'start', 'eventTime', 'duration', 'success']
      .map(k => [k, e[k]])),
    raid: {
      players: raid.players.slice(0, 40).map(p => ({...pick(p, RAID_PLAYER_FIELDS), name: clipText(typeof p.name === 'string' ? p.name.split('-')[0] : undefined, 36),
        ...Object.fromEntries([['deaths', 3], ['takenBy', 3], ['interrupted', 3], ['avoidable', 6]]
          .filter(([k]) => Array.isArray(p[k]) && p[k].length).map(([k, n]) => [k, p[k].slice(0, n)]))})),
      ...(raid.totals ? {totals: pick(raid.totals, ['damage', 'healing', 'overheal', 'absorbs', 'deaths', 'unattributedPetDamage'])} : {}),
      abilities: (raid.abilities ?? []).slice(0, 6),
      ...(raid.pace ? {pace: {bucketSeconds: raid.pace.bucketSeconds, dps: (raid.pace.dps ?? []).slice(0, 40)}} : {}),
      spells: (raid.spells ?? []).slice(0, 96).map(([id, name]) => [id, clipText(name, 40)]),
    },
  }
}
// Income and costs by UTC day and Journalator kind, summed by the addon for this character only. One bad value makes
// every total wrong, so nothing is kept in part. The kinds are those of ledger_entry in companion/character_context.py.
const ledgerKinds = new Set(['Questing', 'Looting', 'LootContainers', 'Vendoring', 'Invoices', 'Posting', 'Failures', 'Repairing',
  'VendorRepairs', 'Taxis', 'Training', 'TrainingCosts', 'Trades', 'BasicMailSent', 'BasicMailReceived'])
function ledgerDays(value) {
  const {from, recorded, days, unread} = value ?? {}
  if (!positive(from) || typeof recorded !== 'boolean' || !Array.isArray(days) || days.length > 31 || (days.length && !recorded)) return
  const clean = []
  for (const row of days) {
    const kinds = Object.entries(record(row?.kinds) ? row.kinds : {})
    if (!positive(row?.day) || row.day <= (clean.at(-1)?.day ?? 0) || row.day > (clean[0]?.day ?? row.day) + 30 || !kinds.length ||
      !kinds.every(([kind, copper]) => ledgerKinds.has(kind) && Number.isSafeInteger(copper))) return
    clean.push({day: row.day, kinds: Object.fromEntries(kinds)})
  }
  return {from, recorded, days: clean, ...(positive(unread) ? {unread} : {})}
}
// The steps RestedXP Guides shows on screen, sent by the addon. Text without a guide is not a step.
function guideStep(value) {
  const line = value => typeof value === 'string' && value.trim() && value.length <= 300 && !/[\x00-\x1f\x7f]/.test(value) ? text(value) : undefined
  const state = oneOf('active', 'none', 'absent')(value?.state)
  if (state !== 'active') return state && {state}
  const guide = line(value.guide), group = line(value.group), step = positive(value.step), total = positive(value.total)
  const steps = (Array.isArray(value.steps) ? value.steps : []).slice(0, 8).map(row => ({
    ...(positive(row?.index) ? {index: row.index} : {}), ...(row?.sticky === true ? {sticky: true} : {}),
    lines: (Array.isArray(row?.lines) ? row.lines : []).slice(0, 12).filter(l => line(l?.text))
      .map(l => ({text: l.text, ...(l.done === true ? {done: true} : {})})),
  })).filter(row => row.lines.length)
  if (!guide || !steps.length) return
  return {state, guide, ...(group ? {group} : {}), ...(step ? {step} : {}), ...(step && total >= step ? {total} : {}), steps}
}
// Everything the game's own Statistics tab lists: [statistic ID, number or the game's text].
function statistics(value) {
  const plain = v => typeof v === 'number' ? Number.isFinite(v) && Math.abs(v) < 2 ** 53 : typeof v === 'string' && v.trim() && v.length <= 96 && !/[\x00-\x1f\x7f|]/.test(v)
  const rows = (Array.isArray(value?.rows) ? value.rows : []).slice(0, 512).filter(r => Array.isArray(r) && positive(r[0]) && plain(r[1])).map(r => [r[0], r[1]])
  return rows.length ? {rows} : undefined
}
// The game's own journals and logs. Their addon records keep rows as plain lists; server/journals.mjs names the columns.
const plainName = value => typeof value === 'string' && value.trim() && value.length <= 200 && !/[\x00-\x1f\x7f|]/.test(value) ? text(value) : undefined
const bit = oneOf(0, 1)
const rowList = (limit, ...columns) => value => Array.isArray(value) ? list(tuple(...columns))(value.slice(0, limit)) : undefined
// The player's own boss fights from the game's damage meter. The only names are the boss and, under damage taken, the creature.
const amount = value => Number.isFinite(value) && value >= 0 ? value : undefined
const creature = value => plainName(value) && value.length <= 96 ? value : null
const meterRows = (...columns) => value => rowList(60, 2, ...columns)(value) ?? []
const meterTotal = (...columns) => strict({total: amount, spells: meterRows(whole, amount, ...columns)})
const fightSeconds = value => value > 0 && value <= 7200 ? number(value) : undefined
// A field the meter did not give stays out: unknown, never zero.
const ownFight = strict({id: positive, start: positive, secs: fightSeconds},
  {name: value => creature(value) ?? undefined, diff: whole, ok: boolean, meterSecs: fightSeconds, done: meterTotal(amount), heal: meterTotal(),
    taken: meterTotal(bit, creature), interrupts: whole, dispels: whole, casts: meterRows(positive, positive), deaths: whole,
    status: oneOf('unavailable'), reason: value => creature(value) ?? undefined})
// What the game said of the meter itself: whether it can be used, and its Enable Damage Meter box when that was readable.
const meterState = strict({available: bit}, {reason: value => plainName(value) ?? undefined, setting: bit})
function ownfights(value) {
  if (value?.v !== 1) return
  if (value.status === 'unavailable') return {v: 1, status: value.status, ...(creature(value.reason) ? {reason: value.reason} : {})}
  const meter = meterState(value.meter)
  return Array.isArray(value.fights) ? {v: 1, fights: list(ownFight)(value.fights.slice(0, 10)), ...(meter ? {meter} : {})} : undefined
}
// The player's other fights, one short row each. The creature is the one targeted at the start.
const mobFight = strict({start: positive, secs: fightSeconds, done: meterTotal()},
  {level: positive, foe: value => creature(value) ?? undefined, foeLevel: positive, group: boolean, taken: amount, heal: amount,
    casts: meterRows(positive, positive), mana: amount, manaEnd: amount})
const mobfights = value => value?.v === 1 && Array.isArray(value.fights) ? {v: 1, fights: list(mobFight)(value.fights.slice(0, 40))} : undefined
const layout = value => readLayout(value?.slots) ? {slots: value.slots} : undefined
const rewardItems = rowList(12, 1, positive, positive, plainName)
const journals = {
  ownfights, mobfights, bagLayout: layout, bankLayout: layout, gearListings: gearListingsData, gearReading: gearReadingData,
  // One unreadable ID makes every later one wrong, so the list is kept whole or not at all.
  completedQuests: value => positive(value?.base) && Array.isArray(value.ids) && value.ids.length ? {base: value.base, ids: value.ids.slice(0, 20000).filter(positive)} : undefined,
  completedQuestsNew: value => positive(value?.base) && Array.isArray(value.ids) ? {base: value.base, ids: value.ids.slice(0, 500).filter(positive)} : undefined,
  questDetail: shape({logged: whole, read: whole, collapsed: whole, rows: value => Array.isArray(value) ? list(shape({id: positive, frequency: positive, tagID: positive,
    tag: plainName, group: positive, tracked: boolean, shareable: boolean, xp: whole, money: whole, items: rewardItems, choices: rewardItems}))(value.slice(0, 100)) : undefined}),
  mountList: shape({total: whole, unread: positive, rows: rowList(1000, 1, positive, plainName)}),
  petList: shape({total: whole, rows: rowList(1000, 1, positive, value => plainName(value) ?? null, whole, positive)}),
  toyList: shape({total: whole, of: whole, listed: boolean, rows: rowList(1000, 1, positive, plainName)}),
  appearances: shape({rows: rowList(60, 4, whole, plainName, whole, whole)}),
  flightMap: shape({total: whole, rows: rowList(400, 3, positive, plainName, bit)}),
  lockoutDetail: shape({rows: rowList(60, 4, plainName, value => plainName(value) ?? '', whole, bit, rowList(20, 2, plainName, bit)), world: rowList(20, 3, positive, plainName, positive)}),
  auctionBids: shape({own: rowList(2, 3, house, positive, rowList(100, 4, positive, positive, whole, positive), bit),
    bids: rowList(2, 4, house, positive, bit, rowList(100, 7, positive, value => plainName(value) ?? null, whole, whole, whole, oneOf(-1, 0, 1), number)),
    partialHouses: list(house)}),
}
Object.assign(sections, journals)
const sectionRecords = defs => shape(Object.fromEntries(Object.entries(defs).map(([key, data]) => [key, captured(data)])))
const unavailableSection = shape({...capture, reason: oneOf('collector_unavailable')})
const supplementPrefix = '!FLK1:'
const gearPrefix = '!FLK2:'
const character = shape({
  sections: sectionRecords(sections),
  recipes: dictionary(key => !key.startsWith(supplementPrefix) && !key.startsWith(gearPrefix) && key.length <= 120 && text(key) !== undefined, (value, key) =>
    key === value?.data?.profession ? recipes(value) : undefined),
  events: liveEvents, errors: list(captured(shape({err: oneOf('collector_failed')}))), client,
  unavailable: dictionary(key => Object.hasOwn(sections, key) || ['recipes', 'combatIdentity'].includes(key), unavailableSection),
})
const marketHistory = dictionary(characterId, dictionary(house,
  dictionary(itemKey, list(tuple(4, number, nullable(number), number, number)))))
const historyCoverage = dictionary(characterId, dictionary(house, shape({limit: number, wanted: number, missingWanted: number})))
const probeSources = new Set(sinks.flatMap(sink => [sink + '@general.log', sink + '@chatlog']))
const probe = shape({sentAt: number, seen: dictionary(key => probeSources.has(key),
  shape({lineTime: nullable(number), observedAt: number, secondsToDisk: number}))})

export const companionReleaseVersion = value => typeof value === 'string' && /^(?:[0-9]{1,4}\.){2}[0-9]{1,4}$/.test(value)
  ? value : undefined

const liveDocument = shape({
  version: number, generation: number, currentCharacter: nullable(characterId), updatedAt: number,
  region: nullable(oneOf('US', 'KR', 'EU', 'TW', 'CN')),
  heartbeat: shape({at: number, gameRunning: boolean, companionVersion: companionReleaseVersion}),
  sources: dictionary(oneOf('general.log', 'combatlog'), shape({lastLineAt: number})), probe,
  characters: dictionary(characterId, character),
  farm: shape({id: characterId, events: farmEvents}),
  combat: shape({id: characterId, encounters: list(combat)}),
  priceHistory: marketHistory, historyCoverage,
})

// Pre-0.4.10 uploaders send arbitrary section names. Later releases project a fixed list,
// but all preserve recipes by profession. Consume reserved records only here, before storage.
const supplements = {
  bank: ['emptySlots'], bagSlots: ['slots'], bankSlots: ['slots'], bankNames: ['itemNames'], equipQuality: ['quality'],
  guildbank: ['guild', 'viewableTabs', 'tabs'],
  encounterEnd: ['id'], deaths: ['list'], gearAdvice: ['class', 'spec', 'slots'], actionbars: ['bindings'], pet: ['demons'], pvp: ['rankPoints', 'matches', 'season', 'nextReward'],
  travel: ['flights', 'options'], player: ['name'], group: ['group', 'rested'], hello: ['caps'],
  meta: ['hearthCooldown'], stats: ['rangedHitModifier'], legacy: ['earned', 'spent', 'max'],
  exploration: ['zones'], legacyChallenges: ['items'], achievements: ['open', 'openTruncated'],
  auctionPending: ['notices', 'owned', 'lots'], auctionResults: ['items', 'pendingDeposits'],
  ledgerDays: ['from', 'recorded', 'kinds', 'first', 'days', 'unread'],
  guideStep: ['state', 'guide', 'group', 'step', 'total', 'steps'], statistics: ['rows'],
  bossHealth: ['file', 'since', 'rows'], timeLedger: ['file', 'since', 'first', 'rows', 'places', 'quests', 'levels', 'gold'],
  lootLedger: ['file', 'since', 'rows', 'names', 'skipped'], vendors: ['file', 'since', 'rows', 'more', 'skipped'],
  skills: ['other', 'collapsed'], talents: ['specGroups', 'unspentGroups', 'unreadGroups'],
  statsSheet: ['dodge', 'parry', 'block', 'blockValue', 'defense', 'spellPower', 'spellHealing', 'spellCrit', 'hit', 'haste', 'expertise',
    'armorPenetration', 'spellPenetration', 'mainDamage', 'offDamage', 'itemLevel', 'attributeBuffs'],
  rep: ['flags'], currencies: ['currencyDetails', 'currencyCollapsed'], spellbook: ['passive', 'lowRanks', 'future', 'futureTotal'],
  barExtras: ['other', 'stances'], hiddenNow: ['kinds', 'partialBuffs', 'readAt'], readFailures: ['rows'], checked: ['readAt', 'kinds', 'failed'],
  beastTraining: ['readAt', 'pet', 'hidden', 'names', 'rows', 'earlier'],
  stable: ['readAt', 'slots', 'maxSlots', 'nextCost', 'pets'], gearSets: ['usable', 'sets'], titles: ['current', 'known'],
  legacyTrack: ['level', 'levels'], weaponEnchants: ['readAt', 'rows'], petCare: ['name', 'level', 'xp', 'xpNeeded', 'foods', 'changed'],
  completedQuests: ['base', 'gaps'], completedQuestsNew: ['base', 'gaps'], questDetail: ['logged', 'read', 'collapsed', 'rows'],
  mountList: ['total', 'unread', 'rows'], petList: ['total', 'rows'], toyList: ['total', 'of', 'listed', 'rows'], appearances: ['rows'],
  ownfights: ['v', 'fights', 'status', 'reason', 'meter'], mobfights: ['v', 'fights'], bagLayout: ['slots'], bankLayout: ['slots'],
  gearListings: ['v', 'at', 'quick', 'part', 'level', 'seen', 'beaten', 'more', 'unread', 'why', 'load', 'stats', 'texts', 'rows', 'names', 'own', 'ownNames'],
  gearReading: ['at', 'state', 'reason', 'part', 'kept'],
  flightMap: ['total', 'rows'], lockoutDetail: ['rows', 'world'], auctionBids: ['own', 'bids', 'partialHouses'],
}
const standalone = new Set(['travel', 'exploration', 'legacyChallenges', 'auctionPending', 'gearAdvice', 'guildbank', 'deaths', 'ledgerDays', 'guideStep', 'statistics', 'hiddenNow', 'readFailures', 'checked',
  'beastTraining', 'stable', 'gearSets', 'titles', 'legacyTrack', 'weaponEnchants', 'petCare', ...Object.keys(journals), 'bossHealth', 'timeLedger', 'lootLedger', 'vendors'])
const header = shape(capture)
// No released helper keeps gear advice or key bindings natively, so 0.4.35+ must not strip them.
const secondCarrier = new Set(['gearAdvice', 'actionbars', 'pet', 'pvp', 'group', 'bank', 'guildbank', 'hello', 'deaths',
  'bagSlots', 'bankSlots', 'bankNames', 'equipQuality', 'ledgerDays', 'guideStep', 'statistics',
  'skills', 'talents', 'statsSheet', 'rep', 'currencies', 'spellbook', 'barExtras', 'hiddenNow', 'readFailures', 'checked',
  'beastTraining', 'stable', 'gearSets', 'titles', 'legacyTrack', 'weaponEnchants', 'petCare', ...Object.keys(journals), 'bossHealth', 'timeLedger', 'lootLedger', 'vendors'])
// A carrier that extends another kind's native record.
const carrierSection = {group: 'player', bagSlots: 'bags', bankSlots: 'bank', bankNames: 'bank', equipQuality: 'equip',
  statsSheet: 'stats', currencies: 'meta', barExtras: 'actionbars'}
// Names the character behind a shared helper ID. Only the upload boundary reads it (server/namesakes.mjs).
const ownerKey = '!FLK2:owner'.padEnd(121, '_')
const supplementName = kind => ((secondCarrier.has(kind) ? gearPrefix : supplementPrefix) + kind).padEnd(121, '_')
const capKeys = [...capabilities].sort()
function unpackRows(rows, columns, criteria) {
  if (!Array.isArray(rows)) return
  return rows.map(row => {
    if (!Array.isArray(row)) return
    const out = {}
    for (const [i, field] of columns.entries()) {
      if (row[i] != null) out[field] = field === 'criteria' ? unpackRows(row[i], criteria) : row[i]
    }
    return out
  })
}
function unpackSupplement(kind, data) {
  if (unpackHistory[kind]) unpackHistory[kind](data)
  else if (kind === 'legacyChallenges') {
    data.items = unpackRows(data.items, ['id', 'completed', 'criteriaCount', 'criteria', 'date', 'accountWide', 'wasEarnedByMe'],
      ['i', 'done', 'have', 'need', 'id'])
  } else if (kind === 'achievements') {
    data.open = unpackRows(data.open, ['id', 'name', 'category', 'done', 'total', 'criteria', 'criteriaTruncated'],
      ['name', 'have', 'need'])
  } else if (kind === 'completedQuests' || kind === 'completedQuestsNew') {
    let id = 0
    if (Array.isArray(data.gaps) && data.gaps.every(positive)) data.ids = data.gaps.map(gap => (id += gap))
  } else if (kind === 'questDetail') {
    data.rows = unpackRows(data.rows, ['id', 'frequency', 'tagID', 'tag', 'group', 'tracked', 'shareable', 'xp', 'money', 'items', 'choices'])
  } else if (kind === 'auctionResults') {
    data.items = unpackRows(data.items, ['item', 'at', 'status', 'pricePaid', 'deliveredAt'])
  } else if (kind === 'exploration') {
    data.zones = unpackRows(data.zones, ['mapID', 'artID', 'explored'])
    for (const zone of data.zones ?? []) {
      if (!Array.isArray(zone?.explored) || !zone.explored.every(gap => whole(gap) !== undefined)) {
        delete data.zones
        return
      }
      let id = 0
      zone.explored = zone.explored.map(gap => (id += gap))
    }
  } else if (kind === 'bankNames') {
    const names = typeof data.itemNames === 'string' ? data.itemNames.split('|') : []
    data.itemNames = Object.fromEntries(names.map(entry => /^(\d+) (.+)$/s.exec(entry)?.slice(1)).filter(Boolean))
  } else if (kind === 'ledgerDays') {
    // ";" starts the next day and "," the next kind. An empty cell has no entry.
    const kinds = typeof data.kinds === 'string' ? data.kinds.split(',') : []
    const rows = typeof data.days === 'string' ? data.days.split(';').map(row => row.split(',')) : data.days === undefined ? [] : null
    const valid = rows?.every(row => row.length <= kinds.length && row.every(cell => /^(?:-?\d{1,15})?$/.test(cell))) &&
      new Set(kinds).size === kinds.length
    data.days = valid ? rows.map((row, i) => ({day: data.first + i,
      kinds: Object.fromEntries(row.flatMap((cell, k) => cell ? [[kinds[k], Number(cell)]] : []))})).filter(row => Object.keys(row.kinds).length) : null
  } else if (kind === 'hello') {
    const bits = data.caps
    const keys = bits?.length === legacyCapKeys.length ? legacyCapKeys : capKeys
    data.caps = typeof bits === 'string' && bits.length === keys.length && /^[01]+$/.test(bits)
      ? Object.fromEntries(keys.map((key, i) => [key, bits[i] === '1'])) : undefined
  }
}
function restoreSupplement(c, kind, row, name = supplementName(kind)) {
  const meta = header(row)
  const data = row?.data
  const parts = data?.recipes
  if (!positive(meta?.eventTime) || meta.source !== 'general.log' || name !== data?.profession ||
      !Array.isArray(parts) || parts.length !== data.count || !parts.length || parts.length > 66 ||
      !parts.every(p => typeof p?.name === 'string' && p.name.length <= 500)) return
  if (kind === 'gearAdvice' && parts.length > 17) return
  if (kind === 'encounterEnd') {
    if (parts.length !== 1) return
    let end
    try { end = JSON.parse(parts[0].name) } catch { return }
    if (positive(end?.id)) c.encounterEnd = {id: end.id, at: meta.eventTime}
    return
  }
  const section = carrierSection[kind] ?? kind
  const base = kind === 'hello' ? c.client : c.sections?.[section]
  if (kind === 'bank' && (base?.source !== 'general.log' || base.data?.items?.length !== 0)) return
  // A partial capture can only extend its matching native record. Never revive stale data.
  if (base ? base.eventTime !== meta.eventTime || base.lineTime > meta.lineTime : !standalone.has(kind)) return
  if (c.unavailable?.[section]?.eventTime >= meta.eventTime) return
  let decoded
  try { decoded = JSON.parse(parts.map(p => p.name).join('')) } catch { return }
  if (decoded === false && !base && standalone.has(kind)) {
    c.unavailable ??= {}
    c.unavailable[kind] = {...meta, reason: 'collector_unavailable'}
    return
  }
  if (!record(decoded)) return
  if (kind === 'equipQuality') {
    // Pairs of inventory slot and quality for the equipment read at the same moment.
    const quality = new Map(list(tuple(2, positive, itemQuality))(decoded.quality) ?? [])
    for (const row of base.data?.items ?? []) if (quality.has(row[0])) row[2] = {quality: quality.get(row[0]), ...row[2]}
    return
  }
  const selected = pick(decoded, supplements[kind])
  unpackSupplement(kind, selected)
  const extra = kind === 'hello' ? client({data: selected}).data : sections[section](selected)
  if (!extra || !Object.keys(extra).length) return
  if (!base) {
    c.sections ??= {}
    c.sections[kind] = {...meta, data: extra}
    return
  }
  // The old schemas preserve row order but omit some fields inside the rows.
  if (kind === 'auctionResults' && extra.items && base.data.items?.length === extra.items.length) {
    for (const [i, item] of extra.items.entries()) {
      const native = base.data.items[i]
      if (item.item === native.item && item.at === native.at) {
        base.data.items[i] = {...item, ...native}
      }
    }
  }
  if (kind === 'hello' && extra.caps) base.data.caps = {...extra.caps, ...base.data.caps}
  else base.data = {...extra, ...base.data}
}

// One carrier, one complete observation per covered profession. Closed
// windows and the independent bag-tool list can have different clocks.
const craftKey = '!FLK2:craftCooldowns'.padEnd(121, '_')
const craftLabel = value => text(value) && value.length <= 120 && !/[\p{Cc}\p{Cf}|]/u.test(value) ? value : undefined
const craftRow = shape({spell: positive, item: oneOf(15846, 17716), profession: craftLabel, name: craftLabel, remainingSeconds: whole})
const craftScope = row => row.item ? '@tools' : row.profession

// Stamp at the first server boundary. Only server storage can supply a receipt
// on a later read. The addon's FLK1 ordering field is never a timer date.
function craftSnapshot(input, now, stored = false) {
  const {installationId, sequence, complete, rows, coverage} = input?.data ?? {}
  if (installationId !== undefined && (typeof installationId !== 'string' || !/^[a-f0-9]{24}$/.test(installationId))) return
  if (complete !== true || !positive(sequence) || input.source !== 'general.log' ||
      !Array.isArray(rows) || rows.length > 128) return
  if (coverage !== undefined && (!record(coverage) || Object.keys(coverage).length > 16)) return
  const received = stored && input.receipts ? positiveNumber(input.eventTime) : now
  if (!received) return
  const lineTime = positiveNumber(input.lineTime) ?? positiveNumber(input.observedAt) ?? positiveNumber(input.eventTime)
  const receipts = {}, clocks = {}
  for (const [name, clock] of Object.entries(coverage ?? {})) {
    const saved = stored && input.receipts?.[name]
    if (!craftLabel(name) || Object.hasOwn(Object.prototype, name) || !Array.isArray(clock) ||
      !positive(clock[0]) || (!saved && clock[0] > sequence) || clock.length > 3 || (clock[1] != null && !positive(clock[1]))) return
    // The third field is either a reload gap or the original sequence of
    // unchanged rows carried through a targeted cast invalidation.
    if (clock.length === 3 && (!positive(clock[1]) || name === '@tools' ||
      (clock[2] !== 'unknown' && !(positive(clock[2]) && clock[2] < clock[0])))) return
    clocks[name] = clock.slice()
    receipts[name] = {at: positiveNumber(saved?.at) ?? received, lineTime: positiveNumber(saved?.lineTime) ?? lineTime,
      ...(saved?.localEpoch && {localEpoch: saved.localEpoch})}
  }
  const safe = []
  for (const raw of rows) {
    const row = craftRow(raw)
    if (!row || row.remainingSeconds == null || row.remainingSeconds > 30 * 86400 ||
      (raw.item != null ? !row.item || raw.spell != null : !row.profession || !row.spell) ||
      (coverage && (!Object.hasOwn(clocks, craftScope(row)) || clocks[craftScope(row)][2] === 'unknown'))) return
    safe.push(row)
  }
  const data = {complete, sequence, rows: safe}
  if (installationId) data.installationId = installationId
  if (coverage) data.coverage = clocks
  const section = {source: input.source, eventTime: received, lineTime, receipts, data}
  if (stored && input.receipts) {
    if (input.sequences) section.sequences = input.sequences
    if (input.localEpoch) section.localEpoch = input.localEpoch
  }
  return section
}

function craftCarrier(row, now) {
  const parts = row?.data?.recipes
  if (row?.data?.profession !== craftKey || !Array.isArray(parts) || parts.length !== row.data.count ||
      !parts.length || parts.length > 33 || !parts.every(p => typeof p?.name === 'string' && p.name.length <= 500)) return
  try { return craftSnapshot({...header(row), data: JSON.parse(parts.map(p => p.name).join(''))}, now) } catch { return }
}

// Only compare counters from the same SavedVariables store. Keep the prior
// high-water marks across PC switches so A → B → replay A cannot reset the date.
function lastSequence(prior, id) {
  return id === prior?.data?.installationId ? prior?.data?.sequence ?? 0 : prior?.sequences?.[id ?? ''] ?? 0
}
export function newerCraftSequence(entry, prior) {
  return entry?.data?.sequence > lastSequence(prior, entry?.data?.installationId)
}

// A closed window may travel in many newer envelopes. A repeated sequence
// keeps both the original measurement and the time we first received it.
function retainUncovered(next, prior) {
  const coverage = next.data.coverage
  if (!coverage) return true
  const old = prior.data.coverage ?? Object.fromEntries(prior.data.rows.map(row => {
    const line = cooldownSkillLine(row.spell)
    return [craftScope(row), line ? [prior.data.sequence, line] : [prior.data.sequence]]
  }))
  const seen = lastSequence(prior, next.data.installationId)
  for (const [name, clock] of Object.entries(old)) {
    const key = Object.keys(coverage).find(k => k === name || (clock[1] && coverage[k][1] === clock[1]))
    // A tools-only upload cannot acknowledge a missing profession measurement.
    const sameStore = prior.data.installationId === next.data.installationId
    const cutoff = sameStore && coverage[key]?.[2] === 'unknown' ? clock[0] : seen
    if (key && coverage[key][0] > cutoff) {
      const carried = positive(coverage[key][2])
      if (carried && sameStore && carried === (clock[2] ?? clock[0])) {
        next.receipts[key] = prior.receipts[name]
      }
      continue
    }
    const keep = prior.data.rows.filter(row => craftScope(row) === name)
    const rows = key ? next.data.rows.filter(row => craftScope(row) !== key) : next.data.rows
    if (rows.length + keep.length > 128 || (!key && Object.keys(coverage).length >= 16)) return false
    if (key) {
      delete coverage[key]
      delete next.receipts[key]
    }
    coverage[name] = clock
    next.receipts[name] = prior.receipts[name] ?? {at: prior.eventTime, lineTime: prior.lineTime, localEpoch: prior.localEpoch}
    next.data.rows = rows.concat(keep)
  }
  return true
}

export function restoreCraftCooldowns(character, previous, raw, local = false) {
  const now = (local ? performance.timeOrigin + performance.now() : Date.now()) / 1000
  const prior = previous?.sections?.craftCooldowns
  const native = (raw ?? character).sections?.craftCooldowns
  let best = craftSnapshot(prior, now, true)
  for (const entry of [craftSnapshot(native, now, !raw), craftCarrier((raw ?? character).recipes?.[craftKey], now)]) {
    if (!newerCraftSequence(entry, best)) continue
    if (local) {
      entry.localEpoch = performance.timeOrigin
      for (const receipt of Object.values(entry.receipts)) receipt.localEpoch = entry.localEpoch
    }
    if (best) {
      const oldId = best.data.installationId ?? '', id = entry.data.installationId ?? ''
      if (id !== oldId && entry.eventTime < best.eventTime) continue
      if (!retainUncovered(entry, best)) continue
      if (id === oldId) {
        if (best.sequences) entry.sequences = best.sequences
      } else {
        const history = new Map(Object.entries(best.sequences ?? {}))
        history.delete(id)
        history.set(oldId, best.data.sequence)
        entry.sequences = Object.fromEntries([...history].slice(-32))
      }
    }
    best = entry
  }
  if (best) {
    const {skills, bags} = character.sections ?? {}
    const skillsList = skills?.data?.skills
    const roster = Array.isArray(skillsList) && skillsList.filter(s => s?.kind === 'profession')
    // Log order is only for comparing ownership evidence within the same feed.
    // It never affects elapsed seconds or the server receipt date.
    const removed = new Map()
    const remove = (id, time) => {
      if (positiveNumber(time)) removed.set(id, Math.max(removed.get(id) ?? 0, time))
    }
    for (const source of [prior, !raw && native]) {
      for (const [id, time] of Object.entries(source?.removed ?? {})) {
        if (removed.size < 18 && craftLabel(id)) remove(id, time)
      }
    }
    best.data.rows = best.data.rows.filter(row => {
      const line = best.data.coverage?.[craftScope(row)]?.[1] ?? cooldownSkillLine(row.spell)
      const id = row.item ? 'item:' + row.item : 'profession:' + (line ?? row.profession)
      const at = best.receipts[craftScope(row)]?.lineTime ?? best.lineTime ?? best.eventTime
      if (row.item) {
        if ((bags?.lineTime ?? bags?.eventTime) >= at && Array.isArray(bags.data?.items) &&
          !bags.data.items.some(stack => stack?.[0] === row.item && stack[1] > 0)) remove(id, bags.lineTime ?? bags.eventTime)
      } else if (roster && (skills.lineTime ?? skills.eventTime) > at && (!skillsList.length || roster.length) &&
        !roster.some(s => s.rank !== 0 && (line && s.skillLine ? s.skillLine === line : s.name === row.profession))) {
        remove(id, skills.lineTime ?? skills.eventTime)
      }
      return at > (removed.get(id) ?? 0)
    })
    if (removed.size) best.removed = Object.fromEntries(removed)
    character.sections ??= {}
    character.sections.craftCooldowns = best
  } else if (character.sections) delete character.sections.craftCooldowns
  if (character.recipes) delete character.recipes[craftKey]
}

// How often the addon's chat suggestions were shown and opened: [UTC day, kind, shown, opened]. Not character data. Only the
// upload boundary reads it, so it never reaches storage of the character or a tool answer.
// Addons up to 0.4.86 also send `reward` and `bags`. Keep every kind here: one unknown kind drops the whole record.
export const hintKinds = ['off', 'log', 'wipe', 'lost', 'reward', 'bags', 'stuck', 'fight', 'improve', 'sell', 'cap', 'level', 'quests',
  'craft', 'week']
const hintKey = '!FLK2:hintUse'.padEnd(121, '_')
const hintCount = value => whole(value) <= 999 ? value : undefined
const hintRows = every(tuple(4, positive, oneOf(...hintKinds), hintCount, hintCount), 60, 1)
function readHintUse(row) {
  const parts = row?.data?.recipes
  if (!Array.isArray(parts) || !parts.length || parts.length > 8 || !parts.every(p => typeof p?.name === 'string' && p.name.length <= 500)) return
  try { return hintRows(JSON.parse(parts.map(p => p.name).join('')).rows) } catch { return }
}

// Local MCP reads the helper's unprojected recipes. Consume the same reserved
// record there, too, so it cannot appear as a profession.
export function restoreLocalGearAdvice(character) {
  restoreRecipeColors(character)
  restoreCraftCooldowns(character)
  if (character) delete character.logins
  if (character?.recipes) {
    delete character.recipes[ownerKey]
    delete character.recipes[hintKey]
  }
  for (const kind of secondCarrier) {
    const key = supplementName(kind)
    const row = character?.recipes?.[key]
    if (!row) continue
    restoreSupplement(character, kind, row)
    delete character.recipes[key]
  }
  reconcileHidden(character)
}

// Same owner, encounter ID and one-minute window as CombatHistory.add_threat.
export function closestEncounter(encounters, summary) {
  if (!summary) return
  return encounters?.filter(e => e.id === summary.id && Math.abs(e.eventTime - summary.at) <= 60)
    .sort((a, b) => Math.abs(a.eventTime - summary.at) - Math.abs(b.eventTime - summary.at))[0]
}
const oldThreat = shape({id: positive, at: positive, maxPct: number, aggroCount: whole, samples: positive})
export function projectLive(value) {
  const doc = liveDocument(value)
  for (const [id, c] of Object.entries(doc?.characters ?? {})) {
    const raw = value.characters[id]
    restoreRecipeColors(c, raw)
    restoreCraftCooldowns(c, null, raw)
    const legacyHello = '!FLK1:hello'.padEnd(121, '_')
    if (raw.recipes?.[legacyHello]) restoreSupplement(c, 'hello', raw.recipes[legacyHello], legacyHello)
    for (const kind of Object.keys(supplements)) {
      if ((kind === 'player' || kind === 'group' || kind === 'encounterEnd') && id !== doc.currentCharacter) continue
      const row = raw.recipes?.[supplementName(kind)]
      if (row) restoreSupplement(c, kind, row)
    }
    reconcileHidden(c)
    const claim = readClaim(raw.recipes?.[ownerKey], {...c, logins: raw.logins})
    if (claim) c.claim = claim
    const hintUse = readHintUse(raw.recipes?.[hintKey])
    if (hintUse) c.hintUse = hintUse
    if (c.sections?.guildbank) mergeGuildBank(c.sections)
    if (c.sections?.bank) {
      // Filtering malformed pairs must never manufacture a verified empty bank.
      if (raw.sections.bank.data.items?.length !== c.sections.bank.data.items?.length) delete c.sections.bank
      else mergeBank(c.sections)
    }
    // Before 0.4.10 the owner summary arrives as a section. The combat log can flush separately.
    const summary = raw.sections?.threat
    const t = summary?.source === 'general.log' && oldThreat(summary.data)
    if (t && Object.keys(t).length === 5 && t.maxPct >= 0 && t.maxPct <= 100) {
      const match = doc.combat?.id === id && closestEncounter(doc.combat.encounters, t)
      if (match) match.threat ??= pick(t, ['maxPct', 'aggroCount', 'samples'])
      else c.pendingThreat = t
    }
    // The pet collector has one fixed reason for this status. Strict helpers only retain the status.
    for (const pet of [c.sections?.pet?.data, c.sections?.pet?.data?.lastSeen]) {
      if (pet?.talents?.status === 'unavailable') pet.talents.reason ??= 'no pet talent API'
    }
  }
  return doc
}

export const projectMarket = shape({
  version: number, generation: number,
  scans: dictionary(characterId, sectionRecords({ahScan: scan, ahScanNeutral: scan})),
  priceHistory: marketHistory, historyCoverage,
})

// SavedVariables and addon lookup data use separate documents from live captures.
const keys = key => typeof key === 'string' && key.length > 0 && key.length <= 256
const keyed = project => dictionary(keys, project)
const numeric = project => dictionary(itemKey, project)
const names = keyed(text)
const numbers = keyed(number)
const ids = list(number)
const strings = list(text)
const maybeText = nullable(text), maybeNumber = nullable(number)
const savedSlot = shape({slot: number, id: maybeNumber, count: maybeNumber, enchant: maybeNumber,
  why: text, ...itemDetail})
const inventory = dictionary(key => /^-?\d{1,4}$/.test(key), list(savedSlot))
const savedVendor = numeric(tuple(1, maybeNumber, maybeNumber, maybeNumber))
const savedRecipes = shape({source: text, ahScan: scan, ahScanNeutral: scan, vendor: savedVendor, itemNames: names, itemNamesZh: names,
  professions: keyed(shape({name: text, nameZh: maybeText, rank: number, max: number, skillLine: number, observedAt: maybeNumber, complete: boolean,
    learnedCount: number, windowCount: number, recipes: list(shape({spell: number, name: maybeText,
      nameZh: maybeText, item: maybeNumber, min: maybeNumber, max: maybeNumber, mats: list(stack)}))}))})
const attuneStep = shape({id: text, type: text, name: text, location: maybeText, wowhead: maybeNumber,
  nameZh: text, locationZh: text, count: number, have: number, cost_copper: number})
const savedContext = shape({
  full_name: list(oneOf('bags', 'questie', 'ledger', 'bindings', 'attune', 'reputation', 'runs')),
  saved_at: shape(Object.fromEntries(['ledger', 'bindings', 'attune', 'reputation', 'runs', 'nit'].map(key => [key, text]))),
  money: maybeNumber, bindings: numeric(shape(Object.fromEntries(['bags', 'bank', 'mail', 'equipped']
    .map(key => [key, shape({bound: number, unbound: number, unknown: number})])))),
  ledger: shape({entries: list(shape({kind: text, t: number, gold_copper: number, item: number, qty: number, item_name: text,
    quest: number, source: oneOf('purchase', 'sell', 'buyback')})), daily: keyed(numbers),
    observed_from: maybeNumber, unreadable_archives: number, other_entries: number}),
  attune: list(shape({id: text, name: text, nameZh: maybeText, group: maybeText, percent: number,
    next: list(attuneStep), key_items: ids, hidden_in_addon: boolean})),
  reputation: list(shape({id: number, name: text, value: number, standing: number, min: number, max: maybeNumber})),
  runs: shape({entries: list(shape({enter: number, leave: number, instance: maybeText, counts_toward_window: boolean, observed: boolean})),
    window: shape({entries: number, minutes_until_next_slot: maybeNumber, complete: boolean}),
    unattributed_until: maybeNumber, owner_observation_at: maybeNumber}),
})
const savedScan = nullable(shape({at: number, house, prices: numeric(
  tuple(2, maybeNumber, maybeNumber, maybeNumber, number, scanDepth))}))
const knowledge = shape({spells: list(shape({ids, name: text, nameZh: maybeText, level: maybeNumber})),
  rotations: keyed(ids), ranks: numeric(shape({points: maybeNumber, cumulative: maybeNumber})),
  raids: keyed(shape({items: ids})), petAbilities: keyed(list(shape({key: text, name: text, ranks: ids}))),
  encountersZh: names, sources: keyed(names)})
const readiness = sectionRecords({equip: sections.equip, pet: sections.pet, stats: sections.stats})
const savedCharacter = shape({id: characterId, name: text, job: maybeText, level: maybeNumber, copper: maybeNumber, cashSource: oneOf('SavedVariables:BagBrother', 'SavedVariables:ForeverLink identity'), cashAt: text,
  levelSource: oneOf('SavedVariables:BagBrother', 'SavedVariables:ForeverLink identity'), levelAt: text,
  race: maybeText, faction: maybeText, equipment: list(savedSlot), bags: inventory, bank: inventory,
  questieCompleted: nullable(ids), savedRecipes: nullable(savedRecipes), market: nullable(characterId),
  auctionMarket: nullable(characterId), postingAccount: characterId, context: savedContext, readiness})
export const projectSnapshot = shape({
  version: number, generation: number, region: text, savedUTC: names, characters: list(savedCharacter),
  markets: dictionary(characterId, dictionary(key => /^(?:gr:)?[0-9:]+$/.test(key), shape({copper: number, scanDay: maybeText}))),
  auctionScans: dictionary(characterId, shape({faction: savedScan, neutral: savedScan})),
  auctionHistory: dictionary(characterId, numeric(list(tuple(2, number, number, maybeNumber, maybeNumber)))),
  auctionPostings: dictionary(characterId, numeric(list(tuple(3, number, number, number)))),
  auctionItems: shape({vendor: savedVendor, itemNames: names, itemNamesZh: names}),
  talentTrees: keyed(list(shape({name: text, nameEn: text, nodes: keyed(tuple(3, number, number, number))}))),
  goals: shape({gold_target_copper: number, hours_per_day: number, deadline: text, priorities: strings,
    raid_dates: list(value => text(value) ?? shape({date: text, instance: text})(value))}),
  staticSources: names, factions: names, factions_en: names, knowledge,
  rep_npcs: numeric(shape({name: text, map: value => number(value) ?? text(value), x: number, y: number, place: text})),
  rep_quests: list(shape({ids, faction: number, level: maybeNumber, side: maybeText, start: ids, finish: ids,
    requirements: list(shape({item: maybeNumber, nameZh: text, qty: number})), rep: numeric(number)})),
  quest_rewards: numeric(shape({choice_count: number, items: ids})),
})

const questRefs = shape({npc: ids, obj: ids, item: ids})
const quest = shape({n: text, zn: text, l: number, rl: number, r: number, c: number, z: text, nx: number,
  repeatable: boolean, maxl: number, rp: list(tuple(2, number, number)), p1: ids, pg: ids, ex: ids,
  o: text, zo: text, s: questRefs, f: questRefs})
const entity = shape({n: maybeText, zn: text, at: tuple(3, text, maybeNumber, maybeNumber), t: number})
const enchant = {name: maybeText, nameZh: text, spell: number, slot: maybeText}
const catalogNames = shape({
  ...Object.fromEntries(['items', 'quests', 'spells', 'skills', 'recipeAliases', 'recipes', 'professions',
    'places', 'maps', 'instances', 'factionIds', 'bosses', 'labels', 'gearSources', 'legacyTrees'].map(key => [key, names])),
  // read_names groups file timestamps by addon. Keep the most recent stamp without storing paths.
  sources: keyed(value => {
    if (!record(value)) return text(value)
    let latest = 0
    for (const at of Object.values(value)) {
      if (typeof at === 'string' && /^\d{4}-\d\d-\d\dT/.test(at)) latest = Math.max(latest, Date.parse(at) || 0)
    }
    return latest ? {latest: new Date(latest).toISOString()} : undefined
  }),
  enchants: numeric(shape({...enchant, variants: keyed(shape(enchant))})), enchantSlots: strings, classTalents: keyed(numbers),
})
const gear = shape({version: number, as_of: text, generation: number, items: numeric(tuple(7, text, maybeNumber,
  maybeNumber, maybeNumber, number, number, text, maybeText, maybeNumber, maybeNumber)),
  rank: keyed(keyed(keyed(list(tuple(2, number, number)))))})
const itemSets = numeric(shape({name: text, nameZh: text, items: ids, verified: boolean, source: text,
  bonuses: list(tuple(2, positiveNumber, text))}))
export const projectCatalog = shape({
  version: number, generation: number, source: text, build: maybeText, as_of: maybeText,
  quests: numeric(quest), npcs: numeric(entity), objects: numeric(entity),
  items: numeric(shape({n: maybeText, zn: text, d: ids})), zonesZh: names, names: catalogNames, gear: nullable(gear), itemSets,
})
