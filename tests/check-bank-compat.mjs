// Run current helper output through the pre-fix server and migrate an actual pre-fix SQLite delta.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {test, after} from 'node:test'
import {build} from 'esbuild'
import {Miniflare, convertV4MiniflareOptions} from 'miniflare'

const dir = await mkdtemp(join(tmpdir(), 'foreverlink-bank-compat-'))
after(() => rm(dir, {recursive: true, force: true}))
const [snapshot, unread, emptied] = JSON.parse(execFileSync('python3', ['tests/bank_compat.py', dir], {encoding: 'utf8'}))
const previous = file => import(pathToFileURL(join(dir, 'server', file)))

test('current helper and pre-fix server agree on the bank after a logout with empty BagBrother tables', async () => {
  const {assembleState, callTool} = await previous('mcp-core.mjs')
  const {projectLive, projectSnapshot} = await previous('live-schema.mjs')
  const {resolveTool} = await previous('tool-query.mjs')
  const inputs = ([local, upload]) => [[snapshot, local], [projectSnapshot(snapshot), projectLive(upload)]]
  for (const [saved, capture] of inputs(unread)) {
    const state = assembleState(saved, capture)
    const ask = (name, args) => callTool(resolveTool(name, args), args, state, 1796400300).structuredContent.bank
    assert.equal(ask('economy', {view: 'inventory', item: '2589'}).count, 40)
    assert.equal(ask('character', {view: 'detail', section: 'bank'}).items[0].count, 40)
  }
  for (const [saved, capture] of inputs(emptied)) {
    const state = assembleState(saved, capture)
    const args = {view: 'recipes', lang: 'en'}
    const result = callTool(resolveTool('professions', args), args, state, 1796400300).structuredContent
    assert.match(JSON.stringify(result), /Alchemy/)
    assert.doesNotMatch(JSON.stringify(result), /!FLK2:bank|emptySlots/)
    const detail = {view: 'detail', section: 'bank'}
    assert.equal(callTool(resolveTool('character', detail), detail, state, 1796400300).structuredContent.bank.count, 0)
  }
})

test('a cold upgrade retains the owner bank from before a pre-fix heartbeat-only delta', async () => {
  const contents = `
    import {DurableObject} from 'cloudflare:workers'
    import {LiveState as Previous} from ${JSON.stringify(join(dir, 'server/live-do.mjs'))}
    import {LiveState} from './server/live-do.mjs'
    export class Probe extends DurableObject {
      async replay() {
        const old = new Previous(this.ctx, {hosted:true})
        const bank = {source:'general.log',eventTime:10,data:{items:[[2589,40]]}}
        await old.put({updatedAt:10,currentCharacter:'owner',characters:{owner:{sections:{bank}}}})
        const result = await old.put({updatedAt:20,heartbeat:{at:20,gameRunning:true},characters:{}})
        const cold = new LiveState(this.ctx, {hosted:true}).get(false)
        return [result.checkpoint,cold.heartbeat.at,cold.characters.owner?.sections.bank]
      }
    }
    export default {async fetch(req,env) {
      return Response.json(await env.PROBE.get(env.PROBE.idFromName('fixture')).replay())
    }}`
  const bundle = await build({stdin: {contents, resolveDir: process.cwd()}, bundle: true, write: false,
    format: 'esm', external: ['cloudflare:workers'], logLevel: 'error'})
  const mf = new Miniflare(convertV4MiniflareOptions({script: bundle.outputFiles[0].text, modules: true,
    compatibilityDate: '2025-06-01', durableObjects: {PROBE: {className: 'Probe', useSQLite: true}}}))
  try {
    assert.deepEqual(await (await mf.dispatchFetch('https://fixture.invalid/')).json(),
      [false, 20, {source: 'general.log', eventTime: 10, data: {items: [[2589, 40]]}}])
  } finally { await mf.dispose() }
})
