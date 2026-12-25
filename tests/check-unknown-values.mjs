// Something that could not be read must never look like a fact. This takes one source at a time away, from the addon
// and from the server, and looks for an answer that turned into 0, false, an empty list, "loss" or the like.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {readFileSync, readdirSync} from 'node:fs'
import {test} from 'node:test'
import {assembleState, callTool, mergeMarket} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {fixture} from './eval/fixture.mjs'
import documented from './forever-api.mjs'

// Values that read as "nothing" or "no". Text that says unknown is fine.
const suspicious = new Set(['0', 'false', '""', '[]', '{}', '-1', '"loss"', '"none"', '"not_locked"', '"missing_item"', '"none_missing"', '"none_found"'])
function* leaves(value, path) {
  if (value === null || typeof value !== 'object') { yield [path, JSON.stringify(value)]; return }
  const parts = Array.isArray(value) ? value.map(row => ['*', row]) : Object.entries(value).map(([key, row]) => [/^-?\d+$/.test(key) ? '#' : key, row])
  if (!parts.length) { yield [path, Array.isArray(value) ? '[]' : '{}']; return }
  for (const [key, row] of parts) yield* leaves(row, path + '.' + key)
}
const known = (values, value, path) => { for (const [key, leaf] of leaves(value, path)) values.has(key) ? values.get(key).add(leaf) : values.set(key, new Set([leaf])); return values }
const invented = (values, value, path) => [...leaves(value, path)].filter(([key, leaf]) => suspicious.has(leaf) && !values.get(key)?.has(leaf))
function check(found, allowed) {
  const used = new Set()
  const bad = [...found].filter(([line]) => {
    const rule = allowed.findIndex(([pattern]) => pattern.test(line))
    if (rule >= 0) used.add(rule)
    return rule < 0
  }).map(([line, by]) => `${line} without ${[...by].slice(0, 6).join(', ')}`)
  assert.deepEqual(bad, [], 'An unread value looks like a fact. Leave it out, or allow it here with a reason.')
  assert.deepEqual(allowed.filter((_, i) => !used.has(i)).map(([pattern]) => String(pattern)), [], 'These exceptions are no longer needed')
}
const note = (found, line, by) => found.has(line) ? found.get(line).add(by) : found.set(line, new Set([by]))

// ---------------------------------------------------------------------------------------------------------------
// Addon: each client function is missing, fails, or returns hidden values, in the first of these runs that calls it.
const scenarios = ['basic', 'character-panels', 'journals', 'pvp-location', 'deaths', 'pet-modern', 'traits', 'mail', 'bags-forever', 'guildbank', 'travel-mage',
  'modern-loadout', 'statistics', 'hearthstone', 'no-state-apis', 'bank-readability', 'gear-advice', 'sales', 'recipe-colors', 'warlock-pet', 'party']
const addonAllowed = [
  [/^hello\.caps\./, 'states which functions this client has'],
  [/^error\./, 'the error record itself'],
  [/^\+(exploration|legacyChallenges) = false/, 'the carrier writes false for "unavailable"'],
  [/^offers\.npcs\.\*\.full = false/, 'false says that the list can be incomplete'],
  [/^\+auctionBids\.bids\.\*\.\* = 0/, 'the mark 0 says that rows can be missing'],
  [/^\+auctionBids\.own = \[\]/, 'one row per auction house that was read, so no row says that none was'],
  [/^\+toyList\.rows = \[\]/, 'the total stays, and "listed" is absent when the names were not read'],
  [/^recipes\.recipes\.\*\.mats( = \[\]|\.\*\.\* = 0)/, 'the server treats a recipe without readable reagents as incomplete'],
  [/^prices\.prices( = \[\]|\.\*\.id = 0)/, 'a list of the prices that are known, and item 0 is dropped by the server'],
  [/^\+craftCooldowns\.rows = \[\]/, 'only with hidden recipe IDs, which the client does not accept as table keys'],
]
const shards = 4
const output = Promise.all(Array.from({length: shards}, (_, i) => new Promise((resolve, reject) => {
  const child = spawn('luajit', ['tests/unknown_values.lua', 'addon/ForeverLink/ForeverLink.lua', i + 1, shards, ...scenarios])
  let out = '', err = ''
  child.stdout.setEncoding('utf8').on('data', text => { out += text })
  child.stderr.setEncoding('utf8').on('data', text => { err += text })
  child.on('error', reject).on('close', code => code ? reject(Error(err)) : resolve(out))
}))).then(parts => parts.flatMap(text => text.trim().split('\n')).map(line => line.split('\t')))

function decode(kind, text) {
  const data = JSON.parse(text)
  const carried = kind === 'recipes' && /^!FLK[12]:([A-Za-z]+)/.exec(data.profession)?.[1]
  return carried ? ['+' + carried, JSON.parse(data.recipes.map(row => row.name).join(''))] : [kind, data]
}

test('a client function that is missing, fails or hides its values never becomes a fact', async () => {
  const lines = await output, normal = new Map(), found = new Map(), ran = new Set()
  for (const [type, scenario, kind, text] of lines) {
    if (type !== 'normal') continue
    const [path, data] = decode(kind, text)
    normal.set(scenario, known(normal.get(scenario) ?? new Map(), data, path))
  }
  for (const [type, scenario, by, kind, text] of lines) {
    if (type === 'ran') ran.add(scenario.split(' ')[0])
    if (type !== 'changed') continue
    const [path, data] = decode(kind, text)
    for (const [key, leaf] of invented(normal.get(scenario), data, path)) note(found, key + ' = ' + leaf, by)
  }
  assert.ok(ran.size > 250, `Only ${ran.size} client functions were taken away`)
  check(found, addonAllowed)
})

// Names and return names from Blizzard's own documentation of the Forever client, for what this addon calls.
// Not in that documentation. The addon looks whether each exists before it calls it.
const undocumented = /^C_(PetJournal\.GetNumPets|ToyBox\.\w+|TradeSkillUI\.(GetAllRecipeIDs|GetRecipeNumReagents|GetRecipeReagentInfo|GetRecipeReagentItemLink|IsDataSourceChanging))$/
// The plain name is the right one here, though a namespace has a function of the same name.
const plainNames = {
  CreateFrame: 'C_PingSecure has another one', InCombatLockdown: 'Blizzard’s own Forever code calls the plain one',
  GetFlyoutInfo: 'Blizzard’s own Forever code calls the plain one', GetFlyoutSlotInfo: 'Blizzard’s own Forever code calls the plain one',
  GetInboxItem: 'C_TooltipInfo has another one', GetNumAvailableQuests: 'the greeting window, C_GossipInfo is the gossip window',
  GetFactionInfo: 'only without C_Reputation. C_CreatureInfo has another one', GetSpellBookItemName: 'only without C_SpellBook',
  GetTalentInfo: 'only without C_ClassTalents',
}

test('every client function the addon calls is documented for Forever, and the C_ one is never left out', async () => {
  const folder = new URL('../addon/ForeverLink/', import.meta.url)
  const source = readdirSync(folder).filter(name => name.endsWith('.lua') && !name.endsWith('Data.lua'))
    .map(name => readFileSync(new URL(name, folder), 'utf8')).join('\n').replace(/--[^\n]*/g, '')
  const called = new Set((await output).filter(([type]) => type === 'ran').map(([, by]) => by.split(' ')[0]))
  const names = new Set([...source.match(/\bC_\w+\.\w+/g), ...[...called].filter(name => name.startsWith('C_'))])
  assert.deepEqual([...names].filter(name => !(name in documented) && !undocumented.test(name)), [],
    'Not in tests/forever-api.mjs. Check the name in Blizzard’s documentation and add it with its return names.')
  // A plain name such as GetItemCount can be a deprecated twin that exists only with a setting.
  const plain = new Set(source.match(/(?<![\w.:"])[A-Z][a-z]\w+\b/g))
  const only = Object.keys(documented).filter(name => name.includes('.')).filter(name => {
    const [space, short] = name.split('.')
    return plain.has(short) && !(short in documented) && !(short in plainNames) &&
      !(source.includes(name) || source.includes(space) && source.includes('.' + short))
  })
  assert.deepEqual(only, [], 'Read the C_ function first: frame.fetch("C_Item.GetItemCount|GetItemCount", id)')
})

test('the harness never returns the same number twice, so a read of the wrong return is seen', async () => {
  // These return equal numbers in the game too: a cooldown of 0 from 0, one made at most and at least, and the like.
  const equal = new Set(['C_Item.GetItemInfo', 'GetTradeSkillNumMade', 'GetSpellCooldown', 'GetItemCooldown', 'GetFlyoutSlotInfo', 'GetAchievementInfo', 'GetSkillLineInfo'])
  const same = (await output).filter(([type, name, ok]) => type === 'numbers' && ok === 'false' && !equal.has(name)).map(([, name]) => name)
  assert.deepEqual(same, [])
})

// ---------------------------------------------------------------------------------------------------------------
// Server: remove or age one source at a time and ask every view again.
const now = 1796900000
const DAY = 86400
const asks = [['character', 'overview'], ['character', 'detail'], ['character', 'status'], ['character', 'talents'], ['character', 'pvp'],
  ['journal', 'quests'], ['journal', 'attunements'], ['journal', 'standing'], ['journal', 'reputation'], ['journal', 'next'],
  ['equipment', 'upgrades'], ['equipment', 'value'], ['economy', 'wealth'], ['economy', 'income'], ['economy', 'listings'], ['economy', 'craft'],
  ['economy', 'inventory', {item: 2453}], ['activity', 'farm'], ['activity', 'dungeon'], ['readiness', 'raid'], ['readiness', 'raid', {focus: 'hit'}], ['readiness', 'loadout'],
  ['combat', 'encounters'], ['professions', 'recipes']]
function state() {
  const {id, snapshot, live: feed, db, market} = fixture(now, false, {compact: true})
  const live = mergeMarket(feed, market)
  const sections = live.characters[id].sections, char = snapshot.characters[0]
  const section = data => ({eventTime: now - 60, observedAt: now - 60, source: 'general.log', data})
  Object.assign(sections, {
    lockouts: section({lockouts: [{name: 'Barrow Deeps', resetIn: DAY, raid: true, bosses: 8, killed: 5}]}),
    deaths: section({list: [{at: now - 600, zone: 'Fixture Depths', instance: 'Fixture Depths', boss: true, bossRead: true, maxHealth: 3000, hits: [{before: 1, amount: 9, by: 'Fixture Guard', hp: 9}]}]}),
    meta: section({currencies: [{id: 1792, name: 'Honor', quantity: 50}], bindLocation: 'Fixture Inn', ridingRank: 75}),
  })
  sections.equip.data.items.push([2, 16309, {name: 'Drakefire Amulet'}])
  char.context.bindings[16309] = {equipped: {bound: 1}}
  char.context.bindings[12344] = {bags: {bound: 1}}
  char.context.bindings[7] = {bank: {unbound: 1}}
  return {id, snapshot, live, db, sections, char}
}
function answers({id, snapshot, live, db}) {
  const input = assembleState(snapshot, live, db)
  return asks.map(([tool, view, more]) => {
    const args = {view, id, lang: 'en', ...more}
    return [tool + ' ' + view + (more?.focus ? ' ' + more.focus : ''), callTool(resolveTool(tool, args), args, input, now).structuredContent]
  })
}
const serverAllowed = [
  [/\.forever_verified = false$/, 'a label for the source, not a fact about the character'],
  [/^journal next\.byLevel\.zones = \[\]/, 'the fixture’s quest catalog has no quest for this level'],
  [/^character detail\.(bank|mail)\.items = \[\]/, 'beside status unknown, count null and the reason'],
  [/^economy (wealth\.auctions_as_of|listings\.listingsAsOf) = \{\}/, 'one time per house that was read, beside a null amount'],
  [/^economy listings\.sellThrough = \[\]/, 'beside status unknown and the reason'],
  [/^(journal standing\.evidence|(character detail|activity dungeon)\.evidence\.\*) = /, 'the list of sources itself'],
  [/^readiness raid\.raidSupplies\.groups\.potion\.status = "none_found"/, 'the older saved bags were read, and the fixture has no potion there'],
  [/^economy craft\.(counts\.priced = 0|plans\.)/, 'counts what has a price, beside missingPrices'],
  [/^economy craft\.sellRecommendations\.(board\.rows|items|researchHints|risks)\b/, 'advice: 0 units says to sell none now, and priceSources names the missing scan'],
  [/^character overview\.characters = \[\]/, 'nothing was saved, so there is no saved character to list'],
  [/^equipment upgrades\.enchants\.unenchanted = \[\]/, 'the fixture’s saved gear is one neck, which takes no enchant'],
]

test('a source that is gone or old never becomes a fact in an answer', () => {
  const base = state(), normal = new Map(), found = new Map()
  for (const [path, out] of answers(base)) known(normal, out, path)
  const changes = [
    ...Object.keys(base.sections).flatMap(kind => [
      ['live ' + kind, s => { delete s.sections[kind] }],
      ['a recent live ' + kind, s => { s.sections[kind].eventTime = s.sections[kind].observedAt = now - 60 * DAY }],
    ]),
    ...['copper', 'equipment', 'bags', 'context', 'level'].map(key => ['saved ' + key, s => { delete s.char[key] }]),
    ...Object.keys(base.char.context).map(key => ['saved ' + key, s => { delete s.char.context[key]; delete s.char.context.saved_at?.[key] }]),
    ['any saved data', s => { s.snapshot.characters = [] }],
    ['any live data', s => { for (const kind of Object.keys(s.sections)) delete s.sections[kind] }],
    ['live cash', s => { delete s.sections.player.data.money; delete s.sections.bags.data.money; delete s.char.copper; delete s.char.context.money }],
  ]
  for (const [by, change] of changes) {
    const changed = state()
    change(changed)
    for (const [path, out] of answers(changed)) for (const [key, leaf] of invented(normal, out, path)) note(found, key + ' = ' + leaf, by)
  }
  check(found, serverAllowed)
})

// ---------------------------------------------------------------------------------------------------------------
// The answers that were wrong before 0.4.71, one by one.
const AMULET = 16309, SEAL = 12344, CLOTH = 14047, iso = t => new Date(t * 1000).toISOString()
const query = (tool, view, change, more = {}) => {
  const s = state()
  change?.(s)
  const args = {view, id: s.id, lang: 'en', ...more}
  return callTool(resolveTool(tool, args), args, assembleState(s.snapshot, s.live, s.db), now).structuredContent
}
const keyItem = (item, change) => query('journal', 'attunements', change).key_items.find(row => row.item === item).owned

test('an item is missing only when every place that can hold it was read', () => {
  const unseen = s => { delete s.char.context.bindings[AMULET]; s.sections.equip.data.items = [[1, 5]] }
  const old = s => { s.char.context.saved_at.bindings = iso(now - 9 * DAY) }
  assert.equal(keyItem(AMULET), 1, 'the live and the saved read of one worn amulet are one amulet')
  assert.equal(keyItem(AMULET, unseen), 0, 'bags, bank and worn gear were read')
  assert.equal(keyItem(AMULET, s => { delete s.char.context.bindings[AMULET]; old(s) }), 1, 'worn now, not in the older Syndicator save')
  assert.equal(keyItem(AMULET, s => { unseen(s); old(s); s.sections.bags.data.items.push([AMULET, 1]) }), 1, 'in the bags now')
  assert.equal(keyItem(AMULET, s => { unseen(s); s.char.context.bindings = {}; delete s.sections.bank; delete s.char.bank }), null, 'the bank was never opened')
  assert.equal(keyItem(SEAL, s => { delete s.char.context.bindings }), null, 'the live bags leave out the key ring')
  assert.equal(keyItem(SEAL, old), 1, 'a newer read of the bags says nothing about the key ring')
})

test('materials for a turn-in say at least when a place is unread', () => {
  const rows = change => {
    const s = state()
    s.snapshot.rep_quests = [{ids: [5], side: 'both', level: 1, rep: {529: 200}, requirements: [{item: CLOTH, qty: 30}]}]
    s.sections.bags.data.items.push([CLOTH, 20])
    delete s.sections.bank; delete s.char.bank; delete s.char.context.bindings
    change?.(s)
    const args = {view: 'reputation', id: s.id, lang: 'en', faction: '529'}
    const out = callTool(resolveTool('journal', args), args, assembleState(s.snapshot, s.live, s.db), now).structuredContent
    const quest = out.factions[0].quests[0], {owned, owned_at_least: least} = quest.requirements[0]
    return [owned, least, quest.materials_owned]
  }
  assert.deepEqual(rows(), [null, 20, undefined])
  assert.deepEqual(rows(s => { s.sections.bags.data.items.push([CLOTH, 15]) }), [null, 35, true])
})

test('net worth has no total without cash, and a lower bound without another part', () => {
  const goal = s => { s.snapshot.goals = {gold_target_copper: 10000000} }
  const noCash = query('economy', 'wealth', s => {
    goal(s); delete s.sections.player.data.money; delete s.sections.bags.data.money; delete s.char.copper; delete s.char.context.money
  })
  assert.deepEqual([noCash.cash_copper, noCash.total_copper, noCash.total_missing.includes('cash')], [null, null, true])
  assert.deepEqual([noCash.goal.percent, noCash.goal.remaining_copper, noCash.goal.eta_days], [null, null, null])
  const noAuctions = query('economy', 'wealth', s => { goal(s); delete s.sections.auctions })
  assert.deepEqual([noAuctions.auctions_copper, noAuctions.total_missing, noAuctions.goal.lower_bound], [null, ['auctions'], true])
  assert.equal(noAuctions.total_copper, noAuctions.cash_copper + noAuctions.inventory_copper)
  const lots = items => query('economy', 'wealth', s => { goal(s); s.sections.auctions.data.houses = {faction: {at: now - 60, items}} })
  const bid = {item: 2453, quantity: 1, buyout: 0, unitBuyout: 0}
  const only = lots([bid])
  assert.deepEqual([only.auctions_copper, only.auctions_bid_only_lots, only.goal.lower_bound], [null, 1, true])
  const mixed = lots([bid, {item: 2453, quantity: 1, buyout: 500, unitBuyout: 500}])
  assert.deepEqual([mixed.auctions_copper, mixed.auctions_bid_only_lots, mixed.total_missing, mixed.goal.lower_bound], [500, 1, undefined, true])
  assert.equal(lots([]).auctions_copper, 0, 'a read list without auctions is a measured zero')
})

test('a boss state that was not read is left out, also in records of older addons', () => {
  const deaths = row => query('combat', 'encounters', s => {
    s.sections.deaths.data.list = [{...s.sections.deaths.data.list[0], boss: undefined, bossRead: undefined, ...row}]
    s.live = projectLive(JSON.parse(JSON.stringify(s.live)))
  })
  assert.equal(deaths({boss: false}).recentDeaths[0].boss, undefined)
  assert.equal(deaths({boss: false, bossRead: true}).recentDeaths[0].boss, false)
  assert.equal(deaths({boss: true}).recentDeaths[0].boss, true)
  assert.match(deaths({boss: false}).recentDeathsGuide, /without boss was not checked/)
})

test('a draw is no loss, and marks that were not read are not zero', () => {
  const row = (result, winner, more) => ({map: 'Warsong Gulch', startedAt: now - 900, endedAt: now - 60, durationSeconds: 840, result, ...(winner === undefined ? {} : {winner}), ...more})
  const {battlegrounds: out} = query('character', 'pvp', s => {
    s.sections.pvp.data.matches = [row('loss', undefined), row('loss', 0, {marks: [], reputation: []}), row('win', 1, {marks: [[20558, 3]], reputation: []}), row('unknown', 255), row('unknown', undefined)]
    s.live = projectLive(JSON.parse(JSON.stringify(s.live)))
  })
  const [map] = out.perMap
  assert.deepEqual([map.wins, map.losses, map.unconfirmedLosses, map.draws, map.unknownResults], [1, 2, 1, 1, 1])
  const list = expand(out.matches)
  assert.deepEqual(list.map(m => m.result), ['loss', 'loss', 'win', 'draw', 'unknown'])
  assert.deepEqual([list[0].marks, list[1].marks, list[0].resultUnconfirmed, list[1].resultUnconfirmed], [undefined, [], true, undefined])
  assert.match(out.note, /can be draws/)
  assert.match(out.note, /Do not call it 0/)
})
const expand = rows => Array.isArray(rows) ? rows : rows.rows.map(cells => Object.fromEntries(rows.columns.map((name, i) => [name, cells[i] ?? undefined])))

test('hit from equip lines that nobody could read does not stand in for the rating', () => {
  const hit = itemHitPercent => query('readiness', 'raid', s => { s.sections.stats.data = {hitModifier: 2, itemHitPercent} }, {focus: 'hit'})
  const text = value => JSON.stringify(hit(value))
  assert.doesNotMatch(text(0), /"itemHitPercent":0/)
  assert.match(text(3), /"itemHitPercent":3/)
})

test('quest objectives that were not read are not an empty list', () => {
  const quest = objectives => query('journal', 'quests', s => { s.sections.quests.data.quests = [{id: 5, title: 'Fixture Quest', level: 60, ...objectives}] })
  assert.doesNotMatch(JSON.stringify(quest({})), /"objectives":\[\]|"progress":\[\]/)
})

test('raid lockouts are unknown once the last read is older than a raid reset', () => {
  const status = days => query('readiness', 'raid', s => { s.sections.lockouts = {eventTime: now - days * DAY, source: 'general.log', data: {lockouts: []}} }).raidSupplies.lockouts[0].status
  assert.deepEqual([status(1), status(8)], ['not_locked', 'unknown'])
})
