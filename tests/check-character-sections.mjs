import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {expanded} from './provenance.mjs'
const callTool = expanded(compactCallTool)

const id = 'section-fixture', now = 1796402000
const iso = seconds => new Date(seconds * 1000).toISOString()
const record = (data, eventTime = now - 60) => ({source: 'general.log', eventTime, data})
const read = (section, sections, {version = '0.4.66', unavailable, ...extra} = {}) => callTool('character', {view: 'detail', section, ...extra},
  assembleState(null, projectLive({currentCharacter: id, characters: {[id]: {
    client: record({version}), sections, ...(unavailable ? {unavailable} : {})}}})), now).structuredContent

test('a section that was captured answers with its data, source and time', () => {
  const sections = {
    collections: record({mounts: 7, battlePets: 5, toys: 3}),
    meta: record({bindLocation: 'Fixture Inn', ridingRank: 150}),
    pvp: record({rank: 3, honorableKills: {lifetime: 120}}),
    auras: record({buffs: [{name: 'Fixture Buff', spellID: 1}]}),
    played: record({totalSeconds: 7200, levelSeconds: 60}),
    repair: record({copper: 1234, missing: 9}),
    pet: record({present: true, name: 'Fixture', family: 'Cat'}),
  }
  const probes = {collections: ['mounts', 7], meta: ['ridingRank', 150], pvp: ['rank', 3], played: ['totalSeconds', 7200], repair: ['copper', 1234],
    pet: ['family', 'Cat']}
  for (const kind of Object.keys(sections)) {
    const out = read(kind, sections)
    assert.ok(out[kind], kind)
    assert.notEqual(out.status, 'unknown', kind)
    assert.equal(out[kind].as_of, iso(now - 60), kind)
    if (probes[kind]) assert.equal(out[kind][probes[kind][0]], probes[kind][1], kind)
    assert.deepEqual(out.evidence.map(row => row.src), ['general.log/' + kind], kind)
  }
  assert.equal(read('auras', sections).auras.buffs[0].name, 'Fixture Buff')
})

test('a section that was not captured says what makes it read, and never answers zero', () => {
  const only = {player: record({level: 60})}
  const why = {collections: /login/, meta: /login/, pvp: /login|honor/i, auras: /login/, played: /played/, repair: /merchant/, pet: /pet/}
  for (const [kind, text] of Object.entries(why)) {
    const out = read(kind, only)
    assert.equal(out.status, 'unknown', kind)
    assert.equal(out.value, null, kind)
    assert.match(out.why, text, kind)
    assert.ok(out.why.length <= 120, kind)
  }
  const failed = read('collections', only, {unavailable: {collections: {eventTime: now, source: 'general.log', reason: 'no collection counts'}}})
  assert.equal(failed.collections.status, 'unknown')
  assert.match(failed.collections.reason, /^The addon could not read this/)
})

test('the companion count of an older addon is hidden when the pet journal answered', () => {
  const old = read('collections', {collections: record({mounts: 7, companionPets: 0, battlePets: 5})}, {version: '0.4.65'}).collections
  assert.equal(old.battlePets, 5)
  assert.ok(!Object.hasOwn(old, 'companionPets'))
  assert.equal(read('collections', {collections: record({mounts: 7, companionPets: 4})}, {version: '0.4.65'}).collections.companionPets, 4)
})

test('mail says how many letters it left out', () => {
  const mails = [{kind: 'player', days: 12, money: 500}, {kind: 'auction_sold', days: 20, money: 9}]
  const {mail} = read('mail', {mail: record({shown: 5, total: 5, mails})})
  assert.equal(mail.lettersNotListed.count, 3)
  assert.match(mail.lettersNotListed.why, /no item, money or COD/)
  assert.ok(!Object.hasOwn(read('mail', {mail: record({shown: 2, total: 2, mails})}).mail, 'lettersNotListed'))
  assert.ok(!Object.hasOwn(read('mail', {mail: record({mails})}).mail, 'lettersNotListed'))
})

test('the PvP and currency sections carry the same facts as their own views', () => {
  const sections = {
    pvp: record({rank: 3, yesterdayHonor: 4, season: {points: 100, weekMaxPoints: 250, endsAt: now + 86400}}),
    meta: record({bindLocation: 'Fixture Inn', currencies: [{id: 7, name: 'Fixture Mark', quantity: 3}],
      currencyDetails: [{id: 7, max: 100}], currencyCollapsed: ['Fixture Group']}),
  }
  const {pvp} = read('pvp', sections)
  assert.deepEqual([pvp.rank, pvp.season.pointsToWeekCap, pvp.season.endsAt, pvp.yesterdayHonor], [3, 150, iso(now + 86400), undefined])
  const {meta} = read('meta', sections)
  assert.equal(meta.bindLocation, 'Fixture Inn')
  assert.deepEqual([meta.currencies.list[0].quantity, meta.currencies.list[0].max, meta.currencies.collapsedGroups], [3, 100, ['Fixture Group']])
  assert.equal(meta.currencyDetails, undefined)
  // Without the newer fields the answer names the addon that reads them.
  assert.match(read('pvp', {pvp: record({rank: 3})}, {version: '0.4.65'}).pvp.season.needs, /0\.4\.66/)
  assert.deepEqual(read('buffs', {auras: record({buffs: [{name: 'Fixture Buff'}]})}).auras.buffs[0].name, 'Fixture Buff')
})
