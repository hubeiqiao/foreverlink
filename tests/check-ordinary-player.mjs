// An account without a namesake must behave exactly as it did in the last release. That release is the reference:
// the same uploads go to its storage code and to the current one.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {A1, B, B1, T0, X, account, bank, capture, death, fight, items, mail, recipe, save, section} from './namesake-fixture.mjs'

const refused = result => result === 'invalid' || result === false || !!result?.rejected || !!result?.retry
const other = 'aaaaaaaa-cccccccc'
const hex = random => Array.from({length: 24}, () => random(16).toString(16)).join('')

// The whole sequence is fixed before either version sees it.
function sequence(seed) {
  let x = seed
  const random = n => {
    x = (x + 0x6d2b79f5) | 0
    const mixed = Math.imul(x ^ (x >>> 15), x | 1)
    return ((mixed ^ (mixed >>> 14)) >>> 0) % n
  }
  const ops = [], sent = []
  let now = T0 - 9 * 86400, level = 1 + random(50), xp = 100, name = 0, installs = 0
  const race = 'Gnome', worn = new Map()
  const swap = count => {
    for (let i = 0; i < count; i++) {
      const slot = 1 + random(17)
      if (random(5)) worn.set(slot, 1000 + random(900))
      else worn.delete(slot)
    }
  }
  swap(random(3) ? 14 : 3)
  const equipment = () => [...worn].sort(([a], [b]) => a - b)
  const install = () => ({id: ++installs, addon: random(4) !== 0, token: hex(random), open: random(4) === 0,
    offset: random(4) ? 0 : random(7200) - 3600, storage: {}, outbox: []})
  let pc = install(), pcs = [pc]
  const clock = () => now + pc.offset
  // The player record is written at login, at every loading screen, and when it changes.
  const record = () => { pc.player = {at: clock(), level, xp} }
  const login = () => {
    now += 5
    pc.since = clock()
    pc.hello = pc.since
    pc.equip = [clock() + 2, equipment()]
    record()
    now += 3
  }
  const add = (path, doc) => {
    ops.push({path, doc, at: now})
    sent.push({path, doc})
  }
  login()
  for (let step = 0; step < 45; step++) {
    now += 1 + random(random(6) ? 90 : 4000)
    const kind = random(26)
    if (kind === 0) { // days with the helper closed: play goes on, nothing is sent
      now += random(3) * 86400 / 2 + random(9000)
      if (now > T0 + 3 * 3600) now = T0 + 3 * 3600
      const gained = Math.min(60, level + random(4))
      xp = gained > level ? random(500) : xp + random(500)
      level = gained
      swap(random(16))
      login()
    } else if (kind === 1) {
      swap(1 + random(17))
      pc.equip = [clock(), equipment()]
    } else if (kind === 2) {
      if (level < 60) level++
      xp = random(300)
      record()
    } else if (kind === 3) {
      xp += random(400)
      record()
    } else if (kind === 4) login()
    else if (kind === 5) { // a loading screen: player and token first, then hello. Rarely the player read fails.
      if (random(6)) record()
      pc.hello = clock()
    } else if (kind === 6) { // reinstall
      const fresh = install()
      Object.assign(pc, {token: fresh.token, open: fresh.open, addon: fresh.addon})
      login()
    } else if (kind === 7) { // another computer, each with its own clock and addon version
      if (pcs.length < 3 && random(2)) pcs.push(install())
      pc = pcs[random(pcs.length)]
      login()
    } else if (kind === 8) {
      pc.addon = !pc.addon
      login()
    } else if (kind === 9) pc.offset += random(2) ? random(7200) - 3600 : -pc.offset
    else if (kind === 10) ops.push({restart: true, ask: 'live_status', at: now})
    else if (kind === 11 && sent.length) {
      const old = sent[random(sent.length)]
      ops.push({...old, at: now})
    } else if (kind === 12) {
      const data = {market: 'faction', at: clock(), items: [[3000 + random(99), 100, 5, 5, 100]]}
      add('/live/market', {version: 1, generation: clock() * 1000, scans: {[X]: {ahScan: section(clock(), data)}},
        priceHistory: {[X]: {faction: {3001: [[Math.floor(now / 86400), 1, 1, 1]]}}}})
    } else if (kind === 13) {
      add('/live/combat', {version: 1, currentCharacter: X, characters: {[X]: {sections: {}}},
        combat: {id: X, encounters: [fight('c' + name++, clock())]}})
    } else if (kind < 17) { // a save after logout or /reload, possibly after play that was never sent
      const at = clock()
      add('/snapshot', save({at, player: pc.player.at, level: pc.player.level, extra: {
        ...(random(4) ? {readiness: {equip: {eventTime: pc.equip[0], data: {items: equipment()}}}} : {}),
        ...(random(8) ? {} : {levelAt: undefined}), bags: {0: [{slot: 1, id: 4000 + random(99), count: 1}]}, questieCompleted: [step]}}))
    } else if (kind === 17 && seed % 3 === 0) { // a second character with another first name
      const at = clock()
      add('/snapshot', {...save({at, player: at}), characters: [{id: other, name: 'Elm', job: 'DRUID', level: 20, copper: 1}]})
      now += 60
      login()
    } else {
      if (random(2)) pc.storage[['bank', 'mail'][random(2)]] = [clock(), 5000 + random(900)]
      pc.outbox.push(random(2) ? death('d' + name++, clock()) : fight('f' + name++, clock()))
      const owner = pc.addon && random(10) ? {token: pc.token, ...(pc.open ? {open: true} : {})} : undefined
      const doc = capture({since: pc.since, at: ++now + pc.offset, player: pc.player.at, hello: pc.hello, race,
        level: pc.player.level, xp: pc.player.level < 60 ? pc.player.xp + 1 : undefined, addon: pc.addon ? '9.9.9' : '0.4.57', owner,
        sections: {...(random(7) ? {equip: section(...[pc.equip[0], {items: pc.equip[1]}])} : {}),
          ...(pc.storage.bank ? {bank: bank(...pc.storage.bank)} : {}), ...(pc.storage.mail ? {mail: mail(...pc.storage.mail)} : {})},
        recipes: {Alchemy: recipe(pc.since + 1, 'Alchemy', 6000 + level)},
        farm: pc.outbox.filter(row => row.kind), combat: pc.outbox.filter(row => !row.kind)})
      const row = doc.characters[X], cut = random(20)
      if (owner && cut === 0) { // the log was read between the player line and the token line
        const key = Object.keys(row.recipes).find(key => key.startsWith('!FLK2:owner'))
        row.recipes[key].eventTime -= 30
      } else if (cut === 1) delete row.sections.player
      else if (cut === 2) doc.characters = {}
      else if (cut === 3) doc.currentCharacter = null
      add('/live', doc)
      if (random(3)) pc.outbox = []
    }
  }
  ops.push({ask: 'live_status', at: ++now}, {ask: 'summary', at: now}, {at: now, restart: true})
  return ops
}

// The last release called a record current until the upload. Now it is current until the game last proved it, and
// without that proof it says when it was read. The times and values themselves must still match.
const proof = /(^|: )(level, XP and zone )?(unchanged since|last read at) \S+Z/
const unconfirmed = entry => {
  // The overview now also gives each character's level and rested experience (withProgress).
  if (entry?.progressAsOf) {
    const {level, levelPercent, restedXp, restedPercent, progressAsOf, ...rest} = entry
    return rest
  }
  if (typeof entry === 'string') return entry.replace(/ \w+: (level, XP and zone )?unchanged since \S+ confirmed current at \S+Z\./g, '')
    .replace(/ Not confirmed since their last read: .*? reads them again\./, '')
  if (entry?.uploadedAt && entry.confirmedAt) return {...entry, confirmedAt: undefined}
  if (!proof.test(entry?.explain)) return entry
  const {state, lastChangedAt, confirmedAt, explain, ...rest} = entry
  return rest
}
const clean = value => JSON.parse(JSON.stringify(value, (key, entry) =>
  // Advice to the assistant may be reworded between releases. The observations may not change.
  key.startsWith('!FLK2:owner') || ['why', 'addonHint', 'guide', 'how', 'playerSteps', 'refreshPrice', 'say', 'knownCharactersNote'].includes(key) ||
    (key === 'explain' && /The companion has never reported live data\./.test(entry)) ||
    (key === 'message' && /^(Waiting for your first save|Your AI is connected)\./.test(entry)) ? undefined : unconfirmed(entry)))
// The last release let a proven login of another character wait three minutes for a save. Now it switches at once. Where
// that happened, the reference gets the same upload after its wait, so everything that follows is still compared.
// It also asked for a scan again while a switch was under way. Now the scan is held, so the reference gets it with the
// capture that completes the switch.
async function released(reference, ops, mine) {
  const results = []
  let scan
  for (const [i, op] of ops.entries()) {
    let [result] = await reference.run(op)
    if (op.path === '/live/market' && mine[i]?.held && result?.retry) {
      held++
      scan = op
      result = mine[i]
    }
    if (op.path === '/live' && result?.rejected === 'different_character' && mine[i]?.rejected !== 'different_character') {
      const [id] = Object.keys(op.doc.characters)
      assert.ok(Object.keys(op.doc.characters[id].recipes).some(key => key.startsWith('!FLK2:owner')), 'only a proven login switches early')
      earlier++
      await reference.run({age: 3 * 60_000, at: op.at})
      ;[result] = await reference.run(op)
    }
    if (scan && op.path === '/live' && !refused(result) && op.doc.characters[Object.keys(scan.doc.scans)[0]]) {
      await reference.run({...scan, at: op.at})
      scan = undefined
    }
    results.push(result)
  }
  return results
}
let earlier = 0, held = 0

test('random play of one character is stored, answered and accepted exactly as in the last release', async () => {
  let accepted = 0, rejected = 0, conflicts = 0
  const seeds = Number(process.env.ORDINARY_SEEDS ?? 100), first = Number(process.env.ORDINARY_FIRST ?? 1)
  for (let seed = first; seed < first + seeds; seed++) {
    const ops = sequence(seed), current = account({cold: seed % 5 === 0}), reference = account({cold: seed % 5 === 0, old: true})
    const mine = await current.run(...ops)
    const theirs = await released(reference, ops, mine)
    if (process.env.ORDINARY_TRACE) {
      for (const [i, {path, at, doc}] of ops.entries()) {
        const row = doc?.characters?.[X] ?? doc?.characters?.[0], data = row?.sections?.player
        console.log(i, path, at - T0, 'made', doc?.updatedAt - T0 || (doc?.generation / 1000 - T0), 'player', data?.eventTime - T0 || row?.levelAt,
          data?.data?.level ?? row?.level, data?.data?.xp, JSON.stringify(path ? [theirs[i], mine[i]] : ''))
      }
    }
    for (const [i, op] of ops.entries()) {
      const why = 'seed ' + seed + ' op ' + i + ' ' + (op.path ?? op.ask ?? 'read')
      if (op.path) {
        if (!refused(theirs[i])) assert.ok(!refused(mine[i]), why + ' refused: ' + JSON.stringify(mine[i]))
        // What keeps a switch waiting is only counted. The refusal itself must be the same.
        const {why: cause, ...answer} = mine[i]?.rejected === 'different_character' ? mine[i] : {}
        assert.deepEqual(mine[i]?.rejected === 'different_character' ? answer : mine[i], theirs[i], why)
        refused(mine[i]) ? rejected++ : accepted++
      } else {
        assert.deepEqual(clean(mine[i]), clean(theirs[i]), why)
        if (/identityConflict/.test(JSON.stringify(theirs[i]))) conflicts++
        else assert.doesNotMatch(JSON.stringify(mine[i]), /identityConflict/, why)
      }
      assert.doesNotMatch(JSON.stringify(mine[i]) ?? '', /bbbbbbbb-n\d/, why)
    }
  }
  console.log({seeds, accepted, rejected, conflicts, earlier, held})
  assert.ok(accepted > seeds * 5 && rejected > 0 && (first > 1 || seeds < 100 || earlier > 0))
})
