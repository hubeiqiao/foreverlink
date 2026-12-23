import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {tools, normalizeArguments, resolveTool} from '../server/tool-query.mjs'
import {projectSnapshot} from '../server/live-schema.mjs'

const now = 1796402000, id = 'fixture-one'
const stamp = t => new Date((now + t) * 1000).toISOString()
const capture = (data, t) => ({data, source: 'general.log', eventTime: now + t})
const snapshot = fields => projectSnapshot({savedUTC: {'fixture-BagBrother': stamp(-1)}, characters: [{id, ...fields}]})
const read = (name, saved, sections, recipes) => callTool(name, {}, assembleState(saved,
  {currentCharacter: id, characters: {[id]: {sections, recipes}}}), now, {renderCard: name === 'summary'}).structuredContent

test('level and cash compare per-character timestamps independently, ignoring unrelated equipment and file dates', () => {
  const saved = snapshot({level: 45, levelAt: stamp(-20), levelSource: 'SavedVariables:BagBrother',
    copper: 300, cashSource: 'SavedVariables:BagBrother', cashAt: stamp(-90)})
  const sections = {player: capture({money: 0, level: 40}, -50), equip: capture({items: []}, -2)}
  const out = read('summary', saved, sections)
  for (const row of [out.characters[0], out.card, read('whoami', saved, sections).character]) {
    assert.deepEqual([row.level, row.level_source, row.level_as_of], [45, 'SavedVariables:BagBrother', stamp(-20)])
    assert.deepEqual([row.copper, row.cash_source, row.cash_as_of], [0, 'general.log/player', stamp(-50)])
  }
  sections.player = capture({level: 46, money: 5}, -10)
  assert.equal(read('summary', saved, sections).characters[0].level_source, 'general.log/player')
  assert.equal(read('summary', saved, sections).characters[0].level, 46)
  assert.equal(read('summary', saved, sections).characters[0].copper, 5)
  saved.characters[0].cashAt = stamp(-10)
  assert.equal(read('summary', saved, sections).characters[0].copper, 5)
})

test('a newer saved roster cannot discard an observed rank or borrow one from another profession', () => {
  const recipe = {name: 'Fixture', mats: [[101, 3]]}
  const saved = snapshot({savedRecipes: {professions: {one: {name: 'Alchemy', observedAt: now, recipes: [recipe]},
    two: {name: 'Tailoring', observedAt: now, recipes: [recipe]}}}})
  const recipes = {'炼金术': capture({profession: '炼金术', rank: 120, max: 150, recipes: []}, -60)}
  const skills = capture({skills: [{name: 'Alchemy', rank: 145, max: 150}]}, -15)
  const out = read('professions', saved, {skills}, recipes)
  assert.deepEqual([out.recipes.Alchemy.rank, out.recipes.Alchemy.max, out.recipes.Alchemy.rank_as_of], [145, 150, stamp(-15)])
  assert.equal(out.recipes.Tailoring.rank, null)
  const partial = read('professions', saved, {}, recipes)
  assert.equal(partial.recipes.Alchemy.rank, 120)
  assert.equal(partial.skills.partial, true)
  assert.deepEqual(partial.skills.list.map(row => [row.name, row.rank, row.rank_as_of]), [['Alchemy', 120, stamp(-60)]])
})

test('hosted snapshot preserves a legacy faction scan and dated profession rank', () => {
  const saved = snapshot({savedRecipes: {ahScan: {market: 'faction', at: now - 20, items: [[101, 7, 3, 3, 7]]},
    professions: {one: {name: 'Alchemy', observedAt: now - 10, rank: 144, max: 150,
      recipes: [{name: 'Potion', min: 1, max: 1, mats: [[101, 3]]}]}}}})
  const out = read('professions', saved, {}, {})
  assert.equal(out.recipes.Alchemy.recipes[0].reagentCostCopper, 21)
  assert.equal(out.recipes.Alchemy.rank, 144)
  assert.equal(out.recipes.Alchemy.rank_as_of, stamp(-10))
})

test('every grouped view with an id keeps the selected record and its age, including news and cards', () => {
  const saved = snapshot({job: 'HUNTER', level: 40})
  const failures = []
  for (const {name, inputSchema: {properties}} of tools) {
    if (!properties.id) continue
    for (const view of properties.view.enum) {
      const raw = {view, id}
      const args = normalizeArguments(name, raw)
      const input = assembleState(saved, null, null, {current: 'fixture-two'})
      const result = callTool(resolveTool(name, args), args, input, now, {renderCard: name === 'character_card'})
      const record = result.structuredContent.characterObservation
      if (record?.id !== id || record.current || record.ageSeconds !== 1 || record.source !== 'snapshot') {
        failures.push(name + '/' + view)
      }
    }
  }
  assert.deepEqual(failures, [])
})
