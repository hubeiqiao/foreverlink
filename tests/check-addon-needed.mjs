// Every answer whose core comes from another addon must say so in its main reason, in each state of that addon.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool, mergeMarket} from '../server/mcp-core.mjs'
import {withPublicMarket} from '../server/public-market-results.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {fixture} from './eval/fixture.mjs'

const now = 1796403000
const at = new Date(now * 1000).toISOString()
const auctionatorApi = 'Auctionator.API.v1.GetAuctionPriceByItemID'
const others = ['Auctionator', 'Questie', 'QuestieDB', 'Syndicator', 'Journalator', 'NovaInstanceTracker', 'Attune', 'Tamed', 'DungeonsForeverProf', 'DungeonsForeverGear',
  'DungeonsForeverQuest', 'DungeonsForeverFaction', 'DungeonsForeverClass', 'DungeonsForeverSpell', 'DungeonsForeverPvP']

// Coin and loot that ForeverLink saw itself, with no gear or repair quote.
const farmed = [[3600, 'location', {zone: 'Field', mapID: 11}], [3500, 'moneyLoot', {copper: 20000}], [2900, 'moneyLoot', {copper: 10000}], [2800, 'death']]
  .map(([ago, kind, data = {}]) => ({kind, data, eventTime: now - ago}))

// missing: no other addon. installed: they have saved files but no usable data. unknown: live data only, from an
// addon too old to report Auctionator. armory: public profile only.
function input(state, change) {
  const f = fixture(now), {id, snapshot, live, db} = f
  const char = snapshot.characters[0], current = live.characters[id]
  current.sections.pet.data.family = 'Cat'
  Object.assign(snapshot, {markets: {}, knowledge: {}, savedUTC: {'f00dcafe-ForeverLink': at}})
  snapshot.auctionItems.vendor = {}
  delete snapshot.goals.raid_dates
  Object.assign(char, {market: null, questieCompleted: null, context: {saved_at: {}}, equipment: [], bags: {}})
  delete db.gear
  db.quests = {}
  current.client = {eventTime: now - 60, observedAt: now - 60, source: 'general.log', data: {version: '0.4.60', caps: {[auctionatorApi]: state === 'installed'}}}
  if (state === 'installed') for (const addon of others) snapshot.savedUTC['f00dcafe-' + addon] = at
  change?.({...f, char, current, sections: current.sections})
  const farm = {id, events: farmed}
  if (state === 'unknown') {
    delete current.client
    return {...assembleState(null, live, null), farm}
  }
  if (state === 'armory') return assembleState(null, null, null, {armoryOnly: true, armory: {status: 'known', as_of: at,
    url: 'https://example.test/forever/us/armory/sample-fixture', data: {level: 60, class: 'Hunter', race: 'Night Elf', faction: 'Alliance',
      guild: null, gear: [{slot: 'head', id: 100, name: 'Hood'}], stats: [], hitFromGear: null, talents: [], professions: []}}})
  return {...assembleState(snapshot, live, db), farm}
}
function read(tool, args, state, change) {
  const result = callTool(resolveTool(tool, args), {lang: 'en', ...args}, typeof state === 'string' ? input(state, change) : state, now)
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  return result.structuredContent
}
const pick = (value, path) => path.split('.').reduce((row, key) => row?.[key], value)
const hintsOf = out => [out.addonHint, ...(out.additionalAddonHints ?? [])].filter(Boolean)

const scan = /full scan in the auction house, then close/
const potion = {view: 'craft', focus: 'cost', item: '13457'}
// tool, args, addon named in the main reason, where that reason is, its in-game step, unknown values, and values that must be absent.
const rows = [
  ['economy', {view: 'price', item: '2453'}, 'Auctionator', 'why', scan, ['value']],
  ['economy', {view: 'history', item: '2453'}, 'Auctionator', 'why', scan, ['series.faction.latest']],
  ['economy', {view: 'inventory', item: '2453'}, 'Auctionator', 'why', scan, ['quote.copper']],
  ['economy', {view: 'flips'}, 'Auctionator', 'why', scan, ['crossHouse', 'craftAndVendor']],
  ['economy', {view: 'craft'}, 'Auctionator', 'why', scan, ['counts.profitableBuyingAll', 'counts.vendorFlips']],
  ['economy', potion, 'Auctionator', 'why', scan, ['reagentCostCopper']],
  ['economy', {view: 'listings'}, 'Auctionator', 'why', scan, ['recentPostings']],
  ['professions', {view: 'recipes'}, 'Auctionator', 'why', scan, []],
  ['equipment', {view: 'value'}, 'DungeonsForeverGear', 'reason', /gear panel/, []],
  ['equipment', {view: 'upgrades'}, 'DungeonsForeverGear', 'upgradeReason', /gear panel/, []],
  ['journal', {view: 'quests'}, 'Questie', 'why', /Questie enabled and \/reload/, ['questieCompletedCount']],
  ['journal', {view: 'chain', quest: '90001'}, 'Questie', 'reason', /Enable QuestieDB/, ['doneCount', 'stepCount']],
  ['journal', {view: 'chain', quest: '90002'}, 'Questie', 'reason', /Enable QuestieDB/, []],
  ['journal', {view: 'attunements'}, 'Attune', 'reason', /Open Attune/, ['count', 'attunements']],
  ['character', {view: 'overview'}, 'Questie', 'characters.0.why', /Questie enabled/, ['characters.0.questCount'], ['unknown']],
  ['character', {view: 'detail', section: 'questieCompleted'}, 'Questie', 'why', /Questie enabled/, []],
  ['character', {view: 'pvp'}, 'DungeonsForeverPvP', 'why', null, ['nextRank']],
  ['readiness', {view: 'loadout'}, 'DungeonsForeverClass', 'why', null, ['missing', 'unlearned']],
  ['readiness', {view: 'raid'}, 'Tamed', 'pet.why', null, ['pet.possibleAbilities']],
  ['economy', {view: 'wealth'}, 'Syndicator', 'inventory_why', /bank and mailbox/, ['inventory_copper', 'inventory', 'unpriced_item_types'], ['unknown']],
  ['journal', {view: 'reputation'}, 'DungeonsForeverFaction', 'reason', null, ['factions.0.quests'], ['unknown']],
  ['economy', {view: 'income'}, 'Journalator', 'reason', null, ['net_copper', 'by_kind', 'by_day', 'sessions', 'repair_cost_copper', 'taxi_cost_copper', 'runs', 'window']],
  ['economy', {view: 'income'}, 'NovaInstanceTracker', 'runs_why', null, ['runs', 'window']],
  ['activity', {view: 'farm'}, 'Journalator', 'why', null, ['totals.copper.quest', 'totals.copper.repairs', 'totals.copper.consumables',
    'sessions.0.copper.quest', 'sessions.0.copper.repairs', 'sessions.0.copper.consumables', 'sessions.0.repairSource', 'sessions.0.durabilityLost']],
  ['economy', {view: 'wealth'}, 'Syndicator', 'reason', null, [], ['missing', 'installed']],
  ['journal', {view: 'reputation'}, 'DungeonsForeverFaction', 'reason', null, [], ['missing', 'installed']],
]
const labels = {NovaInstanceTracker: 'Nova Instance Tracker (NovaInstanceTracker)', DungeonsForeverGear: 'DungeonsForever (DungeonsForeverGear)', DungeonsForeverPvP: 'DungeonsForever (DungeonsForeverPvP)',
  DungeonsForeverClass: 'DungeonsForever (DungeonsForeverClass)', DungeonsForeverFaction: 'DungeonsForever (DungeonsForeverFaction)'}

for (const [tool, args, addon, path, step, unknown, skip = []] of rows) for (const state of ['missing', 'installed', 'unknown']) {
  if (skip.includes(state)) continue
  test(`${tool} ${args.view} ${args.section ?? args.focus ?? args.quest ?? ''} names ${addon} when it is ${state}`, () => {
    const out = read(tool, args, state), text = pick(out, path), label = labels[addon] ?? addon
    assert.equal(typeof text, 'string', `${path} is ${text}`)
    if (state === 'installed') {
      assert.ok(text.includes(label + ' is installed'), text)
      assert.doesNotMatch(text, /Needs the/)
      if (step) assert.match(text, step)
    } else {
      assert.ok(text.includes(`Needs the ${label} addon, installed and enabled.`), text)
      assert.match(text, state === 'missing' ? /No data from it was found|not loaded at the last login/ : /not known whether you have it/)
    }
    for (const field of unknown) assert.equal(pick(out, field), null, field)
    const hints = hintsOf(out)
    assert.equal(new Set(hints.map(h => h.addon)).size, hints.length)
    for (const hint of hints) assert.equal(hint.action, {missing: 'install', installed: 'capture', unknown: 'check'}[state], hint.addon)
    const {addonHint, additionalAddonHints, ...answer} = out
    if (answer.why === answer.reason) delete answer.why // the response repeats a short reason as why
    assert.equal(JSON.stringify(answer).split(`the ${label} addon, installed`).length - 1, state === 'installed' ? 0 : 1, 'said once')
    assert.doesNotMatch(JSON.stringify(out), /complete answer|optional by design|not a setup|context snapshot|terminal|npm |python/i)
  })
}

test('an Armory-only account hears once what the ForeverLink addon and helper would add', () => {
  const views = [...rows.map(([tool, args]) => [tool, args]), ['journal', {view: 'standing'}],
    ['journal', {view: 'next'}], ['character', {view: 'detail', section: 'bags'}], ['character', {view: 'detail', section: 'bank'}],
    ['character', {view: 'detail'}], ['combat', {view: 'encounters'}], ['activity', {view: 'dungeon'}]]
  for (const [tool, args] of views) {
    const out = read(tool, args, 'armory'), hints = hintsOf(out), name = tool + ' ' + JSON.stringify(args)
    assert.deepEqual(hints.map(h => [h.addon, h.action]), [['ForeverLink', 'install']], name)
    assert.match(hints[0].step, /https:\/\/wowforeverlink\.com.*Approve on this computer.*\/reload/, name)
    assert.match(hints[0].unlocks, /bags.*quests/i)
    assert.doesNotMatch(JSON.stringify(out), /context snapshot|Log in with its desktop helper running|github\.com/, name)
  }
  for (const [tool, args, addon, path] of rows.filter(row => !['characters.0.why', 'pet.why', 'inventory_why', 'runs_why'].includes(row[3]) && row[1].view !== 'pvp')) {
    const out = read(tool, args, 'armory')
    const texts = [pick(out, path), out.reason, out.why, out.recipes?.reason].filter(Boolean)
    assert.ok(texts.some(text => /Needs the ForeverLink addon and desktop helper/.test(text)), `${args.view} ${addon}: ${texts}`)
  }
  for (const section of ['bags', 'bank']) {
    assert.match(read('character', {view: 'detail', section}, 'armory')[section].why, /Needs the ForeverLink addon and desktop helper/)
  }
})

test('sources explain empty scan lists and the Armory-only connection path', () => {
  const sources = state => read('character', {view: 'sources'}, state).sources
  assert.match(sources('missing').auctionScansReason, /Needs the Auctionator addon, installed and enabled/)
  assert.match(sources('installed').auctionScansReason, scan)
  assert.match(sources('unknown').auctionScansReason, /not known whether you have it/)
  // A player who scans with another addon learns which scans arrive, instead of only being told to install Auctionator.
  const other = /Another auction addon also works if it uses the game's full scan.*If its scans do not arrive, scan with Auctionator/
  assert.match(sources('missing').auctionScansReason, other)
  assert.match(read('economy', {view: 'history', item: '2453'}, 'missing').why, other)
  assert.doesNotMatch(sources('installed').auctionScansReason, other)
  assert.ok(sources('missing').optionalAddons.missing.Auctionator)
  assert.ok(sources('installed').optionalAddons.detected.Auctionator)
  const armory = read('character', {view: 'sources'}, 'armory')
  for (const text of [armory.sources.addon.reason, armory.feed.explain]) {
    assert.match(text, /Mac or Windows.*https:\/\/wowforeverlink\.com.*Approve on this computer.*\/reload/s)
  }
})

test('the live Auctionator report outranks saved evidence, in both directions', () => {
  const price = {view: 'price', item: '2453'}
  const off = read('economy', price, 'missing', ({snapshot}) => { snapshot.savedUTC['f00dcafe-Auctionator'] = at })
  assert.match(off.why, /not loaded at the last login/)
  assert.equal(off.addonHint.action, 'install')
  const on = read('economy', price, 'missing', ({current}) => { current.client.data.caps[auctionatorApi] = true })
  assert.match(on.why, /Auctionator is installed\. Run a full scan/)
  const old = read('economy', price, 'installed', ({current}) => { current.client.data.version = '0.4.50' })
  assert.match(old.why, /0\.4\.50, which cannot read Auctionator's default quick scan/)
})

test('captured and empty is a measured result, with no addon named', () => {
  const change = ({snapshot, char, db}) => {
    Object.assign(char, {questieCompleted: [], context: {saved_at: {attune: at, bindings: at}, attune: [], bindings: {}}})
    db.quests = {90001: {n: 'Rescue at Blackmaw', l: 60}, 90002: {n: 'Next', l: 60, pg: [90001]}}
    snapshot.auctionItems.vendor = {2453: [20, null, 0]}
  }
  const state = input('installed', change)
  mergeMarket(state.live, fixture(now).market)
  for (const [args, path, value, tool = 'journal'] of [[{view: 'quests'}, 'questieCompletedCount', 0], [{view: 'chain', quest: '90002'}, 'doneCount', 0],
    [{view: 'attunements'}, 'count', 0], [{view: 'flips'}, 'buyAndVendor.found', 0, 'economy'], [{view: 'wealth'}, 'inventory_copper', 0, 'economy']]) {
    const out = read(tool, args, state)
    assert.equal(pick(out, path), value, args.view)
    assert.doesNotMatch(out.why ?? '', /Needs the/)
  }
  assert.match(read('economy', {view: 'price', item: '999999'}, state).why, /newest full scan has no row for this item/)
  assert.equal(read('character', {view: 'sources'}, state).sources.auctionScansReason, undefined)
})

test('a scan without any vendor price is not zero vendor flips', () => {
  const state = input('missing')
  mergeMarket(state.live, fixture(now).market)
  const {buyAndVendor, why} = read('economy', {view: 'flips'}, state)
  assert.equal(buyAndVendor.status, 'unknown')
  assert.equal(buyAndVendor.found, undefined)
  assert.match(why, /Vendor prices.*Needs the DungeonsForever \(DungeonsForeverProf\) addon/)
})

test('own bag and bank captures answer owned counts without Syndicator', () => {
  const seal = {view: 'attunements'}
  const owned = out => out.key_items.find(row => row.item === 12344).owned
  assert.equal(owned(read('journal', seal, 'missing')), null)
  assert.equal(owned(read('journal', seal, 'missing', ({sections}) => { sections.bags.data.items.push([12344, 1]) })), 1)
})

test('saved recipes point to the recipes ForeverLink already read', () => {
  const out = read('character', {view: 'detail', section: 'savedRecipes'}, 'missing')
  assert.match(out.why, /professions/)
  assert.deepEqual(hintsOf(out), [])
})

test('a public market price removes the claim that another addon is needed', async () => {
  const args = {view: 'price', item: '2453', lang: 'en'}, state = input('missing', ({snapshot, sections}) => {
    snapshot.region = 'US'
    sections.player.data.faction = 'Alliance'
  })
  const at = now * 1000 - 60000
  const load = async ({keys}) => keys.slice(0, 1).map(key => ({key, house: 'faction', label: 'Sample', mapping: 'verified', selection: 'verified', region: 'US',
    observedAt: at, fetchedAt: at, complete: true, history: {}, current: {2453: [200, 210, 220, 10, 1, 0]}}))
  const {structuredContent: out} = await withPublicMarket(callTool('price', args, state, now), 'price', args, state, null, load, now * 1000)
  assert.ok(out.publicMarket.houses[0].items.length)
  assert.equal(out.addonHint, undefined)
  assert.doesNotMatch(out.why, /Needs/)
  assert.match(out.why, /publicMarket/)
})

const sentences = text => (text ?? '').split(/(?<=[.!?])\s+/).filter(Boolean)
test('an income or farm answer never says a sentence in both its reason and its hint', () => {
  const seen = state => ({char}) => { char.context = {saved_at: {ledger: at, runs: at}, ledger: {entries: [], unreadable_archives: 0, ...state}} }
  const changes = [undefined, seen({}), seen({observed_from: now - 86400 * 3, other_entries: 4}), seen({observed_from: now - 86400 * 3}),
    seen({observed_from: now - 86400 * 3, other_entries: 0}), seen({unreadable_archives: 1})]
  for (const state of ['missing', 'installed', 'unknown', 'armory']) for (const change of changes) for (const [tool, view] of [['economy', 'income'], ['activity', 'farm']]) {
    const out = read(tool, {view}, state, change)
    const own = [out.reason ?? out.why, out.ledger?.detail, out.runs_why].flatMap(sentences).filter(s => s !== 'No data from it was found.' && s !== 'It is not known whether you have it.')
    assert.equal(new Set(own).size, own.length, own.join('|'))
    for (const step of hintsOf(out).flatMap(h => sentences(h.step))) assert.ok(!own.includes(step), step)
  }
})

test('Journalator that is installed but saved nothing is not reported as absent', () => {
  const out = read('economy', {view: 'income'}, 'installed')
  assert.equal(out.ledger.status, 'nothing_recorded')
  assert.doesNotMatch(JSON.stringify(out), /none was found|No data from it was found|Install Journalator/)
  assert.equal(out.addonHint.action, 'capture')
})

test('a run tracker without a run in the window is a measured empty list', () => {
  const out = read('economy', {view: 'income'}, 'missing', ({char}) => { char.context = {saved_at: {runs: at}, runs: {entries: []}} })
  assert.deepEqual(out.runs, [])
  assert.equal(out.runs_why, undefined)
})

test('farm keeps what ForeverLink measured and says what the net leaves out', () => {
  const farm = (state, change) => read('activity', {view: 'farm'}, state, change)
  const parts = ['quest', 'repairs', 'consumables']
  for (const state of ['missing', 'installed', 'unknown']) {
    const out = farm(state), [session] = out.sessions
    assert.deepEqual([session.copper.rawLoot, session.copper.vendor, out.totals.copper.rawLoot, session.deaths], [30000, 30000, 30000, 1])
    for (const row of [session, out.totals, out.zones[0], out.vs_goal]) assert.deepEqual(row.missing, parts)
    assert.match(out.why, /leave out.*quest gold, repair costs, vendor supply costs/)
  }
  const measured = farm('missing', ({char}) => { char.context = {saved_at: {ledger: at}, ledger: {entries: [], observed_from: now - 86400, unreadable_archives: 0, other_entries: 0}} })
  assert.deepEqual(parts.map(k => measured.totals.copper[k]), [0, 0, 0])
  assert.equal(measured.totals.missing, undefined)
  assert.equal(measured.addonHint, undefined)
  // A save from before the session ended cannot show that nothing followed.
  const early = farm('missing', ({char}) => { char.context = {saved_at: {ledger: new Date((now - 3300) * 1000).toISOString()},
    ledger: {entries: [], observed_from: now - 86400, unreadable_archives: 0, other_entries: 0}} })
  assert.equal(early.totals.copper.quest, null)
  assert.match(early.why, /older than.*\/reload/)
  const none = read('activity', {view: 'farm'}, {...input('missing'), farm: {events: []}})
  assert.equal(none.status, 'unknown')
  for (const value of ['rawLoot', ...parts, 'vendor', 'ah'].map(k => none.totals.copper[k])) assert.equal(value, null)
})

test('Armory-only income and farm ask for the helper, not for /reload or more farming', () => {
  for (const [tool, view] of [['economy', 'income'], ['activity', 'farm']]) {
    const {addonHint, ...out} = read(tool, {view}, 'armory')
    assert.match(out.reason, /^Needs the ForeverLink addon and desktop helper/)
    assert.doesNotMatch(JSON.stringify(out), /Type \/reload|No recent owner/)
  }
})
