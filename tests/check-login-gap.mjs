// While its socket is open a helper uploads only when the player asks. What a login reported after its last upload must
// survive a /reload or a new login of the same character, and never reach another character with the same first name.
// The uploads come from the working helper, or from the last release that reports no logins.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {A1, B, B1, T0, X, account, capture, carrier, fight, items, section} from './namesake-fixture.mjs'

const tokens = {A: A1, B: B1}
const helper = (runs, tag = 'current') => JSON.parse(execFileSync('python3', ['tests/login_gap.py', tag],
  {input: JSON.stringify(runs.map(run => run.steps)), encoding: 'utf8', maxBuffer: 1 << 28}))
const text = value => JSON.stringify(value) ?? ''

// One play session: what the addon writes to the log, in order.
function play() {
  const steps = [], now = {}
  let seq = 0
  const log = (kind, at, body, computer) => steps.push(['log', computer, now[computer].session, ++seq, kind, at, body])
  const run = {
    steps,
    // siblings: what the addon on this computer knows. Both characters have played before.
    login(who, since, {computer = 0, siblings = [tokens[who === 'A' ? 'B' : 'A']], level = 30, token = true} = {}) {
      now[computer] = {who, session: ((since % 2 ** 20) * 1000 + 7).toString(16)}
      log('hello', since, {version: '9.9.9'}, computer)
      run.player(since + 1, {since, siblings, level, token, computer})
      log('equip', since + 3, {items: items(who)}, computer)
      return run
    },
    player(at, {since, siblings = [], level = 30, token = true, computer = 0}) {
      const {who} = now[computer]
      log('player', at, {name: 'Oak', realm: who === 'A' ? 'Willow' : 'Birch', class: 'MAGE', level, race: 'Gnome', money: 100}, computer)
      if (token) log('recipes', at, carrier('owner', {token: tokens[who], since, siblings})[1], computer)
      return run
    },
    bank(at, item, computer = 0) { log('bank', at, {items: [[item, 1]]}, computer); return run },
    mail(at, item, computer = 0) { log('mail', at, {mails: [{kind: 'player', items: [[item, 1]], days: 20}]}, computer); return run },
    prices(at, item, computer = 0) { log('prices', at, {source: 'Auctionator', market: 'faction', prices: [{id: item, min: 5, ageDays: 0}]}, computer); return run },
    gearListings(at, seen, computer = 0) {
      log('recipes', at, carrier('gearListings', {v: 1, at, level: 30, seen, beaten: 0, more: 0, unread: 0, stats: '', texts: [], rows: '', names: '', own: '', ownNames: ''})[1], computer)
      return run
    },
    recipes(at, spell, computer = 0) { log('recipes', at, {profession: 'Alchemy', rank: 1, max: 75, recipes: [{id: spell, name: 'Fixture'}]}, computer); return run },
    death(at, computer = 0) { log('death', at, {at}, computer); return run },
    upload(at, computer = 0) { steps.push(['upload', computer, at]); return run },
    event(kind, computer = 0) { steps.push([kind, computer]); return run },
  }
  return run
}
const values = row => ({bank: row?.live?.sections.bank?.data.items[0][0], mail: row?.live?.sections.mail?.data.mails[0].items[0][0],
  prices: row?.live?.sections.prices?.data.prices[0].id, gear: row?.live?.sections.gearListings?.data.seen,
  recipe: row?.live?.recipes?.Alchemy?.data.recipes[0].id})
async function file(docs, f = account()) {
  for (const doc of docs) {
    const result = await f.live(doc, Math.ceil(doc.updatedAt))
    assert.ok(result.checkpoint, text(result))
  }
  return f.read(Math.ceil(docs.at(-1).updatedAt) + 1)
}

// A uploads at 100. The rest of its login is never uploaded.
const gap = () => play().login('A', T0).bank(T0 + 50, 9001).prices(T0 + 50, 9002).gearListings(T0 + 50, 9003).recipes(T0 + 50, 9004).upload(T0 + 100)
  .bank(T0 + 200, 9011).prices(T0 + 200, 9012).gearListings(T0 + 210, 9013).recipes(T0 + 210, 9014)
const all = {bank: 9011, mail: undefined, prices: 9012, gear: 9013, recipe: 9014}
const old = {bank: 9001, mail: undefined, prices: 9002, gear: 9003, recipe: 9004}

test('what a login reported after its last upload survives a /reload', async () => {
  const run = gap().login('A', T0 + 500).upload(T0 + 520)
  const {current, rows} = await file(helper([run])[0])
  assert.equal(current, X)
  assert.deepEqual(values(rows[X]), all)
  assert.equal(rows[X].live.sections.gearListings.eventTime, T0 + 210, 'with its own date')
  assert.doesNotMatch(text(rows), /"logins"|"token"/, 'the evidence is not stored with the character')
})

test('the same through a helper restart, a new game client, and a login without any upload', async () => {
  const runs = [gap().event('restart').login('A', T0 + 500).event('restart').upload(T0 + 520),
    gap().event('client').login('A', T0 + 500).upload(T0 + 520),
    play().login('A', T0 - 200).upload(T0 - 190).login('A', T0).bank(T0 + 200, 9011).prices(T0 + 200, 9012).gearListings(T0 + 210, 9013)
      .recipes(T0 + 210, 9014).login('A', T0 + 500).upload(T0 + 520)]
  for (const docs of helper(runs)) assert.deepEqual(values((await file(docs)).rows[X]), all)
})

test('a namesake in between keeps its own values, and the first character gets only its own back', async () => {
  // B is never uploaded. The helper holds the newest value of each kind, some written by B.
  const between = gap().login('B', T0 + 300).bank(T0 + 320, 8011).mail(T0 + 320, 8015).recipes(T0 + 320, 8014)
  const back = between.login('A', T0 + 500).upload(T0 + 520)
  // Then B plays again and is uploaded for the first time.
  const then = back.mail(T0 + 530, 9025).login('B', T0 + 700).prices(T0 + 710, 8012).upload(T0 + 720)
  const docs = helper([then])[0], f = account()
  let {current, rows} = await file(docs.slice(0, 1).concat(docs.slice(1, 2)), f)
  assert.equal(current, X)
  assert.deepEqual(values(rows[X]), {...all, bank: 9001, recipe: 9004}, 'what B overwrote stays at the last upload')
  ;({current, rows} = await file(docs.slice(2), f))
  assert.equal(current, B)
  assert.deepEqual(values(rows[B]), {bank: 8011, mail: undefined, prices: 8012, gear: undefined, recipe: 8014})
  assert.doesNotMatch(text(rows[B]), /(?<!\d)90\d\d(?!\d)/)
  assert.doesNotMatch(text(rows[X]), /(?<!\d)80\d\d(?!\d)/)
})

test('a login that the helper cannot place proves nothing', async () => {
  const runs = {
    // B's login line was lost or came from an addon that sends no token.
    'a namesake without a token': gap().login('B', T0 + 300, {token: false}).bank(T0 + 320, 8011).prices(T0 + 320, 8012).login('A', T0 + 500).upload(T0 + 520),
    // The checkpoint is gone. The state file still holds opened storage, with no record of who wrote it.
    'a helper that forgot': play().login('A', T0).bank(T0 + 50, 9001).upload(T0 + 100).login('B', T0 + 300).bank(T0 + 320, 8011).upload(T0 + 330)
      .event('forget').login('A', T0 + 500).upload(T0 + 520),
    // Two game clients write one log, so B's records lie inside A's login.
    'two clients': (() => {
      const run = gap().login('B', T0 + 300).bank(T0 + 320, 8011), b = run.steps.at(-1)[2], a = run.steps[0][2]
      run.steps.push(['log', 0, a, 900, 'prices', T0 + 330, {source: 'Auctionator', market: 'faction', prices: [{id: 9032, min: 5, ageDays: 0}]}],
        ['log', 0, b, 901, 'prices', T0 + 340, {source: 'Auctionator', market: 'faction', prices: [{id: 8012, min: 5, ageDays: 0}]}])
      return run.login('A', T0 + 500).upload(T0 + 520)
    })(),
    // The clock went back between the logins, so B's times repeat A's.
    'a clock that went back': gap().login('B', T0 + 150).bank(T0 + 205, 8011).prices(T0 + 205, 8012).login('A', T0 + 500).upload(T0 + 520),
  }
  for (const [i, docs] of helper(Object.values(runs)).entries()) {
    const {rows} = await file(docs), why = Object.keys(runs)[i]
    assert.doesNotMatch(text(rows[X]), /(?<!\d)80\d\d(?!\d)/, why)
    assert.equal(values(rows[X]).bank, 9001, why)
  }
})

test('on two computers a login ends where the other character is known to begin', async () => {
  // The other computer's B was uploaded at 250, while this helper says that A went on until 400.
  const run = gap().prices(T0 + 400, 9022).login('B', T0 + 250, {computer: 1}).bank(T0 + 260, 8011, 1).upload(T0 + 270, 1)
    .login('A', T0 + 500).upload(T0 + 520)
  const docs = helper([run])[0], f = account(), {rows} = await file(docs, f)
  assert.deepEqual(values(rows[X]), {...all, prices: 9002}, 'only what came before B is certain')
  assert.equal(values(rows[B]).bank, 8011)
  const [{records}] = await f.run({meta: 'names:' + X, at: T0 + 530})
  const [a, b] = records.map(record => record.logins)
  assert.ok(a.every(([start, end]) => b.every(([from, to]) => end < from || start > to)), text(records))
  // A replay proves the same again and moves nothing.
  const before = await f.read(T0 + 531)
  await f.live(docs[0], T0 + 532)
  await f.live({...docs[2], updatedAt: T0 + 533}, T0 + 533)
  assert.deepEqual(values((await f.read(T0 + 534)).rows[X]), values(before.rows[X]))
  assert.deepEqual(values((await f.read(T0 + 534)).rows[B]), values(before.rows[B]))
})

test('on two computers a login that begins inside one of the other character proves nothing', async () => {
  const run = play().login('B', T0, {computer: 1}).bank(T0 + 10, 8001, 1).prices(T0 + 290, 8002, 1).upload(T0 + 300, 1)
    .login('A', T0 + 100).bank(T0 + 200, 9011).login('A', T0 + 500).upload(T0 + 520)
  const {current, rows} = await file(helper([run])[0])
  assert.deepEqual([current, values(rows[B]).bank, values(rows[X]).bank], [B, undefined, 8001], 'B came first and has the original ID')
})

test('this helper’s own view of a namesake outranks a login on another computer', async () => {
  // A played on the other computer all the time. Here B wrote the bank, and is not known to Cloud yet.
  const run = play().login('A', T0, {computer: 1}).bank(T0 + 10, 9001, 1).prices(T0 + 390, 9002, 1).upload(T0 + 400, 1)
    .login('B', T0 + 100).bank(T0 + 200, 8011).login('A', T0 + 500).upload(T0 + 520)
  const {rows} = await file(helper([run])[0])
  assert.equal(values(rows[X]).bank, 9001)
  assert.doesNotMatch(text(rows[X]), /(?<!\d)80\d\d(?!\d)/)
})

test('scans and fights sent on their own in that time are filed too', async () => {
  const run = gap().login('A', T0 + 500).upload(T0 + 520), [first, second] = helper([run])[0], f = account()
  await file([first], f)
  const scan = {version: 1, generation: (T0 + 205) * 1000, priceHistory: {}, scans: {[X]: {ahScan: section(T0 + 205, {at: T0 + 205, market: 'faction', items: [[9050, 100, 5, 5, 100]]})}}}
  assert.ok(!(await f.market(scan, T0 + 205)).rejected)
  assert.ok(!(await f.combat({version: 1, currentCharacter: X, characters: {[X]: {sections: {}}}, combat: {id: X, encounters: [fight('gapA', T0 + 207)]}}, T0 + 208)).rejected)
  const {rows, history} = await file([second], f)
  assert.match(text(rows[X].market), /9050/)
  assert.ok(history[X].includes('gapA'), text(history))
})

test('0.4.84 still uploads to this server, and a login that it cannot prove is left out as before', async () => {
  const runs = [gap().login('A', T0 + 500).upload(T0 + 520), gap().login('B', T0 + 300).bank(T0 + 320, 8011).login('A', T0 + 500).upload(T0 + 520)]
  for (const docs of helper(runs, 'v0.4.84')) {
    assert.ok(docs.every(doc => !text(doc).includes('"logins"')))
    assert.deepEqual(values((await file(docs)).rows[X]), old)
  }
})

test('malformed evidence never refuses an upload, and an older server ignores it', async () => {
  const row = capture({since: T0, at: T0 + 60, equip: items('A'), owner: {token: A1, siblings: [B1]}})
  const next = capture({since: T0 + 500, at: T0 + 520, equip: items('A'), owner: {token: A1, siblings: [B1]}, sections: {bank: section(T0 + 200, {items: [[9001, 1]]})}})
  for (const logins of ['x', {}, [null], [[A1, T0]], [['Oak', T0, T0 + 210]], [[A1, T0 + 210, T0]], [[A1, 'x', null]], Array(5000).fill([B1, 1, 2])]) {
    const doc = structuredClone(next)
    doc.characters[X].logins = logins
    assert.equal(values((await file([row, doc])).rows[X]).bank, undefined, text(logins).slice(0, 80))
  }
  const sent = []
  for (const logins of [undefined, [[A1, T0, T0 + 210]]]) {
    const f = account({old: true}), doc = structuredClone(next)
    if (logins) doc.characters[X].logins = logins
    sent.push(await file([row, doc], f))
  }
  assert.deepEqual(sent[1], sent[0])
})

test('random play on one computer: nothing crosses, and nothing the helper still holds is lost', async () => {
  const runs = [], wanted = []
  for (let seed = 1; seed <= Number(process.env.LOGIN_GAP_SEEDS ?? 60); seed++) {
    let x = seed
    const random = n => {
      x = (x + 0x6d2b79f5) | 0
      const mixed = Math.imul(x ^ (x >>> 15), x | 1)
      return ((mixed ^ (mixed >>> 14)) >>> 0) % n
    }
    const run = play(), held = {}, expect = []
    let t = T0, who = 'A', item = 0, logins = 1
    run.login(who, t)
    for (let step = 0; step < 40; step++) {
      t += 5 + random(60)
      const kind = random(10)
      if (kind < 3) {
        who = 'AAB'[random(3)]
        run.login(who, t)
        logins++
        t += 4
      } else if (kind < 7) {
        const part = ['bank', 'mail', 'prices', 'recipes'][random(4)], value = (who === 'A' ? 9000 : 8000) + item++
        run[part](t, value)
        held[part === 'recipes' ? 'recipe' : part] = [who, value, logins]
      } else if (kind === 7) run.death(t)
      else if (kind === 8) run.event(['restart', 'client'][random(2)])
      if (kind > 7) {
        // A restart keeps the login going. A new client begins with one.
        if (run.steps.at(-1)[0] === 'client') {
          run.login(who, t += 10)
          logins++
        }
        run.upload(t += 5)
        // The helper reports the last logins only. An older value stays out, which is safe.
        expect.push([who, Object.fromEntries(Object.entries(held).filter(([, [,, login]]) => logins - login < 12))])
      }
    }
    runs.push(run)
    wanted.push(expect)
  }
  let kept = 0
  for (const [i, docs] of helper(runs).entries()) {
    const f = account({cold: i % 2 === 0})
    for (const [n, doc] of docs.entries()) {
      const [who, held] = wanted[i][n], why = `seed ${i + 1}, upload ${n + 1}`
      const {current, rows, history} = await file([doc], f)
      const other = Object.keys(rows).find(id => id !== current)
      // Whoever is uploaded first has the original ID.
      const first = wanted[i][0][0]
      assert.equal(current, who === first ? X : B, why)
      for (const [id, mine] of [[current, who], [other, who === 'A' ? 'B' : 'A']]) {
        assert.doesNotMatch(text(Object.values(values(rows[id]))), mine === 'A' ? /(?<!\d)8\d{3}(?!\d)/ : /(?<!\d)9\d{3}(?!\d)/, why)
      }
      for (const [part, [writer, value]] of Object.entries(held)) if (writer === who) {
        assert.equal(values(rows[current])[part], value, why + ' ' + part)
        kept++
      }
      assert.ok(history)
    }
  }
  assert.ok(kept > 300, 'the sequences must exercise it: ' + kept)
})
