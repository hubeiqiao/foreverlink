import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {expanded} from './provenance.mjs'
import {resolveTool} from '../server/tool-query.mjs'
const callTool = expanded(compactCallTool)

const id = 'fixture-owner', now = 1796450000
const at = t => new Date(t * 1000).toISOString()
const capture = (items, eventTime = now - 30) => ({source: 'general.log', eventTime, data: {items}})
const read = (name, args, snapshot, live, db) =>
  callTool(resolveTool(name, args), args, assembleState(snapshot, live, db), now).structuredContent
const fixture = () => ({
  snapshot: {
    savedUTC: {'fixture-BagBrother': at(now - 100)},
    auctionItems: {itemNames: {2589: 'Linen Cloth'}, itemNamesZh: {2589: '亚麻布'}},
    characters: [{id, level: 59, job: 'HUNTER', equipment: [{slot: 2, id: 110}],
      bank: {'-1': [{slot: 1, id: 2589, count: 2}]}}],
  },
  live: {currentCharacter: id, characters: {[id]: {sections: {
    bags: capture([[2589, 3]]), bank: capture([[2589, 10]]),
  }, recipes: {'First Aid': {source: 'general.log', eventTime: now - 15, data: {
    recipes: [{name: 'Linen Bandage', item: 1251, min: 1, max: 1, mats: [[2589, 2]]}],
  }}}}}},
})

test('craft counts observed bags and bank separately and cites the selected bank capture', () => {
  const {snapshot, live} = fixture()
  const args = {view: 'craft', recipe: 'bandage', quantity: 7}
  const result = read('economy', args, snapshot, live)
  const [plan] = result.plans
  const {bags, bank, total} = plan.reagents[0].have
  assert.deepEqual([bags, bank, total, plan.reagents[0].toBuy, plan.canCraftNow], [3, 10, 13, 1, 6])
  assert.ok(result.evidence.some(e => e.src === 'general.log/bank' && e.as_of === at(now - 30)))
  assert.ok(result.assumptions.bank.includes(at(now - 30)))
  snapshot.savedUTC['fixture-BagBrother'] = at(now - 10)
  const fallback = read('economy', args, snapshot, live)
  assert.equal(fallback.plans[0].reagents[0].have.bank, 2)
  assert.ok(fallback.evidence.some(e => e.src === 'SavedVariables:BagBrother/bank' && e.as_of === at(now - 10)))
  assert.ok(!fallback.evidence.some(e => e.src === 'general.log/bank'))
})

test('character inventory sections show names, counts, capture times and bounded results', () => {
  const {snapshot, live} = fixture()
  const args = {view: 'detail', section: 'bank'}
  const details = read('character', args, snapshot, live)
  const {items: [cloth], count, src, as_of} = details.bank
  assert.deepEqual([cloth.id, cloth.name, cloth.count, count, src, as_of], [2589, 'Linen Cloth', 10, 1, 'general.log/bank', at(now - 30)])
  assert.equal(details.equipment, undefined)
  assert.equal(read('character', {...args, lang: 'zh'}, snapshot, live).bank.items[0].name, '亚麻布')
  assert.equal(read('character', {...args, section: 'bags'}, snapshot, live).bags.items[0].count, 3)
  assert.equal(read('character', {view: 'detail'}, snapshot, live).bank.items[0].count, 10)
  assert.equal(read('character', args, snapshot, null).bank.items[0].count, 2)

  live.characters[id].sections.bank.data.items = Array.from({length: 80}, (_, i) => [i + 100, 1])
  const first = read('character', args, snapshot, live).bank
  assert.equal(first.count, 80)
  assert.equal(first.truncated, true)
  const second = read('character', {...args, offset: first.nextOffset}, snapshot, live).bank
  assert.equal(second.items[0].id, first.items.at(-1).id + 1)
})

test('upgrades put a usable owned bank item ahead of an item to buy and honor the slot cap', () => {
  const {snapshot, live} = fixture()
  live.characters[id].sections.bank.data.items = [[120, 1], [130, 1], [140, 1], [150, 1]]
  live.characters[id].sections.bags.data.items = [[160, 1]]
  const neck = (ilvl, req, mask = 0) => ['项链', 3, ilvl, req, 4, 0, 'Neck', '商人', 0, mask]
  const db = {gear: {items: {110: neck(40, 30), 120: neck(65, 59), 130: neck(75, 60),
    140: neck(80, 59, 128), 150: neck(32, 59), 160: neck(62, 58), 170: neck(56, 58)}}}
  const args = {view: 'upgrades', slot: 'neck', maxRequiredLevel: 59, perSlot: 3}
  const result = read('equipment', args, snapshot, live, db)
  const {upgrades} = result.slots[0]
  assert.deepEqual(upgrades.map(row => [row.item, row.owned, row.location]),
    [[120, true, 'bank'], [160, true, 'bags'], [170, undefined, undefined]])
  assert.deepEqual([upgrades[0].src, upgrades[0].as_of], ['general.log/bank', at(now - 30)])
  assert.ok(result.evidence.some(e => e.src === upgrades[0].src && e.as_of === upgrades[0].as_of))
  assert.deepEqual(read('equipment', {...args, perSlot: 1}, snapshot, live, db).slots[0].upgrades.map(row => row.item), [120])
})
