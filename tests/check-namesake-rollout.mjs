// Players update the addon before or after a deploy, and a deploy can be rolled back. The last release is the
// reference for both.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {A1, B, B1, T0, X, account, bank, capture, death, fight, items, recipe, save, section} from './namesake-fixture.mjs'

const A = (at, extra) => capture({since: at - 60, at, equip: items('A'), owner: {token: A1}, ...extra})
const tools = ['live_status', 'summary', 'whoami', 'character', 'professions', 'quests', 'talents', 'my_combat', 'gear_upgrades']

test('the last release takes uploads from the new addon and shows nothing of the token', async () => {
  const withToken = account({old: true}), without = account({old: true})
  for (const [f, owner] of [[withToken, {token: A1, siblings: [B1]}], [without, undefined]]) {
    for (let i = 0; i < 4; i++) {
      const at = T0 + 60 + i * 60
      assert.ok((await f.live(capture({since: T0, at, addon: '9.9.9', equip: items('A'), owner, sections: {bank: bank(T0 + 9, 6000)},
        recipes: {Alchemy: recipe(T0 + 9, 'Alchemy', 6100)}, farm: [death('d' + i, at)], combat: [fight('f' + i, at)]}))).checkpoint)
    }
    assert.equal(await f.save(save({at: T0 + 290, player: T0 + 240}), T0 + 300), true)
  }
  for (const name of tools) {
    const [mine, plain] = [await withToken.ask(T0 + 310, name), await without.ask(T0 + 310, name)]
    assert.deepEqual(mine, plain, name)
    assert.doesNotMatch(JSON.stringify(mine) ?? '', new RegExp(A1 + '|' + B1 + '|FLK2:owner'), name)
  }
  // The deploy that follows keeps the same record and learns the owner from the next upload.
  withToken.deploy('current')
  assert.ok((await withToken.live(A(T0 + 500))).checkpoint)
  const {current, rows, history} = await withToken.read(T0 + 501)
  assert.deepEqual([current, Object.keys(rows), history[X].length], [X, [X], 8])
  assert.equal((await withToken.ask(T0 + 502)).identityConflict, undefined)
})

test('after a split the last release resumes either character within the switch wait', async () => {
  for (const job of ['MAGE', 'WARRIOR']) {
    for (const active of ['A', 'B']) {
      for (const next of ['A', 'B']) {
        const f = account(), why = [job, active, 'then', next].join(' ')
        const upload = (who, at) => capture({since: at - 60, at, equip: items(who), level: who === 'A' ? 30 : 34, job: who === 'A' ? 'MAGE' : job,
          owner: {token: who === 'A' ? A1 : B1, siblings: [who === 'A' ? B1 : A1]}, farm: [death('farm' + who + at, at)]})
        assert.ok((await f.live(upload('A', T0 + 60))).checkpoint)
        assert.equal(await f.save(save({at: T0 + 80, player: T0}), T0 + 81), true)
        assert.ok((await f.live(upload('B', T0 + 400))).checkpoint)
        if (active === 'A') assert.ok((await f.live(upload('A', T0 + 700))).checkpoint)
        const before = await f.read(T0 + 701)
        assert.deepEqual([before.current, Object.keys(before.rows).sort()], [active === 'A' ? X : B, [X, B]], why)

        f.deploy('released')
        for (const name of tools) await f.ask(T0 + 710, name)
        let resumed, last
        for (let at = T0 + 800; at < T0 + 1400 && resumed === undefined; at += 15) {
          last = await f.live(upload(next, at))
          if (last?.checkpoint) resumed = at - T0 - 800
        }
        // The last release never accepted a second character of another class, split or not.
        const control = account({old: true})
        await control.live(upload('A', T0 + 60))
        const known = next === 'A' || !!(await control.live(upload('B', T0 + 400)))?.checkpoint
        assert.equal(known, next === 'A' || job === 'MAGE', why)
        if (known) assert.equal(resumed, active === 'A' ? 0 : 180, why)
        else assert.equal(resumed, undefined, why)
        for (const name of tools) await f.ask(T0 + 1500, name)
        assert.equal((await f.read(T0 + 1501)).current, known || active === 'A' ? X : B, why)

        // The fixed release comes back. Each character continues in its own record. What the last release filed under
        // the wrong one is withdrawn.
        f.deploy('current')
        assert.ok((await f.live(upload(next, T0 + 1600))).checkpoint, why)
        assert.equal((await f.read(T0 + 1601)).current, next === 'A' ? X : B, why)
        const other = next === 'A' ? 'B' : 'A'
        assert.ok((await f.live(upload(other, T0 + 1900))).checkpoint, why)
        const {current, rows, history} = await f.read(T0 + 1901)
        assert.deepEqual([current, Object.keys(rows).sort()], [other === 'A' ? X : B, [X, B]], why)
        assert.ok(rows[X].live.sections.equip.data.items.every(([, id]) => id < 2000), why)
        assert.ok(rows[B].live.sections.equip.data.items.every(([, id]) => id >= 2000), why)
        assert.ok(history[X].every(key => key.startsWith('farmA')), why + ' ' + history[X])
        assert.ok(history[B].every(key => key.startsWith('farmB')), why + ' ' + history[B])
        assert.ok(history[X].includes('farmA' + (T0 + 60)), 'proven history stays')
      }
    }
  }
})
