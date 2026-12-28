// Every full scan of the player's own is kept for seven days (server/scan-history.mjs). Synthetic uploads only.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {A1, B, B1, T0, X, account, capture, items, save, section} from './namesake-fixture.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {SCAN_BYTES, findItem, packScan, scanItems, scanPoints} from '../server/scan-history.mjs'

const DAY = 86400, ORE = 2770, BAR = 2840, other = 'aaaaaaaa-cccccccc'
const text = value => JSON.stringify(value)
const iso = at => new Date(at * 1000).toISOString()
const minute = at => iso(at).slice(0, 16) + 'Z'
const houses = {faction: 'ahScan', neutral: 'ahScanNeutral'}
// A quick scan has the lowest price and all units. A listing scan also has the units at the lowest price and the levels.
const quick = (id, price, units) => [id, price, 0, units, price]
const listing = (id, price, at, units) => [id, price, at, units, price, [[price, at], [price + 5, units - at]]]
const scan = (at, rows, house = 'faction') => ({[houses[house]]: section(at, {at, market: house, items: rows})})
const upload = (stamp, scans, id = X) => ({version: 1, generation: stamp * 1000, scans: {[id]: scans}, priceHistory: {}})
const plain = (at, more) => capture({since: at - 60, at, ...more})
const send = async (f, at, rows, house, now = at + 5) => assert.equal((await f.market(upload(at + 1, scan(at, rows, house)), now))?.rejected, undefined)
const ask = (f, at, args) => f.ask(at, 'price_history', {item: String(ORE), ...args})
const stored = async (f, at) => (await f.run({sql: 'SELECT owner, house, at FROM scan_history ORDER BY owner, house, at', at}))[0]

test('three full scans in one day are three points, and a repeated upload adds none', async () => {
  const f = account()
  await f.live(plain(T0))
  for (const [i, price] of [[1, 120], [2, 95], [3, 140]]) await send(f, T0 + i * 3600, [quick(ORE, price, 40 + i), quick(BAR, 9, 1)])
  const again = upload(T0 + 3 * 3600 + 1, scan(T0 + 3 * 3600, [quick(ORE, 140, 43), quick(BAR, 9, 1)]))
  await f.market(again, T0 + 3 * 3600 + 30)
  await f.run({path: '/live/market', doc: again, at: T0 + 3 * 3600 + 60, restart: true})
  const out = await ask(f, T0 + 3 * 3600 + 90, {days: 1})
  assert.deepEqual(out.series.faction.scans.rows, [[minute(T0 + 3600), 120, 41], [minute(T0 + 7200), 95, 42], [minute(T0 + 10800), 140, 43]])
  assert.equal(out.series.faction.scans.since, iso(T0 + 3600))
  assert.equal(out.series.faction.scans.next, undefined)
  assert.equal(out.scanRecord.columns.length, 3)
  assert.equal(out.scanRecord.keptDays, 7)
  // One day has no daily line, so the scans are drawn.
  assert.deepEqual(out.visual.charts[0].rows.map(row => row[1]), [0.01, 0.01, 0.01])
  // The other house was never visited, so no walk there is asked for.
  assert.doesNotMatch(text(out.playerSteps ?? {}), /auction_scan/)
  assert.match(out.series.neutral.scans.next, /Recording starts with the next full scan/)
  assert.equal((await stored(f, T0 + 11000)).length, 3)
})

test('an older scan that arrives late is its own point and replaces nothing', async () => {
  const f = account()
  await f.live(plain(T0))
  await send(f, T0 + 7200, [quick(ORE, 95, 42)])
  // A second computer: a newer document with an older scan.
  assert.ok(!(await f.market(upload(T0 + 7400, scan(T0 + 1800, [quick(ORE, 130, 40)])), T0 + 7401))?.rejected)
  const out = await ask(f, T0 + 7500)
  assert.deepEqual(out.series.faction.scans.rows.map(row => row[1]), [130, 95])
  assert.equal(out.series.faction.newestScan.at, iso(T0 + 7200))
  // An older document is refused as before, and what is refused is not recorded.
  assert.ok((await f.market(upload(T0 + 3601, scan(T0 + 3600, [quick(ORE, 120, 41)])), T0 + 7600)).rejected)
  assert.equal((await stored(f, T0 + 7601)).length, 2)
})

test('scans are deleted after seven days, with an upload or without one', async () => {
  const f = account(), start = T0 - 9 * DAY
  await f.live(plain(start))
  for (const day of [0, 1, 6.9]) await send(f, start + day * DAY + 60, [quick(ORE, 100 + Math.floor(day), 5)])
  assert.equal((await stored(f, start + 6.95 * DAY)).length, 3)
  await send(f, start + 7.5 * DAY, [quick(ORE, 107, 5)])
  assert.deepEqual((await stored(f, start + 7.5 * DAY)).map(row => row.at), [1, 6.9].map(day => start + day * DAY + 60).concat(start + 7.5 * DAY))
  assert.deepEqual((await ask(f, start + 8 * DAY + 120, {days: 60})).series.faction.scans.rows.map(row => row[1]), [106, 107])
  // No upload any more. A cold start or the alarm removes the rest.
  await f.run({ask: 'live_status', at: start + 15 * DAY, restart: true})
  assert.deepEqual(await stored(f, start + 15 * DAY), [])
})

test('while syncing is paused for China the recorded scans stay readable, and no new scan is asked for', async () => {
  const f = account()
  await f.live({...plain(T0), region: 'CN'})
  await send(f, T0 + 60, [quick(ORE, 120, 41)])
  const [{text: paused}] = await f.run({full: 'price_history', args: {item: String(ORE)}, paused: true, at: T0 + 100})
  const {scans} = JSON.parse(paused).series.faction
  assert.deepEqual(scans.rows, [[minute(T0 + 60), 120, 41]])
  assert.match(scans.next, /Syncing is paused/)
  assert.doesNotMatch(paused, /run a full scan/)
})

test('each house keeps its own series, and the period limits both', async () => {
  const f = account()
  await f.live(plain(T0 - 3 * DAY))
  const at = T0 - 2 * DAY - 100
  await f.market(upload(at + 1, {...scan(at, [quick(ORE, 100, 1)]), ...scan(at + 60, [quick(ORE, 300, 2)], 'neutral')}), at + 65)
  await send(f, T0, [quick(ORE, 110, 3)])
  let out = await ask(f, T0 + 60)
  assert.deepEqual([out.series.faction.scans.rows.length, out.series.neutral.scans.rows], [2, [[minute(at + 60), 300, 2]]])
  assert.match(out.series.neutral.scans.next, /Only one scan in this period.*neutral auction house now,/)
  assert.match(text(out.playerSteps), /auction_scan/)
  out = await ask(f, T0 + 60, {days: 1, house: 'neutral'})
  assert.deepEqual([out.series.neutral.scans.rows, out.series.faction], [[], undefined])
  assert.match(out.series.neutral.scans.next, /ask for more days/)
  assert.equal(out.series.neutral.scans.since, iso(at + 60))
  assert.match((await ask(f, T0 + 60, {house: 'neutral', lang: 'zh'})).playerSteps.procedures.find(row => row.id === 'auction_scan').goal, /扫描拍卖行/)
})

test('an item missing from a scan is told apart from no scan, and units mean the same in quick and listing scans', async () => {
  const f = account()
  await f.live(plain(T0))
  await send(f, T0 + 3600, [quick(ORE, 120, 41)])
  assert.match((await ask(f, T0 + 3700)).series.faction.scans.next, /about an hour after the last one/)
  await send(f, T0 + 7200, [quick(BAR, 9, 1)])
  await send(f, T0 + 10800, [listing(ORE, 100.25, 3, 44)])
  const {scans} = (await ask(f, T0 + 11000)).series.faction
  assert.deepEqual(scans.rows.map(row => row.slice(1)), [[120, 41], [null, 0], [100.25, 44]])
  assert.match(scans.why, /did not list the item/)
})

test('an account without a record says so, never that the price stood still', async () => {
  const f = account()
  await f.live(plain(T0))
  await send(f, T0 + 60, [quick(ORE, 120, 41)])
  // As stored by a version without the record.
  await f.run({sql: 'DELETE FROM scan_history', at: T0 + 70})
  const out = await ask(f, T0 + 100)
  const {scans} = out.series.faction
  assert.deepEqual([scans.rows, scans.since, out.series.faction.latest.copper], [[], null, 120])
  assert.match(scans.next, /Recording starts with the next full scan, and earlier scans cannot be recovered.*No \/reload is needed/)
  assert.match(scans.why, /unknown, not an unchanged price/)
  assert.ok(out.playerSteps.procedures.some(row => row.id === 'auction_scan'))
  assert.doesNotMatch(text([scans, out.scanRecord]), /terminal|command|\bupdate/i)
  // Other price answers never open the record.
  await f.run({sql: 'DROP TABLE scan_history', at: T0 + 120})
  assert.equal((await f.ask(T0 + 121, 'price', {item: String(ORE)})).history.args.view, 'history')
})

const playA = (since, at, more) => capture({since, at, equip: items('A'), owner: {token: A1, siblings: [B1]}, ...more})
const playB = (since, at, more) => capture({since, at, equip: items('B'), owner: {token: B1, siblings: [A1]}, ...more})

for (const cold of [false, true]) test('held scans are recorded when their login is proven, each under its own character' + (cold ? ', restarting between uploads' : ''), async () => {
  const f = account({cold})
  await f.live(playA(T0, T0 + 60))
  // B logs in and scans three times. The helper sends every scan before anybody asks.
  for (const [i, price] of [[1, 210], [2, 220], [3, 230]]) {
    assert.deepEqual(await f.market(upload(T0 + i * 1000 + 1, scan(T0 + i * 1000, [quick(ORE, price, i)])), T0 + i * 1000 + 5), {held: true})
  }
  const before = await ask(f, T0 + 3100)
  assert.deepEqual(before.series.faction.scans.rows, [])
  assert.match(before.series.faction.scans.next, /being matched to its character/)
  assert.ok((await f.live(playB(T0 + 500, T0 + 3200))).checkpoint)
  assert.deepEqual((await stored(f, T0 + 3201)).map(row => [row.owner, row.at]), [1, 2, 3].map(i => [B, T0 + i * 1000]))
  assert.deepEqual((await ask(f, T0 + 3210)).series.faction.scans.rows.map(row => row[1]), [210, 220, 230])
  assert.deepEqual((await ask(f, T0 + 3210, {id: X})).series.faction.scans.rows, [], 'the namesake sees none of them')
  // The document arrives once more, now with a proven owner.
  await f.market(upload(T0 + 3001, scan(T0 + 3000, [quick(ORE, 230, 3)])), T0 + 3300)
  assert.equal((await stored(f, T0 + 3301)).length, 3)
})

test('a scan from before a namesake was known is withdrawn with the rest of its uploads', async () => {
  const f = account()
  await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), owner: {token: A1}}))
  await send(f, T0 + 50, [quick(ORE, 100, 1)])
  await send(f, T0 + 900, [quick(ORE, 200, 2)])
  assert.equal((await stored(f, T0 + 910)).length, 2)
  await f.live(playB(T0 + 800, T0 + 960))
  assert.deepEqual((await stored(f, T0 + 961)).map(row => [row.owner, row.at]), [[X, T0 + 50]])
})

test('a refused scan and a scan from the future are not recorded', async () => {
  const f = account()
  await f.live(playA(T0, T0 + 60))
  await f.live(playB(T0 + 100, T0 + 160))
  assert.ok((await f.market(upload(T0 + 170, scan(T0 + 50, [quick(ORE, 100, 1)])), T0 + 171)).rejected)
  assert.deepEqual(await stored(f, T0 + 172), [])
  // A clock an hour ahead: the time is corrected as before, and repeating the upload adds no point.
  const g = account()
  await g.live(plain(T0))
  for (const delay of [5, 65, 125.4]) await g.market(upload(T0 + 3600 + delay, scan(T0 + 3600, [quick(ORE, 100, 1)])), T0 + delay + delay / 100)
  const rows = await stored(g, T0 + 200)
  assert.equal(rows.length, 1)
  assert.ok(rows[0].at <= T0 + 6)
})

test('another character keeps its own scans, and shares them only for the same auction house', async () => {
  const f = account()
  const snapshot = (at, id, market) => ({...save({at, player: at}), characters: [{id, name: id === X ? 'Oak' : 'Elm', job: 'MAGE', level: 30, copper: 1,
    ...(market ? {auctionMarket: market, market: 'fixture-prices'} : {})}]})
  await f.save(snapshot(T0, X, 'house-one'), T0 + 1)
  await f.live(plain(T0 + 10))
  await send(f, T0 + 100, [quick(ORE, 100, 1)])
  for (const [i, market] of ['house-two', 'house-one'].entries()) {
    const at = T0 + 1000 * (i + 1)
    await f.save(snapshot(at, other, market), at + 1)
    await f.live(capture({id: other, since: at, at: at + 10}))
    assert.deepEqual((await ask(f, at + 20)).series.faction.scans.rows.map(row => row[1]), i ? [100] : [], market)
  }
  assert.deepEqual((await stored(f, T0 + 3000)).map(row => row.owner), [X])
  assert.deepEqual((await ask(f, T0 + 3001, {id: X})).series.faction.scans.rows.map(row => row[1]), [100])
})

test('a scan of a character that is not active yet is recorded after the switch', async () => {
  const f = account()
  await f.live(plain(T0 + 60))
  const elm = at => capture({id: other, since: T0 + 100, at, job: 'DRUID', level: 20})
  await f.live(elm(T0 + 150))
  assert.deepEqual(await f.market(upload(T0 + 201, scan(T0 + 200, [quick(ORE, 100, 1)]), other), T0 + 202), {held: true})
  assert.ok((await f.live(elm(T0 + 400))).checkpoint)
  assert.deepEqual((await stored(f, T0 + 401)).map(row => [row.owner, row.at]), [[other, T0 + 200]])
})

test('a week of hourly scans at both houses fits in one answer, and more than that says what is left out', async () => {
  const f = account(), start = T0 - 7 * DAY + 600
  await f.live(plain(start - 60))
  const ops = []
  for (let hour = 0; hour < 168; hour++) {
    const at = start + hour * 3600, rows = [quick(ORE, 1000000 + hour * 12345, 100000 + hour)]
    ops.push({path: '/live/market', doc: upload(at + 61, {...scan(at, rows), ...scan(at + 60, rows, 'neutral')}), at: at + 65})
  }
  await f.run(...ops)
  const now = start + 168 * 3600 - 1800
  const daily = Array.from({length: 60}, (_, i) => [Math.floor(now / DAY) - 59 + i, 1234567, 1234567, 123456])
  await f.market({...upload(now, {}), priceHistory: {[X]: {faction: {[ORE]: daily}, neutral: {[ORE]: daily}}}}, now + 1)
  for (const days of [undefined, 1, 7, 60]) {
    const [full] = await f.run({full: 'price_history', args: {item: String(ORE), days}, at: now + 5})
    assert.ok(full.bytes + 1024 <= 48 * 1024, days + ' days: ' + full.bytes)
    const {series} = JSON.parse(full.text)
    for (const house of ['faction', 'neutral']) assert.equal(series[house].scans.rows.length, days === 1 ? 24 : 168)
    console.log(`answer for ${days ?? 14} days: ${full.bytes} bytes, daily rows ${series.faction.days.length}`)
  }
  await f.run(...ops.slice(-160).map(({doc: {scans: {[X]: {ahScan: {data}}}}}, i) => {
    const at = data.at + 900
    return {path: '/live/market', doc: upload(now + 10 + i, scan(at, [quick(ORE, i === 40 ? 5 : 1000, 7)])), at: now + 11 + i}
  }))
  const {scans} = (await ask(f, now + 300)).series.faction
  assert.equal(scans.rows.length, 168)
  assert.ok(scans.notShown > 100 && scans.notShownNote.includes(String(scans.notShown)))
  assert.equal(Math.min(...scans.rows.map(row => row[1])), 5, 'the lowest price stays')
  assert.deepEqual(scans.rows.map(row => row[0]), scans.rows.map(row => row[0]).sort())
})

test('past the storage limit older scans are thinned, new ones are always kept, and the answer says so', async () => {
  const f = account()
  await f.live(plain(T0 - DAY))
  const pad = Math.floor(SCAN_BYTES / 40)
  await f.run({sql: `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 41)
    INSERT INTO scan_history SELECT '${X}', 'faction', ${T0 - 2 * DAY} + i * 600, 0, NULL, zeroblob(${pad}) FROM n`, at: T0})
  await send(f, T0 + 60, [quick(ORE, 200, 9)])
  const [{total}] = (await f.run({sql: 'SELECT sum(length(data)) AS total FROM scan_history', at: T0 + 70}))[0]
  assert.ok(total <= SCAN_BYTES, String(total))
  const {scans} = (await ask(f, T0 + 80)).series.faction
  assert.equal(scans.rows.at(-1)[1], 200)
  assert.match(scans.thinned, /deleted to save storage/)
})

test('the packed form keeps every price and unit', () => {
  const rows = [[1, 1, 1], [127, 0.5, 128], [128, null, 7], [300000, 33.33, 0], [300001, 9999999999, 200000000]]
  const bytes = packScan(rows)
  for (const [id, lowest, units] of rows) assert.deepEqual(findItem(bytes, id), [lowest, units])
  for (const id of [2, 129, 299999, 300002]) assert.equal(findItem(bytes, id), undefined)
  // Older scans keep rows by item ID, with or without a buyout.
  assert.deepEqual(scanItems({prices: {5: [80, 20], 6: [70, 3, 9, 70]}, ref: [[7, 60, 4]], items: [[8, 50, 0, 6, 50], [0, 1, 1, 1, 1]]}),
    [[5, null, 20], [6, 70, 9], [7, null, 4], [8, 50, 6]])
  const paused = scanPoints({read: () => ({since: null, rows: []})}, 5, ['faction'], {now: T0, days: 14, paused: true, scanned: () => true, step: () => 'STEP'})
  assert.match(paused.houses.faction.next, /paused/)
  assert.doesNotMatch(paused.houses.faction.next, /STEP|run a full scan/)
})

test('public market prices leave the scan points and their next step in place', async () => {
  const at = T0 - 3600, hourly = [3, 2, 1, 0].map(h => [(at - h * 3600) * 1000, 40, 40, 60, 100, 9, 2, false])
  const daily = Array.from({length: 14}, (_, i) => [(at - i * DAY) * 1000, 40, 40, 60, 100, 9, 2, false])
  const market = name => ({house: name, region: 'us', selection: 'detected from your scan', mapping: 'reported', label: name, observedAt: at * 1000, fetchedAt: at * 1000,
    complete: true, current: {[ORE]: [40, 40, 60, 100, 9, 2, false]}, history: {[ORE]: {hourly, daily}}})
  const section = {source: 'general.log', eventTime: T0 - 60}
  const answer = async points => {
    const live = {currentCharacter: 'fixture', region: 'US', priceHistory: {}, characters: {fixture: {sections: {
      player: {...section, data: {level: 60, faction: 'Alliance', money: 1}}, ahScan: {...section, data: {at: T0 - 60, market: 'faction', items: [quick(ORE, 120, 41)]}}}}}}
    const rows = Array.from({length: points}, (_, i) => [T0 - 60 - (points - 1 - i) * 3600, 1000000 + i, 100000])
    const input = assembleState({region: 'US', characters: [{id: 'fixture', context: {}, level: 60, faction: 'Alliance'}]}, live, null,
      {scanRecord: {read: () => ({since: rows[0][0], rows})}})
    const args = {item: String(ORE)}
    const result = await withPublicMarket(callTool('price_history', args, input, T0), 'price_history', args, input, null, async () => ['faction', 'neutral'].map(market), T0 * 1000)
    assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 48 * 1024)
    return JSON.parse(result.content[0].text)
  }
  const one = await answer(1)
  assert.ok(one.publicMarket)
  assert.match(one.series.faction.scans.next, /run a full scan/)
  assert.ok(one.playerSteps.procedures.some(row => row.id === 'auction_scan'))
  const full = await answer(168)
  assert.ok(full.publicMarket)
  for (const house of ['faction', 'neutral']) assert.equal(full.series[house].scans.rows.length, 168)
})

test('a scan that waits for its login goes after seven days too, also when nothing arrives any more', async () => {
  const f = account(), start = T0 - 9 * DAY
  const waiting = async at => (await f.run({sql: "SELECT count(*) AS n FROM live WHERE k GLOB 'w*' AND v <> ''", at}))[0][0].n
  await f.live(playA(start, start + 60))
  assert.deepEqual(await f.market(upload(start + 1001, scan(start + 1000, [quick(ORE, 210, 1)])), start + 1005), {held: true})
  assert.deepEqual(await f.market(upload(start + 3 * DAY + 1, scan(start + 3 * DAY, [quick(ORE, 220, 2)], 'neutral')), start + 3 * DAY + 5), {held: true})
  await f.run({ask: 'live_status', at: start + 6 * DAY, restart: true})
  assert.ok(await waiting(start + 6 * DAY))
  // The second scan must not extend the life of the first.
  await f.run({ask: 'live_status', at: start + 7.5 * DAY, restart: true})
  const [rows] = await f.run({sql: "SELECT v FROM live WHERE k GLOB 'w*' ORDER BY k", at: start + 7.5 * DAY})
  const kept = JSON.parse(rows.map(row => row.v).join(''))
  assert.deepEqual(Object.values(kept.doc.scans).map(Object.keys), [['ahScanNeutral']])
  await f.run({ask: 'live_status', at: start + 10.5 * DAY, restart: true})
  assert.equal(await waiting(start + 10.5 * DAY), 0)
})
