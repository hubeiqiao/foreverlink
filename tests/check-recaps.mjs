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
    event(b + 20, 'moneyLoot', {copper: 123}), event(b + 50, 'loot', {origin: 'loot', instance: place, id: 4, count: 3}),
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
    farm: [event(c + 30, 'moneyLoot', {copper: 123})], events: [kill(c + 80, 1, {instance: ''}), event(c + 90, 'loot', {origin: 'loot', instance: 'Elsewhere', id: 4, count: 5})]}
  assert.equal(run(f).latest.kills, undefined)
  assert.equal(run(f).latest.lootUnits, undefined)
  assert.equal(weekly(f).money, undefined)
})
test('hours after a reset the week that just ended leads, and later it stays beside the new one', () => {
  const at = reset + 2 * hour, t = reset - 2 * day
  const f = {events: [event(t, 'loot', {origin: 'loot', instance: place, id: 4, name: 'Ore', count: 3}), kill(t + 60), kill(reset + 60, 2)]}
  const w = weekly({...f, at})
  assert.match(w.headline, /^Recorded last week: .*1 boss kill.*Recorded this week: .*1 boss kill/)
  assert.match(w.lead, /lastWeek first/)
  assert.equal(w.lastWeek.bosses.kills, 1)
  assert.equal(w.lastWeek.loot.units, 3)
  assert.equal(w.bosses.kills, 1)
  assert.equal(w.loot, undefined)
  assert.deepEqual([w.lastWeek.from, w.lastWeek.to], [iso(reset - week), iso(reset)])
  const quiet = weekly({events: [kill(t)], at, lang: 'zh'})
  assert.match(quiet.headline, /^上周记录：.*击败首领 1 次。$/)
  assert.equal(quiet.status, 'unknown')
  const later = weekly(f)
  assert.match(later.headline, /^Recorded this week/)
  assert.equal(later.lead, undefined)
  assert.equal(later.lastWeek.bosses.kills, 1)
  assert.equal(weekly({events: [kill(reset + 60)]}).lastWeek, undefined)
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
  const loot = event(a, 'loot', {origin: 'loot', name: 'Oakleaf', id: 44, count: 12})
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
  const events = Array.from({length: 8192}, (_, i) => event(c + i / 10, 'loot', {origin: 'loot', id: 4, count: 1, name: '石'.repeat(120), instance: place}))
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
  const events = [event(c, 'loot', {origin: 'loot', instance: place, id: 42, name: 'Ore', count: 3})]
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
    event(a + 300, 'moneyLoot', {copper: 300}), event(a + 45, 'loot', {origin: 'loot', instance: name, id: 88, name, count: 40})],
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
  const outdoor = event(c, 'loot', {origin: 'loot', instance: 'Kalimdor', id: 42, count: 2})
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

const startFight = (at, boss = 1, extra = {}) => kill(at, boss, {phase: 'start', success: false, ...extra})
const routeEvents = (t, seconds = 900) => [startFight(t), kill(t + 60), startFight(t + 450, 2), kill(t + seconds, 2)]
const location = (at, instance) => event(at, 'location', {zone: instance || 'City', instance})
test('inferred routes compare only pull-to-kill spans, with retained deaths and dated loot', () => {
  const f = {events: [...routeEvents(a), ...routeEvents(b, 780), event(b + 130, 'death'),
    event(b + 781, 'loot', {origin: 'loot', instance: place, id: 7, count: 3})]}
  const r = run(f)
  assert.equal(r.latest.inferred, true)
  assert.equal(r.latest.firstPull, iso(b))
  assert.equal(r.latest.lastKill, iso(b + 780))
  assert.equal(r.latest.spanSeconds, 780)
  assert.equal(r.latest.seconds, undefined)
  assert.equal(r.latest.entered, undefined)
  assert.equal(r.latest.kills, 2)
  assert.equal(r.latest.ownDeaths, 1)
  assert.equal(r.latest.lootUnits, 3)
  assert.equal(r.comparison.previousFirstPull, iso(a))
  assert.equal(r.comparison.secondsChange, -120)
  assert.match(r.coverage, /first recorded pull to last recorded kill/)
  assert.match(run({...f, lang: 'zh'}).coverage, /开怪.*击杀/)
  assert.equal(weekly(f).inferredRuns, 2)
  assert.match(weekly({...f, lang: 'zh'}).headline, /推断/)
})
test('inferred boundaries include repeated kills, contradictory modes, other instances and sustained outdoor time', () => {
  for (const middle of [[kill(b + 80)], [kill(b + 80, 9, {difficulty: 2})], [kill(b + 80, 9, {size: 10})],
    [location(b + 80, raid)], [location(b + 80), location(b + 690, place)]]) {
    const f = {events: [kill(b), kill(b + 770, 2)], farm: middle}
    assert.equal(run(f).latest.kills, middle[0].data.id === 1 ? 2 : 1)
    assert.equal(weekly(f).inferredRuns, middle[0].kind === 'location' ? 2 : middle[0].data.id === 1 ? 2 : 3)
  }
  const back = {events: [kill(b), kill(b + 770, 2)], farm: [location(b + 80), location(b + 400, place)]}
  assert.equal(run(back).latest.kills, 2)
  assert.equal(weekly(back).inferredRuns, 1)
})
test('inferred gaps use dated in-instance support, never an unrelated busy hour or a lone stale position', () => {
  const f = {events: [kill(b), kill(b + 2400, 2)]}
  assert.equal(weekly(f).inferredRuns, 2)
  for (const farm of [[location(b + 1200, place)], [event(b + 1200, 'loot', {origin: 'loot', instance: place, id: 8, count: 1})]]) {
    assert.equal(run({...f, farm}).latest.kills, 2)
  }
  const hours = name => ledger([[b / hour, 'i42', 60, 3500, 0, null, null, null, 0, 7]], {places: {i42: name}})
  assert.equal(run({...f, sections: {timeLedger: hours(place)}}).latest.kills, 2)
  assert.equal(run({...f, sections: {timeLedger: hours(raid)}}).latest.kills, 1)
  assert.equal(run({...f, sections: {pos: section({instanceType: 'party', instance: place}, b + 1100)}}).latest.kills, 2)
  assert.equal(run({...f, sections: {pos: section({instanceType: 'party', instance: place}, b - 60)}}).latest.kills, 1)
})
test('inferred comparisons require the same mode, order and known start and exclude tracker durations', () => {
  const events = [...routeEvents(a), ...routeEvents(b)]
  assert.equal(run({events}).comparison.secondsChange, 0)
  for (const later of [routeEvents(b).map(e => ({...e, data: {...e.data, size: 10}})),
    routeEvents(b).map(e => ({...e, data: {...e.data, id: 3 - e.data.id}})), routeEvents(b).slice(1),
    [...routeEvents(b), startFight(b + 1000, 3)], routeEvents(b).map(e => ({...e, data: {...e.data, size: undefined, difficulty: 0}}))]) {
    assert.equal(run({events: [...routeEvents(a), ...later]}).comparison, undefined)
  }
  const mixed = {entries: [visit(a)], events}
  assert.equal(run(mixed).comparison, undefined)
  assert.equal(weekly(mixed).visits, 1)
  assert.equal(weekly(mixed).inferredRuns, 1)
  assert.equal(weekly({entries: [visit(a), visit(b)], events}).inferredRuns, undefined)
})
test('inferred runs survive reset, replay, a failed pull, combat clocks and missing ends without fabricated kills', () => {
  const t = reset - 300
  const events = [startFight(t), kill(t + 50, 1, {success: false}), startFight(t + 100), kill(t + 180),
    event(t + 181, 'bosskill', {id: 1, name: 'Guard 1', instance: place}), kill(t + 600, 2)]
  const f = {events: [...events, ...events].reverse(), combat: [{instance: place, id: 2, encounter: 'Guard 2', start: t + 400,
    eventTime: t + 601, success: true, difficulty: 1}]}
  const r = run(f)
  assert.equal(r.latest.spanSeconds, 600)
  assert.equal(r.latest.failedAttempts, 1)
  assert.equal(r.latest.kills, 2)
  assert.equal(weekly(f).bosses.kills, 1)
  assert.equal(weekly(f).inferredRuns, undefined)
  assert.equal(weekly({...f, entries: [visit(t)]}).inferredRuns, undefined)
  assert.equal(run({events: [startFight(b)]}).latest.kills, undefined)
  assert.equal(run({events: [startFight(b)]}).latest.spanSeconds, undefined)
  assert.equal(run({combat: [{instance: place, id: 1, success: true, eventTime: b, start: b + 10}]}).latest.spanSeconds, undefined)
})
test('inferred run uses owner meter evidence and a matching corpse counter only as corroboration', () => {
  const name = 'Edwin VanCleef'
  const f = {events: [event(b, 'bosskill', {id: 8, name, instance: place})], sections: {
    ownfights: section({fights: [{id: 8, name, diff: 1, ok: true, start: b - 60, secs: 60}]}),
    lootLedger: section({names: {12: name}, rows: [[12, 7, b + 15, [Math.floor(b / day), 70, 20, 0, []], null]]})}}
  assert.equal(run(f).latest.spanSeconds, 60)
  assert.equal(run(f).latest.corpseCounterStarted, iso(b + 15))
  assert.equal(run(f).latest.kills, 1)
  assert.equal(run({sections: f.sections}).latest, undefined)
  assert.equal(weekly(f).bosses.kills, 1)
})
test('tracker covering a kill wins even if a clock puts its pull just before entry', () => {
  const f = {entries: [visit(b)], events: [startFight(b - 5), kill(b + 30)]}
  assert.equal(weekly(f).inferredRuns, undefined)
  assert.equal(run(f).latest.spanSeconds, undefined)
  assert.equal(run(f).latest.seconds, undefined)
})
test('shared Spire tracker accepts a resolved wing but never compares across wings', () => {
  const instance = 'Blackrock Spire'
  const r = run({entries: [visit(a, 500, instance), visit(b, 500, instance)],
    events: [kill(a + 60, 1, {instance, name: 'Overlord Wyrmthalak'}), kill(b + 60, 1, {instance, name: 'General Drakkisath'})]})
  assert.equal(r.latest.seconds, 500)
  assert.equal(r.latest.instance, 'Upper Blackrock Spire')
  assert.equal(r.latest.countedBoss.statistic, 1096)
  assert.equal(r.comparison, undefined)
})
test('a brief outdoor gap does not attribute outdoor deaths or loot to the inferred route', () => {
  const f = {events: [...routeEvents(b), event(b + 120, 'death'), event(b + 960, 'death')], farm: [location(b + 100), location(b + 300, place)]}
  assert.equal(run(f).latest.ownDeaths, undefined)
  assert.equal(run(f).latest.kills, 2)
})
test('crowded dungeon and growth answers lead with the intact recap before charts and events', () => {
  const sections = {timeLedger: ledger([row(reset), row(reset - week)], {
    levels: Array.from({length: 59}, (_, i) => [i + 2, a + 60 * i, 0, 7])})}
  const events = Array.from({length: 300}, (_, i) => event(b + i, 'loot', {id: i + 1, name: '稀有矿石'.repeat(9), origin: 'loot', count: 1, instance: place}))
  const combat = Array.from({length: 100}, (_, i) => ({instance: place, id: i + 1, encounter: '关卡守卫'.repeat(8) + i,
    difficulty: 1, eventTime: b + 400 + i * 20, success: true, start: b + 390 + i * 20}))
  const f = {events, combat, sections, lang: 'zh'}
  const d = read(f), w = read(f, 'growth')
  assert.equal(d.runRecap.latest.kills, 100)
  assert.equal(d.runRecap.latest.bossIds.length, 12)
  assert.equal(d.runRecap.latest.moreBosses, 88)
  assert.equal(w.weeklyRecap.bosses.kills, 100)
  assert.equal(w.weeklyRecap.loot.units, 300)
  assert.equal(w.weeklyRecap.comparison.matchedHours, 1)
  for (const [out, key] of [[d, 'runRecap'], [w, 'weeklyRecap']]) {
    const order = Object.keys(out)
    assert.ok(order.indexOf(key) < 4, order)
    for (const field of ['events', 'growth', 'visual']) if (field in out) assert.ok(order.indexOf(key) < order.indexOf(field), order)
  }
})
test('city receipts collapse before pagination while uncertain dungeon items stay visible in both languages', () => {
  for (const lang of ['en', 'zh']) {
    const city = lang === 'zh' ? '东部王国' : 'Eastern Kingdoms'
    const mail = Array.from({length: 90}, (_, i) => event(b + 200 + i, 'loot',
      {id: i + 10, name: 'Parcel', instance: city, origin: i % 2 ? 'pushed' : undefined, count: 4}))
    const events = [kill(b), event(b + 30, 'loot', {id: 1, count: 1, origin: 'loot', instance: place}),
      event(b + 40, 'loot', {id: 2, count: 2, instance: 'Unlisted Vault'}),
      event(b + 50, 'loot', {id: 3, count: 1, origin: 'loot'}),
      event(b + 60, 'loot', {id: 4, count: 8, origin: 'crafted', instance: place}), ...mail]
    const before = structuredClone(events)
    const d = read({events, lang})
    assert.equal(d.events.length, 5)
    assert.equal(d.window.events, 5)
    assert.equal(d.otherEvents.count, 90)
    assert.match(d.otherEvents.note, lang === 'zh' ? /副本/ : /outside/i)
    assert.equal(d.events.find(e => e.item === 2).origin, 'unknown')
    assert.equal(d.events.find(e => e.item === 3).placeStatus, 'unknown')
    assert.equal(d.events.find(e => e.item === 4).kind, 'itemReceived')
    assert.equal(d.events.find(e => e.item === 1).origin, 'loot')
    assert.deepEqual(events, before)
  }
})
test('only proven drops contribute to run and weekly figures, including older helpers and archived receipts', () => {
  const events = ['push', 'created', 'crafted', 'pushed', 'bought', 'mailed', 'vendor', undefined, 'loot'].map((origin, i) =>
    event(b + 100 + i, 'loot', {instance: place, id: 8, name: 'Ore', origin, count: 5}))
  const projected = event(b + 110, 'loot', {id: 8, count: 5, instance: place})
  const farm = [{...projected, recent: {...projected, data: {...projected.data, origin: 'pushed'}}}]
  const f = {entries: [visit(b)], events, farm}
  assert.equal(run(f).latest.lootUnits, 5)
  assert.equal(weekly(f).loot.units, 5)
  assert.equal(weekly({events: events.slice(0, -1)}).loot, undefined)
  assert.equal(run({events: [events[7]]}).latest.lootUnits, undefined)
  assert.match(run({events: [events[7]]}).coverage, /origin.*unknown/i)
})
test('farm rates exclude pushed, crafted, unclassified and archived non-drops before session grouping', async () => {
  const {farmReport} = await import('../server/farm-tools.mjs')
  const receipt = (i, origin) => event(b + i, 'loot', {id: 100 + i, name: 'Parcel', count: 3, origin, vendor: 900})
  const real = receipt(1, 'loot')
  const other = ['pushed', 'created', 'vendor', 'mailed', 'bought', 'push', 'crafted', undefined].map((o, i) => receipt(i + 2, o))
  const rows = [location(b, place), real, ...other, {...receipt(605), recent: receipt(605, 'pushed')}]
  const report = farmReport(null, null, rows, {lang: 'en'}, now, id)
  assert.equal(report.totals.copper.vendor, 2700)
  assert.equal(report.sample.measuredSessions, 0)
  assert.equal(report.shortSessions[0].topItems.length, 1)
})
test('a retained route spanning an open tracker entry is not counted again after half an hour', () => {
  const f = {entries: [{enter: b, instance: place}], events: [kill(b + 300), kill(b + 1400, 2), kill(b + 2300, 3)]}
  assert.equal(weekly(f).visits, 1)
  assert.equal(weekly(f).inferredRuns, undefined)
  assert.equal(run(f).latest.kills, 3)
  assert.equal(run(f).latest.seconds, undefined)
  assert.equal(run(f).latest.spanSeconds, undefined)
  assert.equal(weekly({...f, events: [...f.events, kill(c)]}).inferredRuns, 1)
})
test('an inferred Spire route uses a single resolved wing and never combines opposite counters', () => {
  const instance = 'Blackrock Spire'
  const f = {events: [kill(b, 10, {instance}), kill(b + 100, 11, {instance, name: 'General Drakkisath'})]}
  assert.equal(weekly(f).inferredRuns, 1)
  assert.equal(run(f).latest.instance, 'Upper Blackrock Spire')
  assert.equal(run(f).latest.kills, 2)
  const both = {...f, events: [...f.events, kill(b + 200, 12, {instance, name: 'Overlord Wyrmthalak'})]}
  assert.equal(weekly(both).inferredRuns, 2)
  assert.equal(run(both).latest.kills, 1)
  assert.equal(run(both).latest.countedBoss.statistic, 6145)
})
test('a repeated boss after a reset keeps the new failed attempt with its successful retry', () => {
  const events = [...routeEvents(b), startFight(b + 1100), kill(b + 1200, 1, {success: false}), ...routeEvents(b + 1300)]
  const r = run({events})
  assert.equal(r.latest.failedAttempts, 1)
  assert.equal(r.latest.firstPull, iso(b + 1100))
  assert.equal(r.comparison.secondsChange, 200)
  assert.equal(weekly({events}).inferredRuns, 2)
})
test('weekly counted boss proof names the dated statistic and the place even when a later fight failed', () => {
  const events = [kill(b, 7, {name: 'Edwin VanCleef'}), kill(c, 8, {instance: raid, success: false})]
  const w = weekly({events, lang: 'zh'})
  assert.equal(w.bosses.lastCountedBoss.statistic, 63570)
  assert.equal(w.bosses.lastCountedBoss.instance, '死亡矿井')
  assert.equal(w.bosses.lastCountedBoss.name, '艾德温·范克里夫')
  assert.equal(w.bosses.lastCountedBoss.as_of, iso(b))
  assert.equal(w.bosses.finishes, undefined)
})
test('known outdoor context collapses unrelated unplaced activity without hiding possible drops', () => {
  const f = {events: [event(b + 20, 'death'), event(b + 30, 'moneyLoot', {copper: 2}),
    event(b + 40, 'loot', {id: 42, count: 3}), event(b + 100, 'death'), kill(b + 110)],
    farm: [location(b), location(b + 90, place)]}
  const d = read(f)
  assert.equal(d.otherEvents.count, 2)
  assert.deepEqual(d.events.map(e => e.kind), ['encounter', 'death', 'loot'])
  assert.equal(d.events.at(-1).placeStatus, 'unknown')
})
test('parent-map loot after a resolved Spire kill cannot replace that kill', () => {
  const instance = '黑石塔'
  const f = {events: [kill(b, 8, {name: '达基萨斯将军', instance}),
    event(b + 2, 'loot', {id: 33, count: 1, instance, origin: 'loot'})]}
  assert.equal(run(f).latest.kills, 1)
  assert.equal(run(f).latest.lootUnits, 1)
  assert.equal(run(f).latest.countedBoss.statistic, 1096)
})
test('a placed start can supply a missing boss name by encounter ID but a contradictory end cannot', () => {
  const f = {events: [startFight(b, 4, {name: 'Edwin VanCleef'}), kill(b + 80, 4, {name: undefined})]}
  assert.equal(run(f).latest.countedBoss.statistic, 63570)
  assert.equal(run({events: [f.events[0], kill(b + 80, 4, {name: 'Another Boss'})]}).latest.countedBoss, undefined)
})
test('a narrow dungeon view cannot recast a known tracker window as a timed inferred visit', () => {
  const f = {entries: [visit(c, 2700)], events: [...routeEvents(c + 700)], args: {sinceMinutes: 40}}
  assert.equal(run(f).latest.spanSeconds, undefined)
  assert.equal(run(f).latest.entered, undefined)
  assert.equal(run(f).comparison, undefined)
})
