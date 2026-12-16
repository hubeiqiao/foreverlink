import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {pythonWithInput} from './python-input.mjs'
import {byteLimit, uploadLimit, socketLiveLimit} from '../cloud/protocol.mjs'

const capture = mode => execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'heavy', mode],
  {encoding: 'utf8'})
const log = capture('normal')
const full = log.trimEnd().split('\nBATCH\n').map(block => block.split('\n').filter(line => /^FLK1 \S+ \d+ /.test(line)))
assert.equal(full.length, 13)
const sizes = {}, expected = {}, native = [], carrier = new Map()
for (const batch of full) {
  const lines = []
  native.push(lines)
  for (const line of batch) {
    const [, seq, kind, part, fragment] = line.match(/^FLK1 \S+ (\d+) (\S+) (\d+\/\d+) \d+ (.*)$/)
    if (kind === 'recipes' && part.startsWith('1/') && /!FLK[12]:/.test(fragment)) {
      const name = fragment.match(/"profession":"([^"]+)"/)[1]
      carrier.set(seq, name)
      expected[name] = ''
    }
    const key = carrier.get(seq)
    if (!key) { lines.push(line); continue }
    expected[key] += fragment
    const short = key.slice(6).replace(/_+$/, '')
    const row = sizes[short] ??= {writes: 0, bytes: 0, lines: 0}
    row.bytes += Buffer.byteLength(line + '\n')
    row.lines++
    if (part.startsWith('1/')) row.writes++
  }
}
const bytes = Object.values(sizes).reduce((sum, row) => sum + row.bytes, 0)
for (const [name, body] of Object.entries(expected)) {
  assert.equal(name.length, 121, 'released Workers list shorter keys as professions')
  const {count, recipes} = JSON.parse(body)
  const row = sizes[name.slice(6).replace(/_+$/, '')]
  row.rows = recipes.length
  assert.equal(row.writes, 1)
  assert.equal(count, recipes.length)
  assert.ok(recipes.length <= 66 && recipes.every(r => Buffer.byteLength(r.name) <= 500))
  assert.ok(JSON.parse(recipes.map(r => r.name).join('')), 'heavy capture unexpectedly capped')
}
assert.equal(sizes.gearAdvice.writes, 1)
assert.ok(sizes.gearAdvice.bytes < 5 * 1024, 'bounded gear supplement')
const gear = JSON.parse(JSON.parse(expected['!FLK2:gearAdvice'.padEnd(121, '_')]).recipes.map(r => r.name).join(''))
assert.equal(Object.keys(gear.slots).length, 15)
assert.ok(Object.values(gear.slots).every(rows => rows.length === 5))
console.table(sizes)
console.log({bytes, dailyBytes: byteLimit({}), dailyRequests: uploadLimit({})})
// Keep the existing 11-key socket budget independently enforced. Each pull repeats the
// whole recipes dictionary, even when the addon only emitted gear advice once.
const withoutGear = full.map(lines => lines.filter(line => !carrier.get(line.split(' ')[2])?.startsWith('!FLK2:gearAdvice')))
for (const tag of ['v0.4.25', 'v0.4.31']) {
  const cost = JSON.parse(pythonWithInput(['tests/helper_cost.py', tag], {native, withoutGear, full}))
  console.log(tag, JSON.stringify(cost))
  for (const [i, row] of cost.full.entries()) {
    assert.equal(row.requests, cost.native[i].requests)
    assert.equal(row.requests, 14) // 13 distinct snapshots and one market upload
    assert.ok(row.bytes - cost.native[i].bytes < (i === 0 ? 64 : 96) * 1024, 'HTTP overhead')
    assert.ok(cost.withoutGear[i].socket - cost.native[i].socket < 352 * 1024, '13 pulls without gear')
    assert.ok(row.socket - cost.withoutGear[i].socket < 56 * 1024, 'gear overhead across 13 pulls')
    assert.ok(row.maxSocket < socketLiveLimit)
  }
}
assert.ok(bytes < 32 * 1024, 'avoid repeating large compatibility copies')
// Eight criteria per challenge exceed the 16 KiB allowance. The native list stays intact.
const overflow = capture('overflow').split('\n')
const chunks = overflow.filter(line => line.includes(' legacyChallenges '))
assert.equal(JSON.parse(chunks.map(line => line.split(' ').slice(6).join(' ')).join('')).items[0].criteria.length, 8)
const marker = overflow.find(line => line.includes('!FLK1:legacyChallenges'))
assert.match(marker, / recipes 1\/1 /)
assert.deepEqual(JSON.parse(marker.split(' ').slice(6).join(' ')).recipes, [{name: 'false'}])
