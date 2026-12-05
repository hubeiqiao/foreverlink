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
  modules: true, modulesRoot: dirname(resolve(process.argv[2])), scriptPath: resolve(process.argv[2]), kvNamespaces: ['DATA', 'OAUTH_KV'],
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
  console.log('OAuth discovery, registration, owner consent, PKCE, KV read, and write credential separation passed.')
} finally {
  await mf.dispose()
}
