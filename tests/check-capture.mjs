import assert from 'node:assert/strict'
import {plain} from '../server/player-steps.mjs'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {archiveScans, fullScanSources, withSiblingScans} from '../server/live-tools.mjs'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {priceSources} from '../server/sell-recommendations.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {account, capture as login, carrier, section, T0} from './namesake-fixture.mjs'

const now = Date.parse('2026-12-20T12:00:00Z') / 1000
const owner = 'aaaaaaaa-00000001', other = 'aaaaaaaa-00000002'
const capture = (data, age = 600) => ({source: 'general.log', eventTime: now - age, lineTime: now - age, data})
const scan = (at, price = 100) => ({market: 'faction', at, items: [[2589, price, 10, 10, price, [[price, 10]]]]})
const bandage = {id: 3275, item: 1251, min: 1, max: 1, name: 'Linen Bandage', mats: [[2589, 1]]}

function state({skill = 'First Aid', line = 129, window = skill, age = 1200, rank = 20, windowRank = rank, colors = 'o',
  recipes = true, scanned = true, version, failures, history} = {}) {
  const c = {sections: {bags: capture({items: []}), bank: capture({items: []}),
    skills: capture({skills: [{name: skill, skillLine: line, rank, max: 75, kind: 'profession'}]}),
    ...(scanned ? {ahScan: capture(scan(now - 600))} : {}), ...(failures ? {readFailures: capture({rows: failures}, 60)} : {})},
    recipes: recipes ? {[window]: capture({profession: window, skillLine: line, rank: windowRank, max: 75, count: 1, colors, recipes: [bandage]}, age)} : {},
    ...(version ? {client: capture({version})} : {})}
  const live = {currentCharacter: owner, updatedAt: now, heartbeat: {at: now, gameRunning: true}, characters: {[owner]: c}}
  return assembleState({region: 'US', characters: [{id: owner, faction: 'Alliance', auctionMarket: 'aaaaaaaa-Alliance'}],
    auctionItems: {itemNames: {2589: 'Linen Cloth', 1251: 'Linen Bandage'}}}, live, null, history ?? {})
}
const read = (tool, args, input) => callTool(resolveTool(tool, args), {lang: 'en', ...args}, input, now).structuredContent
const leveling = (input, profession = 'First Aid') => read('economy', {view: 'craft', profession, recipe: 'leveling 30'}, input).leveling

test('A profession is found by its skill line in any client language', () => {
  for (const [local, line, english, chinese] of [['Erste Hilfe', 129, 'First Aid', '急救'], ['Lederverarbeitung', 165, 'Leatherworking', '制皮'],
    ['Кулинария', 185, 'Cooking', '烹饪'], ['Первая помощь', 129, 'First Aid', '急救']]) {
    const input = state({skill: local, line})
    for (const asked of [english, english.toLowerCase(), local, chinese]) {
      const route = leveling(input, asked)
      assert.deepEqual([route.profession, route.status, route.steps?.length], [english, 'estimate', 1], `${local} asked as ${asked}`)
      const craft = read('economy', {view: 'craft', profession: asked}, input)
      assert.deepEqual(craft.plans?.map(row => row.profession), [english], `${local} asked as ${asked}`)
    }
    const all = read('professions', {view: 'recipes'}, input)
    assert.deepEqual(Object.keys(all.recipes), [english])
    assert.equal(all.recipes[english].rank, 20)
    assert.deepEqual(Object.entries(all.recipeStatus).map(([name, row]) => [name, row.status]).filter(row => row[1]), [[english, 'captured']])
    assert.equal(all.recipeCapture, undefined)
    // The skill alone, before any window: the step names the profession asked about.
    const missing = leveling(state({skill: local, line, recipes: false}), english)
    assert.equal(missing.status, 'needs_capture')
    assert.match(missing.nextAction, new RegExp(`Open the ${english} window`))
  }
  // A cooldown record carries only the client's name.
  const input = state({skill: 'Alchemie', line: 171})
  input.live.characters[owner].sections.craftCooldowns = {source: 'general.log', eventTime: now - 60, data: {complete: true, sequence: 2,
    rows: [{spell: 17187, profession: 'Alchemie', name: 'Transmutieren', remainingSeconds: 3600}]}}
  assert.equal(read('professions', {view: 'recipes'}, input).recipes.Alchemy.cooldown.status, 'cooling')
})

test('An old recipe list still proves what is learned, and only its colors expire', () => {
  const day = leveling(state({age: 82800}))
  assert.deepEqual([day.status, day.steps[0].color, day.recipeListNote], ['estimate', 'orange', undefined])
  // No current color and no client range: the reason is the color, not the list.
  const old = leveling(state({age: 90000}))
  assert.equal(old.status, 'needs_capture')
  assert.match(old.why, /colors/)
  assert.match(old.recipeListNote, /from 2026-12-19/)
  assert.equal(old.as_of, new Date((now - 90000) * 1000).toISOString())
})

test('A late hourly snapshot never hides that no full scan has arrived', () => {
  const late = {requested: true, late: true}
  for (const row of priceSources([], {scanAt: {}}, now * 1000, late)) {
    assert.deepEqual([row.used, row.scanHelps], ['none', true])
    assert.equal(plain(row.why), 'No full scan of this house has arrived. Scan with Auctionator, then close the window.')
    assert.match(row.why, /auction_scan/)
  }
  // With an own scan, waiting for the snapshot is right.
  const [own] = priceSources([], {scanAt: {faction: (now - 18000) * 1000}}, now * 1000, late)
  assert.equal(own.scanHelps, false)
  assert.match(own.why, /Ask again in a minute/)
  // The step fits the loaded addon.
  const flips = read('economy', {view: 'flips'}, state({scanned: false, version: '0.4.45'}))
  assert.match(flips.priceSources[0].why, /addon is 0\.4\.45.*0\.4\.51 or later/)
})

test('A scan by another of the player’s characters answers for the same auction house', () => {
  const at = now - 900, id = other
  const saved = {region: 'US', characters: [{id, faction: 'Alliance', auctionMarket: 'aaaaaaaa-Alliance'}]}
  const live = {currentCharacter: id, characters: {[id]: {sections: {ahScan: capture(scan(at, 70)), bags: capture({items: [[2589, 5]]})}}}}
  const row = archiveScans(id, saved, live)
  assert.doesNotMatch(JSON.stringify(row), /bags/)
  const mine = {region: 'US', characters: [{id: owner, auctionMarket: 'aaaaaaaa-Alliance'}]}
  const merged = withSiblingScans(mine, [row], now)
  assert.deepEqual([mine.auctionScans, merged.auctionScans['aaaaaaaa-Alliance'].faction.at], [undefined, at])
  const source = 'full scan by another of your characters'
  const priced = (input, snapshot) => read('economy', {view: 'price', item: '2589'}, {...input, snapshot: {...input.snapshot, ...snapshot}})
  const base = state({scanned: false})
  assert.equal(priced(base).status, 'unknown')
  const quote = JSON.stringify(priced(base, {auctionScans: merged.auctionScans}))
  assert.match(quote, new RegExp(source))
  assert.match(quote, new RegExp(new Date(at * 1000).toISOString()))
  assert.doesNotMatch(quote, new RegExp(other))
  assert.deepEqual(fullScanSources(null, merged, merged.characters[0]).faction, {at: new Date(at * 1000).toISOString(), source: 'another of your characters'})
  const flips = read('economy', {view: 'flips'}, {...base, snapshot: {...base.snapshot, auctionScans: merged.auctionScans}})
  assert.equal(flips.priceSources[0].scannedBy, 'another of your characters')
  // The player's own newer scan wins.
  assert.doesNotMatch(JSON.stringify(priced(state(), {auctionScans: merged.auctionScans})), new RegExp(source))
  // Another region, faction, realm or an unresolved record contributes nothing.
  const kept = other => assert.equal(withSiblingScans(mine, [other], now), mine)
  kept({...row, region: 'EU'})
  kept({...row, region: undefined})
  kept({...row, auctionMarket: 'aaaaaaaa-Horde'})
  kept({...row, market: 'aaaaaaaa-0badc0de'})
  kept({...row, id: owner})
  kept({...row, faction: scan(now + 3600)})
  kept(archiveScans(id, saved, live, {collision: {job: 'HUNTER'}}))
  assert.equal(archiveScans(id, saved, {...live, currentCharacter: 'aaaaaaaa-00000003'}), null)
})

test('The step for a missing list or scan follows the loaded addon and its own report', () => {
  const step = options => {
    const input = state({recipes: false, scanned: false, ...options})
    const {recipeCapture, recipeStatus} = read('professions', {view: 'recipes'}, input)
    assert.ok(Object.values(recipeStatus).every(row => !row.why || row.why.length <= 120))
    return [recipeCapture, leveling(input).nextAction]
  }
  for (const text of step({version: '0.4.60'})) assert.match(text, /addon is 0\.4\.60, which misses a list opened during combat\. Stay out of combat/)
  for (const text of step({version: '0.4.70'})) assert.doesNotMatch(text, /combat|0\.4\./)
  for (const text of step({})) assert.doesNotMatch(text, /combat|0\.4\./)
  const failed = (reason, more) => [{kind: 'recipes', id: 129, at: now - 60, listed: 0, read: 0, reason, ...more}]
  for (const text of step({version: '0.4.71', failures: failed('combat')})) assert.match(text, /hid it during combat/)
  for (const text of step({version: '0.4.71', failures: failed('closed')})) assert.match(text, /closed before the list loaded/)
  for (const text of step({version: '0.4.71', failures: failed('timeout', {listed: 120})})) assert.match(text, /listed 120 recipes and marked none as learned/)
  // Another profession's failure says nothing about this one.
  for (const text of step({version: '0.4.71', failures: failed('combat', {id: 171})})) assert.doesNotMatch(text, /combat/)

  const scans = rows => read('economy', {view: 'flips'}, state({scanned: false, version: '0.4.71', failures: rows})).priceSources[0].why
  const lost = {kind: 'scan', house: 'faction', at: now - 60, listed: 1000, read: 900, reason: 'unreadable'}
  assert.match(scans([lost]), /reached ForeverLink but was not kept: 100 of 1000 listings came without an item or a price/)
  assert.match(scans([{...lost, reason: 'closed'}]), /window closed before it was read/)
  // A kept scan is newer than the failure.
  const later = state({version: '0.4.71', failures: [{...lost, at: now - 700}]})
  assert.doesNotMatch(JSON.stringify(read('economy', {view: 'flips'}, later)), /not kept/)
})

test('The reason record is stored whole or not at all, and carries no text of its own', () => {
  const store = rows => {
    const [key, data] = carrier('readFailures', {rows})
    const live = {currentCharacter: owner, characters: {[owner]: {sections: {}, recipes: {[key]: section(now - 60, data)}}}}
    return assembleState({characters: [{id: owner}]}, live).live.characters[owner].sections.readFailures?.data
  }
  const row = {kind: 'recipes', id: 171, at: now - 60, listed: 4, read: 0, reason: 'timeout'}
  assert.deepEqual(store([row]), {rows: [row]})
  const {listed, read, ...unread} = row // a count that could not be read is left out, never 0
  assert.deepEqual(store([unread]), {rows: [unread]})
  assert.deepEqual(store([{...row, name: 'PrivatePlayer'}]), {rows: [row]})
  for (const bad of [{...row, reason: 'PrivatePlayer'}, {...row, kind: 'other'}, {...row, id: 'x'}, {...row, listed: 'x'}]) assert.equal(store([bad]), undefined)
})

// Two characters of one account. The first scans, the second plays now and has no scan.
const saveOf = (id, at, extra) => ({region: 'US', generation: at * 1000, markets: {}, savedUTC: {'aaaaaaaa-ForeverLink': new Date(at * 1000).toISOString()},
  characters: [{id, name: 'Oak' + id.at(-1), job: 'MAGE', level: 30, copper: 1, faction: 'Alliance', auctionMarket: 'aaaaaaaa-Alliance',
    levelAt: new Date(at * 1000).toISOString(), ...extra}]})
const marketOf = (id, at, price) => ({version: 1, generation: at * 1000, priceHistory: {}, scans: {[id]: {ahScan: {source: 'general.log', eventTime: at, lineTime: at, data: scan(at, price)}}}})
const copperOf = out => JSON.stringify(out.structuredContent ?? out)

test('Cloud answers the second character with the first one’s scan, and each keeps its own record', async () => {
  const f = account()
  const stored = result => assert.equal(result?.rejected, undefined, JSON.stringify(result))
  stored(await f.save(saveOf(owner, T0), T0))
  stored(await f.live(login({id: owner, since: T0 + 5, at: T0 + 10})))
  stored(await f.market(marketOf(owner, T0 + 20, 70), T0 + 20))
  stored(await f.save(saveOf(other, T0 + 300), T0 + 300))
  stored(await f.live(login({id: other, since: T0 + 305, at: T0 + 310})))
  const price = async id => copperOf(await f.ask(T0 + 400, 'price', {item: '2589', lang: 'en', ...(id ? {id} : {})}))
  assert.match(await price(), /full scan by another of your characters/)
  assert.match(await price(), /"copper":70/)
  assert.match(copperOf(await f.ask(T0 + 400, 'whoami', {})), /another of your characters/)
  stored(await f.market(marketOf(other, T0 + 350, 90), T0 + 350))
  assert.doesNotMatch(await price(), /another of your characters/)
  assert.match(await price(), /"copper":90/)
  // Asked about the first character, the newer scan is now the second one's.
  assert.match(await price(owner), /"copper":90/)
  assert.match(await price(owner), /another of your characters/)
  // The first character plays and scans again. What was remembered about its older scan must not hide the new one.
  const later = async id => copperOf(await f.ask(T0 + 900, 'price', {item: '2589', lang: 'en', ...(id ? {id} : {})}))
  stored(await f.save(saveOf(owner, T0 + 500), T0 + 500))
  stored(await f.live(login({id: owner, since: T0 + 505, at: T0 + 510})))
  stored(await f.market(marketOf(owner, T0 + 520, 55), T0 + 520))
  assert.match(await later(other), /"copper":55/)
  stored(await f.save(saveOf(other, T0 + 600), T0 + 600))
  stored(await f.live(login({id: other, since: T0 + 605, at: T0 + 610})))
  assert.match(await later(), /"copper":55/)
  assert.match(await later(), /"copper":55/)
})

test('A local server shares the scan the same way', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'foreverlink-scan-')), at = Math.floor(Date.now() / 1000) - 600
  const write = (file, value) => writeFile(join(dir, file), JSON.stringify(value))
  const client = new Client({name: 'Shared scan test', version: '1.0.0'})
  const play = async (id, market) => {
    await write('latest.json', saveOf(id, at))
    await write('live-state.json', login({id, since: at, at: at + 10}))
    await write('live-market.json', market)
  }
  const price = async () => copperOf(await client.callTool({name: 'economy', arguments: {view: 'price', item: '2589', lang: 'en'}}))
  try {
    await play(owner, marketOf(owner, at, 70))
    await client.connect(new StdioClientTransport({command: process.execPath,
      args: [fileURLToPath(new URL('../server/local-mcp.mjs', import.meta.url)), '--state-dir', dir]}))
    assert.doesNotMatch(await price(), /another of your characters/)
    await play(other, {scans: {}, priceHistory: {}})
    assert.match(await price(), /full scan by another of your characters/)
  } finally {
    await client.close()
    await rm(dir, {recursive: true, force: true})
  }
})
