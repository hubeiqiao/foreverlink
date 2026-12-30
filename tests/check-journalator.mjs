import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {contextQuery} from '../server/context-tools.mjs'
import {projectLive} from '../server/live-schema.mjs'

const DAY = 86400
const now = 1796400000
const today = Math.floor(now / DAY)
const iso = t => new Date(t * 1000).toISOString()
const id = 'fixture-owner'
const key = '!FLK2:ledgerDays'.padEnd(121, '_')
const window = (today - 29) * DAY

function live(body, {at = now - 60, version = '0.4.61', parts} = {}) {
  const names = parts ?? [JSON.stringify(body)]
  const meta = {eventTime: at, lineTime: at, observedAt: at, source: 'general.log'}
  return {version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: {player: {...meta, data: {name: 'Oak', level: 60}}}, client: {...meta, data: {version}},
    recipes: body === undefined ? {} : {[key]: {...meta, data: {profession: key, count: names.length, recipes: names.map(name => ({name}))}}}}}}
}
const snapshot = (ledger, saved = now - 3600) => ({characters: [{id, context: {saved_at: saved ? {ledger: iso(saved)} : {}, ...(ledger ? {ledger} : {})}}]})
const ask = (saved, wire, view = 'income', at = now) => contextQuery(saved, wire && projectLive(wire), view, {lang: 'en'}, at)
const totals = {from: window, recorded: true, kinds: 'Questing,Taxis,VendorRepairs', first: today - 3, days: '1500,-30,-40;;,,-5;20'}
const dropped = {entries: [], daily: {}, observed_from: now - 20 * DAY, unreadable_archives: 0}

test('daily totals from the addon answer when the helper matched nothing', () => {
  const out = ask(snapshot(dropped), live(totals))
  assert.deepEqual([out.status, out.net_copper, out.repair_cost_copper, out.taxi_cost_copper], ['known', 1445, 45, 30])
  assert.deepEqual(out.by_kind, {Questing: 1520, Taxis: -30, VendorRepairs: -45})
  assert.deepEqual(out.by_day.map(row => [row.day, row.net_copper]), [[iso(now), 20], [iso(now - DAY), -5], [iso(now - 3 * DAY), 1430]]
    .map(([day, net]) => [day.slice(0, 10), net]))
  assert.equal(out.ledger_source, 'Journalator daily totals from the ForeverLink addon')
  assert.deepEqual([out.ledger_as_of, out.ledger.status, out.ledger.covers_from], [iso(now - 60), 'daily_totals', iso(window)])
  assert.match(out.ledger.detail, /cannot show play sessions, items, single transactions/)
  assert.equal(out.sessions, null)
  assert.match(ask(snapshot(dropped), live({...totals, unread: 2})).ledger.detail, /2 entries had an amount that could not be read/)
  assert.doesNotMatch(out.ledger.detail, /could not be read/)
  // The same answer without any saved context, as before the first /reload.
  assert.equal(ask(null, live(totals)).net_copper, 1445)
  const text = JSON.stringify(callTool('income', {lang: 'en'}, assembleState(snapshot(dropped), live(totals)), now).structuredContent)
  assert.match(text, /ForeverLink addon/)
  assert.doesNotMatch(text, /FLK2|addonHint":\{"addon":"Journalator/)
})

test('a dungeon run gets no income from daily totals', () => {
  const saved = snapshot(dropped)
  saved.characters[0].context.runs = {entries: [{instance: 'Fixture Depths', enter: now - 7200, leave: now - 3600}]}
  const [run] = ask(saved, live(totals)).runs
  assert.deepEqual([run.net_copper, run.copper_per_hour], [null, null])
})

test('the helper ledger and the addon totals are never added together', () => {
  const entry = (t, gold_copper) => ({t, kind: 'Questing', gold_copper})
  const matched = {...dropped, entries: [entry(now - 3 * DAY, 1500), entry(now - DAY, 7), entry(now - 7200, 20)]}
  const helper = ask(snapshot(matched), live(totals))
  assert.deepEqual([helper.net_copper, helper.ledger, helper.sessions.length], [1527, undefined, 3])
  assert.equal(helper.ledger_source, 'Journalator entries read by the ForeverLink helper')
  // It matched only the rows from before Journalator's update and lacks a day that its save covers.
  const old = {...dropped, entries: [entry(now - 3 * DAY, 1500)]}
  const mixed = ask(snapshot(old), live(totals))
  assert.deepEqual([mixed.net_copper, mixed.ledger.status], [1445, 'daily_totals'])
  // A day after the last save is only news, not a gap.
  const later = ask(snapshot(old, now - 2.9 * DAY), live(totals))
  assert.equal(later.net_copper, 1500)
  // An unreadable archive leaves the helper's sum incomplete.
  assert.equal(ask(snapshot({...matched, unreadable_archives: 1}), live(totals)).net_copper, 1445)
})

test('no Journalator, nothing recorded, measured zero and unreadable stay apart', () => {
  const none = ask(snapshot(null, 0), live())
  assert.deepEqual([none.status, none.net_copper, none.ledger.status], ['unknown', null, 'not_installed'])
  assert.match(none.reason, /needs the Journalator addon/)
  assert.match(none.ledger.detail, /earlier income cannot be recovered/)

  const fresh = ask(snapshot(null, 0), live({from: now - 2 * DAY, recorded: false}))
  assert.deepEqual([fresh.status, fresh.net_copper, fresh.ledger.status], ['unknown', null, 'nothing_recorded'])
  assert.match(fresh.reason, /installed, but it has recorded nothing on this character yet/)

  for (const body of [{from: now - 2 * DAY, recorded: true}, {from: window, recorded: false}]) {
    const zero = ask(snapshot(dropped), live(body))
    assert.deepEqual([zero.status, zero.net_copper, zero.repair_cost_copper, zero.ledger.status], ['known', 0, 0, 'empty'])
    assert.match(zero.ledger.detail, /measured zero/)
    assert.equal(zero.ledger.covers_from, iso(body.from))
  }

  const broken = ask(snapshot(dropped), live(false))
  assert.deepEqual([broken.status, broken.net_copper, broken.ledger.status], ['unknown', null, 'unreadable'])

  const stale = ask(snapshot(dropped), live(undefined, {version: '0.4.60'}))
  assert.equal(stale.ledger.status, 'unmatched')
  assert.match(stale.ledger.detail, /Update the ForeverLink addon to 0\.4\.61 or later/)
  assert.doesNotMatch(ask(snapshot(dropped), live(undefined)).ledger.detail, /Update/)
  for (const out of [none, fresh, broken, stale]) assert.doesNotMatch(JSON.stringify(out), /download|update the helper|terminal/i)
})

test('hints follow the same cases', () => {
  const hint = (saved, wire) => callTool('income', {lang: 'en'}, assembleState(saved, wire), now).structuredContent.addonHint
  assert.deepEqual([hint(snapshot(null, 0), live()).addon, hint(snapshot(null, 0), live()).action], ['Journalator', 'install'])
  const fresh = hint(snapshot(null, 0), live({from: now - 2 * DAY, recorded: false}))
  assert.deepEqual([fresh.addon, fresh.action], ['Journalator', 'capture'])
  assert.match(fresh.step, /Sell an item to a vendor or loot some coin on this character, then \/reload\.$/)
  assert.notEqual(hint(snapshot(dropped), live(totals))?.addon, 'Journalator')
  assert.notEqual(hint(snapshot(null, 0), live(false))?.addon, 'Journalator')
})

test('days that Journalator no longer covers are named, and old totals age out', () => {
  const part = ask(snapshot(dropped), live({...totals, from: now - 4 * DAY}))
  assert.equal(part.ledger.covers_from, iso(now - 4 * DAY))
  assert.match(part.ledger.detail, /Days before covers_from are not included/)
  assert.equal(ask(snapshot(dropped), live(totals), 'income', now + 27 * DAY).net_copper, 15)
  assert.equal(ask(snapshot(dropped), live(totals), 'income', now + 31 * DAY).net_copper, null)
})

test('the gold goal uses the daily totals when the helper has no entries', () => {
  const saved = {...snapshot(dropped), goals: {gold_target_copper: 100000}}
  const wire = live(totals)
  wire.characters[id].sections.bags = {...wire.characters[id].sections.player, data: {money: 50000, items: []}}
  const {goal} = ask(saved, wire, 'net_worth')
  assert.deepEqual([goal.avg_daily_net_copper, goal.ledger_days_with_events], [206, 3])
  const none = ask({...snapshot(null, 0), goals: {gold_target_copper: 100000}}, live(), 'net_worth').goal
  assert.deepEqual([none.avg_daily_net_copper, none.ledger_days_with_events], [null, null])
})

test('a malformed record is dropped whole', () => {
  const stored = (body, options) => projectLive(live(body, options)).characters[id].sections.ledgerDays
  assert.ok(stored(totals))
  assert.deepEqual(projectLive({...live(), characters: {[id]: {sections: {ledgerDays: stored(totals)}}}}).characters[id].sections.ledgerDays, stored(totals))
  for (const bad of [{kinds: 'Questing,Taxis,Private Name'}, {kinds: 'Questing,Questing,Taxis'}, {kinds: 'Questing'}, {kinds: undefined},
    {days: '1e3'}, {days: '1.5'}, {days: '=1'}, {days: 5}, {days: '1;'.repeat(40) + '1'}, {first: undefined}, {first: '20000'}, {from: 0}, {from: undefined},
    {recorded: false}, {recorded: 'yes'}, {days: '1234567890123456789'}]) {
    assert.equal(stored({...totals, ...bad}), undefined, JSON.stringify(bad))
  }
  assert.equal(stored(totals, {parts: ['{"from":1', 'broken']}), undefined)
  assert.doesNotMatch(JSON.stringify(stored({...totals, character: 'PrivatePlayer', items: ['PrivateItem']})), /Private/)
})

test('without Journalator the auction mail still gives the exact prices paid and received', () => {
  const wire = live(undefined)
  const c = wire.characters[id], letter = {eventTime: now - 60, lineTime: now - 60, observedAt: now - 60, source: 'general.log'}
  c.sections.auctionResults = {...letter, data: {items: [
    {status: 'bought', item: 2589, name: 'Linen Cloth', quantity: 20, pricePaid: 1200, at: now - DAY},
    {status: 'bought', item: 2592, name: 'Wool Cloth', quantity: 5, at: now - 2 * DAY},
    {status: 'sold', item: 8831, name: 'Purple Lotus', quantity: 2, net: 9000, at: now - 3 * DAY},
    {status: 'bought', item: 4306, name: 'Silk Cloth', quantity: 9, pricePaid: 77, at: now - 40 * DAY}]}}
  const out = ask(snapshot(), wire)
  assert.deepEqual([out.status, out.net_copper, out.ledger.status], ['unknown', null, 'nothing_recorded'])
  const mail = out.auctionMail
  assert.deepEqual([mail.paidCopper, mail.receivedCopper, mail.withoutPrice, mail.as_of], [1200, 9000, 1, iso(now - 60)])
  assert.deepEqual(mail.purchases.map(r => [r.item, r.name, r.quantity, r.pricePaid]), [[2589, 'Linen Cloth', 20, 1200], [2592, 'Wool Cloth', 5, null]])
  assert.deepEqual(mail.sales.map(r => [r.item, r.net]), [[8831, 9000]])
  assert.match(mail.note, /not all income/)
  assert.equal(ask(snapshot(dropped), live(totals)).auctionMail, undefined, 'Journalator has the full record')
  assert.equal(ask(snapshot(), live(undefined)).auctionMail, undefined)
})
