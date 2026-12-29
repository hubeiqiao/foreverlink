import assert from 'node:assert/strict'
import {test} from 'node:test'
import {ask, capture, detail, id, live} from './journal-records.mjs'
import {completedQuests} from '../server/journals.mjs'

const run = capture('lists')
const until = (...names) => names.flatMap(name => run[name])
const base = until('start', 'lists')
// An older addon sends neither the carriers nor the new fields, and either one would prove the newer version.
const older = run.start.filter(row => ['player', 'quests', 'lockouts', 'collections', 'auctions', 'travel'].includes(row.kind))
const state = live(base), old = live(older, {version: '0.4.65'}), waiting = live(run.start)
const snapshot = {version: 1, savedUTC: {'journal-Questie': '2026-12-01T00:00:00Z'}, characters: [{id, level: 21, job: 'HUNTER', questieCompleted: [7, 8]}]}
const src = kind => 'general.log/' + kind
// The expanded answer repeats the source on every row.
const plain = rows => rows.map(({src, as_of, ...row}) => row)

test('collections list mounts, pets, toys and appearance counts with their own sources', () => {
  const {collections, evidence} = detail(state, 'collections')
  assert.equal(collections.mounts, 2)
  assert.deepEqual([collections.mountList.count, plain(collections.mountList.items)], [2, [{spell: 9001, name: 'Fixture Mount 10'}, {spell: 9004, name: 'Fixture Mount 13'}]])
  assert.equal(collections.mountList.src, src('mountList'))
  assert.deepEqual([collections.petList.count, plain(collections.petList.items)],
    [3, [{species: 39, name: 'Fixture Toad', level: 1}, {species: 40, name: 'Fixture Cat', level: 5, count: 2}]])
  assert.deepEqual([collections.toyList.count, collections.toyList.total, collections.toyList.items.length], [2, 3, 2])
  assert.deepEqual(plain(collections.appearances.categories), [{category: 'Head', collected: 12, total: 100}, {category: 'Shoulders', collected: 0, total: 200}])
  assert.match(collections.notRead, /Heirlooms/)
  assert.ok(evidence.some(row => row.src === src('toyList')))
  const only = detail(state, 'collections.pets').collections
  assert.deepEqual(Object.keys(only).filter(key => /List|appearances/.test(key)), ['petList'])
})

test('a list that was not read names the addon version, or what makes it read, and is never empty', () => {
  for (const [live, text] of [[old, /0\.4\.66/], [waiting, /login/]]) {
    const {collections} = detail(live, 'collections')
    for (const kind of ['mountList', 'petList', 'toyList', 'appearances']) {
      assert.equal(collections[kind].status, 'unknown', kind)
      assert.match(collections[kind].needs, text, kind)
      assert.ok(!('count' in collections[kind]) && !('items' in collections[kind]) && !('categories' in collections[kind]), kind)
    }
  }
  assert.match(detail(waiting, 'collections').collections.toyList.needs, /Toy Box/)
})

test('a toy box behind a filter gives counts and says that the list is not available', () => {
  const {toyList} = detail(live(capture('filtered').lists), 'collections.toys').collections
  assert.deepEqual([toyList.count, toyList.total, toyList.items], [2, 3, undefined])
  assert.match(toyList.list, /Not available/)
  // The addon cannot see what kept a toy out of the list.
  assert.doesNotMatch(toyList.list, /is set/)
})

test('a list longer than its record says how many rows it holds', () => {
  const {petList} = detail(live(capture('big').lists), 'collections.pets').collections
  assert.equal(petList.count, 600)
  assert.ok(petList.listed < 600 && petList.listed > 100)
  assert.deepEqual([petList.items.length, petList.nextOffset], [60, 60])
  const next = detail(live(capture('big').lists), 'collections.pets', {offset: 60}).collections.petList
  assert.equal(next.items[0].species, 61)
  assert.equal(detail(live(capture('big').lists), 'collections').collections.petList.more, 'section collections.pets')
  // Two of the 3000 fixture IDs are quests that Forever does not have.
  const {completedQuests} = detail(live(capture('big').lists), 'completedQuests', {offset: 2500})
  assert.deepEqual([completedQuests.count, completedQuests.ids.length, completedQuests.ids[0], completedQuests.nextOffset], [2998, 498, 7503, undefined])
})

test('a quest that the addon or Questie has as completed is completed, and each source is named', () => {
  const quests = (s, extra) => ask(s, 'journal', {view: 'quests'}, extra)
  const {completedQuests, evidence} = quests(state, {snapshot})
  // The addon has 3, 5, 900 and 1000. Questie has 7 and 8.
  assert.deepEqual([completedQuests.count, completedQuests.src], [6, src('completedQuests')])
  assert.deepEqual(completedQuests.lists.map(({src, count}) => [src, count]), [[src('completedQuests'), 4], ['SavedVariables:Questie', 2]])
  assert.equal(completedQuests.lists[1].as_of, '2026-12-01T00:00:00.000Z')
  assert.equal(completedQuests.differ, undefined)
  assert.ok(evidence.some(row => row.src === src('completedQuests')))
  assert.equal(quests(live(until('start', 'lists', 'combat', 'turnin', 'more')), {snapshot}).completedQuests.count, 8)
  assert.equal(quests(live(until('start', 'lists', 'combat', 'turnin', 'more', 'reset')), {snapshot}).completedQuests.count, 7)
  const saved = quests(waiting, {snapshot}).completedQuests
  assert.deepEqual([saved.count, saved.src, saved.lists], [2, 'SavedVariables:Questie', undefined])
  const alone = quests(state).completedQuests
  assert.deepEqual([alone.count, alone.lists], [4, undefined])
  for (const [s, text] of [[old, /0\.4\.66/], [waiting, /login/]]) {
    const missing = quests(s).completedQuests
    assert.deepEqual([missing.status, 'count' in missing], ['unknown', false])
    assert.match(missing.needs, text)
  }
})

const capturedAt = base.at(-1).at
const questie = (ids, at) => ({...snapshot, savedUTC: {'journal-Questie': new Date(at * 1000).toISOString()}, characters: [{...snapshot.characters[0], questieCompleted: ids}]})

test('a short addon list beside a long Questie list hides nothing, and the answer says that they differ', () => {
  const ids = Array.from({length: 2500}, (_, i) => 100000 + i)
  for (const at of [capturedAt - 86400, capturedAt + 10]) {
    const {completedQuests} = ask(state, 'journal', {view: 'quests'}, {snapshot: questie(ids, at)})
    assert.equal(completedQuests.count, 2504)
    assert.deepEqual([completedQuests.differ.onlyForeverLink, completedQuests.differ.onlyQuestie], [4, 2500])
    assert.equal(completedQuests.src, at > capturedAt ? 'SavedVariables:Questie' : src('completedQuests'))
  }
  const partial = capture('partial')
  const loaded = live([...partial.start, ...partial.first, ...partial.loaded])
  assert.equal(detail(loaded, 'completedQuests').completedQuests.count, 2500)
})

test('a quest that can be repeated follows the newer source', () => {
  // 900 is in the addon's list, 7 in Questie's. 96075 is one of the weekly quests Forever rotates.
  const row = repeatable => ({n: 'Fixture', l: 10, ...(repeatable ? {repeatable: true} : {})})
  const db = {quests: {900: row(true), 7: row(true), 8: row(false)}}
  const done = at => completedQuests(questie([7, 8, 96075], at).characters[0], state.characters[id], questie([7, 8, 96075], at), db).ids
  assert.deepEqual(done(capturedAt - 86400), [3, 5, 8, 900, 1000])
  assert.deepEqual(done(capturedAt + 10), [3, 5, 7, 8, 1000, 96075])
  // The quest log itself says that a quest is a daily.
  const daily = live(until('start', 'lists', 'combat', 'turnin', 'more'))
  assert.ok(!completedQuests(questie([], capturedAt + 86400).characters[0], daily.characters[id], questie([], capturedAt + 86400), db).ids.includes(201))
})

test('a turn-in that only the newer Questie save has still counts', () => {
  const chain = ask(state, 'journal', {view: 'chain', quest: '201'}, {snapshot: questie([3, 5, 900, 1000, 201], capturedAt + 10)})
  assert.match(chain.sources.completed.from, /ForeverLink.*Questie/)
  assert.ok(chain.sources.completed.eventTime >= new Date((capturedAt + 10) * 1000).toISOString())
})

test('additions to a different full list are ignored', () => {
  const records = structuredClone(until('start', 'lists', 'combat'))
  const added = records.find(row => row.key === 'completedQuestsNew')
  added.data.recipes = [{name: added.data.recipes[0].name.replace(/"base":\d+/, '"base":1')}]
  assert.equal(ask(live(records), 'journal', {view: 'quests'}).completedQuests.count, 4)
})

test('a quest chain, next steps and the summary use the addon list', () => {
  const chain = ask(state, 'journal', {view: 'chain', quest: '201'}, {snapshot})
  assert.equal(chain.sources.completed.from, 'ForeverLink completed quests and Questie completed-quest history')
  assert.equal(ask(state, 'journal', {view: 'chain', quest: '201'}).sources.completed.from, 'ForeverLink completed quests')
  const summary = ask(state, 'character', {view: 'overview'}, {snapshot}).characters[0]
  assert.deepEqual([summary.questCount, summary.questCountSource], [6, src('completedQuests')])
  assert.equal(ask(waiting, 'character', {view: 'overview'}, {snapshot}).characters[0].questCount, 2)
  const section = detail(state, 'completedQuests').completedQuests
  assert.deepEqual([section.count, section.ids], [4, [3, 5, 900, 1000]])
  assert.equal(detail(waiting, 'completedQuests').completedQuests.status, 'unknown')
})

test('quests carry flags and rewards, and the log says what a collapsed header hid', () => {
  const out = ask(state, 'journal', {view: 'quests'})
  const [hunt, errand] = [201, 194].map(quest => out.quests.find(row => row.id === quest))
  assert.deepEqual([hunt.repeats, hunt.tag, hunt.suggestedGroup, hunt.tracked, hunt.shareable], ['daily', 'Dungeon', 3, true, true])
  assert.deepEqual([hunt.rewards.xp, hunt.rewards.copper], [1250, 1500])
  assert.deepEqual(hunt.rewards.items.map(({id, count}) => [id, count]), [[118, 5]])
  assert.equal(hunt.rewards.chooseOne.length, 2)
  assert.equal(hunt.rewards.chooseOne[0].name, 'Fixture Blade With A Long Name 1')
  assert.deepEqual([errand.repeats, errand.tag, errand.tracked, errand.rewards], [undefined, undefined, false, 'not loaded by the game'])
  assert.equal(out.questsNotRead.count, 1)
  assert.match(out.questsNotRead.why, /collapsed/i)
  for (const [s, text] of [[old, /0\.4\.66/], [waiting, /login/]]) {
    const row = ask(s, 'journal', {view: 'quests'})
    assert.match(row.questDetail.needs, text)
    assert.equal(row.quests[0].rewards, undefined)
  }
})

test('flight points show what is still undiscovered', () => {
  const {flights} = detail(state, 'flights')
  assert.deepEqual([flights.status, plain(flights.nodes), plain(flights.undiscovered)], ['known', [{id: 23, name: 'Fixture Harbor'}], [{id: 80, name: 'Fixture Port'}]])
  assert.equal(flights.src, src('flightMap'))
  assert.match(detail(old, 'flights').flights.undiscovered.needs, /0\.4\.66/)
  assert.match(detail(waiting, 'flights').flights.undiscovered.needs, /login/)
})

test('lockouts add extensions, size, bosses and world bosses', () => {
  const out = ask(state, 'activity', {view: 'dungeon'})
  const [hold, crypt] = ['Fixture Hold', 'Fixture Crypt'].map(name => out.lockouts.list.find(row => row.name === name))
  assert.deepEqual([hold.maxPlayers, hold.extended, plain(hold.bossList)], [40, false, [{name: 'Fixture Boss 1', killed: true}, {name: 'Fixture Boss 2', killed: false}]])
  assert.deepEqual([crypt.extended, crypt.maxPlayers], [true, 20])
  assert.equal(out.lockouts.worldBosses.list[0].name, 'Fixture Dragon')
  assert.ok(out.lockouts.worldBosses.list[0].resetAt)
  const other = capture('no-encounters')
  const bare = ask(live([...other.start, ...other.lists]), 'activity', {view: 'dungeon'}).lockouts
  assert.equal(bare.list?.[0]?.bossList, undefined)
  assert.equal(bare.worldBosses.status, 'unknown')
  assert.match(ask(old, 'activity', {view: 'dungeon'}).lockouts.worldBosses.needs, /0\.4\.66/)
})

test('own listings show their bid and own bids say whether the player leads', () => {
  const out = ask(live(until('start', 'lists', 'house')), 'economy', {view: 'listings'})
  const listing = item => out.listings.find(row => row.item === item)
  assert.equal(listing(2589).bidCopper, 450)
  assert.equal(listing(2592).bidCopper, undefined)
  assert.ok(out.listingBids.houses[0].as_of)
  const [copper, tin] = out.myBids.list
  assert.deepEqual([copper.item, copper.bidCopper, copper.nextBidCopper, copper.buyoutCopper, copper.youLead], [2770, 200, 210, 500, true])
  assert.deepEqual([tin.youLead, tin.buyoutCopper], [false, undefined])
  assert.match(ask(waiting, 'economy', {view: 'listings'}).myBids.needs, /Bids tab/)
  assert.match(ask(old, 'economy', {view: 'listings'}).myBids.needs, /0\.4\.66/)
  const late = ask(live(until('start', 'lists', 'house')), 'economy', {view: 'listings'}, {now: run.house.at(-1).at + 3 * 86400})
  assert.match(late.myBids.needs, /Bids tab/)
  assert.equal(late.myBids.list, undefined)
})

test('collection counts follow a newer list, and a list says how many mounts it could not read', () => {
  const at = capturedAt - 60
  const stale = live([...run.start.filter(row => row.kind !== 'collections'),
    {kind: 'collections', at, body: '', data: {mounts: 0, battlePets: 2, toys: 0}}, ...run.lists.map(row => ({...row, at: capturedAt}))])
  const {collections} = detail(stale, 'collections')
  assert.deepEqual([collections.mounts, collections.battlePets, collections.toys], [2, 3, 2])
  assert.deepEqual(collections.countsFrom.toys, {src: src('toyList'), as_of: new Date(capturedAt * 1000).toISOString()})
  const newer = live([...run.start, ...run.lists.map(row => ({...row, at: capturedAt - 86400})), {kind: 'collections', at: capturedAt, body: '', data: {mounts: 5, battlePets: 6, toys: 7}}])
  assert.deepEqual(['mounts', 'battlePets', 'toys', 'countsFrom'].map(key => detail(newer, 'collections').collections[key]), [5, 6, 7, undefined])
  const part = capture('unreadable')
  const {mountList} = detail(live([...part.start, ...part.lists]), 'collections.mounts').collections
  assert.deepEqual([mountList.count, mountList.items.length, mountList.notRead], [2, 2, 1])
})

test('the note about listings without a bid covers only a house whose bids were read completely', () => {
  const listings = records => ask(live(records), 'economy', {view: 'listings'}).listingBids
  const [neutral, ...more] = listings(until('start', 'lists', 'house')).houses
  assert.deepEqual([neutral.house, neutral.withoutBidCopper, more], ['neutral', 'no bid', []])
  // The same listings, read in the other house by an addon that did not read bids there.
  const records = structuredClone(until('start', 'lists', 'house'))
  const auctions = records.filter(row => row.kind === 'auctions').at(-1)
  auctions.data.houses.faction = structuredClone(auctions.data.houses.neutral)
  const both = listings(records).houses
  assert.deepEqual(both.map(({house, withoutBidCopper}) => [house, withoutBidCopper]).sort(), [['faction', 'unknown'], ['neutral', 'no bid']])
  assert.match(both.find(row => row.house === 'faction').needs, /Auctions tab/)
  const cut = capture('big')
  const [short] = listings([...cut.start, ...cut.lists, ...cut.house]).houses
  assert.equal(short.withoutBidCopper, 'unknown')
  assert.match(ask(live([...cut.start, ...cut.lists, ...cut.house]), 'economy', {view: 'listings'}).myBids.incomplete, /more/)
})

test('a leveling journal full of zeros leaves XP unknown and preserves the other rewards', () => {
  const input = structuredClone(state), {player, questDetail} = input.characters[id].sections
  const rows = questDetail.data.rows
  for (const r of rows) r.xp = 0
  const rewards = () => ask(input, 'journal', {view: 'quests'}, {snapshot}).quests.find(r => r.id === 201).rewards
  player.data.level = 59
  assert.equal(rewards().xp, null)
  assert.equal(rewards().copper, 1500)
  assert.equal(rewards().chooseOne.length, 2)
  player.data.level = 60
  assert.equal(rewards().xp, 0)
  delete player.data.level
  assert.equal(rewards().xp, null)
  rows.find(r => r.id !== 201).xp = 100
  assert.equal(rewards().xp, 0)
})
