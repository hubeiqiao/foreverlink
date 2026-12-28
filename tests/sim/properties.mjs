// Randomized single-route checks. Test production arithmetic and allocation, without network or Git.
import assert from 'node:assert/strict'
import {expectedSales, ownOutcomes} from '../../server/auction-economics.mjs'
import {capitalPlan, demand} from '../../server/auction-capital.mjs'
import {day, epoch} from './engine.mjs'
import {modes, observe} from './observations.mjs'

let seed = 811
const random = max => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * max)
const item = 500001, house = 'faction', states = 2400
let plans = 0, funded = 0, largest = 0, factor = 1, same = 1, step = 0
function finite(value) {
  if (typeof value === 'number') assert.ok(Number.isFinite(value))
  if (value && typeof value === 'object') for (const field of Object.values(value)) finite(field)
}

// Guard the observation boundary itself. No latent offer size or true post time in old mail.
const trades = Array.from({length: 100}, (_, i) => ({at: epoch - i * 60, item, house,
  postedAt: epoch - day, offered: 10, quantity: 4, status: 'sold', gross: 80000}))
const perfect = observe(trades, 'perfect', seed), last = observe(trades, 'last', seed)
const mail = observe(trades, 'mail', seed), mixed = observe(trades, 'mixed', seed)
assert.deepEqual(perfect.postings[item], [[epoch - day, 20000, 10]])
assert.deepEqual(new Set(last.results.map(r => r.at - r.seenListedAt)), new Set([300,1200]))
assert.ok(!Object.keys(last.postings).length && !Object.keys(mail.postings).length)
assert.ok(mail.results.every(r => !('seenListedAt' in r || 'postedAt' in r || 'offered' in r)))
assert.ok(mixed.results.length > 0 && mixed.results.length < 2 * trades.length)
assert.ok(mixed.results.every(r => r.quantity === 2 && r.gross === 40000))
assert.deepEqual(mixed, observe(trades, 'mixed', seed))

for (let i = 0; i < states; i++) {
  const cash = 40000 + random(5960000), repair = random(cash / 4), stock = random(5)
  const cost = 100 + random([1500, 10000, 250000, 2600000][i % 4]), price = cost + 100 + random(cost * 2)
  const units = 5 + random(120), listings = 1 + random(15), dropsPerDay = random(5000)
  const regionCap = random(2) ? 0.1 + random(60) : null
  const past = Array.from({length: 4 + random(6)}, (_, j) => {
    const at = epoch - (j + 1) * 48000 - random(16000), quantity = 1 + random(8)
    return {item, house, quantity, at, postedAt: at - day, offered: quantity + random(5), gross: price * quantity, status: 'sold'}
  })
  function plan(events, mode, delta = 0, held = stock) {
    const data = observe(events, mode, i), own = ownOutcomes(data, house, item, epoch, price)
    const rate = expectedSales({own, regionCap})
    const liquidity = {sold: 0, expired: 0, cancelled: 0, ...own, ...rate}
    const daily = rate.salesPerDay ?? 0
    const quote = {totalUnits: units, depositCopper: 10, unitPriceCopper: price, netPerUnitCopper: price - Math.floor(price * 0.05), warnings: []}
    const unitCostCopper = cost + delta
    const row = {item, bestHouse: house, expectedYield: 1, recipe: {id: 7}, houses: {faction: quote}, liquidity,
      warnings: [], unitCostCopper, profitPerUnitCopper: quote.netPerUnitCopper - unitCostCopper}
    const ctx = {own: {...data, now: epoch, houses: {}, all: {byHouse: {}}}, cash: [cash, epoch, 'synthetic'],
      stock: new Map([[item,{availableUnits: held}]]), holdings: new Map([[item,{quantity: held}]]), facts: {},
      recipes: new Map([[item,[{recipeId: 7, reagents: [], quantity: 1}]]]), repair: {data: {copper: repair}, eventTime: epoch}}
    const m = {row, ...demand(ctx, row, daily, !daily)}
    const result = capitalPlan(ctx, {routes: new Map([[item,[row]]])}, [m], (_, __, crafts) =>
      ({stockUsed: [], shoppingList: {items: [], totalCopper: unitCostCopper * crafts}}))
    plans++
    finite(result)
    assert.ok(result.remainingCopper >= result.trialReserveCopper && result.trialReserveCopper >= 0)
    assert.equal(result.remainingCopper + result.totalCashCopper + result.depositCopper + repair, cash)
    const q = result.rows[0]?.quantity ?? 0
    if (q) {
      funded++
      const loss = result.worstCaseLossCopper, free = result.remainingCopper
      assert.ok(loss <= cash - repair)
      const bound = (free - result.trialReserveCopper) * free / (cash - repair + (result.tiedUpCopper ?? 0) + loss)
      const gain = result.rows[0].expectedProfitCopper
      const chance = result.rows[0].trialSaleChance
      if (chance != null) assert.ok((0.995 - chance) * loss ** 2 <= bound * gain * (chance + 0.005))
      else assert.ok(49 * loss ** 2 <= bound * gain)
      assert.ok(result.trialReserveCopper >= result.worstCaseLossCopper * Math.sqrt(Math.max(0, 0.995 - (result.rows[0].trialSaleChance ?? 0))))
    }
    assert.equal(result.worstCaseLossCopper, q * (unitCostCopper + 10))
    if (result.worstCaseLossCopper * 2 > cash - repair) assert.ok(own.repeatDayUnits >= q)
    if (regionCap) assert.ok(daily <= Math.max(regionCap, own ? own.sold / own.days : 0))
    return q
  }
  const history = []
  for (const mode of modes) {
    const single = plan([{...past[0], quantity: 1 + i % 100, gross: price * (1 + i % 100), offered: 100}], mode, 0, 0)
    assert.ok(single <= 2, 'single receipt ' + i)
    largest = Math.max(largest, single)
    history.push(plan(past, mode, 0, 0))
  }
  // One whole craft is the resolution at zero. Missing invoices can erase even a busy week.
  const ratioOf = counts => Math.max(1, ...counts) / Math.max(1, Math.min(...counts))
  same = Math.max(same, ratioOf(history.slice(0, 3)))
  assert.ok(same <= 2, 'same invoices ' + i + ' ' + history)
  const ratio = ratioOf(history)
  assert.ok(ratio <= 8, 'observations ' + i + ' ' + history)
  factor = Math.max(factor, ratio)
  const base = plan(past, 'mail')
  const extra = {...past[0], at: epoch - 120, quantity: 1, gross: price}
  assert.ok(plan([...past, extra], 'mail') >= base, 'added sale ' + i)
  const minute = [{...past[0], at: past[0].at + 60}, ...past.slice(1)]
  assert.ok(Math.abs(plan(minute, 'mail') - base) <= 1, 'minute step ' + i)
  const recent = [...past.slice(1), {...past[0], at: epoch - 60}]
  assert.ok(plan(recent, 'mail') >= base, 'newer sale ' + i)
  assert.ok(plan([...past, {...past[0], at: epoch - 300, status: 'expired', gross: null}], 'mail') <= base, 'return ' + i)
  const jump = Math.abs(plan(past, 'mail', 1) - base)
  assert.ok(jump <= 1, 'copper step ' + i)
  step = Math.max(step, jump)
  const removed = dropsPerDay => expectedSales({dropsPerDay, units, listings, regionCap}).salesPerDay
  const change = removed(dropsPerDay + 1) - removed(dropsPerDay)
  assert.ok(change >= 0 && change <= 0.51)
  assert.ok(removed(dropsPerDay * 10) >= removed(dropsPerDay))
}
console.log({states, plans, funded, largest, same, factor, step})
