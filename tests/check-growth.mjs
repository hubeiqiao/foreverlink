// Growth over time: the server's small daily record, the milestones and the charts. Synthetic data only.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {dropGrowth, foldGrowth, newKinds} from '../server/growth-record.mjs'
import {goldByDay} from '../server/visuals.mjs'
import catalog from '../data/legacy-challenges.json' with {type: 'json'}

const {challenges} = catalog
const DAY = 86400, now = 1796400000, id = 'fixture-owner'
const date = at => new Date(at * 1000).toISOString().slice(0, 10)
const carrierKey = kind => ('!FLK2:' + kind).padEnd(121, '_')
const db = {names: {bosses: {}, instances: {}, factions: {}}, quests: {}, npcs: {}, items: {90001: {n: 'Oak Helm', zn: '橡木头盔'}, 90002: {n: 'Ash Blade', zn: '灰烬之刃'}}}

// One capture of the character at one time.
function state(at, {level = 60, money = 100000, itemLevel = 50, items = [[1, 90001]], smith = 200, standing = 5, value = 4000, onyxia = 0, quests = 500, sections = {}, ledger, extra = {}} = {}) {
  const meta = {eventTime: at, lineTime: at, observedAt: at, source: 'general.log'}, put = data => ({...meta, data})
  const parts = ledger && JSON.stringify({file: 7, ...ledger}).match(/.{1,500}/gs), key = carrierKey('timeLedger')
  return projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: at, heartbeat: {at, gameRunning: true}, characters: {[id]: {
    sections: {
      player: put({name: 'Oak', level, money}), equip: put({items: items.map(([slot, item]) => [slot, item, 0, 1, 1])}), stats: put({itemLevel: {equipped: itemLevel, overall: itemLevel}}),
      skills: put({skills: [{name: 'Blacksmithing', rank: smith, max: 300, skillLine: 164, kind: 'profession'}]}),
      rep: put({factions: [{id: 529, name: 'Argent Dawn', standing, label: 'x', value, min: 3000, max: 9000}]}),
      statistics: put({rows: [[1098, onyxia], [98, quests]]}), ...sections}, client: put({version: '0.4.71'}),
    ...(parts ? {recipes: {[key]: {...meta, data: {profession: key, count: parts.length, recipes: parts.map(name => ({name}))}}}} : {}), ...extra}}})
}
const row = doc => doc.characters[id]
const ask = (args, live, more = {}, at = now) => callTool(resolveTool('character', {view: 'detail', section: 'growth', ...args}), {view: 'detail', section: 'growth', lang: 'en', ...args}, {...assembleState(null, live), db, ...more}, at).structuredContent
const story = out => out.growth.milestones.map(({date, after, kind, what}) => [date, after ?? null, kind, what])

const first = state(now - 3 * DAY)
const second = state(now - 60, {money: 250000, itemLevel: 52.4, items: [[1, 90001], [16, 90002]], smith: 226, standing: 6, value: 9100, onyxia: 1, quests: 512})
const start = foldGrowth(null, row(first), null, [], now)

test('a level 60 sees dated gear, boss, profession and reputation steps, and then against now', () => {
  const out = ask({}, second, {growth: start}), when = date(now - 60), before = date(now - 3 * DAY)
  assert.deepEqual(story(out).sort((a, b) => a[2] < b[2] ? -1 : 1), [
    [when, before, 'boss', "First kill: Onyxia (Onyxia's Lair)"],
    [when, before, 'gear', 'First seen wearing Ash Blade (main hand)'],
    [when, before, 'profession', 'Blacksmithing reached 225'],
    [when, before, 'reputation', 'Argent Dawn: Friendly → Honored']])
  assert.deepEqual(out.growth.thenAndNow.rows.map(row => [row.what, row.then, row.now]),
    [['Gold', '10g', '25g'], ['Item level', 50, 52.4], ['Blacksmithing', 200, 226], ['Quests completed', 500, 512]])
  assert.equal(out.growth.thenAndNow.reputation[0].gained, 5100)
  assert.equal(out.growth.covers.dailyRecordSince, new Date((now - 3 * DAY) * 1000).toISOString())
  assert.ok(story(ask({lang: 'zh', section: '成长'}, second, {growth: start})).some(row => row[3] === '首次击杀 奥妮克希亚（奥妮克希亚的巢穴）'))
  assert.doesNotMatch(JSON.stringify(out), /achievement|成就/i)
})

test('the first day invents no past: nothing is a milestone and the answer says when to come back', () => {
  for (const growth of [null, foldGrowth(null, row(second), null, [], now)]) {
    const out = ask({}, second, {growth})
    assert.deepEqual([out.growth.milestones, out.growth.thenAndNow, out.visual], [[], undefined, undefined])
    assert.equal(out.growth.status, 'unknown')
    assert.match(out.growth.needs, /starts with this character/)
  }
  // Local mode keeps no record and says so.
  assert.match(ask({}, second).growth.covers.dailyRecord, /local mode/)
})

test('a new level 20 sees level-ups and gold by day from the play ledger, and the missing days stay missing', () => {
  const day = Math.floor(now / DAY), first = (day - 4) * 24
  const levels = Array.from({length: 10}, (_, i) => `${11 + i},${(i + 1) * 7200},3600`).join(';')
  const ledger = {since: first * 3600, first, rows: '0,1,20,3600,0,4000,0,1000,5000', places: 'm1434 Fixture Vale', quests: '', levels, gold: '0,5000,0,0,0,0,0,0,5000,3;2,0,0,0,0,0,0,0,-2000,1;4,1,0,0,0,0,0,0,12000,2'}
  const live = state(now - 60, {level: 20, ledger})
  const out = ask({}, live, {growth: null})
  assert.deepEqual(story(out).filter(line => line[2] === 'level').map(line => line[3]), ['Reached level 20'])
  const [level, gold] = out.visual.charts
  assert.deepEqual([level.as, level.rows.length, level.rows.at(-1)[1]], ['line', 10, 20])
  assert.deepEqual([gold.as, gold.rows], ['bar', [[date((day - 4) * DAY), 0.5], [date((day - 2) * DAY), -0.2], [date(day * DAY), 1.2]]])
  assert.deepEqual(goldByDay(row(state(now)), now), [])
})

test('a value seen for the first time later, a swap back and an unread section are no growth', () => {
  const later = structuredClone(row(second))
  later.sections.rep.data.factions.push({id: 530, name: 'Hidden', standing: 7})
  later.sections.equip.data.items = [[1, 90001]]
  delete later.sections.skills
  const next = foldGrowth(foldGrowth(start, row(second), null, [], now), later, null, [], now)
  assert.equal(next.log.filter(line => line[2] === 'rep').length, 1)
  assert.equal(next.log.filter(line => line[2] === 'gear').length, 1)
  assert.equal(next.kinds.skill.now[164], 226, 'an unread profession keeps its last value')
  // A lifetime count that was never read says nothing about the first kill.
  const unread = structuredClone(row(first))
  delete unread.sections.statistics
  assert.equal(foldGrowth(foldGrowth(null, unread, null, [], now), row(second), null, [], now).log.filter(line => line[2] === 'kill').length, 0)
})

test('the record stays small after a year of play', () => {
  let record = null
  for (let i = 0; i < 365; i++) {
    const at = now + i * DAY
    record = foldGrowth(record, row(state(at, {items: Array.from({length: 17}, (_, slot) => [slot === 3 ? 18 : slot + 1, 100000 + i * 20 + slot]), smith: 1 + i % 300, standing: 1 + i % 8, money: 1e9 + i})), null, [[i, 'Fixture Boss Of Some Length', at]], at)
  }
  assert.equal(record.days.length, 180)
  assert.ok(JSON.stringify(record).length < 40000, String(JSON.stringify(record).length))
})

test('time that may belong to a namesake is taken back', () => {
  const grown = foldGrowth(start, row(second), null, [], now)
  const kept = dropGrowth(grown, at => at > now - DAY)
  assert.deepEqual([kept.log, kept.days.length, kept.kinds.skill.now[164], kept.kinds.kill.now[1098]], [[], 1, 200, 0])
  assert.equal(dropGrowth(grown, () => true), null)
})

test('a clock from the future cannot fill the record or write on every upload', () => {
  const broken = row(state(now + 9 * DAY))
  assert.equal(foldGrowth(null, broken, null, [], now), null)
  assert.deepEqual(newKinds(null, broken, null, now), [])
})

test('progress points to growth, and a player without a ledger gets steps instead', () => {
  const ledger = {since: now - DAY, first: Math.floor((now - DAY) / 3600), rows: '0,1,20,3600,0,4000,0,1000,5000', places: 'm1434 Fixture Vale', quests: '', levels: '', gold: ''}
  assert.match(ask({section: 'progress'}, state(now - 60, {ledger})).progress.more, /"section":"growth"/)
  assert.equal(ask({section: 'progress'}, second).progress.more, undefined)
  assert.ok(ask({}, second, {growth: start}).playerSteps)
})

test('attunements, PvP rank and Legacy challenges are dated milestones', () => {
  const pvp = (at, rank) => ({pvp: {eventTime: at, lineTime: at, observedAt: at, source: 'general.log', data: {rank}}})
  const saved = (at, percent) => ({characters: [{id, context: {saved_at: {attune: new Date(at * 1000).toISOString()},
    attune: [{id: 'T06', name: 'Fixture Key', nameZh: '样例钥匙', percent, group: 'DUNGEON', next: []}, {id: 'T07', name: 'Old Key', percent: 100, group: 'DUNGEON', next: []}]}}]})
  const old = now - 3 * DAY, {id: challenge} = challenges[0]
  const legacy = {legacyChallenges: {...pvp(now - 60, 0).pvp, data: {items: [{id: challenge, completed: true, date: 20261015, accountWide: false, wasEarnedByMe: true}]}}}
  const growth = foldGrowth(null, row(state(old, {sections: pvp(old, 4)})), saved(old, 60).characters[0], [], now)
  const live = state(now - 60, {sections: {...pvp(now - 60, 5), ...legacy}})
  const read = lang => callTool(resolveTool('character', {view: 'detail', section: 'growth'}), {view: 'detail', section: 'growth', lang},
    {...assembleState(saved(now - 120, 100), live), db, growth}, now).structuredContent
  const found = kind => story(read('en')).filter(line => line[2] === kind)
  assert.deepEqual(found('pvp'), [[date(now), date(old), 'pvp', 'PvP rank 5']])
  assert.deepEqual(found('attunement'), [[date(now), date(old), 'attunement', 'Attunement done: Fixture Key']], 'one that was already done is no milestone')
  assert.deepEqual(found('legacy').map(line => line.slice(0, 3)), [['2026-10-15', null, 'legacy']])
  assert.match(found('legacy')[0][3], /^Legacy challenge: ./)
  const zh = story(read('zh')).map(line => line[3]).join('\n')
  assert.match(zh, /PvP 军衔达到 5/)
  assert.match(zh, /完成开门任务：样例钥匙/)
  assert.match(zh, /传承挑战：/)
  assert.match(JSON.stringify(read('en').growth.notes), /unverified for Forever/)
})

test('a dungeon run is one line per day, and a proven first kill keeps its own', () => {
  const kills = Array.from({length: 9}, (_, i) => ({kind: 'encounter', id: 9000 + i, encounter: 'Guard ' + i, success: true, eventTime: now - 2 * DAY + i * 60}))
  const combat = {encounters: [...kills, {...kills[0], id: 9100, encounter: 'Lone Guard', eventTime: now - DAY}]}
  const bosses = lang => story(ask({lang}, second, {growth: start, combat})).filter(row => row[2] === 'boss').map(row => row[3])
  assert.deepEqual(bosses('en'), ["First kill: Onyxia (Onyxia's Lair)", 'First kill on record: Lone Guard', 'First kill on record: Guard 8, Guard 7, Guard 6, Guard 5 and 5 more'])
  assert.deepEqual(bosses('zh').slice(1), ['有记录以来首次击杀 Lone Guard', '有记录以来首次击杀 Guard 8、Guard 7、Guard 6、Guard 5 等，共 9 场'])
})
