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
  await f.live(capture({since, at: now, events: [{...loot, source: 'general.log', data: {...loot.data, origin: 'loot'}}], sections: {offers: section(now, {npcs: []})}}))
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

test('hosted farm valuation uses the matching live origin for old projections and declines unknown receipts', async () => {
  const now = Date.parse('2026-12-24T20:00Z') / 1000, since = now - 3600
  const f = account({cold: true})
  await f.save(save({at: since, player: since}), since)
  const farm = [{key: 'abc:0', kind: 'location', eventTime: since, data: {zone: 'City'}}]
  const events = ['pushed', 'crafted', undefined, 'loot'].map((origin, i) => {
    const e = {key: 'abc:' + (i + 1), eventTime: since + 60 + i, kind: 'loot', data: {id: 44, count: 2, vendor: 5}}
    farm.push(e)
    return {...e, source: 'general.log', data: {...e.data, origin}}
  })
  await f.live(capture({since, at: now, farm, events}))
  const answer = await f.ask(now, 'farm_report')
  assert.equal(answer.totals.copper.vendor, 10)
  assert.match(answer.itemCoverage, /unknown/)
})

test('a thin archived dungeon receipt survives a cold read with explicitly unknown origin', async () => {
  const now = Date.parse('2026-12-24T20:00Z') / 1000, since = now - 3600
  const f = account({cold: true})
  await f.save(save({at: since, player: since}), since)
  const farm = [{key: 'abc:1', kind: 'loot', eventTime: since + 40, data: {id: 12, instance: 'Deadmines', count: 4}}]
  await f.live(capture({since, at: now, farm}))
  const out = await f.ask(now, 'dungeon_log')
  assert.equal(out.events[0].origin, 'unknown')
  assert.equal(out.events[0].item, 12)
  assert.equal(out.runRecap.latest.lootUnits, undefined)
  assert.equal((await f.ask(now, 'character', {section: 'growth'})).weeklyRecap.loot, undefined)
})
