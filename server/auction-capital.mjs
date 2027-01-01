// All quantities are finished units except crafts and the ingredient counts. A house gets
// its own demand and listings. Inventory, spending and ingredient depth belong to the player.
import boosts from '../data/leveling-boosts.json' with {type: 'json'}
import {lotTiming, outcomes, repeatDemand} from './auction-batch.mjs'
import {money, netSoldUnits, ownOutcomes, round2} from './auction-economics.mjs'
import {afterCut, auctionDeposit, saleCutPercent} from './auction-deposits.mjs'
import {cooldownKey} from './feasibility.mjs'

export const effectSource = boosts.source
const effects = new Map(boosts.items.map(row => [row[0], row]))
const substitutes = new Map(boosts.sameEffect.flatMap(ids => ids.map(id => [id, ids])))
const held = (ctx, id) => ctx.stock.get(id)?.availableUnits ?? 0
const listed = (ctx, id, house) => ctx.own.all.byHouse[house]?.[id]?.open ?? 0

export function demand(ctx, row, daily, test) {
  const {item, bestHouse: house, liquidity: l} = row
  const ids = substitutes.get(item) ?? [item]
  const stock = ids.reduce((sum, id) => sum + held(ctx, id) + listed(ctx, id, house), 0)
  const failures = l.expired + l.cancelled + (l.unassignedFailures ?? 0)
  const quote = row.houses[house]
  const gain = row.atRecentPrice?.profitPerUnitCopper ?? row.profitPerUnitCopper
  const {sales = 0, cohort = 0} = l
  // Carrying an extra unit costs a deposit plus the part of its value still exposed after repeat sales.
  const carry = quote.depositCopper + row.unitCostCopper * (1 + cohort + Math.log1p(quote.totalUnits / Math.max(1, l.marketSalesPerDay ?? 0))) / (4 + 9 * sales + cohort)
  const excess = 2 * Math.max(0, l.netReturns ?? 0) / Math.max(1, sales)
  const repeat = l.repeat ?? 0
  const days = 2 + repeat / (1 + repeat) / (1 + daily)
  const units = test ? 1 : Math.ceil(days * daily * gain / (gain + carry) - excess)
  const make = Math.min(Math.max(0, units - stock), row.cooldown ? row.expectedYield : row.availableUnits ?? Infinity)
  return {make, stock, ownStock: held(ctx, item) + listed(ctx, item, house), failures, daily, trial: test}
}

export function effectGroups(ctx, routes, makes) {
  const groups = []
  for (const ids of boosts.sameEffect) {
    const learned = ids.filter(id => ctx.recipes.has(id))
    if (learned.length < 2) continue
    const choices = makes.filter(m => learned.includes(m.row.item))
    const best = choices.find(m => m.accepted) ?? choices.find(m => !m.unproven)
    const members = learned.map(item => {
      const [, , minLevel, minutes, , en, zh] = effects.get(item)
      const houses = {}
      for (const house of ['faction', 'neutral']) {
        const route = routes.get(item)?.filter(r => r.bestHouse === house)
          .sort((a, b) => (b.profitPerUnitCopper ?? -Infinity) - (a.profitPerUnitCopper ?? -Infinity))[0]
        const l = route?.liquidity ?? ownOutcomes(ctx.own, house, item, ctx.own.now)
        houses[house] = {listed: listed(ctx, item, house), sold: l?.sold ?? 0, expired: l?.expired ?? 0, cancelled: l?.cancelled ?? 0,
          ...(l?.unassignedFailures ? {unassignedFailures: l.unassignedFailures} : {}),
          ...(route ? {priceCopper: route.houses[house].unitPriceCopper, supply: route.houses[house].totalUnits,
            // Without sales the expected loss is unknown. The margin of one sale still compares the materials.
            unitCostCopper: route.unitCostCopper, netCopper: route.profitPerUnitCopper ?? (route.unitCostCopper == null ? null :
              round2(route.houses[house].unitPriceCopper * (1 - saleCutPercent[house] / 100) - route.unitCostCopper)), salesPerDay: l.salesPerDay, pace: l.pace} : {priceCopper: null})}
      }
      return {item, name: ctx.zh ? zh : en, minLevel, minutes, held: held(ctx, item), houses}
    })
    const [, kind, , , stats] = effects.get(learned[0])
    const why = !best ? (ctx.zh ? '没有可靠的盈利报价。' : 'No reliable profitable quote.')
      : !best.make ? (best.stock ? ctx.zh ? '先卖库存。' : 'Sell stock first.' : ctx.zh ? '同类里最划算，但现在不值得做，原因见制作清单。' : 'Best of its kind, but not worth making now. makeList says why.')
      : best.trial ? (ctx.zh ? '销量不确定，只试一份。' : 'Sales uncertain. Test one.')
      : ctx.zh ? '同类买家中可行的首选批次。' : 'Best feasible batch for these buyers.'
    const own = members.some(m => m.held || Object.values(m.houses).some(h => h.listed || h.sold || h.expired || h.cancelled || h.unassignedFailures))
    if (best || own) groups.push({own, worth: best?.profit ?? 0, make: Math.floor(best?.make ?? 0), kind, stats, members, bestItem: best?.row.item ?? null, bestHouse: best?.row.bestHouse ?? null,
      bestName: members.find(m => m.item === best?.row.item)?.name ?? null, why})
  }
  return groups.sort((a, b) => b.own - a.own || b.worth - a.worth).map(({own, worth, ...group}) => group)
}

function stop(m, reason) {
  m.make = 0
  m.stop = reason
}

// Reserve a 24-hour listing. For unknown grouping, rounding down costs
// most in one lot, but the minimum fee can cost more on separate singles.
export function listingDeposit(current, item, house, vendor, units, single) {
  const lot = auctionDeposit(vendor, house, units)
  const fee = lot.estimatedCopper?.[lot.hours.indexOf(24)]
  if (fee == null) return single == null ? null : single * units
  const market = current.byHouse?.get(house)
  const oneLot = market && market.selection !== 'assumed' && market.current[item]?.[6] === false
  return oneLot ? fee : Math.max(fee, single * units)
}

// Spend only on whole crafts. Each accepted cart consumes stock and depth for all later rows.
export function capitalPlan(ctx, current, makes, cartFor) {
  const [onHandCopper, as_of, src] = ctx.cash
  const say = (en, zh) => ctx.zh ? zh : en
  const rows = []
  if (onHandCopper == null) return {onHandCopper, as_of, why: 'No balance recorded.', rows, totalCashCopper: null,
    reason: say('Gold unknown. Check your bags before buying.', '金币未知，购买前请先查看背包。')}
  const {repair} = ctx
  const repairCopper = repair?.data?.copper > 0 && repair.eventTime <= ctx.own.now && ctx.own.now - repair.eventTime < 86400 ? repair.data.copper : 0
  let tiedUpCopper = 0
  const traded = new Set(ctx.own.results.map(r => r.item))
  for (const h of Object.values(ctx.own.houses)) for (const r of h.items) traded.add(r.item)
  for (const [id, routes] of current.routes) {
    if (!traded.has(id)) continue
    // Unsold goods are worth what they bring in, never more than they cost to make.
    const cost = routes.find(r => r.unitCostCopper != null)?.unitCostCopper
    const value = Math.max(...routes.map(r => r.houses[r.bestHouse].unitPriceCopper ?? 0))
    if (cost && value) tiedUpCopper += Math.round((ctx.holdings.get(id)?.quantity ?? 0) * Math.min(cost, value))
  }
  const available = Math.max(0, onHandCopper - repairCopper)
  let safetyCeilingRemaining = Math.floor(available / 2)
  const claimed = new Set(), allocated = new Set(), inventoryApplied = new Set()
  const stock = new Map([...ctx.stock].map(([id, row]) => [id, row.availableUnits]))
  const bought = new Map(), placed = new Set(), clocks = new Set(), weights = new Map()
  const limits = {add: (text, weight = 0) => weights.set(text, (weights.get(text) ?? 0) + weight)}
  let downside = 0, variance = 0, trialReserveCopper = 0
  let totalCashCopper = 0, depositCopper = 0, trialLossCopper = 0, goldLimited = false
  if (!ctx.recipes.size) limits.add(say('no learned recipes recorded', '尚未记录学会的配方'))
  if (repairCopper) limits.add(say('repairs', '修理费'))
  if (tiedUpCopper) limits.add(say('unsold stock', '未卖出的库存'))
  for (const routes of current.routes.values()) {
    if (routes.some(r => r.warnings.includes('on_cooldown'))) limits.add(say('cooldown', '冷却中'))
    if (routes.some(r => r.liquidity.salesPerDay === 0)) limits.add(say('no sales', '没有成交'))
  }
  if (!makes.length && !weights.size) limits.add(say('no proven profitable demand or missing prices', '缺少有利润的需求或报价'))
  for (const m of makes) {
    const {row, trial, failures, target, window} = m
    let existing = m.stock
    const weight = m.profit || 0
    const {item, bestHouse: house, expectedYield, recipe, liquidity} = row
    const group = substitutes.get(item) ?? item
    const route = item + ':' + house
    // With independent demand and enough daily lows each item/house gets
    // one order. Shared inventory offsets the first route only.
    if (allocated.has(route) || claimed.has(group) && !target) {
      if (!inventoryApplied.has(item) && substitutes.has(item) && m.make > 0 && !row.sellInstead) ctx.batch?.limit('sameEffect')
      stop(m, 'same_effect')
      continue
    }
    if (target) {
      existing = listed(ctx, item, house) + (inventoryApplied.has(item) ? 0 : held(ctx, item))
      m.make = Math.min(Math.max(0, target - existing), row.availableUnits ?? Infinity)
    }
    if (failures && !m.make) limits.add(say('sales and returns', '成交与退货'), weight)
    if (!liquidity.sold) limits.add(say('no recorded sales for this item here', '这件物品在本拍卖行没有成交记录'), weight)
    if (liquidity.pace === 'heavy_supply') limits.add(say('heavy supply', '在售量过多'), weight)
    if (row.sellInstead && m.make) stop(m, 'sell_materials_instead')
    if (!m.make || m.unproven || ctx.news?.marketUnavailable || row.sellInstead) {
      if (existing) limits.add(say('sell stock first', '先卖库存'), weight)
      else if (!m.stop) limits.add(say('verify prices or recipe', '核对价格或配方'), weight)
      continue
    }
    const clock = row.cooldown && cooldownKey(recipe.id)
    if (clock && (row.cooldown.maxCraftsNow === 0 || clocks.has(clock))) {
      stop(m, 'shared_cooldown')
      limits.add(say('cooldown', '冷却中'), weight)
      continue
    }
    const plan = ctx.recipes.get(item).find(p => p.recipeId === recipe.id)
    const mats = plan.reagents.map(r => [r.item, r.need / plan.quantity])
    const quote = row.houses[house]
    // Ingredient availability limits the cart, not the selling pace.
    const daily = target && !liquidity.marketSalesPerDay ? repeatDemand(liquidity) : quote.salesPerDay ?? m.daily
    const newStations = (row.stations ?? []).filter(s => s.usedUp && !placed.has(s.item))
    const fixed = newStations.reduce((sum, s) => sum + s.costCopper, 0)
    const stationShortfall = scenario => fixed > 0 && scenario?.profitLow < 0 && scenario.profitLow + fixed >= 0
    const remaining = available - totalCashCopper - depositCopper
    const lower = liquidity.dailyRange?.[0] ?? 0
    const repeat = liquidity.repeatDayUnits ?? 0
    const history = Math.min(liquidity.sales ?? 0, 1 + 2 * repeat)
    const support = 2 * (lower + history / Math.sqrt(1 + (liquidity.cohort ?? 0)))
    const vendor = ctx.facts[item]
    const recovery = vendor?.sellObserved ? vendor.sell : null
    const fee = units => listingDeposit(current, item, house, vendor?.sell, units, quote.depositCopper)
    const batch = crafts => {
      const cart = cartFor(plan, mats, crafts, stock, row)
      const list = cart.shoppingList
      if (list.totalCopper == null || list.comparisonLimitReached) return null
      const stations = newStations.filter(s => !(stock.get(s.item) > 0))
      const purchases = [...list.items, ...stations.flatMap(s => s.purchases)]
      const needed = new Map()
      for (const line of purchases) if (line.source === 'auction') {
        const price = current.inputs[line.item]
        const count = (needed.get(line.item) ?? bought.get(line.item) ?? 0) + line.quantity
        if (!price || price.stale || price.house !== line.house) return null
        // An unmeasured input supports a single trial cart, never repeated purchases.
        if (price.missingDepth ? crafts > 1 || bought.has(line.item) : count > price.accessible) return null
        needed.set(line.item, count)
      }
      const cashNeededCopper = list.totalCopper + stations.reduce((sum, s) => sum + s.costCopper, 0)
      const expectedUnits = round2(crafts * expectedYield)
      const deposit = fee(Math.ceil(expectedUnits))
      if (deposit == null) return null
      if (cashNeededCopper + deposit > remaining) return 'cash'
      // Use the actual whole cart. Stock can be dearer to sell separately than to replace by crafting.
      let cost = list.totalCopper + fixed
      if (cart.stockUsed.length) {
        const replacement = cartFor(plan, mats, crafts, new Map(), row).shoppingList
        if (replacement.totalCopper == null || replacement.comparisonLimitReached) return null
        const owned = cart.stockUsed.reduce((sum, {item, quantity}) => {
          const p = current.inputs[item]
          const resale = p && !p.stale && ctx.facts[item]?.bop !== true ? p.listCopper : null
          return sum + quantity * Math.max(ctx.facts[item]?.sell ?? 0, resale ? resale - Math.floor(resale * saleCutPercent[p.house] / 100) : 0)
        }, 0)
        cost = fixed + Math.max(replacement.totalCopper, list.totalCopper + owned)
      }
      const quantity = Math.floor(expectedUnits)
      const timing = daily > 0 ? lotTiming(quantity, daily, fee) :
        {daysToSell: null, lostDeposits: deposit}
      const scenario = window && outcomes(window, house, quantity, cost, timing.lostDeposits)
      const expectedProfitCopper = Math.round(expectedUnits * afterCut(quote.unitPriceCopper, house) - cost - timing.lostDeposits)
      // A covered sale reduces price risk, but the order could still go unsold.
      const unsold = Math.max(0, cost + deposit - (recovery ?? 0) * Math.floor(expectedUnits))
      const loss = target && scenario.profitLow >= 0 ? Math.min(unsold, deposit) : unsold
      const chance = daily && liquidity.dailyRange ? support / (support + existing + expectedUnits) : null
      const miss = 1 - (chance ?? 0)
      const mean = downside + miss * loss
      const spread = variance + miss * (1 - miss) * loss ** 2
      const reserve = Math.ceil(Math.sqrt(mean ** 2 + spread))
      const free = remaining - cashNeededCopper - deposit
      // Stress the purse against all funded goods failing together, even for independent bets.
      const cushion = (free - reserve) * free / Math.max(1, remaining + tiedUpCopper + trialLossCopper + loss)
      const fallback = row.atRecentPrice?.profitPerUnitCopper ?? row.profitPerUnitCopper
      const gain = expectedProfitCopper + expectedUnits * Math.min(0, fallback - row.profitPerUnitCopper)
      // With no rate, stress a single sale against a week of failures on both cost and proceeds.
      if (free < trialReserveCopper) return 'cash'
      if (!repeat && unsold > safetyCeilingRemaining) return 'ceiling'
      if (reserve > free || miss * loss ** 2 > cushion * gain * (chance ?? 1 / 49) ||
          (2 * loss > remaining && repeat < expectedUnits)) return target && stationShortfall(scenario) ? 'station' : 'risk'
      return {cart, crafts, expectedUnits, stations, purchases, cashNeededCopper, cost, deposit, loss: unsold, mean, spread, chance, reserve,
        scenario, expectedProfitCopper, daysToSell: timing.daysToSell}
    }
    // A larger cart can lose more deposits, cross an ingredient price tier
    // or cover a fixed station. Compare whole carts before reserving anything.
    const max = Math.max(existing || target ? 0 : 1, Math.floor(m.make / expectedYield))
    let selected, rejected, limit = 'demand'
    const score = x => x.scenario?.profitUsual ?? x.expectedProfitCopper
    const check = count => {
      const attempt = batch(count)
      if (!attempt?.cart) {
        if (!selected || count > selected.crafts) limit = attempt ?? 'supply'
        return attempt
      }
      if (attempt.scenario?.profitLow < 0) {
        rejected = attempt
        return stationShortfall(attempt.scenario) ? 'station' : 'loss'
      }
      if (!selected || score(attempt) > score(selected) ||
          score(attempt) === score(selected) && count < selected.crafts) selected = attempt
      return attempt
    }
    // Compare a full yield cycle on large books so a single fractional
    // craft cannot reverse the search. Check every cart near the peak.
    const step = Number.isInteger(expectedYield) ? 1 : 10
    let lo = 1, hi = max
    while (hi - lo > 3 * step) {
      const mid = Math.floor((lo + hi - step) / 2), left = check(mid)
      if (left === 'station') lo = mid + 1
      else if (!left?.cart) hi = mid - 1
      else {
        const right = check(mid + step)
        if (right?.cart && score(right) > score(left)) lo = mid + 1
        else hi = mid + step - 1
      }
    }
    for (let count = hi; count >= lo; count--) check(count)
    if (selected?.crafts === max) limit = 'demand'
    if (!selected) selected = rejected
    if (limit === 'ceiling') {
      limits.add(say('safety ceiling of half the free gold for goods sold on fewer than two days', '成交不足两天的商品合计亏损安全上限为可用金币的一半'), Infinity)
      limit = 'risk'
    } else if (limit === 'risk') limits.add(say('gold loss limit', '亏损上限'), weight)
    if (limit === 'cash' || limit === 'risk') goldLimited = true
    if (limit !== 'demand') ctx.batch?.limit(limit === 'cash' ? 'budget' : limit)
    if (limit === 'cash') limits.add(say('gold after deposits', '预留押金后的金币'), weight)
    if (!selected) {
      if (limit === 'supply') limits.add(say('material supply', '材料供应'), weight)
      stop(m, limit === 'risk' ? 'loss_limit' : limit === 'cash' ? 'gold_limit' : limit === 'station' ? 'station_not_paid_back' : 'batch_too_large')
      continue
    }
    const {cart, crafts, expectedUnits, stations, cashNeededCopper, cost, deposit, loss, mean, spread, chance, reserve} = selected
    const quantity = Math.floor(expectedUnits)
    const {scenario, expectedProfitCopper, daysToSell} = selected
    if (scenario?.profitLow < 0) {
      if (stationShortfall(scenario)) ctx.batch?.limit('station')
      if (quantity === 1) ctx.batch?.bet({item, profession: plan.profession, sellHouse: house, units: quantity,
        spendCopper: cashNeededCopper, ...scenario})
      stop(m, 'loss_at_recent_low')
      continue
    }
    const recent = row.atRecentPrice
    const low = recent ? Math.round(expectedProfitCopper + expectedUnits * (recent.profitPerUnitCopper - row.profitPerUnitCopper)) : expectedProfitCopper
    if (Math.min(low, expectedProfitCopper) <= 0) {
      stop(m, fixed ? 'station_not_paid_back' : 'sell_materials_instead')
      limits.add(say('batch cost', '整批成本'), weight)
      continue
    }
    // The range follows the recent price even when most of the profit would survive it.
    const dip = Math.max(0, quote.unitPriceCopper - (liquidity.recentCopper ?? quote.unitPriceCopper)) * (1 - saleCutPercent[house] / 100)
    const materialsToBuy = selected.purchases.map(({item, name, quantity, source, totalCopper, house}) => ({item, name, quantity, source, totalCopper, ...(house && {house})}))
    const fromStock = [...cart.stockUsed, ...newStations.filter(s => !stations.includes(s)).map(s => ({item: s.item, name: s.name, quantity: 1}))]
    const entry = {item, recipeId: recipe.id, name: row.name, house, crafts, quantity, ...(expectedUnits !== quantity ? {expectedUnits} : {}), priceCopper: quote.unitPriceCopper,
      materialsToBuy, ...(fromStock.length ? {fromStock} : {}), cashNeededCopper, costCopper: cost, depositCopper: deposit,
      expectedProfitCopper, profitRangeCopper: [Math.min(low, Math.round(expectedProfitCopper - expectedUnits * dip)) - deposit, expectedProfitCopper], lossAtRiskCopper: loss,
      dailyRange: liquidity.dailyRange, daysToSell,
      ...(daysToSell == null && {why: say('No measured sale time for this trial.', '试售没有可估算的销量。')}),
      limit: limit !== 'demand' ? limit : clock ? 'cooldown' : trial ? 'trial' : failures ? 'returns' : 'demand',
      ...(row.stations?.length && !newStations.length ? {sharesStation: row.stations.map(s => s.name).join('+')} : {}),
      sold: liquidity.sold, failures, ...(liquidity.unassignedFailures ? {confidence: 'low'} : {}), ...(trial ? {trial: true} : {})}
    if (row.warnings.includes('unknown_depth')) {
      entry.missingDepth = true
      entry.depthNote = say('Verify the house and quantities at each price before trying one craft.', '各档数量未知，先核对拍卖行和数量，最多试做一次。')
    }
    if (entry.limit === 'demand' || (entry.limit === 'returns' && target)) {
      if (row.availableUnits != null && m.make === row.availableUnits) ctx.batch?.limit('supply')
      else ctx.batch?.demandLimit(target, liquidity)
    }
    ctx.batch?.fund(scenario && {item, kind: 'craft', sellHouse: house, profession: plan.profession, crafts, units: quantity,
      spendCopper: cashNeededCopper, depositCopper: deposit, ...scenario, soldInWeek: liquidity.sold,
      ...(target && failures ? {netSoldInWeek: netSoldUnits(liquidity)} : {}),
      ...(cost !== cashNeededCopper && {costCopper: cost}),
      materials: materialsToBuy.map(({name, ...line}) => {
        const p = line.source === 'auction' && current.inputs[line.item]
        return p ? {...line, src: p.source, as_of: p.seen} : line
      }), ...(fromStock.length && {fromStock: fromStock.map(({item, quantity}) => ({item, quantity}))})}, entry.daysToSell, liquidity.shareBasis, expectedProfitCopper)
    allocated.add(route)
    inventoryApplied.add(item)
    claimed.add(group)
    m.accepted = true
    depositCopper += deposit
    trialReserveCopper = reserve
    downside = mean
    variance = spread
    if (!repeat) safetyCeilingRemaining -= loss
    trialLossCopper += loss
    entry.trialSaleChance = chance == null ? null : round2(chance)
    if (quote.warnings.includes('thin_market')) entry.warnings = ['thin_market']
    if (clock) clocks.add(clock)
    for (const r of fromStock) stock.set(r.item, stock.get(r.item) - r.quantity)
    for (const s of row.stations ?? []) placed.add(s.item)
    for (const line of materialsToBuy) if (line.source === 'auction') bought.set(line.item, (bought.get(line.item) ?? 0) + line.quantity)
    rows.push(entry)
    totalCashCopper += cashNeededCopper
    m.make = quantity
    if (!trial) limits.add(clock ? say('cooldown', '冷却时间') : row.availableUnits <= 2 * daily ? say('material supply', '材料供应') :
      failures ? say('sales and returns', '成交与退货') : liquidity.sold ? say('demand and holding cost', '需求与库存成本') : say('estimated demand', '预估需求'), weight)
  }
  if (rows.some(row => row.warnings)) limits.add(say('thin market', '在售稀少'), Infinity)
  if (!weights.size) limits.add(say('demand', '需求'))
  const reasons = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([text]) => text).join(ctx.zh ? '、' : ', ')
  return {onHandCopper, as_of, src, ...(!as_of ? {why: 'Undated balance.'} : {}), ...(tiedUpCopper ? {tiedUpCopper} : {}), ...(repairCopper ? {repairCopper} : {}), rows, totalCashCopper, depositCopper,
    remainingCopper: available - totalCashCopper - depositCopper, trialLossCopper, trialReserveCopper, worstCaseLossCopper: trialLossCopper, goldLimited,
    reason: say(`Plan ${money(totalCashCopper)} from ${money(onHandCopper)}. ${goldLimited ? '' : 'There is gold enough. '}Limited by ${reasons}.`,
      `现有 ${money(onHandCopper)}，计划花 ${money(totalCashCopper)}。${goldLimited ? '' : '不是缺金币。'}限制：${reasons}。`)}
}
