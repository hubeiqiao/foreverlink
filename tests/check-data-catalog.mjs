import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {addons as hints} from '../server/addon-hints.mjs'
import {feedStatus} from '../server/live-tools.mjs'
import {latestAddon, procedure} from '../server/player-steps.mjs'
import helper from '../data/helper-release.json' with {type: 'json'}

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const addon = read('addon/ForeverLink/ForeverLink.toc').match(/^## Version: (\S+)/m)[1]
const catalog = () => JSON.parse(read('data/data-catalog.json'))
const schema = JSON.parse(execFileSync('python3', ['-B', '-c', `
import json, live_schema as s
print(json.dumps({k: list(getattr(s, k)) for k in ('SECTIONS', 'EVENTS', 'FARM', 'COMBAT', 'RECIPE')}))
`], {cwd: new URL('../companion/', import.meta.url)}))
const pair = value => {
  assert.equal(value.length, 2)
  assert.ok(value.every(s => typeof s === 'string' && s.trim() && !/[<>]/.test(s)))
  assert.match(value[1], /[\u3400-\u9fff]/)
}
test('catalog covers every live key, including older helpers’ supplemental records', () => {
  const {groups, addons} = catalog()
  const rows = groups.flatMap(group => group.rows)
  for (const list of [groups, rows, addons]) assert.equal(new Set(list.map(x => x.id)).size, list.length)
  for (const group of groups) {
    pair(group.name)
    assert.ok(group.rows.length)
    assert.equal(new Set(group.rows.map(r => r.sent === 'never')).size, 1)
  }
  for (const row of rows) {
    pair(row.name)
    pair(row.what)
    if (row.how !== null) pair(row.how)
    assert.ok(['always', 'never', 'not_in_china'].includes(row.sent))
    assert.ok(row.addon === null || addons.some(a => a.id === row.addon))
    assert.equal(row.sections.length === 0, row.sent === 'never', row.id)
  }
  const keys = new Set(rows.flatMap(row => row.sections))
  for (const key of [...schema.SECTIONS, 'events', 'recipes:*']) assert.ok(keys.has(key), key)
  // Each history has one clock. Tie every field in it to the row explaining it.
  const histories = {
    EVENTS: {loot: 'loot moneyLoot', encounters: 'encounter bosskill', deaths: 'death', skills: 'skillup'},
    FARM: {farm: 'timeline location equip loot encounter moneyLoot repair death'},
    COMBAT: {boss: 'id difficulty start damage petDamage deaths petDeaths ownerEvents eventTime duration encounter instance key petDamageObserved success abilities split',
      casting: 'casts mana manaReason', incoming: 'taken threat', ranking: 'rank', raid: 'raid'},
    RECIPE: {recipes: 'rank max skillLine count profession recipes'},
  }
  for (const [kind, fields] of Object.entries(histories)) {
    assert.deepEqual(Object.values(fields).join(' ').split(' ').sort(), schema[kind].sort())
    for (const id of Object.keys(fields)) assert.ok(rows.find(r => r.id === id)?.sections.includes(
      {EVENTS: 'events', FARM: 'farm', COMBAT: 'combat', RECIPE: 'recipes:*'}[kind]), id)
  }
  const parts = ['events', 'recipes:*', 'farm', 'combat', 'craftCooldowns', 'client', 'errors', 'heartbeat', 'sources',
    'hintUse', 'priceHistory', 'historyCoverage', 'savedUTC', 'characters', 'readiness', 'markets', 'auctionHistory',
    'auctionPostings', 'auctionScans', 'auctionItems', 'talentTrees', 'goals', 'staticSources', 'factions', 'factions_en',
    'rep_npcs', 'rep_quests', 'quest_rewards', 'savedRecipes', 'questieCompleted', 'knowledge', 'bindings', 'ledger',
    'attune', 'reputation', 'runs', 'nit', 'names', 'gear', 'itemSets', 'npcs', 'objects', 'items', 'zonesZh']
  const unavailable = Object.fromEntries([...keys].map(key => [key, {reason: 'collector_unavailable'}]))
  const accepted = projectLive({characters: {fixture: {unavailable}}}).characters.fixture.unavailable
  for (const key of keys) assert.ok(parts.includes(key) || schema.SECTIONS.includes(key) || Object.hasOwn(accepted, key), key)
  for (const key of parts) assert.ok(keys.has(key), key)
  assert.equal(rows.find(r => r.id === 'party')?.sent, 'always')
  assert.deepEqual(rows.filter(r => r.sent === 'not_in_china').map(r => r.id).sort(), ['group', 'raid', 'ranking'])
})
test('every supported addon folder belongs to one download and has a data row', () => {
  const {groups, addons} = catalog()
  const folders = addons.flatMap(a => a.folders)
  assert.equal(new Set(folders).size, folders.length)
  assert.equal(new Set(addons.map(a => a.url)).size, addons.length)
  for (const a of addons) {
    pair(a.adds)
    assert.ok(a.name && a.folders.length && (a.nameZh === null || a.nameZh))
    assert.match(a.url, /^https:\/\/www\.curseforge\.com\/wow\/addons\/[a-z0-9-]+$/)
    assert.ok(groups.some(g => g.rows.some(r => r.addon === a.id)), a.id)
  }
  for (const [folder, hint] of Object.entries(hints))
    assert.equal(addons.find(a => a.folders.includes(folder))?.url, hint.url, folder)
  assert.ok(folders.includes('RXPGuides'))
  assert.equal(addons.length, 13)
})
const now = 1800000000
function state(companionVersion, version, extra = {}) {
  return {currentCharacter: 'fixture', updatedAt: now, heartbeat: {at: now, gameRunning: true, companionVersion},
    characters: {fixture: {client: {data: {version}}, sections: {beat: {eventTime: now, data: {t: now}}}}}, ...extra}
}
const ask = (view, live, lang = 'en') => {
  const args = {view, lang}
  const answer = callTool(resolveTool('character', args), args, assembleState(null, live), now)
  assert.ok(Buffer.byteLength(answer.content[0].text) < 48 * 1024)
  return answer.structuredContent
}
test('status and sources give one localized manual update, with independent release numbers', () => {
  assert.equal(latestAddon, addon)
  for (const view of ['status', 'sources']) for (const lang of ['en', 'zh']) {
    for (const [h, a] of [[helper.version, addon], ['0.4.999', '0.4.999'], [undefined, undefined], ['bad', 'bad']])
      assert.equal(ask(view, state(h, a), lang).feed.say, undefined)
    for (const [h, a] of [['0.4.9', addon], ['0.4.72', undefined], ['0.4.70', '0.4.70']]) {
      const {feed} = ask(view, state(h, a), lang)
      assert.ok(feed.say?.includes(helper.version))
      assert.match(feed.say, /Windows.*ForeverLinkSetup.exe.*Mac.*download\/mac\/start/)
      assert.match(feed.say, lang === 'zh' ? /客户端.*更新/ : /helper.*Update/)
    }
    const {feed} = ask(view, state(helper.version, '0.4.73'), lang)
    assert.ok(feed.say.includes(addon))
    assert.match(feed.say, lang === 'zh' ? /插件.*CurseForge.*更新/ : /addon.*CurseForge.*Update/)
    assert.doesNotMatch(feed.say, /helper|客户端|download\/mac/)
  }
})
test('freshness keeps its timestamp and routine updates stay out of gameplay', () => {
  const live = state('0.4.72', addon)
  const feed = feedStatus(live, live.characters.fixture, now)
  assert.ok(feed.say?.includes(helper.version))
  assert.equal(feed.confirmedAt, new Date(now * 1000).toISOString())
  for (const view of ['detail', 'overview', 'talents', 'pvp'])
    assert.doesNotMatch(JSON.stringify(ask(view, live)), /download\/mac\/start|helper_update/)
  const urgent = ask('status', state('0.4.71', addon, {helperGone: true}))
  assert.equal(urgent.feed.say, undefined)
  assert.match(urgent.feed.explain, /before 0\.4\.72/)
  assert.equal(urgent.playerSteps.procedures.filter(p => p.id === 'helper_update').length, 1)
})
test('the Mac update opens the app', () => {
  for (const zh of [false, true]) {
    const text = procedure('helper_update', [], zh).steps.join(' ')
    assert.match(text, /Mac.*wowforeverlink\.com\/download\/mac\/start.*(Update|更新)/)
    assert.doesNotMatch(text, /sign out|注销/i)
  }
})
