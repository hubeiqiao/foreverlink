// Synthetic owner records through the same resolver, provenance and byte budget as MCP.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {assertTraceable, expandResult} from './provenance.mjs'

const hour = 3600, day = 24 * hour, week = 7 * day
const reset = Date.parse('2026-12-22T15:00Z') / 1000, now = reset + 2 * day + 1800
const iso = t => new Date(t * 1000).toISOString()
const id = 'owner', place = 'Deadmines', raid = "Onyxia's Lair"
const visit = (enter, seconds = 1800, instance = place) => ({instance, enter, leave: enter + seconds})
const event = (eventTime, kind, data = {}) => ({eventTime, kind, data, key: kind + eventTime, source: 'general.log'})
const kill = (t, boss = 1, options = {}) => event(t, 'encounter',
  {id: boss, name: 'Guard ' + boss, instance: place, difficulty: 1, size: 5, phase: 'end', success: true, ...options})
const section = (data, eventTime = now) => ({data, eventTime, source: 'general.log'})
const row = (t, xp = 700) => [Math.floor(t / hour), 'm1', 14, 900, 0, xp, 0, 0, 0, 7]
const ledger = (rows, more = {}) => section({since: reset - 2 * week, files: [[7, reset - 2 * week, now]], places: {m1: 'Vale'},
  rows, levels: [], quests: [], gold: [], ...more})
function read({entries = [], events = [], sections = {}, farm = [], combat = [], owner = id, region = 'US', lang = 'en',
  money = [], args = {}, growth, level = 60, at = now} = {}, route = 'dungeon') {
  const snapshot = {region, characters: [{id, level, job: 'HUNTER', copper: 500, context: {
    saved_at: {runs: iso(at), ledger: iso(at)}, runs: {entries}, ledger: {entries: money}}}]}
  const live = {currentCharacter: id, updatedAt: at, characters: {[id]: {events, sections: {player: section({level}, at), ...sections}}}}
  const input = assembleState(snapshot, live, null, {combat: {id: owner, encounters: combat}, farm: {id: owner, events: farm}, growth})
  const tool = route === 'growth' ? 'character' : route === 'overview' ? 'character_card' : 'activity'
  const request = {lang, ...route === 'growth' ? {view: 'detail', section: 'growth'} : {view: route}, ...args}
  const result = callTool(resolveTool(tool, request), request, input, at)
  assert.ok(Buffer.byteLength(JSON.stringify(result)) + 832 <= 48 * 1024)
  const field = route === 'growth' ? 'weeklyRecap' : 'runRecap'
  if (route !== 'overview') {
    assert.ok(result.structuredContent[field]?.headline, field)
    assert.ok(Buffer.byteLength(JSON.stringify(result.structuredContent[field])) < 3072)
    assert.deepEqual(JSON.parse(result.content[0].text)[field], result.structuredContent[field])
    assertTraceable(result.structuredContent, field)
  }
  return expandResult(result).structuredContent
}
const run = f => read(f).runRecap, weekly = f => read(f, 'growth').weeklyRecap
const a = reset + 100, b = reset + day, c = now - 3000
const pair = {entries: [visit(b, 2160), visit(a, 2400)], events: [kill(a + 500), kill(b + 500)]}
test('same route, newest comparable visit, signed duration and observed deaths, never a clear by exit', () => {
  const r = run({entries: [...pair.entries, visit(a + 5000)], events: [...pair.events, kill(a + 6000, 3),
    event(a + 30, 'death'), event(a + 300, 'death'), event(b + 30, 'death'), event(b + 2160, 'death'),
    event(b + 20, 'moneyLoot', {copper: 123}), event(b + 50, 'loot', {instance: place, id: 4, count: 3}),
    event(b + 60, 'loot', {instance: place, id: 4, count: 8, origin: 'crafted'})]})
  assert.equal(r.latest.seconds, 2160)
  assert.equal(r.latest.finish, 'unknown')
  assert.equal(r.latest.lootedCopper, 123)
  assert.equal(r.latest.lootUnits, 3)
  assert.equal(r.comparison.previousEntered, iso(a))
  assert.equal(r.comparison.secondsChange, -240)
  assert.equal(r.comparison.recordedDeathsChange, -1)
  assert.match(r.coverage, /entry.*exit.*pull/i)
  assert.ok(r.next && r.latest.src && r.latest.as_of)
})
for (const [why, first, second] of [
  ['instance', {}, {instance: 'Scholomance'}], ['difficulty', {}, {difficulty: 2}], ['size', {}, {size: 10}],
  ['unknown mode', {size: 0, difficulty: 0}, {size: 0, difficulty: 0}],
]) test('no comparison across ' + why, () => {
  const r = run({entries: [visit(a), visit(b, 1800, second.instance)], events: [kill(a + 30, 1, first), kill(b + 30, 1, second)]})
  assert.equal(r.comparison, undefined)
  assert.match(r.reason, /compar/i)
})
test('same bosses in another order, a missing kill, a failed last pull or repeated kills inside one window', () => {
  for (const extra of [[kill(b + 50, 2), kill(b + 100)], [kill(b + 50)], [kill(b + 50), kill(b + 100, 2), kill(b + 200, 3, {success: false})],
    [kill(b + 50), kill(b + 100, 2), kill(b + 200)]]) {
    assert.equal(run({entries: pair.entries, events: [kill(a + 50), kill(a + 100, 2), ...extra]}).comparison, undefined)
  }
})
test('one dungeon a week, across midnight or reset, stays whole and compares across weeks', () => {
  const start = reset - 600
  const f = {entries: [visit(start), visit(start - week)], events: [kill(start + 900), kill(start - week + 900)]}
  assert.equal(run(f).comparison.secondsChange, 0)
  assert.equal(weekly(f).bosses.kills, 1)
  assert.equal(weekly(f).visits, undefined)
  const midnight = reset + 9 * hour - 600
  const r = run({entries: [visit(midnight)], events: [kill(midnight + 800)]})
  assert.equal(r.latest.seconds, 1800)
  assert.equal(r.comparison, undefined)
})
test('quick corpse return or disconnect is ambiguous, repeated route after exit supports back-to-back resets', () => {
  const entries = [visit(a), visit(a + 1810)]
  const r = run({entries, events: [kill(a + 20), event(a + 1700, 'death'), kill(a + 1900, 2)]})
  assert.equal(r.comparison, undefined)
  assert.match(r.reason, /re-entry/i)
  const back = run({entries, events: [kill(a + 20), kill(a + 1900)]})
  assert.equal(back.comparison.secondsChange, 0)
  assert.equal(back.latest.kills, 1)
})
test('reload, late upload and game restart do not split one visit or multiply the same boss', () => {
  const e = kill(b + 50)
  const r = run({entries: [visit(b), visit(b)], events: [e, {...e, observedAt: now}, {...e, kind: 'bosskill', key: 'other'},
    {...kill(b + 900, 2), key: 'ffff:5'}], combat: [{id: 1, eventTime: b + 50.4, start: b + 10, difficulty: 1, instance: place, success: true, encounter: 'Guard 1'}]})
  assert.equal(r.latest.kills, 2)
  assert.equal(r.comparison, undefined)
})
test('overlaps, missing exits, clocks, stale visits and narrow requests cannot borrow facts', () => {
  for (const entries of [[visit(b), visit(b + 100)], [{enter: b, instance: place}], [visit(b, -10)], [visit(b, 3 * day)]]) {
    const r = run({entries, events: [kill(b + 200), event(b + 220, 'death')], sections: {timeLedger: ledger([row(b)])}})
    assert.equal(r.comparison, undefined)
    assert.equal(r.latest?.ownDeaths, undefined)
    assert.equal(r.latest?.xp, undefined)
    assert.equal(r.latest?.seconds, undefined)
  }
  assert.equal(run({...pair, args: {sinceMinutes: 1}}).latest, undefined)
  assert.equal(run({entries: [visit(now + 60), visit(now - 16 * day)], events: [kill(now + 60)]}).latest, undefined)
  assert.equal(run({...pair, combat: [{id: 1, instance: place, difficulty: 1, success: true, start: b - 200, eventTime: b + 500}]}).comparison, undefined)
})
test('character switch never joins foreign history, unplaced fights or wrong-instance loot', () => {
  const f = {entries: [visit(c)], owner: 'alt', combat: [{id: 8, instance: place, success: true, eventTime: c + 60}],
    farm: [event(c + 30, 'moneyLoot', {copper: 123})], events: [kill(c + 80, 1, {instance: ''}), event(c + 90, 'loot', {instance: 'Elsewhere', id: 4, count: 5})]}
  assert.equal(run(f).latest.kills, undefined)
  assert.equal(run(f).latest.lootUnits, undefined)
  assert.equal(weekly(f).money, undefined)
})
test('Chinese owner on CN, final boss proved by Forever, false starts and group data excluded', () => {
  const instance = '奥妮克希亚的巢穴', name = '奥妮克希亚'
  const fight = {instance, encounter: name, difficulty: 3, id: 5, success: false, raid: {players: [{name: 'Other', deaths: [1]}]}, rank: {rank: 40}}
  const f = {lang: 'zh', region: 'CN', entries: [visit(c, 2100, instance)], events: [kill(c + 1500, 5, {instance, name, difficulty: 3, size: 40})],
    combat: [{...fight, eventTime: c + 10, start: c + 5, duration: 5}, {...fight, eventTime: c + 300, start: c + 50, duration: 250, deaths: 1}]}
  const r = run(f)
  assert.equal(r.latest.finish, 'confirmed')
  assert.equal(r.latest.failedAttempts, 1)
  assert.match(r.headline, /奥妮克希亚/)
  assert.match(r.next, /[\u4e00-\u9fff]/)
  assert.doesNotMatch(JSON.stringify(r), /Other|rank|players|成就|achievement/i)
  assert.equal(weekly(f).reset, undefined)
  const w = weekly({...f, sections: {offers: section({nextWeeklyReset: reset + week})}})
  assert.equal(w.reset, iso(reset))
  assert.equal(w.bosses.finishes, 1)
})
test('old helper, latest unwindowed fight outranks stale visit, failed pulls are not kills', () => {
  const f = {entries: [visit(a)], events: [kill(a + 20), kill(c, 3, {instance: raid, success: false})]}
  assert.equal(run(f).latest.instance, raid)
  assert.equal(run(f).latest.seconds, undefined)
  assert.equal(run(f).latest.kills, undefined)
  assert.equal(run(f).comparison, undefined)
  assert.equal(run({events: [event(c, 'bosskill', {instance: raid, name: 'Onyxia', id: 5})]}).latest.finish, 'confirmed')
  assert.equal(run({events: [kill(c, 5, {instance: raid, name: 'Guard'})]}).latest.finish, 'unknown')
})
test('level 14 questing alt: UTC hour XP once, exact turn-ins, level and dated progress', () => {
  const timeLedger = ledger([row(reset - hour), row(reset), row(reset + hour, 300)], {
    quests: [[5, reset - 1, 50], [6, reset, 400], [7, a + 50, 0]], levels: [[14, a, 1200]]})
  const w = weekly({level: 14, sections: {timeLedger}})
  assert.equal(w.play.xp, 1000)
  assert.equal(w.play.activeSeconds, 1800)
  assert.equal(w.play.turnIns, 2)
  assert.equal(w.play.reachedLevel, 14)
  assert.match(w.next, /quest/i)
  assert.equal(w.comparison, undefined)
  assert.ok(w.play.src.includes('timeLedger') && w.play.as_of)
})
test('gatherer with no windows: replays, crafted items, receipts and costs stay separate', () => {
  const loot = event(a, 'loot', {name: 'Oakleaf', id: 44, count: 12})
  const f = {farm: [{...loot, recent: loot}, event(b, 'moneyLoot', {copper: 20}), event(b + 10, 'repair', {copper: 200})],
    events: [loot, event(a + 1, 'loot', {origin: 'crafted', id: 44, count: 20})],
    money: [['Looting', 20], ['Invoices', 1100], ['Repairing', -50], ['Vendoring', -300], ['Invoices', -40]].map(([kind, gold_copper], i) =>
      ({kind, gold_copper, t: a + i, ...gold_copper < 0 && {source: 'purchase'}}))}
  const w = weekly(f)
  assert.equal(w.loot.units, 12)
  assert.equal(w.loot.topItem, 'Oakleaf')
  for (const [k, v] of Object.entries({lootedCopper: 20, saleReceiptsCopper: 1100, repairsCopper: 50, purchasesCopper: 340})) assert.equal(w.money[k], v)
  assert.doesNotMatch(JSON.stringify(w), /profit/i)
  assert.match(w.next, /farm/i)
})
test('EU, game override, missing helper, stale clock and missing sections stay explicit', () => {
  assert.equal(weekly({region: 'EU'}).reset, iso(reset + 13 * hour))
  const w = weekly({region: 'CN', lang: 'zh'})
  assert.match(w.headline, /重置/)
  assert.equal(w.play, undefined)
  assert.equal(weekly({}).status, 'unknown')
  const partial = weekly({sections: {timeLedger: ledger([row(b)], {since: b})}})
  assert.match(partial.coverage, /partial|gaps/i)
  assert.equal(partial.comparison, undefined)
  assert.equal(weekly({sections: {offers: section({nextWeeklyReset: 1e30})}}).reset, iso(reset))
})
test('compare only matching elapsed, observed hours from one ledger, suppress gaps and mixed files', () => {
  const hours = [0, 24, 30].flatMap(i => [row(reset + i * hour), row(reset - week + i * hour, 400)])
  const compare = rows => weekly({sections: {timeLedger: ledger(rows)}}).comparison
  const matched = compare(hours)
  assert.equal(matched.xpChange, 900)
  assert.equal(matched.previousFrom, iso(reset - week))
  assert.equal(matched.previousUntil, iso(reset - week + 48 * hour))
  assert.equal(compare(hours.slice(1)), undefined)
  assert.equal(compare([...hours, row(reset + 48 * hour)]).xpChange, 900)
  assert.equal(compare(hours.map((r, i) => i === 1 ? [...r.slice(0, -1), 9] : r)), undefined)
})
test('cached entry routing, compact follow-ups and ordinary views never request recap history', () => {
  const data = read({}, 'overview')
  assert.match(data.followUp.guide, /本周.*growth/)
  assert.match(data.followUp.guide, /副本.*dungeon/)
  assert.ok(Buffer.byteLength(data.followUp.guide) < 640)
  assert.equal(data.weeklyRecap, undefined)
  assert.equal(data.runRecap, undefined)
  assert.match(read().followUp.how, /runRecap/)
})
test('crowded Chinese response keeps the headline, both wire copies and a bounded computation', () => {
  const events = Array.from({length: 8192}, (_, i) => event(c + i / 10, 'loot', {id: 4, count: 1, name: '石'.repeat(120), instance: place}))
  const start = performance.now()
  const r = run({lang: 'zh', entries: [visit(c)], events})
  assert.equal(r.latest.lootUnits, events.length)
  assert.ok(performance.now() - start < 3500)
})
test('three comparable visits in the reset window with no fabricated finishes or missing death delta', () => {
  const entries = [visit(a), visit(b), visit(c)]
  const f = {entries, events: [...entries.map(v => kill(v.enter + 20)), event(b + 100, 'death')]}
  assert.equal(run(f).comparableThisWeek, 3)
  assert.equal(run(f).comparison.recordedDeathsChange, undefined)
  assert.equal(weekly(f).visits, 3)
  assert.equal(weekly(f).bosses.finishes, undefined)
})
test('weekly growth bounds, sale mail and paid purchases, no repair quote or cross-reset gain', () => {
  const growth = {v: 1, log: [[a, reset - 600, 'rep', '100', 4, 5], [b, a, 'rep', '101', 5, 6]],
    days: [], boss: {}, worn: [], kinds: {}, first: {}}
  const auctionResults = section({items: [{status: 'sold', net: 300, at: a}, {status: 'bought', pricePaid: 100, at: b}]})
  const w = weekly({growth, sections: {auctionResults}, farm: [event(a, 'repair', {copper: 99})]})
  assert.equal(w.money.saleReceiptsCopper, 300)
  assert.equal(w.money.purchasesCopper, 100)
  assert.equal(w.money.repairsCopper, undefined)
  assert.equal(w.change.faction, 101)
  assert.equal(w.change.after, iso(a))
})
test('retained combat only, no raw window, reports one owner fight and no inferred run length', () => {
  const f = {combat: [{instance: raid, encounter: 'Onyxia', id: 19, success: true, difficulty: 3, eventTime: c, start: c - 100, deaths: 1}]}
  assert.equal(run(f).latest.finish, 'confirmed')
  assert.equal(run(f).latest.seconds, undefined)
  assert.equal(run(f).latest.ownDeaths, 1)
  assert.equal(weekly(f).bosses.kills, 1)
})
test('unfinished pull, missing mode on an older event and clock conflict do not create a trend', () => {
  const start = kill(b + 750, 3, {phase: 'start', success: false})
  const r = run({...pair, events: [...pair.events, start]})
  assert.equal(r.comparison, undefined)
  assert.equal(r.latest.failedAttempts, undefined)
  const outside = run({...pair, events: [...pair.events, kill(b + 420, 7, {instance: 'Scholomance'})]})
  assert.equal(outside.comparison, undefined)
})
test('old Journalator rows and the saved death list are useful without live events or a time ledger', () => {
  const f = {entries: [visit(c)], money: [{kind: 'Questing', t: a, quest: 15, gold_copper: 0}],
    sections: {deaths: section({list: [{instance: place, at: c + 100}, {instance: raid, at: c + 500}]})}}
  assert.equal(run(f).latest.ownDeaths, 1)
  assert.equal(weekly(f).play.turnIns, 1)
  assert.match(weekly(f).play.src, /Journalator/)
})
test('weekly evidence identifies the actual money feed, excludes a partial reset hour and stale game time', () => {
  const w = weekly({events: [event(a, 'moneyLoot', {copper: 80})]})
  assert.doesNotMatch(w.money.src, /Journalator|auctionResults/)
  const game = reset + 900
  const r = weekly({region: 'CN', sections: {offers: section({nextWeeklyReset: game + week}),
    timeLedger: ledger([row(reset, 500), row(reset + hour, 400)])}})
  assert.equal(r.play.xp, 400)
  assert.equal(weekly({region: 'CN', sections: {offers: section({nextWeeklyReset: game}, reset - 2 * week)}}).reset, undefined)
})
test('summary routes natural-language questions and ordinary status never reads recap inputs', () => {
  const {followUp} = read({}, 'overview')
  assert.match(followUp.how, /weeklyRecap/)
  const input = assembleState(null, {currentCharacter: id, characters: {[id]: {sections: {player: section({level: 14})}}}})
  const args = {view: 'status'}
  // Unrelated queries destructure fields. Prove they never iterate the histories.
  const guarded = {get events() { throw new Error('unwanted farm scan') }, get encounters() { throw new Error('unwanted combat scan') }}
  const answer = callTool(resolveTool('character', args), args, {...input, farm: guarded, combat: guarded}, now)
  assert.ok(!answer.structuredContent.runRecap && !answer.structuredContent.weeklyRecap)
})
test('timestamps for both visits, missing window reason and the stale ledger cutoff survive pagination', () => {
  const r = run(pair)
  assert.equal(r.comparison.previousSeconds, 2400)
  assert.equal(r.comparison.as_of, iso(b + 2160))
  assert.match(r.latest.src, /instance/)
  assert.match(run({events: [kill(c)]}).coverage, /only.*fight|fight.*only/i)
  const w = weekly({sections: {timeLedger: {...ledger([row(a)]), eventTime: a + 1200}}})
  assert.equal(w.play.lastHour, iso(reset))
  assert.equal(w.play.as_of, iso(a + 1200))
  assert.equal(w.comparison, undefined)
})
test('weekly loot is never presented as gathered and a visit with only loot gets a useful lead', () => {
  const events = [event(c, 'loot', {instance: place, id: 42, name: 'Ore', count: 3})]
  const r = run({events})
  assert.equal(r.latest.instance, place)
  assert.equal(r.latest.lootUnits, 3)
  assert.equal(r.latest.seconds, undefined)
  assert.equal(r.latest.finish, 'unknown')
  assert.doesNotMatch(weekly({events}).headline, /gathered|crafted/i)
})
test('equal timestamps on different feeds, clock disagreement and conflicting results cannot prove a finish', () => {
  const eventRow = kill(c, 5, {name: 'Onyxia', instance: raid})
  const combat = [{id: 5, encounter: 'Onyxia', instance: raid, success: false, start: c - 300, eventTime: c + 3}]
  const r = run({events: [eventRow], combat})
  assert.equal(r.latest.finish, 'unknown')
  assert.match(r.coverage, /conflict/i)
  assert.equal(weekly({events: [eventRow], combat}).bosses, undefined)
})
test('crowded week and long multilingual names keep the headline and the recorded sources within budget', () => {
  const name = '草'.repeat(150)
  const rows = [row(reset), row(reset - week)]
  const f = {lang: 'zh', entries: [visit(a, 2200, name)], events: [kill(a + 500, 77, {instance: name}),
    event(a + 300, 'moneyLoot', {copper: 300}), event(a + 45, 'loot', {instance: name, id: 88, name, count: 40})],
    sections: {timeLedger: ledger(rows), auctionResults: section({items: [{status: 'sold', at: a, net: 600}]}),
      rep: section({factions: [{id: 101, name, standing: 6}]})},
    growth: {v: 1, log: [[b, a, 'rep', '101', 5, 6]], days: [], boss: {}, worn: [], kinds: {}, first: {}},
    money: [{t: c, kind: 'Repairing', gold_copper: -20}]}
  const w = weekly(f)
  assert.equal(w.money.repairsCopper, 20)
  assert.equal(w.loot.topUnits, 40)
  assert.ok(Buffer.byteLength(JSON.stringify(w)) < 3072)
})
test('a middle-of-run query and a future exit return fragments with an explicit scope', () => {
  const r = run({entries: [visit(c, 4000)], events: [kill(c + 200)], args: {sinceMinutes: 49}})
  assert.equal(r.latest.seconds, undefined)
  assert.match(r.coverage, /only/i)
  const gap = run({entries: [visit(a), visit(b)], events: [kill(a + 20), kill(b + 20), event(b + 100, 'death')],
    combat: [{id: 1, start: b - 100, eventTime: b + 20, success: true, instance: place, difficulty: 1}]})
  assert.equal(gap.comparison, undefined)
  assert.match(gap.coverage, /clock|conflict/i)
})
test('an oversized location still leaves a traceable run headline after every event list shrinks', () => {
  const label = '远'.repeat(2048)
  const player = section({level: 60, zone: label, instance: {name: label, difficulty: label, type: label}})
  const answer = read({...pair, lang: 'zh', sections: {player}})
  assert.equal(answer.runRecap.comparison.secondsChange, -240)
  assert.equal(answer.page.truncated, true)
})
test('a gatherer’s later outdoor loot never replaces the last dungeon or creates a visit', () => {
  const outdoor = event(c, 'loot', {instance: 'Kalimdor', id: 42, count: 2})
  assert.equal(run({...pair, events: [...pair.events, outdoor]}).latest.instance, place)
  assert.equal(run({events: [outdoor]}).latest, undefined)
  assert.equal(weekly({events: [outdoor]}).loot.units, 2)
})

test('Statistics boss kills require both place and name, distinct from encounter IDs or lifetime totals', () => {
  const boss = {name: 'General Drakkisath', instance: 'Blackrock Spire'}
  const f = {events: [kill(c, 3068, boss)]}
  const r = run(f)
  assert.equal(r.latest.countedBoss.statistic, 1096)
  assert.equal(r.latest.instance, 'Upper Blackrock Spire')
  assert.equal(r.latest.countedBoss.killedAt, iso(c))
  assert.equal(r.latest.finish, 'unknown')
  assert.match(r.headline, /Statistics/)
  assert.equal(weekly(f).bosses.countedKills, 1)
  assert.equal(weekly(f).bosses.finishes, undefined)
  for (const over of [{instance: 'Lower Blackrock Spire'}, {instance: 'Blackrock Depths'}, {name: 'General'}, {success: false}]) {
    assert.equal(run({events: [kill(c, 1096, {...boss, ...over})], sections: {statistics: section({rows: [[1096, 50]]})}}).latest.countedBoss, undefined)
  }
})
test('Statistics rows are bilingual, count duplicate titles once and never infer a wing from a parent alone', async () => {
  const {default: {titles}} = await import('../data/achievement-titles.json', {with: {type: 'json'}})
  const {placeOfBoss} = await import('../server/instance-names.mjs')
  for (const id of placeOfBoss.keys()) for (const [i, title] of titles[id].entries()) {
    const [, name, instance] = title.match(/^(?:消灭|杀死)?(.+?)(?: kills )?[(（](.+)[)）]$/i)
    const f = {events: [kill(c, 501, {name, instance})], lang: i ? 'en' : 'zh'}
    const r = run(f)
    if (id === 6786) {
      assert.equal(r.latest?.countedBoss, undefined)
      continue
    }
    assert.equal(r.latest.countedBoss.statistic, id === 15031 ? 1097 : id, title)
    assert.equal(r.latest.finish, id === 1098 ? 'confirmed' : 'unknown')
    assert.match(r.headline, i ? /Statistics|finished/ : /统计|通关/)
  }
  for (const [instance, name] of [['Dire Maul East', 'King Gordok'], ['Stratholme Living', 'Baron Rivendare'],
    ['Scarlet Monastery Library', 'Scarlet Commander Mograine'], ['Blackrock Depths Prison', 'Emperor Dagran Thaurissan']]) {
    assert.equal(run({events: [kill(c, 7, {instance, name})]}).latest?.countedBoss, undefined)
  }
})
