// The hosted path materializes retained history separately from the latest live capture.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {account, capture, fight, save, section} from './namesake-fixture.mjs'

test('older projected farm and combat rows survive a cold restart, with the live copy counted once', async () => {
  const now = Date.parse('2026-12-24T20:00Z') / 1000, since = now - 3600
  const f = account({cold: true})
  const instance = 'Deadmines'
  const extra = {context: {runs: {entries: [{instance, enter: since, leave: now - 300}]}}}
  await f.save(save({at: since, player: since, extra}), since)
  const loot = {key: 'abc:4', eventTime: since + 80, kind: 'loot', data: {instance, id: 44, count: 6}}
  const coin = {key: 'abc:5', eventTime: since + 100, kind: 'moneyLoot', data: {copper: 125}}
  const boss = {...fight('fight', since + 500), instance, difficulty: 1}
  await f.live(capture({since, at: now - 100, combat: [boss], farm: [loot, coin]}))
  await f.live(capture({since, at: now, events: [{...loot, source: 'general.log'}], sections: {offers: section(now, {npcs: []})}}))
  const dungeon = (await f.ask(now, 'dungeon_log')).runRecap
  assert.equal(dungeon.latest.kills, 1)
  assert.equal(dungeon.latest.lootUnits, 6)
  assert.equal(dungeon.latest.lootedCopper, 125)
  const w = (await f.ask(now, 'character', {section: 'growth'})).weeklyRecap
  assert.equal(w.loot.units, 6)
  assert.equal(w.money.lootedCopper, 125)
  assert.equal(w.bosses.kills, 1)
})

test('retained location changes separate inferred runs on both hosted reads after restart', async () => {
  const now = Date.parse('2026-12-24T20:00Z') / 1000, since = now - 3600
  const f = account({cold: true})
  await f.save(save({at: since, player: since}), since)
  const combat = [1, 2].map(i => ({...fight('fight' + i, since + i * 500), instance: 'Deadmines', id: i, encounter: 'Boss ' + i, success: true}))
  const farm = [{key: 'abc:1', kind: 'location', eventTime: since + 700, data: {instance: 'Scholomance', zone: 'Scholomance'}}]
  await f.live(capture({since, at: now, combat, farm}))
  assert.equal((await f.ask(now, 'dungeon_log')).runRecap.latest.kills, 1)
  assert.equal((await f.ask(now, 'character', {section: 'growth'})).weeklyRecap.inferredRuns, 2)
})
