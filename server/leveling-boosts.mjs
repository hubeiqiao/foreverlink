import table from '../data/leveling-boosts.json' with {type: 'json'}
import {canonicalClass} from './character-records.mjs'
import {buffRead, characterCashObservation, characterLevelObservation, priceBook} from './live-tools.mjs'
import {readAgain, steps} from './player-steps.mjs'

const HOTFIX = 'https://us.forums.blizzard.com/en/wow/t/wow-forever-hotfixes-december-9-2026/2403040'
const iso = at => at > 0 ? new Date(at * 1000).toISOString() : null
// The spells of the client under each name. Which copy a turn-in casts is not known, so every copy counts as the buff.
const CITY = [
  {ids: [1304452, 22888, 355363], name: 'Rallying Cry of the Dragonslayer', nameZh: '屠龙者的咆哮', minutes: 120,
    gives: '+10% critical chance, +140 attack power, up to +80 spell damage and healing'},
  {ids: [1304678, 460939, 460940], name: 'Might of Stormwind', nameZh: '暴风城的力量', side: 'Alliance', minutes: 60, gives: '+300 health, 15% haste, 10 mana per 5 seconds'},
  {ids: [1304594, 16609, 355366], name: 'Warchief’s Blessing', nameZh: '酋长的祝福', side: 'Horde', minutes: 60, gives: '+300 health, 15% haste, 10 mana per 5 seconds'},
]
// What can speed up kills for a class. Several specs share a class, so the player's talents decide between the rows.
const STR = ['strength', 'attackPower'], AGI = ['agility', 'attackPower'], SPELL = ['spellDamage', 'intellect']
const USEFUL = {warrior: [...STR, 'agility'], paladin: [...STR, 'spellDamage', 'healing'], hunter: AGI, rogue: [...AGI, 'strength'],
  priest: ['spellDamage', 'shadowDamage', 'intellect', 'spirit'], mage: [...SPELL, 'fireDamage', 'frostDamage'], warlock: [...SPELL, 'shadowDamage', 'fireDamage'],
  shaman: [...STR, 'agility', ...SPELL], druid: [...STR, 'agility', ...SPELL]}
const CASH_SHARE = 0.05, ROWS = 6

// Cheap help for a character below 60: city buffs, then food and elixirs that this auction house sells.
// Undefined at 60, or when the level is unknown.
export function levelingBoosts({snapshot, live, id, lang, now}) {
  const c = live?.characters?.[id], char = snapshot?.characters?.find(row => row.id === id)
  const {level} = characterLevelObservation(char, c)
  if (!(level > 0 && level < 60)) return
  const zh = lang !== 'en', player = c?.sections?.player?.data
  const wanted = USEFUL[canonicalClass(player?.class ?? char?.job)], side = player?.faction ?? char?.faction
  const auras = buffRead(c)
  const ends = row => row.remainingSeconds > 0 ? auras.eventTime + row.remainingSeconds : null
  const seen = auras?.data?.buffs
  const cityBuffs = CITY.filter(buff => !buff.side || !side || buff.side === side).map(({ids, name, nameZh, minutes, gives, side: only}) => {
    const row = seen?.find(buff => ids.includes(buff.spellID)), end = row && ends(row)
    return {name: zh ? nameZh : name, gives, minutes, ...(only && !side ? {side: only} : {}),
      state: end > now ? 'active' : !seen || auras.partial || row && end == null ? 'unknown' : 'not_active', ...(end > now ? {endsAt: iso(end)} : {})}
  })
  const usable = !wanted ? [] : table.items.filter(([, , required, , stats]) => required <= level && wanted.some(stat => stats[stat]))
  const book = usable.length ? priceBook(c, snapshot, char, now, 'faction', usable.map(row => row[0])) : {}
  const [cash] = characterCashObservation(snapshot, char, c)
  const budget = cash == null ? Infinity : cash * CASH_SHARE
  const priced = usable.filter(row => book[row[0]]?.copper > 0)
  const picks = new Map()
  for (const kind of ['food', 'elixir']) for (const stat of wanted ?? []) {
    const rows = priced.filter(row => row[1] === kind && row[4][stat] && book[row[0]].copper <= budget)
      .sort((a, b) => b[4][stat] - a[4][stat] || book[a[0]].copper - book[b[0]].copper)
    if (rows[0]) picks.set(rows[0][0], rows[0])
  }
  const buy = [...picks.values()].slice(0, ROWS).map(([item, kind, minLevel, minutes, stats, en, cn]) => {
    const price = book[item]
    return {item, name: zh ? cn : en, kind, gives: stats, minutes, minLevel,
      priceEach: {copper: price.copper, src: price.source, as_of: price.seen ?? price.day ?? null, ...(price.stale ? {stale: true} : {})}}
  })
  return {src: table.source, as_of: null, why: 'Game facts, not a capture.', level,
    note: 'For a leveling answer: offer what fits the talents in a line or two. City buffs reach everyone in a capital when somebody turns in the head. ' +
      `No level limit is stated, and nobody knows when the next one comes. Food also gives +${table.foodXpPercent}% experience from kills. One food at a time. The same stat twice does not add up.`,
    cityBuffs: {src: HOTFIX, as_of: '2026-12-09', where: 'Any of the six capitals, not the zones around them.', buffs: cityBuffs,
      ...(auras?.partial ? {partial: true, note: auras.explain} : {}),
      ...(seen ? {read_as_of: iso(auras.eventTime)} : {unread: 'Active buffs are not known.' + readAgain(c)})},
    buy: buy.length ? {items: buy, pricedBelow: cash == null ? 'The character’s gold is unknown, so prices were not limited.' : `${CASH_SHARE * 100}% of this character’s gold each`}
      : {items: [], reason: !wanted ? 'The class is unknown.' + readAgain(c)
        : priced.length ? `The ones on sale cost more than ${CASH_SHARE * 100}% of this character’s gold each. Cooking your own food or a crafter among your characters is cheaper.`
          : 'No price of these items is known on this auction house.' + steps('auction_scan:faction')}}
}
