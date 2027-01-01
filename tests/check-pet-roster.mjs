import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {resolveTool} from '../server/tool-query.mjs'

// A hunter's pet answers name the stabled pets and the learned abilities, or say how to read them.
const now = 1796400000, read = now - 60, id = 'fixture-owner'
const iso = at => new Date(at * 1000).toISOString()
const meta = {eventTime: read, lineTime: read, observedAt: read, source: 'general.log'}
const keyOf = kind => ('!FLK2:' + kind).padEnd(121, '_')
const carrier = (kind, body) => {
  const parts = JSON.stringify(body).match(/.{1,500}/gs)
  return {...meta, data: {profession: keyOf(kind), count: parts.length, recipes: parts.map(name => ({name}))}}
}
const training = {readAt: now - 3600, pet: {name: 'Fixture Owl', family: 'Owl', level: 58},
  names: ['Fixture Claw', 'Fixture Bite', 'Fixture Prowl', 'Fixture Dive'],
  rows: '1,2,1,1,1,990300,;1,2,2,4,8,990301,;1,2,8,25,56,990302,;2,1,7,21,0,990303,;2,3,8,26,60,990304,2;4,3,,15,30,990306,',
  earlier: [{at: now - 90000, family: 'Cat', rows: '3,2,3,990305;2,1,6,990307'}]}
const stable = {readAt: now - 86400, slots: 2, maxSlots: 2, pets: [
  {slot: 1, name: 'Fixture Owl', level: 58, family: 'Owl', loyalty: 'Best Friend', loyaltyLevel: 6},
  {slot: 2, name: 'Fixture Cat', level: 60, family: 'Cat', loyalty: 'Best Friend', loyaltyLevel: 6, foods: ['Meat'],
    abilities: [{spell: 990302, name: 'Fixture Claw', rank: 8}, {spell: 990308, name: 'Fixture Growl'}]}]}
const talents = {status: 'unavailable', reason: 'no pet talent API'}
const pet = {present: true, name: 'Fixture Owl', family: 'Owl', level: 58, happiness: 3, abilities: [{spell: 990303, name: 'Fixture Bite', rank: 7}], talents}
function live(kinds = {beastTraining: training, stable}, {version = '0.4.72', job = 'HUNTER', level = 60, petData = pet} = {}) {
  return projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: {player: {...meta, data: {name: 'Oak', level, class: job}}, ...(petData ? {pet: {...meta, data: petData}} : {}),
      talents: {...meta, data: {active: 1, unspent: 0, source: 'C_ClassTalents', groups: [], specGroups: 1}}},
    client: {...meta, data: {version}},
    recipes: Object.fromEntries(Object.entries(kinds).map(([kind, body]) => [keyOf(kind), carrier(kind, body)]))}}})
}
const ask = (tool, args, state = live()) => callTool(resolveTool(tool, args), args, assembleState(null, state), now).structuredContent
const views = {detail: ['character', {view: 'detail', section: 'pet'}, out => out.pet], full: ['character', {view: 'detail'}, out => out.live.pet],
  talents: ['character', {view: 'talents'}, out => out.pet], raid: ['readiness', {view: 'raid'}, out => out.pet]}
const stepIds = out => (out.playerSteps?.procedures ?? []).map(row => row.id)

test('the addon reads the Beast Training list and changes nothing in the window', () => {
  execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'beast-training'], {stdio: 'pipe'})
})

test('every pet answer names the stabled pets and the learned abilities', () => {
  for (const [name, [tool, args, of]] of Object.entries(views)) {
    const out = ask(tool, args), found = of(out)
    assert.equal(found.stabledPets.as_of, iso(now - 86400), name)
    const [cat, ...rest] = found.stabledPets.pets
    assert.deepEqual([rest.length, cat.name, cat.family, cat.level, cat.loyalty, cat.abilities],
      [0, 'Fixture Cat', 'Cat', 60, 6, ['Fixture Claw 8', 'Fixture Growl']], name + ': the pet that is out is not repeated')
    const {learnedAbilities: known} = found
    assert.deepEqual([known.status, known.as_of, known.readWith.family], ['known', iso(now - 3600), 'Owl'], name)
    assert.deepEqual(known.canTeach, [{ability: 'Fixture Claw', ranks: '1-2, 8', trainingPoints: 25, petLevel: 56}, {ability: 'Fixture Prowl', ranks: '3'}], name)
    assert.deepEqual(known.alreadyKnown, [{ability: 'Fixture Bite', ranks: '6-7'}], name)
    assert.deepEqual(known.notAvailable, [{ability: 'Fixture Bite', ranks: '8', requires: ['pet level 60', 'Fixture Bite']}, {ability: 'Fixture Dive'}], name)
    assert.match(known.note, /not listed is unconfirmed/)
    assert.match(known.note, /trainingPoints are the pet’s points, not gold/)
    assert.match(found.petAdvice, /Beast Lore \(野兽知识\)/)
    assert.equal(JSON.stringify(out).split('Before advising to tame').length, 2, name + ': once')
    assert.deepEqual(stepIds(out).filter(step => ['stable', 'beast_training'].includes(step)), [], name)
  }
})

test('what was not read comes with the steps, once, and never as an empty list', () => {
  for (const [name, [tool, args, of]] of Object.entries(views)) {
    const out = ask(tool, args, live({})), found = of(out)
    assert.deepEqual([found.stabledPets.status, found.learnedAbilities.status], ['unknown', 'unknown'], name)
    assert.equal(found.learnedAbilities.canTeach, undefined)
    assert.deepEqual(stepIds(out).filter(step => ['stable', 'beast_training'].includes(step)), ['stable', 'beast_training'], name)
    const old = ask(tool, args, live({stable}, {version: '0.4.71'}))
    assert.match(of(old).learnedAbilities.needs, /0\.4\.72/, name)
    assert.ok(stepIds(old).includes('update_addon') && stepIds(old).includes('beast_training'), name)
  }
  const [en, zh] = ['en', 'zh'].map(lang => ask('character', {view: 'detail', section: 'pet', lang}, live({stable})).playerSteps.procedures.find(row => row.id === 'beast_training'))
  assert.match(en.steps.join(' '), /Beast Training.*Already Known/)
  assert.match(zh.steps.join(' '), /训练野兽.*已经学会/)
})

test('a filtered list is called partial, and an ability seen both ways counts as learned', () => {
  const out = ask(...views.detail.slice(0, 2), live({stable, beastTraining: {...training, hidden: ['available', 'used'], rows: '1,1,8,25,0,990302,', earlier: [{at: now - 7200, family: 'Owl', rows: '1,2,8,990302'}]}}))
  assert.match(out.pet.learnedAbilities.partial, /available, already known/)
  assert.deepEqual([out.pet.learnedAbilities.canTeach, out.pet.learnedAbilities.alreadyKnown], [[{ability: 'Fixture Claw', ranks: '8'}], []])
  assert.ok(stepIds(out).includes('beast_training'))
})

test('a pet taken out since the stable was read is pointed out', () => {
  const {stabledPets} = ask(...views.detail.slice(0, 2), live(undefined, {petData: {...pet, name: 'Fixture Cat', family: 'Cat', level: 60}})).pet
  assert.deepEqual(stabledPets.pets.map(row => [row.name, row.wasOut]), [['Fixture Owl', true], ['Fixture Cat', undefined]])
  assert.match(stabledPets.note, /changed since/)
})

test('nobody but a hunter with a pet sees any of it', () => {
  for (const state of [live(undefined, {job: 'WARRIOR'}), live({}, {job: 'WARLOCK'}), live({}, {level: 9, petData: {present: false}})]) {
    for (const [name, [tool, args]] of Object.entries(views)) {
      const out = ask(tool, args, state)
      assert.doesNotMatch(JSON.stringify(out), /stabledPets|learnedAbilities|petAdvice/, name)
      assert.ok(!stepIds(out).includes('beast_training'), name)
    }
  }
})

test('a long list stays whole within the answer', () => {
  const names = Array.from({length: 40}, (_, i) => 'Fixture Ability ' + i)
  const rows = names.flatMap((_, i) => Array.from({length: 9}, (_, r) => `${i + 1},${r < 8 ? 2 : 3},${r + 1},25,${r * 7 + 1},${990300 + i * 10 + r},`)).join(';')
  const {learnedAbilities: known} = ask(...views.detail.slice(0, 2), live({stable, beastTraining: {...training, names, rows, earlier: undefined}})).pet
  assert.equal(known.canTeach.length, 40)
  assert.deepEqual([known.canTeach[39].ranks, known.notAvailable.length, known.moreNotAvailable], ['1-8', 12, 28])
})

test('a malformed record never passes, in whole or in part', () => {
  const stored = body => live({beastTraining: body}).characters[id].sections.beastTraining?.data
  assert.deepEqual(stored(training), training)
  assert.deepEqual(stored({...training, rows: ''}), {...training, rows: ''})
  for (const bad of [{rows: '1,4,1,1,1,1,'}, {rows: '9,2,1,1,1,1,'}, {rows: '1,2,1,1,1,1'}, {rows: '1,3,1,1,1,1,9'}, {rows: [1]}, {names: ['a|b']}, {readAt: undefined},
    {pet: {family: 'Owl'}}, {hidden: ['other']}, {earlier: [{at: 1, family: 'Cat', rows: '3,3,3,1'}]}]) {
    assert.equal(stored({...training, ...bad}), undefined, JSON.stringify(bad))
  }
})

test('a class without a pet is never asked to summon one', () => {
  // The addon reports "hunter or warlock only", and every helper cuts that down to collector_unavailable.
  const petless = (job, reported = true) => {
    const state = live({}, {job, petData: null})
    if (reported) state.characters[id].unavailable = {pet: {...meta, reason: 'collector_unavailable'}}
    return state
  }
  for (const reported of [true, false]) {
    for (const [name, [tool, args]] of Object.entries(views)) {
      const out = ask(tool, args, petless('MAGE', reported)), text = JSON.stringify(out)
      assert.ok(!stepIds(out).includes('pet'), name)
      assert.doesNotMatch(text, /collector_unavailable|Not read yet: [^."]*\bpet\b/, name)
      const {pet: found} = views[name][2](out)?.status ? {pet: views[name][2](out)} : out
      if (found) assert.deepEqual([found.status, /Hunters and Warlocks/.test(found.reason)], ['not_applicable', true], name)
    }
    const raid = ask('readiness', {view: 'raid'}, petless('MAGE', reported))
    assert.equal(raid.checklist.find(row => row.check === 'pet').status, 'not_applicable')
    assert.ok(stepIds(ask('readiness', {view: 'raid'}, petless('WARLOCK', reported))).includes('pet'), 'a warlock is still asked')
  }
})
