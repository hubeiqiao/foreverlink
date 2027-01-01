import {houseDemand, weekLow} from './auction-bulk.mjs'
import {afterCut} from './auction-deposits.mjs'
import {dayOf, weekHistory} from './auction-economics.mjs'
import {canonicalClass, identityWarning} from './character-records.mjs'
import {steps} from './player-steps.mjs'
import {AUCTION_STALE, PUBLIC_AUCTION_SOURCE} from './public-auctions.mjs'

export const SHARD = 14344

// Only the account's selected or individually registered records are eligible.
// No sibling identifiers, names, recipes or other skills leave this projection.
export function enchanterOf(id, snapshot, live, identity) {
  const saved = snapshot?.characters?.[0]
  if (!id || (snapshot && (snapshot.characters.length !== 1 || saved.id !== id)) ||
      (live && live.currentCharacter !== id) || identityWarning(identity)) return
  const sections = live?.characters?.[id]?.sections
  const skill = sections?.skills?.data?.skills?.find(s => s.skillLine ? s.skillLine === 333 : /^(Enchanting|附魔)$/i.test(s.name))
  if (!(skill?.rank > 0)) return
  const job = canonicalClass(sections.player?.data?.class ?? saved?.job)
  const level = sections.player?.data?.level ?? saved?.level
  if (job && level > 0) return {class: job, level}
}

// Count the roughly 0.5% Nexus outcome as a replacement worth zero.
// This screen covers only rare armor and weapons requiring levels 51–60.
const blueValue = price => Math.floor(afterCut(price, 'faction') * 995 / 1000)
const MAX_ROWS = 8
export function disenchantScreen({enchanter, items, quotes, assess, facts, db, cash, own, reserved, changedOn, name, now, zh}) {
  const rejectedCounts = {}, rows = [], nearest = []
  const reject = code => { rejectedCounts[code] = (rejectedCounts[code] ?? 0) + 1 }
  const screen = {enchanter, shard: SHARD, sellHouse: 'faction', rows, nearest, rejectedCounts, spendCopper: 0,
    note: zh ? '按51–60级蓝装分解出1块大块魔光碎片，约0.5%虚空水晶按零计。奥术回收器（279985，附魔140，营火）可能增产，碎片未证实，不计入。单次交易不计入日收益。' :
      'One Large Brilliant Shard per required-level 51–60 blue, with ~0.5% Nexus Crystal valued at zero. Arcane Salvager (279985, Enchanting 140, campfire) may yield more, unconfirmed for shards and excluded. One-off, excluded from daily profit.'}
  const view = quotes(SHARD, 'faction'), q = view.quote
  const unavailable = (code, why) => {
    reject(code)
    return {...screen, why: why + steps('auction_scan:faction')}
  }
  if (!q || q.missingDepth || q.stale || view.disagreement || !(view.marketAge < AUCTION_STALE && view.summary?.[1] > 0))
    return unavailable('no_shard_quote', zh ? '请重扫阵营拍卖行，确认碎片价格。' : 'Refresh the faction scan to confirm the current shard p25.')
  const {medianCopper} = weekHistory(view.history?.daily ?? [], {now})
  const earlier = ([d, p]) => p > 0 && d >= dayOf(now) - 7 && d < dayOf(now)
  const priced = medianCopper && (view.history?.lows?.some(earlier) || view.saved?.some(earlier))
  const sellAt = Math.floor(Math.min(view.summary[1], medianCopper ?? Infinity))
  const breakEven = blueValue(sellAt), low = weekLow(view, now)
  const {liquidity} = assess(SHARD, q)
  const demand = houseDemand(view, liquidity, own.byHouse.faction[SHARD]?.open)
  const shardCap = priced ? demand?.cap ?? 0 : 0
  Object.assign(screen, {sellAt, breakEven, shardCap, netPerShard: afterCut(sellAt, 'faction')},
    priced ? {weekLow: low, breakEvenAtWeekLow: blueValue(low)} : {provisional: true},
    demand && {dailySales: demand.dailySales, basis: demand.basis})
  const blocked = !priced ? 'no_shard_week' : !demand ? 'no_shard_flow' : cash == null ? 'gold_unknown'
    : reserved.has(SHARD) ? 'shard_reserved' : changedOn(SHARD) ? 'official_change' : null
  const offers = []
  for (const item of items) {
    if (item === SHARD) continue
    const gear = db?.gear?.items?.[item]
    const level = db?.foreverItems?.[item]?.requiredLevel ?? gear?.[3]
    if (!gear || gear[1] == null || !(level > 0)) { reject('missing_gear_facts'); continue }
    if (gear[1] !== 3 || ![2, 4].includes(gear[4]) || level < 51 || level > 60) { reject('outside_bracket'); continue }
    for (const house of ['faction', 'neutral']) {
      const v = quotes(item, house), buy = v.quote
      if (!buy) continue
      if (buy.missingDepth || v.assumed || v.disagreement || buy.stale || buy.bait || !(buy.ageSeconds * 1000 < AUCTION_STALE && buy.low > 0)) { reject('unconfirmed_listing'); continue }
      const levels = buy.source === PUBLIC_AUCTION_SOURCE ? v.publicLevels : !buy.estimate && v.levels
      // A minimum buyout proves one unit, never a quarter of the supply.
      const observed = levels?.[0]?.[0] === buy.low ? levels : [[buy.low, 1]]
      if (observed.some(([p, n], i) => !(p > 0 && Number.isSafeInteger(n) && n > 0) || i && p <= observed[i - 1][0]) ||
          observed.reduce((n, [, count]) => n + count, 0) > buy.totalUnits) { reject('invalid_depth'); continue }
      for (const [price, count] of observed) {
        const buyPrice = Math.ceil(price)
        if (facts[item]?.sell > Math.max(breakEven, buyPrice)) { reject('vendor_flip'); continue }
        offers.push({item, house, buyPrice, count})
      }
    }
  }
  offers.sort((a, b) => a.buyPrice - b.buyPrice || a.item - b.item)
  let left = shardCap
  const selected = new Set()
  for (const {item, house, buyPrice, count} of offers) {
    const code = buyPrice >= breakEven ? 'no_margin' : blocked ?? (reserved.has(item) ? 'reserved' : changedOn(item) ? 'official_change' :
      !left ? 'shard_cap' : buyPrice > cash - screen.spendCopper ? 'over_budget' : rows.length >= MAX_ROWS ? 'display_limit' : null)
    const label = {item, name: [...(name(item) || String(item))].slice(0, 40).join(''), house, buyPrice}
    if (code) {
      reject(code)
      if (nearest.length < 3) nearest.push({...label, code, aboveBreakEven: buyPrice - breakEven})
      continue
    }
    const units = Math.min(count, left, Math.floor((cash - screen.spendCopper) / buyPrice))
    rows.push({...label, units, profitTotal: (breakEven - buyPrice) * units, profitAtWeekLow: (screen.breakEvenAtWeekLow - buyPrice) * units})
    screen.spendCopper += units * buyPrice
    selected.add(item)
    left -= units
  }
  for (const item of selected) reserved.add(item)
  if (rows.length) nearest.length = 0
  else if (!priced) screen.why = (zh ? '仅作观察。请重扫阵营拍卖行，等历史价格补齐后再查。' :
    'Watch price only. Rescan the faction house and check again after daily shard prices and lows accumulate.') + steps('auction_scan:faction')
  else if (!offers.length && rejectedCounts.missing_gear_facts) screen.why = (zh ? '请打开装备资料库，再重扫拍卖行。' :
    'Check quality and required level in the gear library, then rescan.') + steps('gear_library', 'auction_scan:faction')
  else if (!demand) screen.why = (zh ? '请重扫阵营拍卖行，等碎片下架记录补齐后再查。' :
    'Rescan the faction house and wait for measured shard removals.') + steps('auction_scan:faction')
  else if (cash == null) screen.why = (zh ? '打开背包核对金币。' : 'Open your bags to refresh the balance.') + steps('reload')
  else if (!offers.length) screen.why = (zh ? '重扫拍卖行，查找符合条件的蓝装。' : 'Rescan for eligible blue listings.') + steps('auction_scan:faction')
  return screen
}
