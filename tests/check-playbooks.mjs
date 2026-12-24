import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool, mergeMarket} from '../server/mcp-core.mjs'
import {normalizeArguments, resolveTool, tools} from '../server/tool-query.mjs'
import {fixture} from './eval/fixture.mjs'

const now = 1796900000
const {id, snapshot, live, db, market} = fixture(now)
const input = assembleState(snapshot, mergeMarket(live, market), db, {farm: live.farm})
const ask = (tool, args) => callTool(resolveTool(tool, args), {...args, id}, input, now).structuredContent
const how = (tool, view) => ask(tool, {view}).followUp.how

test('each decision view says how to turn its data into an answer', () => {
  for (const [tool, view, ...says] of [
    ['journal', 'next', /minutes/i, /deadlines/, /evening/],
    ['readiness', 'raid', /raidSupplies/, /cite/i, /have.*missing.*price/i],
    ['activity', 'farm', /news/, /own/i],
    ['activity', 'dungeon', /window/, /statistics/, /dropOdds/],
    ['character', 'talents', /guide/i, /legacy/i],
    ['character', 'pvp', /perMap/, /guide/i],
  ]) {
    const text = how(tool, view)
    assert.ok(text, view)
    assert.ok(Buffer.byteLength(text) < 500, `${view} fits in 499 bytes, has ${Buffer.byteLength(text)}`)
    for (const pattern of says) assert.match(text, pattern, view)
  }
})

test('every call a playbook names exists', () => {
  const names = new Map(tools.map(tool => [tool.name, tool]))
  for (const [tool, view] of [['journal', 'next'], ['readiness', 'raid'], ['activity', 'farm'], ['activity', 'dungeon'], ['character', 'talents'], ['character', 'pvp']]) {
    for (const [, name, json] of how(tool, view).matchAll(/(\w+) (\{"view"[^}]*\})/g)) {
      const args = JSON.parse(json)
      assert.ok(names.get(name)?.inputSchema.properties.view.enum.includes(args.view), `${name} ${json}`)
      for (const key of Object.keys(args)) assert.ok(key in names.get(name).inputSchema.properties, `${name} ${key}`)
      assert.ok(resolveTool(name, normalizeArguments(name, args)))
    }
  }
})

test('lifetime statistics can be found from an entry answer', () => {
  assert.match(ask('character', {view: 'overview'}).followUp.how, /character \{"view":"detail","section":"statistics"\}/)
})
