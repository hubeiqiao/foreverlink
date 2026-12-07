import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { basename, dirname, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { Miniflare } = require(process.env.FOREVER_MINIFLARE || 'miniflare')
const site = 'https://forever.example'
const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'
const owner = 'a'.repeat(40)
const write = 'b'.repeat(40)
const fixture = { savedUTC: {}, characters: [{ id: 'test', job: 'HUNTER' }], markets: {} }
const bundle = resolve(process.argv[2])
const mf = new Miniflare({
  modules: [
    {type: 'ESModule', path: resolve(dirname(bundle), 'inspect-live.mjs'), contents: `
      import worker, { LiveState as Base } from ${JSON.stringify('./' + basename(bundle))}
      export default worker
      export class LiveState extends Base {
        writes() { return this.ctx.storage.sql.exec('SELECT total_changes() AS n').one().n }
        seedLegacy(doc) {
          const sql = this.ctx.storage.sql
          sql.exec('DELETE FROM live')
          sql.exec("INSERT INTO live (k, v) VALUES ('000000', ?)", JSON.stringify(doc))
        }
      }
    `},
    {type: 'ESModule', path: bundle},
  ],
  compatibilityDate: '2025-06-01', modulesRoot: dirname(bundle), kvNamespaces: ['DATA', 'OAUTH_KV'],
  durableObjects: { LIVE: { className: 'LiveState', useSQLite: true } },
  bindings: { OAUTH_ORIGIN: site, OWNER_TOKEN: owner, WRITE_TOKEN: write },
})
const get = (path, options) => mf.dispatchFetch(site + path, { redirect: 'manual', ...options })
const post = (path, data, headers = {}, method = 'POST') => get(path, {
  method, body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', ...headers },
})
try {
  const protectedResponse = await get('/mcp')
  assert.equal(protectedResponse.status, 401)
  assert.match(protectedResponse.headers.get('WWW-Authenticate'), /oauth-protected-resource\/mcp/)
  assert.equal((await (await get('/.well-known/oauth-protected-resource/mcp')).json()).resource, site + '/mcp')
  assert.equal((await (await get('/.well-known/oauth-authorization-server')).json()).issuer, site)
  const register = redirect => post('/register', {redirect_uris: [redirect], token_endpoint_auth_method: 'none'})
  assert.equal((await register('https://elsewhere.example')).status, 400)
  const registered = await register(callback)
  assert.equal(registered.status, 201)
  const { client_id } = await registered.json()
  const verifier = 'q'.repeat(54)
  const query = new URLSearchParams({
    client_id, redirect_uri: callback, response_type: 'code', scope: 'mcp:read', state: 'test-state',
    resource: site + '/mcp', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  const auth = '/authorize?' + query
  assert.equal((await get(auth)).status, 200)
  const authorize = (key, origin = site) => get(auth, {
    method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({owner: key}),
  })
  assert.equal((await authorize('invalid')).status, 403)
  assert.equal((await authorize(owner, 'https://elsewhere.example')).status, 403)
  const authorized = await authorize(owner)
  assert.equal(authorized.status, 302)
  const redirect = new URL(authorized.headers.get('Location'))
  assert.equal(redirect.searchParams.get('state'), 'test-state')
  assert.equal(redirect.searchParams.get('iss'), site)
  const exchange = code_verifier => get('/token', {
    method: 'POST',
    body: new URLSearchParams({grant_type: 'authorization_code', client_id, redirect_uri: callback,
      resource: site + '/mcp', code: redirect.searchParams.get('code'), code_verifier}),
  })
  assert.equal((await exchange('z'.repeat(54))).status, 400)
  const tokens = await exchange(verifier)
  assert.equal(tokens.status, 200)
  const { access_token, refresh_token } = await tokens.json()
  assert.ok(refresh_token)
  const authHeaders = {Authorization: 'Bearer ' + access_token}
  assert.equal((await post('/snapshot', fixture, authHeaders, 'PUT')).status, 401)
  assert.equal((await post('/snapshot', fixture, {Authorization: 'Bearer ' + write}, 'PUT')).status, 204)
  const response = await post('/mcp', {jsonrpc:'2.0', id:1, method:'tools/call', params:{name:'summary'}}, authHeaders)
  assert.equal(response.status, 200)
  assert.equal(JSON.parse((await response.json()).result.content[0].text).characters[0].job, 'HUNTER')
  const liveState = { version: 1, region: 'US', currentCharacter: 'test', heartbeat: { at: Date.now() / 1000, gameRunning: true },
    characters: { test: { sections: { quests: { data: { count: 0, quests: [] }, eventTime: Date.now() / 1000, observedAt: Date.now() / 1000, source: 'general.log' } },
      recipes: {}, events: [], errors: [], unavailable: {} } } }
  assert.equal((await post('/live', liveState, authHeaders, 'PUT')).status, 401)
  assert.equal((await post('/live', { version: 2 }, {Authorization: 'Bearer ' + write}, 'PUT')).status, 400)
  assert.equal((await post('/live', liveState, {Authorization: 'Bearer ' + write}, 'PUT')).status, 204)
  if (process.argv.includes('--large-scan')) {
    const items = Array.from({length: 7000}, (_, i) => [i + 1, 12345678, 23456, 123456, 23456789,
      Array.from({length: 5}, (_, level) => [12345678 + level, 23456])])
    const at = Math.floor(liveState.heartbeat.at), day = Math.floor(at / 86400)
    const marketDoc = {version: 1, scans: {test: {}}, priceHistory: {test: {faction: {7000: [[day, 12345678, 23456789, 123456]]}}}}
    for (const [key, market] of [['ahScan', 'faction'], ['ahScanNeutral', 'neutral']]) {
      marketDoc.scans.test[key] = {eventTime: at, data: {at, market, items, ref: []}}
    }
    const bytes = Buffer.byteLength(JSON.stringify(marketDoc))
    assert.ok(bytes > 1 << 20)
    const writeHeaders = {Authorization: 'Bearer ' + write}
    const putMarket = (body, headers = writeHeaders) => post('/live/market', body, headers, 'PUT')
    const emptyMarket = {version: 1, scans: {}, priceHistory: {}}
    assert.equal((await putMarket(emptyMarket, authHeaders)).status, 401)
    assert.equal((await putMarket({...emptyMarket, version: 2})).status, 400)
    assert.equal((await putMarket({...emptyMarket, scans: null})).status, 400)
    assert.equal((await putMarket({...marketDoc, padding: '海'.repeat(1 << 20)})).status, 413)
    const ns = await mf.getDurableObjectNamespace('LIVE')
    const stub = ns.get(ns.idFromName('owner'))
    const rpc = {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'price_history', arguments: {item: 7000}}}
    const readPrices = async () => (await (await post('/mcp', rpc, authHeaders)).json()).result.structuredContent
    const legacyScan = {eventTime: at, data: {at, market: 'faction', items: [items.at(-1)], ref: []}}
    const legacy = structuredClone(liveState)
    legacy.characters.test.sections.ahScan = legacyScan
    legacy.priceHistory = marketDoc.priceHistory
    await stub.seedLegacy(legacy)
    assert.equal((await readPrices()).series.faction.latest.lowest, 12345678)
    assert.equal((await post('/live', liveState, writeHeaders, 'PUT')).status, 204)
    const migrated = await readPrices()
    assert.equal(migrated.series.faction.latest.lowest, 12345678)
    assert.equal(migrated.series.faction.days[0].lowest, 12345678)

    assert.equal((await putMarket(marketDoc)).status, 204)
    const before = await stub.writes()
    liveState.heartbeat.at += 60
    assert.equal((await post('/live', liveState, writeHeaders, 'PUT')).status, 204)
    assert.equal(await stub.writes() - before, 2, 'heartbeat deletes and inserts only the one state row')
    assert.equal((await putMarket(marketDoc)).status, 204)
    assert.equal(await stub.writes() - before, 2, 'identical market retries write no rows')

    const result = await readPrices()
    assert.equal(result.series.faction.latest.lowest, 12345678)
    assert.equal(result.series.neutral.latest.depth.length, 5)
    assert.equal(result.series.faction.days[0].lowest, 12345678)

    const beforeScan = await stub.writes()
    const faction = marketDoc.scans.test.ahScan
    faction.data.items = [...items.slice(0, -1), [7000, 12000000, 23456, 23456, 12000000, [[12000000, 23456]]]]
    faction.data.at++
    faction.eventTime++
    marketDoc.priceHistory.test.faction[7000][0][1] = 12000000
    assert.equal((await putMarket(marketDoc)).status, 204)
    const scanWrites = await stub.writes() - beforeScan
    assert.ok(scanWrites > 2, 'new scan replaces market rows')
    assert.equal((await readPrices()).series.faction.latest.lowest, 12000000)
    console.log(`Large market: two 7000-item scans (${bytes} bytes). Heartbeat changed 2 rows, new scan changed ${scanWrites} rows.`)
  }
  const listed = await (await post('/mcp', {jsonrpc:'2.0', id:2, method:'tools/list'}, authHeaders)).json()
  assert.deepEqual(listed.result.tools.map(t => t.name), ['summary', 'character', 'price', 'live_status', 'quests', 'professions', 'dungeon_log', 'reputation', 'talents', 'vendor_flips', 'my_auctions', 'price_history', 'craft_plan', 'quest_chain', 'gear_upgrades', 'upgrade_per_gold', 'net_worth', 'income', 'attunements', 'reputation_plan', 'next_steps', 'farm_report', 'whoami', 'loadout_audit', 'raid_ready', 'my_combat', 'pvp_status'])
  assert.ok(listed.result.tools.every(t => t.description.includes('whoami')))
  const auctions = await (await post('/mcp', {jsonrpc:'2.0', id:7, method:'tools/call', params:{name:'my_auctions'}}, authHeaders)).json()
  assert.deepEqual(auctions.result.structuredContent.listings, [])
  const quests = await (await post('/mcp', {jsonrpc:'2.0', id:3, method:'tools/call', params:{name:'quests', arguments:{}}}, authHeaders)).json()
  assert.equal(quests.result.structuredContent.count, 0)
  assert.equal(quests.result.structuredContent.status, 'known')
  const questdb = {source: 't', quests: {1: {n: 'Only Quest', l: 10}}, npcs: {}, objects: {}, items: {},
    gear: {version: 1, items: {9: ['测试项链', 3, 61, 1, 4, 0, 'Neck', '任务奖励|海加尔山', 1, 0]}, rank: {}}}
  assert.equal((await post('/questdb', questdb, authHeaders, 'PUT')).status, 401)
  assert.equal((await post('/questdb', {x: 1}, {Authorization: 'Bearer ' + write}, 'PUT')).status, 400)
  assert.equal((await post('/questdb', questdb, {Authorization: 'Bearer ' + write}, 'PUT')).status, 204)
  const chain = await (await post('/mcp', {jsonrpc:'2.0', id:4, method:'tools/call', params:{name:'quest_chain', arguments:{quest: 'only'}}}, authHeaders)).json()
  assert.equal(chain.result.structuredContent.target.name, 'Only Quest')
  const gearOut = await (await post('/mcp', {jsonrpc:'2.0', id:5, method:'tools/call', params:{name:'gear_upgrades', arguments:{id: 'test'}}}, authHeaders)).json()
  assert.equal(gearOut.result.structuredContent.status, 'unknown') // gear stored, but no equipment for this character
  assert.match(gearOut.result.structuredContent.reason, /equipment/)
  const at = Math.floor(Date.now() / 1000) - 10
  const headers = {Authorization: 'Bearer ' + write}
  const farmEvent = (key, eventTime, kind, data) => ({key, eventTime, kind, data})
  const farm = {id: 'test', events: [
    farmEvent('zone', at - 300, 'location', {zone: 'Test Field'}),
    farmEvent('loot', at - 300, 'moneyLoot', {copper: 10000}),
    farmEvent('death', at, 'death', {}),
    farmEvent('expired', at - 15 * 86400, 'moneyLoot', {copper: 9000000}),
    farmEvent('oversize', at, 'location', {zone: '测'.repeat(800)}),
  ]}
  const encounter = {key: '1:9:123', id: 1, instance: 'Test Dungeon', encounter: 'Test Boss',
    eventTime: at, start: at - 20, duration: 20, damage: 1100, petDamage: 400, deaths: 1, abilities: [], sourceGUID: 'Private-GUID'}
  const combat = {id: 'test', encounters: [encounter, {...encounter, key: 'old', eventTime: at - 15 * 86400}]}
  liveState.characters.test.sections.stats = {eventTime: at, data: {rangedCrit: 25}}
  liveState.characters.test.sections.pvp = {eventTime: at, data: {rank: 3}}
  liveState.characters.test.sections.macros = {eventTime: at, data: {items: [{id: 1, name: 'Test', body: '/cast Test'}]}}
  for (const doc of [{...liveState, farm, combat}, {...liveState, farm, combat}, liveState]) {
    assert.equal((await post('/live', doc, headers, 'PUT')).status, 204)
  }
  const call = async (name, args = {}) => (await (await post('/mcp',
    {jsonrpc: '2.0', id: 8, method: 'tools/call', params: {name, arguments: args}}, authHeaders)).json()).result
  const farmResult = (await call('farm_report')).structuredContent
  assert.equal(farmResult.sample.minutes, 5)
  assert.deepEqual(farmResult.sessions.map(s => [s.copper.rawLoot, s.deaths]), [[10000, 1]])
  assert.equal(farmResult.upgrade_per_gold.status, 'unknown')
  const char = JSON.parse((await call('character', {id: 'test'})).content[0].text)
  assert.equal(char.live.stats.rangedCrit, 25)
  assert.equal(char.live.macros, undefined)
  assert.equal(JSON.parse((await call('character', {id: 'test', includeLoadout: true})).content[0].text).live.macros.items.length, 1)
  const info = (await call('whoami')).structuredContent
  assert.equal(info.sources.combatAndFarmHistory.combat.count, 1)
  assert.equal(info.tools.find(x => x.name === 'my_combat').name, 'my_combat')
  assert.equal((await call('pvp_status')).structuredContent.rank, 3)
  const fights = (await call('my_combat')).structuredContent.encounters
  assert.deepEqual(fights.map(r => [r.dps, r.petDps]), [[55, 20]])
  assert.ok(!JSON.stringify(fights).includes('Private-GUID'))

  const ns = await mf.getDurableObjectNamespace('LIVE')
  const stub = ns.get(ns.idFromName('owner'))
  assert.equal((await stub.getFarm('test')).events.length, 3, 'retained across state replacement, deduplicated and filtered')
  const bulk = Array.from({length: 8200}, (_, i) => farmEvent('bulk:' + i, at + 1, 'death', {}))
  assert.equal((await post('/live', {...liveState, farm: {id: 'test', events: bulk}}, headers, 'PUT')).status, 204)
  const capped = (await stub.getFarm('test')).events
  assert.equal(capped.length, 8192)
  assert.ok(capped.every(e => e.eventTime === at + 1), 'retained newest events when full')
  const combatBulk = Array.from({length: 260}, (_, i) => ({...encounter, key: 'new:' + i, eventTime: at + 1}))
  assert.equal((await post('/live', {...liveState, combat: {id: 'test', encounters: combatBulk}}, headers, 'PUT')).status, 204)
  assert.equal((await stub.getCombat('test')).encounters.length, 256)
  assert.equal((await stub.get(false)).combat, undefined)
  console.log('Live state: Durable Object write/read, write-only credential, quests and quest_chain tools passed.')
  console.log('Farm history: retry, state replacement, retention, size cap and MCP reads passed.')
  console.log('Companion: tool discovery, optional loadout, owner combat retention and PvP passed.')
  console.log('OAuth discovery, registration, owner consent, PKCE, KV read, and write credential separation passed.')
} finally {
  await mf.dispose()
}
