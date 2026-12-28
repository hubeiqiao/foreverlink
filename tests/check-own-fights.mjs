import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {expanded} from './provenance.mjs'

// The player's own boss fights from the game's damage meter, in the carrier the addon sends. Invented numbers.
const callTool = expanded(compactCallTool)
const now = Math.floor(Date.now() / 1000), id = 'synthetic-owner'
const key = '!FLK2:ownfights'.padEnd(121, '_')
const own = (start = now - 200, over = {}) => ({id: 55, name: 'Fixture Boss', diff: 9, ok: false, start, secs: 100,
  done: {total: 50000, spells: [[75, 30000, 0], [14281, 20000, 150]]}, heal: {total: 1000, spells: [[136, 1000]]},
  taken: {total: 4000, spells: [[9001, 4000, 1, 'Fixture Drake']]}, interrupts: 1, dispels: 0, casts: [[75, 40], [14281, 12]], deaths: 1, ...over})
const upload = (value, {region = 'US', version = '0.4.68', combat} = {}) => {
  const text = JSON.stringify(value) ?? '', parts = []
  for (let i = 0; i < text.length; i += 400) parts.push({name: text.slice(i, i + 400)})
  const meta = {eventTime: now - 10, lineTime: now - 10, observedAt: now - 10, source: 'general.log'}
  return projectLive({version: 1, region, currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true}, ...(combat ? {combat: {id, encounters: combat}} : {}),
    characters: {[id]: {client: {...meta, data: {version}}, sections: {player: {...meta, data: {class: 'HUNTER', level: 60}}},
      ...(value === undefined ? {} : {recipes: {[key]: {...meta, data: {profession: key, count: parts.length, recipes: parts}}}})}}})
}
const stored = value => upload(value).characters[id].sections.ownfights?.data
const knowledge = {spells: [{ids: [75], name: 'Auto Shot', nameZh: '自动射击'}, {ids: [3044, 14281], name: 'Arcane Shot', nameZh: '奥术射击'}],
  encountersZh: {'Fixture Boss': '样例首领'}, rotations: {}, sources: {}}
const ask = async (doc, {encounters = [], ...args} = {}, view = 'my_combat') => (await callTool(view, {id, lang: 'en', ...args},
  assembleState({region: doc.region, characters: [{id, job: 'HUNTER', level: 60}], knowledge}, doc, null, {combat: {id, encounters}}))).structuredContent
const log = (start, over) => ({id: 55, key: '55:9:' + start, start, eventTime: start + 100, duration: 100, success: false, encounter: 'Fixture Boss', difficulty: 9,
  damage: 51000, petDamage: 0, deaths: 1, petDeaths: 0, ownerEvents: 20, abilities: [{id: 75, name: 'Auto Shot', pet: false, damage: 51000}], ...over})

test('only the documented fields are stored', () => {
  assert.deepEqual(stored({v: 1, fights: [own()]}), {v: 1, fights: [own()]})
  const extra = own(now - 200, {who: 'Zedsynth', players: [{name: 'Zedsynth'}]})
  extra.done = {...extra.done, source: 'Zedsynth', spells: [[75, 30000, 0, 'Zedsynth'], [14281, 20000, 150]]}
  extra.heal = {total: 1000, spells: [[136, 1000, 'Zedsynth', 'Zedsynth']]}
  extra.casts = [[75, 40, 'Zedsynth'], [14281, 12]]
  assert.deepEqual(stored({v: 1, fights: [extra], group: ['Zedsynth']}), {v: 1, fights: [own()]})
})

test('a malformed fight is dropped alone, and a list stops at ten', () => {
  for (const bad of [{id: 'Zedsynth'}, {start: '1'}, {secs: 0}, {secs: 1e6}, {done: {total: 'x', spells: []}}, {name: 'a\u0001b'}, {name: 'x'.repeat(200)},
    {deaths: 'Zedsynth'}, {ok: 'yes'}, {interrupts: -1}]) {
    assert.deepEqual(stored({v: 1, fights: [own(now - 200, bad), own(now - 900)]}).fights, [own(now - 900)], JSON.stringify(bad))
  }
  assert.equal(stored({v: 1, fights: Array.from({length: 14}, (_, i) => own(now - 200 - i * 200))}).fights.length, 10)
  for (const bad of [{v: 2, fights: [own()]}, {fights: [own()]}, {v: 1, fights: 'x'}, {v: 1, status: 'other'}]) assert.equal(stored(bad), undefined, JSON.stringify(bad))
  const odd = stored({v: 1, fights: [own(now - 200, {taken: {total: 4, spells: [[1, 4, 0, {name: 'Zedsynth'}]]}})]})
  assert.deepEqual(odd.fights[0].taken.spells, [[1, 4, 0, null]])
})

for (const region of ['US', 'CN', null]) test(`a fight without a log record is shown with its source, region ${region}`, async () => {
  const out = await ask(upload({v: 1, fights: [own()]}, {region}))
  assert.equal(out.status, 'known')
  assert.equal(out.encounters.length, 1)
  const [fight] = out.encounters
  assert.deepEqual([fight.source, fight.encounter, fight.damage, fight.dps, fight.duration, fight.success, fight.deaths, fight.interrupts],
    ['damageMeter', 'Fixture Boss', 50000, 500, 100, false, 1, 1])
  assert.equal(fight.endedAt, new Date((now - 100) * 1000).toISOString())
  assert.deepEqual(fight.abilities.map(a => [a.id, a.name, a.damage, a.overkill]), [[75, 'Auto Shot', 30000, undefined], [14281, 'Arcane Shot', 20000, 150]])
  assert.deepEqual([fight.taken.abilities[0].creature, fight.taken.abilities[0].avoidable], ['Fixture Drake', true])
  assert.deepEqual(fight.casts.abilities.map(a => [a.name, a.casts]), [['Auto Shot', 40], ['Arcane Shot', 12]])
  assert.match(out.damageMeterGuide, /the game’s damage meter, own character only.*dps include the pet’s.*leaves out hits on the pet.*no idle time, mana or buffs/)
  assert.equal(out.fieldGuide, undefined)
  assert.equal(out.damageMeter.src, 'ForeverLink/ownfights')
  assert.equal(out.review.status, 'unavailable')
  assert.equal(out.measuredFights.bosses[0].wipes, 1)
  assert.equal(out.unrecorded, undefined)
})

test('boss and spell names follow the language, and the boss name filters', async () => {
  const doc = upload({v: 1, fights: [own()]})
  const [fight] = (await ask(doc, {lang: 'zh'})).encounters
  assert.deepEqual([fight.encounter, fight.abilities[0].name], ['样例首领', '自动射击'])
  assert.equal((await ask(doc, {instance: 'Fixture Boss'})).encounters.length, 1)
  assert.equal((await ask(doc, {instance: 'Molten Core'})).encounters.length, 0)
})

test('the log record wins for the same pull and nothing is counted twice', async () => {
  const doc = upload({v: 1, fights: [own(now - 200), own(now - 340, {secs: 30})]})
  const out = await ask(doc, {encounters: [log(now - 203.4)]})
  assert.deepEqual(out.encounters.map(f => [f.source, f.damage]), [[undefined, 51000], ['damageMeter', 50000]])
  assert.equal(out.measuredFights.bosses[0].wipes, 2)
  assert.ok(out.fieldGuide && out.damageMeterGuide)
  assert.notEqual(out.review.status, 'unavailable')
  // Another boss at the same time is another fight.
  assert.equal((await ask(upload({v: 1, fights: [own()]}), {encounters: [log(now - 200, {id: 56})]})).encounters.length, 2)
})

test('a fight the meter could not give keeps what is known and never shows a zero', async () => {
  const {done, heal, taken, interrupts, dispels, name, ...rest} = own()
  const fight = {...rest, status: 'unavailable', reason: 'next combat'}
  assert.deepEqual(stored({v: 1, fights: [fight]}).fights, [fight])
  const [row] = (await ask(upload({v: 1, fights: [fight]}, {region: 'CN'}))).encounters
  assert.deepEqual([row.status, row.encounter, row.damage, row.dps, row.interrupts, row.healing, row.deaths], ['unavailable', null, null, null, null, undefined, 1])
  assert.match(row.reason, /did not give this fight: next combat/)
  assert.equal(row.casts.abilities[0].casts, 40)
  // Another record of the same boss supplies a missing name.
  const known = await ask(upload({v: 1, fights: [fight]}), {encounters: [log(now - 5000)]})
  assert.equal(known.encounters[0].encounter, 'Fixture Boss')
})

test('the answer says whether the meter is on, off or unavailable, and only what was read', async () => {
  const say = async (meter, encounter) => {
    const out = await ask(upload({v: 1, fights: [], meter}, {version: '0.4.78'}), encounter ? {encounter} : {})
    return {text: JSON.stringify([out.reason, out.damageMeterNote]), ids: out.playerSteps?.procedures.map(row => row.id)}
  }
  for (const encounter of [undefined, 'ordinary']) {
    const fight = encounter ? 'mob_fight' : 'boss_fight'
    const off = await say({available: 1, setting: 0}, encounter)
    assert.match(off.text, /Enable Damage Meter is not ticked in the game’s options \(read 20/)
    assert.match(off.text, /may record no numbers/)
    assert.deepEqual([off.ids.includes('damage_meter'), off.ids.includes(fight)], [true, true])
    const on = await say({available: 1, setting: 1}, encounter)
    assert.match(on.text, /damage meter is on \(read 20/)
    assert.deepEqual([on.ids.includes('damage_meter'), on.ids.includes(fight)], [false, true])
    const unknown = await say({available: 1}, encounter)
    assert.match(unknown.text, /can be used, but not whether it is switched on/)
    assert.deepEqual([unknown.ids.includes('damage_meter'), unknown.ids.includes(fight)], [true, true])
    const none = await say({available: 0, reason: 'Fixture reason.', setting: 0}, encounter)
    assert.match(none.text, /cannot be used \(read 20[^)]*\): Fixture reason\./)
    assert.ok(!none.ids?.includes('damage_meter'), 'a box that cannot help')
    for (const {text} of [off, on, unknown, none]) assert.doesNotMatch(text, /Either it is off/)
  }
  assert.deepEqual(stored({v: 1, fights: [], meter: {available: 1, setting: 0, who: 'Zedsynth'}}).meter, {available: 1, setting: 0})
  assert.deepEqual(stored({v: 1, fights: [own()], meter: {available: 'x', setting: 7}}), {v: 1, fights: [own()]})
  // A boss that was fought while the box was not ticked.
  const {done, heal, taken, interrupts, dispels, ...rest} = own()
  const out = await ask(upload({v: 1, fights: [{...rest, status: 'unavailable', reason: 'no data'}], meter: {available: 1, setting: 0}}))
  assert.match(out.encounters[0].reason, /no data\. .*Enable Damage Meter is not ticked/)
  assert.ok(out.playerSteps.procedures.some(row => row.id === 'damage_meter'))
})

test('per-second numbers use the length of the meter session', async () => {
  const [row] = (await ask(upload({v: 1, fights: [own(now - 200, {meterSecs: 80})]}))).encounters
  assert.deepEqual([row.dps, row.healing.hps, row.duration, row.meterSeconds], [625, 12.5, 100, 80])
})

test('without fights the answer names the addon version or the reason', async () => {
  const text = async (value, options) => JSON.stringify(await ask(upload(value, options)))
  assert.match(await text(undefined, {region: 'CN', version: '0.4.67'}), /Boss reviews need ForeverLink addon 0\.4\.68 or later/)
  assert.match(await text({v: 1, status: 'unavailable', reason: 'fixture reason'}, {region: 'CN'}), /damage meter is not available: fixture reason/)
  assert.doesNotMatch(await text({v: 1, fights: []}, {region: 'CN'}), /need ForeverLink addon/)
  assert.doesNotMatch(await text(undefined, {region: 'US', version: '0.4.67'}), /Boss reviews need/)
  for (const value of [undefined, {v: 1, fights: []}, {v: 1, status: 'unavailable', reason: 'fixture reason'}]) {
    assert.doesNotMatch(await text(value, {region: 'CN'}), /combatlog|combat logging|flk settings/i)
  }
})

test('an addon that reports the meter at login gets no guess when the report is missing', async () => {
  for (const encounter of [undefined, 'ordinary']) {
    const out = await ask(upload(undefined, {version: '0.4.79'}), encounter ? {encounter} : {})
    const text = JSON.stringify(out)
    assert.match(text, /reports the game’s damage meter at every login, but that report has not arrived/)
    assert.doesNotMatch(text, /Either it is off/)
    assert.ok(out.playerSteps.procedures.some(row => row.id === 'reload'))
    assert.match(JSON.stringify(await ask(upload(undefined, {version: '0.4.78'}), encounter ? {encounter} : {})), /Either it is off/)
  }
})

test('a measured ordinary fight proves that the meter works', async () => {
  const doc = upload(undefined, {version: '0.4.79'})
  doc.characters[id].sections.mobfights = {eventTime: now - 10, lineTime: now - 10, observedAt: now - 10, source: 'general.log',
    data: {v: 1, fights: [{start: now - 300, secs: 20, done: {total: 900, spells: [[75, 900]]}}]}}
  const out = await ask(doc)
  assert.match(out.reason, /damage meter worked at 20.*does not need to be turned on/)
  assert.doesNotMatch(out.reason, /Either it is off|has not arrived\. This does not mean/)
})
