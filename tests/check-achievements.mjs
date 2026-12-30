import assert from 'node:assert/strict'
import {test} from 'node:test'
import maps from '../data/exploration.json' with {type: 'json'}
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {expanded} from './provenance.mjs'
import {projectLive} from '../server/live-schema.mjs'
const callTool = expanded(compactCallTool)

const id = 'achievement-fixture'
const now = 1796402000
const section = data => ({data, source: 'general.log', eventTime: now})
const stv = {id: 781, name: 'Explore Stranglethorn Vale', category: 'Eastern Kingdoms', done: 26, total: 27,
  criteria: [{name: "Zul'Gurub", have: 0, need: 1}]}
const eastern = {id: 62353, name: '探索东部王国', done: 0, total: 1, criteria: [{name: '荆棘谷'}]}
const totals = {completed: 30, total: 111, points: 1}
const fixture = (achievements, exploration) => ({currentCharacter: id, characters: {[id]: {sections: {
  ...(achievements ? {achievements: section(achievements)} : {}),
  ...(exploration ? {exploration: section(exploration)} : {}),
}}}})
const read = (query, live, extra = {}) => callTool('character', {view: 'detail', section: query, ...extra},
  assembleState(null, live), now).structuredContent

test('the achievements section says the game has none and names what it has instead', () => {
  for (const live of [fixture(), fixture({...totals, open: [stv, eastern]})]) {
    for (const [query, lang] of [['achievements', 'en'], ['achievements.781', 'en'], ['achievements.荆棘谷', 'zh']]) {
      const {achievements, evidence} = read(query, live, {lang})
      assert.equal(achievements.status, 'not_in_game')
      assert.match(achievements.why, /no achievement/)
      assert.match(achievements.instead.legacyChallenges, /section legacyChallenges/)
      assert.match(achievements.instead.statistics, /section statistics/)
      assert.doesNotMatch(JSON.stringify([achievements, evidence]), /Stranglethorn|general\.log|"completed"/)
    }
  }
})

test('an achievements record from an older addon is accepted but not shown anywhere else', () => {
  const map = maps.maps['1434']
  const live = fixture({...totals, open: [stv]},
    {zones: [{mapID: 1434, artID: map.artID, explored: Object.keys(map.areas).map(Number)}]})
  assert.equal(projectLive(live).characters[id].sections.achievements.data.completed, 30)
  assert.equal(read(undefined, live).live.achievements, undefined)
  const zone = read('exploration.Stranglethorn Vale', live)
  assert.equal(zone.exploration.remaining, 0)
  assert.equal(zone.exploration.achievement, undefined)
  assert.ok(!zone.evidence.some(row => row.src.endsWith('/achievements')))
})

test('the Worker projection still bounds and validates achievement lists from an older addon', () => {
  const raw = fixture({...totals, open: [null, {id: 'private'}, {...stv, ignored: 'Private',
    name: '界'.repeat(513), criteria: Array.from({length: 70}, (_, i) =>
      ({name: i === 0 ? '界'.repeat(513) : "Zul'Gurub", have: i, need: 'bad', ignored: 'Private'}))},
  ...Array.from({length: 300}, (_, i) => ({id: 70000 + i, name: 'Fixture Achievement ' + i}))]})
  const projected = projectLive(raw).characters[id].sections.achievements.data
  assert.equal(projected.open.length, 256)
  assert.equal(projected.open[0].id, 781)
  assert.equal(projected.open[0].name, undefined)
  assert.equal(projected.open[0].criteria.length, 64)
  assert.equal(projected.open[0].criteriaTruncated, true)
  assert.deepEqual(projected.open[0].criteria[0], {have: 0})
  assert.equal(projected.openTruncated, true)
  assert.doesNotMatch(JSON.stringify(projected), /Private/)
  const stress = fixture({...totals, open: Array.from({length: 100}, (_, i) => ({
    id: 70000 + i, name: '界'.repeat(170), criteria: Array.from({length: 64}, () => ({name: '界'.repeat(170), have: 0, need: 1})),
  }))})
  const data = projectLive(stress).characters[id].sections.achievements.data
  assert.ok(Buffer.byteLength(JSON.stringify(data)) <= 144 * 1024)
})
