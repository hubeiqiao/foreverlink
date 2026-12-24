import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {pythonWithInput} from './python-input.mjs'
import {projectLive} from '../server/live-schema.mjs'

const lines = execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'loot-origin', 'capture'], {encoding: 'utf8'})
  .split('\n').filter(line => /^FLK1 \S+ \d+ /.test(line))
const origins = doc => doc.characters.fixture.events.filter(e => e.kind === 'loot').map(e => e.data.origin)

test('looted, received and crafted items keep their origin through released helpers', () => {
  for (const tag of ['v0.4.9', 'v0.4.10', 'v0.4.44', 'current']) {
    const batch = Object.fromEntries(pythonWithInput(['tests/legacy_addon.py', tag], {basic: lines}).trim().split('\n').map(line => JSON.parse(line)))
    assert.deepEqual(origins(projectLive(batch.basic['/live'])), ['loot', 'pushed', 'crafted'], tag)
  }
})

test('the server still accepts the spelling of addons before 0.4.67, and nothing else', () => {
  const event = origin => ({kind: 'loot', key: 'k' + origin, eventTime: 1796400000, source: 'general.log', data: {id: 2589, count: 1, origin}})
  const doc = projectLive({version: 1, currentCharacter: 'fixture', characters: {fixture: {sections: {},
    events: ['push', 'created', 'pushed', 'crafted', 'loot', 'Private'].map(event)}}})
  assert.deepEqual(origins(doc), ['push', 'created', 'pushed', 'crafted', 'loot', undefined])
})
