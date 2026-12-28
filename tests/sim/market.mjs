// Run from the repository root. No network, disk fixtures or game data.
import assert from 'node:assert/strict'
import {day, engine, epoch, fixture, houses, sum} from './engine.mjs'
import {simple} from './baselines.mjs'
import {auctionDeposit, saleCutPercent} from '../../server/auction-deposits.mjs'

import {observe} from './observations.mjs'
const read = await engine()
const index = id => id === 20452 ? 0 : id === 250071 ? 1 : id - 500001
const profiles = [
  ['newcomer', 4, [0, 1, 2], 0], ['rich', 600, [0, 1, 2, 3, 4, 5], 1],
  ['returns', 250, [0, 1, 2, 3, 4], 1, 0.16], ['slow', 300, [3, 4], 1],
  ['fast', 80, [0, 1, 5], 1], ['one-prof', 55, [0, 2], 1],
  ['no-history', 250, [0, 1, 2, 3, 4, 5], 0], ['stale', 200, [0, 1, 2, 3], 1],
  ['overstock', 250, [0, 1, 2, 3, 4, 5], 1], ['local', 100, [0, 1, 2, 3], 1],
]
// Input copper, ask copper, typical house-wide buyer volume, typical rival listings.
const catalog = [[650, 1450, 160, 7], [105, 1050, 230, 11], [10500, 18000, 24, 5],
  [194000, 269300, 5, 4], [251200, 320000, 2, 7], [150, 360, 380, 8]]
const horizon = 8
export {profiles}
export function world([name, balance, ids, past, skill = 1], model, seed) {
  let value = seed
  const rand = () => (value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const draw = x => Math.floor(x + rand())
  const rounds = [], history = {faction: {}, neutral: {}}, previous = {}
  for (let t = -8; t < horizon; t++) {
    const now = epoch + t * day, goods = [], demand = {}
    for (const i of ids) {
      const [cost, ask, base, crowd] = catalog[i], item = model === 'substitution' && i < 2 ? [20452, 250071][i] : 500001 + i
      const quotes = {}
      for (const h of houses) {
        const key = item + h, rivals = Math.max(1, draw(crowd * (0.55 + rand())))
        const neutral = h === 'neutral', volume = base * (neutral ? (i === 0 ? 1.6 : 0.37) : 1)
        const weekend = [0, 6].includes(new Date(now * 1000).getUTCDay())
        const spike = rand() < 0.05
        const price = draw((model === 'substitution' && i < 2 ? 1250 : ask) * (neutral ? 1.23 : 1) * (spike ? 1.8 : 0.94 + rand() * 0.12) *
          (model === 'churn' && t >= 3 ? 0.74 : model === 'crash' && t >= 3 ? (t < 6 ? 0.38 : 0.62) : 1))
        const units = Math.max(rivals, draw(volume * (0.35 + rand() * 1.7)))
        // A coordinated weekly restock. The same expected weekly buyers arrive mostly on Wednesday.
        const peak = model === 'raid' ? (new Date(now * 1000).getUTCDay() === 3 ? 4 : 0.5) : 1
        const buyers = draw(volume * (0.5 + rand()) * peak * (model === 'bursts' ? (weekend ? 3 : rand() < 0.65 ? 0.04 : 1.6) : 1))
        // Buyers reach the player after cheap rivals, or in bursts, or almost never amid cancel/repost churn.
        const ahead = draw(units * rand() * 0.65)
        const undercut = rand() < (model === 'churn' ? 0.65 : 0.15)
        const reachable = ['queue', 'crash', 'substitution', 'raid'].includes(model) ? Math.max(0, buyers - ahead) / Math.sqrt(rivals) :
          model === 'bursts' ? buyers * (rand() ** 2) : buyers / (rivals + 3) * 0.5
        demand[key] = draw(reachable * skill * (spike ? 0.03 : 1) * (undercut ? 0.09 : 1))
        if (model === 'crash' && t >= 3 && t < 6) demand[key] = draw(demand[key] * 0.23)
        const left = previous[key] ?? 0
        quotes[h] = {price, units, listings: rivals, left}
        previous[key] = draw(buyers * (0.45 + rand() * 0.45) + units * rand() * (model === 'churn' ? 2.8 : 0.35))
      }
      goods.push({item, cost, quotes, profession: model === 'substitution' && i < 2 ? 'Cooking' : i % 2 ? 'Engineering' : 'Cooking', sell: Math.ceil(cost * 0.018)})
    }
    // One pool of shoppers for two interchangeable foods, with fewer willing to buy the dearer one.
    if (model === 'substitution' && ids.includes(0) && ids.includes(1)) for (const h of houses) {
      const [a, b] = goods, cheap = Math.min(a.quotes[h].price, b.quotes[h].price)
      const pool = draw((demand[a.item + h] + demand[b.item + h]) / 2)
      for (const g of [a, b]) demand[g.item + h] = Math.floor(pool * (cheap / g.quotes[h].price) ** 5)
    }
    const stale = name === 'stale'
    rounds.push({t, now, goods, demand, history: stale ? {faction: {}, neutral: {}} : structuredClone(history),
      age: stale ? 36 * 3600 : 1800, publicData: !stale && name !== 'local'})
    for (const {item, quotes} of goods) for (const h of houses) {
      const {price, units} = quotes[h]
      ;(history[h][item] ??= []).push([Math.floor(now / day), price, price, units])
    }
  }
  function take(pool, item, house, n) {
    pool[item + house] -= n
    if (model === 'substitution' && [20452, 250071].includes(item)) {
      const other = (item === 20452 ? 250071 : 20452) + house
      if (other in pool) pool[other] = Math.max(0, pool[other] - n)
    }
  }
  const results = []
  if (past) for (const {t, now, goods, demand} of rounds.slice(1, 8)) for (const {item, quotes} of goods) {
    const house = t % 3 ? 'faction' : 'neutral'
    const offer = Math.max(1, Math.ceil(catalog[index(item)][2] / 10))
    const sold = Math.min(offer, demand[item + house])
    take(demand, item, house, sold)
    for (const [status, quantity] of [['sold', sold], ['expired', offer - sold]]) if (quantity)
      results.push({postedAt: now, offered: offer, at: now + day / 2, item, house, status, quantity, ...(status === 'sold' && {gross: quotes[house].price * quantity})})
  }
  return {name, balance, model, seed, results, take, rounds: rounds.slice(8)}
}

export async function play(w, policy, mode, recommend = read) {
  let cash = w.balance * 10000, profit = 0, tied = 0, returns = 0, orders = 0, bought = 0, sold = 0, listings = 0, terminal = 0
  const results = [...w.results], inventory = []
  if (w.name === 'overstock') for (const g of w.rounds[0].goods) {
    const quantity = [20, 20, 4, 8, 0, 20][index(g.item)]
    if (quantity) inventory.push({...g, quantity, house: 'faction', remaining: 0})
  }
  const starting = sum(inventory, x => x.quantity * x.cost)
  for (const round of w.rounds) {
    const {now, goods, demand, t} = round
    const capacity = {...demand}, open = [], held = new Map()
    const byId = new Map(goods.map(g => [g.item, g]))
    for (const x of inventory) {
      if (x.remaining) open.push({item: x.item, quantity: x.quantity, house: x.house, buyout: x.ask * x.quantity})
      else held.set(x.item, (held.get(x.item) ?? 0) + x.quantity)
    }
    const {results: mail, postings} = observe(results, mode, w.seed)
    const f = fixture({...round, cash, results: mail, held: [...held], open})
    f.snapshot.auctionPostings = {synthetic: postings}
    f.snapshot.characters[0].postingAccount = 'synthetic'
    const margin = (g, h) => {
      const p = g.quotes[h].price
      return p - Math.floor(p * saleCutPercent[h] / 100) - g.cost
    }
    let rows = []
    if (policy === 'current') rows = (await recommend(f)).capitalPlan.rows
    if (policy === 'one' || policy === 'rate') rows = simple(f, policy === 'one')
    // Common follow-through: refresh returned goods at the observed ask, leave live lots alone.
    // Sales and deposit refunds are collected at the next visit, never within a buying session.
    let pending = 0
    function post(x, fresh) {
      const {item, house, cost} = x, g = byId.get(item), key = item + house
      if (!x.remaining) {
        x.postedAt = now
        x.ask = fresh && x.priceCopper ? x.priceCopper : g.quotes[house].price
        x.remaining = (t + item) % 3 === 0 ? 2 : 1
        x.fee = auctionDeposit(g.sell, house).estimatedCopper[2] * x.remaining
        const max = Math.floor(cash / (x.fee + (fresh ? cost : 0)))
        if (!fresh && max < x.quantity) { x.remaining = 0; return }
        x.quantity = Math.min(x.quantity, max)
        if (!x.quantity) return
        x.offered = x.quantity
        listings += x.quantity
        cash -= (x.fee + (fresh ? cost : 0)) * x.quantity
        if (fresh) { bought += x.quantity * cost; orders++ }
      }
      const count = x.ask <= g.quotes[house].price ? Math.min(x.quantity, capacity[key]) : 0
      const at = now + day - 120
      if (count) {
        w.take(capacity, item, house, count)
        x.quantity -= count
        const gross = count * x.ask, cut = count * Math.floor(x.ask * saleCutPercent[house] / 100)
        pending += gross - cut + count * x.fee
        profit += gross - cut - count * cost
        sold += count
        results.push({item, house, postedAt: x.postedAt, offered: x.offered, quantity: count, status: 'sold', at, gross, cut})
      }
      if (!--x.remaining && x.quantity) {
        profit -= x.quantity * x.fee
        returns += x.quantity
        results.push({item, house, postedAt: x.postedAt, offered: x.offered, quantity: x.quantity, status: 'expired', at, depositLost: x.quantity * x.fee})
      }
    }
    for (const x of inventory) post(x, false)
    if (policy === 'oracle') rows = goods.flatMap(g => houses.map(house => ({item: g.item, house,
      quantity: Math.min(100, capacity[g.item + house]), score: margin(g, house) / g.cost})))
      .filter(r => r.score > 0).sort((a, b) => b.score - a.score)
    const depth = new Map()
    for (const {item, house, quantity, priceCopper} of rows) {
      if (!quantity) continue
      const g = byId.get(item)
      const x = {item, priceCopper, cost: g.cost, quantity: Math.min(quantity, 100 - (depth.get(item) ?? 0)), house, remaining: 0}
      const before = x.quantity
      post(x, true)
      depth.set(item, (depth.get(item) ?? 0) + before)
      if (x.quantity) inventory.push(x)
    }
    for (let i = inventory.length - 1; i >= 0; i--) if (!inventory[i].quantity) inventory.splice(i, 1)
    cash += pending
    const locked = sum(inventory, x => x.quantity * (x.cost + (x.remaining ? x.fee : 0)))
    assert.equal(cash + locked, w.balance * 10000 + starting + profit)
    assert.ok(cash >= 0)
    tied += locked
    terminal = sum(inventory, x => x.quantity * x.cost)
  }
  return {profit, tied: tied / horizon, returns, orders, bought, sold, listings, terminal,
    stress: profit - 0.25 * terminal - 500 * orders - 30 * listings}
}
