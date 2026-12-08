import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import data from '../demo/character.json' with {type: 'json'}
import demo from '../demo/worker.mjs'
import normal from '../worker.mjs'

const site = 'https://demo.example'
const env = new Proxy({DEMO_MODE: '1'}, {get(target, key) {
  assert.equal(key, 'DEMO_MODE', 'The demo must not access data bindings or credentials')
  return target[key]
}})
const mcp = (method, params) => JSON.stringify({jsonrpc: '2.0', id: 1, method, params})
const post = (worker, bindings, body = mcp('tools/list'), path = '/mcp', headers = {}) =>
  worker.fetch(new Request(site + path, {method: 'POST', headers, body, duplex: 'half'}), bindings)
const fixtureReadKey = 'r'.repeat(40)
const privateEnv = {
  READ_TOKEN: fixtureReadKey,
  DATA: {get: key => ({latest: data.snapshot, catalog: data.db})[key]},
}

assert.equal((await post(normal, privateEnv)).status, 401)
assert.equal((await post(normal, privateEnv, undefined, '/mcp?DEMO_MODE=1&demo=1', {'X-Demo-Mode': '1', DEMO_MODE: '1'})).status, 401)
for (const binding of [undefined, '0', true, 1]) {
  assert.equal((await post(demo, {DEMO_MODE: binding}, undefined, '/mcp?DEMO_MODE=1', {'X-Demo-Mode': '1'})).status, 404)
}
for (const path of ['/snapshot', '/live', '/live/market', '/questdb', '/authorize', '/token', '/register']) {
  assert.equal((await demo.fetch(new Request(site + path, {method: 'PUT', body: '{}'}), env)).status, 404, path)
  assert.equal((await post(demo, env, '{}', path)).status, 404, path)
}
assert.equal((await demo.fetch(new Request(site + '/mcp'), env)).status, 405)
assert.equal((await post(demo, env, undefined, '/mcp', {Origin: 'https://elsewhere.example'})).status, 403)
assert.equal((await post(demo, env, undefined, '/mcp', {Origin: site})).status, 200)
assert.equal((await post(demo, env, '{}', '/mcp', {'Content-Length': '32769'})).status, 413)
assert.equal((await post(demo, env, ' '.repeat(32768))).status, 400)
let cancelled = false
const body = new ReadableStream({
  pull(controller) { controller.enqueue(new Uint8Array(16384)) },
  cancel() { cancelled = true },
})
const tooLarge = await post(demo, env, body, '/mcp', {})
assert.equal(tooLarge.status, 413)
assert.equal(tooLarge.headers.get('Cache-Control'), 'no-store')
assert.ok(cancelled)

const client = new Client({name: 'demo-fixture', version: '1.0.0'})
const transport = new StreamableHTTPClientTransport(new URL(site + '/mcp'), {
  fetch: (input, init) => demo.fetch(new Request(input, init), env),
})
try {
  await client.connect(transport)
  assert.ok(client.getServerCapabilities().resources)
  const {tools} = await client.listTools()
  assert.deepEqual(tools.map(t => t.name), ['character', 'journal', 'equipment', 'economy', 'activity', 'readiness', 'combat', 'professions'])
  for (const tool of tools) {
    assert.equal(tool.annotations.readOnlyHint, true)
    assert.match(tool.description, /synthetic sample character/)
    assert.match(tool.description, /https:\/\/github\.com\/hubeiqiao\/foreverlink/)
    assert.deepEqual(tool._meta.securitySchemes, [{type: 'noauth'}])
  }
  const {resources} = await client.listResources()
  for (const name of ['character', 'readiness']) {
    const tool = tools.find(t => t.name === name)
    for (const [uri, mimeType] of [
      [tool._meta['openai/outputTemplate'], 'text/html+skybridge'],
      [tool._meta.ui.resourceUri, 'text/html;profile=mcp-app'],
    ]) {
      assert.equal(resources.find(row => row.uri === uri).mimeType, mimeType)
      const {contents: [widget]} = await client.readResource({uri})
      assert.equal(widget.mimeType, mimeType)
      assert.ok(Buffer.byteLength(widget.text) < 25000)
      assert.match(widget.text, /window\.openai\?\.toolOutput/)
    }
  }
  await assert.rejects(client.readResource({uri: 'ui://foreverlink/missing.html'}), /Unknown resource/)
  const samples = {}
  for (const tool of tools) for (const view of tool.inputSchema.properties.view.enum) {
    const args = {view, ...(view === 'raid' ? {instance: 'Onyxia'} : {}), ...(view === 'chain' ? {quest: '5121'} : {}),
      ...(['price', 'history'].includes(view) ? {item: '13457'} : {})}
    const result = await client.callTool({name: tool.name, arguments: args})
    assert.equal(result.structuredContent.demo, true, tool.name + '/' + view)
    assert.equal(JSON.parse(result.content[0].text).demo, true)
    samples[view] = result.structuredContent
  }
  const {card} = samples.overview
  assert.deepEqual([card.name, card.realm, card.level, card.race, card.class, card.copper, card.itemLevel],
    ['Demohunter', 'Demo Realm', 60, 'NightElf', 'HUNTER', 1843725, 61.2])
  assert.equal(card.equipment.length, 6)
  assert.equal(card.equipment[0].quality, 4)
  assert.equal(samples.raid.attunement.owned, 1)
  assert.equal(samples.raid.ammo.count, 860)
  assert.equal(samples.raid.pet.happiness, 3)
  assert.equal(samples.raid.resistances.fire, 0)
  assert.ok(samples.raid.card.raid.checklist.some(row => row.status === 'missing_fire_resistance'))
  assert.deepEqual(samples.quests.readyToTurnIn, ['High Chief Winterfall', 'Hameya’s Plea'])
  assert.equal(samples.craft.plans[0].copper.bestProfitBuyingAll, 18025)
  assert.equal(samples.farm.zones[0].zone, 'Winterspring')
  assert.ok(samples.loadout.missing.some(spell => spell.name === 'Tranquilizing Shot'))
  assert.equal(samples.listings.sellThrough.find(row => row.item === 13457).sellThroughRate, 0.8)
} finally {
  await client.close()
}

// Even if a stored record has a name, overview and raid do not expand normal identity disclosure.
const auth = {Authorization: 'Bearer ' + fixtureReadKey}
for (const [name, view] of [['character', 'overview'], ['readiness', 'raid']]) {
  const normalReply = await post(normal, privateEnv, mcp('tools/call', {name, arguments: {view}}), '/mcp', auth)
  const {result} = await normalReply.json()
  assert.equal(result.structuredContent.demo, undefined)
  assert.equal(result.structuredContent.card.name, null)
  assert.equal(result.structuredContent.card.realm, null)
  assert.doesNotMatch(JSON.stringify(result), /Demohunter|Demo Realm/)
}
const normalResource = await post(normal, privateEnv, mcp('resources/list'), '/mcp', auth)
assert.ok((await normalResource.json()).result.resources.some(row => row.mimeType === 'text/html+skybridge'))
console.log('Demo MCP, widget resources, sample outputs, and private route isolation passed.')
