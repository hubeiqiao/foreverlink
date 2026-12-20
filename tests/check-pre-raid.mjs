import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {dispatchMcp} from '../server/worker.mjs'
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
test('unknown binding cannot authorize a purchase, and separate crafts share supply', () => {
  const state = fixture()
  delete state.snapshot.auctionItems.vendor[70101]
  const plan = read(state).structuredContent.preRaid
  assert.equal(plan?.pieces[0].binding, 'unknown')
  assert.equal(plan.pieces[0].buyCopper, null)
  assert.equal(plan.totalCopper, null)
  // Catalog objects are immutable and indexed by identity.
  state.gear = {...state.gear, items: {...state.gear.items, 70110: row('Wrist', 64, '专业制作')}}
  state.live.characters[id].recipes.Tailoring.data.recipes.push({id: 70203, item: 70110, min: 1, mats: [[70201, 1]]})
  const more = read(state).structuredContent.preRaid
  assert.equal(more.pieces.find(r => r.item === 70110).craftCopper, null)
  assert.equal(more.pricedSubtotalCopper, 200)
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
  assert.equal(plan.totalCopper, null)
  assert.doesNotMatch(JSON.stringify(plan), /DungeonsForeverProf/)
  equip.items = []
  assert.equal(read(state).structuredContent.status, 'unknown')
})
