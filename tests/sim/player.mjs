// Reproduce the owner's scenario with invented prices, event times and depth. No character files.
import assert from 'node:assert/strict'
import {day, epoch, fixture} from './engine.mjs'
import {assembleState, callTool} from '../../server/mcp-core.mjs'
import {withPublicMarket} from '../../server/public-market-results.mjs'
import {money} from '../../server/auction-economics.mjs'

const toy = 21277, food = 250081, bomb = 10507, part = 16006, other = 500008
const results = []
const event = (item, house, age, quantity, gross) => results.push({item, house, seenListedAt: epoch - day * (age + 1), at: epoch - day * age, quantity,
  status: gross ? 'sold' : 'expired', ...(gross ? {gross: gross * quantity} : {})})
for (const age of [0.04, 0.16, 1.2, 2.3, 3.1]) event(toy, 'faction', age, 1, 270000)
for (const age of [3.7, 4, 4.3, 5, 5.9, 6]) event(toy, 'faction', age, 1)
for (const [age, n] of [[0.4, 18], [1.4, 14], [2.4, 20], [3.4, 12], [4.4, 10]]) event(food, 'neutral', age, n, 1500)
for (const age of [2.1, 4.2, 5.1]) event(food, 'neutral', age, 14)
event(other, 'faction', 1, 12)
const goods = [
  [toy, '机械雪人', 194000, 270000, 5, 5, 5, 1, 100],
  [food, '力量料理', 664, 1500, 120, 110, 12, 1, 20],
  [bomb, '炸弹', 208, 1500, 110, 150, 8, 2, 10],
  [part, '工程零件', 251200, 310000, 9, 2, 6, 1, 100],
  [other, '其他积压成品', 101000, 101000, 30, 2, 7, 1, 20],
].map(([item, name, cost, price, units, left, listings, yieldUnits, sell]) => ({
  item, name, cost, yieldUnits, sell, profession: item === food ? 'Cooking' : 'Engineering',
  quotes: {[item === food ? 'neutral' : 'faction']: {price, units, left, listings}},
}))
const f = fixture({cash: 2500000, goods, results, held: [[other, 12]],
  open: [{item: toy, house: 'faction', quantity: 2, buyout: 540000}]})
const {sections} = f.live.characters.fixture
sections.skills = {...sections.player, data: {skills: ['Engineering', 'Cooking'].map(name => ({kind: 'profession', name, rank: 300}))}}
for (const g of goods) f.snapshot.auctionItems.itemNames[g.item + 1000000] = g.name + '材料包'
const input = assembleState(f.snapshot, f.live), args = {lang: 'zh'}
const base = callTool('craft_plan', args, input, epoch)
const response = await withPublicMarket(base, 'craft_plan', args, input, null, async () => f.markets, epoch * 1000)
assert.ok(Buffer.byteLength(JSON.stringify(response)) + 4096 <= 48 * 1024)
const {capitalPlan: plan, makeList} = response.structuredContent.sellRecommendations
assert.equal(plan.tiedUpCopper, 1600000)
assert.equal(plan.onHandCopper, plan.totalCashCopper + plan.depositCopper + plan.remainingCopper)
const gold = n => money(n).replace('g', '金').replace('s', '银').replace('c', '铜')
const row = id => makeList.rows.find(r => r[0] === id)
const [meal, explosives] = plan.rows
assert.deepEqual(plan.rows.map(r => [r.item, r.crafts, r.quantity, r.priceCopper, r.fromStock ?? []]),
  [[food, 24, 24, 1500, []], [bomb, 3, 6, 1500, []]])
assert.deepEqual([row(toy)[11], row(part)[11]], [0, 0])
assert.match(row(toy)[13], /sell_stock_first/)
assert.match(row(part)[13], /loss_limit/)
assert.deepEqual([meal.house, explosives.house, plan.stockReview.item], ['neutral', 'faction', toy])
const listing = (r, house) => r.name + '做' + r.crafts + '次，共' + r.quantity + '件，挂' + house + '拍卖行，每件' + gold(r.priceCopper) +
  '。买材料花' + gold(r.cashNeededCopper) + '，押金' + gold(r.depositCopper) + '。按目前估计，约' + r.daysToSell +
  '天卖完，售出后可赚' + r.profitRangeCopper.map(gold).join('到') + '。'
assert.equal(plan.worstCaseLossCopper, meal.lossAtRiskCopper + explosives.lossAtRiskCopper)
const available = plan.remainingCopper - plan.trialReserveCopper
console.log([
  '先卖已挂的两只机械雪人，每只参考价' + gold(plan.stockReview.priceCopper) + '，今天先别补货。你这周卖了5只，今天卖了2只，也有6次退回。估计一天能卖' + row(toy)[8] + '只，现货够卖两天。先核对阵营拍卖行的最低价。',
  listing(meal, '中立') + '这周卖了74份，退回42份。按每天约' + row(food)[8] + '份算，先做这一批。',
  listing(explosives, '阵营') + '你还没有炸弹成交记录。按下架量估算每天约' + row(bomb)[8] + '件，下架也可能是撤拍，这次只试做三次。',
  '工程零件先不做。一次要花25金12银，估计每天只卖' + row(part)[8] + '件，卖不掉的风险太大。',
  '手头250金，另有约160金压在成品里。这次不用自己的材料，买料共花' + gold(plan.totalCashCopper) +
    '，押金共' + gold(plan.depositCopper) + '。这批成品全卖不掉可能亏' + gold(plan.worstCaseLossCopper) + '，预留' + gold(plan.trialReserveCopper) + '后，还剩' + gold(available) +
    '可用。' + plan.next
].join('\n'))
