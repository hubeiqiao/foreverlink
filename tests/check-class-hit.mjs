import assert from 'node:assert/strict'
import {test} from 'node:test'
import {callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'

const now = 1796410000, id = 'synthetic-owner'
const sec = data => ({data, eventTime: now - 10, source: 'general.log'})
// What an addon before 0.4.66 sends: both melee and ranged parts, and only the rating part of spell hit.
const old = {hitModifier: 3, rangedHitModifier: 2, itemHitPercent: 1, ratingBonus: {meleeHit: 1.5, rangedHit: 0.5, spellHit: 6}}
const sheet = {...old, hit: {melee: 4.5, offhand: 4.5, ranged: 2.5, spell: 7}}
const input = (job, stats, {version = '0.4.66', bags = {items: []}} = {}) => ({owner: id, snapshot: {characters: [{id, job, level: 60}]},
  live: {currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true}, characters: {[id]: {client: {eventTime: now, data: {version}},
    sections: {player: sec({class: job, level: 60}), bags: sec(bags), ...(stats ? {stats: sec(stats)} : {})}}}}})
const read = (args, data) => callTool(resolveTool('readiness', args), args, data, now).structuredContent
const compact = (...args) => read({view: 'raid', focus: 'hit'}, input(...args))
const full = (...args) => read({view: 'raid'}, input(...args))
const check = (data, name) => data.checklist.find(row => row.check === name).status

test('a caster gets spell hit, without a weapon skill note', () => {
  for (const job of ['MAGE', 'WARLOCK', 'PRIEST']) {
    for (const hit of [compact(job, sheet), full(job, sheet).hit]) {
      assert.deepEqual([hit.attack, hit.totalPercent, hit.byAttack], ['spell', 7, {spell: 7}], job)
      assert.doesNotMatch(hit.note, /weapon skill/i)
    }
    assert.equal(check(full(job, sheet), 'hit'), 'observed')
  }
})

test('spell hit from an older addon is unknown and names the version, never 0', () => {
  for (const hit of [compact('MAGE', old, {version: '0.4.65'}), full('MAGE', old, {version: '0.4.65'}).hit]) {
    assert.equal(hit.totalPercent, null)
    assert.match(hit.needs, /ForeverLink addon 0\.4\.66\+/)
    assert.deepEqual(hit.unknown, ['spell'])
  }
  assert.equal(compact('MAGE', old, {version: '0.4.65'}).status, 'unknown')
  assert.equal(check(full('MAGE', old, {version: '0.4.65'}), 'hit'), 'unknown')
  assert.match(compact('MAGE', old).needs, /character sheet/, 'an addon that is new enough needs another read, not an update')
  assert.equal(compact('MAGE', null).totalPercent, null)
  assert.equal(compact('MAGE', {...sheet, hit: {spell: 0}}).totalPercent, 0, 'a measured zero is a value')
})

test('melee classes get their own swing, and the off hand only with an off-hand weapon', () => {
  assert.deepEqual([compact('WARRIOR', sheet).totalPercent, compact('WARRIOR', sheet).byAttack], [4.5, {melee: 4.5}])
  assert.deepEqual(compact('ROGUE', {...sheet, attackSpeed: {main: 1.8, off: 1.6}}).byAttack, {melee: 4.5, offhand: 4.5})
  assert.equal(compact('ROGUE', old, {version: '0.4.65'}).totalPercent, 4.5, 'older addons sent both melee parts')
  assert.match(compact('WARRIOR', sheet).note, /weapon skill/i)
  assert.equal(compact('WARRIOR', {hitModifier: 3}).totalPercent, null, 'one part is not a total')
})

test('a Hunter keeps the ranged answer', () => {
  const hit = compact('HUNTER', sheet)
  assert.deepEqual([hit.status, hit.totalPercent, hit.totalBasis], ['known', 2.5, 'forever_character_sheet'])
})

test('a hybrid or unknown class gets each hit chance with its label', () => {
  for (const job of ['DRUID', 'PALADIN', 'SHAMAN']) {
    const hit = compact(job, sheet)
    assert.deepEqual([hit.status, hit.attack, hit.totalPercent, hit.byAttack], ['known', 'depends_on_build', null, {melee: 4.5, spell: 7}], job)
  }
  assert.deepEqual(compact(undefined, sheet).byAttack, {melee: 4.5, ranged: 2.5, spell: 7})
  const partial = compact('DRUID', old, {version: '0.4.65'})
  assert.deepEqual([partial.status, partial.byAttack, partial.unknown], ['partial', {melee: 4.5, spell: null}, ['spell']])
  assert.match(partial.needs, /0\.4\.66/)
  assert.equal(check(full('DRUID', old, {version: '0.4.65'}), 'hit'), 'partial')
})

test('ammo does not apply to a class that cannot shoot', () => {
  for (const job of ['MAGE', 'PRIEST', 'DRUID']) assert.equal(check(full(job, sheet), 'ammo'), 'not_applicable', job)
  for (const job of ['HUNTER', 'WARRIOR', undefined]) assert.equal(check(full(job, sheet), 'ammo'), 'unknown', String(job))
  assert.equal(check(full('WARRIOR', sheet, {bags: {items: [], ammo: {usesAmmo: false}}}), 'ammo'), 'not_applicable')
})
