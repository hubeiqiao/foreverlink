// Synthetic uploads through the hosted projection into real Durable Object storage, with the current server or with
// the last release before characters were separated.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {before, after} from 'node:test'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {build} from 'esbuild'
import {Miniflare, convertV4MiniflareOptions} from 'miniflare'

export const X = 'aaaaaaaa-bbbbbbbb', B = X + '-n2'
export const T0 = Math.floor(Date.now() / 1000) - 4 * 3600
export const A1 = 'a'.repeat(24), B1 = 'b'.repeat(24), A2 = 'c'.repeat(24)
export const carrier = (kind, data) => {
  const key = ('!FLK2:' + kind).padEnd(121, '_')
  return [key, {profession: key, count: 1, recipes: [{name: JSON.stringify(data)}]}]
}
export const gear = {A: [1, 2, 3, 5, 6, 7, 8, 9], B: [1, 2, 3, 5, 6, 7, 8, 9]}
export const items = (who, shift = 0) => gear[who].map((slot, i) => [slot, (who === 'A' ? 1000 : 2000) + i + shift])

const released = '4d0f0fc6fcfd550ad0ff08c889b5d82294d48b2c'
let mf, dir
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'foreverlink-released-'))
  execFileSync('python3', ['tests/legacy_server.py', released, dir])
  const contents = `
    import {DurableObject} from 'cloudflare:workers'
    import {LiveState} from './server/live-do.mjs'
    import {normalizeUpload} from './server/worker.mjs'
    import {LiveState as OldState} from ${JSON.stringify(join(dir, 'server/live-do.mjs'))}
    import {normalizeUpload as oldUpload} from ${JSON.stringify(join(dir, 'server/worker.mjs'))}
    export class Probe extends DurableObject {
      alarm() {}
      async run(ops) {
        const real = Date.now, out = []
        try {
          for (const op of ops) {
            Date.now = () => op.at * 1000
            if (op.restart || !this.state || this.old !== !!op.old) {
              this.old = !!op.old
              this.state = new (op.old ? OldState : LiveState)(this.ctx, {hosted: true})
            }
            if (op.path) {
              const upload = (op.old ? oldUpload : normalizeUpload)(op.path, structuredClone(op.doc), {hosted: true})
              const result = !upload ? 'invalid' : upload.kind
                ? await this.state.putDocument(upload.kind, upload.doc, op.at * 1000 - 5000)
                : await this.state.put(upload.doc, upload.market, {checkpoint: true, combatOnly: op.path === '/live/combat', receivedAt: op.at * 1000 - 5000})
              out.push(result)
            } else if (op.ask) {
              out.push((await this.state.callTool(op.ask, op.args ?? {}, {waitForFirstSave: true})).structuredContent)
            } else if (op.full) {
              const result = await this.state.callTool(op.full, op.args ?? {}, {waitForFirstSave: true, syncPaused: op.paused})
              out.push({text: result.content[0].text, bytes: new TextEncoder().encode(JSON.stringify(result)).byteLength})
            } else if (op.sql) {
              out.push(this.ctx.storage.sql.exec(op.sql).toArray())
            } else if (op.meta) {
              const row = this.ctx.storage.sql.exec('SELECT v FROM live_meta WHERE k = ?', op.meta).toArray()[0]
              out.push(row ? JSON.parse(row.v) : null)
            } else if (op.age) {
              out.push(this.ctx.storage.sql.exec("UPDATE live_meta SET v = json_set(v, '$.since', json_extract(v, '$.since') - ?) WHERE k = 'switch:waiting' RETURNING k", op.age).toArray().length)
            } else {
              const {sql} = this.ctx.storage, docs = {}
              for (const {k, v} of sql.exec('SELECT k, v FROM live ORDER BY k').toArray()) {
                const name = k.replace(/\\d{6}$/, '')
                docs[name] = (docs[name] ?? '') + v
              }
              for (const k in docs) docs[k] = JSON.parse(docs[k] || 'null')
              const live = this.state.get(false), id = this.state.documents.get('snapshot')?.characters?.[0]?.id ?? live?.currentCharacter
              const rows = {}
              if (id) rows[id] = {live: live?.characters?.[id], save: docs.p, market: docs.m}
              for (const {k} of sql.exec("SELECT k FROM live_meta WHERE k GLOB 'alt:*'").toArray()) {
                const alt = k.slice(4)
                rows[alt] = {live: docs['z' + alt + ':s']?.characters?.[alt], save: docs['z' + alt + ':p'], market: docs['z' + alt + ':m']}
              }
              const history = {}
              for (const table of ['farm_event', 'combat_event', 'raid_event']) {
                for (const {owner, key} of sql.exec('SELECT owner, key FROM ' + table + ' ORDER BY key').toArray()) ((history[owner] ??= []).push(key))
              }
              out.push({current: id, rows, history})
            }
          }
        } finally { Date.now = real }
        return out
      }
    }
    export default {async fetch(req, env) {
      const {name, ops} = await req.json()
      return Response.json(await env.PROBE.get(env.PROBE.idFromName(name)).run(ops))
    }}`
  const bundle = await build({stdin: {contents, resolveDir: process.cwd()}, bundle: true, write: false, format: 'esm',
    external: ['cloudflare:workers', 'node:*'], logLevel: 'error', loader: {'.html': 'text', '.svg': 'text', '.png': 'binary', '.ico': 'binary'}})
  mf = new Miniflare(convertV4MiniflareOptions({script: bundle.outputFiles[0].text, modules: true, compatibilityDate: '2026-03-17',
    compatibilityFlags: ['nodejs_compat'], durableObjects: {PROBE: {className: 'Probe', useSQLite: true}}}))
  await mf.ready
})
after(async () => {
  await mf?.dispose()
  await rm(dir, {recursive: true, force: true})
})

let accounts = 0
export function account({cold = false, old = false} = {}) {
  const name = 'fixture-' + ++accounts
  const run = async (...ops) => {
    const response = await mf.dispatchFetch('https://fixture.invalid/', {method: 'POST',
      body: JSON.stringify({name, ops: ops.map(op => ({restart: cold, old, ...op}))})})
    const text = await response.text()
    assert.equal(response.status, 200, text)
    return JSON.parse(text)
  }
  return {
    run,
    // Deploy another version over the same storage.
    deploy: version => { old = version === 'released' },
    live: async (doc, at = doc.updatedAt) => (await run({path: '/live', doc, at}))[0],
    save: async (doc, at) => (await run({path: '/snapshot', doc, at}))[0],
    market: async (doc, at) => (await run({path: '/live/market', doc, at}))[0],
    combat: async (doc, at) => (await run({path: '/live/combat', doc, at}))[0],
    ask: async (at, name = 'live_status', args) => (await run({ask: name, args, at}))[0],
    age: async (ms, at) => (await run({age: ms, at}))[0],
    read: async at => (await run({at, restart: true}))[0],
  }
}

export const section = (eventTime, data, extra) => ({eventTime, lineTime: eventTime + 0.5, source: 'general.log', data, ...extra})
// One login of one character, as the released helpers project it. owner is the addon's token record.
export function capture({id = X, since, at, player = since, job = 'MAGE', level = 30, xp, race = 'Gnome', equip, owner, sections = {}, recipes = {},
  events, farm, combat, version = '0.4.44', addon = owner ? '9.9.9' : '0.4.57', running = true, hello = since}) {
  return {version: 1, updatedAt: at, currentCharacter: id, region: 'US', heartbeat: {at, gameRunning: running, companionVersion: version},
    sources: {'general.log': {lastLineAt: at}},
    characters: {[id]: {
      client: section(hello, {version: addon}),
      sections: {player: section(player, {name: 'Oak', class: job, level, race, money: level * 100, ...(xp ? {xp, xpMax: 9000} : {})}),
        ...(equip ? {equip: section(since + 3, {items: equip})} : {}), ...sections},
      recipes: {...recipes, ...(owner ? {[carrier('owner', owner)[0]]: section(player, carrier('owner', {since, ...owner})[1])} : {})},
      ...(events ? {events} : {})}},
    ...(farm ? {farm: {id, events: farm}} : {}), ...(combat ? {combat: {id, encounters: combat}} : {})}
}
export const bank = (at, item) => section(at, {items: [[item, 1]]})
export const mail = (at, item) => section(at, {mails: [{kind: 'player', items: [[item, 1]], days: 20}]})
export const vault = (at, item, guild) => section(at, {guild, viewableTabs: 1, tabs: [{index: 1, name: 'Ore', at, items: [[item, 1, 1]]}]})
export const recipe = (at, profession, spell) => section(at, {profession, rank: 100, max: 150, recipes: [{id: spell, name: profession + ' ' + spell}]})
export const cooldown = (at, installationId, seconds) => ({eventTime: 1, lineTime: at, source: 'general.log', data: carrier('craftCooldowns',
  {complete: true, installationId, sequence: 1, coverage: {Alchemy: [1, 171]}, rows: [{spell: 17187, profession: 'Alchemy', name: 'Transmute', remainingSeconds: seconds}]})[1]})
export const craftKey = carrier('craftCooldowns')[0]
export const death = (key, eventTime) => ({key, kind: 'death', eventTime, data: {}})
export const fight = (key, eventTime) => ({key, id: 1084, encounter: 'Fixture Boss', instance: 'Fixture Vault', start: eventTime - 60, eventTime, duration: 60,
  success: true, damage: 1000, dps: 16, abilities: []})
export const save = ({at, player, job = 'MAGE', level = 30, extra = {}, doc = {}}) => ({region: 'US', generation: at * 1000, markets: {},
  savedUTC: {'aaaaaaaa-ForeverLink': new Date(at * 1000).toISOString()},
  characters: [{id: X, name: 'Oak', job, level, copper: level * 100, levelSource: 'SavedVariables:ForeverLink identity',
    levelAt: new Date(player * 1000).toISOString(), cashAt: new Date(player * 1000).toISOString(), ...extra}], ...doc})
