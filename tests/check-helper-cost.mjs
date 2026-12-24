import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {pythonWithInput} from './python-input.mjs'
import {byteLimit, uploadLimit, socketLiveLimit} from '../cloud/protocol.mjs'

const capture = (mode, scenario = 'heavy') => execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', scenario, mode],
  {encoding: 'utf8'})
const log = capture('normal')
const captured = log.trimEnd().split('\nBATCH\n').map(block => block.split('\n').filter(line => /^FLK1 \S+ \d+ /.test(line)))
assert.equal(captured.length, 13)
const sizes = {}, expected = {}, native = [], carrier = new Map()
for (const batch of captured) {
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
// whole recipes dictionary, even when the addon only emitted gear advice once. Bank names and equipped
// item quality add at most 3 KiB to each full snapshot of this worst case.
// The daily totals from Journalator have a budget of their own, so the older limits below keep their meaning.
// So do the panels that addon 0.4.66 added.
const kindOf = line => carrier.get(line.split(' ')[2])?.slice(6).replace(/_+$/, '')
const panels = new Set(['skills', 'talents', 'statsSheet', 'rep', 'currencies', 'spellbook', 'barExtras', 'hiddenNow', 'stable', 'gearSets', 'titles',
  'legacyTrack', 'weaponEnchants', 'petCare', 'completedQuests', 'completedQuestsNew', 'questDetail', 'mountList', 'petList', 'toyList', 'appearances',
  'flightMap', 'lockoutDetail', 'auctionBids'])
const journalator = captured.map(lines => lines.filter(line => !panels.has(kindOf(line))))
const full = journalator.map(lines => lines.filter(line => kindOf(line) !== 'ledgerDays'))
assert.ok(sizes.ledgerDays.bytes < 3 * 1024, 'thirty full days with twelve kinds each')
const withoutGear = full.map(lines => lines.filter(line => !carrier.get(line.split(' ')[2])?.startsWith('!FLK2:gearAdvice')))
// Add only the last complete addon carrier to the heavy login. A single log
// write is repeated in all thirteen full snapshots by the released uploaders.
function withTimers(mode, scenario, minBytes) {
  const lines = capture(mode, scenario).trimEnd().split('\n')
  const start = lines.findLast(line => line.includes('!FLK2:craftCooldowns'))
  const prefix = start.split(' ').slice(0, 3).join(' ') + ' recipes '
  const record = lines.filter(line => line.startsWith(prefix))
  const body = record.map(line => line.split(' ').slice(6).join(' ')).join('')
  const {complete, sequence, rows} = JSON.parse(JSON.parse(body).recipes.map(r => r.name).join(''))
  assert.equal(complete, true)
  assert.ok(sequence > 0)
  assert.ok(rows.length >= 6 && rows.length <= 128)
  assert.ok(Buffer.byteLength(body) >= minBytes && Buffer.byteLength(body) <= 16384)
  const header = full[0][0].split(' ').slice(0, 2).join(' ') + ' 90001 recipes '
  return [[...full[0], ...record.map(line => line.replace(prefix, header))], ...full.slice(1)]
}
const ordinary = withTimers('capture', 'craft-cooldowns', 780)
const near = withTimers('near', 'craft-scale', 16000)
// Which slot holds what, with another item and a three-digit stack in every slot.
const layoutLines = capture('full', 'bag-layout').trimEnd().split('\n').filter(line => /^FLK1 /.test(line))
const layout = [], layoutBytes = {}
for (const [i, kind] of ['bagLayout', 'bankLayout'].entries()) {
  const seqs = layoutLines.filter(line => line.includes('!FLK2:' + kind)).map(line => line.split(' ').slice(0, 3).join(' ') + ' ')
  assert.equal(seqs.length, 1, kind + ' is written once')
  const rows = layoutLines.filter(line => line.startsWith(seqs[0]))
  const {recipes} = JSON.parse(rows.map(line => line.split(' ').slice(6).join(' ')).join(''))
  assert.notEqual(recipes[0].name, 'false', kind + ' did not fit')
  layoutBytes[kind] = Buffer.byteLength(rows.join('\n') + '\n')
  layout.push(...rows.map(line => line.replace(seqs[0], full[0][0].split(' ').slice(0, 2).join(' ') + ` ${90002 + i} `)))
}
console.log({layoutBytes})
// The largest vendor record is one record in the login of a player who opens many vendors.
console.log(capture('size', 'vendors').split('\n').find(line => line.startsWith('vendor record')))
assert.ok(layoutBytes.bagLayout < 2 * 1024, 'a full set of bags')
assert.ok(layoutBytes.bankLayout < 12 * 1024, 'nine full bank tabs')
const places = [[...full[0], ...layout], ...full.slice(1)]
// Even with every kind at its own limit at once, one upload stays far below the size at which a released helper stops sending.
const limits = readFileSync('addon/ForeverLink/ForeverLink.lua', 'utf8').match(/local supplementKiB = \{([^}]*)\}/)[1]
const allLimits = [...limits.matchAll(/= (\d+)/g)].reduce((sum, [, kib]) => sum + Number(kib) * 1024, 0)
console.log({allLimits, socketLiveLimit})
assert.ok(allLimits < socketLiveLimit / 2, 'all records at their limits')
for (const tag of ['v0.4.25', 'v0.4.31']) {
  const cost = JSON.parse(pythonWithInput(['tests/helper_cost.py', tag], {native, withoutGear, full, journalator, ordinary, near, places}))
  console.log(tag, JSON.stringify(cost))
  for (const [i, row] of cost.full.entries()) {
    assert.equal(row.requests, cost.native[i].requests)
    assert.equal(row.requests, 14) // 13 distinct snapshots and one market upload
    assert.ok(row.bytes - cost.native[i].bytes < (i === 0 ? 68 : 96) * 1024, 'HTTP overhead')
    assert.ok(cost.withoutGear[i].socket - cost.native[i].socket < 384 * 1024, '13 pulls without gear')
    assert.ok(row.socket - cost.withoutGear[i].socket < 56 * 1024, 'gear overhead across 13 pulls')
    assert.ok(row.maxSocket < socketLiveLimit)
    const ledger = cost.journalator[i]
    assert.equal(ledger.requests, row.requests)
    assert.ok(ledger.maxSocket < socketLiveLimit)
    assert.ok(ledger.socket - row.socket < 48 * 1024, 'daily totals across 13 pulls')
    assert.ok(ledger.bytes - row.bytes < 24 * 1024, 'daily totals over HTTP')
    assert.equal(cost.places[i].requests, row.requests)
    assert.ok(cost.places[i].maxSocket < socketLiveLimit)
    const [socketEach, http] = [(cost.places[i].socket - row.socket) / 13, cost.places[i].bytes - row.bytes].map(Math.round)
    console.log(tag, i ? 'cold' : 'warm', {layoutPerSocketReply: socketEach, layoutHttpFor13Uploads: http})
    assert.ok(socketEach > 8 * 1024 && socketEach < 14 * 1024, 'slots of full bags and a full bank in every reply')
    assert.ok(http < (i ? 80 : 64) * 1024, 'slots over HTTP')
    for (const [name, socketKiB, warmKiB, coldKiB] of [['ordinary', 18, 5, 7], ['near', 220, 24, 44]]) {
      const withTimers = cost[name][i]
      const delta = withTimers.socket - row.socket
      assert.equal(withTimers.requests, row.requests)
      assert.ok(withTimers.maxSocket < socketLiveLimit)
      assert.ok(delta >= 13 * (name === 'near' ? 16000 : 900) && delta < socketKiB * 1024, name + ' repeated socket cost')
      assert.ok(withTimers.bytes - row.bytes < (i ? coldKiB : warmKiB) * 1024, name + ' HTTP cost')
    }
  }
}
const newer = Object.entries(sizes).reduce((sum, [kind, row]) => kind === 'ledgerDays' || panels.has(kind) ? sum + row.bytes : sum, 0)
assert.ok(bytes - newer < 32 * 1024, 'avoid repeating large compatibility copies')
// Eight criteria per challenge exceed the 16 KiB allowance. The native list stays intact.
const overflow = capture('overflow').split('\n')
const chunks = overflow.filter(line => line.includes(' legacyChallenges '))
assert.equal(JSON.parse(chunks.map(line => line.split(' ').slice(6).join(' ')).join('')).items[0].criteria.length, 8)
const marker = overflow.find(line => line.includes('!FLK1:legacyChallenges'))
assert.match(marker, / recipes 1\/1 /)
assert.deepEqual(JSON.parse(marker.split(' ').slice(6).join(' ')).recipes, [{name: 'false'}])
