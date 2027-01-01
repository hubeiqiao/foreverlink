import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'

const now = 1796400060
const id = 'fixture-owner'
const NEW = /0\.4\.66/
// Runs the addon in one mode and returns its last record of each kind, plus every record sent.
function addon(mode) {
  const parts = new Map(), sent = [], last = {}
  const out = execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'character-panels', mode], {encoding: 'utf8'})
  for (const line of out.split('\n')) {
    const [, seq, kind, part, count, body] = line.match(/^FLK1 \S+ (\d+) (\S+) (\d+)\/(\d+) \d+ (.*)$/) ?? []
    if (!seq) continue
    parts.set(seq, (parts.get(seq) ?? '') + body)
    if (part === count) {
      const data = JSON.parse(parts.get(seq))
      sent.push([kind === 'recipes' ? data.profession.replace(/_+$/, '') : kind, data])
    }
  }
  for (const [kind, data] of sent) {
    if (kind.startsWith('!FLK2:')) { last[kind] = JSON.parse(data.recipes.map(r => r.name).join('')); continue }
    if (kind.endsWith('.unavailable')) delete last[kind.slice(0, -12)]
    else delete last[kind + '.unavailable']
    last[kind] = data
  }
  return {last, sent: sent.map(([kind]) => kind), records: sent, text: JSON.stringify(sent)}
}
const meta = {eventTime: now - 60, lineTime: now - 60, observedAt: now - 60, source: 'general.log'}
const wrap = data => ({...meta, data})
function live(sections, version = '0.4.66', unavailable = {}) {
  return projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: Object.fromEntries(Object.entries({player: {name: 'Oak', level: 60, class: 'HUNTER'}, ...sections}).map(([k, v]) => [k, wrap(v)])),
    unavailable: Object.fromEntries(Object.entries(unavailable).map(([k, reason]) => [k, {...meta, reason}])),
    client: wrap({version}), recipes: {}}}})
}
const ask = (tool, args, state) => callTool(resolveTool(tool, args), args, assembleState(null, state), now).structuredContent
const kinds = ['skills', 'talents', 'stats', 'pvp', 'meta', 'rep', 'spellbook', 'actionbars', 'auras']
const pick = last => Object.fromEntries(kinds.filter(k => last[k]).map(k => [k, last[k]]))
const full = addon('capture').last
const state = live(pick(full))
const absent = addon('absent').last
// What an addon from before 0.4.66 sends.
const old = {
  skills: {skills: full.skills.skills}, talents: {active: 1, source: 'C_ClassTalents', unspent: 4, groups: [{group: 1, trees: full.talents.groups[1].trees}]},
  stats: {meleeCrit: 18.25, armor: 2300}, pvp: {rank: 5, weekHonor: 850, yesterdayHonor: 320, honorableKills: {yesterday: 9}},
  meta: {currencies: full.meta.currencies}, rep: {factions: full.rep.factions, collapsed: ['Fixture Hidden']},
  spellbook: {tabs: full.spellbook.tabs}, actionbars: {slots: [{slot: 1, type: 'spell', id: 75, name: 'Auto Shot'}], bindings: []},
}
const oldState = live(old, '0.4.65')

test('yesterday\'s dishonorable kills are never shown as honor', () => {
  assert.equal(full.pvp.yesterdayHonor, undefined)
  for (const s of [state, oldState, {...oldState, characters: {[id]: {...oldState.characters[id], sections: {...oldState.characters[id].sections, pvp: wrap(old.pvp)}}}}]) {
    for (const [tool, args] of [['character', {view: 'pvp'}], ['character', {view: 'detail', section: 'pvp'}], ['character', {view: 'detail'}]]) {
      assert.doesNotMatch(JSON.stringify(ask(tool, args, s)), /yesterdayHonor/, JSON.stringify(args))
    }
  }
})

test('skills: weapons and defense answer apart from professions', () => {
  assert.deepEqual(full.skills.skills.map(s => s.name), ['Alchemy', 'Fishing', 'Cooking'])
  assert.deepEqual(full.skills.other.map(s => [s.name, s.rank, s.bonus]), [['Swords', 291, 5], ['Daggers', 1, 0], ['Defense', 300, 12], ['Riding', 75, 0]])
  const {skills} = ask('character', {view: 'detail', section: 'skills'}, state)
  assert.deepEqual(skills.weapons, [{skill: 'Swords', rank: 291, max: 300, bonus: 5, total: 296}, {skill: 'Daggers', rank: 1, max: 300}])
  assert.equal(skills.defense.total, 312)
  assert.deepEqual(skills.collapsedGroups, ['Languages'])
  const before = ask('character', {view: 'detail', section: 'skills'}, oldState).skills
  assert.equal(before.weapons, undefined)
  assert.match(before.weaponsAndDefense.needs, NEW)
  assert.equal(before.professions.length, 3)
  const unread = ask('character', {view: 'detail', section: 'skills'}, live({skills: absent.skills})).skills
  assert.match(unread.weaponsAndDefense.needs, /next read/)
})

test('professions: not loaded yet is unknown, and none is said only after a second read', () => {
  const list = data => ask('professions', {}, live({skills: data})).skills
  // The Skills panel shows Alchemy, but the profession API has not answered.
  const waiting = addon('no-professions').last.skills
  assert.equal(waiting.skills, undefined)
  assert.ok(waiting.other.length)
  assert.ok(!waiting.other.some(s => s.name === 'Alchemy'), 'a profession is not another skill')
  assert.equal(list(waiting).status, 'unknown')
  assert.equal(list(waiting).list, undefined)
  assert.match(list(waiting).reason, /not loaded/)
  assert.equal(ask('character', {view: 'detail', section: 'skills'}, live({skills: waiting})).skills.professions.status, 'unknown')
  // The first read could not tell. The second read found them.
  const late = addon('late-professions')
  assert.deepEqual(late.records.filter(([kind]) => kind === 'skills').map(([, data]) => data.skills?.length), [undefined, 3])
  // Two reads, and the panel shows no profession either.
  const none = addon('none')
  assert.deepEqual(none.records.filter(([kind]) => kind === 'skills').map(([, data]) => data.skills), [undefined, []])
  assert.deepEqual([list(none.last.skills).status, list(none.last.skills).list], ['known', []])
  assert.deepEqual(ask('character', {view: 'detail', section: 'skills'}, live({skills: none.last.skills})).skills.professions, [])
})

test('talents: both groups with their trees and own unspent points', () => {
  const out = ask('character', {view: 'talents'}, state)
  assert.equal(out.activeGroup, 2)
  assert.deepEqual(out.groups.map(g => [g.group, g.active, g.unspentPoints, g.trees.map(t => [t.tree ?? t.name, t.points ?? t.spent])]), [
    [1, false, 6, [['Beast Mastery', 0], ['Marksmanship', 2], ['Survival', 3]]], [2, true, 4, [['Beast Mastery', 6], ['Marksmanship', 5], ['Survival', 0]]]])
  assert.equal(out.otherSpec, undefined)
  assert.equal(ask('character', {view: 'talents'}, live({talents: addon('one-spec').last.talents})).otherSpec.status, 'none')
  const unloaded = addon('unloaded-spec').last.talents
  assert.deepEqual([unloaded.groups.length, unloaded.unreadGroups], [1, [1]])
  assert.equal(ask('character', {view: 'talents'}, live({talents: unloaded})).otherSpec.status, 'unknown')
  const before = ask('character', {view: 'talents'}, oldState)
  assert.deepEqual([before.activeGroup, before.groups[0].group, before.groups[0].active], [null, null, true])
  assert.match(before.otherSpec.needs, NEW)
  for (const mode of ['absent', 'secret', 'error']) assert.equal(addon(mode).last.talents.specGroups, undefined, mode)
})

test('/flk copy shows the active talents when the other group was not read', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flk-copy-'))
  try {
    const file = path.join(dir, 'ForeverLink.lua'), row = (kind, body) => `${kind} = {owner = "o", t = ${now}, body = [==[${JSON.stringify(body)}]==]}`
    fs.writeFileSync(file, `ForeverLinkDB = {last = {${row('player', {name: 'Oak', level: 60})}, ${row('talents', addon('unloaded-spec').last.talents)}}}`)
    assert.match(execFileSync('luajit', ['tests/copy_render.lua', file, 'en'], {encoding: 'utf8'}), /6\/5\/0/)
  } finally { fs.rmSync(dir, {recursive: true}) }
})

test('stats: the character sheet, and nothing in place of a hidden value', () => {
  const {stats} = ask('character', {view: 'detail', section: 'stats'}, state)
  assert.deepEqual([stats.dodge, stats.hit, stats.haste.ranged, stats.itemLevel], [17.46, {melee: 5.5, offhand: 3.5, ranged: 6.5, spell: 4.5}, 17, {equipped: 61.25, overall: 63.5}])
  assert.equal(stats.block, 0, 'an observed zero stays')
  assert.equal(stats.notRead, undefined)
  const before = ask('character', {view: 'detail', section: 'stats'}, oldState).stats
  assert.match(before.notRead.needs, NEW)
  assert.equal(before.meleeCrit, 18.25)
  // Without a good read before, a read with hidden core numbers sends nothing.
  for (const mode of ['secret', 'error']) {
    assert.equal(addon(mode).last.stats, undefined, mode)
    assert.deepEqual(addon(mode).last['!FLK2:hiddenNow'].kinds, ['auras', 'stats'], mode)
  }
  const one = addon('one-hidden').last.stats
  assert.deepEqual([one.armor, one.meleeCrit], [undefined, 18.25])
  assert.match(ask('character', {view: 'detail', section: 'stats'}, live({stats: one})).stats.notRead.fields, /^armor$/)
  assert.match(ask('character', {view: 'detail', section: 'stats', stat: 'armor'}, live({stats: one})).needs, /next read/)
  const bare = ask('character', {view: 'detail', section: 'stats'}, live({stats: {healthMax: 3500}})).stats.notRead.fields
  for (const field of ['attributes', 'meleeAP', 'rangedAP', 'meleeCrit', 'rangedCrit', 'armor']) assert.match(bare, new RegExp('\\b' + field + '\\b'))
  for (const mode of ['absent']) {
    const {last} = addon(mode)
    for (const key of ['dodge', 'spellPower', 'spellCrit', 'hit', 'haste', 'expertise', 'itemLevel', 'mainDamage', 'defense']) assert.equal(last.stats[key], undefined, mode + ' ' + key)
    assert.match(ask('character', {view: 'detail', section: 'stats'}, live({stats: last.stats})).stats.notRead.needs, /next read/)
  }
})

test('pvp: rank title, season limits and the next reward', () => {
  assert.equal(full.pvp.rankName, 'Fixture Senior Sergeant')
  const out = ask('character', {view: 'pvp'}, state)
  assert.deepEqual(out.season, {number: 1, week: 3, points: 10700, weekMaxRank: 8, weekMaxPoints: 16000, maxRank: 14, maxPoints: 28000,
    endsAt: new Date(full.pvp.season.endsAt * 1000).toISOString(), pointsToWeekCap: 5300})
  assert.deepEqual(out.nextReward, {rank: 7, rewards: ['Fixture Cloak and Tabard']})
  assert.match(ask('character', {view: 'pvp'}, oldState).season.needs, NEW)
  for (const mode of ['absent', 'secret', 'error']) assert.equal(addon(mode).last.pvp.season, undefined, mode)
})

test('currencies: caps, weekly limits and collapsed groups', () => {
  const out = ask('character', {view: 'detail', section: 'currencies'}, state).currencies
  assert.deepEqual(out.list, [{id: 1792, name: 'Honor', quantity: 500, max: 75000},
    {id: 7001, name: 'Fixture Marks', quantity: 4, thisWeek: {earned: 3, max: 20}, accountWide: true}, {id: 7002, name: 'Fixture Shards', quantity: 9}])
  assert.deepEqual(out.collapsedGroups, ['Fixture Hidden'])
  const before = ask('character', {view: 'detail', section: 'currencies'}, oldState).currencies
  assert.match(before.capsAndHiddenGroups.needs, NEW)
  assert.equal(before.list.length, 3)
  assert.equal(out.favorNote, undefined)
  assert.equal(out.favorVendors, undefined)
  const favor = live({meta: {currencies: [{id: 3402, name: 'Merchant\'s Favor', quantity: 60}]}})
  for (const args of [{view: 'detail', section: 'currencies'}, {view: 'overview'}]) {
    assert.match(JSON.stringify(ask('character', args, favor)), /on sale now.*look at the vendor first/)
  }
})

test('reputation: flags, and factions seen before inside a collapsed group', () => {
  const rows = ask('journal', {view: 'standing'}, state).factions
  assert.deepEqual(rows.map(f => [f.atWar, f.inactive, f.accountWide, f.watched]), [[true, true, undefined, undefined], [undefined, undefined, true, true]])
  const {rep} = addon('collapse').last
  assert.deepEqual([rep.collapsed, rep.factions.map(f => [f.id, f.value])], [['Fixture Group'], [[21, 5500], [22, 4022]]])
  assert.match(JSON.stringify(ask('journal', {view: 'standing'}, live({rep}))), /seen before and read again/)
  assert.match(ask('journal', {view: 'standing'}, oldState).marks.needs, NEW)
  assert.match(JSON.stringify(ask('journal', {view: 'standing'}, oldState)), /hidden because the group is collapsed/)
})

test('spellbook: passive marks, lower ranks and spells to learn', () => {
  const {spellbook} = ask('character', {view: 'detail', section: 'spellbook'}, state)
  assert.deepEqual(spellbook.tabs[0].spells.map(s => [s.id, s.passive, s.lowerRanks]), [[5242, undefined, [{id: 6673, rank: 1}]], [3127, true, undefined]])
  assert.deepEqual(spellbook.notLearned.map(s => [s.id, s.level, s.trainableNow]), [[6192, 22, true]])
  const before = ask('character', {view: 'detail', section: 'spellbook'}, oldState).spellbook
  assert.match(before.notRead.needs, NEW)
  assert.equal(before.notLearned, undefined)
})

test('action bars: bars 6 to 8, stances, other buttons and their keys', () => {
  const {actionbars} = ask('character', {view: 'detail', section: 'actionbars'}, state)
  assert.deepEqual(actionbars.slots.map(s => [s.slot, s.keys]), [[1, undefined], [145, ['F5']], [180, undefined]])
  assert.deepEqual(actionbars.stances.map(s => [s.button, s.spell, s.keys]), [[1, 2457, undefined], [2, 2458, ['CTRL-2']]])
  assert.deepEqual(actionbars.other, [{slot: 2, type: 'flyout', id: 9}, {slot: 3, type: 'equipmentset'}])
  assert.doesNotMatch(addon('capture').text, /Private set name/)
  assert.match(ask('character', {view: 'detail', section: 'actionbars'}, oldState).actionbars.barsNote, NEW)
  assert.equal(addon('absent').last.actionbars.stances, undefined)
})

test('auras: a refused read says so and does not hide the next good one', () => {
  const out = ask('character', {view: 'detail', section: 'auras'}, live({}, '0.4.65', {auras: 'collector_unavailable'}))
  assert.match(out.auras.reason, /combat, boss fights and PvP matches/)
  assert.equal(out.auras.buffs, undefined)
})

test('panels are read out of combat and sent only on change', () => {
  const {sent} = addon('combat')
  for (const kind of kinds) assert.ok(sent.includes(kind), kind)
  // PvP keeps its own capture time and is always sent.
  assert.deepEqual(addon('repeat').sent.filter(kind => kinds.includes(kind) && kind !== 'pvp'), [])
})

test('hidden reads keep the last good stats and buffs with their date, and say so', () => {
  const {last} = addon('hidden')
  assert.equal(last.stats.meleeCrit, 18.25)
  assert.deepEqual(last.auras.buffs.map(b => b.name), ['Fixture Blessing'])
  assert.deepEqual(last['!FLK2:hiddenNow'], {kinds: ['auras', 'stats']})
  const marker = kinds => {
    const key = '!FLK2:hiddenNow'.padEnd(121, '_'), at = {...meta, eventTime: now - 30, lineTime: now - 30}
    return {[key]: {...at, data: {profession: key, count: 1, recipes: [{name: JSON.stringify({kinds})}]}}}
  }
  const withMarker = (kinds, sections = {stats: last.stats, auras: last.auras}) => projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 5,
    heartbeat: {at: now - 5, gameRunning: true}, characters: {[id]: {sections: Object.fromEntries(Object.entries({player: {name: 'Oak', level: 60},
      checked: {readAt: now - 20, kinds: ['stats', 'auras']}, ...sections}).map(([k, v]) => [k, wrap(v)])),
      client: wrap({version: '0.4.66'}), recipes: marker(kinds)}}})
  for (const section of ['stats', 'auras']) {
    const out = ask('character', {view: 'detail', section}, withMarker(['auras', 'stats']))[section]
    assert.equal(out.state, 'as_of', section)
    assert.match(out.explain, /hidden/, section)
    assert.equal(ask('character', {view: 'detail', section}, withMarker([]))[section].state, 'current', section)
    const never = ask('character', {view: 'detail', section}, withMarker([section], {}))[section]
    assert.deepEqual([never.status, never.buffs], ['unknown', undefined])
    assert.match(never.reason, /hid/)
  }
  assert.equal(ask('character', {view: 'detail', section: 'auras'}, withMarker(['auras'])).auras.buffs.length, 1)
  assert.match(ask('raid_ready', {}, withMarker(['auras'])).buffsNote, /hidden/)
  const back = addon('readable').last
  assert.equal(back['!FLK2:hiddenNow'].kinds.length, 0)
})

test('a full set of bars and a long list of spells to learn come whole', () => {
  const large = addon('large').last
  const s = live(pick(large))
  for (const lang of ['zh', 'en']) {
    const {actionbars} = ask('character', {view: 'detail', section: 'actionbars', lang}, s)
    assert.equal(actionbars.slots.length, 156, lang)
    assert.deepEqual(actionbars.slots.at(-1).slot, 180)
    assert.deepEqual(actionbars.slots[0].keys, ['CTRL-SHIFT-1'])
    assert.equal(actionbars.bindings.length, large.actionbars.bindings.length)
    assert.match(actionbars.barsNote, /156/)
    if (lang === 'zh') assert.equal(actionbars.slots[0].name, '测试技能名称')
    const {spellbook} = ask('character', {view: 'detail', section: 'spellbook', lang}, s)
    // 151 spells to learn. The addon sends the 120 with the lowest levels.
    assert.equal(spellbook.notLearned.length, 120, lang)
    assert.deepEqual(spellbook.notLearned.map(r => r.level), spellbook.notLearned.map(r => r.level).toSorted((a, b) => a - b))
    assert.equal(spellbook.notLearned[0].level, 10)
    assert.equal(spellbook.notLearnedTotal, 151)
    assert.match(spellbook.notLearnedNote, /later levels/)
  }
  // Beside 300 long bindings the buttons turn into a table with one header. None is lost.
  const bindings = Array.from({length: 300}, (_, i) => ['CTRL-SHIFT-X' + i, 'FIXTURE_LONG_COMMAND_NAME_' + i])
  const {actionbars, page} = ask('character', {view: 'detail', section: 'actionbars', lang: 'zh'}, live({actionbars: {...large.actionbars, bindings}}))
  assert.deepEqual([actionbars.slots.columns[0], actionbars.slots.rows.length, actionbars.slots.rows.at(-1)[0], actionbars.bindings.length, page], ['slot', 156, 180, 300, undefined])
})
