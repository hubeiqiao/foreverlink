import {factionListings, vendorFacts} from './live-tools.mjs'
import {classicOrigin} from './forever-content.mjs'
import {priceAge} from './plan-prices.mjs'
import {steps} from './player-steps.mjs'

export const preRaidRequest = (name, args) => name === 'gear_upgrades' && typeof args.where === 'string' && /^(pre[ -]?raid|团本前)$/i.test(args.where.trim())

// The gear tuple has no bind column. ItemInfo can arrive independently of
// vendor price in a price read or an owner loot event. A bound inventory copy
// does not establish the original bind type of every copy of that item.
function gearBindings(items, facts, saved, snapshot) {
  const observations = new Map()
  const observe = (id, bind, source) => {
    if (!items.has(id) || !Number.isInteger(bind) || bind < 0) return
    const binding = ['unbound', 'BoP', 'BoE', 'BoU'][bind] ?? 'restricted'
    const previous = observations.get(id)?.binding
    if (previous === 'BoP' || (previous === 'restricted' && binding !== 'BoP')) return
    observations.set(id, {binding, bindingSource: source})
  }
  for (const item of items) {
    if (facts[item]?.bindSource) {
      observe(item, facts[item].bind, facts[item].bindSource)
      continue
    }
    observe(item, snapshot?.auctionItems?.vendor?.[item]?.[2], 'auctionItems.vendor')
    observe(item, saved?.savedRecipes?.vendor?.[item]?.[2], 'savedRecipes.vendor')
  }
  return observations
}

const canQuoteGear = binding => binding !== 'BoP' && binding !== 'restricted'

// Carry candidates only across this request's asynchronous public cache read.
// Only the selected upgrades enter the response.
const queries = new WeakMap()
export const preRaidQuery = result => queries.get(result)
export function bindPreRaid(from, to, render) {
  const query = queries.get(from)
  if (query) queries.set(to, render ? {...query, render} : query)
  return to
}

const byGain = (a, b) => b.gain - a.gain || a.item - b.item
const byValue = (a, b) => b.gainPerGold - a.gainPerGold || byGain(a, b)
const byArmor = (a, b) => Number(!!a.armorFallback) - Number(!!b.armorFallback)
const pvpLimit = 5

function selectUpgrades(slots, gear, bindings, facts, listings, ranked, level, now) {
  const pieces = [], farmInstead = [], requiresPvpRank = []
  let twoHand = false
  for (const {group, slot, current, upgrades} of slots) {
    const detail = ({item, name, gain, armor, armorFallback, preferredArmor, sourceKind, source, quest, clientSource, lootSource, fromQuest, breaksSet}) => ({
      slot, item, name, gain, ...classicOrigin, ...(lootSource ? {lootSource} : {}), ...(clientSource ? {clientSource} : {}), ...(armor ? {armor} : {}), ...(armorFallback ? {armorFallback, preferredArmor} : {}),
      sourceKind, ...(source ? {source} : {}), ...(quest ? {quest} : {}),
      ...(fromQuest ? {fromQuest} : {}), ...(breaksSet ? {breaksSet} : {}), ...bindings.get(item)})
    if (!ranked && !(twoHand && group === 'off')) {
      // gearUpgrades measures rings and trinkets against the weaker position.
      // Keep one purchase for the named slot, even if both positions are weak.
      const paired = group === 'finger' || group === 'trinket'
      const before = current.length < (paired ? 2 : 1) ? null : [...current].sort((a, b) => a.itemLevel - b.itemLevel)[0]
      const weak = !before || before.itemLevel <= level / 2
      let best
      for (const row of upgrades) {
        const p = listings[row.item]
        if (!p || (!weak && row.gain < 3)) continue
        const candidate = {...row, gainPerGold: row.gain * 10000 / p.copper}
        if (!best || (byArmor(candidate, best) || byValue(candidate, best)) < 0) best = candidate
      }
      if (best) {
        const p = listings[best.item]
        if (gear.items[best.item][6] === 'Two-Hand') twoHand = true
        pieces.push({...detail(best), replaces: before?.item ?? null, gainPerGold: best.gainPerGold,
          ...(bindings.has(best.item) ? {} : {binding: 'unknown', buyableFromListing: true}),
          buyCopper: p.copper, choice: 'auction', auction: {src: p.source, house: 'faction', ...priceAge(p, now),
            ...(p.selection ? {selection: p.selection} : {})}})
      }
    }
    // Compare all farm sources together. Preserve the captured spec order
    // when the in-game shortlist has no measured item levels.
    const alternatives = upgrades.filter(r => !r.owned && r.route !== 'market')
    if (!ranked) alternatives.sort((a, b) => byArmor(a, b) || byGain(a, b))
    const farm = alternatives.find(r => r.route !== 'pvp')
    if (farm) {
      const cost = farm.route === 'vendor' && facts[farm.item]?.buy
      farmInstead.push({...detail(farm), ...(cost > 0 ? {vendorCopper: cost, vendorSource: 'DungeonsForeverProf catalog (unverified for Forever)'} : {})})
    }
    const pvp = alternatives.find(r => r.route === 'pvp')
    if (pvp) requiresPvpRank.push(detail(pvp))
  }
  return {pieces: pieces.sort(byValue), farmInstead: farmInstead.sort(byGain),
    requiresPvpRank: requiresPvpRank.sort(byGain).slice(0, pvpLimit)}
}

export function preRaidEstimate(out, input, now) {
  if (out.status === 'unknown' || out.upgradeStatus === 'unknown' || !out.slots) return out
  const {snapshot, live, owner, gear} = input
  const c = live?.characters?.[owner], saved = snapshot?.characters?.find(row => row.id === owner)
  const {character, level, sources, slots, activeSets} = out
  const ranked = !!sources.items.spec
  const facts = vendorFacts(c, saved, snapshot)
  const items = new Set(slots.flatMap(s => s.upgrades.map(r => r.item)))
  const bindings = gearBindings(items, facts, saved, snapshot)
  const ids = ranked ? [] : slots.flatMap(s => s.upgrades)
    .filter(r => r.route !== 'pvp' && canQuoteGear(bindings.get(r.item)?.binding))
    .sort((a, b) => Number(b.route === 'market') - Number(a.route === 'market') || byGain(a, b))
    .map(r => r.item)
  const own = factionListings(c, snapshot, saved, now, ids)
  const unknownSlots = ranked ? [] : slots.filter(s => s.current.some(x => !(x.itemLevel > 0))).map(s => s.slot)

  function rank(market) {
    // A newer complete snapshot also supersedes an older positive observation
    // when an item has sold out. A partial cache can only supersede known IDs.
    const newer = market && market.at > (own.at ?? 0)
    const listings = newer && market.complete ? {} : {...own.listings}
    if (newer) for (const id of ids) {
      if (market.absent?.has(id)) delete listings[id]
      if (market.prices[id]) listings[id] = market.prices[id]
    }
    const groups = selectUpgrades(slots, gear, bindings, facts, listings, ranked, level, now)
    const {pieces, farmInstead} = groups
    const subtotal = pieces.reduce((sum, row) => sum + row.buyCopper, 0)
    const vendorPieces = farmInstead.filter(row => row.vendorCopper > 0).length
    return {estimate: true, ...groups, ...(unknownSlots.length ? {unknownSlots} : {}),
      totalCopper: pieces.length ? subtotal : null, pricedSubtotalCopper: subtotal,
      pricedPieces: pieces.length, vendorPieces, unpricedPieces: farmInstead.length - vendorPieces,
      ...(newer ? {market: market.stamp} : own.at ? {market: {src: 'Owner faction scan', as_of: new Date(own.at * 1000).toISOString()}} : {}),
      ...(!(level > 0) && !ranked ? {reason: 'The character level is missing. Cannot verify which upgrades are equippable.'}
        : ranked ? {comparison: 'Captured ranks lack item levels and level requirements. No purchase can be verified.'}
        : !pieces.length ? {reason: own.at || newer ? 'No eligible upgrades were listed in the latest available faction data.'
          : 'No recent faction listings available. Check the faction auction house or capture a full scan.' + steps('auction_scan:faction')} : {}),
      note: 'ForeverLink estimate. One listed upgrade per slot, preferring class armor then item levels per gold. ' +
        'Minimum +3 unless empty or equipped item level is at most half the character level. Check quote age and stats. ' +
        'Farm alternatives and the top five eligible PvP rank rewards are outside the auction total.'}
  }
  const preRaid = rank()
  if (ids.length) queries.set(preRaid, {ids, rank})
  return {character, level, sources, ...(activeSets ? {activeSets} : {}), preRaid}
}
