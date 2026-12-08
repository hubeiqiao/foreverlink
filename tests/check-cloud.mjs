import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Miniflare, convertV4MiniflareOptions} from 'miniflare'
import demo from '../demo/character.json' with {type: 'json'}

const project = fileURLToPath(new URL('..', import.meta.url))
const build = spawnSync(process.execPath, ['deploy.mjs', '--cloud', '--dry-run'], {cwd: project, encoding: 'utf8'})
assert.equal(build.status, 0, build.stderr)
const folder = resolve(project, '.wrangler/cloud/dry-run')
const host = 'https://cloud.fixture.example'
const callbacks = ['https://chatgpt.com/connector_platform_oauth_redirect', 'https://claude.ai/api/mcp/auth_callback']
const day = 86400_000
const verifier = 'Z'.repeat(55)
const sha = value => createHash('sha256').update(value).digest('base64url')
const auth = token => ({Authorization: 'Bearer ' + token})
const fixtures = {
  a: {region: 'US', savedUTC: {}, markets: {}, characters: [{id: 'fixture-a', job: 'HUNTER', copper: 10101}]},
  b: {region: 'US', savedUTC: {}, markets: {}, characters: [{id: 'fixture-b', job: 'MAGE', copper: 20202}]},
}

const html = (await readdir(folder)).filter(file => file.endsWith('.html'))
const options = {
  modulesRoot: folder,
  modules: [
    {type: 'ESModule', path: resolve(folder, 'inspect.mjs'), contents: `
      import worker, {CloudAccount as Account, CloudRegistry as Registry} from './worker.js'
      export default {
        ...worker,
        async fetch(req, env, ctx) {
          if (new URL(req.url).pathname === '/__fixture_cron') {
            const jobs = []
            worker.scheduled({}, env, {waitUntil: job => jobs.push(job)})
            await Promise.all(jobs)
            return new Response(null, {status: 204})
          }
          return worker.fetch(req, env, ctx)
        },
      }
      export class CloudAccount extends Account {
        inspect() {
          const {sql, kv} = this.ctx.storage
          const tables = sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('live', 'farm_event', 'combat_event')").toArray()
          return {data: Object.fromEntries(kv.list()), tables: tables.map(row => row.name)}
        }
        async expire(name, ms) {
          const kv = this.ctx.storage.kv
          const value = kv.get(name)
          kv.put(name, {...value, ...ms})
          return this.ctx.storage.getAlarm()
        }
        async runRetention() { await this.alarm(); return this.ctx.storage.getAlarm() }
        async scheduleRetention() { await this.ctx.storage.setAlarm(Date.now()) }
      }
      export class CloudRegistry extends Registry {
        expirePair(id) {
          this.ctx.storage.sql.exec("UPDATE records SET expires = 0 WHERE account = ?", id)
        }
        countPair(id) {
          return this.ctx.storage.sql.exec("SELECT count(*) AS n FROM records WHERE account = ?", id).one().n
        }
        clientRecord(id) { return this.client(id) }
      }
    `},
    {type: 'ESModule', path: resolve(folder, 'worker.js')},
    ...html.map(file => ({type: 'Text', path: resolve(folder, file)})),
  ],
  compatibilityDate: '2026-03-17',
  durableObjects: {
    ACCOUNTS: {className: 'CloudAccount', useSQLite: true},
    REGISTRY: {className: 'CloudRegistry', useSQLite: true},
  },
  bindings: {CLOUD_ORIGIN: host, CLOUD_ENABLED: '1', CLOUD_SIGNING_KEY: 'synthetic-key-material-for-local-tests-only',
    CLOUD_OPENAI_CHALLENGE: 'synthetic-domain-proof'},
}

async function runtime(run, vars = {}) {
  const config = {...options, bindings: {...options.bindings, ...vars}}
  const mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(config) : config)
  const request = (path, init) => mf.dispatchFetch(host + path, {redirect: 'manual', ...init})
  const post = (path, body, headers = {}, type = 'application/x-www-form-urlencoded') =>
    request(path, {method: 'POST', body, headers: {'Content-Type': type, ...headers}})
  const fieldPost = (path, fields, headers) => post(path, new URLSearchParams(fields).toString(), headers)
  const signUp = async () => {
    const response = await post('/v1/accounts')
    assert.equal(response.status, 201, 'register companion account')
    return response.json()
  }
  const pair = async account => {
    const response = await post('/v1/pairing', undefined, auth(account.upload_token))
    assert.equal(response.status, 201, 'issue pairing code')
    const data = await response.json()
    assert.equal(data.expires_in, 600)
    assert.match(data.pairing_code, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/)
    return data.pairing_code
  }
  const put = (path, value, doc, extra) => request(path, {method: 'PUT', body: JSON.stringify(doc),
    headers: {...auth(value), ...extra}})
  const mcp = (value, method, params, requestedAccount) => post('/mcp?account=' + (requestedAccount ?? ''),
    JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
    {...auth(value), 'X-Cloud-Hash': 'untrusted', 'X-Cloud-Grant': 'untrusted', 'X-Account-Id': requestedAccount ?? ''},
    'application/json')
  const register = (redirect, method = 'none') => post('/register',
    JSON.stringify({redirect_uris: [redirect], token_endpoint_auth_method: method, grant_types: ['authorization_code', 'refresh_token']}),
    {}, 'application/json')
  const flow = (client, redirect = client.redirect_uris[0], extra = {}) => '/authorize?' + new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: 'code', scope: 'mcp:read',
    state: 'synthetic-oauth-state', resource: host + '/mcp', code_challenge_method: 'S256',
    code_challenge: sha(verifier), ...extra,
  })
  const submit = (flow, code, origin = host) => fieldPost(flow, {pair: code}, {Origin: origin})
  const callbackCode = async response => {
    assert.equal(response.status, 302, 'consent redirects to registered client')
    const url = new URL(response.headers.get('Location'))
    assert.equal(url.searchParams.get('state'), 'synthetic-oauth-state')
    assert.equal(url.searchParams.get('iss'), host)
    return url.searchParams.get('code')
  }
  const exchange = (client, code, extra = {}) => fieldPost('/token', {
    client_id: client.client_id, redirect_uri: client.redirect_uris[0], code_verifier: verifier,
    grant_type: 'authorization_code', code,
    ...(client.client_secret ? {client_secret: client.client_secret} : {}), ...extra,
  })
  const refresh = (client, value) => fieldPost('/token', {
    client_id: client.client_id, grant_type: 'refresh_token', refresh_token: value,
    ...(client.client_secret ? {client_secret: client.client_secret} : {}),
  })
  const link = async (acc, client) => {
    const code = await callbackCode(await submit(flow(client), await pair(acc)))
    const response = await exchange(client, code)
    assert.equal(response.status, 200)
    return response.json()
  }
  const account = async id => (await mf.getDurableObjectNamespace('ACCOUNTS')).getByName(id)
  const registry = async () => (await mf.getDurableObjectNamespace('REGISTRY')).getByName('cloud-control-v1')
  try {
    await run({request, post, fieldPost, signUp, pair, put, mcp, register, flow, submit, callbackCode, exchange, refresh, link, account, registry})
  } finally { await mf.dispose() }
}

await runtime(async f => {
  for (const policy of ['/privacy', '/terms', '/support']) {
    const response = await f.request(policy)
    assert.equal(response.status, 200)
    assert.match(await response.text(), policy === '/support' ? /github\.com\/.*\/issues/ : /Draft for owner review/)
  }
  assert.equal(await (await f.request('/.well-known/openai-apps-challenge')).text(), 'synthetic-domain-proof')
  const metadata = await (await f.request('/.well-known/oauth-authorization-server')).json()
  const protectedMetadata = await (await f.request('/.well-known/oauth-protected-resource/mcp')).json()
  assert.equal(metadata.issuer, host)
  assert.equal(metadata.authorization_response_iss_parameter_supported, true)
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256'])
  assert.equal(metadata.revocation_endpoint, host + '/revoke')
  assert.deepEqual(protectedMetadata.authorization_servers, [host])
  assert.equal(protectedMetadata.resource, host + '/mcp')
  const missing = await f.request('/mcp')
  assert.equal(missing.status, 401)
  assert.match(missing.headers.get('WWW-Authenticate'), /oauth-protected-resource\/mcp/)
  assert.equal((await f.register(callbacks[0] + '/')).status, 400)
  assert.equal((await f.register('https://example.org/callback')).status, 400)
  const clientA = await (await f.register(callbacks[0])).json()
  const clientB = await (await f.register(callbacks[1], 'client_secret_post')).json()
  const registry = await f.registry()
  assert.equal((await registry.clientRecord(clientB.client_id)).secret, sha(clientB.client_secret))

  const a = await f.signUp(), b = await f.signUp()
  assert.match(a.account_id, /^[\w-]{22}$/)
  assert.notEqual(a.account_id, b.account_id)
  const stub = await f.account(a.account_id)
  const registered = await stub.inspect()
  assert.deepEqual(Object.keys(registered.data), ['account'])
  assert.equal(registered.data.account.upload, sha(a.upload_token))
  assert.equal((await f.put('/snapshot', a.upload_token, {characters: [], markets: {}})).status, 400)
  assert.equal((await f.put('/snapshot', a.upload_token, fixtures.a)).status, 204)
  assert.equal((await f.put('/snapshot', b.upload_token, fixtures.b)).status, 204)
  const now = Date.now() / 1000
  const live = {version: 1, updatedAt: now, currentCharacter: 'fixture-b', characters: {'fixture-b': {
    sections: {player: {eventTime: now, data: {level: 60, realm: 'Fixture', guid: 'Player-1-ABCD'}}},
  }}}
  assert.equal((await f.put('/live', a.upload_token, live)).status, 409)
  assert.equal((await f.put('/live', b.upload_token, live)).status, 204)
  assert.equal((await f.put('/live', b.upload_token, live)).status, 429)
  assert.equal((await f.put('/questdb', b.upload_token, {quests: {}, npcs: {}})).status, 204)
  assert.equal((await f.put('/live/market', b.upload_token, {version: 1, scans: {}, priceHistory: {}})).status, 204)
  assert.equal((await f.put('/live/market', b.upload_token, 'x'.repeat(4 << 20))).status, 413)

  const flow = f.flow(clientA)
  const consent = await f.request(flow)
  assert.equal(consent.status, 200)
  assert.match(await consent.text(), /Pairing code/)
  assert.match(consent.headers.get('Content-Security-Policy'), /form-action 'self' https:\/\/chatgpt.com/)
  assert.equal((await f.request(f.flow(clientA, callbacks[1]))).status, 400)
  assert.equal((await f.request(f.flow(clientA, callbacks[0], {code_challenge_method: 'plain'}))).status, 400)
  assert.equal((await f.request(f.flow(clientA, callbacks[0], {resource: host + '/other'}))).status, 400)
  const denied = await f.fieldPost(flow, {decision: 'cancel'}, {Origin: host})
  assert.equal(denied.status, 302)
  assert.equal(new URL(denied.headers.get('Location')).searchParams.get('error'), 'access_denied')
  assert.equal(new URL(denied.headers.get('Location')).searchParams.get('iss'), host)

  const expired = await f.pair(a)
  await stub.expire('pair', {expires: Date.now() - 1})
  assert.equal((await f.submit(flow, expired)).status, 403)
  await registry.expirePair(a.account_id)
  assert.equal(await registry.countPair(a.account_id), 1)
  assert.equal((await f.request('/__fixture_cron')).status, 204)
  assert.equal(await registry.countPair(a.account_id), 0)

  const previous = await f.pair(a), current = await f.pair(a)
  const limited = await f.post('/v1/pairing', undefined, auth(a.upload_token))
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('Retry-After')) > 0)
  assert.equal((await f.submit(flow, previous)).status, 403)
  assert.equal((await f.submit(flow, current, 'https://other.example')).status, 403)
  assert.equal((await f.fieldPost(flow, {pair: current})).status, 403)
  const concurrent = await Promise.all([f.submit(flow, current), f.submit(flow, current)])
  assert.deepEqual(concurrent.map(r => r.status).sort(), [302, 403])
  const code = await f.callbackCode(concurrent.find(r => r.status === 302))
  const grantKey = Object.keys((await stub.inspect()).data).find(key => key.startsWith('grant:'))
  assert.equal((await stub.inspect()).data[grantKey].code, sha(code))
  assert.equal((await f.exchange(clientA, code, {code_verifier: 'x'.repeat(50)})).status, 400)
  assert.equal((await f.exchange(clientA, code, {redirect_uri: callbacks[1]})).status, 400)
  assert.equal((await f.exchange(clientB, code)).status, 400)
  const issued = await f.exchange(clientA, code)
  assert.equal(issued.status, 200)
  const tokens = await issued.json()
  assert.equal(tokens.expires_in, 900)
  assert.equal((await f.exchange(clientA, code)).status, 400)
  const grant = (await stub.inspect()).data[grantKey]
  assert.equal(grant.access, sha(tokens.access_token))
  assert.equal(grant.refresh, sha(tokens.refresh_token))
  assert.equal(grant.code, undefined)

  const tokensB = await f.link(b, clientB)
  assert.equal((await f.mcp(a.upload_token, 'tools/list')).status, 401)
  assert.equal((await f.put('/snapshot', tokens.access_token, fixtures.a)).status, 401)
  const list = await (await f.mcp(tokens.access_token, 'tools/list')).json()
  assert.equal(list.result.tools.length, 8)
  for (const tool of list.result.tools) {
    assert.ok(tool.title)
    assert.equal(tool.annotations.readOnlyHint, true)
    assert.deepEqual(tool.securitySchemes, [{type: 'oauth2', scopes: ['mcp:read']}])
    assert.deepEqual(tool._meta.securitySchemes, tool.securitySchemes)
  }
  const uri = list.result.tools.find(tool => tool.name === 'character')._meta.ui.resourceUri
  const card = (await (await f.mcp(tokens.access_token, 'resources/read', {uri})).json()).result.contents[0]
  assert.deepEqual(card._meta.ui.csp, {connectDomains: [], resourceDomains: []})
  assert.equal(card._meta.ui.domain, host)
  assert.equal(card._meta['openai/widgetDomain'], host)
  const call = async (token, id, spoof) => (await (await f.mcp(token, 'tools/call',
    {name: 'character', arguments: {view: 'overview', id}}, spoof)).json())
  const aResult = await call(tokens.access_token, 'fixture-a', b.account_id)
  assert.equal(aResult.result.structuredContent.characters[0].id, 'fixture-a')
  assert.match(aResult.result.content[0].text, /10101/)
  const bResult = await call(tokensB.access_token, 'fixture-b', a.account_id)
  assert.equal(bResult.result.structuredContent.characters[0].id, 'fixture-b')
  assert.match(bResult.result.content[0].text, /20202/)
  assert.doesNotMatch(JSON.stringify(bResult), /"(?:realm|guid)"|Player-1-ABCD/i)
  assert.equal((await call(tokens.access_token, 'fixture-b', b.account_id)).error.code, -32602)
  assert.equal((await call(tokensB.access_token, 'fixture-a', a.account_id)).error.code, -32602)

  await stub.expire(grantKey, {accessUntil: Date.now() - 1})
  assert.equal((await f.mcp(tokens.access_token, 'ping')).status, 401)
  const rotated = await (await f.refresh(clientA, tokens.refresh_token)).json()
  assert.equal(rotated.scope, 'mcp:read')
  assert.notEqual(rotated.refresh_token, tokens.refresh_token)
  assert.equal((await f.mcp(rotated.access_token, 'ping')).status, 200)
  assert.equal((await f.refresh(clientA, tokens.refresh_token)).status, 400)
  assert.equal((await f.mcp(rotated.access_token, 'ping')).status, 401)
  assert.equal((await f.fieldPost('/revoke', {client_id: clientB.client_id, client_secret: clientB.client_secret,
    token: tokensB.refresh_token})).status, 200)
  assert.equal((await f.mcp(tokensB.access_token, 'ping')).status, 401)
})
console.log('Cloud OAuth, pairing, token hashes, permissions and tenant isolation passed.')

await runtime(async f => {
  const a = await f.signUp()
  for (const [path, document] of [['/snapshot', demo.snapshot], ['/questdb', demo.db],
    ['/live', demo.live], ['/live/market', demo.market]]) {
    assert.equal((await f.put(path, a.upload_token, document)).status, 204)
  }
  const client = await (await f.register(callbacks[0])).json()
  const tokens = await f.link(a, client)
  const priorPair = await f.pair(a)
  const tool = await (await f.mcp(tokens.access_token, 'tools/call',
    {name: 'readiness', arguments: {view: 'raid', instance: 'Onyxia'}})).json()
  assert.equal(tool.result.structuredContent.attunement.owned, 1)
  const stub = await f.account(a.account_id)
  const control = await f.registry()
  assert.equal(await control.countPair(a.account_id), 1)
  const remove = () => f.request('/v1/accounts/me', {method: 'DELETE', headers: auth(a.upload_token)})
  assert.equal((await remove()).status, 204)
  assert.equal((await remove()).status, 204)
  const afterDelete = await stub.inspect()
  assert.deepEqual(Object.keys(afterDelete.data), [])
  assert.equal(afterDelete.tables.length, 0)
  assert.equal(await stub.runRetention(), null)
  assert.equal(await control.countPair(a.account_id), 0)
  assert.equal((await f.mcp(tokens.access_token, 'ping')).status, 401)
  assert.equal((await f.refresh(client, tokens.refresh_token)).status, 400)
  assert.equal((await f.put('/snapshot', a.upload_token, fixtures.a)).status, 401)
  assert.equal((await f.submit(f.flow(client), priorPair)).status, 403)

  const b = await f.signUp()
  const bstub = await f.account(b.account_id)
  assert.equal((await f.put('/snapshot', b.upload_token, fixtures.b)).status, 204)
  const lastUpload = Date.now() - 500
  await bstub.expire('account', {lastUpload})
  assert.equal(await bstub.runRetention(), lastUpload + 90 * day)
  assert.equal((await f.post('/v1/pairing', undefined, auth(b.upload_token))).status, 201)
  await bstub.expire('account', {lastUpload: Date.now() - 90 * day - 1})
  await bstub.scheduleRetention()
  for (let i = 0; i < 100 && (await bstub.inspect()).data.account; i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const afterRetention = await bstub.inspect()
  assert.deepEqual(Object.keys(afterRetention.data), [])
  assert.equal(afterRetention.tables.length, 0)
  assert.equal(await control.countPair(b.account_id), 0)
})
console.log('Synthetic reviewer uploads, explicit deletion and scheduled retention passed.')

await runtime(async f => {
  const a = await f.signUp(), b = await f.signUp()
  assert.equal((await f.put('/snapshot', a.upload_token, fixtures.a)).status, 204)
  assert.equal((await f.put('/snapshot', a.upload_token, fixtures.a)).status, 204)
  const capped = await f.put('/snapshot', a.upload_token, fixtures.a)
  assert.equal(capped.status, 429)
  assert.equal((await capped.json()).error, 'daily_request_quota')
  assert.ok(Number(capped.headers.get('Retry-After')) > 0)
  assert.equal((await f.put('/snapshot', b.upload_token, fixtures.b)).status, 204)
  const live = await f.put('/live', b.upload_token, {version: 1, characters: {}})
  assert.equal(live.status, 204)
  assert.equal(live.headers.get('X-ForeverLink-Live-Interval'), '75')
  const stub = await f.account(a.account_id)
  await stub.expire('usage', {day: Math.floor(Date.now() / day) - 1})
  assert.equal((await f.put('/snapshot', a.upload_token, fixtures.a)).status, 204)
}, {CLOUD_DAILY_REQUESTS: '2', CLOUD_LIVE_INTERVAL_SECONDS: '75'})

await runtime(async f => {
  const a = await f.signUp()
  const capped = await f.put('/snapshot', a.upload_token, fixtures.a)
  assert.equal(capped.status, 429)
  assert.equal((await capped.json()).error, 'daily_upload_bytes')
  const client = await (await f.register(callbacks[0])).json()
  const flow = f.flow(client)
  for (let i = 0; i < 10; i++) assert.equal((await f.submit(flow, 'ZZZZZZZZ')).status, 403)
  const cappedPair = await f.submit(flow, 'ZZZZZZZZ')
  assert.equal(cappedPair.status, 429)
  assert.ok(Number(cappedPair.headers.get('Retry-After')) > 0)
}, {CLOUD_DAILY_BYTES: '20'})

await runtime(async f => {
  const paused = await f.post('/v1/accounts')
  assert.equal(paused.status, 503)
  assert.equal((await paused.json()).error, 'cloud_paused')
  assert.equal((await f.request('/privacy')).status, 200)
}, {CLOUD_ENABLED: '0'})
console.log('Per-tenant quotas, UTC rollover, pairing attempt rate limit and kill switch passed.')
