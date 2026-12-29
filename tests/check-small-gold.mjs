import assert from 'node:assert/strict'
import test from 'node:test'
import {engine, fixture, epoch, day} from './sim/engine.mjs'
import {auctionDeposit} from '../server/auction-deposits.mjs'

const read = await engine(), item = 500001, house = 'faction'
async function plan({sell = 19, cash = 2500000, held = 0, repair = 0, commodity, sales = true, open = 0} = {}) {
  const goods = [{item, cost: 1000, sell, quotes: {faction: {price: 10000, units: 30, left: 100}}}]
  const f = fixture({cash, goods, held: held ? [[item, held]] : [], publicData: commodity != null,
    open: open ? [{item, quantity: open, house}] : [],
    results: sales ? [1, 2, 3].map(d => ({item, house, quantity: 12, status: 'sold', at: epoch - day * d})) : []})
  if (commodity != null) f.markets[0].current[item][6] = commodity
  if (repair) f.live.characters.fixture.sections.repair = {eventTime: epoch - 10, data: {copper: repair}}
  return (await read(f)).capitalPlan
}

test('one planned lot rounds once and unknown commodity partitions cannot cost more than reserved', async () => {
  for (const sell of [19, 1]) for (const commodity of [false, true, undefined]) {
    const p = await plan({sell, commodity}), [row] = p.rows
    assert.ok(row.quantity >= 3)
    const fee = n => auctionDeposit(sell, house, n).estimatedCopper[2]
    const full = fee(row.quantity), singles = row.quantity * fee(1)
    assert.equal(row.depositCopper, commodity === false ? full : Math.max(full, singles))
    assert.equal(p.depositCopper, row.depositCopper)
    assert.equal(row.lossAtRiskCopper, row.costCopper + row.depositCopper)
    assert.equal(p.remainingCopper, p.onHandCopper - p.totalCashCopper - row.depositCopper)
  }
})
