// Two characters whose names differ only by surname reach Cloud under one helper ID.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {reportUploadFailure} from '../server/mcp-core.mjs'
import {A1, A2, B, B1, T0, X, account, bank, capture, carrier, cooldown, craftKey, death, fight, items, mail, recipe, save, section, vault} from './namesake-fixture.mjs'

// Everything A observed. The numbers are unique to A, so any of them under B is a leak.
const storesA = t => ({bank: bank(t, 9001), mail: mail(t, 9002), guildbank: vault(t, 9003, 'Guild Willow'),
  auctions: section(t, {houses: {faction: {at: t, items: [{item: 9004, count: 1, buyout: 5}]}}}),
  auctionResults: section(t, {items: [{item: 9005, at: t, status: 'sold', quantity: 1}]}),
  skills: section(t, {skills: [{name: 'Alchemy', rank: 100, max: 150, kind: 'profession', skillLine: 171}]})})
const loginA = (t, more = {}) => capture({since: t, at: t + 60, equip: items('A'), owner: {token: A1}, sections: storesA(t + 20),
  recipes: {Alchemy: recipe(t + 20, 'Alchemy', 9006), [craftKey]: cooldown(t + 20, A1, 9007)},
  events: [{key: 'aa:1', kind: 'loot', eventTime: t + 30, observedAt: t + 30, source: 'general.log', data: {id: 9008, count: 1}}],
  farm: [death('farmA' + t, t + 30)], combat: [fight('fightA' + t, t + 40)], ...more})
// The helper keeps A's opened storage and its unacknowledged events in B's first captures.
const loginB = (t, stale, more = {}) => capture({since: t, at: t + 60, level: 30, equip: items('B'), owner: {token: B1, siblings: [A1]},
  sections: {...storesA(stale), skills: section(t + 3, {skills: [{name: 'Tailoring', rank: 50, max: 75, kind: 'profession', skillLine: 197}]})},
  recipes: {Alchemy: recipe(stale, 'Alchemy', 9006), Tailoring: recipe(t + 20, 'Tailoring', 8006), [craftKey]: cooldown(stale, A1, 9007)},
  farm: [death('farmA' + stale, stale + 10), death('farmB' + t, t + 30)], combat: [fight('fightA' + stale, stale + 20), fight('fightB' + t, t + 40)], ...more})
// Whole numbers only: a timestamp such as 1798069003 also contains "9003".
const leaksA = /(?<!\d)900\d(?!\d)|Guild Willow|"100\d\b|Alchemy/
const text = value => JSON.stringify(value) ?? ''
const reason = result => result?.rejected

for (const cold of [false, true]) {
  const label = cold ? ', restarting between uploads' : ''
  test('two characters of the same class and level keep separate records' + label, async () => {
    const f = account({cold})
    assert.ok((await f.live(loginA(T0))).checkpoint)
    for (const level of [30, 45]) {
      const t = T0 + 300 + level
      const result = await f.live(loginB(t, T0 + 20, {level}))
      assert.ok(result.checkpoint, 'B is stored, not refused')
      const {current, rows, history} = await f.read(t + 61)
      assert.equal(current, B)
      assert.equal(rows[X].live.sections.equip.data.items[0][1], 1000, 'A was overwritten')
      assert.equal(rows[X].live.sections.player.data.level, 30)
      assert.equal(rows[X].live.sections.bank.data.items[0][0], 9001)
      assert.doesNotMatch(text(rows[B]), leaksA)
      assert.equal(rows[B].live.sections.player.data.level, level)
      assert.equal(rows[B].live.recipes.Tailoring.data.recipes[0].id, 8006)
      assert.ok(history[B].every(key => /B/.test(key)), text(history))
      assert.ok(history[X].every(key => /A/.test(key)), text(history))
      assert.ok(history[B].includes('fightB' + t) && history[B].includes('farmB' + t))
    }
  })

  test('quick switching A-B-A-B restores each record and never crosses storage' + label, async () => {
    const f = account({cold})
    await f.live(loginA(T0))
    await f.live(loginB(T0 + 100, T0 + 20, {sections: {bank: bank(T0 + 130, 8001), mail: mail(T0 + 20, 9002)}}))
    // A returns within the minute. The state file now holds B's bank.
    const back = capture({since: T0 + 170, at: T0 + 175, level: 31, equip: items('A'), owner: {token: A1, siblings: [B1]},
      sections: {bank: bank(T0 + 130, 8001)}, farm: [death('farmB2', T0 + 150), death('farmA2', T0 + 172)]})
    assert.ok((await f.live(back)).checkpoint)
    let {current, rows, history} = await f.read(T0 + 176)
    assert.equal(current, X)
    assert.equal(rows[X].live.sections.bank.data.items[0][0], 9001, 'A keeps its own dated bank')
    assert.equal(rows[X].live.recipes.Alchemy.data.recipes[0].id, 9006)
    assert.equal(rows[X].live.sections.craftCooldowns.data.installationId, A1)
    assert.equal(rows[X].live.sections.player.data.level, 31)
    assert.ok(history[X].includes('farmA2') && !history[X].includes('farmB2'))
    assert.ok((await f.live(capture({since: T0 + 200, at: T0 + 205, equip: items('B'), owner: {token: B1, siblings: [A1]},
      sections: {bank: bank(T0 + 20, 9001)}}))).checkpoint)
    ;({current, rows} = await f.read(T0 + 206))
    assert.equal(current, B)
    assert.equal(rows[B].live.sections.bank.data.items[0][0], 8001)
    assert.equal(rows[B].live.recipes.Tailoring.data.recipes[0].id, 8006)
    assert.doesNotMatch(text(rows[B]), leaksA)
    assert.equal(rows[X].live.sections.bank.data.items[0][0], 9001)
  })
}

test('late and replayed captures of the other character are refused and change nothing', async () => {
  const f = account()
  const first = loginA(T0)
  await f.live(first)
  await f.live(loginB(T0 + 300, T0 + 20))
  const before = await f.read(T0 + 361)
  const late = loginA(T0, {at: T0 + 290, sections: {bank: bank(T0 + 280, 9999)}})
  for (const doc of [first, late, {...late, updatedAt: T0 + 400}]) assert.ok(reason(await f.live(doc, T0 + 401)), 'late capture accepted')
  assert.deepEqual(await f.read(T0 + 402), before)
  // B carries on normally, so nothing is stuck.
  assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 420, equip: items('B'), owner: {token: B1, siblings: [A1]}}))).checkpoint)
})

test('a capture without the token is refused once two characters are known, then recovers', async () => {
  const f = account()
  await f.live(loginA(T0))
  await f.live(loginB(T0 + 300, T0 + 20))
  const before = await f.read(T0 + 361)
  const plain = capture({since: T0 + 400, at: T0 + 460, equip: items('A')})
  assert.equal(reason(await f.live(plain)), 'identity_conflict')
  // The new login line of A beside B's last player record proves neither.
  assert.equal(reason(await f.live(capture({since: T0 + 300, at: T0 + 470, hello: T0 + 465, equip: items('B'), owner: {token: B1, siblings: [A1]}}))), 'identity_conflict')
  // So does a token left over from an earlier player record.
  const stale = loginB(T0 + 300, T0 + 20)
  stale.updatedAt = T0 + 480
  stale.characters[X].sections.player = section(T0 + 475, {name: 'Oak', class: 'MAGE', level: 30})
  assert.equal(reason(await f.live(stale)), 'identity_conflict')
  assert.equal(reason(await f.live({...plain, updatedAt: T0 + 481, currentCharacter: null, characters: {}})), 'identity_conflict', 'an anonymous heartbeat has no owner')
  assert.deepEqual(await f.read(T0 + 490), before)
  assert.ok((await f.live(capture({since: T0 + 500, at: T0 + 520, equip: items('A'), owner: {token: A1, siblings: [B1]}}))).checkpoint)
  assert.equal((await f.read(T0 + 521)).current, X)
})

test('saves are filed only by a proven time, and undated saved data never crosses', async () => {
  const f = account()
  const quests = {questieCompleted: [77], bags: {0: [{slot: 1, id: 7001, count: 1}]}, bank: {6: [{slot: 1, id: 7002, count: 1}]},
    equipment: [{slot: 1, id: 1000}]}
  assert.ok((await f.live(loginA(T0))).checkpoint)
  assert.equal(await f.save(save({at: T0 + 50, player: T0, extra: quests}), T0 + 61), true, 'a lone character saves as before')
  assert.deepEqual((await f.read(T0 + 62)).rows[X].save.characters[0].questieCompleted, [77])
  await f.live(loginB(T0 + 300, T0 + 20))
  // Not proven: a time outside every known login, and one with no time at all.
  assert.ok(reason(await f.save(save({at: T0 + 361, player: T0 + 200}), T0 + 362)))
  assert.ok(reason(await f.save(save({at: T0 + 362, player: T0 + 330, extra: {levelAt: undefined}}), T0 + 363)))
  // A's logout save arrives after B took over. It is A's, and must not switch back.
  assert.equal(await f.save(save({at: T0 + 363, player: T0 + 20}), T0 + 364), true)
  let state = await f.read(T0 + 365)
  assert.equal(state.current, B)
  assert.ok(!state.rows[B].save)
  assert.equal(await f.save(save({at: T0 + 370, player: T0 + 310, extra: {...quests, questieCompleted: [77, 78]}}), T0 + 371), true)
  state = await f.read(T0 + 372)
  assert.equal(state.rows[B].save.characters[0].id, B)
  assert.equal(state.rows[B].save.characters[0].level, 30)
  assert.doesNotMatch(text(state.rows[B].save), /\b700[12]\b|7[78]\]|"id":1000/)
  assert.deepEqual(state.rows[X].save.characters[0].questieCompleted, [77])
  // Back on A, its own save lands on A and keeps A's earlier quest list and bank.
  assert.ok((await f.live(capture({since: T0 + 500, at: T0 + 560, level: 31, equip: items('A'), owner: {token: A1, siblings: [B1]}}))).checkpoint)
  assert.equal(await f.save(save({at: T0 + 565, player: T0 + 510, level: 31}), T0 + 566), true)
  state = await f.read(T0 + 567)
  assert.equal(state.current, X)
  assert.equal(state.rows[X].save.characters[0].level, 31)
  assert.deepEqual(state.rows[X].save.characters[0].questieCompleted, [77])
  assert.equal(state.rows[X].save.characters[0].bank[6][0].id, 7002)
})

// With an open socket the helper sends /live only when the player asks, so a login is usually proven only up to an
// earlier moment than its save. The helper compares the full name before it adds saved equipment, pet and stats.
const worn = (who, at) => ({cashSource: 'SavedVariables:ForeverLink identity', readiness: {equip: {eventTime: at, data: {items: items(who)}}}})
const split = async f => {
  assert.ok((await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), owner: {token: A1}}))).checkpoint)
  assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 360, equip: items('B'), owner: {token: B1, siblings: [A1]}}))).checkpoint)
}
test('a save newer than the last capture is filed by its own equipment record', async () => {
  const f = account()
  await split(f)
  assert.equal(await f.save(save({at: T0 + 910, player: T0 + 900, extra: {copper: 7, ...worn('B', T0 + 303)}}), T0 + 950), true)
  let {current, rows} = await f.read(T0 + 951)
  assert.deepEqual([current, rows[B].save.characters[0].copper, rows[X].save ?? null], [B, 7, null])
  assert.ok(rows[B].save.characters[0].readiness.equip)
  // The first character plays again without a question. Its save proves the switch.
  assert.equal(await f.save(save({at: T0 + 1300, player: T0 + 1290, extra: {copper: 8, ...worn('A', T0 + 3)}}), T0 + 1310), true)
  ;({current, rows} = await f.read(T0 + 1311))
  assert.deepEqual([current, rows[X].save.characters[0].copper, rows[B].save.characters[0].copper], [X, 8, 7])
  // The next login of the other one still gets in at once.
  assert.ok((await f.live(capture({since: T0 + 1400, at: T0 + 1460, equip: items('B'), owner: {token: B1, siblings: [A1]}}))).checkpoint)
  assert.equal((await f.read(T0 + 1461)).rows[B].save.characters[0].copper, 7)
})

test('a save from a session without any question is filed by the token saved with its equipment', async () => {
  const f = account(), login = (token, since) => ({equip: {eventTime: since + 3, data: {items: items('A'), login: {token, since}}}})
  await split(f)
  const doc = (at, token, since, extra) => save({at, player: at - 5, extra: {cashSource: 'SavedVariables:ForeverLink identity', readiness: login(token, since), ...extra}})
  assert.equal(await f.save(doc(T0 + 900, B1, T0 + 600, {copper: 7}), T0 + 910), true)
  assert.equal(await f.save(doc(T0 + 1200, A1, T0 + 1000, {copper: 8}), T0 + 1210), true)
  const {current, rows} = await f.read(T0 + 1211)
  assert.deepEqual([current, rows[X].save.characters[0].copper, rows[B].save.characters[0].copper], [X, 8, 7])
  assert.doesNotMatch(text(rows), new RegExp(A1 + '|' + B1 + '|"login"|"claim"'))
  // An unknown token, a login after the save, or a token that contradicts a proven time.
  for (const [i, bad] of [doc(T0 + 1300, A2, T0 + 1250), doc(T0 + 1301, B1, T0 + 1299), doc(T0 + 1302, 'b'.repeat(23), T0 + 1250),
    {...doc(T0 + 1303, B1, T0 + 20), characters: [{...doc(T0 + 1303, B1, T0 + 20).characters[0], levelAt: new Date((T0 + 50) * 1000).toISOString()}]}].entries()) {
    assert.ok(reason(await f.save(bad, T0 + 1310 + i)), 'case ' + i)
  }
})

// The bag addon's row has no time of its own, so helpers date the level by its file, which is always newer than ForeverLink's
// own player record. The level and that time can be the other character's.
test('with a bag addon installed, a save is still filed by the token saved with its equipment', async () => {
  const f = account(), login = (token, since) => ({equip: {eventTime: since + 3, data: {items: items('A'), login: {token, since}}}})
  await split(f)
  const doc = (at, token, since, extra) => save({at, player: at + 1, level: 59, extra: {levelSource: 'SavedVariables:BagBrother', cashSource: 'SavedVariables:BagBrother',
    bags: {0: [{slot: 1, id: 7001, count: 1}]}, readiness: login(token, since), ...extra}})
  assert.equal(await f.save(doc(T0 + 900, B1, T0 + 600), T0 + 910), true)
  assert.equal(await f.save(doc(T0 + 1200, A1, T0 + 1000), T0 + 1210), true)
  const {current, rows} = await f.read(T0 + 1211)
  assert.equal(current, X)
  for (const id of [X, B]) {
    const [row] = rows[id].save.characters
    assert.deepEqual([row.level, row.copper, row.bags], [null, null, undefined], 'nothing from the bag addon is filed')
    assert.ok(row.readiness.equip)
  }
  assert.equal(rows[X].save.characters[0].levelAt, new Date((T0 + 1003) * 1000).toISOString())
  assert.doesNotMatch(text(rows), new RegExp(A1 + '|' + B1 + '|"login"|"claim"'))
  for (const [i, bad] of [doc(T0 + 1300, A2, T0 + 1250), doc(T0 + 1301, B1, T0 + 20), doc(T0 + 1302, undefined, T0 + 1250)].entries()) {
    assert.ok(reason(await f.save(bad, T0 + 1310 + i)), 'case ' + i)
  }
  // The live level still answers.
  assert.match(text(await f.ask(T0 + 1320, 'summary')), /"level":30/)
})

test('with a bag addon, the first of two known characters keeps its saves before the other is uploaded', async () => {
  const f = account()
  assert.ok((await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), owner: {token: A1, siblings: [B1]}}))).checkpoint)
  const equip = {equip: {eventTime: T0 + 803, data: {items: items('B'), login: {token: A1, since: T0 + 800}}}}
  assert.equal(await f.save(save({at: T0 + 910, player: T0 + 911, extra: {levelSource: 'SavedVariables:BagBrother', readiness: equip}}), T0 + 912), true)
})

// The token names the owner whatever kind of lock an earlier upload of the other character left behind.
const W = {job: 'WARRIOR', race: 'Orc'}
const bagRows = {levelSource: 'SavedVariables:BagBrother', cashSource: 'SavedVariables:BagBrother', copper: 123, equipment: [{slot: 1, id: 7003}],
  bags: {0: [{slot: 1, id: 7001, count: 172}]}, bank: {6: [{slot: 1, id: 7002, count: 172}]}, questieCompleted: [7004]}
const tokenSave = (at, token, since, {bag, job = 'WARRIOR', level = 60, extra} = {}) => save({at, player: bag ? at + 1 : since + 5, job, level,
  extra: {race: 'Orc', cashSource: 'SavedVariables:ForeverLink identity', readiness: {equip: {eventTime: since + 3, data: {items: items('A'), login: {token, since}}}},
    ...(bag ? bagRows : {}), ...extra},
  doc: {savedUTC: {'aaaaaaaa-ForeverLink': new Date(at * 1000).toISOString(), ...(bag ? {'aaaaaaaa-BagBrother': new Date((at + 1) * 1000).toISOString()} : {})}}})
const other = {level: {...W, level: 30}, class: {job: 'MAGE', race: 'Gnome', level: 60}}
for (const old of [false, true]) for (const lock of ['none', 'level', 'class']) for (const siblings of [[], [B1]]) for (const bag of [false, true]) {
  test(`a token files the save: lock ${lock}, siblings ${siblings.length}, bag addon ${bag}, stored by the ${old ? 'released' : 'current'} server`, async () => {
    const f = account({old})
    assert.ok((await f.live(capture({since: T0, at: T0 + 60, level: 60, equip: items('A'), ...W}))).checkpoint)
    const rival = at => f.live(capture({since: at, at: at + 60, equip: items('B'), ...other[lock]}))
    if (lock !== 'none') assert.equal(reason(await rival(T0 + 100)), 'identity_conflict')
    f.deploy('current')
    assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 360, level: 60, equip: items('A'), owner: {token: A1, siblings}, ...W}))).checkpoint)
    // The bag addon's row is whichever character it saw last, so its class and level can be the other's.
    const row = bag && lock !== 'none' ? other[lock] : {}
    assert.equal(await f.save(tokenSave(T0 + 400, A1, T0 + 300, {bag, ...row}), T0 + 410), true)
    const [saved] = (await f.read(T0 + 411)).rows[X].save.characters
    assert.equal(saved.job, 'WARRIOR')
    assert.equal(saved.readiness.equip.eventTime, T0 + 303)
    if (bag && (lock !== 'none' || siblings.length)) {
      assert.doesNotMatch(text(saved), /\b700[1-4]\b|"copper":123|"level":30/)
      assert.match(text(await f.ask(T0 + 412, 'summary')), /"level":60/)
    }
    // Nothing proves a token never seen here once another character is known.
    if (lock !== 'none' || siblings.length) {
      const stranger = tokenSave(T0 + 1300, A2, T0 + 1200, {bag, ...other[lock === 'none' ? 'level' : lock]})
      stranger.characters[0].readiness.equip.data.items = items('B')
      assert.equal(reason(await f.save(stranger, T0 + 1310)), 'identity_conflict')
    }
  })
}

test('a lock set after the token was seen does not refuse the owner’s next save', async () => {
  for (const lock of ['level', 'class']) for (const bag of [false, true]) {
    const f = account()
    assert.ok((await f.live(capture({since: T0, at: T0 + 60, level: 60, equip: items('A'), owner: {token: A1}, ...W}))).checkpoint)
    assert.equal(reason(await f.live(capture({since: T0 + 100, at: T0 + 160, equip: items('B'), ...other[lock]}))), 'identity_conflict')
    assert.equal(await f.save(tokenSave(T0 + 400, A1, T0 + 300, {bag, ...(bag ? other[lock] : {})}), T0 + 410), true, lock + ' ' + bag)
    assert.doesNotMatch(text((await f.read(T0 + 411)).rows[X].save), /\b700[1-4]\b/)
  }
})

test('a save before the first token waits for it, then is filed', async () => {
  const f = account()
  assert.ok((await f.live(capture({since: T0, at: T0 + 60, level: 60, equip: items('A'), ...W}))).checkpoint)
  await f.live(capture({since: T0 + 100, at: T0 + 160, equip: items('B'), ...other.level}))
  assert.equal(reason(await f.save(tokenSave(T0 + 400, A1, T0 + 300, {bag: true, level: 30}), T0 + 410)), 'identity_conflict')
  assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 460, level: 60, equip: items('A'), owner: {token: A1}, ...W}))).checkpoint)
  assert.equal(await f.save(tokenSave(T0 + 470, A1, T0 + 300, {bag: true, level: 30}), T0 + 480), true)
})

test('bag addon rows that an earlier server filed by a token are withdrawn by the next save', async () => {
  for (const both of [false, true]) {
    const f = account()
    assert.ok((await f.live(capture({since: T0, at: T0 + 60, level: 60, equip: items('A'), owner: {token: A1, siblings: [B1]}, ...W}))).checkpoint)
    assert.equal(await f.save(tokenSave(T0 + 100, A1, T0, {bag: true}), T0 + 110), true)
    // As stored before: the token's equipment date with every row of the bag addon.
    const doc = (await f.read(T0 + 111)).rows[X].save, {levelSource, cashSource, ...rows} = bagRows
    Object.assign(doc.characters[0], rows)
    doc.savedUTC['aaaaaaaa-BagBrother'] = new Date((T0 + 101) * 1000).toISOString()
    await f.run({sql: `UPDATE live SET v = '${text(doc)}' WHERE k = 'p000000'`, at: T0 + 112})
    assert.match(text((await f.read(T0 + 113)).rows[X].save), /7001/)
    if (both) {
      assert.ok((await f.live(capture({since: T0 + 200, at: T0 + 260, equip: items('B'), owner: {token: B1, siblings: [A1]}, ...W}))).checkpoint)
      assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 360, level: 60, equip: items('A'), owner: {token: A1, siblings: [B1]}, ...W}))).checkpoint)
    }
    assert.equal(await f.save(tokenSave(T0 + 500, A1, T0 + 400, {bag: true}), T0 + 510), true)
    assert.doesNotMatch(text((await f.read(T0 + 511)).rows[X].save), /\b700[1-4]\b/, 'both ' + both)
  }
})

test('a save that arrives after the switch is filed with its own character, without switching back', async () => {
  const f = account()
  await split(f)
  assert.equal(await f.save(save({at: T0 + 295, player: T0 + 290, extra: {copper: 7, ...worn('A', T0 + 3)}}), T0 + 500), true)
  const {current, rows} = await f.read(T0 + 501)
  assert.deepEqual([current, rows[X].save.characters[0].copper, rows[B].save ?? null], [B, 7, null])
  // Only a newer save may replace it.
  assert.ok(reason(await f.save(save({at: T0 + 200, player: T0 + 190, extra: {copper: 6, ...worn('A', T0 + 3)}}), T0 + 510)))
  assert.equal((await f.read(T0 + 511)).rows[X].save.characters[0].copper, 7)
  const status = await f.ask(T0 + 512)
  assert.equal(status.knownCharacters.length, 2)
  assert.equal(status.identityConflict, undefined)
})

test('saved addon records that name the character in full stay with that character', async () => {
  const f = account()
  await split(f)
  const files = at => Object.fromEntries(['ledger', 'bindings', 'attune', 'reputation', 'runs', 'nit'].map(key => [key, iso(at)]))
  const context = (at, mark, full_name) => ({full_name, saved_at: files(at), money: mark, bindings: {[mark]: {bags: {bound: 1}}},
    ledger: {entries: [{kind: 'sale', t: at - 50, gold_copper: mark}], daily: {}, observed_from: at - 90, unreadable_archives: 0, other_entries: 2},
    attune: [{id: '20', name: 'Core ' + mark, percent: 50, next: []}], reputation: [{id: 529, name: 'Dawn', value: mark, standing: 5, min: 0, max: 9}],
    runs: {entries: [{enter: at - 600, leave: at - 60, instance: 'Seen ' + mark, observed: true}, {enter: at - 1800, leave: at - 1200, instance: 'Named ' + mark}],
      window: {entries: 2, minutes_until_next_slot: 0, complete: true}, unattributed_until: null, owner_observation_at: at - 70}})
  const all = ['ledger', 'bindings', 'attune', 'reputation', 'runs']
  const send = (at, mark, parts, extra = {}) => f.save(save({at, player: at - 10, extra: {...worn('B', T0 + 303), context: context(at, mark, parts), ...extra}}), at + 5)
  assert.equal(await send(T0 + 910, 71, all), true)
  let saved = (await f.read(T0 + 916)).rows[B].save.characters[0].context
  assert.deepEqual([saved.money, saved.ledger.entries.length, saved.attune[0].name, saved.reputation[0].value], [71, 1, 'Core 71', 71])
  assert.deepEqual(saved.saved_at, files(T0 + 910))
  // ForeverLink's own events go by first name, so a visit that only they place here is left out and may still count.
  assert.deepEqual(saved.runs, {entries: [{enter: T0 - 890, leave: T0 - 290, instance: 'Named 71'}],
    window: {entries: 1, minutes_until_next_slot: null, complete: false}, unattributed_until: T0 + 3910})
  assert.doesNotMatch(text(saved), /full_name|observed"|Seen/)
  // A part that is not proven keeps the character's own earlier one, with its own date. Older helpers prove none.
  assert.equal(await send(T0 + 1010, 72, ['runs']), true)
  assert.equal(await send(T0 + 1110, 73), true)
  saved = (await f.read(T0 + 1116)).rows[B].save.characters[0].context
  assert.deepEqual([saved.money, saved.saved_at.bindings, saved.runs.entries[0].instance, saved.saved_at.nit], [71, iso(T0 + 910), 'Named 72', iso(T0 + 1010)])
  const {rows} = await f.read(T0 + 1117)
  assert.doesNotMatch(text(rows[X]), /Named|Core 7/)
})

test('bags and finished quests saved under the full name are kept, also by the next save without that proof', async () => {
  const f = account()
  await split(f)
  // The bag addon's record is the newer one here, so the save is dated by its equipment.
  const send = (at, full_name, more) => {
    const doc = tokenSave(at, B1, T0 + 300, {bag: true, job: 'MAGE', level: 31, extra: {...more, context: {full_name, saved_at: {}}}})
    doc.savedUTC['aaaaaaaa-Questie'] = iso(at + 2)
    return f.save(doc, at + 10)
  }
  assert.equal(await send(T0 + 500, ['bags', 'questie']), true)
  const check = async at => {
    const {rows} = await f.read(at), {characters: [row], savedUTC} = rows[B].save
    assert.deepEqual([row.level, row.copper, row.equipment[0].id, row.bags[0][0].id, row.bank[6][0].id, row.questieCompleted], [31, 123, 7003, 7001, 7002, [7004]])
    assert.deepEqual([savedUTC['aaaaaaaa-BagBrother'], savedUTC['aaaaaaaa-Questie']], [iso(T0 + 501), iso(T0 + 502)])
    assert.doesNotMatch(text(rows[X]), /\b700[1-4]\b/)
  }
  await check(T0 + 511)
  // The other character plays in between and takes nothing along.
  assert.ok((await f.live(capture({since: T0 + 700, at: T0 + 760, equip: items('A'), owner: {token: A1, siblings: [B1]}}))).checkpoint)
  await check(T0 + 761)
  assert.ok((await f.live(capture({since: T0 + 800, at: T0 + 860, level: 31, equip: items('B'), owner: {token: B1, siblings: [A1]}}))).checkpoint)
  await check(T0 + 861)
  // A first name alone proves nothing: rows that may be the other character's do not replace these.
  assert.equal(await send(T0 + 900, [], {bags: {0: [{slot: 1, id: 7009, count: 1}]}, questieCompleted: [7008]}), true)
  const {characters: [row]} = (await f.read(T0 + 911)).rows[B].save
  assert.deepEqual([row.bags[0][0].id, row.questieCompleted], [7001, [7004]])
})

test('a character without a namesake keeps every saved addon record, without the filing marks', async () => {
  const f = account()
  assert.ok((await f.live(capture({since: T0, at: T0 + 60}))).checkpoint)
  const runs = {entries: [{enter: T0, leave: T0 + 60, instance: 'Seen', observed: true}], window: {entries: 1, minutes_until_next_slot: 0, complete: true},
    unattributed_until: null, owner_observation_at: T0 + 30}
  const doc = save({at: T0 + 90, player: T0 + 80, extra: {context: {full_name: [], saved_at: {runs: iso(T0 + 90)}, runs}}})
  assert.equal(await f.save(doc, T0 + 95), true)
  // The same save again, as after a lost answer, is still the same.
  assert.equal(await f.save(doc, T0 + 96), true)
  const {context} = (await f.read(T0 + 97)).rows[X].save.characters[0]
  assert.deepEqual(context, {saved_at: {runs: iso(T0 + 90)}, runs: {...runs, entries: [{enter: T0, leave: T0 + 60, instance: 'Seen'}]}})
})

test('a save without proof of its character stays refused', async () => {
  const f = account()
  await split(f)
  const before = await f.read(T0 + 800)
  const cases = [{}, worn('B', T0 + 700), worn('A', T0 + 200), {...worn('B', T0 + 303), levelSource: 'SavedVariables:BagBrother'},
    {readiness: {equip: {eventTime: T0 + 303, data: {items: items('B')}}, stats: {eventTime: T0 + 30, data: {hit: 1}}}}, worn('A', T0 + 3)]
  for (const [i, extra] of cases.entries()) {
    // The last one names a login of the first character that the second one's has already ended.
    const player = i === 5 ? T0 + 340 : T0 + 900
    assert.ok(reason(await f.save(save({at: T0 + 910 + i, player, extra}), T0 + 950 + i)), 'case ' + i)
  }
  assert.deepEqual((await f.read(T0 + 990)).rows, before.rows)
})

test('a save of a character whose namesake was never uploaded needs the same proof', async () => {
  const f = account()
  assert.ok((await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), owner: {token: A1, siblings: [B1]}}))).checkpoint)
  assert.equal(await f.save(save({at: T0 + 910, player: T0 + 900, extra: worn('A', T0 + 3)}), T0 + 911), true)
  assert.ok(reason(await f.save(save({at: T0 + 1210, player: T0 + 1200, extra: worn('B', T0 + 1003)}), T0 + 1211)))
})

test('a refused save says what happens next', () => {
  for (const [path, says] of [['/snapshot', /next save at \/reload or logout is checked again/], ['/live', /Nothing else is needed/]]) {
    const feed = {}
    reportUploadFailure(feed, {status: 409, error: 'outdated_upload', path, reason: 'identity_conflict'})
    assert.match(feed.explain, says)
    assert.match(feed.explain, /Update the ForeverLink addon, then log in once on each character/)
  }
})

test('a class lock from the last release does not refuse the first character’s own saves', async () => {
  for (const old of [true, false]) {
    const f = account({old})
    assert.ok((await f.live(capture({since: T0, at: T0 + 60, equip: items('A')}))).checkpoint)
    assert.equal(reason(await f.live(capture({since: T0 + 100, at: T0 + 160, job: 'WARRIOR', equip: items('B')}))), 'identity_conflict')
    if (!old) assert.ok((await f.live(capture({since: T0 + 200, at: T0 + 260, equip: items('A'), owner: {token: A1}}))).checkpoint)
    assert.equal(await f.save(save({at: T0 + 910, player: T0 + 900}), T0 + 950), true, 'old ' + old)
    assert.equal(reason(await f.save(save({at: T0 + 990, player: T0 + 980, job: 'WARRIOR'}), T0 + 1000)), 'identity_conflict')
  }
})

test('standalone fights and scans are filed by a proven login, or refused', async () => {
  const f = account()
  await f.live(loginA(T0))
  await f.live(loginB(T0 + 300, T0 + 20))
  await f.live(capture({since: T0 + 500, at: T0 + 560, equip: items('A'), owner: {token: A1, siblings: [B1]}}))
  await f.live(capture({since: T0 + 600, at: T0 + 700, equip: items('B'), owner: {token: B1, siblings: [A1]}}))
  const combat = (...rows) => ({version: 1, currentCharacter: X, characters: {[X]: {sections: {}}}, combat: {id: X, encounters: rows}})
  assert.ok((await f.combat(combat(fight('late-A', T0 + 540), fight('now-B', T0 + 650)), T0 + 701)).history)
  let {history} = await f.read(T0 + 702)
  assert.ok(history[X].includes('late-A') && !history[X].includes('now-B'))
  assert.ok(history[B].includes('now-B') && !history[B].includes('late-A'))
  const market = (generation, scans) => ({...scanDoc(generation, scans), priceHistory: {[X]: {faction: {9009: [[20000, 1, 1, 1]]}}}})
  assert.ok(reason(await f.market(market(T0 + 702, houseScan(T0 + 550, 9010)), T0 + 703)), "A's scan is not B's")
  assert.equal(await f.market(market(T0 + 703, {...houseScan(T0 + 650, 8010), ...houseScan(T0 + 550, 9010, 'ahScanNeutral')}), T0 + 704), null)
  const state = await f.read(T0 + 705)
  assert.match(text(state.rows[B].market), /(?<!\d)8010/)
  assert.doesNotMatch(text(state.rows), /(?<!\d)(?:9010|9009)/)
})

// Item IDs are matched as whole numbers: a timestamp can end in the same digits.
// Helpers send a scan or a fight at once, and the /live that proves its login only when the player asks.
const houseScan = (at, item, field = 'ahScan') => ({[field]: section(at, {at, market: field === 'ahScan' ? 'faction' : 'neutral', items: [[item, 100, 5, 5, 100]]})})
const scanDoc = (generation, scans) => ({version: 1, generation: generation * 1000, scans: {[X]: scans}, priceHistory: {}})
const fightDoc = (...rows) => ({version: 1, currentCharacter: X, characters: {[X]: {sections: {}}}, combat: {id: X, encounters: rows}})
const playA = (at, more) => capture({since: T0, at, equip: items('A'), owner: {token: A1, siblings: [B1]}, ...more})
const playB = (since, at, more) => capture({since, at, equip: items('B'), owner: {token: B1, siblings: [A1]}, ...more})
const scansOf = async (f, at) => Object.fromEntries(Object.entries((await f.ask(at, 'whoami')).sources.auctionFullScans)
  .map(([house, {at, source}]) => [house, {at, source}]))
const iso = at => new Date(at * 1000).toISOString()

for (const cold of [false, true]) {
  test('a scan that overtakes the proof of its login is shown once that proof arrives' + (cold ? ', restarting between uploads' : ''), async () => {
    const f = account({cold})
    assert.ok((await f.live(playA(T0 + 60))).checkpoint)
    const scans = {...houseScan(T0 + 50, 9010), ...houseScan(T0 + 900, 9020, 'ahScanNeutral')}
    assert.deepEqual(await f.market(scanDoc(T0 + 901, scans), T0 + 902), {held: true})
    let state = await f.read(T0 + 903)
    assert.match(text(state.rows[X].market), /(?<!\d)9010/)
    assert.doesNotMatch(text(state.rows), /(?<!\d)9020/, 'nothing unproven is stored with the character')
    const waiting = await f.ask(T0 + 904, 'whoami')
    assert.deepEqual(Object.keys(waiting.sources.auctionFullScans), ['faction'])
    assert.match(waiting.arriving, /neutral auction house.*Do not ask the player to scan/)
    // The same document again is not stored a second time.
    const rows = {sql: 'SELECT k, v FROM live ORDER BY k', at: T0 + 905}
    const [before] = await f.run(rows)
    assert.equal(await f.market(scanDoc(T0 + 901, scans), T0 + 905), null)
    assert.deepEqual((await f.run(rows))[0], before)
    assert.ok((await f.live(playA(T0 + 930))).checkpoint)
    assert.deepEqual(await scansOf(f, T0 + 931), {faction: {at: iso(T0 + 50), source: 'live'}, neutral: {at: iso(T0 + 900), source: 'live'}})
    assert.equal((await f.ask(T0 + 931, 'whoami')).arriving, undefined)
    assert.deepEqual((await f.run({sql: "SELECT k FROM live WHERE k GLOB 'w*'", at: T0 + 932}))[0], [])
    // Released helpers can send a document again after a restart, and an older one late.
    state = await f.read(T0 + 940)
    await f.market(scanDoc(T0 + 901, scans), T0 + 941)
    await f.market(scanDoc(T0 + 800, houseScan(T0 + 40, 9030)), T0 + 942)
    assert.deepEqual((await f.read(T0 + 943)).rows[X].market.scans, state.rows[X].market.scans)
  })
}

test('a document with nothing but an unproven scan is accepted, and the scan follows', async () => {
  const f = account()
  await f.live(playA(T0 + 60))
  assert.deepEqual(await f.market(scanDoc(T0 + 901, houseScan(T0 + 900, 9020)), T0 + 902), {held: true})
  assert.deepEqual(await scansOf(f, T0 + 903), {})
  // Nothing in the answer may send the player back to the auction house.
  const flips = await f.ask(T0 + 903, 'price', {item: '2589'})
  assert.match(flips.arriving, /faction auction house/)
  assert.doesNotMatch(text(flips), /auction_scan|Run a full scan|No full (auction )?scan/)
  await f.live(playA(T0 + 930))
  assert.equal((await scansOf(f, T0 + 931)).faction.at, iso(T0 + 900))
})

test('a held scan leaves the stored one of its house in place, and only a newer one replaces it', async () => {
  const f = account()
  await f.live(playA(T0 + 60))
  await f.market(scanDoc(T0 + 51, houseScan(T0 + 50, 9010)), T0 + 61)
  assert.deepEqual(await f.market(scanDoc(T0 + 901, houseScan(T0 + 900, 9020)), T0 + 902), {held: true})
  assert.equal((await scansOf(f, T0 + 903)).faction.at, iso(T0 + 50))
  assert.deepEqual(await f.market(scanDoc(T0 + 951, houseScan(T0 + 950, 9030)), T0 + 952), {held: true})
  await f.live(playA(T0 + 960))
  const {market} = (await f.read(T0 + 961)).rows[X]
  assert.equal(market.scans[X].ahScan.data.at, T0 + 950)
  assert.doesNotMatch(text(market), /(?<!\d)90[12]0/)
})

test('a fight that overtakes the proof of its login is kept and shown once it is proven', async () => {
  const f = account()
  await f.live(playA(T0 + 60))
  const raid = {...fight('ahead', T0 + 900), raid: {players: [{name: 'Elm', class: 'DRUID', damage: 5}]}}
  assert.deepEqual(await f.combat(fightDoc(fight('known', T0 + 40), raid), T0 + 901), {history: {excluded: 0}, held: true})
  let {history} = await f.read(T0 + 902)
  assert.deepEqual(history[X], ['known'])
  assert.match((await f.ask(T0 + 903, 'my_combat')).arriving, /1 boss fight /)
  await f.live(playA(T0 + 930))
  ;({history} = await f.read(T0 + 931))
  assert.deepEqual([Object.keys(history), history[X].filter(key => key === 'ahead').length > 0], [[X], true])
  assert.equal((await f.ask(T0 + 932, 'my_combat')).arriving, undefined)
})

test('what a namesake did before its first /live is filed under the namesake', async () => {
  for (const known of [false, true]) {
    // Whoever came first has the plain ID.
    const f = account(), [idA, idB] = known ? [B, X] : [X, B]
    if (known) await f.live(playB(T0 - 300, T0 - 200))
    await f.live(playA(T0 + 60))
    await f.market(scanDoc(T0 + 51, houseScan(T0 + 50, 9010)), T0 + 61)
    // B logs in at T0 + 800. The helper pushes both before anybody asks.
    await f.market(scanDoc(T0 + 901, houseScan(T0 + 900, 8020)), T0 + 902)
    await f.combat(fightDoc(fight('fightB', T0 + 900)), T0 + 903)
    // A late or restamped capture of A proves nothing about that time.
    for (const at of [T0 + 904, T0 + 905]) await f.live({...playA(T0 + 60), updatedAt: at}, at)
    let state = await f.read(T0 + 906)
    assert.doesNotMatch(text(state.rows), /(?<!\d)8020/)
    assert.ok(!Object.entries(state.history).some(([id, keys]) => [X, B].includes(id) && keys.includes('fightB')))
    assert.ok((await f.live(playB(T0 + 800, T0 + 930))).checkpoint)
    state = await f.read(T0 + 931)
    assert.equal(state.current, idB)
    assert.match(text(state.rows[idB].market), /(?<!\d)8020/)
    assert.doesNotMatch(text(state.rows[idA]), /(?<!\d)8020/)
    assert.deepEqual([state.history[idB], state.history[idA] ?? []], [['fightB'], []])
  }
})

test('a time between two logins that nobody owns is never filed, and the last login ends with its own records', async () => {
  const key = (since, n) => (since % 1048576 * 1000 + 7).toString(16) + ':' + n
  const loot = (id, at) => ({key: id, kind: 'loot', eventTime: at, data: {id: 9100, count: 1}})
  for (const [who, proof, filed] of [['the same login', key(T0, 5), true], ['another login', key(T0 + 700, 5), false], ['no login', 'farm', false]]) {
    const f = account()
    await f.live(playA(T0 + 60))
    await f.market(scanDoc(T0 + 901, houseScan(T0 + 900, 9020)), T0 + 902)
    await f.combat(fightDoc(fight('gap', T0 + 890)), T0 + 903)
    // A /reload starts a new login before anybody asked. The unsent events still name the login they were recorded in.
    assert.ok((await f.live(capture({since: T0 + 1000, at: T0 + 1060, equip: items('A'), owner: {token: A1, siblings: [B1]},
      farm: [loot(proof, T0 + 910)]}))).checkpoint)
    const {rows, history} = await f.read(T0 + 1061)
    assert.equal(/(?<!\d)9020/.test(text(rows)), filed, who)
    assert.deepEqual(history[X] ?? [], filed ? [proof, 'gap'].sort() : [], who)
    assert.deepEqual(Object.keys(history), filed ? [X] : [], who)
    assert.deepEqual((await f.run({sql: "SELECT k FROM live WHERE k GLOB 'w*'", at: T0 + 1062}))[0], [], 'nothing waits for a login that is over')
  }
})

test('a scan of a character that is not active yet waits for its switch instead of pausing the helper', async () => {
  const f = account(), other = 'aaaaaaaa-cccccccc'
  const elm = at => capture({id: other, since: T0 + 100, at, job: 'DRUID', level: 20})
  const doc = {version: 1, generation: (T0 + 201) * 1000, scans: {[other]: houseScan(T0 + 200, 7010)}, priceHistory: {[other]: {faction: {7011: [[20000, 1, 1, 1]]}}}}
  await f.live(capture({since: T0, at: T0 + 60}))
  assert.equal(reason(await f.live(elm(T0 + 150))), 'different_character')
  assert.deepEqual(await f.market(doc, T0 + 202), {held: true})
  assert.doesNotMatch(text((await f.read(T0 + 203)).rows), /(?<!\d)701\d/)
  assert.ok((await f.live(elm(T0 + 400))).checkpoint)
  const {current, rows} = await f.read(T0 + 401)
  assert.equal(current, other)
  assert.match(text(rows[other].market), /(?<!\d)(?:7010.*7011|7011.*7010)/)
  assert.doesNotMatch(text(rows[X]), /(?<!\d)701\d/)
  // With a namesake family as well.
  const g = account()
  await g.live(playA(T0 + 60))
  await g.save({...save({at: T0 + 300, player: T0 + 290}), characters: [{id: other, name: 'Elm', job: 'DRUID', level: 20}]}, T0 + 301)
  assert.deepEqual(await g.market(scanDoc(T0 + 501, houseScan(T0 + 500, 9020)), T0 + 502), {held: true})
  assert.ok((await g.live(capture({since: T0 + 450, at: T0 + 530, equip: items('A'), owner: {token: A1, siblings: [B1]}}))).checkpoint)
  const back = await g.read(T0 + 531)
  assert.equal(back.current, X)
  assert.match(text(back.rows[X].market), /(?<!\d)9020/)
})

test('a player without a namesake keeps the same ID, saves and history', async () => {
  const f = account()
  const bags = {questieCompleted: [77], bags: {0: [{slot: 1, id: 7001, count: 1}]}}
  await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), sections: storesA(T0 + 20), farm: [death('before', T0 + 30)]}))
  await f.save(save({at: T0 + 61, player: T0, extra: bags}), T0 + 62)
  const steps = [
    ['updates the addon', {owner: {token: A1}}], ['reinstalls it or uses a second computer', {owner: {token: A2}, equip: items('A', 500)}],
    ['still has the old surname on record', {owner: {token: 'd'.repeat(24), open: true}, equip: items('A', 500)}],
    ['goes back to the old addon', {equip: items('A', 500)}], ['updates again', {owner: {token: A2}}],
    ['changes race', {owner: {token: 'e'.repeat(24)}, race: 'Human'}],
  ]
  let t = T0 + 300
  for (const [name, more] of steps) {
    // Storage from before this login still belongs to the only character.
    const doc = capture({since: t, at: t + 60, equip: items('A'), sections: storesA(t - 100), farm: [death('at' + t, t - 100)], ...more})
    assert.ok((await f.live(doc)).checkpoint, name)
    assert.equal(await f.save(save({at: t + 61, player: t, extra: bags}), t + 62), true, name)
    const {current, rows, history} = await f.read(t + 63)
    assert.deepEqual([current, Object.keys(rows)], [X, [X]], name)
    assert.deepEqual(rows[X].save.characters[0].questieCompleted, [77], name)
    assert.equal(rows[X].live.sections.bank.eventTime, t - 100, name)
    assert.ok(history[X].includes('before') && history[X].includes('at' + t), name)
    const status = await f.ask(t + 64)
    if (more.race) assert.match(status.identityConflict, /race changed/)
    else assert.equal(status.identityConflict, undefined, name)
    assert.deepEqual(Object.keys(status.knownCharacters[0]).filter(key => key === 'level'), [], name)
    assert.doesNotMatch(text(status), /[a-e]{24}/)
    t += 300
  }
})

test('with the new addon on one character only, the other is accepted as before and withdrawn once it is known', async () => {
  for (const level of [30, 31, 60]) {
    const f = account()
    await f.live(loginA(T0))
    await f.save(save({at: T0 + 61, player: T0}), T0 + 62)
    const before = await f.read(T0 + 63)
    const other = capture({since: T0 + 300, at: T0 + 360, level, equip: items('B')})
    other.characters[X].sections.bank = bank(T0 + 320, 8001)
    other.farm = {id: X, events: [death('farmB', T0 + 330)]}
    // Nothing proves a second character yet. Accept it exactly as the last release did, without a warning.
    assert.ok((await f.live(other)).checkpoint)
    const readiness = {equip: {eventTime: T0 + 303, data: {items: items('B')}}}
    assert.equal(await f.save(save({at: T0 + 370, player: T0 + 300, level, extra: {readiness}}), T0 + 371), true)
    assert.equal((await f.ask(T0 + 373)).identityConflict, undefined)
    if (level === 31) assert.ok((await f.live(loginA(T0 + 500, {level: 31, sections: {}, recipes: {}}))).checkpoint)
    // The other character updates. It gets its own record, and what it had left in the first one is withdrawn.
    assert.ok((await f.live(loginB(T0 + 700, T0 + 20, {level}))).checkpoint)
    const {current, rows, history} = await f.read(T0 + 761)
    assert.equal(current, B)
    assert.doesNotMatch(text(rows[X]), /\b8\d{3}\b|"200\d|,200\d/)
    assert.doesNotMatch(text(rows[B]), leaksA)
    assert.ok(!history[X].includes('farmB') && before.history[X].every(key => history[X].includes(key)))
    assert.ok(!rows[X].save, 'the overwritten save is gone, not shown under the wrong character')
    assert.ok((await f.live(loginA(T0 + 900, {level: 31, owner: {token: A1, siblings: [B1]}}))).checkpoint)
    assert.equal((await f.read(T0 + 961)).current, X)
  }
})

test('a restamped old capture does not prove the storage it was merged with', async () => {
  const f = account()
  const first = capture({since: T0, at: T0 + 60, equip: items('A'), owner: {token: A1}})
  assert.ok((await f.live(first)).checkpoint)
  assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 360, equip: items('B'), sections: {mail: mail(T0 + 350, 8100)}}))).checkpoint)
  assert.ok((await f.live({...first, updatedAt: T0 + 400}, T0 + 400)).checkpoint)
  assert.ok((await f.live(capture({since: T0 + 700, at: T0 + 760, equip: items('B'), owner: {token: B1, siblings: [A1]}}))).checkpoint)
  const {current, rows} = await f.read(T0 + 761)
  assert.equal(current, B)
  assert.doesNotMatch(text(rows[X]), /\b8100\b/)
})

test('less experience at the same level tells a second token apart, and refuses nothing without one', async () => {
  const f = account()
  assert.ok((await f.live(capture({since: T0, at: T0 + 60, xp: 5000, owner: {token: A1}}))).checkpoint)
  assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 360, xp: 200}))).checkpoint, 'as in the last release')
  assert.equal((await f.ask(T0 + 361)).identityConflict, undefined)
  assert.ok((await f.live(capture({since: T0 + 500, at: T0 + 560, xp: 5100, owner: {token: A1}}))).checkpoint)
  assert.ok((await f.live(capture({since: T0 + 700, at: T0 + 760, xp: 200, owner: {token: B1}}))).checkpoint)
  assert.equal((await f.read(T0 + 761)).current, B)
})

test('whoever logs in first after the update, a contradiction keeps the original record with its owner', async () => {
  for (const [name, more] of [['another class', {job: 'PRIEST', level: 12}], ['same class, lower level', {level: 12}]]) {
    const f = account()
    await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), sections: storesA(T0 + 20)}))
    await f.save(save({at: T0 + 61, player: T0}), T0 + 62)
    // The addon knows the other character only by its old local name record.
    const first = loginB(T0 + 300, T0 + 20, {...more, owner: {token: B1, open: true}})
    assert.ok((await f.live(first)).checkpoint, name)
    assert.equal((await f.read(T0 + 361)).current, B, name)
    // A wears new gear by now. It is the only one left to own the record.
    assert.ok((await f.live(capture({since: T0 + 500, at: T0 + 560, level: 31, equip: items('A', 500), owner: {token: A1, siblings: [B1]}}))).checkpoint)
    const {current, rows} = await f.read(T0 + 561)
    assert.deepEqual([current, Object.keys(rows).sort()], [X, [X, B]], name)
    assert.equal(rows[X].live.sections.bank.data.items[0][0], 9001)
    assert.doesNotMatch(text(rows[B]), leaksA)
  }
})

test('an old name without a contradiction never creates a second record', async () => {
  const f = account()
  await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), sections: storesA(T0 + 20)}))
  assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 360, level: 35, equip: items('B'), owner: {token: B1, open: true}}))).checkpoint)
  assert.deepEqual(Object.keys((await f.read(T0 + 361)).rows), [X])
  // If it was another character after all, the next login proves it. The first record stays and is labelled.
  assert.ok((await f.live(capture({since: T0 + 500, at: T0 + 560, equip: items('A'), owner: {token: A1, siblings: [B1]}}))).checkpoint)
  assert.equal((await f.read(T0 + 561)).current, B)
  assert.match((await f.ask(T0 + 562, 'live_status', {id: X})).identityConflict, /before .*may include/i)
})

test('two installations that joined two characters are separated by the first that has seen both', async () => {
  for (const [token, sibling, home] of [[A1, B1, X], [B1, A1, B]]) {
    const f = account()
    await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), owner: {token: A1}}))
    assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 360, equip: items('B'), owner: {token: B1}}))).checkpoint)
    assert.deepEqual(Object.keys((await f.read(T0 + 361)).rows), [X])
    assert.ok((await f.live(capture({since: T0 + 500, at: T0 + 560, equip: items('B'), owner: {token, siblings: [sibling]}}))).checkpoint)
    assert.equal((await f.read(T0 + 561)).current, home)
    assert.ok((await f.live(capture({since: T0 + 700, at: T0 + 760, equip: items('A'), owner: {token: sibling, siblings: [token]}}))).checkpoint)
    const {current, rows} = await f.read(T0 + 761)
    assert.deepEqual([current, Object.keys(rows).sort()], [home === X ? B : X, [X, B]])
    assert.match((await f.ask(T0 + 762, 'live_status', {id: X})).identityConflict, /before .*may include/i)
  }
})

test('an undecided login waits for its equipment instead of guessing', async () => {
  const f = account()
  await f.live(capture({since: T0, at: T0 + 60, equip: items('A')}))
  const owner = {token: B1, siblings: [A1]}
  assert.equal(reason(await f.live(capture({since: T0 + 300, at: T0 + 302, owner}))), 'identity_conflict')
  assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 310, owner, equip: items('B')}))).checkpoint)
  assert.equal((await f.read(T0 + 311)).current, B)
  // If the client never supplies it, the login still gets in, with a record of its own.
  const g = account()
  await g.live(capture({since: T0, at: T0 + 60, equip: items('A')}))
  assert.ok((await g.live(capture({since: T0 + 300, at: T0 + 500, owner}))).checkpoint)
  assert.equal((await g.read(T0 + 501)).current, B)
})

test('an unknown token beside two known characters gets its own record', async () => {
  const f = account()
  await f.live(loginA(T0))
  await f.live(loginB(T0 + 300, T0 + 20))
  assert.ok((await f.live(capture({since: T0 + 500, at: T0 + 560, equip: items('A', 700), owner: {token: A2}}))).checkpoint)
  const {current, rows} = await f.read(T0 + 561)
  assert.equal(current, X + '-n3')
  assert.equal(rows[X].live.sections.player.eventTime, T0)
  assert.doesNotMatch(text(rows[current]), /(?<!\d)900\d(?!\d)/)
})

// A helper that reads full names gives each character an ID of its own. Y is the other character, already known there.
const Y = 'aaaaaaaa-cccccccc'
const hunter = (t, more) => capture({id: Y, since: t, at: t + 30, job: 'HUNTER', level: 60, equip: items('A'), owner: {token: A1, siblings: [B1]}, ...more})

test('a character with an ID of its own keeps it when it returns with a higher level and new gear', async () => {
  const f = account()
  assert.equal(await f.save(save({at: T0 + 20, player: T0, level: 10}), T0 + 21), true)
  assert.ok((await f.live(hunter(T0 + 300))).checkpoint)
  assert.ok((await f.live(capture({since: T0 + 600, at: T0 + 660, level: 13, equip: items('B'), owner: {token: B1, siblings: [A1]}}))).checkpoint)
  const {current, rows} = await f.read(T0 + 661)
  assert.deepEqual([current, Object.keys(rows).sort()], [X, [X, Y].sort()], 'no second record')
  assert.equal(rows[X].live.sections.player.data.level, 13)
})

// What the released server stored: the same character under X, from a save, and under X-n2, from its logins.
async function splitFixture(f, {open, job = 'MAGE', playing = false} = {}) {
  await f.save(save({at: T0 + 20, player: T0, level: 10, job, extra: {questieCompleted: [77]}}), T0 + 21)
  await f.live(capture({since: T0 + 600, at: T0 + 660, level: 13, equip: items('B'), owner: {token: B1, siblings: [A1]}, sections: {bank: bank(T0 + 630, 8001)},
    farm: [death('farmB', T0 + 640)], combat: [fight('fightB', T0 + 650)]}))
  assert.deepEqual(Object.keys((await f.read(T0 + 661)).rows).sort(), [X, B], 'the fixture is split')
  const next = playing ? capture({since: T0 + 1200, at: T0 + 1230, level: 14, equip: items('B'), owner: {token: B1, siblings: [A1], open}})
    : hunter(T0 + 1200, {owner: {token: A1, siblings: [B1], open}})
  if (playing) await f.live(hunter(T0 + 900))
  return next
}

for (const playing of [false, true]) {
  test('a character split from its own older save is joined again' + (playing ? ' while it plays' : ' when another one plays'), async () => {
    const f = account()
    const next = await splitFixture(f, {playing})
    assert.ok((await f.live(next)).checkpoint)
    // The first upload that names every character proves it, at the latest the one after.
    assert.ok((await f.live({...next, updatedAt: next.updatedAt + 60, heartbeat: {...next.heartbeat, at: next.updatedAt + 60}})).checkpoint)
    const {current, rows, history} = await f.read(T0 + 1300)
    assert.deepEqual(Object.keys(rows).sort(), [X, Y].sort())
    assert.equal(current, playing ? X : Y)
    assert.equal(rows[X].live.sections.player.data.level, playing ? 14 : 13)
    assert.equal(rows[X].live.sections.bank.data.items[0][0], 8001)
    assert.deepEqual(rows[X].save.characters[0].questieCompleted, [77], 'the older save is kept')
    assert.deepEqual(history[X].sort(), ['farmB', 'fightB'])
    assert.deepEqual(await f.run({sql: `SELECT (SELECT count(*) FROM live WHERE instr(k || v, '${B}')) + (SELECT count(*) FROM live_meta WHERE instr(k || v, '${B}')) AS n`, at: T0 + 1301}), [[{n: 0}]])
    // It goes on as one character, saves included.
    const t = T0 + 1500
    assert.ok((await f.live(capture({since: t, at: t + 30, level: 15, equip: items('B', 50), owner: {token: B1, siblings: [A1]}}))).checkpoint)
    assert.equal(await f.save(save({at: t + 40, player: t, level: 15}), t + 41), true)
    assert.deepEqual(Object.keys((await f.read(t + 42)).rows).sort(), [X, Y].sort())
  })
}

test('real namesakes are never joined', async () => {
  // open: the addon has seen a third character that has not logged in since.
  for (const options of [{open: true}, {job: 'DRUID'}]) {
    const f = account()
    await f.live(await splitFixture(f, options))
    assert.deepEqual(Object.keys((await f.read(T0 + 1300)).rows).sort(), [X, B, Y].sort())
  }
})

test('a third character in between uses the ordinary switch, and each namesake returns to its own record', async () => {
  const f = account(), other = 'aaaaaaaa-cccccccc'
  await f.live(loginA(T0))
  await f.live(loginB(T0 + 300, T0 + 20))
  assert.equal(await f.save({...save({at: T0 + 400, player: T0 + 390}), characters: [{id: other, name: 'Elm', job: 'DRUID', level: 20}]}, T0 + 401), true)
  assert.ok((await f.live(capture({id: other, since: T0 + 390, at: T0 + 402, job: 'DRUID', level: 20}))).checkpoint)
  // At login the save file still names the character that logged out last, so the helper has no dated record of this one.
  assert.ok((await f.live(capture({id: other, since: T0 + 390, at: T0 + 505, job: 'DRUID', level: 20}))).checkpoint, 'one last heartbeat')
  const back = at => capture({since: T0 + 500, at, level: 31, equip: items('A'), owner: {token: A1, siblings: [B1]}})
const early = save({at: T0 + 509, player: T0 + 498, extra: {levelSource: 'SavedVariables:BagBrother'}})
  assert.equal(reason(await f.save(early, T0 + 509)), 'identity_conflict')
  assert.ok((await f.live(back(T0 + 510))).checkpoint, 'the token proves the login, so nothing is left to wait for')
  let state = await f.read(T0 + 511)
  assert.equal(state.current, X)
  assert.equal(state.rows[X].live.sections.bank.data.items[0][0], 9001)
  assert.deepEqual(Object.keys(state.rows).sort(), [X, B, other].sort())
  // Its next real save is accepted, and a late one of the third character cannot take over from live data.
  assert.equal(await f.save(save({at: T0 + 561, player: T0 + 510, level: 31}), T0 + 562), true)
  assert.ok(reason(await f.live(capture({id: other, since: T0 + 390, at: T0 + 563, job: 'DRUID', level: 20}))))
  assert.equal((await f.read(T0 + 564)).current, X)
  assert.equal(await f.save({...save({at: T0 + 600, player: T0 + 590}), characters: [{id: other, name: 'Elm', job: 'DRUID', level: 20}]}, T0 + 601), true)
  // A replay of an earlier login never switches, however long it waits.
  for (const at of [T0 + 605, T0 + 800]) assert.ok(reason(await f.live(back(at))))
  assert.equal((await f.read(T0 + 801)).current, other)
  assert.ok((await f.live(capture({since: T0 + 900, at: T0 + 910, equip: items('B'), owner: {token: B1, siblings: [A1]}}))).checkpoint)
  state = await f.read(T0 + 911)
  assert.equal(state.current, B)
  assert.doesNotMatch(text(state.rows[B]), leaksA)
})

test('a namesake still waits while the current character is being played, for example on another computer', async () => {
  const f = account(), other = 'aaaaaaaa-cccccccc'
  await f.live(loginA(T0))
  await f.live(loginB(T0 + 300, T0 + 20))
  assert.equal(await f.save({...save({at: T0 + 400, player: T0 + 390}), characters: [{id: other, name: 'Elm', job: 'DRUID', level: 20}]}, T0 + 401), true)
  const playing = at => capture({id: other, since: T0 + 390, at, job: 'DRUID', level: 20, sections: {bags: section(at, {items: []})}})
  const back = at => capture({since: T0 + 500, at, equip: items('A'), owner: {token: A1, siblings: [B1]}})
  assert.ok((await f.live(playing(T0 + 505))).checkpoint)
  assert.equal(reason(await f.live(back(T0 + 510))), 'different_character')
  assert.ok((await f.live(playing(T0 + 520))).checkpoint)
  assert.equal(reason(await f.live(back(T0 + 525))), 'different_character')
  // It stops. The usual wait then applies.
  assert.ok((await f.live(back(T0 + 710))).checkpoint)
  assert.equal((await f.read(T0 + 711)).current, X)
})

test('a record that was already mixed stays in place and is labelled', async () => {
  const f = account()
  // Before the update B overwrote A in one record: same class, higher level.
  await f.live(capture({since: T0, at: T0 + 60, equip: items('A'), sections: storesA(T0 + 20)}))
  await f.live(capture({since: T0 + 100, at: T0 + 160, level: 40, equip: items('B')}))
  assert.ok((await f.live(capture({since: T0 + 300, at: T0 + 360, level: 40, equip: items('B'), owner: {token: B1, open: true}}))).checkpoint)
  assert.ok((await f.live(loginA(T0 + 500, {owner: {token: A1, siblings: [B1]}}))).checkpoint)
  const {current, rows} = await f.read(T0 + 561)
  assert.equal(current, B)
  assert.equal(rows[X].live.sections.player.data.level, 40)
  assert.equal(rows[B].live.sections.player.data.level, 30)
  const status = await f.ask(T0 + 562)
  assert.equal(status.identityConflict, undefined, 'the new record is clean')
  const mixed = status.knownCharacters.find(row => row.id === X)
  assert.match(mixed.identityConflict, /before .*may include/i)
  assert.match((await f.ask(T0 + 562, 'live_status', {id: X})).identityConflict, /before .*may include/i)
})

test('both characters are listed by class and level, without surname, realm or token', async () => {
  const f = account()
  await f.live(loginA(T0))
  await f.live(loginB(T0 + 300, T0 + 20, {level: 45}))
  for (const name of ['live_status', 'summary']) {
    const status = await f.ask(T0 + 361, name)
    assert.deepEqual(status.knownCharacters.map(row => [row.id, row.job, row.level, row.current]).sort(),
      [[X, 'MAGE', 30, false], [B, 'MAGE', 45, true]])
    assert.equal(status.identityConflict, undefined)
    assert.doesNotMatch(text(status), /Willow|Birch|[abc]{24}/)
    assert.doesNotMatch(status.knownCharactersNote, /keeps one record/)
  }
  const bankOf = async id => text((await f.ask(T0 + 361, 'live_section', {section: 'bank', id})))
  assert.doesNotMatch(await bankOf(B), /\b9001\b/)
  assert.doesNotMatch(text(await f.read(T0 + 362)), /[b]{24}/, 'the token is not part of a character record')
})

test('spaced retries switch to another character soon after the wait, and a lasting conflict says so', async () => {
  const f = account(), other = 'aaaaaaaa-cccccccc'
  const elm = (at, more) => capture({id: other, since: T0 + 100, at, job: 'DRUID', level: 20, ...more})
  const until = async upload => {
    for (let waited = 0; waited <= 600; waited += 15) {
      const result = await f.live(upload(T0 + 200 + waited))
      if (!result.rejected) return waited
      assert.equal(result.rejected, 'different_character')
    }
  }
  await f.live(capture({since: T0, at: T0 + 60}))
  // Fifteen seconds is what Cloud asks of a refused helper during the first five minutes.
  assert.equal(await until(at => elm(at)), 180)
  // Another class under the first character's ID can never complete the switch. Do not promise that it will.
  const wrong = at => capture({since: T0 + 500, at, job: 'PRIEST', level: 40})
  assert.equal(reason(await f.live(wrong(T0 + 510))), 'different_character')
  assert.equal(reason(await f.live(wrong(T0 + 700))), 'identity_conflict')
  assert.equal((await f.read(T0 + 701)).current, other)
  // With the updated addon its login is proven, so it gets its own record at once.
  const updated = at => capture({since: T0 + 800, at, job: 'PRIEST', level: 40, owner: {token: B1, open: true}, equip: items('B')})
  assert.ok((await f.live(updated(T0 + 810))).checkpoint)
  assert.equal((await f.read(T0 + 811)).current, B)
})

// One helper on one computer: opened storage and unacknowledged history survive a character change.
test('random logins, replays, saves, scans, fights and restarts never cross', async () => {
  let switches = 0, refused = 0
  for (let seed = 1; seed <= Number(process.env.NAMESAKE_SEEDS ?? 60); seed++) {
    let x = seed
    const random = n => {
      x = (x + 0x6d2b79f5) | 0
      const mixed = Math.imul(x ^ (x >>> 15), x | 1)
      return ((mixed ^ (mixed >>> 14)) >>> 0) % n
    }
    const f = account({cold: seed % 2 === 0}), other = 'aaaaaaaa-cccccccc'
    const people = {A: {token: A1, sibling: B1, item: 9000, level: 30}, B: {token: B1, sibling: A1, item: 8000, level: 30}}
    const seen = new Set(), storage = {}, sent = []
    let outbox = [], t = T0, who = 'A', since = 0, name = 0
    const log = []
    const login = next => {
      who = next
      since = t += 5 + random(200)
      seen.add(who)
    }
    login('A')
    assert.ok((await f.live(capture({since, at: ++t, equip: items('A').map(([slot]) => [slot, 9000 + slot]),
      ...(seed % 3 ? {owner: {token: A1}} : {})}))).checkpoint)
    // A scan, fight or save of B that overtakes its very first /live has no owner yet. That /live must clean it up.
    let introduced = false
    for (let step = 0; step < 25; step++) {
      const p = people[who]
      t += 1 + random(90)
      const kind = random(12)
      let result
      // Data mixed before the first token arrives stays and is labelled. That is tested above.
      if (seed % 3 === 0 && who === 'B' && !introduced && kind > 7) continue
      if (kind < 3) {
        login('AB'[random(2)])
        continue
      } else if (kind < 7) {
        const at = t
        if (random(2)) storage[['bank', 'mail'][random(2)]] = [at, p.item + random(900)]
        const key = who + (name++)
        outbox.push([death(key, at), fight('f' + key, at)][random(2)])
        const sibling = seen.has(who === 'A' ? 'B' : 'A')
        const doc = capture({since, at: ++t, level: p.level += random(3) === 0 && p.level < 60 ? 1 : 0, player: since,
          equip: [1, 2, 3, 5, 6, 7, 8, 9].map(slot => [slot, p.item + slot]),
          sections: {...(storage.bank ? {bank: bank(...storage.bank)} : {}), ...(storage.mail ? {mail: mail(...storage.mail)} : {})},
          recipes: {Alchemy: recipe(since + 1, 'Alchemy', p.item + 5)},
          farm: outbox.filter(row => row.kind), combat: outbox.filter(row => !row.kind),
          ...(random(8) || (seed % 3 === 0 && !introduced) ? {owner: {token: p.token, ...(sibling ? {siblings: [p.sibling]} : {})}} : {})})
        // A level change writes a new player record, and with it a new token record.
        sent.push(['live', doc])
        result = await f.live(doc)
        if (!result.rejected) outbox = []
        if (who === 'B' && Object.keys(doc.characters[X].recipes).length > 1) introduced = true
      } else if (kind === 7 && sent.length) {
        const [path, doc] = sent[random(sent.length)]
        // A replay, sometimes stamped as if it were new.
        result = await f[path](path === 'live' && random(2) ? {...doc, updatedAt: t} : doc, t)
      } else if (kind === 8) {
        // Usually later than anything /live has proven.
        const doc = save({at: t, player: since + random(Math.max(1, t - since)), level: p.level, extra: {copper: p.item + 1, questieCompleted: [p.item + 2],
          bags: {0: [{slot: 1, id: p.item + 3, count: 1}]}, readiness: {equip: {eventTime: since + 1, data: {items: [1, 2, 3, 5, 6].map(slot => [slot, p.item + slot])}}}}})
        sent.push(['save', doc])
        result = await f.save(doc, t)
      } else if (kind === 9) {
        const doc = {version: 1, generation: t * 1000, scans: {[X]: {ahScan: section(t, {at: t - random(60), market: 'faction', items: [[p.item + 4, 100, 5, 5, 100]]})}},
          priceHistory: {[X]: {faction: {[p.item + 6]: [[Math.floor(t / 86400), 1, 1, 1]]}}}}
        doc.scans[X].ahScan.data.at = Math.max(since, doc.scans[X].ahScan.data.at)
        sent.push(['market', doc])
        result = await f.market(doc, t)
      } else if (kind === 10) {
        const row = fight('c' + who + (name++), t)
        result = await f.combat({version: 1, currentCharacter: X, characters: {[X]: {sections: {}}}, combat: {id: X, encounters: [row]}}, t)
      } else if (seen.size === 2) {
        result = await f.save({...save({at: t, player: t}), characters: [{id: other, name: 'Elm', job: 'DRUID', level: 20}]}, t)
      }
      log.push([who, kind, result?.rejected ?? 'ok'])
      if (result?.rejected) refused++
      const {current, rows, history} = await f.read(t)
      if (current === B) switches++
      if (seen.has('B') && !introduced) continue
      const why = 'seed ' + seed + ' ' + JSON.stringify(log.slice(-6))
      assert.doesNotMatch(text(rows[X]) , /\b8\d{3}\b/, why)
      assert.doesNotMatch(text(rows[B]), /\b9\d{3}\b/, why)
      assert.ok((history[X] ?? []).every(key => !/B/.test(key)) && (history[B] ?? []).every(key => !/A/.test(key)), why + text(history))
      assert.ok(Object.keys(rows).every(id => [X, B, other].includes(id)), why)
    }
    // Whatever happened before, the next real login of either character gets in.
    for (const next of ['A', 'B', 'A']) {
      login(next)
      const p = people[next]
      const doc = at => capture({since, at, level: p.level, equip: [1, 2, 3, 5, 6, 7, 8, 9].map(slot => [slot, p.item + slot]),
        owner: {token: p.token, ...(seen.size > 1 ? {siblings: [p.sibling]} : {})}})
      const first = await f.live(doc(t += 10))
      if (first.rejected) assert.ok((await f.live(doc(t += 190))).checkpoint, 'stuck: seed ' + seed + ' ' + first.rejected)
      assert.equal((await f.read(t)).current, next === 'A' ? X : B)
    }
  }
  assert.ok(switches > 100 && refused > 100, 'the sequences must exercise both outcomes: ' + switches + ', ' + refused)
})

for (const tag of ['v0.4.38', 'v0.4.44', 'current']) {
  test(tag + ' helper: the current addon gives two characters of one class a record each', async () => {
    const start = T0 + 600
    const logins = JSON.parse(execFileSync('python3', ['tests/legacy_namesakes.py', tag, String(start)], {encoding: 'utf8'}))
    const id = logins[0][1].currentCharacter
    assert.ok(logins.every(([save, live]) => save.characters[0].id === id && live.currentCharacter === id), 'the helper cannot tell them apart')
    assert.doesNotMatch(JSON.stringify(logins), /Player-91-|Willow|Birch/)
    assert.equal(logins[1][1].characters[id].sections.bank.data.items[0][0], 202)
    const f = account()
    for (const [step, [save, live, logout]] of logins.entries()) {
      const at = Math.ceil(live.updatedAt) + 1
      assert.ok((await f.live(live, at)).checkpoint, 'login ' + (step + 1))
      assert.equal(await f.save(save, at + 1), true, 'save ' + (step + 1))
      const {current, rows, history} = await f.read(at + 2)
      assert.equal(current, step === 1 ? id + '-n2' : id)
      const row = rows[current].live.sections
      assert.deepEqual([row.bank.data.items[0][0], row.mail.data.mails[0].items[0][0], row.equip.data.items[0][1]],
        step === 1 ? [202, 302, 1] : [201, 301, 1001])
      assert.equal(row.player.data.level, step === 2 ? 31 : 30)
      assert.equal(rows[current].save.characters[0].copper, step + 1)
      assert.equal(history[current].filter(key => key.endsWith(':9001')).length, step === 2 ? 2 : 1, 'one death per login')
      const sessions = Object.values(history).map(keys => new Set(keys.map(key => key.split(':')[0])))
      assert.equal(sessions.reduce((sum, set) => sum + set.size, 0), step + 1, 'a login is filed under one character')
      assert.equal(new Set(sessions.flatMap(set => [...set])).size, step + 1)
      assert.doesNotMatch(JSON.stringify(rows), /!FLK|"token"|siblings/)
      // With an open socket no /live follows until the player asks again. The logout save is newer than the last one.
      assert.equal(logout.characters[0].readiness.equip.data.login.since > 0, true, 'a released helper passes the saved login on')
      assert.equal(await f.save(logout, at + 46), true, 'logout save ' + (step + 1))
      const after = await f.read(at + 47)
      assert.equal(after.current, current)
      assert.equal(after.rows[current].save.characters[0].copper, step + 101)
      assert.deepEqual(Object.keys(after.rows).filter(id => after.rows[id].save?.characters[0].copper === step + 101), [current])
    }
    const status = await f.ask(start + 400)
    assert.deepEqual(status.knownCharacters.map(row => row.level).sort(), [30, 31])
    assert.equal(status.identityConflict, undefined)
  })
}

// The addon's small histories, as records of the log.
const loot = (t, file, creature) => section(t, {file, since: t - 60, skipped: 0, rows: `${creature},1,${Math.floor(t / 86400)},3,0,0`})
const histories = (t, file, creature) => ({[carrier('lootLedger')[0]]: section(t, carrier('lootLedger', loot(t, file, creature).data)[1])})
const creatures = row => row.live.sections.lootLedger?.data.rows.map(row => row[0]).sort()

test('histories of two characters that share a record are never joined', async () => {
  const f = account()
  const plain = (t, creature, more) => capture({since: t, at: t + 60, recipes: histories(t + 30, creature, creature), ...more})
  await f.live(plain(T0, 7001))
  await f.live(plain(T0 + 100, 7002))
  assert.deepEqual(creatures((await f.read(T0 + 161)).rows[X]), [7001, 7002], 'one character keeps both files')
  // Another class under the same ID: from here on the record may hold two characters.
  assert.equal(reason(await f.live(plain(T0 + 200, 7003, {job: 'PRIEST'}))), 'identity_conflict')
  assert.ok((await f.live(plain(T0 + 300, 7004))).checkpoint)
  assert.deepEqual(creatures((await f.read(T0 + 361)).rows[X]), [7004])
})

test('each of two known characters keeps its own histories', async () => {
  const f = account()
  await f.live(loginA(T0, {recipes: histories(T0 + 30, 7001, 7001)}))
  // The helper still holds the other character's record.
  await f.live(loginB(T0 + 300, T0 + 20, {recipes: histories(T0 + 30, 7001, 7001)}))
  assert.equal(creatures((await f.read(T0 + 361)).rows[B]), undefined)
  await f.live(loginB(T0 + 400, T0 + 20, {recipes: histories(T0 + 430, 7002, 7002)}))
  const {rows} = await f.read(T0 + 461)
  assert.deepEqual([creatures(rows[X]), creatures(rows[B])], [[7001], [7002]])
})
