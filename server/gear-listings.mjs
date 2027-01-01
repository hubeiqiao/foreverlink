// Gear in the player's own auction house scan, with the stats the game gives each random suffix, and the gear worn and
// carried at that moment (record gearListings, docs/OLD-HELPERS.md). Compares stats, never a made-up stat weight.
import {primaryStat} from './enchant-effects.mjs'
import {steps} from './player-steps.mjs'

// 0.4.71 has it too, but loses the gear when DungeonsForeverProf reads the same scan first.
export const GEAR_LISTINGS_ADDON = '0.4.74'
const DAY = 86400, MOST_BYTES = 10_000
const PLACES = ['HEAD', 'NECK', 'SHOULDER', 'CLOAK', 'CHEST', 'WAIST', 'LEGS', 'FEET', 'WRIST', 'HAND', 'FINGER', 'TRINKET', 'WEAPON',
  'WEAPONMAINHAND', 'WEAPONOFFHAND', '2HWEAPON', 'HOLDABLE', 'SHIELD', 'RANGED', 'RELIC']
const SLOTS = {HEAD: ['head', '头部', 1], NECK: ['neck', '项链', 2], SHOULDER: ['shoulder', '肩部', 3], CHEST: ['chest', '胸部', 5],
  WAIST: ['waist', '腰部', 6], LEGS: ['legs', '腿部', 7], FEET: ['feet', '脚', 8], WRIST: ['wrist', '手腕', 9], HAND: ['hands', '手', 10],
  FINGER: ['finger', '戒指', 11, 12], TRINKET: ['trinket', '饰品', 13, 14], CLOAK: ['back', '披风', 15], RANGED: ['ranged', '远程', 18], RELIC: ['ranged', '远程', 18]}
const WEAPONS = {0: 'one-handed axe', 1: 'two-handed axe', 2: 'bow', 3: 'gun', 4: 'one-handed mace', 5: 'two-handed mace', 6: 'polearm', 7: 'one-handed sword',
  8: 'two-handed sword', 10: 'staff', 13: 'fist weapon', 15: 'dagger', 16: 'thrown', 18: 'crossbow', 19: 'wand', 20: 'fishing pole'}
const ARMOR = {1: 'cloth', 2: 'leather', 3: 'mail', 4: 'plate'}

// "id,suffix,price,count,itemLevel,needs,place,class,subclass,tooltip read,stat:value ...,text=number ..."
const CELL = /^([1-9]\d{0,8}),(-?\d{1,10}),(\d{0,12}),(\d{0,9}),(\d{1,5}),(\d{1,4}),([A-Z0-9]+),([24]),(\d{1,2}),([01]),([^,]*),([^,]*)$/
function readRows(text, names, data, own) {
  if (text === '') return names === '' ? [] : undefined
  const rows = text.split(';'), labels = names.split(';'), stats = data.stats ? data.stats.split(',') : []
  if (rows.length !== labels.length || rows.length > 400) return
  const out = rows.map((row, i) => {
    const where = own ? /^(\d{1,2}|b|k),/.exec(row)?.[1] : undefined
    const cell = own && !where ? null : CELL.exec(own ? row.slice(where.length + 1) : row)
    if (!cell || !PLACES.includes(cell[7]) || !own && !(cell[3] > 0 && cell[4] > 0)) return
    const amounts = cell[11].split(' ').filter(Boolean), effects = cell[12].split(' ').filter(Boolean).map(pair => pair.split('='))
    if (!amounts.every(pair => /^\d+:-?\d+(?:\.\d+)?$/.test(pair)) || !effects.every(([key, value = '0', ...rest]) => /^\d+$/.test(key) && /^\d+(?:\.\d+)?$/.test(value) && !rest.length)) return
    for (const [i, pair] of amounts.entries()) amounts[i] = pair.split(':').map(Number)
    if (!amounts.every(([key]) => stats[key - 1]) || !effects.every(([key]) => typeof data.texts[key - 1] === 'string')) return
    return {item: Number(cell[1]), suffix: Number(cell[2]), name: labels[i], ...(own ? {where: Number(where) || where} : {price: Number(cell[3]), count: Number(cell[4])}),
      itemLevel: Number(cell[5]), needs: Number(cell[6]), place: cell[7], weapon: cell[8] === '2', sub: Number(cell[9]), read: cell[10] === '1',
      stats: Object.fromEntries(amounts.map(([key, value]) => [stats[key - 1], value])),
      texts: effects.map(([key, value]) => value === undefined ? data.texts[key - 1] : data.texts[key - 1].replace('#', () => value))}
  })
  return out.every(Boolean) ? out : undefined
}
export function readGearListings(data) {
  const rows = readRows(data.rows, data.names, data), own = readRows(data.own, data.ownNames, data, true)
  return rows && own ? {rows, own} : undefined
}

// The upload boundary. One unreadable row makes the row numbers of the names wrong, so nothing is kept in part.
export function gearListingsData(value) {
  const count = n => Number.isSafeInteger(n) && n >= 0 && n < 1e6
  const line = (text, most) => typeof text === 'string' && text.length <= most && !/[\p{Cc}|]/u.test(text)
  if (value?.v !== 1 || !(Number.isSafeInteger(value.at) && value.at > 1e9 && value.at < 1e11) ||
      !['level', 'seen', 'beaten', 'more', 'unread'].every(key => count(value[key])) ||
      !['rows', 'names', 'own', 'ownNames'].every(key => line(value[key], 16384)) || !line(value.stats, 4096) || !/^[a-z0-9_,]*$/.test(value.stats)) return
  // The addon's Lua writes an empty list and an empty table alike.
  const texts = Array.isArray(value.texts) ? [...value.texts] : value.texts && typeof value.texts === 'object' && !Object.keys(value.texts).length ? [] : null
  if (!texts || texts.length > 300) return
  // Game tooltips can hold line breaks and color codes. An effect text stands alone, so clean it instead of losing the scan.
  for (const [i, text] of texts.entries()) if (typeof text === 'string') texts[i] = text.replace(/\|c(?:n[^:|]*:|[0-9a-f]{8})|\|[nr]|[\p{Cc}|]+/giu, ' ')
  if (!texts.every(text => line(text, 1000))) return
  if (value.part !== undefined && !(Number.isInteger(value.part) && value.part > 0 && value.part < 100)) return
  const {v, at, part, level, seen, beaten, more, unread, why, load, stats, rows, names, own, ownNames} = value
  const data = {v, at, ...(value.quick === 1 ? {quick: 1} : {}), ...(part ? {part} : {}), level, seen, beaten, more, unread,
    ...(typeof why === 'string' && /^[a-z]{1,12}:\d{1,6}(?:,[a-z]{1,12}:\d{1,6}){0,11}$/.test(why) ? {why} : {}),
    ...(typeof load === 'string' && /^\d{1,7}(?:,\d{1,7}){3}$/.test(load) ? {load} : {}), stats, texts, rows, names, own, ownNames}
  return readGearListings(data) ? data : undefined
}

// Why listings stayed unread, from addon records that count the causes. The largest known one is named.
const UNREAD = {
  list: 'The auction house window was closed or the list changed before the game gave most of them. Next time keep the auction house window open for a few minutes after the scan ends.',
  time: 'The game loaded those items too slowly, and the addon stopped at its limit of 5 minutes.',
  silent: 'The addon asked for those items several times, but the game did not answer.',
  refused: 'The game has no data for most of those items.',
  nolink: 'The game did not give the link or stats of most of them, although the items were loaded.',
  error: 'Reading most of them failed because of an error in the addon.',
  left: 'A logout or /reload cut the reading short.',
}
UNREAD.info = UNREAD.nolink
function unreadCause(why) {
  const [code] = (why ?? '').split(',').map(pair => pair.split(':')).filter(([code]) => Object.hasOwn(UNREAD, code)).sort((a, b) => b[1] - a[1])[0] ?? []
  return UNREAD[code]
}

// How far the addon got with the gear of one scan (record gearReading).
export function gearReadingData(value) {
  const {at, state, reason, part, kept} = value ?? {}
  if (!(Number.isSafeInteger(at) && at > 1e9 && at < 1e11) || !['reading', 'paused', 'left', 'lost', 'failed', 'done'].includes(state)) return
  return {at, state, ...(['reload', 'logout', 'combat', 'closed', 'changed', 'unreadable'].includes(reason) ? {reason} : {}),
    ...(Number.isInteger(part) && part >= 0 && part < 100 ? {part} : {}), ...(kept === 1 ? {kept} : {})}
}
const QUIET = 1800
// Why the item stats of this scan are missing, and whether the addon still goes on by itself. Full scans are at least
// 15 minutes apart, so a report from up to then before the prices belongs to the same scan.
function gearProgress(character, scanAt, now) {
  const section = character?.sections?.gearReading, data = section?.data
  if (!data || !(data.at > scanAt - 900) || data.state === 'done') return
  const {state, reason, part, kept} = data, when = new Date(section.eventTime * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
  if (state === 'reading') {
    const before = {reload: ' A /reload interrupted it before, and it went on.', logout: ' A logout interrupted it before, and it went on at the next login.'}[reason] ?? ''
    return now - section.eventTime < QUIET ? {goesOn: true, text: `The addon was still reading its item stats at ${when}.${before}`}
      : {text: `The addon was reading its item stats at ${when}, and no end was reported since.${before} The game may have closed without a normal logout.`}
  }
  if (state === 'paused') return {goesOn: true, text: `Reading its item stats was paused because this character was in combat at ${when}. It goes on by itself after the fight.`}
  if (state === 'left') return {goesOn: kept === 1, text: `Reading its item stats stopped at ${when}, when you logged out or typed /reload. ` +
    (kept ? 'The addon kept the list and goes on by itself when this character is in the game again.' : 'The addon could not keep the list.')}
  if (state === 'failed') return {text: `Reading its item stats stopped at ${when} because of an error in the addon.`}
  const after = part === undefined ? 'before the list was read' : `after ${part}% of the list was read`
  return {text: (reason === 'closed' ? `The auction house window was closed ${after}` : reason === 'changed' ? `The list of auctions changed ${after}`
    : `Too many listings could not be read (stopped ${after})`) + `, at ${when}, so there are no item stats.`}
}

// The addon sends this once per scan. A restarted helper no longer has it, so the newest one stays.
export function keepGearListings(sections, previous) {
  if (previous && !(sections.gearListings?.data?.at >= previous.data?.at)) sections.gearListings = previous
}

const SCHOOLS = {fire: '火焰', frost: '冰霜', shadow: '暗影|阴影', arcane: '奥术', nature: '自然', holy: '神圣'}
const MAGIC = '(?:all )?(?:magical )?(?:spells|spell damage)(?: and (?:magical )?effects)?'
// Equip lines and "+N" lines in English and Chinese. What none of these names is shown as the game's own text, never as a number.
const EFFECTS = [
  [/^\+?(\d+) (?:spell power|damage and healing spells|spell damage and healing)$/i, 'spell_power'], [/^\+?(\d+) ?(?:点)?法术(?:强度|能量|伤害和治疗)$/, 'spell_power'],
  [new RegExp(`^increases (?:spell )?damage and healing done by ${MAGIC} by up to (\\d+)$`, 'i'), 'spell_power'],
  [/^(?:increases|improves) (?:your )?spell power by (\d+)$/i, 'spell_power'],
  [/^提高(?:所有)?法术和(?:魔法)?效果所造成的(?:伤害和治疗|治疗和伤害)效果,?最多(\d+)点$/, 'spell_power'], [/^法术强度提高(\d+)点$/, 'spell_power'],
  [/^\+?(\d+) (?:damage spells|spell damage)$/i, 'spell_damage'], [/^\+?(\d+) ?法术伤害$/, 'spell_damage'],
  [new RegExp(`^increases (?:spell )?damage done by ${MAGIC} by up to (\\d+)$`, 'i'), 'spell_damage'],
  [/^\+?(\d+) (?:healing spells|healing|spell healing)$/i, 'healing'], [/^\+?(\d+) ?(?:治疗法术|治疗效果|法术治疗)$/, 'healing'],
  [new RegExp(`^increases healing done by ${MAGIC} by up to (\\d+)$`, 'i'), 'healing'], [/^提高(?:所有)?法术和(?:魔法)?效果所造成的治疗效果,?最多(\d+)点$/, 'healing'],
  ...Object.entries(SCHOOLS).flatMap(([school, zh]) => [
    [new RegExp(`^\\+?(\\d+) ${school} (?:spell )?damage$`, 'i'), school + '_damage'],
    [new RegExp(`^increases damage done by ${school} spells and effects by up to (\\d+)$`, 'i'), school + '_damage'],
    [new RegExp(`^\\+?(\\d+) ?(?:${zh})(?:法术)?伤害$`), school + '_damage'],
    [new RegExp(`^提高(?:${zh})法术和(?:魔法)?效果所造成的伤害,?最多(\\d+)点$`), school + '_damage']]),
  [/^improves your chance to hit with spells by (\d+)%$/i, 'spell_hit_percent'], [/^improves your chance to hit by (\d+)%$/i, 'hit_percent'],
  [/^improves your chance to get a critical strike with spells by (\d+)%$/i, 'spell_crit_percent'], [/^improves your chance to get a critical strike by (\d+)%$/i, 'crit_percent'],
  [/^使你的法术击中(?:敌人)?的几率提高(\d+)%$/, 'spell_hit_percent'], [/^使你(?:的)?击中目标的几率提高(\d+)%$/, 'hit_percent'],
  [/^使你的法术造成(?:致命一击|爆击|暴击)的几率提高(\d+)%$/, 'spell_crit_percent'], [/^使你造成(?:致命一击|爆击|暴击)的几率提高(\d+)%$/, 'crit_percent'],
  [/^\+?(\d+) attack power$/i, 'attack_power'], [/^\+?(\d+) ranged attack power$/i, 'ranged_attack_power'], [/^\+?(\d+) ?(?:点)?攻击强度$/, 'attack_power'],
  [/^\+?(\d+) ?(?:点)?远程攻击强度$/, 'ranged_attack_power'], [/^restores (\d+) mana per 5 sec$/i, 'mana_per_5'], [/^每5秒(?:恢复|回复)(\d+)点法力值$/, 'mana_per_5'],
]
const ALIASES = {spell_healing_done: 'healing', power_regen0: 'mana_per_5', mana_regeneration: 'mana_per_5'}
function parseEffect(text) {
  if (/^(?:use|chance on hit)\s*:|^(?:使用|击中时可能)\s*[：:]/i.test(text)) return
  const plain = text.replace(/^(?:equip|装备)\s*[：:]\s*/i, '').replace(/，/g, ',').replace(/[.。]\s*$/, '').trim()
  for (const [pattern, stat] of EFFECTS) {
    const match = pattern.exec(plain)
    if (match) return [stat, Number(match[1])]
  }
}

const add = (into, from, sign = 1) => {
  for (const [key, value] of Object.entries(from)) into[key] = Math.round(((into[key] ?? 0) + sign * value) * 10) / 10
  return into
}
const present = stats => Object.fromEntries(Object.entries(stats).filter(([, value]) => value))
const DAMAGE = ['spell_power', 'spell_damage', ...Object.keys(SCHOOLS).map(school => school + '_damage')]

// The tooltip decides about spell and healing amounts. The game's stat function does not name the school of its damage.
function readStats(row) {
  const texts = {}, effects = [], stats = {}
  for (const text of row.texts) {
    const found = parseEffect(text)
    if (found) texts[found[0]] = (texts[found[0]] ?? 0) + found[1]
    else effects.push(text)
  }
  // Damage of one school can come back as general spell power. The same amount without its own line is that damage.
  const schoolOnly = !texts.spell_power && !texts.spell_damage && Object.keys(SCHOOLS).some(school => texts[school + '_damage'] === row.stats.spell_power)
  for (const [key, value] of Object.entries(row.stats)) {
    if (key === 'spell_power' && schoolOnly) continue
    const name = ALIASES[key] ?? key
    if (key === 'spell_damage_done') {
      if (!DAMAGE.some(stat => texts[stat] || stat === 'spell_power' && row.stats.spell_power)) stats.spell_damage_school_unknown = value
    } else if (name !== 'healing' || !texts.healing && !texts.spell_power && !row.stats.spell_power) stats[name] = value
  }
  for (const [key, value] of Object.entries(texts)) stats[key] = Math.max(stats[key] ?? 0, value)
  return {...row, stats, effects}
}

const TREES = {MAGE: ['arcane', 'fire', 'frost'], WARLOCK: ['shadow', 'shadow', null], PRIEST: ['healing', 'healing', 'shadow'], SHAMAN: ['nature', 'melee', 'healing'],
  PALADIN: ['healing', 'melee', 'melee'], DRUID: [null, 'melee', 'healing']}
function sortRule(job, talents, worn) {
  const trees = talents?.groups?.find(group => group.group === talents.active)?.trees ?? []
  const points = trees.length === 3 ? trees.map(tree => tree.points ?? 0) : [], best = Math.max(0, ...points)
  const clear = best > 0 && points.filter(value => value === best).length === 1
  const primary = primaryStat(job, talents)
  const sum = (stats, keys) => keys.reduce((total, key) => total + (stats[key] ?? 0), 0)
  const melee = why => ({score: stats => stats[primary] ?? 0, text: primary, why, dps: job !== 'DRUID' && job !== 'HUNTER', primary})
  if (!TREES[job]) return melee('the main attribute of this class')
  const focus = clear ? TREES[job][points.indexOf(best)] : undefined
  if (focus === 'melee') return melee('the talent tree with the most points')
  if (focus === 'healing') return {score: stats => sum(stats, ['spell_power', 'healing']), text: 'healing plus spell power', why: 'the talent tree with the most points', primary}
  if (!clear && !['MAGE', 'WARLOCK', 'PRIEST'].includes(job) && !worn.some(row => sum(row.stats, [...DAMAGE, 'healing']))) return melee('the main attribute of this class, because no talent tree leads')
  const keys = ['spell_power', 'spell_damage', ...(focus ? [focus + '_damage'] : [])]
  return {score: stats => sum(stats, keys), primary, text: focus ? `${focus} spell damage (spell power plus ${focus} damage)` : 'spell damage for every school',
    why: clear ? 'the talent tree with the most points' : 'no talent tree leads'}
}

const typeOf = row => row.weapon ? WEAPONS[row.sub] : row.place === 'HOLDABLE' ? 'held in off hand' : row.place === 'SHIELD' ? 'shield' : ARMOR[row.sub]
const cjk = /[\u3400-\u9fff]/

const gearScan = ['auction_scan:faction', 'auction_scan:gear']

// The scanned gear against what is worn, or the one step that is missing.
export function auctionGear({character, job, version, db, args = {}, now, needsUpdate, scan}) {
  const section = character?.sections?.gearListings, data = section?.data
  // The addon sends an empty record instead of a list that is over the size limit.
  const tooLarge = character?.unavailable?.gearListings
  if (!data && tooLarge && now - tooLarge.eventTime <= DAY) {
    return {status: 'unknown', tooLarge: true, scannedAt: new Date(tooLarge.eventTime * 1000).toISOString(),
      step: 'The last full scan was read, but its gear list was too large to send. Scanning again now will most likely give the same result. Prices from the scan are not affected: use economy view history or inventory for one item.'}
  }
  // The prices of a scan arrive at once. Its item stats follow over minutes, and only for the character that scanned.
  if (!(data && now - data.at <= DAY) && !needsUpdate && scan?.code === 'arrived') {
    const progress = scan.sibling ? undefined : gearProgress(character, scan.at, now)
    if (progress) return {status: 'unknown', step: `Your scan from ${scan.when} arrived with prices. ${progress.text} The prices work now: use economy view history or inventory for one item. ` +
      (progress.goesOn ? 'For the stats: do not scan again. Stay logged in and out of combat for about 5 minutes, then ask again.' + steps('gear_reading')
        : 'For the stats: Run a full scan at a faction auction house and stay logged in for 5 minutes after it ends, out of combat.' + steps(...gearScan))}
    return {status: 'unknown', step: (scan.sibling ? `The scan from ${scan.when} came from another of your characters, with prices only. Item stats need a scan by this character.`
      : `Your scan from ${scan.when} arrived with prices, but its item stats did not. Reading them continues after the scan and stops on /reload, logout or combat.`) +
      ' The prices work now: use economy view history or inventory for one item. For the stats: Run a full scan at a faction auction house and stay logged in for 5 minutes after it ends, out of combat and without /reload.' + steps(...gearScan)}
  }
  if (!data || !(data.at <= now + 300 && now - data.at <= DAY)) {
    return {status: 'unknown', ...(data ? {scannedAt: new Date(data.at * 1000).toISOString()} : {}), ...(needsUpdate && !data ? {addonUpdate: true} : {}),
      step: needsUpdate && !data ? `Item stats and random suffixes need ForeverLink addon ${GEAR_LISTINGS_ADDON} or later${version ? ` (loaded: ${version})` : ''}. ${version ? 'Update the addon, restart the game' : 'Log in first'}, then run a full scan at a faction auction house.` + steps(version ? 'update_addon' : 'login', ...gearScan)
        : `${data ? 'The newest scan with item stats is over 24 hours old.' : 'No scan with item stats has arrived yet.'} Run a full scan at a faction auction house and stay logged in for 5 minutes after it ends, without /reload.` + steps(...gearScan)}
  }
  const zh = args.lang === 'zh', listings = readGearListings(data)
  const listed = listings.rows.map(readStats), own = listings.own.map(readStats)
  // What is worn now, with the stats read at the scan. A piece equipped since then has only its captured stats.
  const equipped = character.sections.equip
  const worn = new Map(own.filter(row => typeof row.where === 'number').map(row => [row.where, row]))
  if (equipped?.data?.items && !(character.unavailable?.equip?.eventTime >= equipped.eventTime)) {
    const known = [...own]
    worn.clear()
    for (const [slot, item, detail] of equipped.data.items) {
      const suffix = detail?.suffixID ?? 0
      const at = known.findIndex(row => row.item === item && row.suffix === suffix)
      const place = String(detail?.equipLoc ?? '').replace('INVTYPE_', '')
      if (slot === 4 || slot === 19 || !(item > 0)) continue
      worn.set(slot, at >= 0 ? {...known.splice(at, 1)[0], where: slot}
        : readStats({item, suffix, name: detail?.displayName ?? detail?.name ?? `item ${item}`, where: slot, place, weapon: slot >= 16 && place !== 'HOLDABLE' && place !== 'SHIELD',
          sub: detail?.subclass, read: false, stats: detail?.stats ?? {}, texts: [], itemLevel: detail?.itemLevel ?? 0}))
    }
  }
  const rule = sortRule(job, character.sections.talents?.data, [...worn.values()])
  const gain = (a, b) => rule.score(a) - rule.score(b)
  const change = (to, from) => present(add(add({}, to), from, -1))
  const name = row => {
    const english = !zh && cjk.test(row.name) && (db?.foreverItems?.[row.item]?.name ?? db?.items?.[row.item]?.n)
    return english && !cjk.test(english) ? {name: english, inGameName: row.name} : {name: row.name}
  }
  const facts = row => ({item: row.item, ...(row.suffix ? {suffix: row.suffix} : {}), ...name(row), ...(typeOf(row) ? {type: typeOf(row)} : {}),
    ...(row.price ? {price: row.price, count: row.count} : {}), ...(row.needs ? {requiredLevel: row.needs} : {}), itemLevel: row.itemLevel || null,
    ...(row.effects.length ? {effects: row.effects} : {}), ...(row.read ? {} : {effectsUnread: true})})
  const perPoint = (price, points) => price && points > 0 ? {copperPerPoint: Math.round(price / points)} : {}
  const order = (a, b) => b.gain - a.gain || (b.change[rule.primary] ?? 0) - (a.change[rule.primary] ?? 0) || (a.cost ?? 0) - (b.cost ?? 0) || a.key.localeCompare(b.key)
  const wanted = args.slot && String(args.slot).toLowerCase().replace(/^ring$/, 'finger').replace(/^cloak$/, 'back')
  const limit = Math.min(10, Math.max(1, args.limit ?? 5))

  const groups = new Map()
  for (const row of listed) {
    const slot = SLOTS[row.place]
    if (!slot || wanted && wanted !== slot[0] && wanted !== slot[1]) continue
    // Of two rings or trinkets, the one with less of the sorted stat gives way.
    const current = slot.slice(2).map(id => worn.get(id) ?? null).sort((a, b) => rule.score(a?.stats ?? {}) - rule.score(b?.stats ?? {}))[0]
    if (!groups.has(slot[0])) groups.set(slot[0], {slot: zh ? slot[1] : slot[0], worn: current ? {...facts(current), stats: current.stats} : null, rows: []})
    const base = current?.stats ?? {}, dps = slot[0] === 'ranged' && job === 'HUNTER' ? 'damage_per_second' : null
    const difference = change(row.stats, base)
    groups.get(slot[0]).rows.push({key: `${row.item}:${row.suffix}`, row, cost: row.price, change: difference, gain: dps ? difference[dps] ?? 0 : gain(row.stats, base)})
  }
  const slots = [...groups.values()].map(group => ({...group, rows: group.rows.sort(order)}))

  // Both hands as one: a two-hander, or a main hand with an off hand, from the listings, the bags, the bank and what is worn.
  const HANDS = ['WEAPON', 'WEAPONMAINHAND', 'WEAPONOFFHAND', '2HWEAPON', 'HOLDABLE', 'SHIELD']
  const hands = [worn.get(16), worn.get(17)].filter(Boolean)
  const wornNow = new Set([...worn.values()].map(row => `${row.item}:${row.suffix}`))
  const pool = [...listed.map(row => ({...row, from: 'auction house'})), ...hands.map(row => ({...row, from: 'worn'})),
    ...own.filter(row => !wornNow.has(`${row.item}:${row.suffix}`)).map(row => ({...row, from: row.where === 'k' ? 'bank' : 'bags'}))]
    .filter(row => HANDS.includes(row.place) && !(row.needs > data.level))
  const dual = ['ROGUE', 'HUNTER', 'WARRIOR'].includes(job) || worn.get(17)?.weapon
  const total = rows => {
    const out = {}
    for (const [i, row] of rows.entries()) {
      const {damage_per_second: dps, ...rest} = row.stats
      add(out, rest)
      if (dps) out[i ? 'off_hand_dps' : 'main_hand_dps'] = dps
    }
    return out
  }
  const now2 = total(hands)
  const mains = pool.filter(row => row.place === 'WEAPON' || row.place === 'WEAPONMAINHAND')
  const offs = pool.filter(row => ['HOLDABLE', 'SHIELD'].includes(row.place) || dual && ['WEAPONOFFHAND', 'WEAPON'].includes(row.place))
  const sets = [...pool.filter(row => row.place === '2HWEAPON').map(row => [row]),
    ...mains.flatMap(main => offs.length ? offs.filter(off => off !== main || main.count > 1).map(off => [main, off]) : [[main]])]
    .filter(rows => rows.some(row => row.from !== 'worn') || rows.length < hands.length)
    .map(rows => {
      const stats = total(rows), difference = change(stats, now2)
      return {rows, stats, change: difference, cost: rows.reduce((sum, row) => sum + (row.price ?? 0), 0), key: rows.map(row => `${row.item}:${row.suffix}:${row.from}`).join('+'),
        gain: rule.dps ? difference.main_hand_dps ?? 0 : gain(stats, now2)}
    }).sort(order)
  const showHands = !wanted || ['weapon', 'main', 'off', 'main hand', 'off hand', 'offhand', 'two-hand', '武器', '主手', '副手'].includes(wanted)

  // The same scan can be read in two parts, before and after a logout.
  const reading = character.sections.gearReading?.data, sameScan = reading?.at === data.at, rest = sameScan ? gearProgress(character, data.at, now) : undefined
  // Before 0.4.86 the addon read the same list again and again while the window stayed open, so a new scan ends the same way.
  const restarts = version && version.localeCompare('0.4.86', 'en', {numeric: true}) < 0 && (data.part || /list:/.test(data.why ?? ''))
  const again = (restarts ? `The loaded ForeverLink addon (${version}) can start over while it reads a large auction house. For all of it, update the addon to 0.4.86 or later first, then run a full scan again`
    : 'For all of it, run a full scan again') + ', leave the auction house window open for 5 minutes after it ends, and do not /reload or log out.' + steps(...restarts ? ['update_addon'] : [], ...gearScan)
  const missed = Math.round(data.unread * 100 / Math.max(1, data.seen + data.unread))
  const build = most => {
    const best = sets.slice(0, most)
    // Whatever wins, show the best of each way to fill the hands, and the best that costs nothing.
    for (const test of [set => set.rows.length === 1 && set.rows[0].place === '2HWEAPON', set => set.rows.length === 2, set => !set.cost]) {
      const first = sets.find(test)
      if (first && !best.includes(first)) best.push(first)
    }
    return {status: 'known', scannedAt: new Date(data.at * 1000).toISOString(), house: 'faction',
      listings: {...(data.part ? {percentOfListRead: data.part} : {}), read: data.seen, unread: data.unread, ...(data.beaten ? {matchedByCheaperOrWorn: data.beaten} : {}), ...(data.more ? {notSent: data.more} : {})},
      sortedBy: `${rule.text}, from ${rule.why}${rule.dps ? '; weapons by main-hand damage per second' : ''}${job === 'HUNTER' ? '; ranged weapons by damage per second' : ''}. Ties: ${rule.primary}, then price. The other stats are not weighed.`,
      ...(showHands && (best.length || hands.length) ? {weapons: {worn: {items: hands.map(facts), stats: now2},
        options: best.map(set => ({items: set.rows.map(row => ({from: row.from, ...facts(row)})), priceCopper: set.cost, stats: set.stats, change: set.change, ...perPoint(set.cost, set.gain)})),
        ...(sets.length > best.length ? {more: sets.length - best.length} : {})}} : {}),
      slots: slots.map(({rows, ...group}) => ({...group, listings: rows.slice(0, most).map(({row, change, gain, cost}) => ({...facts(row), stats: row.stats, change, ...perPoint(cost, gain)})),
        ...(rows.length > most ? {more: rows.length - most} : {})})),
      ...(data.part ? {incomplete: `The auction house window closed or the list changed after ${data.part}% of the list was read, so better or cheaper gear can be missing. ${again}`}
        : missed >= 10 ? {incomplete: `The stats of about ${missed}% of the gear listings were not read, so better or cheaper gear can be missing. Say this with the answer. ` +
          (rest?.goesOn ? `${rest.text} For all of it, do not scan again: stay logged in and out of combat for about 5 minutes, then ask again.` + steps('gear_reading')
            : (rest ? rest.text : unreadCause(data.why) ?? (sameScan ? 'The addon read to the end, but the game did not load those items.' : 'A /reload, logout or fight soon after the scan can cut the reading short.')) +
              ' ' + again)} : {}),
      note: 'price is copper for one item. change is against what is worn now, without enchants. effects are the game\'s own words and are not in the numbers. With effectsUnread, the item can do more than its stats say. Listings can be gone.' +
        (dual ? ' Dual wielding misses more and the off hand deals half damage; that is not calculated.' : '') +
        (data.unread ? ' unread listings had no item data yet, so their stats are unknown.' : ''),
      src: (section.source || 'ForeverLink') + '/gearListings', as_of: new Date(data.at * 1000).toISOString()}
  }
  for (let most = limit; most > 1; most--) {
    const out = build(most)
    if (new TextEncoder().encode(JSON.stringify(out)).byteLength <= MOST_BYTES) return out
  }
  return build(1)
}

// The upgrades view shows the scanned gear only for one asked slot. Otherwise it says where the comparison is.
export function auctionGearPointer(found, args) {
  if (found.status !== 'known') return {}
  const {status, scannedAt, listings} = found
  return {auctionGear: args.slot ? found : {status, scannedAt, listings, more: 'equipment view value compares these listings by stats.'}}
}

// Adds the scanned gear to the value view. It answers without a gear catalog, so a missing catalog is no longer a reason.
export function withAuctionGear(out, found) {
  if (found.status !== 'known') return {...out, auctionGear: found}
  const {status, reason, upgradeStatus, upgradeReason, step, factionFullScan, priceNote, ...rest} = out
  return out.upgrades?.length ? {...out, auctionGear: found} : {...rest, status: 'known', auctionGear: found}
}
