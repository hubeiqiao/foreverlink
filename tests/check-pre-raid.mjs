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
  const items = [[70101, 900], [70102, 999], [70103, 9000], [70104, 9999], [70201, 100], [70109, 1000]]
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
  assert.deepEqual(plan.pieces.map(row => row.item), [70101, 70103])
  const [head, chest] = plan.pieces
  const [hands, neck] = plan.farmInstead
  assert.equal(head.buyCopper, 900)
  assert.equal(head.auction.ageSeconds, 600)
  assert.equal(neck.binding, 'BoP')
  assert.equal(neck.buyCopper, undefined)
  assert.equal(neck.sourceKind, 'drop')
  assert.equal(hands.sourceKind, 'quest')
  assert.equal(chest.buyCopper, 9000)
  assert.equal(chest.craftCopper, undefined)
  assert.equal(chest.choice, 'auction')
  assert.equal(plan.totalCopper, 9900)
  assert.equal(plan.unpricedPieces, 2)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
})

test('a listing proves availability without proving BoE and a recipe alone is not a listing', () => {
  const state = fixture()
  delete state.snapshot.auctionItems.vendor[70101]
  const plan = read(state).structuredContent.preRaid
  assert.equal(plan?.pieces[0].binding, 'unknown')
  assert.equal(plan.pieces[0].buyCopper, 900)
  assert.equal(plan.pieces[0].buyableFromListing, true)
  assert.equal(plan.totalCopper, 9900)
  assert.equal(plan.pricedPieces, 2)
  assert.equal(plan.unpricedPieces, 2)
  state.gear = {...state.gear, items: {...state.gear.items, 70110: row('Wrist', 64, '专业制作')}}
  state.live.characters[id].recipes.Tailoring.data.recipes.push({id: 70203, item: 70110, min: 1, mats: [[70201, 1]]})
  const more = read(state).structuredContent.preRaid
  assert.deepEqual(more.pieces, plan.pieces)
  assert.equal(more.pricedSubtotalCopper, 9900)
})

test('a public refresh requests all eligible finished items and ignores assumed houses', async () => {
  const state = fixture()
  delete state.live.characters[id].sections.ahScan
  const missing = read(state)
  assert.equal(missing.structuredContent.preRaid?.totalCopper, null)
  for (const selection of ['assumed', 'detected from your scan']) {
    const result = await withPublicMarket(missing, 'gear_upgrades', args, state, null, async request => {
      assert.deepEqual(request.items.sort(), [70101, 70103, 70109])
      return [{region: 'us', house: 'faction', selection, observedAt: now * 1000, fetchedAt: now * 1000,
        current: Object.fromEntries(request.items.map(item => [item, [50, 60, 70, 10, 3, 0, false]]))}]
    }, now * 1000)
    assert.equal(result.structuredContent.preRaid.totalCopper, selection === 'assumed' ? null : 100)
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
  for (const item of [71002, 71003, 71004, 71005, 71006]) {
    state.live.characters[id].sections.ahScan.data.items.push([item, 100, 1, 1, 100])
  }
  state.snapshot.auctionItems.vendor[4291] = [1, 50, 0]
  state.snapshot.auctionItems.vendor[4339] = [1, 100, 0]
  const plan = read(state).structuredContent.preRaid
  assert.deepEqual(plan.pieces.filter(r => r.slot === 'finger').map(r => r.item), [71002])
  assert.ok(!plan.pieces.some(r => r.item === 71006))
  assert.ok(plan.pieces.some(r => r.item === 71005))
  assert.ok(!plan.pieces.some(r => r.item === 9998))
  assert.equal(plan.totalCopper, 10100)
  assert.equal(plan.pricedPieces, plan.pieces.length)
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
  for (const item of Object.keys(state.gear.items).map(Number).filter(n => n >= 77000)) {
    state.live.characters[id].sections.ahScan.data.items.push([item, 100, 1, 1, 100])
  }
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
  assert.deepEqual(read(state, {slot: 'head'}).structuredContent.preRaid.farmInstead.map(p => p.item), [77209])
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
  assert.deepEqual(plan.farmInstead.map(p => p.item), [78004])
  assert.equal(plan.pieces.length, 0)
  assert.match(plan.comparison, /lack item levels/)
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
  const [head, chest] = data.pieces
  const neck = data.farmInstead.find(r => r.item === 70102)
  assert.deepEqual([head.binding, head.buyCopper, neck.binding, neck.buyCopper, chest.binding], ['BoE', 900, 'BoP', undefined, 'BoE'])
  assert.equal(neck.buyableFromListing, undefined)
})

test('a detected public house prices unknown gear but never overrides a confirmed restriction', async () => {
  const state = fixture()
  delete state.live.characters[id].sections.ahScan
  state.snapshot.auctionItems.vendor = {70102: [0, null, 1], 70104: [0, null, 4]}
  const base = read(state)
  for (const [house, selection, expected] of [['neutral', 'detected from your scan', null],
    ['faction', 'assumed', null], ['faction', 'detected from your scan', 650]]) {
    const result = await withPublicMarket(base, 'gear_upgrades', args, state, null, async req => {
      assert.deepEqual(req.items.sort(), [70101, 70103, 70109])
      return [{region: 'us', house, selection, label: 'Fixture', mapping: 'fixture', observedAt: (now - 120) * 1000, fetchedAt: now * 1000,
        current: {70101: [650, 680, 700, 2, 2, 0, false], 70102: [1, 1, 1, 1, 1, 0, false],
          70103: [1, 1, 1, 0, 0, 0, false]}}]
    }, now * 1000)
    const plan = result.structuredContent.preRaid
    assert.equal(plan.totalCopper, expected)
    assert.equal(plan.pieces[0]?.buyCopper ?? null, expected)
    assert.ok(plan.pieces.slice(1).every(row => row.buyCopper == null))
    if (expected) {
      assert.equal(plan.pieces[0].auction.ageSeconds, 120)
      assert.equal(plan.pieces[0].buyableFromListing, true)
      assert.equal(plan.unpricedPieces, 2)
      assert.equal(plan.pricedPieces, 1)
      assert.match(plan.note, /listed upgrade/i)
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
    assert.deepEqual(plan.pieces, [])
    assert.match(plan.reason, /faction/i)
    assert.equal(plan.totalCopper, null)
  }
})

test('day-only minima cannot prove listing supply, even if the house is tagged', () => {
  const state = fixture()
  const c = state.live.characters[id]
  delete c.sections.ahScan
  delete state.snapshot.auctionItems.vendor
  c.sections.prices = capture({market: 'faction', prices: [{id: 70101, min: 450, ageDays: 0}]})
  for (const market of ['faction', 'saved']) {
    c.sections.prices.data.market = market
    assert.equal(read(state, {slot: 'head'}).structuredContent.preRaid.totalCopper, null)
  }
})

test('listed upgrades survive higher unlisted gear, raid gates, raid crafts and PvP rank vendors', async () => {
  const state = fixture()
  const gear = state.gear.items
  const scan = state.live.characters[id].sections.ahScan.data.items
  const post = (item, price = 10) => scan.push([item, price, 1, 1, price])
  // Synthetic slot, quality, level, prices and names. Only the reported dependency IDs are significant.
  for (const [item, quest] of [[19019, 7787], [21200, 8751], [21205, 8756]]) {
    gear[item] = [...row('Head', 91, '任务奖励|测试营地'), quest, 0]
    post(item)
  }
  for (const item of [22652, 22654, 22655, 22658, 19162]) {
    gear[item] = row('Head', 90, '专业制作')
    post(item)
  }
  for (const [i, slot] of ['Head', 'Neck', 'Chest', 'Hands'].entries()) {
    const item = [16468, 16467, 16462, 18833][i]
    gear[item] = row(slot, 89, '商人出售|测试营地')
    state.snapshot.auctionItems.vendor[item] = [25, 100, 2]
    post(item)
  }
  for (let i = 0; i < 25; i++) gear[73000 + i] = row('Head', 80, '世界掉落')
  gear[73040] = row('Head', 75, '首领掉落|黑石深渊')
  gear[73041] = row('Head', 63)
  gear[73042] = row('Head', 63)
  gear[73043] = row('Wrist', 65, '商人出售|测试营地')
  state.snapshot.auctionItems.vendor[73043] = [9, 125, 1]
  post(73041, 600)
  post(73042, 700)
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'equipment', arguments: args}}, 'https://fixture.example', {}, {state, now})
  const {result} = await response.json()
  const plan = result.structuredContent.preRaid
  assert.deepEqual(plan.pieces.map(r => r.item), [73041, 70103])
  assert.deepEqual(plan.pieces.map(r => r.buyCopper), [600, 9000])
  assert.equal(plan.totalCopper, 9600)
  assert.deepEqual(plan.requiresPvpRank.map(r => r.item).sort(), [16462, 16467, 16468, 18833])
  assert.ok(plan.requiresPvpRank.every(r => !r.vendorCopper && !r.buyCopper))
  assert.deepEqual(plan.farmInstead.map(r => r.item), [73043, 73040, 70104, 70102])
  assert.equal(plan.farmInstead[0].vendorCopper, 125)
  assert.ok(plan.farmInstead.every(r => !r.buyCopper))
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
})

test('unseen IDs follow raid recipe drops, nested reagents, rep objectives and rank names', () => {
  const state = fixture()
  const c = state.live.characters[id]
  const items = state.gear.items
  const add = (item, source = '专业制作') => {
    items[item] = row('Head', 80, source)
    c.sections.ahScan.data.items.push([item, 42, 1, 1, 42])
  }
  for (const item of [74001, 74002, 74003, 74004]) add(item)
  items[74001][0] = 'Fixture Ice Cowl'
  state.snapshot.knowledge = {raids: {Naxxramas: {items: [74101]}, MoltenCore: {items: [74102]}}}
  state.db.items = {74101: {n: 'Pattern: Fixture Ice Cowl'}, 74104: {n: 'Core Leather'}}
  c.recipes.Tailoring.data.recipes.push(
    {item: 74002, mats: [[74103, 1]]}, {item: 74103, mats: [[74102, 3]]},
    {item: 74003, mats: [[74104, 1]]}, {item: 74004, mats: [[74105, 1]]},
    {item: 74105, mats: [[74004, 1], [74102, 1]]})
  add(74005, '任务奖励|测试营地')
  items[74005][8] = 74205
  state.db.quests = {74205: {n: 'Fixture Ring', o: 'Earn standing with the Brood of Nozdormu.'}}
  add(74006, '商人出售|测试营地')
  state.db.names = {items: {74006: "Field Marshal's Fixture Cap"}}
  add(74007, '商人出售|军衔奖励')
  add(74008, '任务奖励|测试营地')
  items[74008][8] = 74208
  state.snapshot.rep_quests = [{ids: [74208], requirements: [{item: 74103, qty: 1}]}]
  const plan = read(state, {slot: 'head'}).structuredContent.preRaid
  assert.deepEqual(plan.pieces.map(p => p.item), [70101])
  assert.deepEqual(plan.requiresPvpRank.map(p => p.item), [74006])
  assert.deepEqual(plan.farmInstead, [])
})

test('public listing search crosses both old limits, and only the detected faction minimum counts', async () => {
  const state = fixture()
  for (let i = 0; i < 50; i++) state.gear.items[75000 + i] = row('Head', 74 - Math.floor(i / 4))
  let requested
  const result = await withPublicMarket(read(state, {slot: 'head'}), 'gear_upgrades', args, state, null, async request => {
    requested = request
    const market = {region: 'us', house: 'faction', label: 'Fixture', selection: 'detected from your scan',
      observedAt: (now - 120) * 1000, fetchedAt: now * 1000, complete: true}
    return [{...market, house: 'neutral', current: {75000: [1, 1, 1, 1, 1]}},
      {...market, current: {75047: [423, 500, 690, 3, 3], 75001: [10, 10, 10, 0, 0]}}]
  }, now * 1000)
  const plan = result.structuredContent.preRaid
  assert.equal(plan.totalCopper, 423)
  assert.ok(requested.items.includes(75047))
  assert.deepEqual(requested.keys, ['us/normal/alliance'])
  assert.equal(plan.pieces[0].item, 75047)
  assert.equal(plan.pieces[0].auction.ageSeconds, 120)
  assert.equal(plan.pieces[0].buyableFromListing, true)
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
})

test('pre-raid cannot buy above level, unusable, owned, non-improving or unknown-level gear', () => {
  const state = fixture()
  const gear = state.gear.items
  for (const item of [76001, 76002, 76003, 76004, 76005, 76006]) {
    gear[item] = row('Head', 75)
    state.live.characters[id].sections.ahScan.data.items.push([item, 15, 1, 1, 15])
  }
  gear[76001][3] = 61
  gear[76002][5] = 4
  gear[76003][2] = 50
  gear[76004][3] = null
  gear[76005].push(0, 1)
  state.live.characters[id].sections.bags.data.items.push([76006, 1])
  const plan = read(state, {slot: 'head', maxRequiredLevel: 99}).structuredContent.preRaid
  assert.deepEqual(plan.pieces.map(p => p.item), [70101])
  assert.equal(read(state, {slot: 'head', maxRequiredLevel: 59}).structuredContent.preRaid.pieces.length, 0)
})

test('a more recent complete house snapshot wins even when the item sold out', async () => {
  const state = fixture()
  const base = read(state, {slot: 'head'})
  const quote = async (age, current, extra = {}) => (await withPublicMarket(base, 'gear_upgrades', args, state, null,
    async () => [{house: 'faction', region: 'us', selection: 'detected from your scan', complete: true,
      observedAt: (now - age) * 1000, current, ...extra}], now * 1000)).structuredContent.preRaid
  const listed = {70101: [210, 230, 240, 2, 2]}
  assert.equal((await quote(100, {})).totalCopper, null)
  assert.equal((await quote(700, listed)).totalCopper, 900)
  assert.equal((await quote(-10, listed)).totalCopper, 900)
  assert.equal((await quote(100, listed, {ownScanAgrees: false})).totalCopper, 900)
  assert.equal((await quote(100, listed, {region: 'eu'})).totalCopper, 900)
  assert.equal((await quote(100, listed)).totalCopper, 210)
  delete state.live.characters[id].sections.ahScan
  const stale = await withPublicMarket(read(state), 'gear_upgrades', args, state, null, async () => [{
    house: 'faction', region: 'us', selection: 'detected from your scan', observedAt: (now - 11000) * 1000,
    current: listed}], now * 1000)
  assert.deepEqual(stale.structuredContent.preRaid.pieces, [])
})

test('partial CN snapshots replace only observed IDs and preserve other own listings', async () => {
  const state = fixture()
  state.snapshot.region = 'CN'
  const at = (now - 90) * 1000
  const query = async unlistedItems => (await withPublicMarket(read(state), 'gear_upgrades', args, state, null,
    async request => {
      assert.equal(request.region, 'cn')
      return [{house: 'faction', region: 'cn', selection: 'detected from your scan', observedAt: at, unlistedItems,
        current: {70101: {observedAt: at, min: 123, median: 456, quantity: 1, listings: 1}}}]
    }, now * 1000)).structuredContent.preRaid
  assert.equal((await query([])).totalCopper, 9123)
  const plan = await query([70103])
  assert.equal(plan.totalCopper, 123)
  assert.equal(plan.market.partial, true)
})

test('many eligible rank rewards in one slot reduce to a single choice without pagination', () => {
  const state = fixture()
  for (let i = 0; i < 120; i++) {
    state.gear.items[86000 + i] = row('Head', 60 + i, '商人出售|联盟军衔奖励')
  }
  const result = read(state)
  const {preRaid, page} = result.structuredContent
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
  assert.equal(preRaid.totalCopper, 9900)
  assert.deepEqual(preRaid.requiresPvpRank.map(row => row.item), [86119])
  assert.equal(page, undefined)
})

test('a cheaper helmet can overtake the higher-level one when the scan price changes', () => {
  const state = fixture()
  const items = state.live.characters[id].sections.ahScan.data.items
  items[items.findIndex(row => row[0] === 70109)] = [70109, 100, 2, 2, 100, [[100, 2]]]
  const result = read(state).structuredContent.preRaid
  assert.deepEqual(result.pieces.map(row => row.item), [70109, 70103])
  assert.equal(result.totalCopper, 9100)
})

test('raid drops identified by an NPC, owner loot or a captured reagent name taint their products', () => {
  const state = fixture()
  const c = state.live.characters[id]
  state.db.items = {82001: {n: 'Plans: Fixture Helm', d: [82002]}}
  state.db.npcs = {82002: {n: 'Fixture Boss', at: ['Hyjal Summit', 40, 50]}}
  c.events = [{kind: 'loot', ...capture({id: 82003, instance: 'Barrow Deeps'})}]
  c.sections.prices = capture({market: 'faction', prices: [{id: 82004, name: 'Frozen Rune'}]})
  for (const item of [81001, 81002, 81003, 81004]) {
    state.gear.items[item] = row('Head', 70, '专业制作')
    c.sections.ahScan.data.items.push([item, 600, 1, 1, 600])
  }
  state.gear.items[81001][0] = 'Fixture Helm'
  c.recipes.Tailoring.data.recipes.push({item: 81002, mats: [[82003, 1]]}, {item: 81003, mats: [[82004, 1]]})
  state.gear.items[81004] = [...row('Head', 70, '任务奖励|测试营地'), 8751, 0]
  const plan = read(state, {slot: 'head'}).structuredContent.preRaid
  assert.deepEqual(plan.pieces.map(r => r.item), [70101])
  assert.deepEqual(plan.farmInstead, [])
})

test('a vendor alternative keeps its gold cost even when the same item is resold on the house', () => {
  const state = fixture()
  state.gear.items[83001] = row('Head', 75, '商人出售|测试营地')
  state.snapshot.auctionItems.vendor[83001] = [5, 200, 2]
  state.live.characters[id].sections.ahScan.data.items.push([83001, 500, 1, 1, 500])
  const plan = read(state, {slot: 'head'}).structuredContent.preRaid
  assert.equal(plan.totalCopper, 500)
  assert.deepEqual(plan.farmInstead.map(r => [r.item, r.vendorCopper]), [[83001, 200]])
})

// Fabricated equipment, levels and prices. The four catalog columns after
// required level are item class, subclass, equip location and source.
function loadout(job = 'HUNTER', level = 60, faction = 'Alliance') {
  const gear = {version: 1, items: {}}
  const items = [], equipment = []
  const snapshot = {region: 'US', characters: [{id, job, level, faction}]}
  const c = {sections: {equip: capture({items: equipment}), ahScan: capture({market: 'faction', at: now - 300, items})}}
  const equip = (slot, ilvl) => equipment.push([slot, 96000 + slot, {itemLevel: ilvl}])
  function add(item, slot, ilvl, sub, copper, source = '世界掉落', name = 'Fixture ' + slot, cls = 4, mask = 0) {
    gear.items[item] = [name, 3, ilvl, level, cls, sub, slot, source, 0, mask]
    if (copper) items.push([item, copper, 1, 1, copper])
  }
  const state = assembleState(snapshot, {currentCharacter: id, characters: {[id]: c}}, {gear})
  return {state, equip, add, plan: extra => read(state, extra).structuredContent.preRaid}
}

test('armor preference follows class and the level-40 proficiency change in each acquisition group', () => {
  for (const [job, level, armor] of [
    ['HUNTER', 60, 'mail'], ['SHAMAN', 40, 'mail'], ['HUNTER', 39, 'leather'], ['SHAMAN', 39, 'leather'],
    ['WARRIOR', 40, 'plate'], ['PALADIN', 60, 'plate'], ['WARRIOR', 39, 'mail'], ['PALADIN', 39, 'mail'],
    ['DRUID', 60, 'leather'], ['ROGUE', 60, 'leather'], ['PRIEST', 60, 'cloth'], ['MAGE', 60, 'cloth'], ['WARLOCK', 60, 'cloth'],
  ]) {
    const {equip, add, plan} = loadout(job, level)
    equip(8, 30)
    const sub = ['misc', 'cloth', 'leather', 'mail', 'plate'].indexOf(armor)
    for (let i = 1; i <= 4; i++) {
      add(91000 + i, 'Feet', 55 - i, i, 1000 * i, '专业制作')
      add(91100 + i, 'Feet', 55 - i, i, null, '首领掉落|黑石深渊')
      add(91200 + i, 'Feet', 55 - i, i, null, '商人出售', "Marshal's Fixture Boots")
    }
    const result = plan()
    for (const [group, base] of [['pieces', 91000], ['farmInstead', 91100], ['requiresPvpRank', 91200]]) {
      const choices = result[group]
      assert.deepEqual(choices.map(r => r.item), [base + sub], job + ' ' + level + ' ' + group)
      assert.equal(choices[0].armor, armor)
      assert.ok(!choices[0].armorFallback)
    }
  }
})

test('only available lower armor is flagged, while accessories are neutral and a later public listing restores mail', async () => {
  const {state, equip, add, plan} = loadout()
  equip(8, 50)
  add(92001, 'Feet', 68, 3, null)
  add(92002, 'Feet', 58, 2, 20000)
  add(92003, 'Feet', 61, 1, null, '首领掉落|黑石深渊')
  add(92004, 'Feet', 60, 2, null, '商人出售', '元帅的测试长靴')
  for (const [i, slot] of ['Back', 'Neck', 'Finger', 'Trinket'].entries()) {
    add(92010 + i, slot, 55, i ? 0 : 1, 50000)
  }
  const result = plan()
  for (const group of ['pieces', 'farmInstead', 'requiresPvpRank']) {
    const boots = result[group].find(r => r.slot === 'feet')
    assert.equal(boots.armorFallback, true)
    assert.equal(boots.preferredArmor, 'mail')
  }
  assert.equal(result.pieces.length, 5)
  assert.ok(result.pieces.filter(r => r.slot !== 'feet').every(r => !r.armor && !r.armorFallback))
  const zh = plan({lang: 'zh', slot: 'feet'}).pieces[0]
  assert.deepEqual([zh.armor, zh.preferredArmor], ['皮甲', '锁甲'])
  const refreshed = await withPublicMarket(read(state), 'gear_upgrades', args, state, null, async () => [{
    house: 'faction', region: 'us', selection: 'detected from your scan', observedAt: now * 1000,
    current: {92001: [80000, 80000, 80000, 1, 1], 92002: [1, 1, 1, 1, 1]}}], now * 1000)
  const pick = refreshed.structuredContent.preRaid.pieces.find(r => r.slot === 'feet')
  assert.equal(pick.item, 92001)
  assert.ok(!pick.armorFallback)
})

test('gain per gold determines each purchase and the overall order, with a three-level floor', () => {
  const {equip, add, plan} = loadout()
  equip(1, 50)
  equip(5, 48)
  equip(8, 52)
  equip(9, 30)
  add(93001, 'Head', 52, 3, 2800000)
  add(93002, 'Chest', 50, 3, 950000)
  add(93003, 'Feet', 69, 3, 1500000)
  add(93004, 'Feet', 58, 3, 30000)
  add(93005, 'Wrist', 31, 3, 10000)
  add(93006, 'Hands', 2, 3, 4000)
  add(93007, 'Feet', 54, 3, 1)
  add(93008, 'Chest', 51, 3, 60000)
  add(93009, 'Chest', 50, 3, null, '任务奖励|测试营地')
  const result = plan()
  assert.deepEqual(result.pieces.map(r => [r.item, r.gainPerGold]), [[93006, 5], [93004, 2], [93005, 1], [93008, 0.5]])
  assert.equal(result.totalCopper, 104000)
  assert.equal(result.pricedSubtotalCopper, 104000)
  assert.equal(result.pricedPieces, 4)
  assert.deepEqual(result.farmInstead.map(r => r.item), [93009])
})

test('unknown drops are excluded even with mixed loot membership and an apparent listing', () => {
  const {state, equip, add, plan} = loadout()
  equip(16, 48)
  const sources = new Map([[22736, ''], [94001, null], [94002, '掉落|未知'], [94003, 'Unknown'],
    [94006, '掉落|来源未知'], [94007, 'Unknown drop'], [94008, 'Boss Drop|?']])
  for (const [item, source] of sources) {
    add(item, 'One-Hand', 90, 7, 1, source, 'Fixture Sword', 2)
  }
  state.snapshot.knowledge = {raids: {UpperBlackrockSpire: {items: [...sources.keys()]}}}
  add(94004, 'One-Hand', 60, 7, null, '首领掉落|黑石深渊', 'Fixture Sword', 2)
  add(94005, 'One-Hand', 54, 7, 22000, '世界掉落', 'Fixture Sword', 2)
  const result = plan()
  assert.deepEqual(result.farmInstead.map(r => r.item), [94004])
  assert.deepEqual(result.pieces.map(r => r.item), [94005])
  assert.equal(result.farmInstead[0].sourceKind, 'drop')
  assert.ok(result.farmInstead[0].source)
  state.gear.items[22736][7] = '首领掉落|黑石深渊'
  assert.deepEqual(plan().farmInstead.map(r => r.item), [94004])
})

test('standalone rank labels follow the current faction without mistaking a dungeon boss for a title', () => {
  const {state, equip, add, plan} = loadout()
  equip(1, 48)
  add(94501, 'Head', 70, 3, 1, '商人出售|高阶督军')
  add(94502, 'Head', 68, 3, 1, 'Vendor|Field Marshal')
  add(94503, 'Head', 60, 3, null, '首领掉落|黑石塔上层·测试将军')
  add(94504, 'Head', 80, 3, 1, '商人出售|部落军衔', "Marshal's Fixture Helm")
  for (const [faction, reward] of [['联盟', 94502], ['Horde', 94501]]) {
    state.live.characters[id].sections.player = capture({faction, class: 'HUNTER', level: 60})
    const result = plan()
    assert.deepEqual(result.requiresPvpRank.map(r => r.item), [reward])
    assert.deepEqual(result.pieces, [])
    assert.deepEqual(result.farmInstead.map(r => r.item), [94503])
  }
})

test('PvP rewards require matching faction, mask and weapon proficiency, then one winner per slot', () => {
  for (const [side, expected] of [['Alliance', [95005, 95009]], ['Horde', [95001, 95008]], [null, []]]) {
    const {state, equip, add, plan} = loadout('HUNTER', 60, side)
    equip(16, 48)
    equip(18, 50)
    const weapon = (item, name, ilvl, sub, slot = 'One-Hand', mask) =>
      add(item, slot, ilvl, sub, 1, '商人出售|军衔奖励', name, 2, mask)
    weapon(95001, '高阶督军的测试剑', 88, 7)
    weapon(95002, '将军的测试斧', 85, 0)
    weapon(95003, '督军的测试长柄武器', 83, 6, 'Two-Hand')
    weapon(95004, "Grand Marshal's Fixture Mace", 91, 4)
    weapon(95005, "Marshal's Fixture Axe", 72, 0)
    weapon(95006, '元帅的测试匕首', 71, 15)
    weapon(95007, "Grand Marshal's Fixture Sword", 92, 7, 'One-Hand', 1)
    weapon(95008, "High Warlord’s Fixture Gun", 82, 3, 'Ranged')
    weapon(95009, '大元帅的测试弓', 70, 2, 'Ranged')
    weapon(95010, "Field Marshal's Fixture Wand", 95, 19, 'Ranged')
    weapon(95011, 'Fixture Unknown', 98, 10, 'Two-Hand')
    weapon(95012, 'Fixture Rapier', 69, 7)
    state.db.names = {items: {95012: "Grand Marshal's Fixture Rapier"}}
    const result = plan()
    assert.deepEqual(result.requiresPvpRank.map(r => r.item), expected)
    assert.deepEqual(result.pieces, [])
    assert.deepEqual(result.farmInstead, [])
  }
})

test('class proficiency applies to listed and farm weapons and unverified rank-only weapons stay out', () => {
  for (const [job, valid, invalid] of [['HUNTER', 7, 4], ['ROGUE', 4, 10], ['WARRIOR', 0, 19], ['MAGE', 10, 0],
    ['PALADIN', 4, 15], ['PRIEST', 15, 7], ['DRUID', 10, 7], ['SHAMAN', 13, 7], ['WARLOCK', 7, 13]]) {
    const {equip, add, plan} = loadout(job)
    equip(16, 40)
    for (const [i, sub] of [valid, invalid].entries()) {
      const type = sub === 10 ? 'Two-Hand' : 'One-Hand'
      add(97000 + i, type, 55 + i, sub, 20000, '世界掉落', 'Fixture Weapon', 2)
      add(97010 + i, type, 60 + i, sub, null, '首领掉落|黑石深渊', 'Fixture Weapon', 2)
    }
    const result = plan()
    assert.deepEqual(result.pieces.map(r => r.item), [97000], job)
    assert.deepEqual(result.farmInstead.map(r => r.item), [97010], job)
  }
  const state = fixture()
  delete state.gear
  delete state.db.gear
  state.live.characters[id].sections.gearAdvice = capture({class: 'MAGE', spec: 'fire', slots: {main: [
    [97020, 1, '商人出售|联盟军衔奖励'], [97021, 2, '首领掉落|黑石深渊']]}})
  const result = read(state).structuredContent.preRaid
  assert.deepEqual(result.requiresPvpRank, [])
  assert.deepEqual(result.farmInstead, [])
})

test('a full catalog produces one default-page choice per slot and group and a short PvP list', async () => {
  const {state, equip, add} = loadout()
  const slots = ['Head', 'Neck', 'Shoulder', 'Chest', 'Waist', 'Legs', 'Feet', 'Wrist', 'Hands', 'Finger', 'Trinket', 'Back',
    'One-Hand', 'Off Hand', 'Ranged']
  for (const [i, slot] of slots.entries()) {
    const sub = [1, 9, 10, 11].includes(i) ? 1 : i === 14 ? 2 : i >= 12 ? 7 : 3
    const cls = i >= 12 ? 2 : 4
    const base = 98000 + 100 * i
    for (let n = 0; n < 8; n++) {
      for (const [j, src] of ['世界掉落', '任务奖励|测试营地', '首领掉落|黑石深渊', '商人出售|测试营地', '商人出售|联盟军衔奖励'].entries()) {
        add(base + 10 * n + j, slot, 56 + n + j, sub, j ? null : 50000, src, 'Synthetic catalog ' + slot + ' ' + n, cls)
      }
    }
  }
  for (const slot of [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]) equip(slot, 50)
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'equipment', arguments: args}}, 'https://fixture.example', {}, {state, now})
  const result = (await response.json()).result
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  const {preRaid, page} = result.structuredContent
  assert.equal(page, undefined)
  assert.deepEqual([preRaid.pieces.length, preRaid.farmInstead.length, preRaid.requiresPvpRank.length], [15, 15, 5])
  for (const group of [preRaid.pieces, preRaid.farmInstead, preRaid.requiresPvpRank]) {
    assert.equal(new Set(group.map(r => r.slot)).size, group.length)
  }
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
  assert.equal(preRaid.totalCopper, 750000)
})

test('in-game binding and a dungeon loot observation take priority over a conflicting addon raid table', () => {
  const state = fixture()
  state.snapshot.knowledge = {raids: {'Barrow Deeps': {items: [70102]}}}
  state.live.characters[id].events = [{kind:'loot', ...capture({id:70102, origin:'loot', instance:'Blackrock Depths', bind:2})}]
  const plan = read(state, {slot:'neck'}).structuredContent.preRaid
  const neck = plan.pieces.find(row => row.item === 70102)
  assert.equal(neck?.binding,'BoE')
  assert.equal(neck.buyCopper,999)
  assert.match(neck.source,/Blackrock Depths/)
  assert.match(neck.bindingSource,/loot/)
})

test('a developer item is never part of a pre-raid plan', () => {
  const state = fixture()
  state.gear.items[70101][0] = 'DNT HEAD'
  state.gear.items[70104][0] = 'Test Gloves'
  const plan = read(state).structuredContent.preRaid
  assert.deepEqual(plan.pieces.map(p => p.item).sort(), [70103, 70109])
  assert.ok(!plan.farmInstead.some(p => [70101, 70104].includes(p.item)))
})
