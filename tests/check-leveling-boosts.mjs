import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {expanded} from './provenance.mjs'
import table from '../data/leveling-boosts.json' with {type: 'json'}

const callTool = expanded(compactCallTool)
const now = Math.floor(Date.now() / 1000), id = 'fixture-alt'
const meta = {eventTime: now - 60, lineTime: now - 60, observedAt: now - 60, source: 'general.log'}
const state = ({level = 20, job = 'WARRIOR', money = 100000, buffs = [], prices = {3391: 900, 787: 50, 4592: 80, 21072: 40}} = {}) => ({
  version: 1, currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true}, characters: {[id]: {sections: {
    player: {...meta, data: {name: 'Fixture', level, class: job, faction: 'Alliance', money}}, ...(buffs ? {auras: {...meta, data: {buffs}}} : {}),
    ...(prices ? {ahScan: {...meta, data: {at: now - 600, market: 'faction', house: 'faction', items: Object.entries(prices).map(([item, price]) => [Number(item), price, 40])}}} : {})}}}})
const ask = (options, lang = 'en', view = ['journal', {view: 'next'}]) => {
  const args = {id, lang, ...view[1]}
  return callTool(resolveTool(view[0], args), args, assembleState(null, state(options)), now).structuredContent.levelingBoosts
}

test('the table holds buyable items with a level, a length and an effect', () => {
  assert.equal(table.foodXpPercent, 5)
  for (const [item, kind, level, minutes, stats, en, zh] of table.items) {
    assert.ok(item > 0 && ['food', 'elixir'].includes(kind) && level >= 0 && level < 60 && minutes >= 10 && en && zh, String(item))
    assert.ok(Object.keys(stats).length && Object.values(stats).every(value => value > 0), String(item))
  }
})

test('a character below 60 gets city buffs of its side, a character at 60 gets nothing', () => {
  const {cityBuffs, note} = ask({})
  assert.deepEqual(cityBuffs.buffs.map(row => [row.name, row.state]), [['Rallying Cry of the Dragonslayer', 'not_active'], ['Might of Stormwind', 'not_active']])
  assert.match(note, /Food also gives \+5% experience/)
  assert.equal(ask({level: 60}), undefined)
  assert.ok(ask({}, 'en', ['character', {view: 'talents'}]), 'a talent question while leveling')
})

test('an active buff shows its end, and unread buffs stay unknown', () => {
  const [cry] = ask({buffs: [{name: 'x', spellID: 1304452, remainingSeconds: 3000}]}, 'zh').cityBuffs.buffs
  assert.deepEqual([cry.name, cry.state, cry.endsAt], ['屠龙者的咆哮', 'active', new Date((now - 60 + 3000) * 1000).toISOString()])
  assert.equal(ask({buffs: [{name: 'x', spellID: 1304452, remainingSeconds: 30}]}).cityBuffs.buffs[0].state, 'not_active')
  const unread = ask({buffs: null}).cityBuffs
  assert.ok(unread.buffs.every(row => row.state === 'unknown') && unread.unread)
})

test('only usable, priced and affordable items for the class are offered', () => {
  const names = options => ask(options).buy.items.map(row => row.name)
  assert.deepEqual(names({}).sort(), ['Elixir of Ogre Strength', 'Longjaw Mud Snapper'])
  assert.deepEqual(names({level: 19}), ['Longjaw Mud Snapper'], 'the elixir needs level 20')
  assert.deepEqual(names({job: 'MAGE'}), ['Smoked Sagefish'])
  const poor = ask({money: 500})
  assert.equal(poor.buy.items.length, 0)
  assert.match(poor.buy.reason, /cost more than 5%/)
  assert.match(ask({prices: null}).buy.reason, /No price of these items is known/)
})
