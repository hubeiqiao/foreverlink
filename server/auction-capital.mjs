// All quantities are finished units except crafts and the ingredient counts. A house gets
// its own demand and listings. Inventory, spending and ingredient depth belong to the player.
import boosts from '../data/leveling-boosts.json' with {type: 'json'}
import {money, round2} from './auction-economics.mjs'
import {GOLD_SHARE} from './auction-flips.mjs'
import {saleCutPercent} from './auction-deposits.mjs'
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
  // The median size of the player's own lots guards against scaling a single good day.
  const lots = ctx.own.results.filter(r => r.house === house && r.item === item && r.quantity > 0).map(r => r.quantity)
  for (const lot of ctx.own.houses[house]?.items ?? []) if (lot.item === item) lots.push(lot.quantity)
  lots.sort((a, b) => a - b)
  // Goods sold one at a time have no stack size, so a lot of one limits nothing.
  const middle = lots[Math.floor((lots.length - 1) / 2)], usual = middle > 1 ? middle : undefined
  const failures = l.expired + l.cancelled + (l.unassignedFailures ?? 0)
  // The player's own rate was reached against the competition, so a crowded house shortens the batch to a day
  // and returns shrink it. An estimated rate takes the whole supply discount.
  const days = l.sold && l.pace !== 'heavy_supply' ? 2 : 1
  const returning = failures > 0 && failures >= l.sold && !l.recent
  const share = l.sold ? l.sold / (l.sold + failures) : l.orderWeight ?? 1
  const limit = Math.min(days * daily, usual ? daily + usual : Infinity)
  // Under one sale in two days, or a crowded market the player never sold in: a test, not a batch.
  const trial = test || l.pace === 'uncounted' || l.pace === 'slow_market' || (daily < 0.5 && !l.recent)
  const unproven = trial || (l.pace === 'heavy_supply' && !l.sold)
  const units = trial ? 1 : Math.max(Math.min(row.expectedYield, limit), 1, Math.floor(limit * share),
    // What sold in the last two days can sell once more, up to a usual lot.
    l.recent ? Math.floor(Math.min(l.recent.sold, usual ? daily + usual : Infinity)) : 0)
  const remaining = Math.max(0, units - stock)
  const make = returning ? 0 : Math.min(remaining,
    row.cooldown ? row.expectedYield : row.availableUnits ?? Infinity)
  return {make, stock, ownStock: held(ctx, item) + listed(ctx, item, house), usual, failures, returning, daily, trial, risky: unproven}
}

export function effectGroups(ctx, routes, makes) {
  const groups = []
  for (const ids of boosts.sameEffect) {
    const learned = ids.filter(id => ctx.recipes.has(id))
    if (learned.length < 2) continue
    const choices = makes.filter(m => learned.includes(m.row.item))
    const best = choices.find(m => m.make > 0 && !m.unproven) ?? choices.find(m => !m.unproven)
    const members = learned.map(item => {
      const [, , minLevel, minutes, , en, zh] = effects.get(item)
      const houses = {}
      for (const house of ['faction', 'neutral']) {
        const route = routes.get(item)?.filter(r => r.bestHouse === house)
          .sort((a, b) => (b.profitPerUnitCopper ?? -Infinity) - (a.profitPerUnitCopper ?? -Infinity))[0]
        const l = route?.liquidity ?? ctx.own.byHouse[house][item]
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
    const why = () => !best ? (ctx.zh ? '没有可靠的盈利报价。' : 'No reliable profitable quote.')
      : best.stop === 'answer_size' ? (ctx.zh ? '值得做，但这次列不下。按专业单独再问一次。' : 'Worth making, but this list is full. Ask again for its profession alone.')
      : !best.make ? (best.stock ? ctx.zh ? '先卖库存。' : 'Sell stock first.' : ctx.zh ? '同类里最划算，但现在不值得做，原因见制作清单。' : 'Best of its kind, but not worth making now. makeList says why.')
      : best.trial ? (ctx.zh ? '销量不确定，只试一份。' : 'Sales uncertain. Test one.')
      : ctx.zh ? '考虑销量和竞争后，预计每天赚得最多。' : 'Best daily profit after allowing for sales and competing stock.'
    const own = members.some(m => m.held || Object.values(m.houses).some(h => h.listed || h.sold || h.expired || h.cancelled || h.unassignedFailures))
    if (best || own) groups.push({own, worth: best?.profit ?? 0, pick: best, kind, stats, members, bestItem: best?.row.item ?? null, bestHouse: best?.row.bestHouse ?? null,
      bestName: members.find(m => m.item === best?.row.item)?.name ?? null, why})
    // Only one substitute can claim the same buyers, even when the first batch uses little cash.
    for (const m of choices) if (m !== best && m.make) stop(m, 'same_effect')
  }
  // What the player already trades first, then what pays most.
  return groups.sort((a, b) => b.own - a.own || b.worth - a.worth).map(({own, worth, ...group}) => group)
}

// The plan decides the quantities, so the groups read them afterwards.
export const settleGroups = groups => groups.map(({pick, why, ...group}) => ({...group, make: Math.floor(pick?.make ?? 0), why: why()}))

function stop(m, reason) {
  m.make = 0
  m.stop = reason
}

// Spend only on whole crafts. Each accepted cart consumes stock and depth for all later rows.
// About fourteen crafts with their materials. The rest of the answer still needs its share.
const PLAN_BYTES = 6000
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
  // The stock is already paid for. Reduce risk as more of the player's working capital sits unsold.
  const liquid = Math.max(0, onHandCopper - repairCopper)
  const available = liquid ? Math.floor(liquid * liquid / (liquid + tiedUpCopper)) : 0
  const stock = new Map([...ctx.stock].map(([id, row]) => [id, row.availableUnits]))
  const bought = new Map(), placed = new Set(), clocks = new Set(), weights = new Map()
  // The answer names the three facts that decided most, by the daily profit or the gold behind each.
  const limits = {add: (text, weight = 0) => weights.set(text, (weights.get(text) ?? 0) + weight)}
  let totalCashCopper = 0, trialSpent = 0, bytes = 0, goldLimited = false
  if (!ctx.recipes.size) limits.add(say('no learned recipes recorded', '尚未记录学会的配方'))
  if (repairCopper) limits.add(say('repairs', '修理费'))
  if (tiedUpCopper) limits.add(say('unsold stock', '未卖出的库存'))
  for (const routes of current.routes.values()) {
    if (routes.some(r => r.warnings.includes('on_cooldown'))) limits.add(say('cooldown', '冷却中'))
    if (routes.some(r => r.liquidity.salesPerDay === 0)) limits.add(say('no sales', '没有成交'))
  }
  if (!makes.length && !weights.size) limits.add(say('no proven profitable demand or missing prices', '缺少有利润的需求或报价'))
  // What the player has sold comes before what is only estimated. The order is otherwise kept.
  const provenFirst = [...makes].sort((a, b) => Number(b.row.liquidity.sold > 0) - Number(a.row.liquidity.sold > 0))
  for (const m of provenFirst) {
    const {row, daily, trial, risky, stock: existing, usual, failures} = m
    const weight = m.profit || 0
    const {item, bestHouse: house, expectedYield, recipe, liquidity} = row
    if (failures) limits.add(say('returns', '退货'), weight)
    if (trial && !liquidity.sold) limits.add(say('no reliable sales history', '缺少可靠销量'), weight)
    if (usual && usual < daily) limits.add(say('usual stack size', '平时每组数量'), weight)
    if (liquidity.pace === 'heavy_supply') limits.add(say('heavy supply', '在售量过多'), weight)
    if (m.returning) continue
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
    // One placed object serves every craft of the plan made in the same quarter of an hour.
    const shared = !!row.stations?.length && row.stations.every(s => placed.has(s.item))
    const fixed = shared ? 0 : row.stationCostCopper ?? 0
    const perCraft = Math.max(1, Math.round((row.unitCostCopper - (row.stationPerUnitCopper ?? 0)) * expectedYield))
    // Keep enough for a repeat craft. A large wallet can scale a normal lot, but a single item
    // gets less of it as the number of affordable lots grows. A costly lot always leaves cash over.
    const remaining = available - totalCashCopper
    const lotCost = Math.max(perCraft, (usual ?? expectedYield) * row.unitCostCopper)
    const budget = Math.max(0, Math.min(remaining - perCraft, remaining / (1 + Math.sqrt(remaining / lotCost)),
      // Goods nobody has proven share the slice of gold a single flip may use, so a test fits the player's purse.
      risky ? available * GOLD_SHARE - trialSpent : Infinity))
    const batch = crafts => {
      const cart = cartFor(plan, mats, crafts, stock)
      const {shoppingList: list} = cart
      if (list.totalCopper == null || list.comparisonLimitReached || list.items.some(line => line.source === 'auction' &&
          ((bought.get(line.item) ?? 0) + line.quantity > current.inputs[line.item].accessible || current.inputs[line.item].stale))) return null
      const stations = (row.stations ?? []).filter(s => s.usedUp && !placed.has(s.item) && !(stock.get(s.item) > 0))
      const cashNeededCopper = list.totalCopper + stations.reduce((sum, s) => sum + s.costCopper, 0)
      // A test also risks the player's own materials, not only the cash still to spend.
      const atRisk = risky ? Math.max(cashNeededCopper, perCraft * crafts) : cashNeededCopper
      if (atRisk > budget) return {overBudget: true}
      return {cart, stations, cashNeededCopper, atRisk, crafts}
    }
    let lo = 1, hi = Math.floor(m.make / expectedYield), selected, gold = false
    // One craft of a dish that yields 1.5 is the smallest batch there is.
    if (expectedYield < 2 && m.make >= 1) hi = Math.max(1, hi)
    while (lo <= hi) {
      const count = Math.floor((lo + hi) / 2), attempt = batch(count)
      if (attempt && !attempt.overBudget) {
        selected = attempt
        lo = count + 1
      } else {
        gold ||= !!attempt?.overBudget
        hi = count - 1
      }
    }
    if (gold && !risky) goldLimited = true
    if (gold) limits.add(risky ? say('small test budget', '试卖预算') : say('gold kept for other crafts', '为其他配方留出金币'), weight)
    if (!selected) {
      if (!gold) limits.add(say('demand or material supply', '需求或材料供应'), weight)
      stop(m, gold ? 'gold_limit' : 'batch_too_large')
      continue
    }
    const {cart, crafts, stations, cashNeededCopper, atRisk} = selected
    const expectedUnits = round2(crafts * expectedYield), quantity = Math.floor(expectedUnits)
    const margin = row.atRecentPrice?.profitPerUnitCopper ?? row.profitPerUnitCopper
    const expectedProfitCopper = Math.round(expectedUnits * (margin + (row.stationPerUnitCopper ?? 0)) - fixed)
    // Pennies only matter to a small purse. A slow seller counts by its whole batch, a fast one by the day.
    // Where nobody counted sales, one test finds out.
    if (!m.test && expectedProfitCopper > 0 && margin * Math.max(expectedUnits, daily) < Math.min(5000, available / 200)) {
      stop(m, 'too_little_profit')
      limits.add(say('the rest earns too little', '其余利润太小'), weight)
      continue
    }
    if (expectedProfitCopper <= 0) {
      stop(m, 'station_not_paid_back')
      limits.add(say('station cost', '设施成本'), weight)
      continue
    }
    const materialsToBuy = cart.shoppingList.items.map(({item, name, quantity, source, totalCopper}) => ({item, name, quantity, source, totalCopper}))
    for (const s of stations) materialsToBuy.push({item: s.item, name: s.name, quantity: 1, source: s.costBasis ?? 'station', totalCopper: s.costCopper})
    const entry = {item, name: row.name, house, crafts, quantity, ...(expectedUnits !== quantity ? {expectedUnits} : {}), priceCopper: row.houses[house].unitPriceCopper,
      materialsToBuy, ...(cart.stockUsed.length ? {fromStock: cart.stockUsed.map(r => ({item: r.item, name: ctx.itemName(r.item), quantity: r.quantity}))} : {}),
      cashNeededCopper, expectedProfitCopper, daysToSell: daily > 0 ? round2((expectedUnits + existing) / daily) : null,
      ...(shared ? {sharesStation: row.stations.map(s => s.name).join('+')} : {}), sold: liquidity.sold, failures, ...(usual ? {usualLot: usual} : {}), ...(liquidity.unassignedFailures ? {confidence: 'low'} : {}), ...(trial ? {trial: true} : {})}
    bytes += new TextEncoder().encode(JSON.stringify(entry)).length
    if (bytes > PLAN_BYTES) {
      limits.add(say('answer size', '篇幅限制'), weight)
      stop(m, 'answer_size')
      continue
    }
    if (clock) clocks.add(clock)
    for (const r of cart.stockUsed) stock.set(r.item, stock.get(r.item) - r.quantity)
    for (const s of row.stations ?? []) if (s.usedUp && !placed.has(s.item) && !stations.includes(s)) stock.set(s.item, stock.get(s.item) - 1)
    for (const s of row.stations ?? []) placed.add(s.item)
    for (const line of materialsToBuy) if (line.source === 'auction') bought.set(line.item, (bought.get(line.item) ?? 0) + line.quantity)
    rows.push(entry)
    totalCashCopper += cashNeededCopper
    if (risky) trialSpent += atRisk
    m.make = quantity
    if (!trial) limits.add(clock ? say('cooldown', '冷却时间') : row.availableUnits <= 2 * daily ? say('material supply', '材料供应') :
      failures ? say('sales and returns', '成交与退货') : liquidity.sold ? say('own sales and two days of demand', '个人销量与两天需求') : say('estimated demand', '预估需求'), weight)
  }
  if (!weights.size) limits.add(say('demand', '需求'))
  const reasons = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([text]) => text).join(ctx.zh ? '、' : ', ')
  return {onHandCopper, as_of, src, ...(!as_of ? {why: 'Undated balance.'} : {}), ...(tiedUpCopper ? {tiedUpCopper} : {}), ...(repairCopper ? {repairCopper} : {}), rows, totalCashCopper,
    reason: say(`Plan ${money(totalCashCopper)} from ${money(onHandCopper)}. ${goldLimited ? '' : 'There is gold enough. '}Limited by ${reasons}.`,
      `现有 ${money(onHandCopper)}，计划花 ${money(totalCashCopper)}。${goldLimited ? '' : '不是缺金币。'}限制：${reasons}。`)}
}
