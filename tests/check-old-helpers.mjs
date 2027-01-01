import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {pythonWithInput} from './python-input.mjs'
import {test} from 'node:test'
import {assembleState} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {characterState, liveQuery} from '../server/live-tools.mjs'
import {levelingBoosts} from '../server/leveling-boosts.mjs'
import {contextQuery} from '../server/context-tools.mjs'
import {companionQuery} from '../server/companion-tools.mjs'
import worker from '../server/worker.mjs'

const scenarios = ['bag-layout', 'guildbank', 'guildbank-full', 'recipe-colors', 'craft-cooldowns', 'travel-flights', 'basic', 'legacy-state-apis', 'no-state-apis', 'hearthstone', 'travel-mage',
  'ah', 'pet-modern', 'travel-engineer', 'bags-forever', 'pvp-location', 'feedback', 'sales', 'owned-prices', 'owned-fallback', 'price-source', 'mail', 'replicate', 'replicate-logout', 'summary', 'deaths',
  'threat', 'heavy', 'gear-advice', 'warlock-pet', 'party', 'bank-readability', 'namesake', 'recipes-replay', 'traits', 'journalator', 'guide-step', 'statistics', 'character-panels', 'hidden-reads', 'partial-auras', 'panels', 'beast-training', 'journals', 'boss-health', 'time-ledger', 'loot-ledger', 'vendors', 'gear-listings', 'gear-quick', 'gear-resume', 'own-fights']
const logs = Object.fromEntries(scenarios.map(name => [name,
  execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', name, 'capture'],
    {encoding: 'utf8'}).split('\n').filter(line => /^FLK1 \S+ \d+ /.test(line))]))
// The final capture is completed and deliberately omits unfinished criteria.
logs.challenges = logs.basic.slice(0, logs.basic.findLastIndex(line => line.includes(' legacyChallenges 1/')))
// Only three high-volume inventory copies are excluded. Compare every other nested field.
function expectedSections(sections, version) {
  const expected = structuredClone(data(sections))
  if (version >= 10 && version < 30 && expected.bags) delete expected.bags.itemNames
  if (version >= 10 && version < 24) {
    if (expected.bags) delete expected.bags.gear
    if (expected.bank) delete expected.bank.gear
    for (const [, , detail] of expected.equip?.items ?? []) {
      if (!detail) continue
      if (version < 13) delete detail.itemLevel
      for (const field of ['stats', 'suffixName', 'setID', 'setName']) delete detail[field]
    }
  }
  return expected
}

const records = new Map()
for (const line of logs.heavy) {
  const [, seq, chunk] = line.match(/^FLK1 \S+ (\d+) recipes \d+\/\d+ \d+ (.*)$/) ?? []
  if (seq) records.set(seq, (records.get(seq) ?? '') + chunk)
}
const heavyRecipes = Object.fromEntries([...records.values()].map(text => {
  const row = JSON.parse(text)
  return [row.profession, row]
}))
assert.ok(heavyRecipes.Alchemy)
assert.equal(Object.keys(heavyRecipes).length, 21)
const gearKey = '!FLK2:gearAdvice'.padEnd(121, '_')
const advice = row => JSON.parse(row.recipes.map(r => r.name).join(''))
const heavyGear = advice(heavyRecipes[gearKey])
assert.equal(heavyGear.spec, 'bm')
assert.deepEqual(heavyGear.slots.head, Array.from({length: 5}, (_, i) => [60011 + i, 1 + i, '掉落|Fixture Vault ' + (60011 + i)]))
assert.equal(Object.keys(heavyGear.slots).length, 15)
assert.doesNotMatch(JSON.stringify(heavyGear), /99900[12]|888001|60016|PrivatePlayer/)
const run = tag => Object.fromEntries(pythonWithInput(['tests/legacy_addon.py', tag], logs)
  .trim().split('\n').map(line => JSON.parse(line)))
const {unexercised, ...current} = run('current')
// Compare with the native capture *before* either whitelist, so a new field cannot
// disappear from both sides of the assertion. ah.who only identifies a local saved scan.
for (const {raw} of Object.values(current)) {
  if (raw.sections.ah) delete raw.sections.ah.data.who
}
const token = 'synthetic'.padEnd(32, 'x')
async function upload(requests) {
  const stored = {}
  const LIVE = {idFromName: () => '', get: () => ({put(doc, market) { stored[market ? 'market' : 'live'] = doc }})}
  for (const path of ['/live', '/live/market']) {
    const response = await worker.fetch(new Request('https://fixture.invalid' + path, {
      method: 'PUT', headers: {Authorization: 'Bearer ' + token}, body: JSON.stringify(requests[path]),
    }), {LIVE, WRITE_TOKEN: token})
    assert.equal(response.status, 204)
  }
  return stored
}

const data = records => Object.fromEntries(Object.entries(records).map(([name, row]) => [name, row.data]))
for (const tag of ['v0.4.25', 'v0.4.2', 'v0.4.4', 'v0.4.9', 'v0.4.10', 'v0.4.31', 'v0.4.32', 'v0.4.34', 'v0.4.35',
  'v0.4.36', 'v0.4.38', 'v0.4.44', 'v0.4.45', 'v0.4.47', 'v0.4.79', 'current']) {
  test(tag + ' carries current addon observations through the Worker', async () => {
    const batch = tag === 'current' ? current : run(tag)
    if (tag === 'v0.4.34') {
      // Require a harness case for every new schema field, including optional nested values.
      const baseline = new Set(batch.unexercised)
      assert.deepEqual(unexercised.filter(path => !baseline.has(path)), [], 'New fields need a positive addon fixture')
      delete batch.unexercised
    }
    const version = tag === 'current' ? Infinity : Number(tag.split('.').at(-1))
    if (tag !== 'current') assert.equal(batch.basic['/live'].heartbeat.companionVersion, version < 15 ? undefined : tag.slice(1))
    assert.equal(batch.basic['/live/market'].heartbeat, undefined)
    const captures = {}
    for (const [scenario, requests] of Object.entries(batch)) {
      // Check the bytes leaving old PCs too. Server projection must not hide an addon privacy leak.
      for (const [key, row] of Object.entries(requests['/live'].characters.fixture.recipes)) {
        if (/^!FLK[12]:/.test(key)) {
          assert.doesNotMatch(JSON.stringify(row), /Private(Sender|Player|Seller|Buyer|Bidder|Subject)|Dawnbringer|Player-\d+-/)
        }
      }
      if (scenario === 'heavy' && version < 35) {
        assert.deepEqual(data(requests['/live'].characters.fixture.recipes), heavyRecipes, 'helper trimmed recipe data')
      }
      const {live, market} = await upload(requests)
      const character = live.characters.fixture
      captures[scenario] = data(character.sections)
      if (version >= 35) assert.doesNotMatch(JSON.stringify(requests['/live']), /!FLK1:/)
      const {raw, scans} = current[scenario]
      if (scenario === 'travel-flights') {
        assert.equal(character.sections.travel?.data.flights?.nodes.length, 3)
      }
      assert.doesNotMatch(JSON.stringify(live), /!FLK[12]:|Private(Sender|Player|Seller|Buyer|Bidder|Subject)|Dawnbringer/)
      assert.doesNotMatch(JSON.stringify(requests), /PartyOtherguy|OtherRealm/, 'a group member name left the PC')
      const expected = expectedSections(raw.sections, version)
      if (scenario === 'heavy' && version >= 10 && version < Infinity) {
        // 882 distinct names exceed the carrier's limit. The names that fit are right and the rest stay unknown.
        const {itemNames} = character.sections.bank.data
        assert.ok(Object.keys(itemNames).length > 50)
        for (const [item, name] of Object.entries(itemNames)) assert.equal(name, expected.bank.itemNames[item])
        expected.bank.itemNames = itemNames
      }
      if (scenario.startsWith('guildbank')) {
        const sent = requests['/live'].characters.fixture
        const key = '!FLK2:guildbank'.padEnd(121, '_')
        if (version >= 10 && version <= 47) {
          assert.equal(sent.sections.guildbank, undefined, 'frozen helper drops new record kinds')
          assert.deepEqual(advice(sent.recipes[key].data), expected.guildbank)
        }
        assert.doesNotMatch(JSON.stringify(sent), /PrivateTab|PrivateRank|PrivatePlayer/)
        const storage = character.sections.guildbank
        assert.equal(storage.eventTime, raw.sections.guildbank.eventTime)
        assert.equal(storage.data.tabs.flatMap(t => t.items).length, scenario === 'guildbank' ? 3 : 784)
        if (tag === 'v0.4.47') assert.deepEqual(requests.local.characters.fixture.sections.guildbank.data, expected.guildbank)
        const local = assembleState(null, structuredClone(requests.local ?? requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.guildbank.data, expected.guildbank)
        assert.equal(local.recipes[key], undefined)
      }
      if (scenario === 'recipes-replay') {
        // The lists were read before any helper followed this character. The addon sends them at login.
        const {Alchemy, Cooking, Tailoring} = character.recipes
        assert.deepEqual([Cooking.data.recipes[0].id, Alchemy.data.recipes[0].id, Tailoring], [990203, 3171, undefined])
        assert.ok(Cooking.eventTime <= character.sections.player.eventTime)
      }
      if (scenario === 'namesake') {
        const owner = requests['/live'].characters.fixture.recipes['!FLK2:owner'.padEnd(121, '_')]
        assert.equal(owner.eventTime, character.sections.player.eventTime, 'the token must arrive with its player record')
        const claim = advice(owner.data)
        assert.match(claim.token, /^[0-9a-f]{24}$/)
        assert.deepEqual(Object.keys(claim).sort(), ['siblings', 'since', 'token'])
        assert.doesNotMatch(JSON.stringify(requests), /Willow|Birch|Player-91-/)
        assert.doesNotMatch(JSON.stringify(live), new RegExp(claim.token), 'a self-hosted Worker does not store it')
      }
      const key = '!FLK2:craftCooldowns'.padEnd(121, '_')
      if (scenario === 'travel-mage') assert.equal(raw.recipes?.[key], undefined, 'no owner discovery')
      if (scenario === 'craft-cooldowns') {
        const carrier = requests['/live'].characters.fixture.recipes[key]
        assert.ok(carrier, 'released helper dropped crafting timers')
        expected.craftCooldowns = advice(raw.recipes[key].data)
        assert.deepEqual(advice(carrier.data), expected.craftCooldowns)
        assert.equal(expected.craftCooldowns.complete, true)
        assert.equal(expected.craftCooldowns.sequence, 3)
        const rows = expected.craftCooldowns.rows
        assert.ok(rows.every(r => !Object.hasOwn(r, 'at')))
        assert.equal(rows.find(r => r.spell === 17187)?.remainingSeconds, 172795)
        assert.equal(rows.find(r => r.spell === 18560)?.remainingSeconds, 345599)
        assert.equal(rows.find(r => r.spell === 990111)?.remainingSeconds, 12346)
        assert.equal(rows.find(r => r.spell === 990112)?.remainingSeconds, 0, 'available charge')
        assert.equal(rows.find(r => r.item === 15846)?.remainingSeconds, 259190)
        assert.equal(rows.find(r => r.item === 17716)?.remainingSeconds, 0)
        assert.ok(!rows.some(r => [3171, 9999].includes(r.spell)))
        const view = liveQuery(null, live, 'professions', {lang: 'en'}, character.sections.craftCooldowns.eventTime + 10)
        assert.equal(view.recipes.Alchemy.recipes[1].cooldown.remainingSecondsNow, 172785)
        assert.equal(view.cooldowns.find(row => row.item === 15846).remainingSecondsNow, 259180)
      }
      if (scenario === 'heavy' || scenario === 'gear-advice') {
        expected.gearAdvice = scenario === 'heavy' ? heavyGear : {class: 'HUNTER', spec: 'mm', slots: {head: [[888001, 1]]}}
        assert.deepEqual(advice(requests['/live'].characters.fixture.recipes[gearKey].data), expected.gearAdvice)
      }
      if (scenario === 'journals') {
        // No released helper has these kinds. Each record has to arrive whole, without another player's name.
        const kinds = ['completedQuests', 'completedQuestsNew', 'questDetail', 'mountList', 'petList', 'toyList', 'appearances', 'flightMap', 'lockoutDetail', 'auctionBids']
        for (const kind of kinds) expected[kind] = data(character.sections)[kind]
        assert.equal(expected.completedQuests.base > 1.7e9, true)
        assert.deepEqual(expected.completedQuests.ids, [3, 5, 201, 1000, 9999])
        assert.equal(expected.completedQuestsNew.base < expected.completedQuests.base, true)
        assert.deepEqual(expected.questDetail.rows[1].items, [[118, 5, 'Fixture Potion']])
        assert.deepEqual(expected.mountList, {total: 2, rows: [[9001, 'Fixture Mount 10'], [9004, 'Fixture Mount 13']]})
        assert.deepEqual(expected.petList, {total: 3, rows: [[39, 'Fixture Toad', 1], [40, 'Fixture Cat', 5, 2]]})
        assert.equal(expected.toyList.rows.length, 2)
        assert.deepEqual(expected.appearances.rows[0], [1, 'Head', 12, 100])
        assert.deepEqual(expected.flightMap.rows, [[23, 'Fixture Harbor', 1], [80, 'Fixture Port', 0]])
        assert.equal(expected.lockoutDetail.rows[0][4].length, 2)
        assert.deepEqual(expected.auctionBids.bids[0][3][0], [2770, 'Item2770', 260, 210, 500, 0, 2])
      }
      const bids = raw.recipes?.['!FLK2:auctionBids'.padEnd(121, '_')]
      if (bids && scenario !== 'journals') expected.auctionBids = {bids: [], ...advice(bids.data)}
      for (const kind of ['bagLayout', 'bankLayout']) {
        const row = raw.recipes?.[('!FLK2:' + kind).padEnd(121, '_')]
        if (row) expected[kind] = advice(row.data)
      }
      if (scenario === 'bag-layout') {
        // No released helper has these kinds. Each slot has to arrive in its place.
        assert.deepEqual(expected.bagLayout, {slots: '0:2589x20,,2589x5,,,,,,,,,,,,,6948;2:;5:,8831x7'})
        assert.deepEqual(expected.bankLayout, {slots: '6:2589x200,' + ','.repeat(96) + '13463x3;7:,,,77001'})
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        for (const kind of ['bagLayout', 'bankLayout']) {
          assert.deepEqual(local.sections[kind].data, expected[kind])
          assert.equal(local.recipes[('!FLK2:' + kind).padEnd(121, '_')], undefined)
        }
      }
      if (scenario === 'statistics') {
        expected.statistics = {rows: [[1096, 12], [1095, 0], [328, '1,234g 5s'], [60, 4300000000], [1336, 'Humanoid (45)'], [95, 12.5], [94, 7], [334, '7g 8c']]}
        assert.deepEqual(character.sections.statistics.data, expected.statistics)
      }
      // The state of the meter goes out at every login. These fixtures have no meter, except for the fights.
      const meterCarrier = requests['/live'].characters.fixture.recipes['!FLK2:ownfights'.padEnd(121, '_')]
      if (meterCarrier) {
        expected.ownfights = advice(meterCarrier.data)
        assert.deepEqual(expected.ownfights.meter, scenario === 'own-fights' ? {available: 1, setting: 1} : {available: 0, reason: 'no damage meter'})
        assert.equal(expected.ownfights.fights.length, {'own-fights': 2, threat: 1}[scenario] ?? 0)
        // The fixture's clock stands still, and a pull of 0 seconds is dropped. test_fights.py covers a measured one.
        if (scenario === 'threat') expected.ownfights.fights = []
      } else assert.notEqual(scenario, 'own-fights')
      // Which kinds the addon compared with the game goes out after every login, so that an old record can be confirmed.
      const comparison = requests['/live'].characters.fixture.recipes['!FLK2:checked'.padEnd(121, '_')]
      if (comparison) {
        expected.checked = advice(comparison.data)
        assert.ok(expected.checked.readAt > 0 && Array.isArray(expected.checked.kinds))
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.checked.data, expected.checked)
      } else assert.ok(!['basic', 'own-fights', 'threat'].includes(scenario), scenario)
      // How far reading the gear of a scan got. No released helper has this kind.
      const progress = requests['/live'].characters.fixture.recipes['!FLK2:gearReading'.padEnd(121, '_')]
      if (progress) {
        expected.gearReading = advice(progress.data)
        if (scenario === 'gear-resume') assert.deepEqual([expected.gearReading.state, expected.gearReading.at], ['done', character.sections.gearListings.data.at])
      } else assert.notEqual(scenario, 'gear-resume')
      if (scenario === 'boss-health') {
        // Three wipes before the first upload. !FLK1:encounterEnd holds one and helpers from 0.4.35 drop it.
        const {data, eventTime} = character.sections.bossHealth
        expected.bossHealth = data
        assert.deepEqual(data.rows.map(row => [row.id, row.difficulty, row.units]),
          [[700, 9, [[11502, 43.3]]], [700, 9, [[11502, 0.1], [11503, 0]]], [700, 9, [[11502, 12]]]])
        assert.equal(data.rows.at(-1).at, eventTime)
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.bossHealth.data, data)
        assert.equal(local.recipes['!FLK2:bossHealth'.padEnd(121, '_')], undefined)
      }
      if (scenario === 'time-ledger') {
        const {data} = character.sections.timeLedger
        expected.timeLedger = data
        const hour = data.rows[0][0]
        assert.deepEqual(data.rows[0], [hour, 'm1434', 20, 645, 1200, 940, 100, 260, 1280, data.files[0][0]])
        assert.deepEqual([data.rows[2].slice(0, 3), data.places.m1435], [[hour + 1, 'm1435', 21], 'Fixture   Marsh'])
        assert.deepEqual(data.quests.map(row => row[0]), [501, 502])
        assert.deepEqual(data.gold[0].slice(1, 9), [150, 205, 700, -200, 1000, -30, -45, 1280])
        assert.deepEqual([data.levels[0][0], data.levels[0][2]], [21, null])
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.timeLedger.data, data)
      }
      if (scenario === 'loot-ledger') {
        const {data} = character.sections.lootLedger
        expected.lootLedger = data
        // The time ledger runs beside it. The time-ledger scenario checks its contents.
        expected.timeLedger = character.sections.timeLedger.data
        assert.equal(expected.timeLedger.rows.length, 2)
        const wolf = data.rows.find(row => row[0] === 100)
        assert.deepEqual([wolf[3].slice(1), data.names, data.files[0][3]], [[6, 1, 0, [[2589, 2, 3], [2592, 3, 3]]], {100: 'Fixture   Wolf'}, 6])
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.lootLedger.data, data)
      }
      if (scenario === 'replicate' || scenario === 'replicate-logout') {
        // The reason a scan was not kept reaches the server through every helper, in whole.
        const key = '!FLK2:readFailures'.padEnd(121, '_')
        assert.deepEqual(advice(requests['/live'].characters.fixture.recipes[key].data), character.sections.readFailures.data)
        assert.deepEqual(character.sections.readFailures.data.rows.map(row => [row.kind, row.reason]),
          [['scan', scenario === 'replicate' ? 'closed' : 'changed']])
        expected.readFailures = character.sections.readFailures.data
      }
      if (scenario === 'vendors') {
        // The counts of suggestions pass every helper, reach the upload boundary, and stop there.
        const sent = projectLive(structuredClone(requests['/live'])).characters.fixture
        assert.deepEqual(sent.hintUse, [[20000, 'off', 1, 0], [20000, 'wipe', 2, 1]])
        assert.doesNotMatch(JSON.stringify(live), /hintUse/, 'a self-hosted Worker stored the counts')
        // No released helper has this kind either. The list has to arrive whole, with its other costs.
        const {data} = character.sections.vendors
        expected.vendors = data
        assert.deepEqual(data.rows.map(row => [row[0], row[2], row[3], row[8], row[10]]), [[700, 0, 4, 'Fixture   Trader  Oak',
          '159,5,25;9001,,0,1,1,1,3402,40;4306,,1200,3,2,2,2589,10,1,3402,2;3402,,100,,8']])
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.vendors.data, data)
        assert.equal(local.recipes['!FLK2:vendors'.padEnd(121, '_')], undefined)
      }
      const gearCarrier = requests['/live'].characters.fixture.recipes['!FLK2:gearListings'.padEnd(121, '_')]
      if (gearCarrier) {
        // Every scan at a faction house also lists its gear. No released helper has this kind, so it has to arrive whole.
        const {data} = character.sections.gearListings, sent = advice(gearCarrier.data)
        expected.gearListings = {...sent, texts: Object.values(sent.texts)}
        if (scenario === 'gear-listings' || scenario === 'gear-quick') {
          const wrath = data.texts.indexOf('+# Fire Spell Damage') + 1
          assert.ok(wrath > 0 && data.rows.split(';').some(row => row.startsWith('50002,101,70000,') && row.endsWith(`,${wrath}=27`)), data.rows)
          assert.equal(data.quick, scenario === 'gear-quick' ? 1 : undefined)
          // One item of the fixture never loads. Why it stayed unread passes every helper.
          assert.deepEqual([data.unread, data.why], [1, 'silent:1'])
          assert.match(data.load, /^\d+,\d+,\d+,\d+$/)
        }
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.gearListings.data, data)
        assert.equal(local.recipes['!FLK2:gearListings'.padEnd(121, '_')], undefined)
      } else assert.ok(!scenario.startsWith('gear-l') && scenario !== 'gear-quick')
      if (scenario === 'price-source') {
        const sent = requests['/live'].characters.fixture.sections
        for (const kind of ['pricesSaved', 'pricesNeutral']) {
          assert.equal(sent[kind].data.source, 'Compatible API', tag)
          assert.deepEqual(character.sections[kind].data, sent[kind].data)
        }
        const rows = sent.pricesNeutral.data.prices
        assert.equal(rows.find(row => row.id === 2453).min, 120)
        assert.equal(rows.find(row => row.id === 2452).min, undefined)
      }
      if (scenario === 'owned-fallback') {
        const sent = requests['/live'].characters.fixture
        const marks = advice(sent.recipes['!FLK2:auctionBids'.padEnd(121, '_')].data)
        assert.deepEqual(marks.partialHouses, ['neutral'])
        assert.equal(marks.own[0][3], 0)
        assert.equal(character.sections.auctions.data.houses.neutral.items.length, 3)
        const view = liveQuery(null, live, 'my_auctions', {lang: 'en'}, marks.own[0][1] + 1)
        assert.equal(view.listingBids.houses[0].withoutBidCopper, 'unknown')
        assert.match(view.listingBids.houses[0].why, /not finished listing/)
        assert.equal(view.listings.length, 3)
      }
      if (scenario === 'partial-auras') {
        const marker = requests['/live'].characters.fixture.recipes['!FLK2:hiddenNow'.padEnd(121, '_')]
        assert.deepEqual(advice(marker.data), {kinds: ['auras'], readAt: marker.eventTime, partialBuffs: [
          {name: 'First', spellID: 101, remainingSeconds: 30}, {name: 'Last', spellID: 102},
        ]})
        // Older servers only understand kinds. Never let them see an incomplete native list.
        assert.deepEqual(character.sections.hiddenNow.data, advice(marker.data))
        const panel = characterState(live, 'fixture', marker.eventTime + 1).auras
        assert.equal(panel.partial, true)
        assert.deepEqual(panel.buffs.map(row => [row.name, row.remainingSeconds]), [['First', 29], ['Last', undefined]])
        assert.equal(character.sections.auras, undefined)
        assert.ok(character.unavailable.auras)
        const boosts = levelingBoosts({live, id: 'fixture', lang: 'en', now: marker.eventTime + 1})
        assert.ok(boosts.cityBuffs.buffs.every(b => b.state === 'unknown'))
        delete character.sections.hiddenNow
        delete captures[scenario].hiddenNow
      }
      if (scenario === 'hidden-reads') {
        // The game hid stats and buffs after one good read. Every helper keeps that read.
        assert.deepEqual(character.sections.hiddenNow?.data, {kinds: ['auras', 'stats']})
        assert.deepEqual(character.sections.auras.data.buffs.map(row => row.name), ['Fixture Blessing'])
        assert.equal(character.sections.stats.data.meleeCrit, 18.25)
        assert.ok(character.sections.stats.eventTime < character.sections.hiddenNow.eventTime)
        delete character.sections.hiddenNow
        delete captures[scenario].hiddenNow
      }
      if (scenario === 'panels') {
        // Every released helper must carry all six records whole.
        const kinds = ['stable', 'gearSets', 'titles', 'legacyTrack', 'weaponEnchants', 'petCare']
        const at = character.sections.titles.eventTime
        for (const kind of kinds) expected[kind] = advice(requests['/live'].characters.fixture.recipes[('!FLK2:' + kind).padEnd(121, '_')].data)
        const pet = {name: 'Fixture Owl', level: 58, xp: 1200, xpNeeded: 9000}
        assert.deepEqual(expected.petCare, {name: 'Testcat', level: 58, xp: 1200, xpNeeded: 9000, foods: ['Meat', 'Fish']})
        assert.deepEqual(expected.stable, {readAt: at, slots: 1, maxSlots: 2, nextCost: 50000, pets: [
          {...pet, slot: 1, family: 'Owl', loyalty: 'Best Friend', loyaltyLevel: 6, happiness: 3, foods: ['Meat'],
            abilities: [{spell: 17253, name: 'Fixture Spell 17253'}, {spell: 23099, name: 'Fixture Spell 23099'}]},
          {slot: 2, name: 'Fixture Cat', level: 60, family: 'Cat', loyalty: 'Rebellious', loyaltyLevel: 1, happiness: 1, foods: ['Meat', 'Fish']}]})
        assert.deepEqual(expected.titles, {current: 5, known: [[2, 'Corporal'], [5, 'the Fixture']]})
        assert.deepEqual(expected.gearSets, {usable: true, sets: [
          {name: 'Fixture Raid', worn: true, lost: 0, items: [[1, 16465], [16, 19334]], ignored: [4, 19]},
          {name: 'Fixture Fire', worn: false, lost: 1, items: [[1, 16465], [15, 18510]], ignored: []}]})
        assert.equal(expected.legacyTrack.levels.length, 3)
        assert.deepEqual(expected.weaponEnchants, {readAt: at, rows: [{slot: 16, id: 2630, expiresAt: at + 1740, charges: 105}, {slot: 17, id: 603}]})
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        for (const kind of kinds) {
          assert.deepEqual(character.sections[kind].data, expected[kind])
          assert.deepEqual(local.sections[kind].data, expected[kind])
          assert.equal(local.recipes[('!FLK2:' + kind).padEnd(121, '_')], undefined)
        }
      }
      if (scenario === 'beast-training') {
        // The list of learned pet abilities is new in 0.4.72. Every released helper must carry it whole.
        const key = '!FLK2:beastTraining'.padEnd(121, '_'), {data, eventTime} = character.sections.beastTraining
        expected.beastTraining = advice(requests['/live'].characters.fixture.recipes[key].data)
        assert.deepEqual(data, {readAt: eventTime, pet: {family: 'Cat', level: 59, name: 'Fixture Lynx'},
          names: ['Fixture Claw', 'Fixture Bite', 'Fixture Bite Rank 7', 'Fixture Prowl'],
          rows: '1,1,7,21,0,990301,;1,2,8,25,56,990302,;2,3,8,26,60,990303,3;4,2,,15,30,990304,'})
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.beastTraining.data, data)
        assert.equal(local.recipes[key], undefined)
      }
      if (scenario === 'guide-step') {
        const key = '!FLK2:guideStep'.padEnd(121, '_')
        const {eventTime, data} = character.sections.guideStep
        expected.guideStep = data
        assert.deepEqual(data, {state: 'active', guide: '11-13 Oak Valley', group: 'Fixture Guides', step: 12, total: 40, steps: [
          {index: 7, sticky: true, lines: [{text: '收集 橡木: 3/10'}]},
          {index: 12, lines: [{text: 'Talk to Fixture Keeper'}, {text: 'Bring [Oak Bracers] to Fixture Smith in Oak Town'}]}]})
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.deepEqual(local.sections.guideStep.data, data)
        assert.equal(local.recipes[key], undefined)
        const guide = liveQuery(null, live, 'quests', {lang: 'en'}, eventTime + 30).restedXp
        assert.deepEqual([guide.status, guide.step, guide.totalSteps, guide.ageSeconds], ['known', 12, 40, 30])
      }
      if (scenario === 'journalator' || scenario === 'heavy') {
        // Every released helper drops Journalator's own rows on Forever. The addon's daily totals must arrive whole.
        const key = '!FLK2:ledgerDays'.padEnd(121, '_')
        const {data: sent, eventTime} = requests['/live'].characters.fixture.recipes[key]
        assert.ok(Buffer.byteLength(JSON.stringify(sent)) < 4096)
        const totals = character.sections.ledgerDays
        expected.ledgerDays = totals.data
        assert.equal(totals.eventTime, eventTime)
        const {first, from} = advice(sent)
        assert.deepEqual([totals.data.from, totals.data.recorded], [from, true])
        if (scenario === 'heavy') assert.deepEqual([totals.data.days.length, Object.keys(totals.data.days[0].kinds).length], [30, 12])
        else {
          assert.deepEqual(totals.data.days.map(row => [row.day - first, row.kinds]), [
            [0, {Invoices: 1010, Questing: 1500}], [7, {Taxis: -30, VendorRepairs: -40}],
            [11, {BasicMailReceived: -300, BasicMailSent: -230, Failures: 0, Posting: -10, Trades: 65}],
            [12, {LootContainers: 15, TrainingCosts: -5, Vendoring: 80}]])
          const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
          assert.deepEqual(local.sections.ledgerDays.data, totals.data)
          assert.equal(local.recipes[key], undefined)
          const saved = {characters: [{id: 'fixture', context: {saved_at: {ledger: new Date(eventTime * 1000).toISOString()},
            ledger: {entries: [], daily: {}, observed_from: from, unreadable_archives: 0}}}]}
          const income = contextQuery(saved, live, 'income', {lang: 'en'}, eventTime + 60)
          assert.deepEqual([income.status, income.net_copper, income.repair_cost_copper, income.taxi_cost_copper, income.sessions],
            ['known', 2055, 40, 30, null])
        }
      }
      if (scenario === 'deaths') {
        const carrier = requests['/live'].characters.fixture.recipes['!FLK2:deaths'.padEnd(121, '_')]
        expected.deaths = advice(carrier.data)
        const [death] = expected.deaths.list
        assert.deepEqual([death.instance, death.boss, death.bossRead, death.maxHealth, death.hits.length], ['Fixture Depths', true, true, 3000, 4])
        const {recentDeaths, status} = companionQuery(null, live, 'my_combat', {instance: 'Fixture Depths', lang: 'en'}, death.at + 60, {encounters: []})
        assert.equal(status, 'known')
        assert.deepEqual(recentDeaths[0].hits.map(h => [h.secondsBeforeDeath, h.what, h.source, h.amount, h.overkill ?? null]), [
          [0, 'Fire Blast', 'Fixture Geomancer', 900, 120], [1.5, 'Fireball', 'a player', 10, null],
          [2.5, 'Lava', 'environment', 20, null], [3.5, 'Melee', 'Fixture Guard', 1500, null]])
        assert.equal(companionQuery(null, live, 'my_combat', {instance: 'Elsewhere'}, death.at + 60, {encounters: []}).recentDeaths, undefined)
      }
      assert.deepEqual(data(character.sections), expected, scenario)
      const recipes = data(raw.recipes)
      for (const key of Object.keys(recipes)) if (key.startsWith('!FLK2:')) delete recipes[key]
      if (scenario === 'recipe-colors') {
        const sent = requests['/live'].characters.fixture.recipes
        assert.equal(sent.Foreign, undefined, 'linked trade skill captured')
        assert.deepEqual(Object.keys(recipes).sort(), ['Alchemy', 'First Aid', '附魔'])
        for (const [prof, colors] of [['Alchemy', 'oygt'], ['First Aid', 'oygt'], ['附魔', 'yt']]) {
          const key = '!FLK2:recipeColors'.padEnd(121, '_') + prof
          const carrier = sent[key]
          assert.ok(carrier, tag + ' omitted ' + prof)
          assert.equal(advice(carrier.data).colors, colors)
          assert.ok(JSON.stringify(carrier.data).length < 500)
          assert.equal(sent[prof].data.colors, undefined)
          assert.equal(character.recipes[prof].data.colors, colors)
          // What a recipe requires rides with its color. Older trade windows cannot say, so nothing is claimed for them.
          const needs = prof === 'Alchemy' ? {names: [[0, 'Alchemy Lab'], [1, 'Stone']], rows: '1.2,,2,?'} : undefined
          assert.deepEqual(advice(carrier.data).needs, needs)
          assert.deepEqual(character.recipes[prof].data.needs, needs)
          recipes[prof] = {...recipes[prof], colors, ...(needs ? {needs} : {})}
        }
        assert.deepEqual(recipes['附魔'].recipes[0].mats, [[88880, 3]])
        assert.equal(recipes['附魔'].recipes[0].id, 990102)
        assert.deepEqual(recipes['First Aid'].recipes[0].mats, [[2589, 2]])
        const at = character.recipes['First Aid'].eventTime
        const plan = liveQuery(null, live, 'craft_plan', {profession:'First Aid', recipe:'leveling 30', lang:'en'}, at + 10)
        assert.deepEqual(plan.leveling.steps.map(row => [row.color, row.crafts]), [['orange', 10]])
        const view = liveQuery(null, live, 'professions', {lang:'en'}, at + 10)
        assert.deepEqual(view.recipes.Alchemy.recipes.map(row => row.color), ['orange','yellow','green','grey'])
        const local = assembleState(null, structuredClone(requests['/live'])).live.characters.fixture
        assert.equal(local.recipes['附魔'].data.colors, 'yt')
        assert.ok(!Object.keys(local.recipes).some(k => k.startsWith('!FLK2:recipeColors')))
      }
      assert.deepEqual(data(character.recipes), recipes, scenario)
      assert.deepEqual(character.client.data, raw.client.data, scenario)
      // combatIdentity is the helper's local combat-log attribution input.
      const unavailable = row => Object.keys(row.unavailable).filter(key => key !== 'combatIdentity').sort()
      assert.deepEqual(unavailable(character), unavailable(raw), scenario)
      assert.deepEqual(character.events.map(({kind, data}) => ({kind, data})),
        raw.events.map(({kind, data}) => ({kind, data})), scenario)
      assert.deepEqual(data(market.scans.fixture ?? {}), data(scans.fixture ?? {}), scenario)
      if (scenario === 'threat') {
        if (version < 35) {
          const marker = character.encounterEnd
          assert.equal(marker?.id, 1084)
          assert.equal(marker.at, character.events.findLast(e => e.data.phase === 'end').eventTime)
          assert.deepEqual(Object.keys(marker).sort(), ['at', 'id'])
        }
        const result = companionQuery(null, live, 'my_combat', {}, live.updatedAt, {encounters: live.combat.encounters})
        assert.deepEqual(result.encounters[0].threat, {maxPct: 100, aggroCount: 2, samples: 5})
      }
      if (scenario === 'replicate') assert.equal(market.scans.fixture.ahScan.data.items.length, 1000)
      if (scenario === 'summary') {
        const {ahScan, ahScanNeutral} = market.scans.fixture
        assert.deepEqual(ahScan.data.items, [[301, 95, 0, 2, 95, []]])
        assert.equal(ahScanNeutral.data.items.length, 5000)
        assert.deepEqual(ahScanNeutral.data.items.at(-1), [8000, 5000, 0, 2, 5000, []])
      }
      if (scenario === 'replicate-logout') assert.deepEqual(market.scans.fixture.ahScan.data.items.map(row => row[0]), [206])
      if (scenario === 'ah') assert.equal(market.scans.fixture.ahScanNeutral.data.market, 'neutral')
    }
    // Require positive evidence for every release, even if the harness changes.
    const {basic, sales, mail, heavy} = captures
    assert.deepEqual(captures['bank-readability'].bank, {items: [], emptySlots: 196, slots: [[6, 98, 0, 0, -1], [7, 98, 0, 0, -1]]})
    assert.equal(heavy.bags.items.length, 120)
    assert.equal(heavy.bank.items.length, 882)
    assert.equal(heavy.travel.flights.nodes.length, 25)
    assert.equal(heavy.auctionResults.items.length, 30)
    assert.equal(heavy.exploration.zones.length, 44)
    assert.equal(heavy.legacyChallenges.items.length, 130)
    if (version < 10 || version >= 24) {
      assert.equal(heavy.equip.items.length + heavy.bags.gear.length, 30)
      assert.equal(heavy.bank.gear.length, 30)
    }
    assert.equal(basic.player.name, 'Hunterx')
    assert.equal(basic.player.rested, 450)
    assert.equal(captures.traits.talents.unspent, 4)
    assert.equal(basic.equip.items.find(row => row[0] === 2)[2].quality, 3)
    assert.equal(basic.equip.items.find(row => row[0] === 11)[2].quality, 1)
    assert.deepEqual(captures['bags-forever'].bank.itemNames,
      {4306: 'Item4306', 13463: 'Item13463', 14046: 'Item14046'})
    assert.equal(basic.quests.quests[0].objectives[0].have, 3)
    assert.ok(basic.offers.nextWeeklyReset > basic.offers.npcs[0].since)
    assert.ok(basic.pet.lastSeen.abilities.length && basic.pet.lastSeen.actionBar.length)
    if (version < 10 || version >= 13) assert.equal(basic.equip.items[0][2].itemLevel, 63)
    assert.equal(basic.stats.rangedHitModifier, 5.25)
    assert.deepEqual(basic.actionbars.bindings[1], ['SHIFT-BUTTON4', 'MULTIACTIONBAR1BUTTON2'])
    const demon = captures['warlock-pet'].pet.demons?.[0]
    assert.equal(demon?.family, 'Voidwalker')
    assert.deepEqual(demon.abilities.find(row => row.spell === 17253), {spell: 17253, name: 'Fixture Bite', rank: 3})
    if (version < 10 || version >= 24) {
      assert.equal(basic.bags.gear[0][2].stats.agility, 18)
      assert.equal(captures['bags-forever'].bank.gear[0][2].setID, 999)
    }
    assert.equal(captures['travel-flights'].meta.hearthCooldown.ready, true)
    assert.equal(captures['travel-mage'].travel.options[0].reagentCount, 2)
    assert.equal(sales.auctionPending.owned[0].gross, 700)
    assert.ok(sales.auctionResults.items[0].deliveredAt && sales.auctionResults.pendingDeposits.length)
    assert.equal(mail.mail.total, 60)
    assert.equal(mail.auctionResults.items.find(item => item.status === 'bought').pricePaid, 1234)
    assert.equal(basic.legacy.earned, 8)
    assert.ok(basic.exploration.zones.some(zone => zone.explored.length))
    assert.ok(captures.challenges.legacyChallenges.items.some(item => item.criteria?.length))
    assert.ok(basic.legacyChallenges.items.some(item => item.date === 20261213))
    assert.equal(captures['pvp-location'].pos.instanceID, 123)
    assert.deepEqual(captures['bags-forever'].bags.slots, [[0, 16, 1, 0, 0], [1, 20, 0, 22251, 32], [5, 12, 1, 184937, 0]])
    assert.deepEqual(captures['bags-forever'].bank.slots, [[6, 28, 1, 0, 0], [7, 24, 0, 14046, 0], [14, 14, 2, 0, 0]])
    assert.equal(captures['pvp-location'].pvp.rank, 7)
    const match = captures['pvp-location'].pvp.matches?.[0]
    assert.equal(match?.map, 'Warsong Gulch')
    assert.equal(match.rankPointsGained, 450)
    const gained = captures['pvp-location'].pvp.matches[1]
    assert.deepEqual([gained.honorGained, gained.honorChange], [400, 400])
    assert.deepEqual(match.marks, [[20558, 3]])
    assert.deepEqual(captures['pvp-location'].pvp.rankPoints, {earned: 1650, threshold: 5000, level: 7})
    assert.deepEqual(captures.party.player.group, {inGroup: true, kind: 'party', leader: true, role: 'HEALER', size: 3,
      members: [{class: 'MAGE', level: 57}, {class: 'WARRIOR', level: 60}]})
    assert.deepEqual(basic.player.group, undefined)
    if (version < 10 || version >= 30) assert.equal(captures.feedback.bags.itemNames[9902453], '测试草药')
  })
}

test('local reads consume the reserved recipe and a failed DFG read clears the previous build', () => {
  const {live} = assembleState(null, structuredClone(current.heavy['/live']))
  const character = live.characters.fixture
  assert.deepEqual(character.sections.gearAdvice.data, heavyGear)
  assert.deepEqual(Object.keys(character.recipes), ['Alchemy'])
  const cleared = execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'gear-advice', 'clear'],
    {encoding: 'utf8'}).split('\n').findLast(line => line.includes(gearKey))
  assert.deepEqual(JSON.parse(cleared.split(' ').slice(6).join(' ')).recipes, [{name: 'false'}])
})

test('recipe colors cannot attach to a different window, skill rank or ordered roster', () => {
  for (const change of [r => r.eventTime--, r => r.data.rank++, r => r.data.recipes.reverse(),
    r => { r.data.recipes[0].name = 'Other' }, r => { r.source = 'saved' }]) {
    const wire = structuredClone(current['recipe-colors']['/live'])
    change(wire.characters.fixture.recipes['First Aid'])
    const character = projectLive(wire).characters.fixture
    assert.equal(character.recipes['First Aid']?.data.colors, undefined)
    assert.equal(character.recipes.Alchemy.data.colors, 'oygt')
    assert.doesNotMatch(JSON.stringify(character), /!FLK2:/)
  }
})

test('reserved records cannot override native data, inject other sections or expose unprojected text', () => {
  const meta = {eventTime: 10, source: 'general.log'}
  const keyOf = key => ('!FLK1:' + key).padEnd(121, '_')
  const envelope = (key, body, count = 1) => ({...meta, data: {profession: keyOf(key), count,
    recipes: [{name: JSON.stringify(body)}]}})
  const travel = envelope('travel', {flights: {at: 10, nodes: [{id: 1, name: 'Port', guid: 'private'}]},
    options: [{name: 'private'}], realm: 'private'})
  const wire = {currentCharacter: 'owner', characters: {owner: {
    sections: {travel: {...meta, data: {options: []}}, player: {...meta, data: {level: 60}}},
    recipes: {[keyOf('travel')]: travel, [keyOf('player')]: envelope('player', {name: 'Owner', level: 1, realm: 'private'}),
      [keyOf('mail')]: envelope('mail', {mails: [{kind: 'player', from: 'private'}]}),
      [keyOf('__proto__')]: envelope('__proto__', {name: 'private'})},
  }}}
  const read = () => projectLive(wire).characters.owner
  const restored = read()
  assert.deepEqual(restored.sections.travel.data, {options: [], flights: {at: 10, nodes: [{id: 1, name: 'Port'}]}})
  assert.deepEqual(restored.sections.player.data, {level: 60, name: 'Owner'})
  assert.doesNotMatch(JSON.stringify(restored), /private|!FLK1:|mail/)
  wire.currentCharacter = null
  assert.equal(read().sections.player.data.name, undefined)
  for (const bad of [{...travel, eventTime: 9}, envelope('travel', {}, 2), envelope('wrong', {flights: {at: 10}}),
    {...meta, data: {profession: keyOf('travel'), count: 1, recipes: [{name: '{'}]}}]) {
    wire.characters.owner.recipes[keyOf('travel')] = bad
    assert.deepEqual(read().sections.travel.data, {options: []})
  }
  delete wire.characters.owner.sections.travel
  wire.characters.owner.unavailable = {travel: {...meta, reason: 'collector_unavailable'}}
  wire.characters.owner.recipes[keyOf('travel')] = travel
  assert.equal(read().sections.travel, undefined)
})

test('early helpers can send an owner threat reading after the combat log has already uploaded', () => {
  const summary = {id: 1084, at: 100, samples: 5, maxPct: 98, aggroCount: 1, unit: 'private'}
  const live = projectLive({currentCharacter: 'fixture', characters: {fixture: {sections: {
    threat: {source: 'general.log', eventTime: 100, data: summary},
  }}}})
  const encounters = [60, 101, 200].map(eventTime => ({id: 1084, eventTime, duration: 10, damage: 10, petDamage: 0, abilities: []}))
  const result = companionQuery(null, live, 'my_combat', {}, 201, {encounters})
  assert.deepEqual(result.encounters.map(row => row.threat), [null, {maxPct: 98, aggroCount: 1, samples: 5}, null])
  assert.doesNotMatch(JSON.stringify(live), /private/)
})

// A helper restarts on a character switch and owes Cloud a full capture, so it repeats a refused one on every
// new log line. From 0.4.36 it applies a live_interval wait to /live alone. The Worker's waits are in check-cloud.mjs.
for (const tag of ['v0.4.36', 'v0.4.38', 'v0.4.44', 'v0.4.45', 'v0.4.47', 'current']) {
  test(tag + ' spaces refused live captures without pausing saves', () => {
    const {before, conflict, paced, switched, cnPaused} = JSON.parse(
      execFileSync('python3', ['tests/helper_refusal.py', tag], {encoding: 'utf8'}))
    assert.ok(before.pausedSeconds > 800, 'the market retry pauses every endpoint')
    assert.ok(conflict.puts > 500 && conflict.pausedSeconds > 500, 'permanent refusals exhaust the burst allowance')
    assert.ok(paced.puts <= 31 && paced.afterBurst <= 10, 'at most one capture per wait')
    assert.equal(paced.pausedSeconds, 0)
    assert.ok(switched.accepted >= 180 && switched.accepted <= 195, 'the new character is accepted within one wait')
    assert.equal(switched.pausedSeconds, 0)
    // One refusal of CN_SYNC_PAUSED stops every upload until its Retry-After passes.
    assert.ok(cnPaused.puts <= 2 && cnPaused.pausedSeconds > 890, JSON.stringify(cnPaused))
  })
}
