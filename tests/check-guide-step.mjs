import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {projectLive} from '../server/live-schema.mjs'
import {liveQuery} from '../server/live-tools.mjs'
import {contextQuery} from '../server/context-tools.mjs'

const now = 1796400000
const id = 'fixture-owner'
const key = '!FLK2:guideStep'.padEnd(121, '_')
const active = {state: 'active', guide: '11-13 Oak Valley', group: 'Fixture Guides', step: 12, total: 40,
  steps: [{index: 12, lines: [{text: 'Talk to Fixture Keeper', done: true}, {text: 'Bring Oak Bracers'}]}]}

function live(body, {version = '0.4.64', at = now - 60} = {}) {
  const parts = body === undefined ? [] : JSON.stringify(body).match(/.{1,500}/gs)
  const meta = {eventTime: at, lineTime: at, observedAt: at, source: 'general.log'}
  return {version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: {player: {...meta, data: {name: 'Oak', level: 60}}, quests: {...meta, data: {count: 0, quests: []}}}, client: {...meta, data: {version}},
    recipes: body === undefined ? {} : {[key]: {...meta, data: {profession: key, count: parts.length, recipes: parts.map(name => ({name}))}}}}}}
}
const guide = (body, options) => liveQuery(null, projectLive(live(body, options)), 'quests', {lang: 'en'}, now).restedXp
const stored = body => projectLive(live(body)).characters[id].sections.guideStep?.data

test('the addon reads, trims and stops the guide step', () => {
  execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'guide-step'], {stdio: 'pipe'})
})

test('the quest answer carries the step on screen', () => {
  assert.deepEqual(guide(active), {status: 'known', guide: active.guide, group: active.group, step: 12, totalSteps: 40, active: active.steps,
    changedAt: new Date((now - 60) * 1000).toISOString(), ageSeconds: 60})
})

test('0.4.63 marked every plain line as done, so only a counted objective keeps it', () => {
  const lines = [{text: 'Talk to Fixture Keeper', done: true}, {text: 'Oak Bracers: 1/1', done: true}, {text: 'Oak Coat: 0/1'}]
  const shown = version => guide({...active, steps: [{index: 12, lines}]}, {version}).active[0].lines
  assert.deepEqual(shown('0.4.63'), [{text: 'Talk to Fixture Keeper'}, lines[1], lines[2]])
  assert.deepEqual(shown(null), shown('0.4.63'))
  assert.deepEqual(shown('0.4.64'), lines)
})

test('next steps mention a guide only when one is followed', () => {
  const snapshot = {characters: [{id, context: {}, level: 60}]}
  const next = body => contextQuery(snapshot, projectLive(live(body)), 'next_steps', {id, lang: 'en'}, now).restedXp
  assert.equal(next(active).step, 12)
  assert.equal(next({state: 'none'}), undefined)
  assert.equal(next(undefined), undefined)
})

test('without a step the answer names what is missing in a few words', () => {
  assert.deepEqual(guide(undefined), {needs: 'RestedXP Guides addon'})
  assert.deepEqual(guide({state: 'absent'}), {needs: 'RestedXP Guides addon'})
  assert.deepEqual(guide({state: 'none'}), {needs: 'a guide picked in RestedXP'})
  assert.deepEqual(guide(false), {status: 'unreadable'})
  // An older ForeverLink addon cannot report the step, so it says nothing about RestedXP.
  assert.deepEqual(guide(undefined, {version: '0.4.62'}), {needs: 'RestedXP Guides and ForeverLink addon 0.4.63+'})
})

test('malformed text is dropped and unknown fields never pass', () => {
  assert.deepEqual(stored(active), active)
  assert.deepEqual(projectLive({...live(), characters: {[id]: {sections: {guideStep: {eventTime: now, data: active}}}}}).characters[id].sections.guideStep.data, active)
  for (const bad of [{guide: ''}, {guide: 5}, {steps: []}, {steps: 'x'}, {steps: [{lines: [{text: 'a\nb'}]}]}, {steps: [{lines: [{text: 'x'.repeat(301)}]}]}, {state: 'other'}])
    assert.equal(stored({...active, ...bad}), undefined, JSON.stringify(bad))
  assert.equal(stored({...active, total: 3}).total, undefined)
  const many = Array.from({length: 30}, (_, i) => ({index: i + 1, lines: Array.from({length: 30}, () => ({text: 'x'}))}))
  assert.deepEqual([stored({...active, steps: many}).steps.length, stored({...active, steps: many}).steps[0].lines.length], [8, 12])
  assert.doesNotMatch(JSON.stringify(stored({...active, player: 'Private', steps: [{...active.steps[0], owner: 'Private'}]})), /Private/)
})
