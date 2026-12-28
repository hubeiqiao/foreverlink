import assert from 'node:assert/strict'
import {test} from 'node:test'
import {gearScore, itemScore} from '../server/gear-score.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {resolveTool} from '../server/tool-query.mjs'

const row = (slot, quality, itemLevel, equipLoc) => ({slot, id: 990000 + slot, name: `Fixture ${slot}`, quality, itemLevel, ...(equipLoc ? {equipLoc} : {})})

test('one item scores as in the GearScore addons', () => {
  assert.equal(itemScore(3, 60, 1), 61)
  assert.equal(itemScore(4, 66, 1), 75)
  assert.equal(itemScore(2, 55, 0.5625), 24)
  assert.equal(itemScore(5, 80, 2), 237) // a legendary counts 1.3 times an epic
  assert.equal(itemScore(1, 60, 1), 0)
  assert.equal(itemScore(2, 5, 1), 0, 'never negative')
})

test('hunters count the ranged weapon, and only while they wear one', () => {
  const weapons = [row(16, 3, 60, 'INVTYPE_2HWEAPON'), row(18, 3, 60)]
  assert.equal(gearScore(weapons, 'WARRIOR').value, 122 + 19)
  assert.equal(gearScore(weapons, 'HUNTER').value, 139)
  assert.equal(gearScore(weapons.slice(0, 1), 'HUNTER').value, 122)
})

test('shirt and tabard do not count, and two two-handers count half each', () => {
  assert.equal(gearScore([row(1, 3, 60), row(4, 4, 60), row(19, 4, 60)], 'MAGE').value, 61)
  assert.equal(gearScore([row(16, 3, 60, 'INVTYPE_2HWEAPON'), row(17, 3, 60, 'INVTYPE_2HWEAPON')], 'WARRIOR').value, 122)
})

test('an item that was not read in full makes the score unknown, never lower', () => {
  for (const bad of [row(5, undefined, 60), row(5, 3), row(16, 3, 60)]) {
    const out = gearScore([row(1, 3, 60), bad], 'MAGE')
    assert.equal(out.status, 'unknown')
    assert.equal(out.value, null)
    assert.match(out.why, new RegExp(bad.name))
  }
  assert.equal(gearScore([row(1, 3, 60)], undefined).status, 'unknown')
  assert.equal(gearScore([], 'MAGE'), undefined)
})

test('the character and readiness answers carry it with its source', () => {
  const now = 1798400000, id = 'fixture-owner'
  const meta = {eventTime: now - 60, lineTime: now - 60, observedAt: now - 60, source: 'general.log'}
  const state = projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true},
    characters: {[id]: {recipes: {}, client: {...meta, data: {version: '0.4.79'}}, sections: {
      player: {...meta, data: {name: 'Oak', level: 60, class: 'MAGE'}}, stats: {...meta, data: {itemLevel: {equipped: 60, overall: 61}}},
      equip: {...meta, data: {items: [[1, 990001, {itemLevel: 60, quality: 3, name: 'Fixture Hood'}], [16, 990016, {itemLevel: 60, quality: 3, equipLoc: 'INVTYPE_2HWEAPON'}]]}}}}}})
  const ask = (tool, args) => callTool(resolveTool(tool, args), args, assembleState(null, state), now).structuredContent
  const {stats} = ask('character', {view: 'detail', section: 'stats'})
  assert.equal(stats.gearScore.value, 183)
  assert.ok(stats.gearScore.src)
  assert.match(stats.itemLevelNote, /not a GearScore/)
  assert.equal(ask('character', {view: 'detail', section: 'equipment'}).gearScore.value, 183)
  const full = ask('character', {view: 'detail'})
  assert.equal(full.gearScore.value, 183)
  assert.equal(JSON.stringify(full).split('gearScore"').length, 2, 'once in the full detail')
  assert.equal(ask('readiness', {view: 'loadout'}).gearScore.value, 183)
})
