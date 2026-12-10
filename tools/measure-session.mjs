#!/usr/bin/env node
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtemp, readdir, rm, symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {Miniflare, convertV4MiniflareOptions} from 'miniflare'
import {projectLive} from '../server/live-schema.mjs'
import {tools} from '../server/tool-query.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const host = 'https://session.fixture.example'
const start = Date.UTC(new Date().getUTCFullYear() + 1, 0, 1, 12)
const secret = 'fixture-only-signing-key-for-session-measurement'
const character = 'synthetic-session'
const digest = value => createHash('sha256').update(value).digest('base64url')
const auth = token => ({Authorization: 'Bearer ' + token})
const stats = `
  import worker, {CloudAccount as Account, CloudRegistry as Registry} from './worker.js'
  let clock = ${start}
  Date.now = () => clock
  const counts = {worker: 0, do: 0, socketMessages: 0, socketCloses: 0, sqlRead: 0, sqlWritten: 0, kvRead: 0, kvWritten: 0}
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
    webSocketClose(...args) { counts.socketCloses++; return super.webSocketClose(...args) }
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
  const syntheticResponse = JSON.stringify({result: 'x'.repeat(47 * 1024)})
  const edgeAccounts = {
    idFromName: id => id,
    get: () => ({async fetch(req) {
      if (req.body) await req.arrayBuffer()
      const path = new URL(req.url).pathname
      if (path === '/mcp') return new Response(syntheticResponse)
      if (path === '/live/socket') return new Response('Fixture upgrade', {status: 426})
      return new Response(null, {status: 204})
    }, exchange(_id, _proof, tokens) { return {expires: Date.now() + 900000, version: tokens.version} }}),
  }
  export default {fetch(req, env, ctx) {
    const url = new URL(req.url)
    if (url.pathname === '/__counts') return Response.json(counts)
    if (url.pathname === '/__clock') { clock = Number(url.searchParams.get('at')); return new Response(null, {status: 204}) }
    if (req.headers.get('X-Measure-Edge') === '1') {
      return worker.fetch(req, {...env, ACCOUNTS: edgeAccounts, REGISTRY: {
        idFromName: id => id, get: () => ({client: () => ({method: 'none', expires: Date.now() + 365 * 86400000})})},
      }, ctx)
    }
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
    ...(batch ? {farm: {id: character, events: [{...events[0], key: 'play:' + second, eventTime: at,
      recent: {...events[0], key: 'play:' + second, eventTime: at}}]}} : {}),
  }
}

const snapshotNames = Object.fromEntries(Array.from({length: 4200}, (_, i) =>
  [1000 + i, 'Fixture item ' + digest('snapshot:' + i) + digest('caption:' + i).slice(0, 8)]))
const snapshot = second => ({generation: start + second * 1000, savedUTC: {}, markets: {},
  characters: [{id: character, name: 'Synthetic Player', copper: 100_000 + second}],
  auctionItems: {itemNames: snapshotNames},
})
const market = {version: 1, scans: {}, priceHistory: {[character]: {faction: Object.fromEntries(
  Array.from({length: 4000}, (_, i) => [1000 + i, Array.from({length: 14}, (_, j) => [20400 + j, 40_000 + i, 1, 1])]))}}}

async function openCpuSampler(mf) {
  await mf.ready
  const children = execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], {encoding: 'utf8'}).split('\n')
  const matches = children.map(line => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line))
    .filter(match => match && Number(match[2]) === process.pid && /(?:^|\/)workerd$/.test(match[3]))
  assert.equal(matches.length, 1, 'Expected one isolated workerd process')
  const pid = matches[0][1]
  const processSampler = spawn('python3', [join(root, 'tools/workerd-cpu.py')], {stdio: ['pipe', 'pipe', 'inherit']})
  const lines = createInterface({input: processSampler.stdout})[Symbol.asyncIterator]()
  return {
    async sample() {
      processSampler.stdin.write(pid + '\n')
      const next = await lines.next()
      const value = Number(next.value)
      assert.ok(!next.done && Number.isFinite(value) && value > 0, 'Cannot read local workerd CPU')
      return value / 1e6
    },
    close() { processSampler.stdin.end() },
  }
}

function summarize(samples) {
  return Object.fromEntries([...samples].sort(([a], [b]) => a.localeCompare(b)).map(([key, values]) => {
    values.sort((a, b) => a - b)
    return [key, {n: values.length, median: +values[Math.floor((values.length - 1) / 2)].toFixed(2),
      p95: +values[Math.ceil(values.length * 0.95) - 1].toFixed(2), max: +values.at(-1).toFixed(2)}]
  }))
}

async function replay(directory, mode) {
  const beforeMode = mode === 'before'
  const pull = mode === 'socket' || mode === 'reconnect'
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
  const sampler = await openCpuSampler(mf)
  const samples = new Map()
  const record = (label, ms) => {
    const group = samples.get(label) ?? []
    group.push(ms)
    samples.set(label, group)
  }
  const send = async (at, path, method, headers, body, expected, label = path) => {
    const began = await sampler.sample()
    const response = await fetch(path, {method, headers, body})
    assert.equal(response.status, expected, `at ${at}s ${method} ${path}: ${response.status !== expected && await response.text()}`)
    if (response.status !== 101) await response.clone().arrayBuffer()
    record(label, (await sampler.sample()) - began)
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
    let keepalives = 0
    let checkpointAt = -600
    let pendingEvent = false
    let fallbackUploadAt
    let socketCaptureStart
    async function connect() {
      const response = await send(second, '/live/socket', 'GET', {...auth(owner), Upgrade: 'websocket'}, null, 101)
      socket = response.webSocket
      socket.accept()
      const connected = socket
      connected.addEventListener('message', async event => {
        if (event.data === 'pong') return
        const message = JSON.parse(event.data)
        if (message.type === 'ack') {
          if (message.checkpoint) checkpointAt = second
          pendingEvent = false
          if (socketCaptureStart !== undefined) {
            const began = socketCaptureStart
            pendingSocketSamples.push(sampler.sample().then(end => record('socket capture (overlaps MCP)', end - began)))
          }
          return
        }
        if (message.type !== 'pull') return
        captures++
        const capture = live(second, false, pendingEvent)
        delete capture.characters[character].events
        const payload = JSON.stringify({type: 'live', id: message.id, doc: capture})
        uploadBytes += Buffer.byteLength(payload)
        socketCaptureStart = await sampler.sample()
        connected.send(payload)
      })
    }
    const pendingSocketSamples = []
    if (pull) await connect()
    const question = new Set(Array.from({length: 20}, (_, index) => 60 + index * 360))
    const tick = beforeMode ? 30 : mode === 'fallback' ? 1 : 15
    for (second = 0; second <= 7200; second += tick) {
      const polling = mode === 'fallback' && second % 120 === 0
      if (mode === 'fallback' && !polling && !question.has(second) && second - checkpointAt < 600 && second !== fallbackUploadAt && second !== 7200) continue
      const clock = start + second * 1000
      await fetch('/__clock?at=' + clock)
      await account.fixtureClock(clock)
      await registry.fixtureClock(clock)
      if (mode === 'reconnect' && second > 0 && second < 7200 && second % 60 === 0) {
        const ended = new Promise(resolve => socket.addEventListener('close', resolve, {once: true}))
        socket.close(1001, 'Synthetic reconnect')
        await ended
        await connect()
      }
      if (pull && second > 0 && second < 7200 && second % 15 === 0 &&
          !(mode === 'reconnect' && second % 60 === 0)) {
        const pong = new Promise(resolve => socket.addEventListener('message', resolve, {once: true}))
        socket.send('ping')
        assert.equal((await pong).data, 'pong')
        keepalives++
      }
      pendingEvent ||= question.has(second)
      const final = second === 7200
      let upload = beforeMode || final
      const checkpoint = !beforeMode && (second === 0 || !pull && second - checkpointAt >= 600)
      if (polling && !final && !checkpoint) {
        const poll = await send(second, '/live/status', 'GET', auth(owner), null, 200)
        const status = await poll.json()
        if (status.retry) fallbackUploadAt = second + status.retry + 1
        upload ||= status.due
      }
      if (second === fallbackUploadAt) { upload = true; fallbackUploadAt = undefined }
      if (upload || checkpoint) {
        await put(second, '/live', live(second, final, pendingEvent), {
          ...(final ? {'X-ForeverLink-Game-Closed': '1'} : {}),
          ...(checkpoint ? {'X-ForeverLink-Live-Checkpoint': '1'} : {}),
        })
        pendingEvent = false
        if (checkpoint) checkpointAt = second
      }
      if (question.has(second)) {
        if (second >= refreshAt) await refreshAccess(second)
        const response = await send(second, '/mcp', 'POST', {...auth(access), 'Content-Type': 'application/json'},
          JSON.stringify({jsonrpc: '2.0', id: second, method: 'tools/call',
            params: {name: 'character', arguments: {view: 'sources'}}}), 200, 'character/sources')
        const answer = await response.json()
        assert.ok(answer.result && !answer.result.isError, `synthetic MCP question failed at ${second}s`)
      }
    }
    if (socket) {
      const ended = new Promise(resolve => socket.addEventListener('close', resolve, {once: true}))
      socket.close()
      await ended
    }
    if (pull) assert.equal(captures, 20)
    await Promise.all(pendingSocketSamples)
    await put(7200, '/snapshot', snapshot(7200))
    const after = await counts()
    const result = Object.fromEntries(Object.keys(before).map(key => [key, after[key] - before[key]]))
    const sessionCpu = summarize(samples)
    const sessionRefreshes = refreshes
    const allToolsCpu = {}
    const edgeCpu = {}
    if (mode === 'socket') {
      samples.clear()
      await refreshAccess(7200)
      for (const tool of tools) {
        const views = tool.inputSchema.properties.view?.enum ?? [undefined]
        for (const view of views) {
          const label = [tool.name, view].filter(Boolean).join('/')
          const resp = await send(7200, '/mcp', 'POST', {...auth(access), 'Content-Type': 'application/json'},
            JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call',
              params: {name: tool.name, arguments: {...(view ? {view} : {}), item: 1010}}}), 200, label)
          const answer = await resp.json()
          assert.ok(answer.result || answer.error, `Missing response from ${label}`)
        }
      }
      Object.assign(allToolsCpu, summarize(samples))
      samples.clear()
      const edge = {'X-Measure-Edge': '1'}
      const uploadSamples = {'/snapshot': snapshot(7200), '/live': live(7200), '/live/market': market,
        '/questdb': {quests: {}, npcs: {}, fixture: 'a'.repeat(360 << 10)}}
      for (let index = 0; index < 12; index++) {
        for (const [path, doc] of Object.entries(uploadSamples)) {
          await send(7200, path, 'PUT', {...auth(owner), ...edge, 'Content-Encoding': 'gzip'},
            gzipSync(JSON.stringify(doc)), 204)
        }
        await send(7200, '/mcp', 'POST', {...edge, ...auth(access), 'Content-Type': 'application/json'},
          JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'character'}}), 200)
        await send(7200, '/token', 'POST', {...edge, 'Content-Type': 'application/x-www-form-urlencoded'},
          new URLSearchParams({client_id: client, grant_type: 'refresh_token', refresh_token: refresh}).toString(), 200)
        await send(7200, '/live/socket', 'GET', {...edge, ...auth(owner), Upgrade: 'websocket'}, null, 426)
      }
      Object.assign(edgeCpu, summarize(samples))
    }
    return {refreshes: sessionRefreshes, uploadBytes,
      cpuMs: sessionCpu, ...(mode === 'socket' ? {allToolsCpuMs: allToolsCpu, isolatedEdgeCpuMs: edgeCpu} : {}), workerRequests: result.worker, doRequests: result.do + result.socketMessages + result.socketCloses,
      doRequestUnits: result.do + (result.socketMessages + result.socketCloses + keepalives) / 20,
      keepalives,
      socketMessages: result.socketMessages, rowsRead: result.sqlRead + result.kvRead,
      rowsWritten: result.sqlWritten + result.kvWritten, ...result}
  } finally {
    sampler.close()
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
  const before = await replay(fixture, 'before')
  const after = await replay(root, 'socket')
  const reconnects = await replay(root, 'reconnect')
  const fallback = await replay(root, 'fallback')
  const liveBytes = Buffer.byteLength(JSON.stringify(projectLive(live(60))))
  const marketBytes = Buffer.byteLength(JSON.stringify(market))
  console.log(JSON.stringify({baseline: sha, fixture: {liveBytes, marketBytes, snapshotBytes: Buffer.byteLength(JSON.stringify(snapshot(0)))}, before, after, reconnects, fallback}, null, 2))
  assert.ok(after.workerRequests < 100 && after.rowsWritten < 300, 'stable session exceeds the operational target')
  assert.ok(Object.values(after.isolatedEdgeCpuMs).every(route => route.p95 < 10), 'a Worker edge path exceeds 10 ms at p95')
  assert.equal(after.socketMessages, 20, 'auto-pongs must never reach the Durable Object message handler')
  assert.equal(reconnects.socketMessages, 20, 'reconnects must not miss any question')
  assert.equal(reconnects.socketCloses, 120, 'stress fixture must close a socket every minute and at game close')
} finally {
  await rm(fixture, {recursive: true, force: true})
}
