import assert from 'node:assert/strict'
import test from 'node:test'
import {auctionBatch} from '../server/auction-batch.mjs'
import {goldPerDay} from '../server/auction-resale.mjs'

const craft = (expectedProfitCopper, daysToSell) => ({expectedProfitCopper, daysToSell})
const budget = {onHandCopper: 5000, totalCashCopper: 100, depositCopper: 0, remainingCopper: 4900, trialReserveCopper: 0}
const daily = (rows, crossHouse = [], zh = false) => goldPerDay({budget: {...budget, rows}, crossHouse, zh,
  resale: {screened: 0}, vendor: [], remainingCopper: 4900})
const batch = zh => auctionBatch({name: () => '', zh})
const scenario = profitUsual => ({item: 1, units: 1, spendCopper: 10, depositCopper: 0,
  profitLow: 1, profitUsual, profitCurrent: 100})

test('daily gold counts timed crafts and recommended trades, separating whole-lot omissions', () => {
  for (const zh of [false, true]) {
    const g = daily([craft(1201, 2), craft(300, null), craft(10, 0.1)], [
      {recommendBuy: true, profitTotal: 400, daysToSell: 2},
      {recommendBuy: true, profitTotal: 120, daysToSell: 0},
      {recommendBuy: false, profitTotal: 999}], zh)
    assert.deepEqual([g.crafts, g.crossHouse, g.total], [611, 200, 811])
    assert.deepEqual(g.excluded, {crafts: {rows: 1, profitCopper: 300}, crossHouse: {rows: 1, profitCopper: 120}})
    assert.match(g.why, zh ? /整批/ : /whole-lot/)
  }
})

test('empty checked categories stay zero but cannot turn an entirely untimed plan into zero', () => {
  const g = daily([craft(300, null), craft(100, Infinity)])
  assert.deepEqual([g.crafts, g.crossHouse, g.total], [null, 0, null])
  assert.deepEqual(g.excluded.crafts, {rows: 2, profitCopper: 400})
  assert.equal(daily([]).total, 0)
})

test('combined plan reports excluded usual profit independently of orders without a price window', () => {
  for (const zh of [false, true]) {
    const b = batch(zh)
    b.fund(scenario(1200), 2)
    b.fund(scenario(300), null)
    b.fund(null, 1, null, 90)
    const p = b.summary(budget, 4880, '')
    assert.deepEqual([p.netPerDay, p.profitUsual, p.unchecked, p.uncheckedExpectedProfitCopper], [600, 1500, 1, 90])
    assert.deepEqual(p.excluded, {rows: 1, profitCopper: 300})
    assert.match(p.why, zh ? /整批/ : /whole-lot/)
  }
})

test('combined plan cannot infer daily earnings from untimed or unchecked lots', () => {
  const b = batch(false)
  b.fund(null, 2)
  assert.equal(b.summary(budget, 4900, '').netPerDay, null)
  b.fund(scenario(300), null)
  assert.equal(b.summary(budget, 4890, '').netPerDay, null)
})
