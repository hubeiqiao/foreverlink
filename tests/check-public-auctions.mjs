import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  AUCTION_ROW_LIMIT, readAuctionListings,
  AUCTION_RETRY, auctionFailure, AUCTION_HOUR, AUCTION_ROW_BYTES, auctionClient, auctionDemand, auctionSlot, auctionTargets, detectAuctionHouse, packAuctionRows,
  parseAuctionIndex, parseAuctionListings, summarizeAuctions, unpackAuctionSummary,
} from '../server/public-auctions.mjs'
import {marketDeadline, marketWithin, withPublicMarket} from '../server/public-market-results.mjs'

const now = Date.parse('2026-12-13T14:00:00Z')
const id = 'test-id', secret = 'test-secret'
const credentials = {BLIZZARD_CLIENT_ID: id, BLIZZARD_CLIENT_SECRET: secret}
const listing = (id, item, quantity, pricing, time_left = 'LONG') =>
  ({id, item: {id: item, extra: 'discard'}, quantity, time_left, ...pricing, seller: 'do-not-store'})

test('OAuth uses client credentials, caches until expiry and starts no requests without both secrets', async () => {
  let time = now
  const calls = []
  const client = auctionClient(credentials, async (url, init) => {
    calls.push([String(url), init])
    return Response.json({access_token: 'test-token', expires_in: 3600})
  }, () => time)
  assert.equal(auctionClient({BLIZZARD_CLIENT_ID: id}), null)
  assert.equal(await client.token(), 'test-token')
  assert.deepEqual(calls[0], ['https://oauth.battle.net/token', {
    method: 'POST', redirect: 'manual', signal: calls[0][1].signal,
    headers: {Authorization: 'Basic ' + btoa(id + ':' + secret), 'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'ForeverLink (+https://github.com/hubeiqiao/foreverlink)'},
    body: 'grant_type=client_credentials',
  }])
  time += AUCTION_HOUR / 2
  await client.token()
  assert.equal(calls.length, 1)
  time += AUCTION_HOUR / 2
  await client.token()
  assert.equal(calls.length, 2)
})

test('all supported regions validate reported IDs against the index names', () => {
  const auctions = [{id: 110, name: 'Alliance Auction House'}, {id: 111, name: {en_US: 'Alliance Auction House'}},
    {id: 117, name: 'Blackwater Auction House'}, {id: 114, name: 'Horde Auction House (Normal)'},
    {id: 116, name: 'Alliance Auction House'}, {id: 123, name: 'Alliance Auction House (Normal)'}]
  for (const region of ['eu', 'us', 'kr', 'tw']) {
    assert.deepEqual(parseAuctionIndex(region, {auctions}), {
      'normal/alliance': 111, 'normal/neutral': 117, 'normal/horde': 114, 'pvp/alliance': 110,
    })
    assert.equal(auctionSlot(region + '/normal/horde').mapping, region === 'eu' ? 'reported' : 'inferred')
  }
  assert.throws(() => parseAuctionIndex('eu', {houses: []}))
  assert.deepEqual(auctionDemand('EU', 'Horde'), ['eu/normal/horde', 'eu/normal/neutral'])
  assert.deepEqual(auctionDemand('KR', null), ['kr/normal/neutral'])
  assert.deepEqual(auctionDemand('CN', 'Horde'), [])
})

test('house detection needs a clear winner, fifteen overlaps, and contemporaneous snapshots', () => {
  const scan = {at: now, prices: Array.from({length: 20}, (_, i) => [i + 1, 100 + i])}
  const candidate = (key, matches, overlap = 20, observedAt = now) => ({key, observedAt,
    prices: scan.prices.slice(0, overlap).map(([item, price], i) => [item, i < matches ? price * 1.019 : price * 1.2])})
  const normal = candidate('eu/normal/alliance', 8)
  const pvp = candidate('eu/pvp/alliance', 19)
  assert.equal(detectAuctionHouse(scan, [normal, pvp]), pvp.key)
  assert.equal(detectAuctionHouse(scan, [candidate(normal.key, 19), pvp]), null)
  assert.equal(detectAuctionHouse(scan, [normal, candidate(pvp.key, 14, 14)]), null)
  assert.equal(detectAuctionHouse(scan, [normal, candidate(pvp.key, 20, 20, now - 4 * AUCTION_HOUR)]), null)
  assert.equal(detectAuctionHouse(scan, [candidate(normal.key, 17), pvp]), null)
})

test('a house that cannot be read or is stale does not block a decisive match with the others', () => {
  const scan = {at: now, prices: Array.from({length: 20}, (_, i) => [i + 1, 100 + i])}
  const candidate = (key, matches, observedAt = now) => ({key, observedAt,
    prices: scan.prices.map(([item, price], i) => [item, i < matches ? price : price * 1.2])})
  const normal = candidate('eu/normal/alliance', 3)
  const rp = {key: 'eu/rp/alliance', missing: true}
  const hardcore = candidate('eu/hardcore/alliance', 20, now - 5 * AUCTION_HOUR)
  assert.equal(detectAuctionHouse(scan, [normal, candidate('eu/pvp/alliance', 19), rp, hardcore]), 'eu/pvp/alliance')
  assert.equal(detectAuctionHouse(scan, [candidate('eu/pvp/alliance', 19), rp]), 'eu/pvp/alliance')
  // With houses unread, a weaker match is not enough.
  assert.equal(detectAuctionHouse(scan, [normal, candidate('eu/pvp/alliance', 14), rp]), null)
  assert.equal(detectAuctionHouse(scan, [normal, candidate('eu/pvp/alliance', 14)]), 'eu/pvp/alliance')
  assert.equal(detectAuctionHouse(scan, [rp, hardcore]), null)
})

test('both feeds merge prices while preserving commodity provenance and separate listing identities', async () => {
  const auctions = parseAuctionListings({id: 111, auctions: [listing(1, 42, 2, {buyout: 100})]}, 111)
  const commodities = parseAuctionListings({auctions: [listing(1, 42, 6, {unit_price: 10})]}, 111, true)
  const first = await summarizeAuctions([auctions, commodities], [], [], 'fixture-salt')
  assert.deepEqual(unpackAuctionSummary(first.items.get(42)), {
    minUnitPrice: 10, p25: 10, median: 10, totalQuantity: 8, listingCount: 2, removedQuantity: null, commodity: true,
  })
  const empty = parseAuctionListings({auctions: []}, 111, true)
  const next = await summarizeAuctions([auctions, empty], first.diffRows, [0, AUCTION_HOUR], 'fixture-salt')
  assert.equal(unpackAuctionSummary(next.items.get(42)).removedQuantity, 6)
  assert.equal(unpackAuctionSummary(next.items.get(42)).commodity, false)
})

test('quantiles use units, bid-only rows count as supply, and removals exclude possibly expired listings', async () => {
  const previous = parseAuctionListings({id: 111, auctions: [
    listing(1, 42, 2, {unit_price: 50, buyout: 800}),
    listing(2, 42, 6, {buyout: 60}),
    listing(3, 42, 1, {bid: 1}, 'SHORT'),
    listing(4, 43, 8, {buyout: 80}, 'MEDIUM'),
    listing(5, 44, 4, {buyout: 35}, 'VERY_LONG'),
  ]}, 111)
  const first = await summarizeAuctions([previous], [], [], 'fixture-salt')
  assert.deepEqual(unpackAuctionSummary(first.items.get(42)), {
    minUnitPrice: 10, p25: 10, median: 10, totalQuantity: 9, listingCount: 3, removedQuantity: null, commodity: false,
  })
  assert.equal(unpackAuctionSummary(first.items.get(44)).minUnitPrice, 8.75)
  assert.ok(!JSON.stringify(first.diffRows).match(/seller|do-not-store|extra|LONG/))
  assert.equal(typeof first.diffRows[0][0], 'string')
  const current = parseAuctionListings({id: 111, auctions: [listing(1, 42, 2, {unit_price: 50})]}, 111)
  const next = await summarizeAuctions([current], first.diffRows, [AUCTION_HOUR], 'fixture-salt')
  assert.equal(unpackAuctionSummary(next.items.get(42)).removedQuantity, 6)
  assert.equal(next.items.has(43), false)
  assert.deepEqual(unpackAuctionSummary(next.items.get(44)), {
    minUnitPrice: null, p25: null, median: null, totalQuantity: 0, listingCount: 0, removedQuantity: 4, commodity: false,
  })
  assert.throws(() => parseAuctionListings({id: 111}, 111))
  assert.throws(() => parseAuctionListings({id: 111, auctions: [{quantity: 5}]}, 111))
  assert.throws(() => parseAuctionListings({id: 112, auctions: []}, 111))
})

test('a feed is read as it arrives, whatever its size and wherever the network splits it', async () => {
  const bytes = new TextEncoder()
  const respond = (text, size) => {
    const data = bytes.encode(text)
    let at = 0
    return new Response(new ReadableStream({pull(stream) {
      if (at >= data.length) return stream.close()
      stream.enqueue(data.slice(at, at += size))
    }}))
  }
  const rows = [listing(1, 42, 2, {buyout: 100, note: '}],"auctions":[ \\"é亚\\\\'}), listing(2, 43, 1, {bid: 5}), listing(3, 42, 6, {unit_price: 10})]
  const doc = {_links: {self: {href: 'https://fixture.invalid/auctions/111'}}, id: 111, auctions: rows}
  for (const value of [doc, {auctions: rows, id: 111}, {id: 111, auctions: []}]) {
    for (const text of [JSON.stringify(value), JSON.stringify(value, null, 2)]) for (const size of [1, 7, 64, 1 << 16]) {
      assert.deepEqual(await readAuctionListings(respond(text, size), 111), parseAuctionListings(value, 111))
    }
  }
  const text = JSON.stringify(doc)
  const invalid = [/snapshot/, /snapshot/, /row/, /response/, /response/, /response/, /row/]
  for (const [i, bad] of [JSON.stringify({...doc, id: 112}), '{"id":111}', JSON.stringify({id: 111, auctions: [{quantity: 5}]}),
    text.slice(0, -2), text.slice(0, -40), '{"id":111,"auctions":[1,2]}', JSON.stringify({id: 111, auctions: [rows[0], rows[0]]})].entries()) {
    await assert.rejects(readAuctionListings(respond(bad, 32), 111), invalid[i], bad)
  }
  // The Normal houses of a busy region hold more than the 160,000 listings that were once the limit.
  const large = count => new Response(new ReadableStream({start(stream) {
    stream.enqueue(bytes.encode('{"id":111,"auctions":['))
    for (let i = 0; i < count; i += 1000) stream.enqueue(bytes.encode((i ? ',' : '') +
      Array.from({length: 1000}, (_, j) => JSON.stringify(listing(i + j + 1, 1 + j, 1, {buyout: 7}))).join(',')))
    stream.enqueue(bytes.encode(']}'))
    stream.close()
  }}))
  assert.equal((await readAuctionListings(large(200_000), 111)).length, 200_000 * 5)
  await assert.rejects(readAuctionListings(large(AUCTION_ROW_LIMIT + 1000), 111), error => auctionFailure(error) === 'too_many_rows')
})

test('a few unreadable listings are left out, and a feed that is mostly unreadable is refused with the field', async () => {
  const good = Array.from({length: 500}, (_, i) => ({id: i + 1, item: {id: 1 + i % 50}, quantity: 2, buyout: 20, time_left: 'LONG'}))
  const faults = [[{...good[0]}, 'duplicate'], [{...good[0], id: 900, time_left: 'NEW_WORD'}, 'time_left'],
    [{...good[0], id: 901, quantity: 0}, 'quantity'], [{...good[0], id: 902, item: {}}, 'item'], [{...good[0], id: 'x'}, 'id']]
  const both = async auctions => {
    const doc = {id: 111, auctions}, streamed = await readAuctionListings(new Response(JSON.stringify(doc)), 111)
    assert.deepEqual([...streamed], [...parseAuctionListings(doc, 111)])
    return streamed
  }
  assert.deepEqual([...await both([...good.slice(0, 250), ...faults.map(([row]) => row), ...good.slice(250)])], [...await both(good)])
  for (const [row, field] of faults) {
    const doc = {id: 111, auctions: [...good.slice(0, 50), row]}
    assert.throws(() => parseAuctionListings(doc, 111), error => auctionFailure(error) === 'invalid_row_' + field)
    await assert.rejects(readAuctionListings(new Response(JSON.stringify(doc)), 111), error => auctionFailure(error) === 'invalid_row_' + field)
  }
})

test('cron prioritizes oldest attempts, caps house attempts and excludes elapsed demand or backoff', () => {
  const eligible = Array.from({length: 18}, (_, i) => ({key: String(i).padStart(2, '0'), demandAt: now - i, triedAt: now - (i + 1) * AUCTION_HOUR}))
  const entries = [...eligible, {key: 'old', demandAt: now - 49 * AUCTION_HOUR},
    {key: 'retry', demandAt: now, retryAt: now + 1}, {key: 'same-hour', demandAt: now, triedAt: now - 1}]
  assert.deepEqual(auctionTargets(entries, now).map(row => row.key), Array.from({length: 16}, (_, i) => String(17 - i).padStart(2, '0')))
  // A failure stored with the earlier 12-hour wait is due again after two hours.
  const failed = {key: 'failed', demandAt: now, failures: 4, triedAt: now - 2 * AUCTION_HOUR, retryAt: now + 10 * AUCTION_HOUR}
  assert.deepEqual(auctionTargets([failed, {...failed, key: 'waiting', triedAt: now - AUCTION_HOUR},
    {...failed, key: 'unmapped', failures: 0}], now).map(row => row.key), ['failed'])
})

test('a wide read gets the time it needs, and a missing answer says whether it was late', async () => {
  const slow = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms))
  assert.equal(marketDeadline({items: [1]}), 750)
  assert.ok(marketDeadline({items: Array(4096).fill(1), sell: true}) >= 3000, 'flips compare thousands of items')
  assert.deepEqual([...await marketWithin(slow(5, [{house: 'faction'}]), 100)], [{house: 'faction'}])
  assert.equal((await marketWithin(slow(5, []), 100)).late, undefined)
  assert.equal((await marketWithin(slow(50, [{house: 'faction'}]), 5)).late, true)
  assert.equal((await marketWithin(Promise.reject(Error('fixture')), 100)).late, true)
})

test('a failing house is retried within two hours and a stale one says why', () => {
  // A run of failures must not leave players without prices for half a day.
  assert.equal(AUCTION_RETRY, 2 * AUCTION_HOUR)
  assert.equal(auctionFailure({status: 503}), 'http_503')
  assert.equal(auctionFailure({reason: 'older_snapshot'}), 'older_snapshot')
  assert.equal(auctionFailure(Error('Bearer do-not-store')), 'error', 'no vendor text is kept')
  assert.equal(auctionFailure(Error('Invalid Blizzard auction row')), 'invalid_row')
  assert.equal(auctionFailure(Error('Durable Object exceeded its memory limit and was reset.')), 'memory')
})

test('large snapshots split without skipping records or exceeding a DO row', () => {
  const rows = Array.from({length: 68_000}, (_, i) => [i + 1, [1234567, 1234567, 1234567, 100, 10, 1000]])
  const shards = packAuctionRows(rows, 256)
  assert.ok(shards.length > 1)
  assert.ok(shards.every(shard => Buffer.byteLength(shard.json) <= AUCTION_ROW_BYTES))
  assert.deepEqual(shards.flatMap(shard => JSON.parse(shard.json)), rows)
  assert.deepEqual([shards[0].first, shards.at(-1).last], [1, 68_000])
})

test('tool enrichment marks age and preserves a response that has no room for a quote', async () => {
  const input = {snapshot: {region: 'EU', characters: [{id: 'fixture-owner', faction: 'Horde'}]}, owner: 'fixture-owner'}
  const load = async () => [{house: 'faction', label: 'Horde · Normal', region: 'eu', mapping: 'reported', selection: 'assumed',
    observedAt: now - 4 * AUCTION_HOUR, fetchedAt: now - 4 * AUCTION_HOUR + 3000,
    current: {42: [50, 60, 70, 200, 4, 15]}, history: {}}]
  const result = data => ({structuredContent: data, content: [{type: 'text', text: JSON.stringify(data)}]})
  const price = result({item: 42})
  const resolve = base => withPublicMarket(base, 'price', {item: '42'}, input, null, load, now)
  const {publicMarket} = (await resolve(price)).structuredContent
  assert.equal(publicMarket.houses[0].label, 'Horde · Normal (assumed)')
  assert.equal(publicMarket.houses[0].ageHours, 4)
  assert.equal(publicMarket.houses[0].stale, true)
  assert.equal(publicMarket.houses[0].items[0].preferred, 'publicMarket')
  const crowded = result({item: 42, value: 'x'.repeat(23_800)})
  assert.equal(await resolve(crowded), crowded)
})

test('an assumed house tells the assistant how the player can get the house detected', async () => {
  const input = {snapshot: {region: 'EU', characters: [{id: 'fixture-owner', faction: 'Horde'}]}, owner: 'fixture-owner'}
  const quote = selection => async () => [{house: 'faction', label: 'Horde · Normal', region: 'eu', mapping: 'reported', selection,
    observedAt: now - AUCTION_HOUR, fetchedAt: now - AUCTION_HOUR, current: {42: [50, 60, 70, 200, 4, 15]}, history: {}}]
  const base = {structuredContent: {item: 42}, content: [{type: 'text', text: '{"item":42}'}]}
  const read = async selection =>
    (await withPublicMarket(base, 'price', {item: '42'}, input, null, quote(selection), now)).structuredContent.publicMarket
  const assumed = await read('assumed')
  assert.match(assumed.selectionNote, /Normal ruleset/)
  assert.match(assumed.selectionNote, /full auction house scan/)
  assert.equal((await read('detected from your scan')).selectionNote, undefined)
})

test('an own scan of the side’s house outranks quotes from an assumed public house', async () => {
  const scanAt = Math.floor((now - 2 * AUCTION_HOUR) / 1000)
  const items = Array.from({length: 20}, (_, i) => [100 + i, 1000, 1, 3, 1000])
  items.push([42, 400, 2, 12, 400])
  const live = {characters: {'fixture-owner': {sections: {ahScan: {eventTime: scanAt, data: {at: scanAt, items}}}}}}
  const input = {snapshot: {region: 'EU', characters: [{id: 'fixture-owner', faction: 'Horde'}]}, live, owner: 'fixture-owner'}
  let request
  const quote = (selection, price) => async args => {
    request = args
    return [{house: 'faction', label: 'Horde · Normal', region: 'eu', mapping: 'reported', selection,
      observedAt: now - AUCTION_HOUR, fetchedAt: now - AUCTION_HOUR, current: {42: [price, price, price, 200, 4, 15]}, history: {}}]
  }
  const base = {structuredContent: {item: 42}, content: [{type: 'text', text: '{"item":42}'}]}
  const read = async (selection, price) =>
    (await withPublicMarket(base, 'price', {item: '42'}, input, null, quote(selection, price), now)).structuredContent.publicMarket
  const assumed = await read('assumed', 1500)
  assert.ok(request.scans.faction.prices.length >= 15, 'the fresh scan is offered for detection')
  const [row] = assumed.houses[0].items
  assert.equal(row.preferred, 'ownScan')
  assert.equal(row.ownObservedAt, new Date(scanAt * 1000).toISOString())
  assert.equal(assumed.houses[0].ownScanAgrees, false)
  assert.match(assumed.selectionNote, /own scan/)
  assert.match(assumed.selectionNote, /different house/)
  const agreeing = await read('assumed', 400)
  assert.equal(agreeing.houses[0].items[0].preferred, 'ownScan')
  assert.equal(agreeing.houses[0].ownScanAgrees, true)
  // A detected house keeps the newer public observation.
  const detected = await read('detected from your scan', 400)
  assert.equal(detected.houses[0].items[0].preferred, 'publicMarket')
  assert.equal(detected.houses[0].ownScanAgrees, undefined)
})

test('an absent item retains its intraday minimum without a fabricated listing or measured interval', async () => {
  const {rollupAuctionDay} = await import('../server/public-auctions.mjs')
  const earlier = new Map([[7, [100, 150, 200, 20, 5, null, true]]])
  const absent = new Map()
  rollupAuctionDay(absent, earlier, AUCTION_HOUR)
  assert.deepEqual(absent.get(7), [[100, [0, 0, 1]]])
  const back = new Map([[7, [500, 600, 700, 20, 5, 0, true]]])
  rollupAuctionDay(back, absent, AUCTION_HOUR)
  assert.deepEqual(back.get(7)[7], [100, [0, 0, 1]])
  const next = new Map([[7, [450, 510, 600, 10, 4, 10, true]]])
  rollupAuctionDay(next, back, AUCTION_HOUR)
  assert.deepEqual(next.get(7)[7], [100, [10, AUCTION_HOUR, 2]])
})
