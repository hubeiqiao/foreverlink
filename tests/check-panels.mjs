import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {expandProvenance} from '../server/evidence.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'

const now = 1796400000, read = now - 60
const id = 'fixture-owner'
const iso = at => new Date(at * 1000).toISOString()
const keyOf = kind => ('!FLK2:' + kind).padEnd(121, '_')
const sample = {
  stable: {readAt: now - 86400, slots: 1, maxSlots: 2, nextCost: 50000, pets: [
    {slot: 1, name: 'Fixture Owl', level: 58, family: 'Owl', loyalty: 'Best Friend', loyaltyLevel: 6, happiness: 3, xp: 1200, xpNeeded: 9000,
      abilities: [{spell: 17253, name: 'Bite'}], foods: ['Meat']},
    {slot: 2, name: 'Fixture Cat', level: 60, family: 'Cat', loyalty: 'Rebellious', loyaltyLevel: 1, happiness: 1, foods: ['Meat', 'Fish']}]},
  gearSets: {usable: true, sets: [{name: 'Fixture Raid', worn: true, lost: 0, items: [[1, 16465], [16, 19334]], ignored: [4, 19]},
    {name: 'Fixture Fire', worn: false, lost: 1, items: [[15, 18510]]}]},
  titles: {current: 5, known: [[2, 'Corporal'], [5, 'the Fixture']]},
  legacyTrack: {level: 4, levels: [{level: 2, rewards: [{kind: 'item', id: 9902453, name: 'Fixture Tabard', collected: true}]},
    {level: 6, rewards: [{kind: 'title', id: 5, name: 'the Fixture', collected: false}, {kind: 'item', id: 16465}]}, {level: 10}]},
  weaponEnchants: {readAt: read, rows: [{slot: 16, id: 2630, expiresAt: read + 1740, charges: 105}, {slot: 17, id: 603}]},
  petCare: {name: 'Fixture Owl', level: 58, xp: 1200, xpNeeded: 9000, foods: ['Meat', 'Fish']},
}
const meta = {eventTime: read, lineTime: read, observedAt: read, source: 'general.log'}
const carrier = (kind, body) => {
  const parts = JSON.stringify(body).match(/.{1,500}/gs)
  return {...meta, data: {profession: keyOf(kind), count: parts.length, recipes: parts.map(name => ({name}))}}
}
function live(kinds = sample, {version = '0.4.66', job = 'HUNTER', sections = {}, doc = {}, clientAt = read} = {}) {
  return {...projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30, heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {
    sections: {player: {...meta, data: {name: 'Oak', level: 60, class: job}},
      equip: {...meta, data: {items: [[1, 16465, {name: 'Fixture Helm'}], [16, 19334, {name: 'Fixture Sword'}]]}},
      pet: {...meta, data: {present: true, name: 'Fixture Owl', family: 'Owl', level: 58, happiness: 3}},
      legacy: {...meta, data: {available: 1, total: 20, spent: 3, earned: 4, max: 20, trees: []}}, ...sections},
    client: {...meta, eventTime: clientAt, data: {version}},
    recipes: Object.fromEntries(Object.entries(kinds).map(([kind, body]) => [keyOf(kind), carrier(kind, body)]))}}}), ...doc}
}
const db = {names: {enchants: {2630: {name: 'Deadly Poison V', nameZh: '致命毒药 V'}}, items: {18510: 'Fixture Cloak'}}}
const ask = (tool, args, state = live(), at = now) => {
  const out = callTool(resolveTool(tool, args), args, {...assembleState(null, state), db}, at).structuredContent
  return {...expandProvenance(out), sourceTable: out.sourceTable}
}
const detail = (section, state, args = {}, at) => ask('character', {view: 'detail', section, ...args}, state, at)
const sources = out => [...Object.values(out.sourceTable ?? {}), ...(out.evidence ?? []).map(row => row.src)].join()

test('the addon reads the panels out of combat, sends only changes and drops unreadable records', () => {
  execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'panels'], {stdio: 'pipe'})
})

test('the stable lists every pet with the date it was read', () => {
  const out = detail('stable')
  const {stable} = out
  assert.deepEqual([stable.status, stable.as_of, stable.stableSlots, stable.maxStableSlots, stable.nextSlotCostCopper], ['known', iso(now - 86400), 1, 2, 50000])
  assert.deepEqual([stable.currentPet.name, stable.currentPet.mood, stable.currentPet.experience.have, stable.currentPet.experience.need, stable.currentPet.foods],
    ['Fixture Owl', 'happy', 1200, 9000, ['Meat']])
  assert.deepEqual(stable.stabledPets.map(pet => [pet.name, pet.family, pet.level, pet.mood, pet.loyalty, pet.foods]),
    [['Fixture Cat', 'Cat', 60, 'unhappy', 'Rebellious', ['Meat', 'Fish']]])
  assert.equal(stable.stabledPets[0].experience, undefined, 'a pet without an experience bar has no XP')
  assert.match(sources(out), /general\.log\/stable/)
  // Nobody in the stable is a real answer, and only after a read.
  const alone = detail('stable', live({stable: {...sample.stable, pets: [sample.stable.pets[0]]}})).stable
  assert.deepEqual([alone.stabledPets, alone.status], [[], 'known'])
  assert.equal(detail('stable', live({stable: {readAt: now, slots: 0, pets: []}})).stable.currentPet, 'none')
})

test('gear sets name their items, empty names never pass', () => {
  const {gearSets, ...out} = detail('gearsets')
  assert.deepEqual([gearSets.status, gearSets.as_of, gearSets.sets.length], ['known', iso(read), 2])
  const [raid, fire] = gearSets.sets
  assert.deepEqual([raid.name, raid.worn, raid.missingItems, raid.ignoredSlots], ['Fixture Raid', true, 0, ['shirt', 'tabard']])
  assert.deepEqual(raid.items.map(row => [row.slot, row.id, row.name]), [['head', 16465, 'Fixture Helm'], ['main', 19334, 'Fixture Sword']])
  assert.deepEqual([fire.items[0].name, fire.missingItems, fire.ignoredSlots], ['Fixture Cloak', 1, undefined])
  assert.match(sources(out), /general\.log\/gearSets/)
  assert.deepEqual(detail('gearSets').gearSets.sets.length, 2, 'either spelling')
  const none = detail('gearsets', live({gearSets: {usable: true, sets: []}})).gearSets
  assert.deepEqual([none.status, none.sets], ['known', []])
  const off = detail('gearsets', live({gearSets: {usable: false}})).gearSets
  assert.equal(off.sets, undefined)
  assert.match(off.reason, /game/)
})

test('the equipment section names the saved gear sets and where their items are', () => {
  const {equipment, savedGearSets, ...out} = detail('equipment')
  assert.ok(equipment.length)
  assert.deepEqual([savedGearSets.status, savedGearSets.as_of], ['known', iso(read)])
  assert.deepEqual(savedGearSets.sets.map(set => [set.name, set.worn]), [['Fixture Raid', true], ['Fixture Fire', false]])
  assert.match(savedGearSets.note, /section gearsets/)
  assert.match(sources(out), /general\.log\/gearSets/)
  const none = detail('equipment', live({gearSets: {usable: true, sets: []}})).savedGearSets
  assert.deepEqual(none.sets, [])
  assert.match(none.note, /no gear set/i)
  // An addon that cannot read them is no proof that there are none.
  const old = detail('equipment', live({}, {version: '0.4.60'})).savedGearSets
  assert.deepEqual([old.status, old.sets], ['unknown', undefined])
  assert.match(JSON.stringify(old), /0\.4\.66/)
  assert.equal(detail('equipment', live({gearSets: {usable: false}})).savedGearSets.status, 'unavailable')
})

test('titles show the one in use and every known one', () => {
  const {titles, ...out} = detail('titles')
  assert.deepEqual([titles.status, titles.shown, titles.count, titles.known], ['known', 'the Fixture', 2, ['Corporal', 'the Fixture']])
  assert.match(sources(out), /general\.log\/titles/)
  assert.equal(detail('titles', live({titles: {current: 0, known: [[2, 'Corporal']]}})).titles.shown, 'none')
  const many = {current: 0, known: Array.from({length: 200}, (_, i) => [i + 1, 'Fixture Title ' + i])}
  const full = detail('titles', live({titles: many}))
  assert.equal(full.titles.known.length, 200)
  assert.equal(full.page, undefined)
})

test('the Legacy block has the reward track and the maximum from the game', () => {
  const out = ask('character', {view: 'talents'})
  const {rewardTrack, maxPoints} = out.legacy
  assert.equal(maxPoints, 20)
  assert.deepEqual([rewardTrack.status, rewardTrack.points, rewardTrack.next.at, rewardTrack.next.pointsNeeded], ['known', 4, 6, 2])
  assert.deepEqual(rewardTrack.rewards.map(row => [row.at, row.reached]), [[2, true], [6, false]], 'only levels with a reward')
  assert.deepEqual(rewardTrack.rewards[0].rewards.map(row => [row.kind, row.id, row.name, row.collected]), [['item', 9902453, 'Fixture Tabard', true]])
  assert.equal(rewardTrack.rewards[1].rewards[1].name, 'Fixture Helm', 'an item the client had not loaded gets its name here')
  assert.equal(rewardTrack.rewards[1].rewards[1].collected, undefined, 'unknown is not "no"')
  assert.match(rewardTrack.note, /collected .*does not follow reached/)
  assert.match(sources(out), /general\.log\/legacyTrack/)
  const done = ask('character', {view: 'talents'}, live({legacyTrack: {...sample.legacyTrack, level: 12}})).legacy.rewardTrack
  assert.equal(done.next, undefined)
})

test('weapon enchants come with the equipment and run out by the clock', () => {
  const out = detail('equipment')
  const coat = out.weaponEnchants
  assert.deepEqual([coat.status, coat.as_of], ['known', iso(read)])
  assert.deepEqual(coat.enchants.map(row => [row.slot, row.id, row.name, row.chargesWhenRead, row.expiresAt, row.remainingSeconds, row.expired]),
    [['main', 2630, 'Deadly Poison V', 105, iso(read + 1740), 1680, undefined], ['off', 603, undefined, undefined, undefined, undefined, undefined]])
  assert.equal(detail('equipment', live(), {lang: 'zh'}).weaponEnchants.enchants[0].name, '致命毒药 V')
  const bare = detail('equipment', live({weaponEnchants: {readAt: read, rows: []}})).weaponEnchants
  assert.deepEqual([bare.status, bare.enchants], ['known', []])
  assert.equal(ask('equipment', {view: 'upgrades'}).weaponEnchants.enchants.length, 2)
})

test('a coat counts down only while the game is confirmed running', () => {
  const coats = (state, at) => [detail('equipment', state, {}, at).weaponEnchants, ask('equipment', {view: 'upgrades'}, state, at).weaponEnchants]
  const closed = live(sample, {doc: {heartbeat: {at: now - 10, gameRunning: false}}})
  // Closed game, old heartbeat, a login after the read, or a corrected PC clock: only what was read, with its date.
  for (const [state, at] of [[live(), now + 3600], [closed, now], [closed, now + 7200], [live(sample, {clientAt: read + 30}), now],
    [live(sample, {doc: {uploadClock: {retired: [(now - 100) * 1000, (now + 900) * 1000]}}}), now],
    [live({weaponEnchants: {...sample.weaponEnchants, readAt: now + 600}}), now]]) {
    for (const coat of coats(state, at)) {
      const [poison, stone] = coat.enchants
      assert.equal(coat.as_of, iso(read))
      assert.ok(poison.remainingSecondsWhenRead > 0)
      for (const field of ['expiresAt', 'remainingSeconds', 'expired']) assert.equal(poison[field], undefined, field)
      assert.equal(stone.remainingSecondsWhenRead, undefined)
    }
  }
  assert.equal(coats(closed, now + 7200)[0].enchants[0].remainingSecondsWhenRead, 1740)
})

test('the time left allows for the clock of the PC', () => {
  // The Cloud keeps how far ahead of it the PC's clock was. The record itself keeps the PC's time.
  const ahead = 7200, pc = {readAt: read + ahead, rows: [{slot: 16, id: 2630, expiresAt: read + ahead + 1740}]}
  const fast = live({weaponEnchants: pc}, {clientAt: read + ahead, doc: {uploadClock: {stamp: (now - 30 + ahead) * 1000, received: (now - 30) * 1000}}})
  const [coat] = detail('equipment', fast).weaponEnchants.enchants
  assert.deepEqual([coat.remainingSeconds, coat.expiresAt], [1680, iso(read + 1740)])
  // A small unmeasured error can hide the last moments, so a coat is not called expired while the addon still reports it.
  const ending = left => detail('equipment', live({weaponEnchants: {readAt: read, rows: [{slot: 16, id: 2630, expiresAt: read + left}]}})).weaponEnchants.enchants[0]
  assert.deepEqual([ending(50).endingNow, ending(50).expired, ending(50).remainingSeconds], [true, undefined, undefined])
  // The stable's own date is never later than the record that carried it.
  assert.equal(detail('stable', live({stable: {...sample.stable, readAt: now + 7200}})).stable.as_of, iso(read))
})

test('pet care withdrawn at a pet swap is not shown', () => {
  const out = detail('pet', live({petCare: {changed: true}})).pet
  assert.deepEqual([out.name, out.experience, out.foods, out.xpAndFood.status], ['Fixture Owl', undefined, undefined, 'unknown'])
  assert.match(out.xpAndFood.needs, /first read of this pet/)
})

test('level 0 beside earned Legacy points is not an answer', () => {
  const track = ask('character', {view: 'talents'}, live({legacyTrack: {...sample.legacyTrack, level: 0}})).legacy.rewardTrack
  assert.deepEqual([track.status, track.points, track.rewards], ['unknown', undefined, undefined])
})

test('the ten gear sets the client allows fit in one answer', () => {
  const ids = Array.from({length: 19}, (_, i) => [i + 1, 990001 + i])
  const names = Object.fromEntries(ids.map(([, item]) => [item, 'Fixture Item With A Rather Long Name ' + item]))
  const state = live({gearSets: {usable: true, sets: Array.from({length: 10}, (_, i) => ({name: 'Fixture Set ' + i, worn: false, lost: 0, items: ids}))}})
  const out = callTool('character', {view: 'detail', section: 'gearsets'}, {...assembleState(null, state), db: {names: {items: names}}}, now).structuredContent
  assert.equal(out.gearSets.sets.length, 10)
  assert.ok(out.gearSets.sets.every(set => set.items.length === 19 && set.items.every(row => row.name)))
})

test('the pet answer has XP and food for the same pet only', () => {
  for (const pet of [detail('pet').pet, ask('character', {view: 'detail'}).live.pet]) {
    assert.deepEqual([pet.experience.have, pet.experience.need, pet.foods], [1200, 9000, ['Meat', 'Fish']])
  }
  const other = detail('pet', live({petCare: {...sample.petCare, name: 'Fixture Cat'}})).pet
  assert.deepEqual([other.name, other.experience, other.foods], ['Fixture Owl', undefined, undefined])
  const away = detail('pet', live(sample, {sections: {pet: {...meta, data: {present: false, lastSeen: {name: 'Fixture Owl', level: 58, seenAt: read}}}}})).pet
  assert.deepEqual([away.lastSeen.experience.have, away.lastSeen.foods, away.experience], [1200, ['Meat', 'Fish'], undefined])
  const full = detail('pet', live({petCare: {name: 'Fixture Owl', level: 58, foods: ['Meat']}})).pet
  assert.deepEqual([full.experience, full.foods], [undefined, ['Meat']])
})

test('without the data the answer says what is missing, never zero or an empty list', () => {
  const parts = state => ({stable: detail('stable', state).stable, gearSets: detail('gearsets', state).gearSets, titles: detail('titles', state).titles,
    rewardTrack: ask('character', {view: 'talents'}, state).legacy.rewardTrack, weaponEnchants: detail('equipment', state).weaponEnchants,
    pet: detail('pet', state).pet.xpAndFood})
  for (const [name, part] of Object.entries(parts(live({}, {version: '0.4.65'})))) {
    assert.equal(part.status, 'unknown', name)
    assert.match(part.needs, /0\.4\.66/, name)
    assert.doesNotMatch(JSON.stringify(part), /\[\]|:0[,}]/, name)
  }
  for (const [name, part] of Object.entries(parts(live({})))) {
    assert.equal(part.status, 'unknown', name)
    assert.doesNotMatch(part.needs, /update/, name)
    assert.doesNotMatch(JSON.stringify(part), /\[\]|:0[,}]/, name)
  }
  assert.match(detail('stable', live({})).stable.needs, /Open the stable once/)
  // One record is proof that the addon is new enough, even when the saved version is older.
  assert.match(detail('stable', live({titles: sample.titles}, {version: '0.4.65'})).stable.needs, /Open the stable once/)
  // A withdrawn record is not an empty one.
  assert.equal(detail('titles', live({titles: false})).titles.status, 'unknown')
  const warrior = live({}, {job: 'WARRIOR', sections: {pet: undefined}})
  assert.match(detail('stable', warrior).stable.reason, /hunter/i)
  assert.equal(detail('stable', warrior).stable.needs, undefined)
})

test('the full character answer names only the extra sections that have data', () => {
  assert.deepEqual(ask('character', {view: 'detail'}).moreSections, ['stable', 'gearsets', 'titles'])
  assert.deepEqual(ask('character', {view: 'detail'}, live({titles: sample.titles})).moreSections, ['titles'])
  assert.equal(ask('character', {view: 'detail'}, live({})).moreSections, undefined)
})

test('malformed records never pass, in whole or in part', () => {
  const stored = (kind, body) => live({[kind]: body}).characters[id].sections[kind]?.data
  for (const [kind, body] of Object.entries(sample)) assert.deepEqual(stored(kind, body), body, kind)
  assert.deepEqual(stored('titles', {...sample.titles, player: 'Private'}), sample.titles)
  const pet = sample.stable.pets[0]
  for (const [kind, body] of [['stable', {...sample.stable, pets: [pet, {...pet, level: 'x'}]}], ['stable', {...sample.stable, readAt: undefined}],
    ['stable', {...sample.stable, pets: undefined}], ['gearSets', {usable: true}], ['gearSets', {usable: true, sets: [{name: 'A|b', worn: true, lost: 0, items: []}]}],
    ['titles', {current: 0, known: [[2, 'a\nb']]}], ['titles', {known: []}], ['legacyTrack', {level: 1, levels: []}], ['legacyTrack', {levels: sample.legacyTrack.levels}],
    ['weaponEnchants', {readAt: read, rows: [{slot: 3, id: 1}]}], ['weaponEnchants', {rows: []}], ['weaponEnchants', {}], ['petCare', {name: 'Fixture Owl'}]]) {
    assert.equal(stored(kind, body), undefined, kind + JSON.stringify(body))
  }
})
