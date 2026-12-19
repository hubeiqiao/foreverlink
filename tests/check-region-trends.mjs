// Synthetic calendar series only. All prices are copper and day labels are UTC.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import * as prices from '../server/reference-prices.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {expandProvenance} from '../server/evidence.mjs'

const day = index => new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10)
const row = (index, marketValue, soldPerDay = 10) => ({day: day(index), marketValue, soldPerDay})
const series = Array.from({length: 31}, (_, i) => row(i, 100 + i))

test('calendar returns, population coefficient of variation and seven daily comparisons', () => {
  const metrics = prices.regionMetrics(series)
  assert.equal(metrics.change7d, 5.69)
  assert.equal(metrics.change30d, 30)
  assert.equal(metrics.volatility7d, 0.015748) // seven consecutive prices 124..130 have sigma 2
  assert.equal(metrics.positiveDays, 7)
  const flat = series.map((point, i) => row(i, 100))
  assert.deepEqual(prices.regionMetrics(flat), {change7d: 0, change30d: 0, volatility7d: 0, positiveDays: 0})
  flat.pop()
  assert.equal(prices.regionMetrics(flat).change30d, null)
  const gap = series.filter((_, i) => i !== 26)
  assert.deepEqual(prices.regionMetrics(gap), {change7d: 5.69, change30d: 30, volatility7d: null, positiveDays: null})
  assert.equal(prices.regionMetrics(series.filter((_, i) => i !== 23)).change7d, null)
  assert.deepEqual(prices.regionMetrics([]), {change7d: null, change30d: null, volatility7d: null, positiveDays: null})
})

test('a shift needs consecutive days, median price movement and volume confirmation', () => {
  const sample = (price, volume) => series.slice(0, 10).map((_, i) => i < 7 ? row(i, 100) : row(i, price, volume))
  const shift = sample(70, 18)
  shift[2].marketValue = 10000
  const copy = structuredClone(shift)
  assert.deepEqual(prices.structuralBreak(shift), {date: day(7), changePercent: -30})
  assert.deepEqual(shift, copy, 'the helper must not mutate the cache')
  assert.deepEqual(prices.structuralBreak(sample(130, 6)), {date: day(7), changePercent: 30})
  for (const rows of [[], shift.slice(1), sample(95, 20), sample(70, 10), sample(70, 11), sample(70, null),
    sample(0, 25), [...shift.slice(0, 9), row(10, 70, 18)], [...shift.slice(0, 9), shift[8]]]) {
    assert.equal(prices.structuralBreak(rows), null)
  }
})

// Use the same SQLite statements as both shared objects, with synthetic CSV downloads.
function fixture() {
  const docs = new Map(), metas = new Map()
  const events = {saves: 0, calls: 0, reads: 0, lookups: []}
  const db = new DatabaseSync(':memory:')
  const sql = {exec(statement, ...args) {
    const query = db.prepare(statement)
    if (/^(SELECT|WITH)/.test(statement)) {
      const rows = query.all(...args)
      return Object.assign(rows, {toArray: () => rows})
    }
    return query.run(...args)
  }}
  const count = () => db.prepare('SELECT count(*) AS n FROM reference_history').get().n
  const store = {
    meta: region => metas.get(region),
    mark: (region, meta) => metas.set(region, meta),
    save(region, json, meta, daily) {
      events.saves++
      prices.saveReferenceDay(sql, region, daily)
      docs.set(region, json)
      metas.set(region, meta)
    },
  }
  const refresh = async (i, {region = 'US', asOf = i, hour = '04', amount = 100 + i, ok = true, more = ''} = {}) => {
    const time = day(asOf) + 'T' + hour + ':00:00Z'
    const csv = 'itemId,marketValue,historical,avgSalePrice,saleRate,soldPerDay,updatedAt\n' +
      '123,' + amount + ',100,101,0.25,0.333,' + time + '\n' +
      '2,700,750,710,0,0,' + time + '\n' + '99,300,310,320,,,' + time + '\n' +
      '88,0,310,320,,,' + time + '\n' + more
    const fetchImpl = async () => { events.calls++; return new Response(csv, {status: ok ? 200 : 503}) }
    const outcome = await prices.refreshReferencePrices({store, fetchImpl, now: Date.parse(day(i)) + 12 * 3600_000,
      regions: [region], log: () => {}})
    return outcome[region]
  }
  const load = (region, ids) => {
    if (ids) {
      events.lookups.push(ids)
      return prices.readReferenceHistory(sql, region, ids)
    }
    events.reads++
    return docs.get(region)
  }
  const read = async (i, region = 'US', limit = 40, ids = [2, 77, 88, 99, 123, 1000, 18999]) => {
    const now = Date.parse(day(i)) + 13 * 3600_000
    const doc = await prices.cachedReference(region, load, now)
    const source = await prices.withReferenceHistory({region, doc, load, days: 7}, ids)
    return prices.referenceLookup(source, now / 1000, limit)
  }
  prices.clearReferenceCache()
  return {count, events, read, refresh, load, db}
}

async function refreshMixedSnapshot(csv, latest) {
  const now = Date.parse(latest)
  let meta, json, daily, attempts = 0, saves = 0
  const store = {meta:()=>meta, mark:(_,value)=>{meta=value},
    save:(_,text,value,packed)=>{json=text; meta=value; daily=packed; saves++}}
  const fetchImpl = async () => {attempts++; return new Response(csv)}
  const events = []
  for (let i=0; i<24; i++) {
    const result = await prices.refreshReferencePrices({store,fetchImpl,now:now+i*3600000,regions:['US'],log:()=>{}})
    if (result.US !== 'fresh') events.push([i,result.US])
  }
  assert.deepEqual(events,[[0,'stored'],[20,'unchanged']])
  assert.deepEqual([attempts,saves],[2,1])
  assert.ok(Buffer.byteLength(json)<=1_800_000)
  return {doc:JSON.parse(json), daily, bytes:Buffer.byteLength(json)}
}

test('256 singleton timestamps cannot crowd out a common observation near the storage cap', async () => {
  const latest = day(1)+'T04:00:00.000Z', start = Date.parse(day(0)+'T03:00:00Z')
  const at = i => i===30179 ? latest : new Date(start+Math.min(i,256)).toISOString()
  // A 1,799,783-byte absolute snapshot. The first 256 times are unique.
  const csv = 'itemId,marketValue,historical,avgSalePrice,saleRate,soldPerDay,updatedAt\n' +
    Array.from({length:30180},(_,i) =>
      [10000+i,123456,2345678,3456789,0.123,i<19074 ? 12.345 : 1.234,at(i)].join(',')).join('\n')
  const {doc,daily,bytes} = await refreshMixedSnapshot(csv,latest)
  assert.ok(bytes < 1_799_783)
  assert.deepEqual(doc.times,[start+256])
  assert.deepEqual([...daily.samples.keys()],[40179])
  const reader = prices.referenceLookup({region:'US',doc},Date.parse(latest)/1000)
  for (const i of [0,255,256,30178,30179]) assert.equal(reader.regionTrend(10000+i).as_of,at(i))
})

test('timestamp dictionaries never grow a snapshot with unique or break-even times', () => {
  const latest = day(1)+'T04:00:00.000Z', first = Date.parse(day(0))
  for (const times of [[first,first+1,first+2],[first,first]]) {
    const rows = [...times,Date.parse(latest)].map((t,i) => [i+1,100,110,99,0.2,3,new Date(t).toISOString()].join(','))
    const doc = prices.parseReferenceCsv('itemId,marketValue,historical,avgSalePrice,saleRate,soldPerDay,updatedAt\n'+rows.join('\n'))
    assert.equal(doc.times,undefined)
    assert.deepEqual(times.map((_,i)=>doc.items[i+1][5]),times)
  }
})

test('32,000 mixed-date items fit the snapshot cap without three-hour download retries', async () => {
  const earlier = day(0)+'T23:59:59.123Z', latest = day(1)+'T04:00:00.000Z'
  const now = Date.parse(latest)
  const csv = 'itemId,marketValue,historical,avgSalePrice,saleRate,soldPerDay,updatedAt\n' +
    Array.from({length:32000},(_,i) =>
      [10000+i,1234567,2345678,3456789,0.123,12.345,i ? earlier : latest].join(',')).join('\n')
  const {doc,daily} = await refreshMixedSnapshot(csv,latest)
  assert.equal(Object.keys(doc.items).length,32000)
  assert.deepEqual([...daily.samples.keys()],[10000])
  const reader = prices.referenceLookup({region:'US',doc},now/1000)
  assert.equal(reader.full(10000).as_of,latest)
  for (const id of [10001,41999]) {
    assert.equal(reader.regionTrend(id).as_of,earlier)
    assert.equal(reader.soldPerDay(id),12.345)
  }
  const legacy = {region:'US',updatedAt:latest,items:{1:[123,100,111,0.2,2,Date.parse(earlier)]}}
  assert.equal(prices.referenceLookup({region:'US',doc:legacy},now/1000).line(1).as_of,earlier)
})

test('S5 mixed-date CSV rows cannot manufacture daily prices, volume or freshness', async () => {
  const f = fixture()
  const at = day(0) + 'T01:00:00Z'
  for (let i = 0; i < 8; i++) {
    await f.refresh(i,{more:'77,120,100,100,0.3,4,' + at + '\n'})
  }
  const reader = await f.read(7)
  assert.deepEqual(reader.regionHistory(77, 35), [row(0,120,4)])
  const old = reader.regionTrend(77)
  assert.equal(old.as_of, new Date(at).toISOString())
  assert.equal(old.ageHours,180)
  assert.equal(old.stale,true)
  assert.equal(old.volatility7d,null)
  assert.equal(old.change7d,null)
  assert.equal(reader.full(77).as_of,old.as_of)
  assert.equal(reader.line(77).as_of,old.as_of)
  assert.equal(reader.regionTrend(123).positiveDays,7)
  assert.equal(reader.regionHistory(123,35).length,8)
  prices.clearReferenceCache()
})

test('35-day bounded history, regional isolation, one batch per new scan and no writes on read', async () => {
  const f = fixture()
  for (let i = 0; i < 39; i++) assert.equal(await f.refresh(i), 'stored')
  assert.equal(await f.refresh(38), 'fresh')
  assert.equal(f.events.calls, 39)
  assert.equal(f.events.saves, 39)
  assert.equal(f.count(), 3)
  assert.equal(await f.refresh(38, {region: 'EU', amount: 50}), 'stored')
  const writes = f.db.prepare('SELECT total_changes() AS n').get().n
  const reader = await f.read(38)
  assert.deepEqual(reader.regionHistory('123', 7), Array.from({length: 7}, (_, j) => row(32 + j, 132 + j, 0.333)))
  assert.equal(reader.regionHistory(123, 30).length, 30)
  assert.equal(reader.regionHistory(123, 99).length, 35)
  assert.deepEqual(reader.regionHistory(123, 0), [])
  assert.deepEqual(reader.regionHistory(2, 1), [row(38, 700, 0)])
  assert.deepEqual(reader.regionHistory(99, 1), [row(38, 300, null)])
  assert.deepEqual(reader.regionHistory(88, 1), [])
  assert.deepEqual(reader.regionHistory(9999, 1), [])
  assert.equal(reader.regionTrend(123).change7d, 5.34)
  assert.equal(reader.regionTrend(123).change30d, 27.78)
  assert.equal(reader.full(123).trend.positiveDays, 7)
  assert.deepEqual(reader.full(123).history, reader.regionHistory(123, 7))
  const capped = await f.read(38, 'US', 1)
  assert.equal(capped.regionHistory(123, 7).length, 7)
  assert.deepEqual(capped.regionHistory(2, 7), [])
  assert.equal(capped.summary().items, 1)
  assert.deepEqual((await f.read(38, 'EU')).regionHistory(123, 35), [row(38, 50, 0.333)])
  assert.equal(f.events.reads, 2)
  assert.equal(f.events.lookups.length, 3)
  assert.equal(f.db.prepare('SELECT total_changes() AS n').get().n, writes)
  prices.clearReferenceCache()
})

test('duplicate, older and failed scans cannot manufacture dates or overwrite a newer scan', async () => {
  const f = fixture()
  assert.equal(await f.refresh(0), 'stored')
  assert.equal(await f.refresh(1, {asOf: 0}), 'unchanged')
  assert.equal(await f.refresh(2, {ok: false}), 'failed')
  assert.equal(await f.refresh(3), 'stored')
  assert.equal(await f.refresh(4, {asOf: 1}), 'unchanged')
  assert.equal(f.events.saves, 2)
  const reader = await f.read(4)
  assert.deepEqual(reader.regionHistory(123, 3), [row(3, 103, 0.333)])
  assert.deepEqual(reader.regionHistory(123, 7), [row(0, 100, 0.333), row(3, 103, 0.333)])
  assert.equal(reader.regionTrend(123).volatility7d, null)
  assert.equal(await f.refresh(42), 'stored')
  assert.equal(f.count(), 3, 'prune by calendar age even after a long outage')
  prices.clearReferenceCache()
})

test('a corrected day replaces one point, a missing item leaves a gap, and a future file cannot lock the cache', async () => {
  const f = fixture()
  await f.refresh(0)
  await f.refresh(1, {asOf: 0, hour: '17', amount: 222, more: '77,120,100,100,0.3,4,' + day(0) + 'T17:00:00Z\n'})
  assert.equal(f.count(), 4)
  await f.refresh(2)
  const reader = await f.read(2)
  assert.deepEqual(reader.regionHistory(123, 7), [row(0, 222, 0.333), row(2, 102, 0.333)])
  assert.equal(reader.regionTrend(77), null)
  assert.deepEqual(reader.regionHistory(77, 7), [row(0, 120, 4)])
  assert.equal(await f.refresh(3, {asOf: 43}), 'failed')
  assert.equal(await f.refresh(4), 'stored')
  assert.equal(f.count(), 4)
  assert.equal(await f.refresh(34), 'stored')
  assert.deepEqual((await f.read(34)).regionHistory(77, 35), [row(0, 120, 4)])
  assert.equal(await f.refresh(35), 'stored')
  assert.equal(f.count(), 3, 'remove the entire index row when the last sample expires')
  assert.deepEqual(f.load('US', [77]), {})
  prices.clearReferenceCache()
})

test('packed history bounds worst-case files and preserves large values without unsigned wrapping', async () => {
  const f = fixture()
  const time = day(0) + 'T04:00:00Z'
  const more = Array.from({length: 18000}, (_, i) => (i + 1000) + ',50,51,49,0.01,1,' + time + '\n').join('')
  assert.equal(await f.refresh(0, {amount: 5_000_000_000, more}), 'stored')
  const reader = await f.read(0)
  assert.deepEqual(reader.regionHistory(123, 1), [row(0, 5_000_000_000, 0.333)])
  assert.equal(reader.regionTrend(18999).marketValue, 50, 'the history cap never trims current prices')
  assert.deepEqual(reader.regionHistory(18999, 1), [])
  assert.equal(f.count(), 16384)
  assert.deepEqual(reader.regionHistory(1000, 1), [row(0, 50, 1)])
  prices.clearReferenceCache()
})

test('economy history carries dated evidence through the real MCP result without a bulk price table', async () => {
  const f = fixture()
  for (let i = 0; i < 32; i++) await f.refresh(i)
  const now = Date.parse(day(31)) + 13 * 3600_000
  const doc = await prices.cachedReference('US', f.load, now)
  const input = assembleState({region: 'US', characters: [{id: 'fixture'}], markets: {}}, null, null,
    {referencePrices: await prices.withReferenceHistory({region: 'US', doc, load: f.load, days: 30}, [123])})
  const response = callTool('price_history', {item: '123', days: 30}, input, now / 1000)
  const ref = expandProvenance(response.structuredContent).regionReference
  assert.equal(ref.history.length, 30)
  assert.equal(ref.history[0].as_of, day(2))
  assert.equal(ref.history[0].src, 'TradeSkillMaster')
  assert.equal(ref.history.at(-1).marketValue, 131)
  assert.equal(ref.trend.as_of, doc.updatedAt)
  assert.equal(ref.trend.change30d, 29.7)
  assert.equal(ref.trend.positiveDays, 7)
  assert.deepEqual(JSON.parse(response.content[0].text), response.structuredContent)
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 48 * 1024)
  prices.clearReferenceCache()
})

test('S6 60-day house histories keep their newest prices ahead of optional regional detail', () => {
  const end = Date.parse('2026-12-19T12:00:00Z'), last = Math.floor(end / 86400_000)
  const doc = {updatedAt:new Date(end).toISOString(),items:{123:[120,110,100,0.5,4]}}
  const history = {123:[last-34,...Array.from({length:35},(_,i)=>[100000+i,123.456]).flat()]}
  const read = (amount, regional) => {
    const rows = Array.from({length:60},(_,i)=>[last-59+i,amount+i,amount+120+i,12345])
    const snapshot = {region:'US',characters:[{id:'fixture',market:'test'}],markets:{},auctionHistory:{test:{123:rows}}}
    const live = {currentCharacter:'fixture',characters:{fixture:{sections:{}}},
      priceHistory:{fixture:{faction:{123:rows},neutral:{123:rows}}}}
    const referencePrices = {region:'US',doc,...(regional ? {days:60,history} : {})}
    const result = callTool('price_history',{item:'123',days:60},assembleState(snapshot,live,null,{referencePrices}),end/1000)
    assert.ok(Buffer.byteLength(JSON.stringify(result))+1024 <= 48*1024)
    assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent)
    return expandProvenance(result.structuredContent)
  }
  const base = read(12345678,false)
  assert.equal(base.series.faction.days.length,60)
  for (const amount of [12345678,12345678901234]) {
    const out = read(amount,true)
    for (const key of ['faction','neutral','house-unknown']) {
      const dates = out.series[key].days.map(r=>r.day)
      assert.equal(dates.at(-1),'2026-12-19')
      assert.deepEqual(dates,[...dates].sort())
      if (amount===12345678) assert.equal(dates.length,60)
    }
    if (out.regionReference?.history?.length) assert.equal(out.regionReference.history.at(-1).day,'2026-12-19')
  }
})

test('a 50-candidate history request uses one bounded RPC, outside the isolate cache and display cap', async () => {
  const f = fixture()
  const extra = Array.from({length: 100}, (_, i) => (1000 + i) + ',50,51,49,0.01,1,' + day(0) + 'T04:00:00Z\n').join('')
  await f.refresh(0, {more: extra})
  const now = Date.parse(day(0)) + 13 * 3600_000
  const doc = await prices.cachedReference('US', f.load, now)
  const source = {region: 'US', doc, load: f.load}
  const cheap = prices.referenceLookup(source, now / 1000)
  assert.equal(cheap.regionTrend(123).vsHistoricalPercent, 0)
  assert.deepEqual(f.events.lookups, [])
  const ids = Array.from({length: 50}, (_, i) => 1000 + i)
  const selected = await prices.withReferenceHistory(source, [...ids, 1001, null, 'bad', 0, -1])
  assert.deepEqual(f.events.lookups, [ids])
  assert.deepEqual(Object.keys(selected.history).map(Number), ids)
  assert.equal((await prices.cachedReference('US', f.load, now)).history, undefined)
  assert.equal(source.history, undefined)
  const reader = prices.referenceLookup(selected, now / 1000)
  assert.deepEqual(reader.regionHistory(1001, 7), [row(0, 50, 1)])
  assert.deepEqual(reader.regionHistory(1050, 7), [])
  const many = Array.from({length: 100}, (_, i) => 1000 + i)
  assert.equal(Object.keys(await f.load('US', many)).length, 64, 'shared object enforces its own limit')
  assert.equal(Object.keys((await prices.withReferenceHistory(source, many)).history).length, 64)
  assert.equal(f.events.lookups.at(-1).length, 64)
  const failed = await prices.withReferenceHistory({...source, load: () => { throw Error('offline') }}, ids)
  assert.equal(prices.referenceLookup(failed, now / 1000).regionTrend(123).vsHistoricalPercent, 0)
  prices.clearReferenceCache()
})
