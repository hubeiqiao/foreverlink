import assert from 'node:assert/strict'
import {test} from 'node:test'
import {capture, detail, live, natives, supplements} from './journal-records.mjs'

const counts = records => natives(records, 'collections').at(-1)

test('collection counts leave out hidden mounts, use the toy box and never add a companion 0', () => {
  const {start} = capture('counts')
  assert.deepEqual(counts(start), {mounts: 2, battlePets: 2, toys: 2})
  const {collections} = detail(live(start), 'collections')
  assert.deepEqual([collections.mounts, collections.battlePets, collections.toys], [2, 2, 2])
  assert.equal(collections.companionPets, undefined)
})

test('collection counts that cannot be read are reported as missing, never as 0', () => {
  for (const mode of ['absent', 'secret', 'error']) {
    const {start} = capture(mode)
    assert.equal(counts(start), undefined, mode)
    assert.ok(natives(start, 'collections.unavailable').length, mode)
    assert.ok(!start.some(row => row.kind === 'error' && row.data.kind === 'collections'), mode)
    assert.equal(detail(live(start), 'collections').collections.status, 'unknown', mode)
  }
})

test('a running cooldown and the global cooldown do not send meta or travel again', () => {
  const run = capture('timers')
  const meta = name => natives(run[name], 'meta').map(row => row.hearthCooldown)
  const travel = name => natives(run[name], 'travel').length
  assert.deepEqual(natives(run.start, 'meta').at(-1).hearthCooldown, {remainingSeconds: 0, ready: true})
  assert.deepEqual([meta('gcd'), travel('gcd')], [[], 0], 'the global cooldown is not a hearthstone cooldown')
  assert.deepEqual(meta('used'), [{remainingSeconds: 3600, ready: false}])
  assert.deepEqual([meta('countdown'), travel('countdown')], [[], 0], 'a countdown is not a change')
  assert.equal(natives(run.moved, 'meta').at(-1).bindLocation, 'Fixture Harbor')
  assert.equal(natives(run.moved, 'meta').at(-1).hearthCooldown.remainingSeconds, 3000)
  assert.deepEqual(meta('reset'), [{remainingSeconds: 0, ready: true}])
})

test('achievements are never read or sent, and an earned one still refreshes the Legacy challenges', () => {
  const run = capture('achievements')
  for (const records of Object.values(run)) {
    assert.ok(!records.some(row => /^achievements/.test(row.key ?? row.kind)))
    assert.ok(!records.some(row => row.kind === 'error'))
  }
  assert.equal(natives(run.earned, 'legacyChallenges').length, 1)
})

const keys = ['completedQuests', 'completedQuestsNew', 'questDetail', 'mountList', 'petList', 'toyList', 'appearances', 'flightMap', 'lockoutDetail', 'auctionBids']
const only = (records, key) => {
  const rows = supplements(records, key)
  assert.equal(rows.length, 1, key)
  return rows[0]
}

test('the journals and logs are read once after login, without touching a filter', () => {
  const {lists} = capture('lists')
  const {base, gaps} = only(lists, 'completedQuests')
  assert.ok(base > 1.7e9)
  assert.deepEqual(gaps, [3, 2, 895, 100])
  assert.deepEqual(only(lists, 'mountList'), {total: 2, rows: [[9001, 'Fixture Mount 10'], [9004, 'Fixture Mount 13']]})
  assert.deepEqual(only(lists, 'petList'), {total: 3, rows: [[39, 'Fixture Toad', 1], [40, 'Fixture Cat', 5, 2]]})
  assert.deepEqual(only(lists, 'toyList'), {total: 2, of: 3, listed: true, rows: [[5001, 'Fixture Toy 5001'], [5003, 'Fixture Toy 5003']]})
  assert.deepEqual(only(lists, 'appearances'), {rows: [[1, 'Head', 12, 100], [2, 'Shoulders', 0, 200]]})
  // The other faction's flight point is left out, as the world map does.
  assert.deepEqual(only(lists, 'flightMap'), {total: 2, rows: [[23, 'Fixture Harbor', 1], [80, 'Fixture Port', 0]]})
  const {rows, world} = only(lists, 'lockoutDetail')
  assert.deepEqual(rows, [['Fixture Hold', '40 Player', 40, 0, [['Fixture Boss 1', 1], ['Fixture Boss 2', 0]]], ['Fixture Crypt', '20 Player', 20, 1, [['Fixture Lich', 0]]]])
  assert.deepEqual(world.map(row => row.slice(0, 2)), [[77, 'Fixture Dragon']])
})

test('quest detail carries flags and loaded rewards, and says how many quests the log hid', () => {
  const {lists} = capture('lists')
  const {logged, read, collapsed, rows} = only(lists, 'questDetail')
  assert.deepEqual([logged, read, collapsed], [3, 2, 1])
  // id, frequency, tag ID, tag, group, tracked, shareable, XP, copper, rewards, choices
  assert.deepEqual(rows, [
    [194, null, null, null, null, false, false],
    [201, 1, 81, 'Dungeon', 3, true, true, 1250, 1500, [[118, 5, 'Fixture Potion']],
      [[2001, 1, 'Fixture Blade With A Long Name 1'], [2002, 1, 'Fixture Blade With A Long Name 2']]],
  ])
})

test('nothing is sent again without a change, or read in combat, and a turn-in sends only the new quests', () => {
  const run = capture('lists')
  for (const key of keys) {
    assert.deepEqual(supplements(run.again, key), [], key)
    if (key !== 'completedQuestsNew') assert.deepEqual(supplements(run.combat, key), [], key)
  }
  const {base} = only(run.lists, 'completedQuests')
  // The game names the quest itself, so a turn-in needs no read and goes out in combat too.
  assert.deepEqual(only(run.combat, 'completedQuestsNew'), {base, gaps: [9999]})
  assert.deepEqual(supplements(run.turnin, 'completedQuestsNew'), [])
  assert.equal(only(run.turnin, 'questDetail').rows[1][5], false)
  assert.deepEqual(only(run.more, 'completedQuestsNew'), {base, gaps: [201, 9798]})
  for (const records of [run.turnin, run.more]) assert.deepEqual(supplements(records, 'completedQuests'), [])
  // A daily that reset left the list, so the whole list replaces the old one.
  const full = only(run.reset, 'completedQuests')
  assert.ok(full.base > base)
  assert.deepEqual(full.gaps, [3, 2, 196, 799, 8999])
})

test('a journal the client does not offer, hides or fails to answer sends nothing', () => {
  for (const mode of ['absent', 'secret', 'error']) {
    const run = capture(mode)
    for (const [name, records] of Object.entries(run)) {
      if (!Array.isArray(records)) continue
      for (const key of keys) {
        // The Auctions tab still answers when only the Bids tab fails.
        if (key === 'auctionBids') { for (const row of supplements(records, key)) assert.deepEqual(row.bids, [], mode) }
        else assert.deepEqual(supplements(records, key), [], `${mode} ${name} ${key}`)
      }
      assert.doesNotMatch(JSON.stringify(records), /987654321/, mode)
    }
  }
})

test('an empty journal is only believed after a second read, and an unloaded wardrobe never', () => {
  const {lists} = capture('zero')
  assert.deepEqual(only(lists, 'mountList'), {total: 0, rows: []})
  assert.deepEqual(supplements(lists, 'appearances'), [])
})

test('a filtered toy box sends its counts and no list', () => {
  assert.deepEqual(only(capture('filtered').lists, 'toyList'), {total: 2, of: 3, rows: []})
})

test('a client without boss or world boss functions leaves both out', () => {
  const {rows, world} = only(capture('no-encounters').lists, 'lockoutDetail')
  assert.deepEqual([rows[0].length, world], [4, undefined])
})

test('large collections are read across frames and stay inside their records', () => {
  const run = capture('big')
  assert.ok(run.calls > 0 && run.calls <= 50, `${run.calls} pets in one frame`)
  const pets = only(run.lists, 'petList')
  assert.equal(pets.total, 600)
  assert.ok(pets.rows.length > 100 && pets.rows.length < 600)
  const size = key => run.lists.find(row => row.key === key).body.length
  assert.ok(size('petList') <= 12 * 1024)
  assert.equal(only(run.lists, 'completedQuests').gaps.length, 3000)
  assert.ok(size('completedQuests') <= 16 * 1024)
  assert.equal(only(run.lists, 'questDetail').rows.length, 40)
  assert.ok(size('questDetail') <= 14 * 1024)
})

test('bids are read only from the tabs the player opens, without saying who bid', () => {
  const run = capture('lists')
  assert.deepEqual(supplements(run.bids, 'auctionBids'), [], 'the auction house was closed')
  const {own, bids} = supplements(run.house, 'auctionBids').at(-1)
  assert.deepEqual(own.map(([house, , ...rest]) => [house, ...rest]), [['neutral', [[2589, 1, 900, 450]]]])
  // item, name, current bid, next bid, buyout, you lead, time band
  assert.deepEqual(bids.map(([house, , ...rest]) => [house, ...rest]), [['neutral', 1, [[2770, 'Item2770', 200, 210, 500, 1, 2], [2771, 'Item2771', 300, 310, 0, 0, 0]]]])
  assert.ok(supplements(run.house, 'auctionBids').length <= 2, 'an unchanged tab was sent again')
  assert.deepEqual(supplements(run.outbid, 'auctionBids').at(-1).bids[0][3][0], [2770, 'Item2770', 260, 210, 500, 0, 2])
  assert.doesNotMatch(JSON.stringify(run), /Private(Player|Bidder)|Player-1-|BattlePet-/)
})

test('a list that was only partly loaded at login is read again, and an unchanged one is not sent', () => {
  const run = capture('partial')
  const full = records => supplements(records, 'completedQuests')
  assert.equal(only(run.first, 'completedQuests').gaps.length, 700)
  assert.equal(only(run.loaded, 'completedQuests').gaps.length, 2500)
  for (const key of ['completedQuests', 'completedQuestsNew']) assert.deepEqual(supplements(run.unchanged, key), [], key)
  // A change without an event is found by the slow read.
  assert.deepEqual([full(run.slow), only(run.slow, 'completedQuestsNew').gaps], [[], [9998]])
  assert.deepEqual(full(run.shrunk), [], 'a list that shrank for a moment was believed')
})

test('a turn-in is sent at once, before the first read and right before a reload', () => {
  const run = capture('turnin')
  const added = records => supplements(records, 'completedQuestsNew').map(({gaps}) => gaps)
  assert.deepEqual(added(run.early), [], 'there is no list yet to add to')
  const first = only(run.full, 'completedQuests')
  assert.ok(first.gaps.reduce((sum, gap) => (sum.push((sum.at(-1) ?? 0) + gap), sum), []).includes(77))
  assert.deepEqual(only(run.reload, 'completedQuestsNew'), {base: first.base, gaps: [88]})
  // The next session adds to the last list it knows until it has read its own.
  assert.deepEqual(only(run.next, 'completedQuestsNew'), {base: first.base, gaps: [88, 11]})
  assert.equal(supplements(run.repeat, 'completedQuests').length, 1)
  assert.deepEqual([added(run.repeat), added(run.again)], [[[55], []], []])
})

test('a zero in the collection counts needs a second read, and a late journal corrects it', () => {
  const run = capture('late')
  assert.deepEqual([...natives(run.start, 'collections'), ...natives(run.zero, 'collections')], [])
  assert.deepEqual(natives(run.start, 'collections.unavailable'), [], 'the last known counts were withdrawn')
  assert.deepEqual(natives(run.late, 'collections'), [{mounts: 3, battlePets: 2, toys: 2}])
  assert.deepEqual(natives(capture('zero').lists, 'collections').at(-1), {mounts: 0, battlePets: 2, toys: 0})
})

test('one unreadable mount leaves the others in the list', () => {
  assert.deepEqual(only(capture('unreadable').lists, 'mountList'), {total: 2, unread: 1, rows: [[9001, 'Fixture Mount 10'], [9004, 'Fixture Mount 13']]})
})

test('bids that do not fit are trimmed and marked, never dropped', () => {
  const row = capture('big').house.filter(row => row.key === 'auctionBids').at(-1)
  const {own, bids} = row.value
  assert.ok(row.body.length <= 10 * 1024, `${row.body.length} bytes`)
  assert.ok(own[0][2].length > 20 && own[0][2].length < 100 && bids[0][3].length > 20 && bids[0][3].length < 100)
  assert.deepEqual([own[0][3], bids[0][2]], [0, 0])
})
