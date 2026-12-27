// The daily growth record in real Durable Object storage. Synthetic data only.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {A1, B, B1, X, account, capture, fight, items, save, section} from './namesake-fixture.mjs'

const DAY = 86400, noon = Math.floor(Date.now() / 1000 / DAY) * DAY - 6 * DAY + DAY / 2
const skills = (at, rank) => section(at, {skills: [{name: 'Alchemy', rank, max: 300, kind: 'profession', skillLine: 171}]})
const upload = (at, rank, more = {}) => capture({since: at - 60, at, player: at - 30, level: 60, equip: items('A'), sections: {skills: skills(at - 20, rank)}, ...more})
const growth = (f, at) => f.ask(at, 'character', {view: 'detail', section: 'growth', lang: 'en'})

test('one write when a new day begins, none within a day, and other characters stay apart', async () => {
  const f = account()
  const row = at => f.run({at, meta: 'growth:' + X}).then(rows => rows[0])
  assert.ok((await f.live(upload(noon, 60))).checkpoint)
  const first = await row(noon)
  assert.equal(first.kinds.skill.now[171], 60)
  // Every write counts, also one that changes nothing.
  await f.run({at: noon, sql: "CREATE TABLE writes (k); CREATE TRIGGER count_growth AFTER INSERT ON live_meta WHEN new.k GLOB 'growth:*' BEGIN INSERT INTO writes VALUES (new.k); END"})
  const writes = at => f.run({at, sql: 'SELECT count(*) AS n FROM writes'}).then(([[row]]) => row.n)
  for (const [i, rank] of [65, 74, 80].entries()) await f.live(upload(noon + 600 * (i + 1), rank))
  assert.deepEqual([await row(noon + 3000), await writes(noon + 3000)], [first, 0], 'the record was written again within the day')
  // The answer has today's change before it is saved.
  assert.match(JSON.stringify((await growth(f, noon + 3000)).growth.milestones), /Alchemy reached 75/)
  await f.live(upload(noon + DAY, 90, {combat: [fight('kill', noon + DAY - 300)]}))
  const second = await row(noon + DAY)
  assert.equal(await writes(noon + DAY), 1)
  assert.equal(second.kinds.skill.now[171], 80, 'a finished day keeps its last value')
  assert.equal(second.log.filter(line => line[2] === 'skill').length, 1)
  await f.live(upload(noon + 2 * DAY, 90))
  assert.equal((await row(noon + 2 * DAY)).boss[1084][1], 'Fixture Boss')
  const out = await growth(f, noon + 2 * DAY)
  assert.match(JSON.stringify(out.growth.milestones), /First kill on record: Fixture Boss/)
  // Another character of the account starts its own record.
  const Y = 'aaaaaaaa-cccccccc'
  const saved = save({at: noon + 3 * DAY - 90, player: noon + 3 * DAY - 95, level: 60, extra: {id: Y}})
  await f.save(saved, noon + 3 * DAY - 80)
  await f.live(upload(noon + 3 * DAY, 10, {id: Y}))
  const [mine, other] = await Promise.all([X, Y].map(id => f.run({at: noon + 3 * DAY, meta: 'growth:' + id}).then(rows => rows[0])))
  assert.deepEqual([mine.kinds.skill.now[171], other.kinds.skill.now[171]], [90, 10])
})

test('gear of a second character with the same helper ID is taken out of the first one’s record', async () => {
  const f = account(), record = async (id, at) => (await f.run({at, meta: 'growth:' + id}))[0]
  const login = (day, who, more) => capture({since: noon + day * DAY, at: noon + day * DAY + 60, level: 60, equip: items(who), ...more})
  assert.ok((await f.live(login(0, 'A', {owner: {token: A1}}))).checkpoint)
  assert.ok((await f.live(login(1, 'B'))).checkpoint)
  assert.ok((await f.live(login(2, 'B'))).checkpoint)
  assert.ok((await record(X, noon + 2 * DAY + 60)).worn.includes(2000), 'nothing proved a second character yet')
  assert.ok((await f.live(login(3, 'B', {owner: {token: B1, siblings: [A1]}}))).checkpoint)
  const [first, second] = [await record(X, noon + 3 * DAY + 60), await record(B, noon + 3 * DAY + 60)]
  assert.deepEqual([first.worn.includes(1000), first.worn.some(id => id >= 2000), first.log], [true, false, []])
  assert.ok(second.worn.includes(2000) && !second.worn.includes(1000))
})
