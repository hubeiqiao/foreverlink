import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {assembleState, callTool, cleanLive, keepRecipes} from '../server/mcp-core.mjs'
import {normalizeUpload, dispatchMcp} from '../server/worker.mjs'
import {resolveTool} from '../server/tool-query.mjs'

const id = 'x-1', at = 1796400005
const snapshot = {savedUTC: {'x-BagBrother': new Date((at + 60) * 1000).toISOString()},
  characters: [{id, name: 'Fixtureprivate', job: 'HUNTER', level: 60, equipment: []}]}
const read = (state, tool, args, renderCard = false) =>
  callTool(resolveTool(tool, args), args, state, at + 61, {renderCard}).structuredContent

test('Addon captures equipment and bag names through the companion and Worker upload projections', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foreverlink-capture-'))
  try {
    const path = join(dir, 'live.json')
    execFileSync('python3', ['tests/make_live_fixture.py', path, 'feedback', '--upload'])
    const wire = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(wire.characters[id].sections.equip.data.items[0][1], 15411)
    assert.equal(wire.characters[id].sections.bags.data.itemNames[9902453], '测试草药')
    const {doc} = normalizeUpload('/live', wire, {hosted: true})
    const live = assembleState(snapshot, doc)
    const capture = doc.characters[id].sections.equip
    const saved = structuredClone(snapshot)
    saved.characters[0].readiness = {equip: {eventTime: capture.eventTime, data: capture.data}}
    for (const state of [live, assembleState(saved, null)]) {
      const {equipment} = read(state, 'character', {view: 'detail', section: 'equipment'})
      assert.deepEqual([equipment[0].id, equipment[0].enchant.id], [15411, 1503])
      assert.ok(equipment[0].as_of)
      const {enchants, slots} = read(state, 'equipment', {view: 'upgrades'})
      assert.ok(slots.some(slot => slot.current.some(row => row.item === 15411)))
      assert.ok(enchants.as_of)
    }
    const bags = read(live, 'character', {view: 'detail', section: 'bags'}).bags
    assert.equal(bags.items.find(row => row.id === 9902453).name, '测试草药')
    const inv = read(live, 'economy', {view: 'inventory', item: '测试草药'})
    assert.deepEqual([inv.item, inv.name, inv.bags.count], [9902453, '测试草药', 10])
    const {card} = read(live, 'character_card', {view: 'overview'}, true)
    assert.equal(card.name, 'Hunterx')
    assert.equal(card.nameHidden, undefined)
    const {character} = read(live, 'character', {view: 'sources'})
    assert.equal(character.name, 'Hunterx')
    assert.equal(character.nameHidden, undefined)
    assert.equal(read(live, 'character', {view: 'overview'}).characters[0].name, 'Hunterx')
    assert.equal(read(live, 'character', {view: 'status'}).characterName, 'Hunterx')
    assert.doesNotMatch(JSON.stringify(doc), /Dawnbringer/)
  } finally { rmSync(dir, {recursive: true, force: true}) }
})

test('Status and sources explain a newer helper with an older loaded addon', () => {
  const live = {currentCharacter: id, heartbeat: {at, companionVersion: '0.4.28'},
    characters: {[id]: {client: {data: {version: '0.4.25'}}, sections: {}}}}
  for (const view of ['status', 'sources']) {
    const {feed} = read(assembleState(snapshot, live), 'character', {view})
    assert.match(feed.explain, /0\.4\.25.*0\.4\.28/)
    assert.match(feed.explain, /fully quit.*restart/i)
    assert.match(feed.explain, /\/reload.*enough/)
    assert.match(feed.explain, /Legacy talent progress.*exploration/)
  }
})

test('Combat encounters can answer from recent NPC damage without a boss result', () => {
  const wire = {version: 1, currentCharacter: id, characters: {[id]: {sections: {recentDamageTaken: {
    eventTime: at, source: 'combatlog', data: {rows: [
      {npc: 'Fixture Whelp', spell: 'Fixture Fire', total: 90, hits: 2, lastAt: at, ignored: 'fixture'},
    ]},
  }}}}}
  const {doc} = normalizeUpload('/live', wire, {hosted: true})
  const state = assembleState(snapshot, doc)
  const args = {view: 'encounters'}
  const result = read(state, 'combat', args)
  assert.equal(result.status, 'known')
  assert.deepEqual(result.encounters, [])
  assert.deepEqual(result.recentDamageTaken.rows.map(row => [row.npc, row.spell, row.total, row.hits, row.lastAt]),
    [['Fixture Whelp', 'Fixture Fire', 90, 2, new Date(at * 1000).toISOString()]])
  assert.equal(result.recentDamageTaken.rows[0].ignored, undefined)
  const expired = callTool(resolveTool('combat', args), args, state, at + 601).structuredContent
  assert.equal(expired.recentDamageTaken.status, 'unknown')
})

test('Existing companions can resolve bag names from captured gear and uploaded catalogs', () => {
  const snap = {...snapshot, auctionItems: {itemNamesZh: {11: '目录材料'}}}
  const live = {currentCharacter: id, characters: {[id]: {sections: {
    equip: {data: {items: [[1, 21, {name: 'Fixture Helm'}]]}},
    bags: {data: {items: [[11, 2], [21, 1], [31, 1], [41, 1]], gear: [[31, 1, {name: '装袋长靴'}]]}},
  }}}}
  const input = assembleState(snap, live, {gear: {items: {41: ['目录锁甲']}}})
  const expected = [[11, '目录材料'], [21, 'Fixture Helm'], [31, '装袋长靴'], [41, '目录锁甲']]
  assert.deepEqual(read(input, 'character', {view: 'detail', section: 'bags'}).bags.items.map(row => [row.id, row.name]), expected)
  for (const [item, name] of expected) assert.equal(read(input, 'economy', {view: 'inventory', item}).name, name)
})

test('Missing heartbeat guides the player in both diagnostic views', () => {
  for (const live of [null, {currentCharacter: id, characters: {[id]: {sections: {}}}}]) {
    for (const view of ['status', 'sources']) {
      const {feed} = read(assembleState(snapshot, live), 'character', {view})
      assert.match(feed.explain, /Restart the computer where you play/)
      assert.match(feed.explain, /\/flk sync/)
    }
  }
})

test('No live uploads explains the account save and approval without inferring local state', () => {
  for (const view of ['status', 'sources']) {
    const ask = live => read(assembleState(snapshot, live), 'character', {view}).feed
    const feed = ask(null)
    assert.equal(feed.status, 'no_live_data')
    assert.match(feed.explain, /NoCharacterSave/)
    assert.ok(feed.explain.includes('_forever_/WTF/Account/<account>/SavedVariables/ForeverLink.lua'))
    assert.match(feed.explain, /readable ForeverLinkDB\.last\.player/i)
    assert.match(feed.explain, /older helpers.*UTF-8 BOM/i)
    assert.doesNotMatch(feed.explain, /check your helper version/i)
    assert.doesNotMatch(feed.explain, /This account-wide save is sufficient/)
    assert.match(feed.explain, /\/reload/)
    assert.match(feed.explain, /Approve on this computer.*Allow and connect/)
    assert.doesNotMatch(feed.explain, /Armory-only connection/)
    assert.doesNotMatch(ask({currentCharacter: id, heartbeat: {at}, characters: {[id]: {sections: {}}}}).explain,
      /NoCharacterSave/)
  }
})

test('Invalid routes give valid choices without echoing the input', async () => {
  const invalid = async (name, args) => {
    const req = {jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}}
    const {error} = await (await dispatchMcp(req, 'https://fixture.invalid', {})).json()
    assert.equal(error.code, -32602)
    assert.doesNotMatch(error.message, /Fixtureprivate/)
    return error.message
  }
  assert.match(await invalid('equipment', {view: 'Fixtureprivate'}), /upgrades.*value/)
  assert.match(await invalid('character_card', {}), /overview.*raid/)
  assert.match(await invalid('character_card', {view: 'overview', Fixtureprivate: true}), /"view":"overview"/)
  assert.match(await invalid('Fixtureprivate', {}), /tools\/list/)
})

test('a stale saved hello record does not hide an addon that already writes newer sections', async () => {
  const {loadedAddonVersion} = await import('../server/live-tools.mjs')
  assert.equal(loadedAddonVersion({client: {data: {version: '0.4.28'}}, sections: {legacyChallenges: {data: {}}}}), '0.4.29')
  assert.equal(loadedAddonVersion({client: {data: {version: '0.4.25'}}, sections: {exploration: {data: {}}}}), '0.4.28')
  assert.equal(loadedAddonVersion({client: {data: {version: '0.4.25'}}, sections: {}}), '0.4.25')
})

test('Overview, sources and the card report experience and the live level over a stale saved level', () => {
  const saved = {...snapshot, characters: [{...snapshot.characters[0], level: 6}]}
  const live = {currentCharacter: id, heartbeat: {at, companionVersion: '0.4.31'}, characters: {[id]: {sections: {
    player: {eventTime: at, source: 'general.log', data: {level: 9, xp: 4000, xpMax: 6500, class: 'MAGE'}}}}}}
  const state = assembleState(saved, live)
  const overview = read(state, 'character', {view: 'overview'}, true)
  const row = overview.characters.find(char => char.id === id)
  assert.equal(row.level, 9)
  const {level, xp, xpMax, xpToLevel, percent} = row.experience
  assert.deepEqual({level, xp, xpMax, xpToLevel, percent}, {level: 9, xp: 4000, xpMax: 6500, xpToLevel: 2500, percent: 61.5})
  assert.equal(overview.card.xpPercent, 61.5)
  assert.equal(read(state, 'character', {view: 'sources'}).character.experience.xpToLevel, 2500)
  const maxed = assembleState(saved, {...live, characters: {[id]: {sections: {
    player: {eventTime: at, source: 'general.log', data: {level: 60, xp: 0, xpMax: 217400}}}}}})
  assert.equal(read(maxed, 'character', {view: 'overview'}).characters[0].experience, undefined)
})

test('rested experience is an amount and a share of the level, and stays out while unknown', () => {
  const overview = extra => {
    const live = {currentCharacter: id, heartbeat: {at}, characters: {[id]: {sections: {
      player: {eventTime: at, source: 'general.log', data: {level: 9, xp: 4000, xpMax: 6500, class: 'MAGE', ...extra}}}}}}
    return read(assembleState(snapshot, live), 'character', {view: 'overview'}, true)
  }
  const rested = overview({rested: 3250})
  assert.deepEqual(rested.characters.find(char => char.id === id).experience.rested, {xp: 3250, percentOfLevel: 50})
  assert.deepEqual([rested.card.restedXp, rested.card.restedPercent], [3250, 50])
  assert.deepEqual(overview({rested: 0}).characters.find(char => char.id === id).experience.rested, {xp: 0, percentOfLevel: 0})
  for (const bad of [{}, {rested: -1}, {rested: 1.5}]) {
    const unknown = overview(bad)
    assert.equal(unknown.characters.find(char => char.id === id).experience.rested, undefined)
    assert.equal(unknown.card.restedXp, undefined)
  }
})

test('equipped item quality comes from the game and reaches the card without a gear catalog', () => {
  const live = {currentCharacter: id, heartbeat: {at}, characters: {[id]: {sections: {
    equip: {eventTime: at, source: 'general.log', data: {items: [
      [1, 990001, {name: 'Fixture Hood', itemLevel: 40, quality: 3}], [5, 990002, {name: 'Fixture Robe', itemLevel: 35}],
      [15, 990003, {name: 'Fixture Rag', itemLevel: 5, quality: 0}]]}}}}}}
  const state = assembleState(snapshot, live)
  const {equipment} = read(state, 'character', {view: 'detail', section: 'equipment'})
  assert.deepEqual(equipment.map(row => [row.slot, row.quality, row.rarity]),
    [[1, 3, 'rare'], [5, undefined, undefined], [15, 0, 'poor']])
  assert.deepEqual(read(state, 'character', {view: 'overview'}, true).card.equipment.map(row => [row.name, row.quality]),
    [['Fixture Hood', 3], ['Fixture Robe', null], ['Fixture Rag', 0]])
})

test('Professions say which recipe lists were never captured, apart from skills without a recipe window', () => {
  const skill = (name, rank, kind = 'Secondary Skills') => ({name, rank, max: 300, bonus: 0, kind})
  const live = {currentCharacter: id, heartbeat: {at}, characters: {[id]: {
    sections: {skills: {eventTime: at - 50, source: 'general.log', data: {skills: [
      skill('Tailoring', 210, 'Professions'), skill('Herbalism', 150, 'Professions'), skill('Cooking', 120),
      skill('First Aid', 90), skill('Fishing', 75), skill('Alchemy', 1, 'Professions'), skill('Swords', 300, 'Weapon Skills')]}}},
    recipes: {
      Tailoring: {eventTime: at - 40, source: 'general.log', data: {profession: 'Tailoring', count: 1,
        recipes: [{id: 9900001, name: 'Fixture Robe', item: 9900002, min: 1, max: 1, mats: [[9900003, 2]]}]}},
      Alchemy: {eventTime: at - 30, source: 'general.log', data: {profession: 'Alchemy', count: 0, recipes: []}},
    }}}}
  const state = assembleState(snapshot, live)
  for (const offset of [undefined, 1]) {
    const args = {view: 'recipes', lang: 'en', ...(offset ? {offset} : {})}
    const {recipeStatus} = read(state, 'professions', args)
    assert.deepEqual(Object.keys(recipeStatus).filter(k => !['src', 'as_of', 'why'].includes(k)).sort(), ['Alchemy', 'Cooking', 'First Aid', 'Fishing', 'Herbalism', 'Tailoring'])
    assert.deepEqual([recipeStatus.Tailoring.status, recipeStatus.Tailoring.count], ['captured', 1])
    assert.equal(recipeStatus.Tailoring.as_of, new Date((at - 40) * 1000).toISOString())
    // A learned crafting profession always has a recipe. The empty list came from a window that had not loaded.
    assert.deepEqual([recipeStatus.Alchemy.status, recipeStatus.Alchemy.as_of, recipeStatus.Alchemy.count], ['not_captured', null, undefined])
    assert.match(recipeStatus.Alchemy.why, /Open the Alchemy window in game once, wait for the list/)
    for (const name of ['Cooking', 'First Aid']) {
      assert.equal(recipeStatus[name].status, 'not_captured')
      assert.equal(recipeStatus[name].as_of, null)
      assert.match(recipeStatus[name].why, new RegExp(`Open the ${name} window`))
    }
    for (const name of ['Fishing', 'Herbalism']) {
      assert.equal(recipeStatus[name].status, 'no_recipe_window')
      assert.match(recipeStatus[name].why, /no recipe/)
    }
  }
  // Chinese names on request; nothing captured yet still lists each skill as not captured.
  const none = structuredClone(live)
  none.characters[id].recipes = {}
  const zhRead = read(assembleState(snapshot, none), 'professions', {view: 'recipes', lang: 'zh'})
  assert.equal(zhRead.recipes.status, 'unknown')
  assert.equal(zhRead.recipeStatus['烹饪'].status, 'not_captured')
  assert.equal(zhRead.recipeStatus['钓鱼'].status, 'no_recipe_window')
})

test('An empty recipe list never replaces a good one, in the addon, storage or an answer', () => {
  execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'recipes-empty'])
  const list = (recipes, eventTime, rank = 150) => ({eventTime, source: 'general.log',
    data: {profession: 'Alchemy', rank, max: 225, skillLine: 171, count: recipes.length, recipes}})
  const potion = {id: 3171, name: 'Fixture Potion', item: 3827, min: 1, max: 1, mats: [[2453, 1]]}
  const skills = (...rows) => ({eventTime: at - 50, source: 'general.log', data: {skills: rows.map(([name, skillLine]) =>
    ({name, skillLine, rank: 150, max: 225, bonus: 0, kind: 'profession'}))}})
  const doc = (recipes, skill = skills(['Alchemy', 171])) => ({currentCharacter: id, heartbeat: {at}, characters: {[id]: {sections: {skills: skill}, recipes}}})
  const empty = () => ({Alchemy: list([], at - 10)}), good = () => ({Alchemy: list([potion], at - 40)})
  assert.equal(cleanLive(doc(empty()), doc(good())).characters[id].recipes.Alchemy.eventTime, at - 40)
  // A lower rank means the profession was dropped and learned again.
  assert.equal(cleanLive(doc({Alchemy: list([], at - 10, 1)}), doc(good())).characters[id].recipes.Alchemy.data.count, 0)
  const saved = structuredClone(snapshot)
  saved.characters[0].savedRecipes = {professions: {alchemy: {name: 'Alchemy', observedAt: at - 90, recipes: [potion]}}}
  assert.equal(read(assembleState(saved, doc(empty())), 'professions', {view: 'recipes'}).recipes.Alchemy.recipes.length, 1)
  const out = read(assembleState(snapshot, doc(empty(), skills(['Alchemy', 171], ['Mining', 186], ['Herbalism', 182]))), 'professions', {view: 'recipes'})
  assert.equal(out.recipes.status, 'unknown')
  assert.equal(out.recipes.reason, 'Open the Alchemy window and Smelting in game once, wait for the recipe list, then ask again.')
  assert.equal(out.recipeStatus.Herbalism.status, 'no_recipe_window')
  assert.equal(out.skills.list.find(row => row.name === 'Alchemy').rank, 150)
  // The rank survives without a skill list.
  const bare = doc(empty())
  delete bare.characters[id].sections.skills
  assert.deepEqual(read(assembleState(snapshot, bare), 'professions', {view: 'recipes'}).skills.list.map(row => [row.name, row.rank]), [['Alchemy', 150]])
  const craft = args => read(assembleState(snapshot, doc(good(), skills(['Alchemy', 171], ['Tailoring', 197], ['Herbalism', 182]))), 'economy', {view: 'craft', ...args})
  assert.match(craft({profession: 'Tailoring'}).reason, /^Open the Tailoring window in game once/)
  assert.match(craft({profession: '裁缝', lang: 'zh'}).reason, /^Open the 裁缝 window/)
  assert.match(craft({profession: 'Herbalism'}).reason, /No recipe window exists for Herbalism, so there is nothing to open/)
  // Only gathering skills: no step and no addon hint can name a window. The skill line names the skill in any language.
  const herbs = list([], at - 10)
  Object.assign(herbs.data, {profession: 'Herbalism', skillLine: 182})
  const gather = read(assembleState(snapshot, doc({Herbalism: herbs}, skills(['Kräuterkunde', 182], ['Fishing', 356]))), 'professions', {view: 'recipes'})
  assert.match(gather.recipes.reason, /^No recipe window exists for .*Fishing, so there is nothing to open/)
  assert.deepEqual(Object.values(gather.recipeStatus).map(row => row.status).filter(Boolean), ['no_recipe_window', 'no_recipe_window'])
  assert.doesNotMatch(JSON.stringify(gather), /Open (?:the|a|each|your)/)
  assert.equal(gather.levelingGuide, undefined)
  assert.equal(craft({recipe: 'Nothing like this'}).reason, 'No recipe matched.')
  // The window can carry a different name from the skill.
  const smelt = {eventTime: at - 5, source: 'general.log', data: {profession: 'Smelting', count: 1, recipes: [potion]}}
  assert.deepEqual(Object.values(read(assembleState(snapshot, doc({Smelting: smelt}, skills(['Mining', 186]))), 'professions', {view: 'recipes'}).recipeStatus)
    .map(row => row.status).filter(Boolean), ['captured'])
})

test('A profession switched within a second, and a list saved while no helper listened, are both captured', () => {
  for (const scenario of ['recipes-tabs', 'recipes-replay']) {
    execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', scenario])
  }
})

test('Recipe answers name each missing profession, the one step that records it and what works without it', () => {
  const skill = (name, skillLine) => ({name, skillLine, rank: 150, max: 225, bonus: 0, kind: 'profession'})
  const tailoring = {Tailoring: {eventTime: at - 40, source: 'general.log', data: {profession: 'Tailoring', rank: 150, max: 225,
    skillLine: 197, count: 1, recipes: [{id: 9900001, name: 'Fixture Robe', item: 9900002, min: 1, max: 1, mats: [[9900003, 2]]}]}}}
  const state = (recipes, ...rows) => assembleState(snapshot, {currentCharacter: id, heartbeat: {at}, characters: {[id]: {recipes,
    sections: {skills: {eventTime: at - 50, source: 'general.log', data: {skills: rows.map(row => skill(...row))}}}}}})
  const all = [['Alchemy', 171], ['Tailoring', 197], ['First Aid', 129], ['Cooking', 185], ['Fishing', 356]]
  for (const [tool, view] of [['professions', 'recipes'], ['economy', 'craft']]) {
    // The captured list answers. The gaps are still named.
    const some = read(state(tailoring, ...all), tool, {view})
    assert.match(some.recipeCapture, /^No recipe list yet for Alchemy, First Aid, Cooking\. Open each window once in game/)
    assert.match(some.recipeCapture, /stays recorded: click its own tab, not only the Professions overview.*still work/)
    assert.doesNotMatch(some.recipeCapture, /Tailoring|Fishing/)
    assert.ok(some.recipeCapture.length < 300)
    // Nothing captured: the reason itself is the step, never "no supporting observation".
    const none = read(state({}, ...all), tool, {view})
    const row = tool === 'professions' ? none.recipes : none
    assert.equal(row.reason, 'Open the Alchemy, Tailoring, First Aid and Cooking windows in game once, wait for the recipe list, then ask again.')
    assert.equal(row.why, row.reason)
    // Complete, or nothing to open: no notice.
    assert.equal(read(state(tailoring, ['Tailoring', 197], ['Fishing', 356]), tool, {view}).recipeCapture, undefined)
  }
  // A recipe from an uncaptured profession is not proof that nobody knows it.
  assert.match(read(state(tailoring, ...all), 'economy', {view: 'craft', recipe: 'Fixture Roast'}).recipeCapture, /Cooking/)
  // Missing recipes do not hide the missing auction scan.
  const hints = read(state({}, ...all), 'economy', {view: 'craft'})
  assert.deepEqual([hints.addonHint, ...hints.additionalAddonHints].map(row => row.addon), ['ForeverLink', 'Auctionator'])
})

test('Income separates a ledger that is missing, empty, another character’s, or not recognised', () => {
  const income = (ledger, saved_at = {ledger: new Date(at * 1000).toISOString()}) => {
    const saved = structuredClone(snapshot)
    saved.characters[0].context = {saved_at, ...(ledger ? {ledger} : {})}
    return read(assembleState(saved, null), 'economy', {view: 'income'})
  }
  const empty = {entries: [], daily: {}, observed_from: at - 86400 * 3, unreadable_archives: 0}
  // Released helpers drop the rows of current Journalator versions. That is an unknown total, never zero.
  const unmatched = income(empty)
  assert.deepEqual([unmatched.status, unmatched.net_copper, unmatched.repair_cost_copper, unmatched.ledger.status], ['unknown', null, null, 'unmatched'])
  assert.match(unmatched.ledger.detail, /found and read.*Journalator’s own window/)
  assert.equal(unmatched.why, 'No Journalator entry was matched to this character. Income is unknown, not zero.')
  const {playerSteps, ...shown} = unmatched
  assert.doesNotMatch(JSON.stringify(shown), /download|update the helper|terminal/i)
  assert.ok(playerSteps.procedures.some(row => row.id === 'update_addon'))
  const others = income({...empty, other_entries: 12})
  assert.deepEqual([others.status, others.net_copper, others.ledger.status, others.ledger.otherEntries], ['unknown', null, 'no_entries_for_character', 12])
  const none = income({...empty, other_entries: 0})
  assert.deepEqual([none.status, none.net_copper, none.ledger.status], ['known', 0, 'empty'])
  assert.equal(income(null, {}).ledger.status, 'not_installed')
  assert.equal(income({...empty, unreadable_archives: 1}).ledger.status, 'unreadable')
  const row = {t: at - 60, kind: 'Vendoring', gold_copper: 25}
  const known = income({...empty, entries: [row]})
  assert.deepEqual([known.status, known.net_copper, known.ledger], ['known', 25, undefined])
})

test('Recipe lists survive a restarted helper until the character drops the profession', () => {
  const line = {Leatherworking: 165, 'First Aid': 129, Cooking: 185, Engineering: 202, Mining: 186}
  const list = (name, {max = 300, eventTime = at - 9000, label = name} = {}) => ({eventTime, source: 'general.log', data: {profession: label, rank: max, max,
    skillLine: line[name], count: 1, recipes: [{id: 9900001, name: 'Fixture ' + name, item: 9900002, min: 1, max: 1, mats: [[9900003, 2]]}]}})
  const doc = (recipes, skills, eventTime = at - 50) => ({currentCharacter: id, heartbeat: {at}, characters: {[id]: {recipes,
    sections: skills ? {skills: {eventTime, source: 'general.log', data: {skills}}} : {}}}})
  const skill = (name, max = 300) => ({name, rank: max, max, bonus: 0, skillLine: line[name], kind: 'profession'})
  const before = doc({Leatherworking: list('Leatherworking'), 'First Aid': list('First Aid'), Cooking: list('Cooking')})
  const kept = (next, previous = before) => Object.keys(keepRecipes(next, previous).characters[id].recipes ?? {}).sort()
  const all = ['Leatherworking', 'First Aid', 'Cooking'].map(name => skill(name))
  // The new log holds one window. The others were read before the game was launched again.
  const next = keepRecipes(doc({Cooking: list('Cooking', {eventTime: at - 20})}, all), before)
  assert.deepEqual(kept(next), ['Cooking', 'First Aid', 'Leatherworking'])
  assert.deepEqual([next.characters[id].recipes.Cooking.eventTime, next.characters[id].recipes.Leatherworking.eventTime], [at - 20, at - 9000])
  assert.equal(read(assembleState(snapshot, next), 'professions', {view: 'recipes'}).recipeCapture, undefined)
  // No skills yet, or only the first ones to load, prove nothing.
  assert.equal(kept(doc(undefined)).length, 3)
  assert.equal(kept(doc({}, [skill('Engineering')])).length, 3)
  // Two other primary professions, or a lower cap, do.
  assert.deepEqual(kept(doc({}, [skill('Engineering'), skill('Mining')])), ['Cooking', 'First Aid'])
  assert.deepEqual(kept(doc({}, [skill('Leatherworking', 75), skill('Cooking'), skill('First Aid')])), ['Cooking', 'First Aid'])
  assert.equal(kept(doc({}, [skill('Engineering'), skill('Mining')], at - 9999)).length, 3) // older than the list
  // The same profession under another client language is one list.
  assert.deepEqual(kept(doc({'制皮': list('Leatherworking', {eventTime: at - 20, label: '制皮'})}, all)), ['Cooking', 'First Aid', '制皮'].sort())
})

test('A captured profession outside this page points to its recipes instead of showing none', () => {
  const list = (profession, skillLine, count, base) => ({eventTime: at - 40, source: 'general.log', data: {profession, rank: 300, max: 300, skillLine, count,
    recipes: Array.from({length: count}, (_, i) => ({id: base + i, name: profession + ' ' + i, item: base + i, min: 1, max: 1, mats: [[4304, 8], [4291, 2]]}))}})
  const state = assembleState(snapshot, {currentCharacter: id, heartbeat: {at}, characters: {[id]: {sections: {}, recipes: {
    Engineering: list('Engineering', 202, 150, 9910000), Leatherworking: list('Leatherworking', 165, 200, 9920000), 'First Aid': list('First Aid', 129, 18, 9930000)}}}})
  const first = read(state, 'professions', {view: 'recipes'}).recipes
  assert.ok(first.Engineering.recipes.length)
  assert.deepEqual([first['First Aid'].count, first['First Aid'].recipes], [18, undefined])
  assert.equal(first['First Aid'].notOnThisPage, 'Captured. Pass offset 350 to read these recipes.')
  assert.equal(read(state, 'professions', {view: 'recipes', offset: 350}).recipes['First Aid'].recipes[0].recipeId, 9930000)
})

test('A recipe capture with an empty profession name is ignored', () => {
  const recipe = {id: 9900011, name: 'Fixture Gadget', item: 9900012, min: 1, max: 1, mats: [[9900013, 1]]}
  const live = {currentCharacter: id, heartbeat: {at}, characters: {[id]: {
    sections: {skills: {eventTime: at - 50, source: 'general.log', data: {skills: [
      {name: '工程学', rank: 200, max: 300, bonus: 0, kind: 'Professions'}]}}},
    recipes: {
      '工程学': {eventTime: at - 40, source: 'general.log', data: {profession: '工程学', count: 1, recipes: [recipe]}},
      '': {eventTime: at - 20, source: 'general.log', data: {profession: '', rank: 0, max: 0, skillLine: 0, count: 1, recipes: [recipe]}},
    }}}}
  const out = read(assembleState(snapshot, live), 'professions', {view: 'recipes', lang: 'en'})
  assert.deepEqual(Object.keys(out.recipes).filter(k => !['src', 'as_of'].includes(k)), ['Engineering'])
  assert.deepEqual(Object.keys(out.recipeStatus).filter(k => !['src', 'as_of', 'why'].includes(k)), ['Engineering'])
})

test('helper versions never trigger a download recommendation and a missing connection still has setup help', () => {
  const unwanted = /download|(?:update|upgrade)[^.]*helper|wowforeverlink\.com/i
  for (const companionVersion of [undefined, '0.4.2', '0.4.36', '0.4.44', '0.4.999']) {
    const live = {currentCharacter: id, heartbeat: {at, gameRunning: true, companionVersion},
      characters: {[id]: {sections: {}}}}
    const state = assembleState(snapshot, live)
    for (const view of ['sources', 'status']) {
      const {feed} = read(state, 'character', {view})
      assert.equal(feed.companionVersion, companionVersion ?? null)
      assert.doesNotMatch(feed.explain, unwanted)
    }
    assert.doesNotMatch(read(state, 'equipment', {view: 'upgrades'}).reason, unwanted)
  }
  assert.match(read(assembleState(snapshot, null), 'character', {view: 'status'}).feed.explain, /helper installer/)
})
