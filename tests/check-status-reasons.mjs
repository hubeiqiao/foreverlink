import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {resolveTool} from '../server/tool-query.mjs'

// Helpers cut every reason down to collector_unavailable and every addon error down to collector_failed. The status
// answer must say what these words can mean, or an AI reports a broken addon to a player who has no problem.
const now = 1798400000, id = 'fixture-owner'
const meta = {eventTime: now - 60, lineTime: now - 60, observedAt: now - 60, source: 'general.log'}
const gone = {...meta, reason: 'collector_unavailable'}
const live = (job, extra) => projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true},
  characters: {[id]: {sections: {player: {...meta, data: {name: 'Oak', level: 60, class: job}}}, recipes: {}, client: {...meta, data: {version: '0.4.79'}}, ...extra}}})
const ask = (view, state) => callTool(resolveTool('character', {view}), {view}, assembleState(null, state), now).structuredContent

test('status explains a section that was not read', () => {
  const {unavailable} = ask('status', live('MAGE', {unavailable: {pet: gone, prices: gone, recipes: gone, bags: gone}}))
  assert.match(unavailable.pet.meaning, /Hunters and Warlocks/)
  assert.match(unavailable.prices.meaning, /Auctionator or a compatible API/)
  assert.match(unavailable.recipes.meaning, /profession window/)
  assert.match(unavailable.bags.meaning, /could not read/)
  assert.equal(unavailable.bags.reason, 'collector_unavailable', 'the old field stays')
  assert.match(ask('status', live('HUNTER', {unavailable: {pet: gone}})).unavailable.pet.meaning, /could not read/)
})

test('status says that an addon error is no proof of missing data', () => {
  const failed = ask('status', live('HUNTER', {errors: [{...meta, data: {err: 'collector_failed'}}]}))
  assert.equal(failed.recentErrors.length, 1)
  assert.match(failed.recentErrorsNote, /auction window.*closed/)
  assert.equal(ask('status', live('HUNTER')).recentErrorsNote, undefined)
})

test('the sources view explains it too', () => {
  const {pet, bags} = ask('sources', live('MAGE', {unavailable: {pet: gone, bags: gone}})).sources.live
  assert.match(pet.meaning, /Hunters and Warlocks/)
  assert.match(bags.meaning, /could not read/)
})

test('average item level is told apart from a GearScore, and recipes say that they are the learned ones', () => {
  const state = live('MAGE', {})
  const row = {spell: 990100, name: 'Fixture Potion', item: 990200, min: 1, max: 1, mats: [[990201, 1]]}
  state.characters[id].sections.stats = {...meta, data: {itemLevel: {equipped: 60.5, overall: 61}}}
  state.characters[id].recipes.Alchemy = {...meta, data: {profession: 'Alchemy', count: 1, recipes: [row]}}
  const args = {view: 'detail', section: 'stats'}
  const {stats} = callTool(resolveTool('character', args), args, assembleState(null, state), now).structuredContent
  assert.match(stats.itemLevelNote, /not a GearScore/)
  const recipes = callTool(resolveTool('professions', {view: 'recipes'}), {view: 'recipes'}, assembleState(null, state), now).structuredContent
  assert.match(recipes.coverage, /Learned recipes only/)
})
