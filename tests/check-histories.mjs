// The addon's own small histories: boss health at a wipe, the time ledger and loot by creature. Synthetic data only.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {pythonWithInput} from './python-input.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {certainHistory, mergeHistories} from '../server/history-schema.mjs'
import {withoutUncertain} from '../server/namesakes.mjs'

const now = 1796400000
const id = 'fixture-owner'
const stamp = t => new Date(t * 1000).toISOString()
const carrierKey = kind => ('!FLK2:' + kind).padEnd(121, '_')
function live(histories = {}, {version = '0.4.67', player = {}, at = now - 60, extra = {}} = {}) {
  const meta = {eventTime: at, lineTime: at, observedAt: at, source: 'general.log'}
  const recipes = Object.fromEntries(Object.entries(histories).map(([kind, body]) => {
    const parts = JSON.stringify(body && {file: 7, ...body}).match(/.{1,500}/gs), profession = carrierKey(kind)
    return [profession, {...meta, data: {profession, count: parts.length, recipes: parts.map(name => ({name}))}}]
  }))
  return projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: {player: {...meta, data: {name: 'Oak', level: 60, ...player}}}, client: {...meta, data: {version}}, recipes, ...extra}}})
}
const db = {names: {bosses: {}, instances: {}}, quests: {}, npcs: {11502: {n: 'Fixture Lord', zn: '样例领主'}}, items: {}}
const ask = (tool, args, state, more = {}) => callTool(resolveTool(tool, args), args, {...assembleState(null, state), db, ...more}, now).structuredContent
const stored = (kind, body) => live({[kind]: body}).characters[id].sections[kind]?.data
const harness = (...args) => execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', ...args], {encoding: 'utf8', timeout: 30_000})

test('ledger edges: gathering, fast looting, empty purses and level-ups', () => { harness('ledger-edges') })
test('bag and bank slots: settled, spaced out, never in combat, last at logout, again after /flk sync', () => { harness('bag-layout') })
test('the addon records boss health at each wipe', () => { harness('boss-health') })

const fight = (at, success, more = {}) => ({id: 700, key: '700:9:' + at, encounter: 'Fixture Boss', instance: 'Fixture Raid', instanceID: 409, difficulty: 9, start: at - 100,
  eventTime: at, duration: 100, damage: 1000, petDamage: 0, deaths: 0, abilities: [], success, ...more})
const wipes = [now - 900, now - 600, now - 300]
const health = {since: now - 5000, rows: `${wipes[0]},700,9,11502,43.3;${wipes[1]},700,9,11502,12.5;${wipes[2]},700,9,11502,30`}
const fights = {combat: {id, encounters: [fight(wipes[0] + 1.4, false), fight(wipes[1] - 0.6, false), fight(wipes[2], false), fight(now - 100, true)]}}

test('each wipe shows the boss health and the tally shows the best attempt', () => {
  const out = ask('combat', {view: 'encounters', lang: 'en'}, live({bossHealth: health}), fights)
  assert.deepEqual(out.encounters.map(row => row.bossHealthAtWipe?.[0].remainingPct ?? null), [null, 30, 12.5, 43.3])
  const {bestWipe} = out.measuredFights.bosses[0]
  assert.deepEqual([bestWipe.at, bestWipe.bosses, bestWipe.comparedWipes], [stamp(wipes[1]), [{creature: 11502, name: 'Fixture Lord', remainingPct: 12.5}], 3])
  assert.equal(out.bossHealth.since, stamp(now - 5000))
  assert.equal(ask('combat', {view: 'encounters', lang: 'zh'}, live({bossHealth: health}), fights).measuredFights.bosses[0].bestWipe.bosses[0].name, '样例领主')
})

test('attempts with other bosses engaged are not compared', () => {
  const rows = `${wipes[0]},700,9,11502,5;${wipes[1]},700,9,11502,60,11503,40;${wipes[2]},700,9,11502,80,11503,0`
  const {bestWipe} = ask('combat', {view: 'encounters', lang: 'en'}, live({bossHealth: {...health, rows}}), fights).measuredFights.bosses[0]
  assert.deepEqual([bestWipe.at, bestWipe.comparedWipes, bestWipe.otherWipes], [stamp(wipes[2]), 2, 1])
})

test('values that could be fractions are not shown as percentages', () => {
  const rows = `${wipes[0]},700,9,11502,0.4;${wipes[1]},700,9,11502,1`
  const out = ask('combat', {view: 'encounters', lang: 'en'}, live({bossHealth: {...health, rows}}), fights)
  assert.ok(out.encounters.every(row => !row.bossHealthAtWipe) && !out.measuredFights.bosses[0].bestWipe)
})

test('without a record the answer names the addon version, never zero', () => {
  const old = ask('combat', {view: 'encounters'}, live({}, {version: '0.4.65'}), fights)
  assert.match(old.bossHealth.needs, /0\.4\.67/)
  assert.doesNotMatch(JSON.stringify(old), /remainingPct/)
  const fresh = ask('combat', {view: 'encounters'}, live(), fights).bossHealth
  assert.doesNotMatch(fresh.needs, /update/)
  assert.ok(old.bossHealth.why && fresh.why)
})

test('malformed boss health never passes, in full or in part', () => {
  assert.equal(stored('bossHealth', health).rows.length, 3)
  for (const rows of ['', `${wipes[0]},700,9`, `${wipes[0]},700,9,11502`, `${wipes[0]},700,9,11502,101`, `${wipes[0]},700,9,11502,-1`,
    `${wipes[0]},700,9,11502,x`, `5,700,9,11502,5`, health.rows + ';', 5, null]) assert.equal(stored('bossHealth', {...health, rows}), undefined, rows)
  assert.equal(stored('bossHealth', {rows: health.rows}), undefined)
  // The stored form passes again unchanged.
  const doc = live({bossHealth: health})
  assert.deepEqual(projectLive(doc).characters[id].sections.bossHealth, doc.characters[id].sections.bossHealth)
})

test('after a client crash the pulls that already arrived stay', () => {
  const before = live({bossHealth: health}).characters[id]
  const after = live({bossHealth: {since: now - 5000, rows: `${wipes[0]},700,9,11502,43.3;${now - 50},700,9,11502,9`}}).characters[id]
  mergeHistories(after, before, now)
  assert.deepEqual(after.sections.bossHealth.data.rows.map(row => row.at), [...wipes, now - 50])
  // A helper that restarted has no record yet. The next capture must not erase the history.
  const empty = live().characters[id]
  mergeHistories(empty, before, now)
  assert.deepEqual(empty.sections.bossHealth, before.sections.bossHealth)
})

test('the addon records time, experience and gold without inventing any', () => { harness('time-ledger') })

const HOUR = 3600
const firstHour = Math.floor(now / HOUR) - 30
const ledger = {since: firstHour * HOUR + 60, first: firstHour,
  // hour, place, level, active, afk, xp, rested, quest, gold
  rows: ['0,1,20,3600,0,4000,0,1000,5000', '1,1,20,1800,1800,2000,1000,0,0', '2,2,20,3600,0,0,0,0,-300', '24,3,21,3600,0,9000,,0,10000', '25,2,21,600,,,,,'].join(';'),
  places: 'm1434 Fixture Vale;m1453 Fixture City;i409 样例副本',
  quests: '501,120,200,150;502,90000,300,0', levels: '21,86000,7200', gold: '0,150,205,700,-200,1000,-30,-45,1280,15;1,0,0,0,0,0,0,0,10000,1'}
const player = {level: 21, xp: 3000, xpMax: 25200}
const progress = (body = ledger, options = {player}, args = {}) => {
  const out = ask('character', {view: 'detail', section: 'progress', lang: 'en', ...args}, live(body ? {timeLedger: body} : {}, options))
  return out.progress
}

test('progress shows the pace, the time to the next level and since when it covers', () => {
  const out = progress()
  assert.equal(out.since, stamp(ledger.since))
  assert.deepEqual([out.recorded.activeHours, out.recorded.afkHours], [3.7, 0.5])
  // Hours: 1 + 0.5 + 1 + 1 of readable experience. The 10 minutes without a reading are not slow levelling.
  assert.deepEqual([out.pace.activeHours, out.pace.xpGained, out.pace.xpPerActiveHour, out.pace.xpPerHourWhileGaining], [3.5, 15000, 4286, 6000])
  assert.deepEqual([out.pace.fromQuests, out.pace.restedBonus], [1000, null])
  assert.deepEqual(out.nextLevel, {level: 22, xpNeeded: 22200, activeHours: [3.7, 5.2]})
  // The table's level 21 matches this character's own requirement, so the rest of the curve can be used.
  assert.equal(out.level60.xpNeeded, 3894300 - 3000)
  assert.ok(out.level60.activeHours[0] < out.level60.activeHours[1])
  assert.equal(out.levelUps[0].level, 21)
  assert.equal(out.levelUps[0].hoursOnline, 2)
  assert.deepEqual(out.places.map(row => [row.place, row.xpPerActiveHour]), [['样例副本', 9000], ['Fixture Vale', 4000], ['Fixture City', 0]])
})

test('a different experience curve gives no time to 60', () => {
  const out = progress(ledger, {player: {...player, xpMax: 25000}})
  assert.equal(out.level60.status, 'unknown')
  assert.ok(out.nextLevel.activeHours)
})

test('at level 60 there is no pace, and too little play gives no estimate', () => {
  const capped = progress({...ledger, rows: '0,1,60,3600,0,,,,77'}, {player: {level: 60, xp: 0, xpMax: 0}})
  assert.ok(!capped.pace && !capped.nextLevel && !capped.level60)
  assert.equal(capped.recorded.activeHours, 1)
  const short = progress({...ledger, rows: '0,1,21,900,0,300,0,0,77'})
  assert.equal(short.nextLevel.status, 'unknown')
  assert.match(short.nextLevel.why, /30 minutes/)
})

test('gold sources and their rest are in progress and in income', () => {
  const {gold} = progress()
  assert.deepEqual(gold.bySource, {quests: 150, lootedCoins: 205, vendorSales: 700, vendorCosts: -200, mailReceived: 1000, mailSent: -30, auctionHouse: -45, other: 9500})
  assert.equal(gold.net, 11280)
  const quests = progress({...ledger, gold: '0,150,0,0,0,0,0,0,150,1'}).gold
  assert.deepEqual(quests.bySource, {quests: 150}, 'a source without a recorded change is not listed as 0')
  const income = ask('economy', {view: 'income', lang: 'en'}, live({timeLedger: ledger}, {player}))
  assert.deepEqual(income.recordedGold.bySource, gold.bySource)
})

test('the summary carries the pace, and an older addon gets the version it needs', () => {
  const experience = state => ask('character', {view: 'overview', lang: 'en'}, state).characters[0].experience
  assert.deepEqual(experience(live({timeLedger: ledger}, {player})).pace.nextLevelActiveHours, [3.7, 5.2])
  assert.equal(experience(live({}, {player})).pace, undefined)
  const old = progress(null, {player, version: '0.4.66'})
  assert.equal(old.status, 'unknown')
  assert.match(old.needs, /0\.4\.67/)
  assert.doesNotMatch(JSON.stringify(old), /:0[,}]/)
})

test('malformed time ledgers never pass, and stored ones pass again unchanged', () => {
  const doc = live({timeLedger: ledger}), section = doc.characters[id].sections.timeLedger
  assert.equal(section.data.rows.length, 5)
  assert.deepEqual(section.data.rows[4], [firstHour + 25, 'm1453', 21, 600, null, null, null, null, null, 7])
  assert.deepEqual(projectLive(doc).characters[id].sections.timeLedger, section)
  for (const bad of [{rows: ''}, {rows: '0,1,20,x,0,0,0,0,0'}, {rows: '0,9,20,1,0,0,0,0,0'}, {rows: '0,1,20,-5,0,0,0,0,0'}, {rows: '0,1,20,1,0,0,0,0'},
    {first: 5}, {since: null}, {places: 'x1 Vale'}, {quests: '1,2'}, {gold: '0,1'}, {levels: ',,'}]) {
    assert.equal(stored('timeLedger', {...ledger, ...bad}), undefined, JSON.stringify(bad))
  }
})

test('the server keeps hours that the addon had to drop or lost in a crash', () => {
  const before = live({timeLedger: ledger}).characters[id]
  const after = live({timeLedger: {...ledger, since: ledger.since + 50, first: firstHour + 24, rows: '0,1,21,1200,0,2000,0,0,1;4,1,21,60,0,5,0,0,1',
    places: 'i409 样例副本', quests: '503,100,5,5', levels: undefined, gold: undefined}}).characters[id]
  mergeHistories(after, before, now)
  const {data} = after.sections.timeLedger
  // The older save of hour 24 has fewer seconds, so the longer one stays.
  assert.deepEqual(data.rows.map(row => [row[0] - firstHour, row[3]]), [[0, 3600], [1, 1800], [2, 3600], [24, 3600], [25, 600], [28, 60]])
  assert.equal(data.since, ledger.since)
  assert.deepEqual([data.quests.length, data.levels.length, data.gold.length], [3, 1, 2])
  assert.deepEqual(projectLive({...live(), characters: {[id]: after}}).characters[id].sections.timeLedger.data, data)
})

test('the addon counts loot by creature and leaves unclear windows out', () => { harness('loot-ledger') })

const today = Math.floor(now / 86400)
const vendors = {since: now - 5000, skipped: 0, rows: [[700, now - 900, 0, 1, 0, 0, -1, -1, 'Fixture Trader', '', '159,,25', '']]}
const lootLedger = {since: now - 5 * 86400, skipped: 2,
  rows: `11502,4,${today - 1},40,10,0,2589,12,30,17204,1,1;300,1,${today - 4},250,0,1,2589,100,180;400,9,${today},3,0,0`, names: '300 Fixture Wolf;400 样例狼'}
const items = {2589: {n: 'Fixture Cloth', zn: '样例布'}, 17204: {n: 'Fixture Eye', zn: '样例之眼'}}
const lootAsk = (section, options = {}, body = lootLedger, lang = 'en') => ask('character', {view: 'detail', section, lang},
  live(body ? {lootLedger: body} : {}, options), {db: {...db, items}}).loot

test('loot answers count looted corpses, never kills, and give no luck without a cited rate', () => {
  const all = lootAsk('loot')
  assert.deepEqual([all.since, all.windowsLeftOut, all.creaturesRecorded], [stamp(lootLedger.since), 2, 3])
  assert.deepEqual(all.creatures.map(row => [row.name, row.corpsesLootedByYou]), [['Fixture Wolf', 250], ['Fixture Lord', 40], ['样例狼', 3]])
  const lord = lootAsk('loot.fixture lord').creatures
  assert.deepEqual(lord, [{id: 11502, name: 'Fixture Lord', since: stamp((today - 1) * 86400), corpsesLootedByYou: 40, inGroup: 10,
    items: [{id: 2589, name: 'Fixture Cloth', corpsesWithIt: 12, count: 30, percentOfCorpses: 30}, {id: 17204, name: 'Fixture Eye', corpsesWithIt: 1, count: 1, percentOfCorpses: 2.5}]}])
  assert.match(lootAsk('loot').luck, /cited/)
  assert.doesNotMatch(JSON.stringify(all), /kills?"/)
})

test('loot can be asked by item, in both languages, and says when a list is not complete', () => {
  const cloth = lootAsk('loot.样例布', {}, lootLedger, 'zh')
  assert.deepEqual(cloth.items.map(row => [row.name, row.creature.id, row.corpsesWithIt, row.corpsesLootedByYou]), [['样例布', 300, 100, 250], ['样例布', 11502, 12, 40]])
  assert.equal(lootAsk('loot.300').creatures[0].incomplete, true)
  assert.equal(lootAsk('loot.unheard of').status, 'not_found')
  assert.match(lootAsk('loot.unheard of').note, /not zero|unknown/)
  const old = lootAsk('loot', {version: '0.4.65'}, null)
  assert.deepEqual([old.status, /0\.4\.67/.test(old.needs)], ['unknown', true])
})

test('malformed loot never passes, and merged counts never shrink', () => {
  const doc = live({lootLedger}), before = doc.characters[id]
  assert.equal(before.sections.lootLedger.data.rows.length, 3)
  assert.deepEqual(projectLive(doc).characters[id].sections.lootLedger, before.sections.lootLedger)
  for (const rows of ['0,1,1,1,0,0', `5,1,${today},0,0,0`, `5,1,${today},1,2,0`, `5,1,${today},1,0,0,7`, `5,1,${today},1,0,0,7,2,2`, `5,1,${today},1,0,0,7,1,x`, `5,1,${today},1,0,0,7,2,1`, `5,1,${today},1,0,,7,1,1`]) {
    assert.equal(stored('lootLedger', {...lootLedger, rows}), undefined, rows)
  }
  // Only windows that could not be read is still an answer.
  assert.equal(stored('lootLedger', {since: now - 50, skipped: 1, rows: ''}).files[0][3], 1)
  const after = live({lootLedger: {since: now - 50, skipped: 1, rows: `300,1,${today},9,0,0,2589,1,1;500,10,${today},1,0,0`}}).characters[id]
  mergeHistories(after, before, now)
  const {data} = after.sections.lootLedger
  assert.deepEqual(data.rows.map(row => [row[0], row[3][1]]), [[300, 250], [500, 1], [11502, 40], [400, 3]])
  assert.deepEqual([data.since, data.files[0][3], data.names[300]], [lootLedger.since, 2, 'Fixture Wolf'])
})

// Uploads in the order they arrive, each merged with what the server already had.
const arrive = (...uploads) => uploads.reduce((previous, [kind, body, at = now - 60]) => {
  const row = live({[kind]: body}, {at}).characters[id]
  mergeHistories(row, previous, now)
  return row
}, undefined)
const wolves = (corpses, {file = 7, start = 1, since = now - 5 * 86400, skipped = 0} = {}) =>
  ['lootLedger', {file, since, skipped, rows: `300,${start},${today - 1},${corpses},0,0,2589,${corpses},${corpses * 2}`, names: '300 Fixture Wolf'}]
const lootOf = row => {
  const state = live()
  state.characters[id] = {...state.characters[id], sections: {...state.characters[id].sections, ...row.sections}}
  return ask('character', {view: 'detail', section: 'loot', lang: 'en'}, projectLive(state), {db: {...db, items}}).loot
}
const wolfCount = row => lootOf(row).creatures[0].corpsesLootedByYou

test('a counter that starts again is added to the closed one, once', () => {
  for (const next of [{start: 90}, {file: 8}]) {
    const uploads = [wolves(20), wolves(40)]
    for (const [corpses, all] of [[1, 41], [20, 60], [40, 80], [55, 95]]) {
      uploads.push(wolves(corpses, next))
      assert.equal(wolfCount(arrive(...uploads)), all, JSON.stringify([next, corpses]))
    }
    // Late and repeated uploads of the closed counter, and of the present one, change nothing.
    uploads.push(wolves(40), wolves(20), wolves(40, next), wolves(40))
    const row = arrive(...uploads)
    assert.equal(wolfCount(row), 95)
    assert.deepEqual(lootOf(row).creatures[0].items[0], {id: 2589, name: 'Fixture Cloth', corpsesWithIt: 95, count: 190, percentOfCorpses: 100})
    // The whole record again, as when a helper restarts.
    const again = structuredClone(row)
    mergeHistories(again, row, now)
    assert.deepEqual(again.sections.lootLedger, row.sections.lootLedger)
  }
  assert.equal(wolfCount(arrive(wolves(40), wolves(3, {start: 90}), wolves(5, {start: 200}), wolves(3, {start: 90}))), 48)
  // Windows left out add up across files as well.
  assert.equal(lootOf(arrive(wolves(4, {skipped: 3}), wolves(1, {file: 8, skipped: 2}), wolves(4, {skipped: 3}))).windowsLeftOut, 5)
})

test('two computers in one hour and day add up, and one computer never counts twice', () => {
  const hour = (file, seconds, xp, gold, changes) => ['timeLedger', {file, since: now - 9000, first: Math.floor(now / HOUR) - 2, rows: `0,1,20,${seconds},0,${xp},0,0,${gold}`,
    places: 'm1434 Fixture Vale', gold: `0,${gold < 0 ? 0 : gold},0,0,0,0,0,0,${gold},${changes}`}]
  const read = (...uploads) => {
    const {data} = arrive(...uploads).sections.timeLedger, sum = (rows, i) => rows.reduce((all, row) => all + row[i], 0)
    return [sum(data.rows, 3), sum(data.rows, 5), sum(data.rows, 8), sum(data.gold, 8)]
  }
  const [a, b] = [hour(7, 1200, 1000, 5000, 3), hour(8, 900, 400, 3000, 2)]
  assert.deepEqual(read(a, b), [2100, 1400, 8000, 8000])
  assert.deepEqual(read(a, b, a, b, a), [2100, 1400, 8000, 8000])
  // Spending makes the net change smaller. It is still the later version, also when the older one arrives again.
  const spent = hour(7, 1300, 1000, 100, 4)
  assert.deepEqual(read(a, spent), [1300, 1000, 100, 100])
  assert.deepEqual(read(a, spent, a), [1300, 1000, 100, 100])
})

test('the number of files and rows stays bounded', () => {
  const uploads = Array.from({length: 40}, (_, i) => wolves(1, {file: 100 + i})).map(([kind, body], i) => [kind, body, now - 1000 + i])
  const row = arrive(...uploads)
  assert.equal(row.sections.lootLedger.data.files.length, 16)
  assert.equal(wolfCount(row), 16)
  // A file that was dropped and arrives again cannot count twice.
  assert.ok(wolfCount(arrive(...uploads, uploads[0], uploads[0])) <= 16)
  let heavy
  for (let n = 0; n < 70; n++) {
    const rows = Array.from({length: 6}, (_, i) => [1000 + n * 6 + i, 1 + n * 6 + i, today, 300, 0, 0, ...Array.from({length: 60}, (_, j) => [2000 + j * 7 + i, 30, 45]).flat()].join())
    const next = live({lootLedger: {since: now - 50, skipped: 0, rows: rows.join(';')}}).characters[id]
    mergeHistories(next, heavy, now)
    heavy = next
  }
  assert.equal(heavy.sections.lootLedger.data.rows.length, 300)
  assert.ok(JSON.stringify(heavy.sections.lootLedger).length < 300_000)
})

test('a header without data is a missing history and never refuses an upload', () => {
  for (const [kind, body] of [['bossHealth', health], ['timeLedger', ledger], ['lootLedger', lootLedger], ['vendors', vendors]]) {
    const good = () => live({[kind]: body}).characters[id]
    for (const empty of [{eventTime: now - 20}, {eventTime: now - 20, data: null}, {eventTime: now - 20, data: {rows: 5}}]) {
      const next = good()
      next.sections[kind] = {...empty}
      mergeHistories(next, good(), now)
      assert.ok(next.sections[kind].data.rows.length, kind)
      const kept = good()
      mergeHistories(kept, {sections: {[kind]: empty}}, now)
      assert.ok(kept.sections[kind].data.rows.length, kind)
      const alone = good()
      alone.sections[kind] = {...empty}
      mergeHistories(alone, undefined, now)
      assert.equal(alone.sections[kind], undefined, kind)
    }
    // Something unforeseen inside one history leaves the others and the upload alone.
    const next = good(), broken = {sections: {get [kind]() { throw Error('unforeseen') }}}
    mergeHistories(next, broken, now)
    assert.ok(next.sections[kind].data.rows.length)
  }
  // The readers see the header too, when no merge came first.
  const state = live({}, {player})
  for (const kind of ['bossHealth', 'timeLedger', 'lootLedger', 'vendors']) state.characters[id].sections[kind] = {eventTime: now - 20, source: 'general.log'}
  const row = {characters: {[id]: state.characters[id]}}
  for (const [tool, args] of [['combat', {view: 'encounters'}], ['combat', {view: 'group'}], ['character', {view: 'detail', section: 'progress'}], ['character', {view: 'detail', section: 'loot'}],
    ['character', {view: 'detail', section: 'vendors'}], ['character', {view: 'detail', section: 'currencies'}],
    ['character', {view: 'overview'}], ['economy', {view: 'income'}], ['activity', {view: 'farm'}]]) {
    const result = callTool(resolveTool(tool, args), args, {...assembleState(null, state), db, ...fights}, now)
    assert.ok(!result.isError && row, tool + JSON.stringify(args) + JSON.stringify(result.content))
  }
})

test('a client without loot sources is told apart from a first corpse', () => {
  const carrier = carrierKey('lootLedger'), meta = {eventTime: now - 30, lineTime: now - 30, observedAt: now - 30, source: 'general.log'}
  const missing = {[carrier]: {...meta, data: {profession: carrier, count: 1, recipes: [{name: 'false'}]}}}
  const state = live({}, {extra: {recipes: missing}})
  const out = lootAskState(state)
  assert.equal(out.status, 'unknown')
  assert.match(out.why, /does not tell which corpse/)
  assert.equal(out.needs, undefined)
  // What was recorded before stays, with the reason why it no longer grows.
  const row = state.characters[id]
  mergeHistories(row, live({lootLedger}).characters[id], now)
  assert.match(lootAskState(state).recordingStopped, /does not tell which corpse/)
  assert.equal(lootAskState(state).creatures.length, 3)
})
const lootAskState = state => ask('character', {view: 'detail', section: 'loot', lang: 'en'}, state, {db: {...db, items}}).loot

test('shortened loot lists say how much is missing', () => {
  const rows = Array.from({length: 40}, (_, i) => `${500 + i},${i + 1},${today},${i + 1},0,0,2589,1,1`).join(';')
  const names = Array.from({length: 40}, (_, i) => `${500 + i} Fixture Wolf ${i}`).join(';'), body = {since: now - 50, skipped: 0, rows, names}
  const all = lootAsk('loot', {}, body), wolf = lootAsk('loot.fixture wolf', {}, body), cloth = lootAsk('loot.2589', {}, body)
  assert.deepEqual([all.creatures.length, all.moreCreatures], [15, 25])
  assert.deepEqual([wolf.creatures.length, wolf.moreCreatures], [5, 35])
  assert.deepEqual([cloth.items.length, cloth.moreSources], [25, 15])
  assert.equal(lootAsk('loot').moreCreatures, undefined)
})

test('a merged history gives up the file of an unproven login, and only that one', () => {
  const uncertain = at => at >= now - 500 && at < now - 400
  for (const [kind, one, two] of [['lootLedger', wolves(40)[1], wolves(9, {file: 8, since: now - 900})[1]],
    ['timeLedger', ledger, {...ledger, file: 8}], ['bossHealth', health, {...health, file: 8, rows: `${now - 450},700,9,11502,50`}],
    ['vendors', vendors, {...vendors, file: 8, rows: [[701, ...vendors.rows[0].slice(1)]]}]]) {
    const mine = {file: 7, ...one}
    // Unproven in the middle: the newest capture is proven, so the section's own time looks fine.
    const middle = withoutUncertain(arrive([kind, mine, now - 600], [kind, two, now - 450], [kind, mine, now - 100]), uncertain).sections[kind]
    assert.deepEqual(middle.data.files.map(row => row[0]), [7], kind)
    assert.doesNotMatch(JSON.stringify(middle.data), /[,:]8[\],}]/, kind)
    // Unproven last: the older file stays, with its own time.
    const last = withoutUncertain(arrive([kind, mine, now - 600], [kind, two, now - 450]), uncertain).sections[kind]
    assert.deepEqual([last.eventTime, last.data.files.map(row => row[0])], [now - 600, [7]], kind)
    assert.equal(withoutUncertain(arrive([kind, two, now - 450]), uncertain).sections[kind], undefined, kind)
    assert.equal(certainHistory(kind, {eventTime: now - 100}, uncertain), undefined)
  }
})

test('an hour and a day played again after a crash keep one version, never both and never none', () => {
  // The same file number: first what arrived before the crash, then the older save growing again.
  const upload = (seconds, xp, gold, changes, more = {}) => ['timeLedger', {since: now - 9000, first: Math.floor(now / HOUR) - 2, rows: `0,1,20,${seconds},0,${xp},0,0,${gold}`,
    places: 'm1434 Fixture Vale', gold: `0,${gold},0,0,0,0,0,0,${gold},${changes}`, ...more}]
  const read = (...uploads) => {
    const {rows, gold, levels, quests} = arrive(...uploads).sections.timeLedger.data
    return [rows.length, rows[0][3], rows[0][5], gold.length, gold[0][8], levels.length, quests.length]
  }
  const before = upload(1800, 900, 500, 9, {quests: '501,100,200,150;502,900,60,0', levels: '21,1000,7200'})
  assert.deepEqual(read(before, upload(300, 100, 50, 2)), [1, 1800, 900, 1, 500, 1, 2])
  assert.deepEqual(read(before, upload(300, 100, 50, 2), upload(2400, 1000, 600, 12, {quests: '503,2000,5,5'}), before), [1, 2400, 1000, 1, 600, 1, 3])
  const out = progress({...ledger})
  assert.match(out.notes.join(' '), /after a client crash.*not their sum/i)
  assert.match(lootAsk('loot').note, /after a client crash.*not their sum/i)
})

test('a creature first looted after the last save keeps both counts over a crash', () => {
  assert.equal(wolfCount(arrive(wolves(10, {start: 1796400000}), wolves(5, {start: 1796400060}), wolves(60, {start: 1796400060}), wolves(10, {start: 1796400000}))), 70)
})

test('a section that the addon sends once survives an upload without it', () => {
  for (const kind of ['ownfights', 'mobfights', 'statistics']) {
    const prior = {eventTime: 5, data: {v: 1, fights: []}}, next = {sections: {}}
    mergeHistories(next, {sections: {[kind]: prior}})
    assert.deepEqual(next.sections[kind], prior)
    const newer = {sections: {[kind]: {eventTime: 9, data: {v: 1, fights: []}}}}
    mergeHistories(newer, {sections: {[kind]: prior}})
    assert.equal(newer.sections[kind].eventTime, 9)
    const gone = {sections: {}, unavailable: {[kind]: {eventTime: 9}}}
    mergeHistories(gone, {sections: {[kind]: prior}})
    assert.equal(gone.sections[kind], undefined, 'a newer failure is not hidden')
  }
})
