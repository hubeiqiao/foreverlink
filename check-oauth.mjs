import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { Miniflare } = require(process.env.FOREVER_MINIFLARE || 'miniflare')
const site = 'https://forever.example'
const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'
const owner = 'a'.repeat(40)
const write = 'b'.repeat(40)
const fixture = { savedUTC: {}, characters: [{ id: 'test', job: 'HUNTER' }], markets: {} }
const mf = new Miniflare({
  modules: true, compatibilityDate: '2025-06-01', modulesRoot: dirname(resolve(process.argv[2])), scriptPath: resolve(process.argv[2]), kvNamespaces: ['DATA', 'OAUTH_KV'],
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
    for (const [key, market] of [['ahScan', 'faction'], ['ahScanNeutral', 'neutral']]) {
      liveState.characters.test.sections[key] = {eventTime: liveState.heartbeat.at,
        data: {at: liveState.heartbeat.at, market, items, ref: []}}
    }
    const bytes = Buffer.byteLength(JSON.stringify(liveState))
    assert.ok(bytes > 1 << 20)
    assert.equal((await post('/live', liveState, {Authorization: 'Bearer ' + write}, 'PUT')).status, 204)
    const rpc = {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'price_history', arguments: {item: 7000}}}
    const result = (await (await post('/mcp', rpc, authHeaders)).json()).result.structuredContent
    assert.equal(result.series.faction.latest.lowest, 12345678)
    assert.equal(result.series.neutral.latest.depth.length, 5)
    console.log('Large scan: two 7000-item houses round-tripped through Durable Object (' + bytes + ' bytes).')
  }
  const listed = await (await post('/mcp', {jsonrpc:'2.0', id:2, method:'tools/list'}, authHeaders)).json()
  assert.deepEqual(listed.result.tools.map(t => t.name), ['summary', 'character', 'price', 'live_status', 'quests', 'professions', 'dungeon_log', 'reputation', 'talents', 'vendor_flips', 'price_history', 'craft_plan', 'quest_chain', 'gear_upgrades'])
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
  console.log('Live state: Durable Object write/read, write-only credential, quests and quest_chain tools passed.')
  console.log('OAuth discovery, registration, owner consent, PKCE, KV read, and write credential separation passed.')
} finally {
  await mf.dispose()
}
