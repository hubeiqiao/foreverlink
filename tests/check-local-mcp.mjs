import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { handleMcp } from '../server/worker.mjs'
import { callTool, assembleState } from '../server/mcp-core.mjs'
import {checkServerIcons} from './check-icons.mjs'
import {utcDay} from '../server/usage-metrics.mjs'

const stateDir = await mkdtemp(join(tmpdir(), 'foreverlink-test-'))
const owner = 'fixture-owner'
const privateIdentity = /FixturePrivateRealm/
const snapshot = {characters: [{id: owner, job: 'HUNTER', level: 20}], savedUTC: {}, markets: {}}
const live = {currentCharacter: owner, characters: {[owner]: {
  sections: {quests: {data: {count: 0, quests: []}}, player: {data: {name: 'FixtureHiddenName', realm: 'FixturePrivateRealm'}}},
}}}
const histories = {farm: {count: 0, as_of: null}, combat: {count: 0, as_of: null}}
const news = {checkedAt: Date.now(), posts: [{title: 'Fixture hotfix',
  url: 'https://us.forums.blizzard.com/en/wow/t/987654321/1', author_role: 'blue', category: 'WoW: Forever',
  posted_at: new Date(Date.now() - 60_000).toISOString(),
  changes: [{heading: 'Hunter', text: 'Synthetic change', tags: ['hunter']}],
}]}
const input = assembleState(snapshot, live, null, {histories, news})
const env = {LIVE: {idFromName: name => name, get: () => ({callTool: (name, args, options) => callTool(name, args, input, undefined, options)})}}
let id = 0
async function worker(method, params) {
  const response = await handleMcp(new Request('https://fixture.example/mcp', {
    method: 'POST', body: JSON.stringify({jsonrpc: '2.0', id: ++id, method, params}),
  }), env)
  return response.json()
}
const client = new Client({name: 'Claude fixture', version: '1.0.0'})
try {
  await writeFile(join(stateDir, 'latest.json'), JSON.stringify(snapshot))
  await writeFile(join(stateDir, 'live-state.json'), JSON.stringify(live))
  await writeFile(join(stateDir, 'forever-news-US.json'), JSON.stringify(news))
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../server/local-mcp.mjs', import.meta.url)), '--state-dir', stateDir],
    stderr: 'inherit',
  }))
  const branding = {name: 'foreverlink', title: 'ForeverLink', version: '1.0.0'}
  assert.deepEqual(client.getServerVersion(), branding)
  const {icons, ...workerBranding} = (await worker('initialize')).result.serverInfo
  assert.deepEqual(workerBranding, branding)
  checkServerIcons({icons}, 'https://fixture.example')
  assert.deepEqual(await client.listTools(), (await worker('tools/list')).result)
  for (const [name, args] of [['whoami', {}], ['journal', {view: 'quests'}], ['character', {view: 'detail'}],
    ['journal', {view: 'news'}], ['readiness', {view: 'raid'}],
    ['character_card', {view: 'overview'}], ['character_card', {view: 'raid', instance: 'Onyxia'}]]) {
    const actual = await client.callTool({name, arguments: args})
    assert.deepEqual(actual, (await worker('tools/call', {name, arguments: args})).result, name)
    assert.equal(Object.hasOwn(actual.structuredContent, 'card'), ['character', 'character_card'].includes(name))
    assert.doesNotMatch(JSON.stringify(actual), privateIdentity)
    if (name === 'whoami') assert.equal(actual.structuredContent.character.name, 'FixtureHiddenName')
    if (actual.structuredContent.card) assert.equal(actual.structuredContent.card.name, 'FixtureHiddenName')
  }
  const bad = {name: 'whoami', arguments: {id: 'other'}}
  await assert.rejects(client.callTool(bad))
  assert.equal((await worker('tools/call', bad)).error.code, -32602)
  // S8 local craft uses the regional cache and observes corrections between reads.
  async function localCraftReadsRegionalNews() {
    const region = 'EU', when = new Date().toISOString().slice(0,10)
    const flask = 13510, herb = 8846
    const savedRecipes = {itemNames:{[flask]:'Flask of the Titans',[herb]:'Gromsblood'},
      vendor:{[flask]:[3000,null,0],[herb]:[1,100,0]},
      professions:{Alchemy:{name:'Alchemy',learnedCount:1,observedAt:Math.floor(Date.now()/1000),
        recipes:[{item:flask,spell:17626,name:'Flask of the Titans',min:1,max:1,mats:[[herb,20]]}]}}}
    await writeFile(join(stateDir,'latest.json'),JSON.stringify({...snapshot,region,characters:[{...snapshot.characters[0],savedRecipes}]}))
    const url = 'https://eu.forums.blizzard.com/en/wow/t/639885/77'
    for (const count of [20,15]) {
      const note = {region,date:when,section:'Alchemy',raw:'Synthetic correction',url,
        kind:'reagent_quantity',item:'Flask of the Titans',reagent:'Gromsblood',old:30,new:count}
      await writeFile(join(stateDir,'forever-news-EU.json'),JSON.stringify({market:[note]}))
      const result = await client.callTool({name:'economy',arguments:{view:'craft'}})
      const r = result.structuredContent.sellRecommendations
      assert.equal(r.changesBasis,'cached_official_notes')
      assert.equal(r.impactChains[0].url,url)
      assert.equal(r.impactChains[0].inputs[0].new,count)
      assert.equal(r.risks.some(row=>row.reason==='recipe_changed'),count===15)
      const exact = await client.callTool({name:'economy',arguments:{view:'craft',focus:'cost',item:flask}})
      assert.equal(exact.structuredContent.warnings.includes('recipe_changed'),count===15,
        'B2 local exact costs follow the same regional cache as the report')
      const flips = await client.callTool({name:'economy',arguments:{view:'flips'}})
      assert.equal(flips.structuredContent.craftAndVendor.length,Number(count===20),'local flips follow EU corrections')
      const roster = await client.callTool({name:'professions',arguments:{view:'recipes',lang:'en'}})
      assert.equal(roster.structuredContent.recipes.Alchemy.recipes[0].reagentCostCopper,count===20 ? 2000 : null)
    }
    await writeFile(join(stateDir,'latest.json'),JSON.stringify(snapshot))
  }
  await localCraftReadsRegionalNews()
  const message = 'Some captured observations are unavailable.'
  const feedback = await client.callTool({name: 'send_feedback', arguments: {message, kind: 'missing_data', tool: 'character'}})
  assert.match(feedback.content[0].text, /accepted/)
  let reports, metrics
  for (let i = 0; i < 50; i++) {
    const read = async file => (await readFile(join(stateDir, file), 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(JSON.parse)
    reports = await read('feedback.jsonl')
    metrics = await read(`usage-${utcDay()}.jsonl`)
    if (reports.length && metrics.some(row => row.tool === 'send_feedback')) break
    await delay(10)
  }
  assert.equal(reports[0].message, message)
  assert.match(reports[0].accountHash, /^[\da-f]{64}$/)
  assert.ok(metrics.length >= 9)
  assert.ok(metrics.every(row => row.client === 'claude'))
  assert.doesNotMatch(JSON.stringify(metrics), privateIdentity)
  assert.doesNotMatch(JSON.stringify(metrics), /fixture-owner|Some captured observations|FixtureHiddenName/)
  const now = Date.now() / 1000
  live.heartbeat = {at: now}
  Object.assign(live.characters[owner].sections.player, {eventTime: now, source: 'general.log'})
  await writeFile(join(stateDir, 'live-state.json'), JSON.stringify(live))
  const health = () => spawnSync(process.execPath, [
    fileURLToPath(new URL('../server/local-mcp.mjs', import.meta.url)), '--state-dir', stateDir, '--health',
  ], {encoding: 'utf8'})
  const healthy = health()
  assert.equal(healthy.status, 0)
  assert.equal(JSON.parse(healthy.stdout).character, 'resolved')
  const failure = {status: 409, error: 'invalid_game_close', at: now, rejected: 'private-digest'}
  const marker = join(stateDir, 'cloud-pause.123456789abc.live.json')
  await writeFile(marker, JSON.stringify(failure))
  assert.equal(health().status, 0, 'another account’s failure is ignored')
  await writeFile(join(stateDir, 'live-state.json'), JSON.stringify({...live, cloudTarget: '123456789abc'}))
  const failed = health()
  assert.equal(failed.status, 1)
  const report = JSON.parse(failed.stdout)
  assert.equal(report.capture, 'live-log')
  assert.deepEqual(report.cloudUpload, {endpoint: 'live', status: 409, error: 'invalid_game_close', at: now})
  const status = await client.callTool({name: 'character', arguments: {view: 'status'}})
  assert.equal(status.structuredContent.feed.cloudUpload.error, report.cloudUpload.error)
  assert.match(status.structuredContent.feed.explain, /upload failed.*409/i)
  assert.doesNotMatch(JSON.stringify(status), /private-digest|123456789abc/)
  await rm(marker)
  assert.equal(health().status, 0)
  for (const character of [{id: owner, job: null, level: 20}, {id: owner, job: 'HUNTER', level: null}]) {
    await writeFile(join(stateDir, 'latest.json'), JSON.stringify({...snapshot, characters: [character]}))
    const result = health()
    assert.equal(result.status, 1)
    const report = JSON.parse(result.stdout)
    assert.equal(report.character, 'unresolved')
    assert.equal(report.snapshot, false)
  }
  await writeFile(join(stateDir, 'latest.json'), JSON.stringify(snapshot))
  live.characters[owner].sections.player.eventTime = now - 3600
  live.heartbeat.gameRunning = false
  await writeFile(join(stateDir, 'live-state.json'), JSON.stringify(live))
  const closed = health()
  assert.equal(closed.status, 0)
  const closedStatus = JSON.parse(closed.stdout)
  assert.equal(closedStatus.game, 'closed')
  assert.equal(closedStatus.capture, 'stale')
  assert.match(closedStatus.hint, /log in.*\/reload/i)

  live.heartbeat.at = now - 3600
  await writeFile(join(stateDir, 'live-state.json'), JSON.stringify(live))
  assert.equal(health().status, 1, 'closed game does not hide a stale companion heartbeat')
  live.heartbeat = {at: now, gameRunning: true}
  await writeFile(join(stateDir, 'live-state.json'), JSON.stringify(live))
  assert.equal(health().status, 1, 'capture is stale while the game is running')
  live.heartbeat.gameRunning = false
  await writeFile(join(stateDir, 'live-state.json'), JSON.stringify(live))
  await rm(join(stateDir, 'latest.json'))
  assert.equal(health().status, 1, 'closed game does not hide a missing snapshot')
  console.log('Local stdio and Worker agree on tool list, identity, quests, character, news, raids, and owner scope')
} finally {
  await client.close()
  await rm(stateDir, {recursive: true, force: true})
}
