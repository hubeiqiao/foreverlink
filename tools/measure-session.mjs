#!/usr/bin/env node
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtemp, readdir, rm, symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {Miniflare, convertV4MiniflareOptions} from 'miniflare'
import {projectLive} from '../server/live-schema.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const host = 'https://session.fixture.example'
const start = Date.UTC(2026, 11, 1, 12)
const secret = 'fixture-only-signing-key-for-session-measurement'
const character = 'synthetic-session'
const digest = value => createHash('sha256').update(value).digest('base64url')
const auth = token => ({Authorization: 'Bearer ' + token})
const stats = `
  import worker, {CloudAccount as Account, CloudRegistry as Registry} from './worker.js'
  let clock = ${start}
  Date.now = () => clock
  const counts = {worker: 0, do: 0, socketMessages: 0, sqlRead: 0, sqlWritten: 0, kvRead: 0, kvWritten: 0}
  const observed = new WeakSet()
  console.log = () => {}
  function measure(ctx) {
    const {sql, kv} = ctx.storage
    if (observed.has(sql)) return
    observed.add(sql)
    const exec = sql.exec.bind(sql)
    Object.defineProperty(sql, 'exec', {value: (...args) => {
      const cursor = exec(...args)
      const rows = cursor.toArray()
      counts.sqlRead += cursor.rowsRead
      counts.sqlWritten += cursor.rowsWritten
      return {toArray: () => rows, one() {
        if (rows.length !== 1) throw Error('Expected one SQL result row')
        return rows[0]
      }, rowsRead: cursor.rowsRead, rowsWritten: cursor.rowsWritten, [Symbol.iterator]: () => rows[Symbol.iterator]()}
    }})
    for (const name of ['get', 'put', 'delete', 'list']) {
      const original = kv[name].bind(kv)
      Object.defineProperty(kv, name, {value: (...args) => {
        const result = original(...args)
        if (name === 'get') counts.kvRead++
        else if (name === 'list') counts.kvRead += Math.max(1, result.size)
        else if (name === 'put' || result) counts.kvWritten++
        return result
      }})
    }
  }
  export class CloudAccount extends Account {
    constructor(ctx, env) { measure(ctx); super(ctx, env) }
    async fetch(req) { counts.do++; return super.fetch(req) }
    async webSocketMessage(...args) { counts.socketMessages++; return super.webSocketMessage(...args) }
    exchange(...args) { counts.do++; return super.exchange(...args) }
    fixtureClock(time) { clock = time }
    attachFixtureGrant(id, client, refresh) {
      const {kv} = this.ctx.storage
      const account = kv.get('account')
      kv.put('account', {...account, pairedAt: Date.now()})
      kv.put('grant:' + id, {client, refresh, refreshUntil: Date.now() + 86400000})
    }
  }
  export class CloudRegistry extends Registry {
    constructor(ctx, env) { measure(ctx); super(ctx, env) }
    acceptData(...args) { counts.do++; return super.acceptData(...args) }
    reserveData(...args) { counts.do++; return super.reserveData(...args) }
    client(...args) { counts.do++; return super.client(...args) }
    touchClient(...args) { counts.do++; return super.touchClient(...args) }
    fixtureClock(time) { clock = time }
  }
  export default {fetch(req, env, ctx) {
    const url = new URL(req.url)
    if (url.pathname === '/__counts') return Response.json(counts)
    if (url.pathname === '/__clock') { clock = Number(url.searchParams.get('at')); return new Response(null, {status: 204}) }
    counts.worker++
    return worker.fetch(req, env, ctx)
  }}
`

function build(directory) {
  execFileSync(process.execPath, ['server/deploy.mjs', '--cloud', '--dry-run'], {
    cwd: directory, env: {...process.env, CLOUD_ENABLED: '1', FOREVERLINK_CLOUD_ORIGIN: host},
  })
  return join(directory, '.wrangler/cloud/dry-run')
}

function live(second, closed = false, batch = false) {
  const at = start / 1000 + second
  const events = Array.from({length: 300}, (_, i) => ({
    kind: 'loot', eventTime: start / 1000 - i, observedAt: start / 1000 - i,
    source: 'general.log', key: 'fixture:' + i,
    data: {id: 1000 + i, count: 1, name: 'Synthetic Ore ' + digest('item:' + i) + digest('quality:' + i) + digest('source:' + i),
      instance: 'Synthetic Vale ' + digest('zone:' + i).slice(0, 15), vendor: i, bind: 0},
  }))
  return {version: 1, updatedAt: at, currentCharacter: character, heartbeat: {at, gameRunning: !closed},
    characters: {[character]: {sections: {player: {eventTime: at, data: {level: 60, money: 100_000 + second}}}, events}},
    ...(batch ? {farm: {id: character, events: [{...events[0], key: 'play:' + second, eventTime: at}]}} : {}),
  }
}

const snapshot = second => ({generation: start + second * 1000, savedUTC: {}, markets: {}, characters: [{
  id: character, name: 'Synthetic Player', copper: 100_000 + second, notes: Array.from({length: 7141}, (_, i) => digest('snapshot:' + i)).join('').slice(0, 300 * 1024 - 175),
}]})
const market = {version: 1, scans: {}, priceHistory: {[character]: {faction: Object.fromEntries(
  Array.from({length: 4000}, (_, i) => [1000 + i, Array.from({length: 14}, (_, j) => [20400 + j, 40_000 + i, 1, 1])]))}}}

async function replay(directory, pull) {
  const folder = build(directory)
  const {credential} = await import(new URL('file://' + join(directory, 'cloud/protocol.mjs')))
  const mf = new Miniflare(convertV4MiniflareOptions({
    modulesRoot: folder, modules: [
      {type: 'ESModule', path: join(folder, 'meter.mjs'), contents: stats},
      {type: 'ESModule', path: join(folder, 'worker.js')},
      ...(await readdir(folder)).filter(name => name.endsWith('.html')).map(name => ({type: 'Text', path: join(folder, name)})),
    ],
    compatibilityDate: '2026-03-17',
    durableObjects: {ACCOUNTS: {className: 'CloudAccount', useSQLite: true}, REGISTRY: {className: 'CloudRegistry', useSQLite: true}},
    bindings: {CLOUD_ENABLED: '1', CLOUD_ORIGIN: host, CLOUD_SIGNING_KEY: secret},
    outboundService: () => new Response(null, {status: 503}),
  }))
  const fetch = (path, options) => mf.dispatchFetch(host + path, options)
  const send = async (at, path, method, headers, body, expected) => {
    const response = await fetch(path, {method, headers, body})
    assert.equal(response.status, expected, `at ${at}s ${method} ${path}: ${response.status !== expected && await response.text()}`)
    return response
  }
  try {
    const {account_id: id, upload_token: owner} = await (await send(0, '/v1/accounts', 'POST', {}, null, 201)).json()
    const account = (await mf.getDurableObjectNamespace('ACCOUNTS')).getByName(id)
    const registry = (await mf.getDurableObjectNamespace('REGISTRY')).getByName('cloud-control-v1')
    const grant = 'A'.repeat(22)
    const client = 'B'.repeat(22)
    const old = await credential(secret, 'r', id, grant)
    await registry.register(client, {method: 'none', origin: host})
    await account.attachFixtureGrant(grant, client, old.hash)
    const counts = async () => (await fetch('/__counts')).json()
    const before = await counts()
    let uploadBytes = 0
    const put = (sec, path, doc, extra) => {
      const body = gzipSync(JSON.stringify(doc))
      uploadBytes += body.byteLength
      return send(sec, path, 'PUT', {...auth(owner), 'Content-Encoding': 'gzip', ...extra}, body, 204)
    }
    let refresh = old.value
    let access
    let refreshAt = 0
    let refreshes = 0
    async function refreshAccess(second) {
      const oauth = await send(second, '/token', 'POST', {'Content-Type': 'application/x-www-form-urlencoded'},
        new URLSearchParams({client_id: client, grant_type: 'refresh_token', refresh_token: refresh}).toString(), 200)
      const tokens = await oauth.json()
      access = tokens.access_token
      refresh = tokens.refresh_token
      refreshAt = second + tokens.expires_in - 1
      refreshes++
    }
    await put(0, '/snapshot', snapshot(0))
    await put(0, '/live/market', market)
    let second = 0
    let socket
    let captures = 0
    if (pull) {
      const response = await send(0, '/live/socket', 'GET', {...auth(owner), Upgrade: 'websocket'}, null, 101)
      socket = response.webSocket
      socket.accept()
      socket.addEventListener('message', event => {
        const message = JSON.parse(event.data)
        if (message.type !== 'pull') return
        captures++
        const payload = JSON.stringify({type: 'live', id: message.id, doc: live(second, false, true)})
        uploadBytes += Buffer.byteLength(payload)
        socket.send(payload)
      })
    }
    const question = new Set(Array.from({length: 20}, (_, index) => 60 + index * 360))
    for (second = 0; second <= 7200; second += 30) {
      const now = start + second * 1000
      await fetch('/__clock?at=' + now)
      await account.fixtureClock(now)
      await registry.fixtureClock(now)
      if (!pull || second === 7200) await put(second, '/live', live(second, second === 7200, question.has(second)),
        second === 7200 ? {'X-ForeverLink-Game-Closed': '1'} : undefined)
      if (question.has(second)) {
        if (second >= refreshAt) await refreshAccess(second)
        const response = await send(second, '/mcp', 'POST', {...auth(access), 'Content-Type': 'application/json'},
          JSON.stringify({jsonrpc: '2.0', id: second, method: 'tools/call',
            params: {name: 'character', arguments: {view: 'sources'}}}), 200)
        const answer = await response.json()
        assert.ok(answer.result && !answer.result.isError, `synthetic MCP question failed at ${second}s`)
      }
    }
    socket?.close()
    if (pull) assert.equal(captures, 20)
    await put(7200, '/snapshot', snapshot(7200))
    const after = await counts()
    const result = Object.fromEntries(Object.keys(before).map(key => [key, after[key] - before[key]]))
    return {refreshes, uploadBytes, workerRequests: result.worker, doRequests: result.do + result.socketMessages,
      doRequestUnits: result.do + result.socketMessages / 20,
      socketMessages: result.socketMessages, rowsRead: result.sqlRead + result.kvRead,
      rowsWritten: result.sqlWritten + result.kvWritten, ...result}
  } finally {
    await mf.dispose()
  }
}

const fixture = await mkdtemp(join(tmpdir(), 'foreverlink-session-'))
try {
  const baseline = process.argv[2] ?? '02b6bac'
  const sha = execFileSync('git', ['rev-parse', baseline], {cwd: root, encoding: 'utf8'}).trim()
  const archive = join(fixture, 'source.tar')
  execFileSync('git', ['archive', '-o', archive, sha], {cwd: root})
  execFileSync('tar', ['-xf', archive, '-C', fixture])
  await symlink(join(root, 'node_modules'), join(fixture, 'node_modules'))
  const before = await replay(fixture, false)
  const after = await replay(root, true)
  const liveBytes = Buffer.byteLength(JSON.stringify(projectLive(live(60))))
  const marketBytes = Buffer.byteLength(JSON.stringify(market))
  console.log(JSON.stringify({baseline: sha, fixture: {liveBytes, marketBytes}, before, after}, null, 2))
  assert.ok(after.workerRequests < 100 && after.rowsWritten < 300, 'session exceeds the operational target')
} finally {
  await rm(fixture, {recursive: true, force: true})
}
