import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, mergeMarket} from '../server/mcp-core.mjs'
import {dispatchMcp} from '../server/worker.mjs'
import {fixture} from './eval/fixture.mjs'

const now = Date.parse('2026-12-18T00:00:00Z') / 1000
const {id, snapshot, live, db, market} = fixture(now, false, {compact: true})
const state = assembleState(snapshot, mergeMarket(live, market), db, {combat: live.combat})

async function raid(args = {}) {
  const response = await dispatchMcp({jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'readiness', arguments: {view: 'raid', id, ...args}}}, 'https://fixture.example', {}, {state, now})
  const {result, error} = JSON.parse(await response.text())
  assert.equal(error, undefined, error?.message)
  return result.structuredContent
}

test('raid checklist without an instance answers level and attunement per raid instead of unknown', async () => {
  const data = await raid()
  assert.equal(data.instance, null)
  assert.equal(typeof data.level, 'number')
  const row = check => data.checklist.find(r => r.check === check)
  for (const check of ['level', 'attunement']) {
    assert.equal(row(check).status, 'choose_instance', check)
    assert.ok(row(check).byRaid.length, check)
    for (const r of row(check).byRaid) assert.notEqual(r.status, 'unknown', `${check} ${r.instance}`)
  }
  for (const r of data.raids) assert.equal(r.meets_level, data.level >= r.level)
  const ony = row('attunement').byRaid.find(r => r.instance === "Onyxia's Lair")
  assert.ok(['ready', 'missing_item'].includes(ony.status))
})

test('raid checklist with an instance keeps a single status', async () => {
  const data = await raid({instance: 'Onyxia'})
  const level = data.checklist.find(r => r.check === 'level')
  assert.ok(['ready', 'needs_level'].includes(level.status))
  assert.equal(level.byRaid, undefined)
})
