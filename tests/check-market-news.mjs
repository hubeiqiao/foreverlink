import assert from 'node:assert/strict'
import {cachedMarketNews, clearMarketNewsCache, marketBasis, marketChanges, refreshNews, relevantNews} from '../server/forever-news.mjs'

const now = Date.parse('2026-12-19T12:00:00Z')
const period = 30 * 60_000
const title = 'WoW: Forever Hotfixes'
const post = (n, cooked = '<ul><li>Alchemy update.</li></ul>') => ({
  id: 1000 + n, post_number: n, created_at: '2026-12-18T09:00:00Z', staff: true, cooked,
})
const topic = (region, count, first = post(1)) => ({
  id: region === 'EU' ? 639885 : 2403040, title,
  post_stream: {
    stream: Array.from({length: count}, (_, i) => 1001 + i),
    posts: [first, ...Array.from({length: 19}, (_, i) => ({...post(i + 2), staff: false}))],
  },
})

async function run(doc, {region = 'US', state = {}, at = now, page, robots = ''} = {}) {
  const requests = [], batches = [], writes = []
  const base = 'https://' + region.toLowerCase() + '.forums.blizzard.com'
  const cache = await refreshNews({region, state, now: at,
    save: cache => writes.push(JSON.stringify(cache).length),
    fetcher: async (url, {headers}) => {
      const {pathname, searchParams} = new URL(url)
      requests.push(url)
      if (pathname === '/robots.txt') return new Response(robots)
      if (pathname.endsWith('/search.json')) return Response.json({topics: [{id: doc.id, title}]})
      if (pathname.endsWith('/t/' + doc.id + '.json')) {
        if (headers['If-None-Match'] === '"topic"') return new Response(null, {status: 304})
        return Response.json(doc, {headers: {ETag: '"topic"'}})
      }
      if (pathname.endsWith('/t/' + doc.id + '/posts.json')) {
        const ids = searchParams.getAll('post_ids[]').map(Number)
        batches.push(ids)
        if (page) return page(ids, headers)
        return Response.json({post_stream: {posts: ids.map(id => post(id - 1000))}})
      }
      return Response.json({})
    }})
  assert.ok(requests.every(url => url.startsWith(base + '/')))
  return {cache, batches, requests, writes}
}

for (const region of ['US', 'EU']) {
  const doc = topic(region, 29)
  const small = await run(doc, {region, robots: 'User-agent: *\nDisallow: /en/wow/search\nDisallow: /en/wow/g'})
  assert.deepEqual(small.batches, [doc.post_stream.stream.slice(20)])
  assert.equal(small.cache.posts.length, 10)
  assert.equal(small.writes.length, small.requests.length + 1)
  assert.equal((await run(doc, {region, state: small.cache, at: now + 1000})).requests.length, 0)

  const long = topic(region, 65)
  long.post_stream.stream.push(1064, 1001, 0, 'bad')
  const {cache, batches} = await run(long, {region})
  assert.deepEqual(batches.flat().sort((a, b) => a - b), long.post_stream.stream.slice(20, 65))
  assert.ok(batches.every(ids => ids.length <= 20))
  assert.equal(cache.posts.length, 46)
}

// A missed page must be retried even if the topic would otherwise return 304.
const doc = topic('US', 29)
const partial = await run(doc, {page: () => new Response(null, {status: 503})})
assert.equal(partial.cache.posts.length, 1)
const retried = await run(doc, {state: partial.cache, at: now + period})
assert.equal(retried.cache.posts.length, 10)
assert.deepEqual((await run(doc, {state: retried.cache, at: now + 2 * period})).batches, [])
const blocked = await run(topic('US', 90), {page: () => new Response(null, {status: 429, headers: {'Retry-After': '3600'}})})
assert.equal(blocked.batches.length, 1)
assert.equal(blocked.cache.blockedUntil, now + 3600_000)
assert.deepEqual((await run(doc, {robots: 'User-agent: *\nDisallow: /en/wow/t/2403040/posts.json'})).batches, [])

// Continue a long stream across scheduled runs without persisting the stream or its bodies.
const huge = topic('US', 145)
const round1 = await run(huge)
assert.equal(round1.batches.length, 3)
assert.ok(round1.batches[0].includes(1145))
const round2 = await run(huge, {state: round1.cache, at: now + period})
const round3 = await run(huge, {state: round2.cache, at: now + 2 * period})
assert.deepEqual([...round1.batches, ...round2.batches, ...round3.batches].flat().sort((a, b) => a - b),
  huge.post_stream.stream.slice(20))
assert.equal(round3.cache.posts.length, 126)
assert.ok(!JSON.stringify(round3.cache).includes('post_stream'))
assert.deepEqual((await run(huge, {state: round3.cache, at: now + 3 * period})).batches, [])

// Eight active topics compete for the same two extra batches. Count attempts,
// checkpoints and the additional backoff checkpoint if the final page is throttled.
for (const throttle of [false, true]) {
  let requests = 0, saves = 0, pages = 0
  const topics = Array.from({length: 12}, (_, i) => [9000 + i, 'Forever'])
  await refreshNews({region: 'US', state: {topics}, now, save: () => saves++,
    fetcher: async url => {
      requests++
      if (url.endsWith('/robots.txt')) return new Response('')
      const match = url.match(/\/t\/(\d+)\.json$/)
      if (match) return Response.json({...huge, id: Number(match[1])})
      if (url.includes('/posts.json?')) {
        pages++
        if (throttle && pages === 10) return new Response(null, {status: 429})
        return Response.json({post_stream: {posts: []}})
      }
      return Response.json({})
    }})
  assert.deepEqual([requests, pages, saves], [22, 10, throttle ? 24 : 23])
}
console.log('Bounded US/EU Discourse pagination, retries and rate limits passed.')

const flask = 'Fixture Flask now requires 20 Gromsblood (was 30) and 6 Stonescale Oil (was 10).'
const harvest = 'The average number of herbs harvested per node has been increased by 100%. Rare quest resources are excluded.'
const bonus = 'High-level herbs (Gromsblood, Test Leaf, and Dreamfoil) have a 1–3% chance to also contain 1 bonus Test Lotus.'
const dated = (date, section, notes) => `<hr><p><strong>${date}</strong></p>
  <p><strong>Professions</strong></p><ul><li><strong>${section}</strong>
  <ul>${notes.map(text => '<li>' + text + '</li>').join('\n')}</ul></li></ul>`
const cooked = [
  '<h2><a class="anchor" href="#hotfixes"></a>Hotfixes</h2>',
  dated('December 17, 2026', 'Reagents', [harvest, bonus, '<em>Developers’ notes: extra context.</em>']),
  '<p><strong>Classes</strong></p><ul><li>Example Spell now lasts 30 minutes (was 5 minutes).</li></ul>',
  dated('December 11, 2026', 'Alchemy', [
    flask.replace('Fixture Flask', '<a href="/item">Fixture Flask</a>'),
    'Test Elixir now requires 3 Dreamfoil (was 4) and a Crystal Vial (was Imbued Vial).',
    'Unlisted Elixir now requires a Crystal Vial (was Imbued Vial).',
    'Test Potion now requires 1 Tester&rsquo;s Tears (was 2).',
    'All stat-increase Elixirs with a 30-minute duration have had their duration increased to 1 hour. Exceptions are unchanged.',
    'Winterfall Firewater and Distilled Firewater now last 30 minutes (was 20 minutes).',
    'Other recipe adjustments are pending.',
  ]),
  '<blockquote>' + dated('December 18, 2026', 'Alchemy', ['Quoted now requires 2 Herb (was 3).']) + '</blockquote>',
  dated('December 25, 2026', 'Alchemy', ['Future now requires 2 Herb (was 3).']),
  dated('November 18, 2026', 'Alchemy', ['Older now requires 2 Herb (was 3).']),
  dated('October 1, 2026', 'Alchemy', ['Expired now requires 2 Herb (was 3).']),
].join('\n')
const first = {...post(1, cooked), created_at: '2026-09-01T00:00:00Z', updated_at: '2026-12-19T09:00:00Z'}
const db = {items: {51: {n: 'Fixture Flask'}, 52: {n: 'Gromsblood'}, 53: {n: "Tester's Tears"}},
  names: {items: {54: 'Crystal Vial', 55: 'Imbued Vial', 56: 'Test Lotus', 57: 'Test Leaf', 58: 'Test Leaf'}}}
const read = (cache, options = {}) => marketChanges({cache, now, db, itemNames: {59: 'Dreamfoil'}, ...options})
const page = ids => Response.json({post_stream: {posts: [
  post(21, dated('December 11, 2026', 'Alchemy', [flask])), // mirror of the running document
  post(22, '<h2>December 16, 2026</h2><h3>Alchemy</h3><h4>Reagents</h4><ul><li>Reply now requires 2 Herbs (was 4).</li></ul>'),
  {...post(23, dated('December 17, 2026', 'Alchemy', ['Fake now requires 8 Herbs (was 9).'])), staff: false},
  post(900, dated('December 17, 2026', 'Alchemy', ['Unrequested now requires 3 Herbs (was 5).'])),
].filter(p => ids.includes(p.id) || p.id === 1900)}})

for (const region of ['US', 'EU']) {
  const running = topic(region, 29, first)
  const {cache} = await run(running, {region, page})
  const original = JSON.stringify(cache)
  const rows = read(cache, {region})
  assert.ok(cache.market.length > 0)
  assert.ok(!original.includes('class="anchor"') && !original.includes('Expired now'))
  assert.ok(rows.every(r => r.region === region && r.as_of === r.date && r.source === 'blizzard-forums'))
  assert.equal(rows.length, 15)
  assert.equal(rows[0].date, '2026-12-17')
  assert.equal(rows.at(-1).date, '2026-12-11')
  assert.equal(rows.find(r => r.item === 'Reply').section, 'Alchemy / Reagents')
  assert.ok(rows.find(r => r.item === 'Reply').url.endsWith('/22'))
  const cuts = read(cache, {region, items: [51]})
  assert.equal(cuts.length, 2)
  assert.ok(cuts.every(r => r.kind === 'reagent_quantity' && r.item === 'Fixture Flask' && r.itemId === 51 &&
    r.section === 'Professions / Alchemy' && r.raw === flask && r.date === '2026-12-11' &&
    r.url === `https://${region.toLowerCase()}.forums.blizzard.com/en/wow/t/${running.id}/1`))
  assert.deepEqual(cuts.map(r => [r.reagent, r.reagentId, r.old, r.new, r.ratio]),
    [['Gromsblood', 52, 30, 20, 20 / 30], ['Stonescale Oil', 13423, 10, 6, 0.6]])
  assert.equal(read(cache, {region, items: ["TESTER'S TEARS"]})[0].reagentId, 53)
  const swaps = read(cache, {region, items: [55]})
  assert.equal(swaps.length, 2)
  assert.ok(swaps.every(r => r.kind === 'reagent_swap' && r.old === 'Imbued Vial' && r.new === 'Crystal Vial' &&
    r.reagent === r.new && r.oldReagentId === 55 && r.reagentId === 54 && r.ratio === null))
  assert.equal(swaps[1].itemId, null)
  assert.equal(read(cache, {region, items: [59], professions: ['ALCHEMY']})[0].ratio, 0.75)
  const durations = rows.filter(r => r.kind === 'duration')
  assert.deepEqual(durations.map(r => [r.item, r.old, r.new, r.unit, r.ratio]), [
    ['All stat-increase Elixirs', 1800, 3600, 'seconds', 2],
    ['Winterfall Firewater', 1200, 1800, 'seconds', 1.5],
    ['Distilled Firewater', 1200, 1800, 'seconds', 1.5],
  ])
  const supply = read(cache, {region, professions: ['Herbalism']})
  assert.equal(supply.length, 4)
  assert.ok(supply.every(r => r.kind === 'supply'))
  assert.deepEqual([supply[0].item, supply[0].old, supply[0].new, supply[0].ratio, supply[0].raw],
    ['herbs', null, null, 2, harvest])
  const bonuses = read(cache, {region, items: [56]})
  assert.deepEqual(bonuses.map(r => [r.item, r.itemId]), [['Gromsblood', 52], ['Test Leaf', null], ['Dreamfoil', 59]])
  assert.ok(bonuses.every(r => r.bonusItem === 'Test Lotus' && r.bonusQuantity === 1 &&
    r.chancePercent.join('-') === '1-3' && r.ratio === null && r.raw === bonus))
  assert.equal(rows.filter(r => r.kind === 'other').length, 1)
  assert.equal(read(cache, {region, since: '2026-12-12'}).length, 5)
  assert.equal(read(cache, {region, since: '2026-11-18'}).length, 16)
  assert.deepEqual(read(cache, {region: region === 'EU' ? 'US' : 'EU'}), [])
  assert.deepEqual(read(cache, {region, professions: ['Blacksmithing']}), [])
  // Recipe changes reach a Mage who has no profession. The running post leaves them to the reply.
  assert.deepEqual(relevantNews(cache, {characters: [{id: 'fixture', job: 'mage'}]}, {}, 'fixture', now / 1000).changes
    .map(row => [row.url.split('/').at(-1), row.changes[0].text]), [['21', flask], ['22', 'Reply now requires 2 Herbs (was 4).']])
  assert.equal(JSON.stringify(cache), original)
}

// Existing journal-only cache entries can have an ETag but no market records yet.
const legacy = {endpoints: {'/en/wow/t/2403040.json': {etag: '"topic"', attemptedAt: now - period}}}
const migrated = await run(topic('US', 20, first), {state: legacy})
assert.equal(read(migrated.cache, {items: [51]}).length, 2)
const edited = {...first, cooked: dated('December 11, 2026', 'Alchemy', [flask.replace('20 Gromsblood', '15 Gromsblood')])}
const corrected = await run(topic('US', 20, edited), {state: {...migrated.cache, endpoints: {}}, at: now + period})
assert.equal(read(corrected.cache).length, 2)
assert.equal(read(corrected.cache)[0].ratio, 0.5)
const many = dated('December 18, 2026', 'Alchemy', Array.from({length: 600}, (_, i) =>
  'Synthetic ' + i + ' now requires 3 Material (was 6).'))
const bounded = await run(topic('US', 20, post(1, many)))
assert.ok(bounded.cache.market.length > 0 && bounded.cache.market.length <= 256)
assert.ok(JSON.stringify(bounded.cache.market).length <= 96 * 1024)
assert.deepEqual(read(bounded.cache, {now: now + 61 * 86400_000}), [])
console.log('Dated market notes, catalog IDs, filters, edits and storage bounds passed.')

// Compact market-only seed for a cold or journal-only installation.
const cold = marketChanges({now, region: 'US'})
assert.ok(cold.some(r => r.kind === 'reagent_quantity' && r.date === '2026-12-11' && r.reagentId === 13423))
assert.ok(cold.some(r => r.kind === 'supply' && r.date === '2026-12-17' && r.ratio === 2))
assert.ok(cold.every(r => r.url.endsWith('/2403040/1') && r.as_of === r.date))
const european = marketChanges({now, region: 'EU'})
assert.equal(european.length, cold.length)
assert.ok(european.every(r => r.url === 'https://eu.forums.blizzard.com/en/wow/t/639885/1' && r.region === 'EU'))
assert.deepEqual(marketChanges({now, region: 'CN'}), [])
assert.deepEqual(marketChanges({now, since: '2026-12-18'}), [])
assert.deepEqual(read({market: []}), []) // an edited, empty document supersedes the seed

// Some blue posts put a second profession label in the previous profession's list.
const flat = dated('December 11, 2026', 'Engineering', [
  'New schematic.', 'Leatherworking', 'Test Hide now requires 2 Test Leather (was 5).',
])
const flatCache = (await run(topic('US', 20, post(1, flat)))).cache
assert.equal(read(flatCache, {professions: ['Leatherworking']})[0].section, 'Professions / Leatherworking')
assert.equal(read(flatCache, {professions: ['Engineering']}).length, 1)
const invalid = dated('2026-11-31', 'Alchemy', [flask]) + dated('December 16, 2026', 'Alchemy', [
  'Recipe without a baseline now requires 2 Herbs (was 0).',
])
const guarded = (await run(topic('US', 20, post(1, invalid)))).cache
assert.equal(read(guarded).length, 1)
assert.equal(read(guarded)[0].ratio, null)
assert.deepEqual(read(guarded, {items: [null]}), [])
console.log('Offline market seed and flat profession headings passed.')

// The craft memo holds only public regional notes, including an explicit
// empty correction. No journal posts, validators or account context.
{
  const url = 'https://us.forums.blizzard.com/en/wow/t/2403040/1'
  const marketCheckedAt = {[url]:now}
  let reads = 0
  const load = async region => {
    reads++
    if (reads===3) throw Error('offline')
    return JSON.stringify({market:reads===1 ? [{region,url}] : [],marketCheckedAt,
      posts:[{title:'Synthetic journal'}],checkedAt:now,endpoints:{test:true}})
  }
  clearMarketNewsCache()
  assert.equal(await cachedMarketNews('CN',load,now),null)
  const ttl = 5*60000
  const first = await cachedMarketNews('US',load,now)
  assert.deepEqual(first,{market:[{region:'US',url}],marketCheckedAt})
  assert.equal(await cachedMarketNews('US',load,now+ttl-1),first)
  assert.equal(reads,1)
  const refreshed = await cachedMarketNews('US',load,now+ttl)
  assert.deepEqual(refreshed,{market:[],marketCheckedAt})
  assert.equal(reads,2)
  const unavailable = await cachedMarketNews('US',load,now+2*ttl)
  assert.deepEqual(unavailable,{...refreshed,marketUnavailable:true})
  assert.equal(await cachedMarketNews('US',load,now+2*ttl+1),unavailable)
  assert.equal(reads,3,'a failed refresh must not create a request storm')
  const bundled = marketChanges({region:'EU',now})
  assert.ok(bundled.length)
  for (const raw of [null,undefined,'','   ','null','{}',JSON.stringify({posts:[{title:'Legacy'}],checkedAt:now})]) {
    clearMarketNewsCache()
    let loads = 0
    const initial = async () => { loads++; return raw }
    const fallback = await cachedMarketNews('EU',initial,now)
    assert.equal(marketBasis(fallback,'EU'),'bundled_official_notes')
    assert.deepEqual(marketChanges({cache:fallback,region:'EU',now}),bundled)
    assert.equal(fallback.posts,undefined)
    assert.equal(await cachedMarketNews('EU',initial,now+ttl-1),fallback)
    assert.equal(loads,1)
    const current = await cachedMarketNews('EU',async () => ({market:[]}),now+ttl)
    assert.deepEqual(marketChanges({cache:current,region:'EU',now}),[])
  }
  clearMarketNewsCache()
  console.log('Market memo caches bundled fallbacks for five minutes and retains corrections on transient failure.')
}
