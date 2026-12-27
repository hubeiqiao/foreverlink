import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool as compactCallTool} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {spellDamage} from '../server/spell-damage.mjs'
import table from '../data/spell-damage.json' with {type: 'json'}
import {expanded} from './provenance.mjs'
import release from '../data/helper-release.json' with {type: 'json'}

// "Wrath or bear form?" needs what each spell does, and what the last fights showed. Invented character and fights.
const callTool = expanded(compactCallTool)
const now = Math.floor(Date.now() / 1000), id = 'synthetic-owner', key = '!FLK2:mobfights'.padEnd(121, '_')
const fight = (n, over = {}) => ({start: now - 100 * n, secs: 10, level: 13, foe: 'Fixture Boar', foeLevel: 13, done: {total: 300, spells: [[5177, 260], [6603, 40]]},
  taken: 30, heal: 0, casts: [[5177, 4]], mana: 500, manaEnd: 420, ...over})
const bear = n => fight(n, {secs: 15, done: {total: 300, spells: [[6807, 200], [6603, 100]]}, casts: [[6807, 5]], mana: 420, manaEnd: 450})
const doc = (fights, {version = '0.4.76', stats = true} = {}) => {
  const meta = {eventTime: now - 10, lineTime: now - 10, observedAt: now - 10, source: 'general.log'}
  const text = JSON.stringify(fights ?? null), parts = []
  for (let i = 0; i < text.length; i += 400) parts.push({name: text.slice(i, i + 400)})
  return projectLive({version: 1, region: 'US', currentCharacter: id, updatedAt: now, heartbeat: {at: now, gameRunning: true},
    characters: {[id]: {client: {...meta, data: {version}}, sections: {player: {...meta, data: {class: 'DRUID', level: 13}},
      spellbook: {...meta, data: {tabs: [{name: 'Balance', spells: [{id: 5177, name: 'Wrath', rank: 2}, {id: 8924, name: 'Moonfire', rank: 2}, {id: 5487, name: 'Bear Form'}]}]}},
      ...(stats ? {stats: {...meta, data: {spellPower: {holy: 89, fire: 89, nature: 89, frost: 89, shadow: 89, arcane: 89}, spellCrit: 15, haste: {spell: 15},
        attackSpeed: {main: 2.2}, mainDamage: {min: 66, max: 78}, meleeCrit: 18}}} : {})},
      ...(fights ? {recipes: {[key]: {...meta, data: {profession: key, count: parts.length, recipes: parts}}}} : {})}}})
}
const ask = async (live, view, args = {}) => (await callTool(view, {id, lang: 'en', ...args},
  assembleState({region: 'US', characters: [{id, job: 'DRUID', level: 13}]}, live))).structuredContent

test('a spell estimate follows the client tables', () => {
  const power = {nature: 89, arcane: 89}
  // 21 + 0.3 x 6 levels + 0.486 x 89, then 15% crit for half again. 1.7 s with 15% haste is under the 1.5 s between casts.
  assert.deepEqual(spellDamage(5177, {level: 13, power, crit: 15, haste: 15}),
    {hit: 66.1, average: 71, castSeconds: 1.7, perSecondCasting: 47.3, mana: 20, damagePerMana: 3.6})
  const moonfire = spellDamage(8924, {level: 13, power, crit: 0, haste: 0})
  assert.deepEqual([moonfire.hit, moonfire.overTime, moonfire.ticks, moonfire.mana], [28.8, 70.3, 4, 50])
  assert.equal(spellDamage(5177, {level: 40, power, crit: 0}).hit, spellDamage(5177, {level: 12, power, crit: 0}).hit, 'a rank stops growing at its highest level')
  assert.equal(spellDamage(5177, {level: 13, power: {arcane: 5}}), null, 'an unread power is not zero')
  assert.equal(spellDamage(5487, {level: 13, power}), null)
})

test('a ranged shot without a cast bar is instant, not a negative time', () => {
  // The client marks these with a cast time of -1,000 seconds.
  const power = Object.fromEntries(['holy', 'fire', 'nature', 'frost', 'shadow', 'arcane'].map(school => [school, 0]))
  for (const id of Object.keys(table.spells)) assert.ok(spellDamage(id, {level: 60, power}).castSeconds >= 0, id)
  assert.equal(spellDamage(14287, {level: 60, power}).castSeconds, 0)
})

test('two ways to level are compared from the measured fights', async () => {
  const out = await ask(doc({v: 1, fights: [...[1, 2, 3].map(n => fight(n)), ...[4, 5].map(bear)]}), 'my_combat')
  const {ordinaryFights: o} = out
  assert.deepEqual([o.status, o.count], ['known', 5])
  assert.deepEqual(o.styles.map(s => [s.mostDamageFrom.name ?? s.mostDamageFrom.id, s.fights, s.averageSeconds, s.dps, s.averageManaUsed]),
    [['Wrath', 3, 10, 30, 80], [6807, 2, 15, 20, 0]])
  assert.equal(o.latest[0].creature, 'Fixture Boar')
  assert.match(out.ordinaryKills ?? 'ordinaryFights', /ordinaryFights/)
  assert.deepEqual(out.spellEstimates.spells.map(s => s.name).sort(), ['Moonfire', 'Wrath'])
  assert.equal(out.spellEstimates.weaponSwing.min, 66)
})

test('every ordinary fight can be read one by one, in pages', async () => {
  const live = doc({v: 1, fights: Array.from({length: 23}, (_, i) => fight(i + 1, {foeLevel: i + 1}))})
  assert.match((await ask(live, 'my_combat')).ordinaryFights.more, /encounter "ordinary"/)
  const levels = []
  let offset = 0
  for (let page = 0; page < 5 && offset !== undefined; page++) {
    const out = await ask(live, 'my_combat', {encounter: 'ordinary', ...(offset ? {offset} : {})}), {ordinaryFights: o} = out
    assert.equal(out.status, 'known')
    assert.equal(out.review, undefined)
    assert.deepEqual([o.count, o.fights[0].damage, o.fights[0].dps, o.fights[0].casts[0].casts], [23, 300, 30, 4])
    levels.push(...o.fights.map(f => f.creatureLevel))
    offset = o.nextOffset
  }
  assert.deepEqual(levels, Array.from({length: 23}, (_, i) => i + 1))
  assert.equal((await ask(live, 'my_combat', {encounter: 'ordinary', limit: 3})).ordinaryFights.fights.length, 3)
  const none = await ask(doc(null), 'my_combat', {encounter: 'ordinary'})
  assert.equal(none.status, 'unknown')
  assert.equal(none.ordinaryFights.status, 'unknown')
})

test('without records the estimate still answers, and nothing unreleased is offered', async () => {
  const old = await ask(doc(null, {version: '0.4.75'}), 'my_combat')
  assert.ok(old.spellEstimates.spells.length === 2)
  if (release.version === '0.4.75') assert.equal(old.ordinaryFights, undefined)
  const none = await ask(doc(null), 'my_combat')
  assert.equal(none.ordinaryFights.status, 'unknown')
  assert.match(JSON.stringify(none.playerSteps), /Advanced Options/)
  assert.equal((await ask(doc(null, {stats: false}), 'my_combat')).spellEstimates, undefined)
})

test('a malformed row is dropped alone, and extra fields never pass', () => {
  const stored = value => doc(value).characters[id].sections.mobfights?.data
  assert.deepEqual(stored({v: 1, fights: [fight(1, {who: 'Zedsynth'})]}), {v: 1, fights: [fight(1)]})
  for (const bad of [{secs: 0}, {foe: 'a\u0001b', secs: 'x'}, {mana: -1}, {done: {total: 'x'}}])
    assert.deepEqual(stored({v: 1, fights: [fight(1, bad), fight(2)]}).fights, [fight(2)], JSON.stringify(bad))
  assert.equal(stored({v: 2, fights: [fight(1)]}), undefined)
})
