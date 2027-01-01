// Gear from the player's own auction scan, compared by the stats the game gives. Synthetic items only.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {assembleState, callTool, cleanLive} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'

const now = 1796400000, id = 'fixture-owner', at = now - 600
const STATS = ['intellect', 'stamina', 'spell_power', 'damage_per_second', 'agility', 'spell_damage_done', 'spirit', 'strength']
const FIRE = 'Equip: Increases damage done by Fire spells and effects by up to #.', WRATH = '+# Fire Spell Damage', POWER = '装备：提高所有法术和魔法效果所造成的伤害和治疗效果，最多#点。'
const HIT = 'Equip: Improves your chance to hit with spells by #%.', PROC = 'Equip: Chance on spell cast to summon a fixture.', FROST = '+# Frost Spell Damage'
const TEXTS = [FIRE, WRATH, POWER, HIT, PROC, FROST]
const cell = (item, {suffix = 0, price = 0, count = 1, ilvl = 40, needs = 35, place, cls = 4, sub = 0, read = 1, stats = {}, texts = [], where} = {}) =>
  [...(where ? [where] : []), item, suffix, price || '', price ? count : '', ilvl, needs, place, cls, sub, read,
    Object.entries(stats).map(([key, value]) => `${STATS.indexOf(key) + 1}:${value}`).join(' '),
    texts.map(([text, n]) => TEXTS.indexOf(text) + 1 + (n ? '=' + n : '')).join(' ')].join(',')
const staff = {place: '2HWEAPON', cls: 2, sub: 10}, dagger = {place: 'WEAPON', cls: 2, sub: 15}, orb = {place: 'HOLDABLE'}
const listed = [
  ['Fixture Dagger of Fixture Wrath', cell(50002, {...dagger, suffix: 101, price: 70000, stats: {damage_per_second: 25}, texts: [[WRATH, 27]]})],
  ['Fixture Dagger of the Fixture Eagle', cell(50002, {...dagger, suffix: 102, price: 40000, stats: {damage_per_second: 25, intellect: 7, stamina: 7}})],
  ['Fixture Long Staff', cell(50020, {...staff, price: 150000, stats: {intellect: 14, spell_power: 25, damage_per_second: 35}, texts: [[HIT, 1]]})],
  ['Fixture Hood', cell(50011, {place: 'HEAD', sub: 1, price: 9000, stats: {intellect: 9, spell_damage_done: 12}, texts: [[FROST, 12], [PROC]]})],
  ['Fixture Cap', cell(50012, {place: 'HEAD', sub: 1, price: 5000, stats: {spell_damage_done: 5, stamina: 2}, read: 0})],
]
const owned = [
  ['Fixture Staff', cell(50001, {...staff, where: '16', stats: {intellect: 10, spell_power: 20, damage_per_second: 30.3}})],
  ['Fixture Orb', cell(50003, {...orb, where: 'b', stats: {intellect: 6}, texts: [[FIRE, 14]]})],
]
const body = (rows = listed, own = owned, more = {}) => ({v: 1, at, level: 40, seen: 9, beaten: 4, more: 0, unread: 1, stats: STATS.join(','), texts: TEXTS,
  rows: rows.map(row => row[1]).join(';'), names: rows.map(row => row[0]).join(';'), own: own.map(row => row[1]).join(';'), ownNames: own.map(row => row[0]).join(';'), ...more})
const fire = {active: 1, groups: [{group: 1, trees: [{points: 0}, {points: 31}, {points: 0}]}]}
function live(record, {version = '0.4.74', job = 'MAGE', talents = fire, equip = [[16, 50001, {equipLoc: 'INVTYPE_2HWEAPON', subclass: 10}]], sections = {}} = {}) {
  const head = {eventTime: at, lineTime: at, observedAt: at, source: 'general.log'}, recipes = {}
  if (record) {
    const profession = '!FLK2:gearListings'.padEnd(121, '_'), parts = JSON.stringify(record).match(/.{1,400}/gsu)
    recipes[profession] = {...head, data: {profession, count: parts.length, recipes: parts.map(name => ({name}))}}
  }
  return projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: {player: {...head, data: {name: 'Oak', level: 40, class: job}}, equip: {...head, data: {items: equip}}, ...(talents ? {talents: {...head, data: talents}} : {}), ...sections},
    client: {...head, data: {version}}, recipes}}})
}
const db = {names: {bosses: {}, instances: {}}, quests: {}, npcs: {}, items: {}}
const ask = (state, args = {}) => {
  const query = {view: 'value', lang: 'en', ...args}
  const result = callTool(resolveTool('equipment', query), query, {...assembleState(null, state), db}, now)
  assert.ok(!result.isError, JSON.stringify(result.content))
  return result.structuredContent
}
const stored = record => live(record).characters[id].sections.gearListings?.data
const names = set => set.items.map(item => item.name).join(' + ')

test('the addon reads the gear in the list the player downloaded, with each suffix', () => {
  for (const scenario of ['gear-listings', 'gear-quick', 'gear-resume', 'gear-load']) execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', scenario], {encoding: 'utf8', timeout: 30_000})
})

test('a scan that was read in part says so and asks for a full one', () => {
  assert.equal(stored(body(listed, owned, {part: 75})).part, 75)
  for (const part of [0, 100, 7.5, '75']) assert.equal(stored(body(listed, owned, {part})), undefined)
  const {auctionGear: gear} = ask(live(body(listed, owned, {part: 75})))
  assert.equal(gear.listings.percentOfListRead, 75)
  assert.match(gear.incomplete, /75% of the list.*update the addon to 0\.4\.86 or later first, then run a full scan again.*window open for 5 minutes/)
  const steady = ask(live(body(listed, owned, {part: 75}), {version: '0.4.86'})).auctionGear
  assert.match(steady.incomplete, /For all of it, run a full scan again, leave the auction house window open for 5 minutes/)
  assert.doesNotMatch(steady.incomplete, /update the addon/)
  assert.equal(ask(live(body(listed, owned, {seen: 95, unread: 5}))).auctionGear.incomplete, undefined)
  // A /reload before the addon had read the stats: a real scan had 14,524 read and 19,225 unread.
  const cut = ask(live(body(listed, owned, {seen: 14524, beaten: 7862, unread: 19225})))
  assert.match(cut.auctionGear.incomplete, /about 57% of the gear listings were not read.*do not \/reload/)
})

test('a scan with many unread listings names the largest cause', () => {
  const say = more => ask(live(body(listed, owned, {seen: 60, unread: 40, ...more}))).auctionGear.incomplete
  assert.match(say({why: 'list:30,silent:10', load: '50,120,20,240'}), /about 40% .*window was closed or the list changed.*keep the auction house window open/)
  assert.match(say({why: 'list:10,time:30'}), /too slowly.*limit of 5 minutes/)
  assert.match(say({why: 'silent:40'}), /game did not answer/)
  assert.match(say({why: 'refused:40'}), /game has no data/)
  assert.match(say({why: 'info:10,nolink:30'}), /game did not give the link or stats/)
  assert.match(say({why: 'error:40'}), /error in the addon/)
  assert.match(say({why: 'left:40'}), /logout or \/reload/)
  for (const why of ['list:30,silent:10', 'silent:40', 'time:40']) {
    assert.doesNotMatch(say({why}), /soon after the scan can cut the reading short/)
    assert.match(say({why}), /run a full scan again/)
  }
  // Records of older addons have no cause, and a new or broken one never costs the scan.
  assert.match(say({}), /can cut the reading short/)
  assert.match(say({why: 'other:40'}), /can cut the reading short/)
  const kept = stored(body(listed, owned, {why: 'list:3,silent:1', load: '5,8,3,240'}))
  assert.deepEqual([kept.why, kept.load], ['list:3,silent:1', '5,8,3,240'])
  for (const broken of [{why: 'PrivatePlayer'}, {why: 7}, {load: '1,2'}, {load: 'x'.repeat(300)}]) assert.deepEqual(stored(body(listed, owned, broken)), body())
  assert.equal(ask(live(body(listed, owned, {seen: 95, unread: 5, why: 'silent:5'}))).auctionGear.incomplete, undefined)
})

test('a line break or color code in one effect does not cost the whole scan', () => {
  for (const mark of ['\n', '\r\n', '|n', '|cn1:', '\u0001']) {
    const texts = TEXTS.with(4, 'Equip: Chance on spell cast' + mark + 'to summon a fixture.')
    const kept = stored(body(listed, owned, {texts}))
    assert.ok(kept, JSON.stringify(mark))
    assert.doesNotMatch(kept.texts[4], /[\p{Cc}|]/u)
    assert.deepEqual([kept.rows, kept.texts.length], [body().rows, TEXTS.length])
  }
})

test('a scan that was read but too large to send says so', () => {
  const state = live(null), row = state.characters[id]
  row.unavailable = {gearListings: {eventTime: at, lineTime: at, observedAt: at, source: 'general.log', reason: 'collector_unavailable'}}
  const out = ask(state)
  assert.equal(out.status, 'unknown')
  assert.match(out.reason, /was read.*too large to send/)
  assert.doesNotMatch(JSON.stringify(out), /has arrived yet/)
})

test('a caster compares a one-hander plus an owned off hand with a staff, without a gear addon', () => {
  const out = ask(live(body())), {auctionGear: gear} = out
  assert.equal(out.status, 'known')
  assert.equal(out.reason, undefined)
  assert.doesNotMatch(JSON.stringify(out), /DungeonsForeverGear/)
  assert.match(gear.sortedBy, /fire spell damage \(spell power plus fire damage\)/)
  assert.deepEqual(gear.weapons.worn.stats, {intellect: 10, spell_power: 20, main_hand_dps: 30.3})
  const [best] = gear.weapons.options
  assert.equal(names(best), 'Fixture Dagger of Fixture Wrath + Fixture Orb')
  assert.deepEqual(best.items.map(item => [item.from, item.suffix, item.type, item.price, item.requiredLevel]),
    [['auction house', 101, 'dagger', 70000, 35], ['bags', undefined, 'held in off hand', undefined, 35]])
  assert.deepEqual(best.stats, {fire_damage: 41, main_hand_dps: 25, intellect: 6})
  assert.deepEqual(best.change, {fire_damage: 41, spell_power: -20, main_hand_dps: -5.3, intellect: -4})
  assert.deepEqual([best.priceCopper, best.copperPerPoint], [70000, Math.round(70000 / 21)])
  const long = gear.weapons.options.find(set => names(set) === 'Fixture Long Staff')
  assert.deepEqual(long.change, {intellect: 4, spell_power: 5, main_hand_dps: 4.7, spell_hit_percent: 1})
  if (process.env.SHOW) console.log(JSON.stringify(gear, null, 1))
})

test('two suffixes of one item stay two listings, and an unread school or effect is never a number', () => {
  const {auctionGear: gear} = ask(live(body()))
  const both = gear.weapons.options.flatMap(set => set.items).filter(item => item.item === 50002)
  assert.deepEqual([...new Set(both.map(item => `${item.suffix} ${item.price}`))].sort(), ['101 70000', '102 40000'])
  const [head] = gear.slots
  assert.deepEqual([head.slot, head.worn], ['head', null])
  const hood = head.listings.find(row => row.item === 50011), cap = head.listings.find(row => row.item === 50012)
  assert.deepEqual([hood.stats, hood.effects], [{intellect: 9, frost_damage: 12}, [PROC]])
  assert.deepEqual([cap.stats, cap.effectsUnread], [{spell_damage_school_unknown: 5, stamina: 2}, true])
  assert.equal(gear.listings.unread, 1)
})

test('one school of damage that also comes back as spell power counts once', () => {
  const hood = (item, power) => [`Hood ${item}`, cell(item, {place: 'HEAD', sub: 1, price: 9000, stats: {spell_power: power}, texts: [[FIRE, 14]]})]
  const [head] = ask(live(body([hood(50031, 14), hood(50032, 20)], owned)), {slot: 'head'}).auctionGear.slots
  assert.deepEqual(Object.fromEntries(head.listings.map(row => [row.item, row.stats])), {50031: {fire_damage: 14}, 50032: {spell_power: 20, fire_damage: 14}})
})

test('the sort follows the class and its talents, and says so', () => {
  const frost = {active: 1, groups: [{group: 1, trees: [{points: 0}, {points: 0}, {points: 31}]}]}
  assert.equal(ask(live(body(), {talents: frost})).auctionGear.slots[0].listings[0].item, 50011)
  assert.match(ask(live(body(), {talents: null})).auctionGear.sortedBy, /every school, from no talent tree leads/)
  const swords = [['Fixture Axe', cell(1, {place: '2HWEAPON', cls: 2, sub: 1, price: 900, stats: {damage_per_second: 40, strength: 5}})],
    ['Fixture Sword', cell(2, {place: 'WEAPON', cls: 2, sub: 7, price: 500, count: 1, stats: {damage_per_second: 30, strength: 3}})]]
  const warrior = ask(live(body(swords, []), {job: 'WARRIOR', talents: null, equip: []})).auctionGear
  assert.match(warrior.sortedBy, /strength.*weapons by main-hand damage per second/)
  assert.equal(names(warrior.weapons.options[0]), 'Fixture Axe')
  // One sword on sale cannot fill both hands.
  assert.ok(!warrior.weapons.options.some(set => names(set) === 'Fixture Sword + Fixture Sword'))
  const priest = ask(live(body([['样例法杖', cell(3, {...staff, price: 5, texts: [[POWER, 30]]})]]), {job: 'PRIEST', talents: {active: 1, groups: [{group: 1, trees: [{points: 1}, {points: 20}, {points: 0}]}]}}), {lang: 'zh'}).auctionGear
  assert.match(priest.sortedBy, /healing plus spell power/)
  assert.equal(priest.weapons.options.find(set => names(set) === '样例法杖').stats.spell_power, 30)
})

test('rings are measured against the weaker one, and gear changed after the scan against what is worn now', () => {
  const ring = (item, power, more) => cell(item, {place: 'FINGER', stats: {spell_power: power}, ...more})
  const state = live(body([['Fixture Band', ring(60, 9, {price: 100})]], [['Ring A', ring(61, 8, {where: '11'})], ['Ring B', ring(62, 3, {where: '12'})]]),
    {equip: [[11, 61], [12, 62], [16, 77, {equipLoc: 'INVTYPE_2HWEAPON', subclass: 10, displayName: 'New Staff', stats: {spell_power: 40}}]]})
  const {slots: [finger], weapons} = ask(state).auctionGear
  assert.deepEqual([finger.worn.name, finger.listings[0].change], ['Ring B', {spell_power: 6}])
  assert.deepEqual([weapons.worn.items[0].name, weapons.worn.items[0].effectsUnread, weapons.worn.stats], ['New Staff', true, {spell_power: 40}])
})

test('missing stats name one next step in game', () => {
  const old = ask(live(null, {version: '0.4.70'}))
  assert.match(old.reason, /0\.4\.74 or later \(loaded: 0\.4\.70\).*Update the addon, restart the game, then run a full scan/)
  // 0.4.71 to 0.4.73 lose the gear to DungeonsForeverProf, so without data they are told to update too.
  assert.match(ask(live(null, {version: '0.4.73'})).reason, /loaded: 0\.4\.73.*Update the addon/)
  assert.equal(old.auctionGear, undefined)
  assert.equal(old.addonHint, undefined)
  const head = {eventTime: at, lineTime: at, observedAt: at, source: 'general.log'}
  const unread = ask(live(null, {sections: {ahScan: {...head, data: {market: 'faction', at, items: [[50002, 70000, 1, 2, 70000, []]]}}}}))
  assert.match(unread.reason, /Run a full scan at a faction auction house and stay logged in/)
  assert.doesNotMatch(JSON.stringify([old, unread]), /DungeonsForeverGear/)
  // Without any scan, the scan itself is the step.
  const none = ask(live(null))
  assert.match(none.reason, /full scan/)
  assert.doesNotMatch(JSON.stringify(none), /DungeonsForeverGear|0\.4\.74/)
  const stale = ask(live(body(listed, owned, {at: now - 90000})))
  assert.equal(stale.status, 'unknown')
  assert.match(stale.reason, /scan/i)
})

test('unfinished item stats name their one actual cause', () => {
  const head = {eventTime: at, lineTime: at, observedAt: at, source: 'general.log'}
  const ahScan = {...head, data: {market: 'faction', at, items: [[50002, 70000, 1, 2, 70000, []]]}}
  const doc = (state, {record, reported = now - 300} = {}) => {
    const profession = '!FLK2:gearReading'.padEnd(121, '_'), raw = live(record, {sections: {ahScan}})
    raw.characters[id].recipes = {...raw.characters[id].recipes, [profession]: {...head, eventTime: reported, data: {profession, count: 1, recipes: [{name: JSON.stringify({at, ...state})}]}}}
    return projectLive(raw)
  }
  const say = (...args) => { const out = ask(doc(...args)); return {text: out.reason ?? out.auctionGear.incomplete, ids: out.playerSteps?.procedures.map(row => row.id)} }
  const guess = /stops on \/reload, logout or combat|can cut the reading short/
  for (const [state, cause, id, options] of [
    [{state: 'reading'}, /still reading its item stats/, 'gear_reading'],
    [{state: 'reading', reason: 'reload'}, /\/reload interrupted it/, 'gear_reading'],
    [{state: 'reading', reason: 'logout'}, /A logout interrupted it/, 'gear_reading'],
    [{state: 'reading'}, /no end was reported.*without a normal logout/, 'auction_scan', {reported: now - 7200}],
    [{state: 'paused', reason: 'combat'}, /paused because this character was in combat/, 'gear_reading'],
    [{state: 'left', kept: 1}, /logged out or typed \/reload.*kept the list/, 'gear_reading'],
    [{state: 'left'}, /logged out or typed \/reload.*could not keep/, 'auction_scan'],
    [{state: 'lost', reason: 'closed', part: 25}, /window was closed after 25% of the list/, 'auction_scan'],
    [{state: 'lost', reason: 'changed', part: 0}, /list of auctions changed after 0%/, 'auction_scan'],
    [{state: 'failed'}, /error in the addon/, 'auction_scan'],
  ]) {
    const {text, ids} = say(state, options)
    assert.match(text, cause); assert.doesNotMatch(text, guess); assert.match(text, /arrived with prices/)
    assert.deepEqual(ids, [id], JSON.stringify(state))
  }
  // A part of the stats arrived at the logout: the rest is still coming, or the game never gave it.
  const record = body(listed, owned, {seen: 6, unread: 4})
  assert.match(say({state: 'left', kept: 1}, {record}).text, /about 40% .* not read.*kept the list/)
  assert.deepEqual(say({state: 'left', kept: 1}, {record}).ids, ['gear_reading'])
  assert.match(say({state: 'done'}, {record}).text, /about 40% .*the game did not load/)
  for (const state of [{state: 'done'}, {state: 'left', kept: 1}]) assert.doesNotMatch(say(state, {record}).text, guess)
  // A state of an older scan, or none, or one that cannot be read, leaves today's wording.
  for (const state of [{at: at - 5000, state: 'failed'}, {state: 'other'}, {state: 'lost', reason: 'x'.repeat(300)}, {at: 'x', state: 'left'}]) assert.match(say(state).text, state.state === 'lost' ? /arrived/ : guess)
  assert.deepEqual(doc({state: 'left', kept: 1, who: 'PrivatePlayer'}).characters[id].sections.gearReading.data, {at, state: 'left', kept: 1})
})

test('the upgrades view points to the comparison, or shows one asked slot', () => {
  const out = ask(live(body()), {view: 'upgrades'}).auctionGear
  assert.deepEqual([out.status, out.slots, /view value/.test(out.more)], ['known', undefined, true])
  const head = ask(live(body()), {view: 'upgrades', slot: 'head'}).auctionGear
  assert.deepEqual([head.slots.length, head.weapons], [1, undefined])
  assert.ok(ask(live(body()), {view: 'upgrades', slot: 'weapon'}).auctionGear.weapons.options.length)
})

test('a record is kept whole or not at all, and the newest one survives a restarted helper', () => {
  assert.deepEqual(stored(body()), body())
  assert.deepEqual(stored(body([], [], {texts: {}, stats: ''})), body([], [], {texts: [], stats: ''}))
  for (const broken of [{v: 2}, {at: 5}, {names: 'one'}, {rows: '1,2,3'}, {rows: listed[0][1].replace('4:25', '99:25'), names: 'x'}, {texts: ['a']}, {ownNames: ''}, {seen: -1},
    {names: listed.map(() => 'a|b').join(';')}]) assert.equal(stored(body(listed, owned, broken)), undefined, JSON.stringify(broken))
  const before = live(body()), after = cleanLive(live(null), before).characters[id].sections
  assert.equal(after.gearListings.data.at, at)
  const newer = live(body(listed, owned, {at: at + 60}))
  assert.equal(cleanLive(newer, before).characters[id].sections.gearListings.data.at, at + 60)
})

test('a full record stays inside the answer budget', () => {
  const places = ['HEAD', 'NECK', 'SHOULDER', 'CLOAK', 'CHEST', 'WAIST', 'LEGS', 'FEET', 'WRIST', 'HAND', 'FINGER', 'TRINKET', 'RANGED', 'WEAPON', '2HWEAPON', 'HOLDABLE']
  const rows = Array.from({length: 130}, (_, i) => ['样例装备之名 of the Fixture ' + i, cell(70000 + i, {place: places[i % 16], cls: 4, sub: 1, price: 1000 + i, stats: {intellect: i % 9 + 1, stamina: i % 7 + 1, spirit: i % 5 + 1}, texts: [[FIRE, i % 11 + 1]]})])
  for (const lang of ['en', 'zh']) {
    const out = ask(live(body(rows)), {limit: 10, lang}), size = Buffer.byteLength(JSON.stringify(out.auctionGear))
    assert.ok(size <= 10_000, String(size))
    assert.equal(out.auctionGear.slots.length, 13)
    assert.ok(out.auctionGear.slots.every(slot => slot.listings.length + (slot.more ?? 0) >= 8))
    assert.equal(out.page, undefined)
  }
})
