import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {dispatchMcp, normalizeUpload} from '../server/worker.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'

const now = Date.parse('2026-12-20T12:00:00Z') / 1000
const id = 'test-owner'
const args = {view: 'upgrades', where: 'pre-raid', lang: 'en'}
const capture = data => ({data, source: 'fixture', eventTime: now - 600})
const row = (slot, level, source = '世界掉落', armor = 1) => ['Fixture ' + slot, 3, level, 60, 4, armor, slot, source]
function fixture() {
  const gear = {version: 1, items: {
    70001: row('Head', 50), 70002: row('Neck', 49), 70003: row('Chest', 48), 70004: row('Hands', 47),
    70101: row('Head', 62), 70102: row('Neck', 61, '首领掉落|黑石塔上层'),
    70103: row('Chest', 62, '专业制作'), 70104: row('Hands', 62, '任务奖励|黑石深渊'),
    70105: row('Head', 80, '首领掉落|Onyxia'), 70106: row('Neck', 77, '首领掉落|海加尔山之巅'),
    70107: row('Head', 99, '世界掉落', 4), 70108: row('Feet', 63), 70109: row('Head', 60),
  }}
  const items = [[70101, 900], [70102, 999], [70103, 9000], [70104, 9999], [70201, 100], [70109, 100]]
    .map(([item, p]) => [item, p, 2, 2, p, [[p, 2]]])
  const char = {id, job: 'MAGE', level: 60, faction: 'Alliance'}
  const snapshot = {region: 'US', characters: [char], auctionItems: {vendor: {
    70101: [0, null, 2], 70102: [0, null, 1], 70103: [0, null, 2], 70104: [0, null, 1], 70109: [0, null, 2],
  }}}
  const c = {sections: {equip: capture({items: [[1, 70001], [2, 70002], [5, 70003], [10, 70004]]}),
    bags: capture({items: [[70108, 1]]}), ahScan: capture({market: 'faction', at: now - 600, items})},
    recipes: {Tailoring: capture({recipes: [{name: 'Fixture Robe', id: 70202, item: 70103, min: 1, mats: [[70201, 2]]}]})}}
  return assembleState(snapshot, {currentCharacter: id, characters: {[id]: c}}, {gear})
}
const read = (state, extra = {}) => callTool('gear_upgrades', {...args, ...extra}, state, now)
test('pre-raid estimates skip raids, unusable and owned gear, and count one acquisition per position', async () => {
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'equipment', arguments: args}}, 'https://fixture.example', {}, {state: fixture(), now})
  const {result} = await response.json()
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  const plan = result.structuredContent.preRaid
  assert.equal(plan?.estimate, true)
  assert.deepEqual(plan.pieces.map(row => row.item), [70101, 70102, 70103, 70104])
  const [head, neck, chest, hands] = plan.pieces
  assert.equal(head.buyCopper, 900)
  assert.equal(head.auction.ageSeconds, 600)
  assert.equal(neck.binding, 'BoP')
  assert.equal(neck.buyCopper, null)
  assert.equal(neck.sourceKind, 'drop')
  assert.equal(hands.sourceKind, 'quest')
  assert.equal(chest.buyCopper, 9000)
  assert.equal(chest.craftCopper, 200)
  assert.equal(chest.choice, 'craft')
  assert.equal(plan.totalCopper, 1100)
  assert.equal(plan.nonMarketPieces, 2)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
})
test('a listing proves market availability without proving BoE, and separate crafts share supply', () => {
  const state = fixture()
  delete state.snapshot.auctionItems.vendor[70101]
  const plan = read(state).structuredContent.preRaid
  assert.equal(plan?.pieces[0].binding, 'unknown')
  assert.equal(plan.pieces[0].buyCopper, 900)
  assert.equal(plan.pieces[0].buyableFromListing, true)
  assert.equal(plan.totalCopper, 1100)
  assert.equal(plan.pricedPieces, 2)
  assert.equal(plan.unpricedPieces, 2)
  // Catalog objects are immutable and indexed by identity.
  state.gear = {...state.gear, items: {...state.gear.items, 70110: row('Wrist', 64, '专业制作')}}
  state.live.characters[id].recipes.Tailoring.data.recipes.push({id: 70203, item: 70110, min: 1, mats: [[70201, 1]]})
  const more = read(state).structuredContent.preRaid
  assert.equal(more.pieces.find(r => r.item === 70110).craftCopper, null)
  assert.equal(more.pricedSubtotalCopper, 1100)
  assert.equal(more.totalCopper, 1100)
  assert.equal(more.missingPrices, 1)
  assert.equal(more.unpricedPieces, 3)
})
test('a public refresh requests only BoE targets and recipe inputs and ignores assumed houses', async () => {
  const state = fixture()
  delete state.live.characters[id].sections.ahScan
  const missing = read(state)
  assert.equal(missing.structuredContent.preRaid?.totalCopper, null)
  for (const selection of ['assumed', 'detected from your scan']) {
    const result = await withPublicMarket(missing, 'gear_upgrades', args, state, null, async request => {
      assert.deepEqual(request.items.sort(), [70101, 70103, 70201])
      return [{region: 'us', house: 'faction', selection, observedAt: now * 1000, fetchedAt: now * 1000,
        current: Object.fromEntries(request.items.map(item => [item, [50, 60, 70, 10, 3, 0, false]]))}]
    }, now * 1000)
    assert.equal(result.structuredContent.preRaid.totalCopper, selection === 'assumed' ? null : 140)
  }
})

test('paired slots, two-handed weapons, missing equipment and no recipe fallback', () => {
  const state = fixture()
  const equip = state.live.characters[id].sections.equip.data
  equip.items.push([11, 71000, 65], [12, 71001, 45])
  Object.assign(state.gear.items, {
    71002: row('Finger', 66), 71003: row('Finger', 50), 71004: row('Finger', 49),
    71005: ['Staff', 3, 62, 60, 2, 10, 'Two-Hand', '世界掉落'],
    71006: row('Held In Off-hand', 63, '世界掉落', 0),
    9998: row('Legs', 60, '专业制作'),
  })
  state.snapshot.auctionItems.vendor[4291] = [1, 50, 0]
  state.snapshot.auctionItems.vendor[4339] = [1, 100, 0]
  const plan = read(state).structuredContent.preRaid
  assert.deepEqual(plan.pieces.filter(r => r.slot === 'finger').map(r => r.item), [71002])
  assert.ok(!plan.pieces.some(r => r.item === 71006))
  const unknown = plan.pieces.find(r => r.item === 9998)
  assert.equal(unknown.craftCopper, null)
  assert.equal(unknown.recipeUnavailable, true)
  assert.equal(plan.totalCopper, 1100)
  assert.equal(plan.pricedPieces + plan.unpricedPieces, plan.pieces.length)
  assert.doesNotMatch(JSON.stringify(plan), /DungeonsForeverProf/)
  equip.items = []
  assert.equal(read(state).structuredContent.status, 'unknown')
})

test('pre-raid filters raid aliases, world bosses and zone-qualified bosses before the slot limit', () => {
  const state = fixture()
  const restricted = ['任务奖励|安其拉', '首领掉落|希利苏斯·奥罗', "Quest Reward|Ahn’Qiraj",
    'Boss Drop|Silithus · Ouro', '掉落|世界首领', 'World Boss|Azuregos', '首领掉落|诅咒之地·卡扎克',
    'MC', 'BWL', 'ZG', 'AQ20', 'AQ40', 'Naxx', 'Onyxia', 'Barrow Deeps', 'Hyjal Summit',
    '首领掉落|未分类区域·未知首领', '掉落|Fixture Summit']
  state.live.characters[id].sections.lockouts = capture({lockouts: [{name: 'Fixture Summit', raid: true}]})
  for (const [i, label] of restricted.entries()) state.gear.items[77000 + i] = row('Head', 90, label)
  state.gear.items[77100] = row('Head', 70, '首领掉落|黑石塔上层·测试首领')
  state.gear.items[77101] = row('Head', 80, '掉落|测试区')
  state.gear.items[77102] = row('Head', 81, '掉落|测试区')
  state.snapshot.knowledge = {raids: {TheTempleofAhnQiraj: {items: [77101]}, UpperBlackrockSpire: {items: [77100]}}}
  state.db.names = {gearSources: {77102: 'Drop|Zul\'Gurub'}}
  for (const lang of ['en', 'zh']) {
    const plan = read(state, {slot: 'head', lang}).structuredContent.preRaid
    assert.deepEqual(plan.pieces.map(p => p.item), [77100])
  }
  assert.ok(read(state, {where: '', slot: 'head'}).structuredContent.slots[0].upgrades.some(x => x.item >= 77000))
})

test('quest rewards follow raid objectives, starting drops, requirements and mandatory prerequisite paths', () => {
  const state = fixture()
  const add = (item, q, data, level = 80) => {
    state.gear.items[item] = [...row('Head', level, '任务奖励|测试营地'), q, 0]
    state.db.quests[q] = {n: 'Fixture ' + q, ...data}
  }
  state.db.quests = {90301: {n: 'Raid token', z: '安其拉神殿'}, 90302: {n: 'Field errand', z: 'Silithus'}}
  state.db.items = {99001: {n: 'Fixture token', d: [90001]}, 99002: {n: 'Fixture token'}}
  state.db.npcs = {90001: {n: 'Fixture boss', at: ['Hyjal Summit', 40, 50]}}
  state.snapshot.rep_quests = [{ids: [90506], requirements: [{item: 99002, qty: 1}]}]
  state.snapshot.knowledge = {raids: {MoltenCore: {items: [99002]}}}
  add(77201, 90501, {o: 'Bring the Head of Onyxia to the city.'})
  add(77202, 90502, {s: {item: [99001]}})
  add(77203, 90503, {zo: '交付哈卡莱宝石和祖尔格拉布硬币'})
  add(77204, 90504, {pg: [90301, 90302]})
  add(77205, 90505, {p1: [90301, 90501]})
  add(77206, 90506, {})
  add(77207, 90507, {o: 'Collect a Hakkari Bijou.'})
  add(77208, 90508, {o: 'Bring a Zulian Coin, a Razzashi Coin and a Hakkari Coin.'})
  add(77209, 90509, {z: 'Silithus', p1: [90301, 90302]}, 70)
  assert.deepEqual(read(state, {slot: 'head'}).structuredContent.preRaid.pieces.map(p => p.item), [77209])
})

test('in-game ranks apply the same exclusions even without a gear catalog', () => {
  const state = fixture()
  delete state.gear
  delete state.db.gear
  state.live.characters[id].sections.gearAdvice = capture({class: 'MAGE', spec: 'fire', slots: {head: [
    [78001, 1, '任务奖励|安其拉'], [78002, 2, '首领掉落|希利苏斯·奥罗'], [78003, 3, '任务奖励|城市'],
    [78004, 4, '首领掉落|黑石深渊'], [70001, 5]]}})
  state.snapshot.quest_rewards = {88002: {items: [78003]}}
  state.db.quests = {88002: {n: 'Fixture exchange', o: 'A Hakkari Bijou'}}
  const plan = read(state).structuredContent.preRaid
  assert.deepEqual(plan.pieces.map(p => p.item), [78004])
})

test('a ranked +1 cannot displace a larger measurable pre-raid upgrade', () => {
  const state = fixture()
  state.gear.items[78005] = row('Head', 51)
  state.gear.rank = {mage: {fire: {head: [[78005, 1]]}}}
  assert.equal(read(state, {where: '', slot: 'head'}).structuredContent.slots[0].upgrades[0].item, 78005)
  assert.equal(read(state, {slot: 'head'}).structuredContent.preRaid.pieces[0].item, 70101)
})

test('hosted item observations preserve bind without a vendor price and explicit BoP wins over a listing', () => {
  const state = fixture()
  delete state.snapshot.auctionItems.vendor
  const c = state.live.characters[id]
  c.sections.prices = capture({market: 'faction', prices: [{id: 70101, bind: 2}, {id: 70102, bind: 2}]})
  c.events = [{kind: 'loot', ...capture({id: 70102, bind: 1})}, {kind: 'loot', ...capture({id: 70103, bind: 2})}]
  const projected = normalizeUpload('/live', {version: 1, ...state.live}, {hosted: true}).doc
  projected.characters[id].sections.ahScan = c.sections.ahScan
  const data = read(assembleState(state.snapshot, projected, state.db)).structuredContent.preRaid
  const [head, neck, chest] = data.pieces
  assert.deepEqual([head.binding, head.buyCopper, neck.binding, neck.buyCopper, chest.binding], ['BoE', 900, 'BoP', null, 'BoE'])
  assert.equal(neck.buyableFromListing, undefined)
})

test('a detected public house prices unknown gear but never overrides a confirmed restriction', async () => {
  const state = fixture()
  delete state.live.characters[id].sections.ahScan
  state.snapshot.auctionItems.vendor = {70102: [0, null, 1], 70104: [0, null, 4]}
  const base = read(state)
  for (const [house, selection, expected] of [['neutral', 'detected from your scan', null],
    ['faction', 'assumed', null], ['faction', 'detected from your scan', 700]]) {
    const result = await withPublicMarket(base, 'gear_upgrades', args, state, null, async req => {
      assert.deepEqual(req.items.sort(), [70101, 70103, 70201])
      return [{region: 'us', house, selection, label: 'Fixture', mapping: 'fixture', observedAt: (now - 120) * 1000, fetchedAt: now * 1000,
        current: {70101: [650, 680, 700, 2, 2, 0, false], 70102: [1, 1, 1, 1, 1, 0, false],
          70103: [1, 1, 1, 0, 0, 0, false]}}]
    }, now * 1000)
    const plan = result.structuredContent.preRaid
    assert.equal(plan.totalCopper, expected)
    assert.equal(plan.pieces[0].buyCopper, expected)
    assert.ok(plan.pieces.slice(1).every(row => row.buyCopper == null))
    if (expected) {
      assert.equal(plan.pieces[0].auction.ageSeconds, 120)
      assert.equal(plan.pieces[0].buyableFromListing, true)
      assert.equal(plan.unpricedPieces, 3)
      assert.equal(plan.pricedPieces, 1)
      assert.match(plan.note, /priced pieces/i)
    }
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  }
})

test('neutral, stale, reference-only and zero-quantity scans do not establish current availability', () => {
  for (const change of [
    c => { c.ahScanNeutral = c.ahScan; delete c.ahScan },
    c => { c.ahScan.data.at -= 5 * 86400 },
    c => { c.ahScan.data.items = []; c.ahScan.data.ref = [[70101, 50, 5]] },
    c => { c.ahScan.data.items = [[70101, 50, 0, 0, 50]] },
    c => { c.ahScan.data.at = now + 60 },
  ]) {
    const state = fixture()
    delete state.snapshot.auctionItems.vendor
    change(state.live.characters[id].sections)
    const plan = read(state, {slot: 'head'}).structuredContent.preRaid
    assert.equal(plan.pieces[0].buyCopper, null)
    assert.equal(plan.unpricedPieces, 1)
    assert.equal(plan.totalCopper, null)
  }
})

test('a tagged day-only minimum can price one item, while an unknown house cannot', () => {
  const state = fixture()
  const c = state.live.characters[id]
  delete c.sections.ahScan
  delete state.snapshot.auctionItems.vendor
  c.sections.prices = capture({market: 'faction', prices: [{id: 70101, min: 450, ageDays: 0}]})
  const piece = () => read(state, {slot: 'head'}).structuredContent.preRaid.pieces[0]
  assert.equal(piece().buyCopper, 450)
  assert.equal(piece().auction.ageDays, 0)
  c.sections.prices.data.market = 'saved'
  assert.equal(piece().buyCopper, null)
})
