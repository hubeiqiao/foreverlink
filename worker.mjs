import {buildToolResult, evidenceFor} from './evidence.mjs'
import {executeTool, needsCatalog, query, resolveTool, tools} from './tool-query.mjs'

const MAX_LIVE_BYTES = 4 << 20
const MAX_CATALOG_BYTES = 8 << 20
const MAX_SNAPSHOT_BYTES = 16 << 20
const liveStub = env => env.LIVE.get(env.LIVE.idFromName('owner'))
const record = d => d !== null && typeof d === 'object' && !Array.isArray(d)
const idKey = id => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)
const optional = (value, check) => value == null || check(value)
const rows = (value, check = record) => Array.isArray(value) && value.every(check)
const cash = value => Number.isSafeInteger(value) && value >= 0
const validGeneration = d => optional(d.generation, value => Number.isSafeInteger(value) && value > 0)
const validMarket = d => record(d.scans) && record(d.priceHistory) && Object.values(d.scans).every(sections =>
  record(sections) && Object.entries(sections).every(([key, sec]) =>
    (key === 'ahScan' || key === 'ahScanNeutral') && record(sec) && record(sec.data)))
const validSnapshot = d => Array.isArray(d.characters) && d.characters.length === 1 && d.characters.every(c =>
  record(c) && idKey(c.id) && optional(c.context, record) && optional(c.equipment, rows) &&
  optional(c.copper, cash) && optional(c.context?.money, cash) &&
  optional(c.bags, bags => record(bags) && Object.values(bags).every(bag => rows(bag))) &&
  optional(c.questieCompleted, quests => rows(quests, Number.isSafeInteger))) &&
  optional(d.savedUTC, record) &&
  record(d.markets) && Object.values(d.markets).every(record)
const validCharacter = c => record(c) && record(c.sections) && Object.values(c.sections).every(section =>
  record(section) && optional(section.data, record)) && optional(c.errors, rows) && optional(c.events, rows) &&
  optional(c.recipes, record) && optional(c.unavailable, unavailable => record(unavailable) && Object.values(unavailable).every(record)) &&
  optional(c.sections.quests?.data?.quests, quests => rows(quests, q => record(q) && optional(q.objectives, rows))) &&
  optional(c.sections.macros?.data?.items, rows) && optional(c.sections.actionbars?.data?.slots, rows)
const validLive = d => record(d.characters) && Object.entries(d.characters).length <= 1 &&
  optional(d.currentCharacter, id => idKey(id) && Object.hasOwn(d.characters, id)) &&
  Object.entries(d.characters).every(([id, c]) => idKey(id) && validCharacter(c))
const validCatalog = d => record(d.quests) && Object.values(d.quests).every(record) && record(d.npcs) &&
  optional(d.gear, gear => record(gear) && record(gear.items) && Object.values(gear.items).every(Array.isArray))

export {query}

export default {async fetch(req, env) {
  const path = new URL(req.url).pathname
  const market = path === '/live/market'
  const write = ['/snapshot', '/live', '/live/market', '/questdb'].includes(path) && req.method === 'PUT'
  const key = write ? env.WRITE_TOKEN : env.READ_TOKEN
  if (!key || key.length < 32 || env.WRITE_TOKEN === env.READ_TOKEN || req.headers.get('Authorization') !== 'Bearer ' + key) {
    return new Response(null, {status: 401})
  }
  if (!write) return handleMcp(req, env)
  const body = await req.arrayBuffer()
  const max = path === '/snapshot' ? MAX_SNAPSHOT_BYTES : path === '/questdb' ? MAX_CATALOG_BYTES : MAX_LIVE_BYTES
  if (body.byteLength > max) return new Response(null, {status: 413})
  let d
  try { d = JSON.parse(new TextDecoder().decode(body)) } catch { return new Response(null, {status: 400}) }
  if (!record(d) || !validGeneration(d)) return new Response(null, {status: 400})
  if (path === '/snapshot' || path === '/questdb') {
    const snapshot = path === '/snapshot'
    const valid = snapshot ? validSnapshot(d) : validCatalog(d)
    if (!valid) return new Response(null, {status: 400})
    if (env.LIVE) {
      if (await liveStub(env).putDocument(snapshot ? 'snapshot' : 'catalog', d) === false) return new Response(null, {status: 409})
    }
    else await env.DATA.put(snapshot ? 'latest' : 'catalog', JSON.stringify(d))
  } else {
    if (d.version !== 1 || !(market ? validMarket(d) : validLive(d)) || !env.LIVE) return new Response(null, {status: 400})
    if (await liveStub(env).put(d, market) === false) return new Response(null, {status: 409})
  }
  return new Response(null, {status: 204})
}}

export async function handleMcp(req, env) {
  const path = new URL(req.url).pathname
  if (path !== '/mcp' || req.method !== 'POST') return new Response(null, {status: 405, headers: {Allow: 'POST'}})
  let m
  try { m = await req.json() } catch { return new Response(null, {status: 400}) }
  if (m?.id === undefined) return new Response(null, {status: 202})
  if (m.id !== null && !Number.isFinite(m.id) && (typeof m.id !== 'string' || m.id.length > 128)) {
    return Response.json({jsonrpc: '2.0', id: null, error: {code: -32600, message: 'Invalid request ID'}})
  }
  const reply = x => Response.json({jsonrpc: '2.0', id: m.id, ...x}, {headers: {'Cache-Control': 'no-store'}})
  let result = {}
  if (m.method === 'initialize') result = {
    protocolVersion: ['2025-03-26', '2025-06-18', '2025-11-25'].includes(m.params?.protocolVersion) ? m.params.protocolVersion : '2025-06-18',
    capabilities: {tools: {}}, serverInfo: {name: 'forever-us', version: '0.6.0'},
    instructions: 'Start with character using view sources. Older tool names remain callable for this release.',
  }
  else if (m.method === 'tools/list') result = {tools}
  else if (m.method === 'tools/call') {
    const args = record(m.params?.arguments) ? m.params.arguments : {}
    const name = resolveTool(m.params?.name, args)
    if (!name) return reply({error: {code: -32602, message: 'Unknown tool or view'}})
    try {
      if (env.LIVE) result = await liveStub(env).callTool(name, args)
      else {
        const [snapshot, catalog] = await Promise.all([
          env.DATA.get('latest', 'json'),
          needsCatalog(name) ? env.DATA.get('catalog', 'json') : null,
        ])
        const input = {snapshot, db: catalog, gear: catalog?.gear}
        const out = executeTool(name, args, input)
        result = buildToolResult(out, evidenceFor(name, out, input, args.id ?? snapshot?.characters?.[0]?.id), args.offset)
      }
    } catch {
      return reply({error: {code: -32602, message: 'Check snapshot, character and arguments'}})
    }
  } else if (m.method !== 'ping') return reply({error: {code: -32601, message: 'Unknown method'}})
  return reply({result})
}
