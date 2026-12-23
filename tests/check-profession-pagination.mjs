import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {expanded, expandResult} from './provenance.mjs'
import {dispatchMcp} from '../server/worker.mjs'
const callTool = expanded(compactCallTool)

const id = 'fixture-recipes', now = 1797116400
const recipes = (start, count) => Array.from({length: count}, (_, i) => ({
  name: 'Synthetic "配方" ' + (start + i), spell: 70000 + start + i, item: start + i,
  min: 1, max: 2, mats: [[2453, 2], [2454, 1]],
}))
const saved = (name, rows) => ({name, learnedCount: rows.length, observedAt: now, recipes: rows})
const snapshot = professions => ({characters: [{id, savedRecipes: {professions}}], markets: {}, savedUTC: {}})
const rowsOf = data => Object.values(data.recipes).flatMap(group => group.recipes ?? [])

test('self-host snapshot pages resume at the requested recipe and cross profession boundaries exactly once', async () => {
  const sets = [saved('Alchemy', recipes(91000, 73)), saved('Fishing', []), saved('First Aid', recipes(93000, 11))]
  const doc = snapshot(Object.fromEntries(sets.map(group => [group.name, group])))
  const env = {DATA: {get: key => key === 'latest' ? doc : null}}
  const read = async offset => {
    const response = await dispatchMcp({jsonrpc: '2.0', id: '"'.repeat(128), method: 'tools/call',
      params: {name: 'professions', arguments: {view: 'recipes', offset}}}, 'https://fixture.example', env)
    const wire = await response.text()
    assert.ok(Buffer.byteLength(wire) <= 48 * 1024)
    const {result: compact, error} = JSON.parse(wire)
    assert.equal(error, undefined)
    const result = expandResult(compact)
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
    return result.structuredContent
  }
  assert.equal(rowsOf(await read(8))[0].item, 91008)
  const expected = sets.flatMap(group => group.recipes.map(row => row.item))
  const seen = []
  while (seen.length < expected.length) {
    const data = await read(seen.length)
    const rows = rowsOf(data)
    assert.ok(rows.length)
    assert.equal(data.page.offset, seen.length)
    assert.equal(data.recipes.Alchemy.count, 73)
    assert.equal(data.recipes.Fishing, undefined) // An empty list is not a captured one.
    assert.equal(data.recipes['First Aid'].startOffset, 73)
    for (const row of rows) {
      assert.deepEqual(row.makes, [1, 2])
      assert.deepEqual(row.reagents.map(m => m.quantity), [2, 1])
      assert.equal(row.reagentsComplete, true)
      assert.equal(row.src, 'savedvariables:DungeonsForeverProf')
      assert.equal(row.as_of, new Date(now * 1000).toISOString())
      seen.push(row.item)
    }
    assert.equal(data.page.nextOffset, seen.length < expected.length ? seen.length : undefined)
  }
  assert.deepEqual(seen, expected)
  assert.equal(rowsOf(await read(73))[0].item, 93000)
  for (const offset of [84, 999]) {
    const data = await read(offset)
    assert.deepEqual(rowsOf(data), [])
    assert.equal(data.page?.nextOffset, undefined)
  }
})

test('mixed live and saved captures use the newest set, localized labels and actual row counts', () => {
  const group = {source: 'general.log', eventTime: now + 1,
    data: {profession: '炼金术', rank: 225, count: 100, recipes: recipes(91000, 9)}}
  const live = {currentCharacter: id, characters: {[id]: {recipes: {'炼金术': group},
    sections: {skills: {eventTime: now, data: {skills: [{name: 'Alchemy', rank: 225}]}}}}}}
  const input = assembleState(snapshot({a: saved('Alchemy', recipes(82000, 3)), b: saved('Cooking', recipes(94000, 3))}), live)
  const read = offset => callTool('professions', {view: 'recipes', lang: 'zh', offset}, input, now + 2).structuredContent
  const data = read(8)
  assert.deepEqual(rowsOf(data).map(row => row.item), [91008, 94000, 94001, 94002])
  assert.equal(data.recipes.炼金术.rank, 225)
  assert.equal(data.recipes.烹饪.startOffset, 9)
  assert.equal(data.skills.list[0].rank, 225)
  assert.equal(data.page?.nextOffset, undefined)
  for (const offset of [-1, 1.5, '8']) assert.equal(rowsOf(read(offset))[0].item, 91000)
})

test('a single oversized recipe stays identifiable and does not strand the next recipe', () => {
  const rows = recipes(92000, 2)
  rows[0].mats = Array.from({length: 300}, (_, i) => [5000 + i, 1])
  const input = assembleState(snapshot({a: saved('Engineering', rows)}), null)
  const read = offset => {
    const result = callTool('professions', {offset}, input, now)
    assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
    return result.structuredContent
  }
  const first = read(0)
  assert.equal(rowsOf(first)[0].item, 92000)
  assert.equal(rowsOf(first)[0].reagentsComplete, false)
  assert.match(rowsOf(first)[0].warning, /budget/)
  assert.equal(first.page.nextOffset, 1)
  assert.deepEqual(rowsOf(read(first.page.nextOffset)).map(row => row.item), [92001])
})

test('an oversized profession directory cannot hide a remaining recipe or its continuation', () => {
  const groups = Object.fromEntries(Array.from({length: 100}, (_, i) =>
    [i, saved('Group ' + i, recipes(95000 + i, 1))]))
  const input = assembleState(snapshot(groups), null)
  for (const offset of [0, 8, 99, 100]) {
    const result = callTool('professions', {offset}, input, now)
    assert.ok(Buffer.byteLength(JSON.stringify(result)) + 1024 <= 48 * 1024)
    const data = result.structuredContent
    const rows = rowsOf(data)
    if (offset < 100) {
      assert.equal(rows[0].item, 95000 + offset)
      assert.equal(rows[0].reagents.length, 2)
    } else assert.deepEqual(rows, [])
    assert.equal(data.page.nextOffset, offset + rows.length < 100 ? offset + rows.length : undefined)
  }
})
