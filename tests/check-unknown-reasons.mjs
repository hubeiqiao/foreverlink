import assert from 'node:assert/strict'
import {test} from 'node:test'
import {tools} from '../server/tool-query.mjs'
import {capture, detail, id, live, ask} from './journal-records.mjs'

// Every unknown says why, also in the parts of an answer that newer addons fill.
const {start, lists} = capture('lists')
const at = lists.at(-1).at
const snapshot = {version: 1, savedUTC: {}, characters: [{id, level: 21, job: 'HUNTER'}]}
const bare = start.filter(row => ['player', 'quests', 'lockouts', 'auctions', 'travel'].includes(row.kind))
const plain = kind => ({kind, at, body: '', data: {meta: {bindLocation: 'Fixture Inn', currencies: [{id: 7, name: 'Fixture Mark', quantity: 3}]},
  pvp: {rank: 3}, rep: {factions: [{id: 47, name: 'Ironforge', standing: 5, value: 10, max: 6000}]},
  skills: {skills: [{name: 'Fishing', rank: 1, max: 75, kind: 'profession'}]}, talents: {active: 1, source: 'fixture', unspent: 0, groups: [{group: 1, trees: []}]},
  legacy: {trees: [], points: {earned: 1, spent: 0, available: 1, max: 16}}, pet: {present: true, name: 'Fixture', level: 20}, stats: {healthMax: 10}, spellbook: {tabs: []}}[kind]})
const thin = [...bare, ...['meta', 'pvp', 'rep', 'skills', 'talents', 'legacy', 'pet', 'stats', 'spellbook'].map(plain)]
const states = {
  'no records': live(bare.slice(0, 1)), 'old addon': live(thin, {version: '0.4.65'}), 'new addon, nothing read': live(thin), 'histories not started': live(thin, {version: '0.4.67'}),
  'loot sources hidden': live([...thin, {kind: 'lootLedger.unavailable', at, data: {reason: 'fixture'}}], {version: '0.4.67'}), everything: live([...start, ...lists]),
}
const generic = /^(No recorded source timestamp|Null dates and criteria values|See reason)/

function check(value, path) {
  if (Array.isArray(value)) return value.forEach((row, i) => check(row, `${path}[${i}]`))
  if (!value || typeof value !== 'object') return
  // The guide of another addon is optional, and its line stays short (check-guide-step.mjs).
  if ((value.needs !== undefined && !path.endsWith('.restedXp')) || value.status === 'unknown') {
    assert.equal(typeof value.why, 'string', path)
    if (value.needs) assert.doesNotMatch(value.why, generic, path)
  }
  for (const [key, row] of Object.entries(value)) check(row, `${path}.${key}`)
}

for (const [name, state] of Object.entries(states)) test(`every unknown gives its reason: ${name}`, () => {
  for (const saved of [null, snapshot]) {
    for (const tool of tools.filter(tool => tool.name !== 'character_card')) for (const view of tool.inputSchema.properties.view?.enum ?? []) {
      check(ask(state, tool.name, {view, id, item: '2453', quest: '201', instance: 'Barrow Deeps'}, {snapshot: saved}), `${tool.name}/${view}`)
    }
    for (const section of ['stable', 'gearsets', 'titles', 'statistics', 'flights', 'collections', 'completedQuests', 'pvp', 'meta', 'skills', 'currencies', 'pet', 'stats', 'spellbook', 'actionbars', 'auras',
      'progress', 'loot', 'loot.2589']) {
      check(detail(state, section), 'detail/' + section)
    }
  }
})
