import test from 'node:test'
import assert from 'node:assert/strict'
import {account, capture, section, T0} from './namesake-fixture.mjs'

test('hosted flips read only an archived enchanter class and level, including after restart', async () => {
  const f = account({cold: true})
  const first = 'aaaaaaaa-00000001', second = 'aaaaaaaa-00000002'
  for (const [id, at, job, level] of [[first, T0, 'PRIEST', 54], [second, T0 + 300, 'MAGE', 60]]) {
    const doc = {region: 'US', generation: at * 1000, markets: {}, savedUTC: {},
      characters: [{id, job, level, copper: 10000, faction: 'Alliance'}]}
    assert.equal((await f.save(doc, at))?.rejected, undefined)
    const skills = id === first ? [{name: 'Enchanting', skillLine: 333, rank: 150, kind: 'profession'}] : []
    await f.live(capture({id, at: at + 10, since: at + 5, job, level, sections: {skills: section(at + 7, {skills})}}))
  }
  const d = (await f.ask(T0 + 400, 'vendor_flips', {lang: 'en'})).disenchant
  assert.equal(d?.enchanter.class, 'priest')
  assert.equal(d.enchanter.level, 54)
  assert.ok(!JSON.stringify(d).includes(first))
  assert.equal((await account().ask(T0 + 400, 'vendor_flips', {lang: 'en'})).disenchant, undefined)
})
