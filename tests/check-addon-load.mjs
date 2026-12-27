// The addon must stay quiet while nothing new happens. Every log record also writes about 100 KB of padding, so a
// record that repeats what is known, every few seconds, can make the game stutter.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'

const run = Object.fromEntries(execFileSync('luajit', ['tests/addon_load.lua', 'addon/ForeverLink'], {encoding: 'utf8'}).trim().split('\n')
  .map(line => line.split('\t')).map(([name, bytes, tips, records, text]) => [name, {bytes: +bytes, tips: +tips, text,
    records: Object.fromEntries(records.split(',').map(row => row.split('=')).map(([kind, n]) => [kind, +n]))}]))

test('buffs that only count down are not sent again, and unchanged gear is not read again', () => {
  assert.ok((run.town.records.auras ?? 0) <= 1, JSON.stringify(run.town.records))
  assert.equal(run.town.tips, 0)
  assert.ok(run.town.bytes < 800_000, `${run.town.bytes} bytes a minute`)
})

test('each shot of a fight does not send the bags; the end of the fight does', () => {
  assert.equal(run.combat.records.bags, undefined)
  assert.ok(run.combat.bytes < 800_000, `${run.combat.bytes} bytes a minute`)
  assert.equal(run.after.records.bags, 1)
})

test('a looted corpse reads one thing per frame and looks up no item that is already known', () => {
  assert.equal(run.corpse.bytes, 1) // kinds in the busiest frame
  assert.equal(run.corpse.tips, 0) // item lookups
  assert.equal(run.corpse.records.bags, 2)
})

test('moving flushes the log to the disk at most every thirty seconds', () => {
  assert.ok(run.moving.bytes > 0 && run.moving.bytes <= 3 * 25 * 4030, `${run.moving.bytes} bytes of padding a minute`)
})

test('/flk perf names the slowest steps and addons in chat and writes nothing to the log', () => {
  assert.equal(run.perf.bytes, 0)
  assert.match(run.perf.text, /slowest steps.* ms \(\d+\).*OtherAddon: 40 x >10 ms, max 88 ms.*ForeverLink: 3 x >10 ms, max 12 ms/)
})
