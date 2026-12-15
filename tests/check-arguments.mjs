// node tests/check-arguments.mjs: argument shapes AI clients send that have one clear meaning are read,
// and the rest get an error that names the field. Synthetic data only. tools/list must not change.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool, mergeMarket} from '../server/mcp-core.mjs'
import {handleMcp} from '../server/worker.mjs'
import {metricRoute, tools} from '../server/tool-query.mjs'
import {fixture} from './eval/fixture.mjs'

const now = Date.parse('2026-12-10T00:00:00Z') / 1000
const request = (name, args) => new Request('https://fixture.example/mcp', {method: 'POST', body: JSON.stringify({
  jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args},
})})
const call = (() => {
  const {snapshot, live, db, market, id} = fixture(now)
  live.characters[id].sections.player.data.name = 'Fixturehunter'
  live.characters[id].sections.stats.data.rangedCrit = 19.25
  const input = assembleState(snapshot, mergeMarket(live, market), db)
  const env = {LIVE: {idFromName: () => 'fixture', get: () => ({
    callTool: (name, args, options) => callTool(name, args, input, now, options),
  })}}
  return async (name, args) => JSON.parse(await (await handleMcp(request(name, args), env)).text())
})()
const read = async (name, args) => {
  const {result, error} = await call(name, args)
  assert.equal(error, undefined, `${name} ${JSON.stringify(args)}: ${error?.message}`)
  return result.structuredContent
}
const same = async (name, args, expected) => assert.deepEqual(await read(name, args), await read(name, expected), JSON.stringify(args))
const rejected = async (name, args, pattern) => {
  const {error} = await call(name, args)
  assert.equal(error?.code, -32602, JSON.stringify(args))
  assert.match(error.message, pattern)
}

test('the published tool list is unchanged', () => {
  const economy = tools.find(tool => tool.name === 'economy').inputSchema
  assert.deepEqual(economy.properties.id, {type: 'string'})
  assert.deepEqual(economy.properties.focus.enum, ['cash', 'cost'])
  assert.equal(tools.find(tool => tool.name === 'character').inputSchema.properties.section.enum, undefined)
})

test('null optional arguments are read as absent', async () => {
  await same('economy', {view: 'wealth', focus: 'cash', item: null, limit: null, house: null}, {view: 'wealth', focus: 'cash'})
  await same('economy', {view: 'inventory', item: '2453', sort: null, offset: null}, {view: 'inventory', item: '2453'})
  await same('economy', {view: 'price', item: '2453', focus: null, stat: null, id: null}, {view: 'price', item: '2453'})
  await same('character', {view: 'talents', section: null, offset: null}, {view: 'talents'})
})

test('blank selectors are read as absent', async () => {
  await same('economy', {view: 'price', item: '2453', focus: ''}, {view: 'price', item: '2453'})
  await same('character', {view: 'detail', section: 'stats', stat: ' '}, {view: 'detail', section: 'stats'})
})

test('enum values are trimmed and case-folded', async () => {
  await same('economy', {view: 'Price', item: '2453'}, {view: 'price', item: '2453'})
  await same('economy', {view: ' wealth ', focus: 'CASH'}, {view: 'wealth', focus: 'cash'})
  await same('economy', {view: 'price', item: 'Bruiseweed', lang: 'zh-CN'}, {view: 'price', item: 'Bruiseweed', lang: 'zh'})
  await same('economy', {view: 'price', item: '2453', lang: 'EN-us'}, {view: 'price', item: '2453', lang: 'en'})
  assert.deepEqual(metricRoute('economy', {view: 'Price'}), {tool: 'economy', view: 'price'})
})

test('a stat in character detail implies the stats section', async () => {
  const expected = {view: 'detail', section: 'stats', stat: 'rangedCrit'}
  assert.equal((await read('character', expected)).value, 19.25)
  await same('character', {view: 'detail', stat: 'rangedCrit'}, expected)
  await same('character', {view: 'detail', section: 'Stats', stat: 'rangedCrit'}, expected)
  await rejected('character', {view: 'detail', section: 'bags', stat: 'rangedCrit'}, /section stats/)
})

test('an item ID in id reads that item, since a character id is never a bare number', async () => {
  await same('economy', {view: 'price', id: '2453'}, {view: 'price', item: '2453'})
  await same('economy', {view: 'price', id: 2453}, {view: 'price', item: '2453'})
  await same('economy', {view: 'price', id: '2453', item: '2453'}, {view: 'price', item: '2453'})
  await same('economy', {view: 'inventory', id: '2453'}, {view: 'inventory', item: '2453'})
  await same('character', {view: 'detail', section: 'bags', id: '12345'}, {view: 'detail', section: 'bags'})
})

test('the connected character name in id reads the connected character', async () => {
  await same('character', {view: 'detail', section: 'bags', id: 'Fixturehunter'}, {view: 'detail', section: 'bags'})
  await same('economy', {view: 'wealth', id: ' fixturehunter '}, {view: 'wealth'})
  await same('professions', {view: 'recipes', id: 'f00dcafe-hunter'}, {view: 'recipes'})
})

test('another character id names the field and says to omit it', async () => {
  for (const name of ['character', 'economy', 'professions']) {
    await rejected(name, {view: name === 'professions' ? 'recipes' : name === 'economy' ? 'price' : 'detail', id: 'someone-else'},
      /^Unknown character id "someone-else"\. .*Omit id/)
  }
})

test('a numeric recipe is read as its ID and other recipe shapes name the field', async () => {
  await same('economy', {view: 'craft', recipe: 17574}, {view: 'craft', recipe: '17574'})
  await same('economy', {view: 'flips', recipe: 17574}, {view: 'flips', recipe: '17574'})
  await rejected('economy', {view: 'craft', recipe: ['x']}, /recipe/)
})

test('a focus that does not apply to the view says to omit it', async () => {
  await rejected('economy', {view: 'price', item: '2453', focus: 'cost'}, /Omit focus/)
  await rejected('character', {view: 'overview', stat: 'rangedCrit'}, /Omit stat/)
})
