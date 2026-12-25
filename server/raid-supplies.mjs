import {instanceInfo} from './forever-content.mjs'
import {inventoryCapture, inventoryNames, priceBook} from './live-tools.mjs'
import {readAgain, steps} from './player-steps.mjs'

const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null
const ROWS = 8
// These only sort what the player owns by what an item says it is. What a role needs is never decided here.
const GROUPS = [
  ['flask', /\bflask\b|合剂/i, ['Flasks', 'Flask', 3]],
  ['elixir', /\belixir\b|药剂/i, ['Elixirs', 'Elixir', 2]],
  ['potion', /\b(?:potion|draught)\b|药水/i, ['Potions', 'Potion', 1]],
  ['bandage', /\bbandage\b|绷带/i, ['Bandages', 'Bandage', 7]],
  ['weapon_coat', /\b(?:sharpening stone|weightstone|(?:wizard|mana|shadow|frost) oil|(?:deadly|instant|crippling|wound|mind-numbing) poison)\b|磨刀石|平衡石|巫师之油|法力之油|暗影之油|冰霜之油|毒药/i, []],
  ['food', null, ['Food & Drink', 'Food', 5]],
]
const isRecipe = name => /^(?:recipe|formula|plans|pattern|schematic|manual)\b|^(?:配方|公式|设计图|图样|结构图|手册)/i.test(name)

// What the player has for a raid night, where it is and what one more costs. Unread bags or bank stay unknown.
export function raidSupplies({snapshot, live, c, char, args, now, db, enchants, resistances, raids}) {
  const captures = Object.fromEntries(['bags', 'bank'].map(kind => [kind, inventoryCapture(snapshot, char, c, kind, now)]))
  const read = Object.values(captures).filter(Boolean)
  const names = inventoryNames(snapshot, char, c, db, args.lang), english = inventoryNames(snapshot, char, c, db, 'en')
  const found = Object.fromEntries(GROUPS.map(([group]) => [group, []]))
  let unnamed = 0
  for (const item of new Set(read.flatMap(capture => [...capture.counts.keys()]))) {
    const name = names.name(item) ?? '', plain = english.name(item) ?? ''
    if (!name && !plain) unnamed++
    if (isRecipe(name) || isRecipe(plain)) continue
    const fact = db?.foreverItems?.[item]
    const consumable = fact?.class === 'Consumable' || fact?.class === 0
    const group = GROUPS.find(([, words, subclasses]) => words?.test(name) || words?.test(plain) || (consumable && subclasses.includes(fact.subclass)))?.[0]
    if (group) found[group].push({item, name: name || plain, ...Object.fromEntries(Object.entries(captures).map(([kind, capture]) => [kind, capture ? capture.counts.get(item) ?? 0 : null]))})
  }
  const owned = Object.values(found).flat()
  const book = owned.length ? priceBook(c, snapshot, char, now, 'faction', owned.map(row => row.item)) : {}
  const unread = Object.keys(captures).filter(kind => !captures[kind] || captures[kind].partial)
  const groups = Object.fromEntries(GROUPS.map(([group, words]) => {
    const rows = found[group].map(row => {
      const price = book[row.item]
      return {...row, priceEach: price?.copper > 0 ? {copper: price.copper, src: price.source, as_of: price.seen ?? price.day ?? null, ...(price.stale ? {stale: true} : {})} : null}
    }).sort((a, b) => (b.bags ?? 0) + (b.bank ?? 0) - (a.bags ?? 0) - (a.bank ?? 0))
    // Food carries no word that marks it, so its absence from this list proves nothing.
    const status = rows.length ? 'have' : !read.length || !words || unread.length || unnamed ? 'unknown' : 'none_found'
    return [group, {status, ...(rows.length ? {items: rows.slice(0, ROWS), ...(rows.length > ROWS ? {more: rows.length - ROWS} : {})} : {}),
      ...(status !== 'unknown' ? {} : {why: read.length && !words ? 'Food cannot be told apart by name. Read character detail, section bags, for every item.'
        : !unread.length ? `${unnamed} owned items have no known name, so this group may be incomplete.`
          : `Not fully read yet: ${unread.join(' and ')}. Bags are read at login, the bank when the player opens it.` + (unread.includes('bags') ? readAgain(c) : '') + steps(unread.includes('bank') && 'bank')})}]
  }))
  const lockouts = c?.sections?.lockouts
  // A reading older than the longest raid reset only shows raids that have reset since.
  const recent = lockouts && now - lockouts.eventTime <= 7 * 86400
  return {
    note: 'What the player has, not what the raid needs. For each group, search a current Forever guide for this class, spec and raid, cite it, then list what is missing. Say what no source settles. ' +
      'Price what is missing with economy {"view":"history","item":"<name>","days":1}. A null price is unknown, not free. Mail is not counted.',
    read: Object.fromEntries(Object.entries(captures).map(([kind, capture]) => [kind, capture ? {src: capture.meta.src, as_of: capture.meta.as_of} : null])),
    groups,
    enchants: enchants ? {status: enchants.missing.length ? 'missing' : 'none_missing', missing: enchants.missing, src: enchants.src, as_of: enchants.as_of} : {status: 'unknown', why: 'No enchant reading of worn gear yet. It is read at login and after a gear change.' + readAgain(c)},
    resistances: resistances ? {status: 'observed', note: 'Values are in resistances. How much a boss needs must come from a cited guide.'} : {status: 'unknown', why: 'The character sheet has not been read. The addon reads it at login, outside combat.' + readAgain(c)},
    lockouts: raids.map(raid => {
      const row = lockouts?.data?.lockouts?.find(row => instanceInfo(row.name)?.name === raid.name)
      const resets = row && Number.isFinite(row.resetIn) ? lockouts.eventTime + row.resetIn : null
      return {instance: raid.name, status: !lockouts ? 'unknown' : !row || (resets !== null && resets <= now) ? recent ? 'not_locked' : 'unknown' : 'locked',
        ...(row && !(resets <= now && resets !== null) ? {killed: row.killed ?? null, bosses: row.bosses ?? null, resetsAt: iso(resets)} : {})}
    }),
    ...(recent ? {} : {lockoutsNeed: 'No reading of the raid lockouts in the last 7 days. The addon reads them at login, outside combat.' + readAgain(c)}),
    lockouts_as_of: iso(lockouts?.eventTime),
  }
}
