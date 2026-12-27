// Charts in answers: final values, only where they help, and never at the cost of the answer. Synthetic data only.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {fixture} from './eval/fixture.mjs'
import {assembleState, callTool, mergeMarket} from '../server/mcp-core.mjs'
import {normalizeArguments, resolveTool, tools} from '../server/tool-query.mjs'
import {HINT, makeChart, visualFor} from '../server/visuals.mjs'
import {projectLive} from '../server/live-schema.mjs'

const now = 1796400000, DAY = 86400
const f = fixture(now)
f.live.characters[f.id].sections.rep.data.factions.push(...[[1, 100, 0, 3000], [2, 2900, 0, 3000], [3, 4000, 3000, 9000]].map(([id, value, min, max]) =>
  ({id: 90010 + id, name: 'Watch ' + id, value, min, max, standing: min ? 5 : 4})))
f.live.characters[f.id].sections.skills = {...f.live.characters[f.id].sections.player, data: {skills: [
  {name: 'Alchemy', rank: 150, max: 225, skillLine: 171, kind: 'profession'}, {name: 'Fishing', rank: 75, max: 150, skillLine: 356, kind: 'profession'}]}}
f.snapshot.characters[0].context.attune.push({id: 'T06', name: 'Fixture Key', nameZh: '样例钥匙', percent: 60, group: 'DUNGEON', next: []})
const base = assembleState(f.snapshot, f.live, f.db, {farm: f.live.farm, combat: f.live.combat})
const demo = JSON.parse(readFileSync(new URL('../demo/character.json', import.meta.url), 'utf8'))
const sample = assembleState(demo.snapshot, mergeMarket(demo.live, demo.market), demo.db, {farm: demo.live.farm, combat: demo.live.combat})
const call = (tool, args, input = base, at = now, renderCard = false) => {
  const normal = normalizeArguments(tool, args)
  return callTool(resolveTool(tool, normal), normal, input, at, {renderCard})
}
const size = value => Buffer.byteLength(JSON.stringify(value))

test('reputations, attunements and professions come as progress bars with final numbers', () => {
  const standing = call('journal', {view: 'standing', lang: 'en'}).structuredContent.visual
  assert.equal(standing.hint, HINT)
  assert.equal(standing.charts[0].as, 'progress')
  assert.deepEqual(standing.charts[0].rows[0].slice(2), [2900, 3000], 'the closest to the next rank comes first')
  const attune = call('journal', {view: 'attunements', lang: 'zh'}).structuredContent.visual.charts[0]
  assert.deepEqual(attune.rows.map(row => row[1]).sort(), [25, 60])
  assert.match(attune.title, /未经无限服验证/)
  assert.deepEqual(call('character', {view: 'detail', section: 'skills', lang: 'en'}).structuredContent.visual.charts[0].rows, [['Alchemy', 150, 225], ['Fishing', 75, 150]])
})

test('farm places and net worth come as bars', () => {
  assert.deepEqual(call('activity', {view: 'farm'}, sample, demo.now).structuredContent.visual.charts[0].rows.length, 3)
  assert.equal(call('economy', {view: 'wealth'}, sample, demo.now).structuredContent.visual.charts[0].rows[0][0], 'cash')
})

test('a price line needs three days with a price, and a later page has no chart', () => {
  const days = n => ({series: {faction: {days: Array.from({length: n}, (_, i) => ({day: new Date((now + i * DAY) * 1000).toISOString(), lowest: i === 1 ? null : 12345}))}}})
  const chart = visualFor('price_history', days(5), null, {lang: 'en'}, now).charts[0]
  assert.deepEqual([chart.as, chart.rows.length, chart.rows[0][1]], ['line', 4, 1.23])
  assert.equal(visualFor('price_history', days(3), null, {lang: 'en'}, now), undefined)
  assert.equal(visualFor('price_history', days(5), null, {lang: 'en', offset: 20}, now), undefined)
})

test('one-number answers, compact answers, cards and boards get no chart', () => {
  for (const [tool, args, card] of [['economy', {view: 'price', item: '2453'}], ['economy', {view: 'history', item: '2453', days: 1}], ['economy', {view: 'inventory', item: '2453'}],
    ['economy', {view: 'craft'}], ['economy', {view: 'flips'}], ['character', {view: 'status'}], ['character', {view: 'detail', section: 'location'}],
    ['journal', {view: 'news'}], ['character_card', {view: 'overview'}, true]]) {
    assert.equal(call(tool, args, base, now, card).structuredContent.visual, undefined, JSON.stringify(args))
  }
})

test('charts add little, hold no empty values, and every answer stays under its limit', () => {
  for (const [input, at] of [[base, now], [sample, demo.now]]) for (const {name, inputSchema} of tools) for (const view of inputSchema.properties.view?.enum ?? []) {
    const result = call(name, {view, lang: 'zh', ...(view === 'detail' ? {section: 'skills'} : {})}, input, at, name === 'character_card')
    assert.ok(size(result) <= 48 * 1024, view)
    const {visual, ...rest} = result.structuredContent
    if (!visual) continue
    // Read last, the charts became a table in ChatGPT.
    assert.ok(Object.keys(result.structuredContent).slice(0, 3).includes('visual'), 'charts come before the values')
    assert.doesNotMatch(JSON.stringify(visual), /null|undefined|NaN/)
    // Text and structured content both carry the chart.
    const added = size(result) - size({content: [{type: 'text', text: JSON.stringify(rest)}], structuredContent: rest})
    assert.ok(added < 1500, name + '/' + view + ' ' + added)
    if (process.env.SIZES) console.log(name, view, size(result) - added, '+' + added)
  }
})

// The views that need a history of their own, asked through the same tools a player uses.
const id = 'fixture-owner', iso = at => new Date(at * 1000).toISOString(), today = Math.floor(now / DAY)
const meta = {eventTime: now - 60, lineTime: now - 60, observedAt: now - 60, source: 'general.log'}
const carrier = (kind, body) => {
  const profession = ('!FLK2:' + kind).padEnd(121, '_'), parts = JSON.stringify({file: 7, ...body}).match(/.{1,500}/gs)
  return {[profession]: {...meta, data: {profession, count: parts.length, recipes: parts.map(name => ({name}))}}}
}
const player = (recipes = {}, sections = {}, more = {}) => assembleState(null, projectLive({version: 1, generation: 1, currentCharacter: id, updatedAt: now - 30,
  heartbeat: {at: now - 10, gameRunning: true}, characters: {[id]: {sections: {player: {...meta, data: {name: 'Oak', level: 21, xp: 3000, xpMax: 25200}}, ...sections},
    client: {...meta, data: {version: '0.4.77'}}, recipes}}}), {names: {}, quests: {}, npcs: {}, items: {}}, more)
const chartOf = (tool, args, input) => call(tool, {lang: 'en', ...args}, input).structuredContent.visual?.charts
const firstHour = (today - 29) * 24
// One entry per day in copper: 12,345 is 1.23 gold.
const ledger = days => carrier('timeLedger', {since: firstHour * 3600, first: firstHour, rows: '0,1,20,3600,0,4000,0,0,5000;1,2,20,3600,0,9000,0,0,12000',
  places: 'm1434 Fixture Vale;m1453 Fixture City', quests: '', levels: '', gold: days.map(([day, net]) => `${day},${net},0,0,0,0,0,0,${net},1`).join(';')})

test('income by day is in gold, oldest first, and leaves out days without a record', () => {
  const [chart, ...rest] = chartOf('economy', {view: 'income'}, player(ledger([[20, 12345], [22, -5000], [29, 1000000]])))
  assert.deepEqual([chart.as, chart.columns, rest], ['bar', ['day', 'gold'], []])
  assert.deepEqual(chart.rows, [[20, 1.23], [22, -0.5], [29, 100]].map(([day, gold]) => [iso((today - 29 + day) * DAY).slice(0, 10), gold]))
  assert.equal(chartOf('economy', {view: 'income'}, player(ledger([[20, 1], [22, 1]]))), undefined)
})

test('Journalator days are drawn alone, oldest first', () => {
  const out = {by_day: [[now, 20000], [now - DAY, -5000], [now - 3 * DAY, 14300]].map(([at, net_copper]) => ({day: iso(at), net_copper}))}
  const state = player(ledger([[1, 1], [2, 2], [3, 3]])).live.characters[id]
  assert.deepEqual(visualFor('income', out, state, {lang: 'en'}, now).charts[0].rows.map(row => row[1]), [1.43, -0.5, 2])
})

test('price history draws one line per house in gold', () => {
  const rows = add => Array.from({length: 31}, (_, i) => [today - 30 + i, 10000 + add + i * 100, null, 5])
  const input = assembleState({characters: [{id}], markets: {}}, {currentCharacter: id, characters: {[id]: {sections: {}}}, priceHistory: {[id]: {faction: {2453: rows(0)}, neutral: {2453: rows(5000)}}}})
  const charts = chartOf('economy', {view: 'history', item: '2453', days: 31}, input)
  assert.deepEqual(charts.map(chart => [chart.as, chart.title, chart.rows.length]), [['line', 'Lowest price: faction house', 31], ['line', 'Lowest price: neutral house', 31]])
  assert.deepEqual([charts[0].rows[0], charts[0].rows.at(-1), charts[1].rows[0][1]], [[iso((today - 30) * DAY).slice(0, 10), 1], [iso(now).slice(0, 10), 1.3], 1.5])
})

test('boss health runs from the oldest wipe to the newest, for one boss at one difficulty', () => {
  const pull = (at, boss, difficulty, success = false) => ({id: boss, key: [boss, difficulty, at].join(':'), encounter: 'Boss ' + boss, instance: 'Fixture Raid', instanceID: 409, difficulty,
    start: at - 100, eventTime: at, duration: 100, damage: 1000, petDamage: 0, deaths: 0, abilities: [], success})
  const wipes = [[now - 3000, 700, 9, 43.3], [now - 2600, 701, 9, 70], [now - 2200, 700, 9, 12.5], [now - 1800, 700, 4, 5], [now - 900, 700, 9, 30]]
  const health = carrier('bossHealth', {since: now - 5000, rows: wipes.map(([at, boss, difficulty, left]) => [at, boss, difficulty, 11502, left].join()).join(';')})
  const input = player(health, {}, {combat: {id, encounters: [...wipes.map(([at, boss, difficulty]) => pull(at, boss, difficulty)), pull(now - 100, 700, 9, true)]}})
  const [chart] = chartOf('combat', {view: 'encounters'}, input)
  assert.deepEqual([chart.as, chart.title], ['line', 'Boss health left at each wipe: Boss 700'])
  assert.deepEqual(chart.rows, [[now - 3000, 43.3], [now - 2200, 12.5], [now - 900, 30]].map(([at, left]) => [iso(at).slice(0, 16).replace('T', ' '), left]))
})

test('honor per hour counts match and queue time, and a battleground with an unmeasured match is left out', () => {
  const match = (map, minutes, honor) => ({map, startedAt: now - 7200, endedAt: now - 7200 + minutes * 60, queueSeconds: 120, durationSeconds: minutes * 60, result: 'win', honorableKills: 20,
    ...(honor === null ? {honorGained: 0} : {honorGained: honor, honorChange: honor})})
  const pvp = matches => player({}, {pvp: {...meta, data: {rank: 6, matches}}})
  const known = [match('Warsong Gulch', 18, 300), match('Warsong Gulch', 38, 200), match('Arathi Basin', 28, 500)]
  assert.deepEqual(chartOf('character', {view: 'pvp'}, pvp([...known, match('Alterac Valley', 28, null)]))[0].rows, [['Warsong Gulch', 500, 2], ['Arathi Basin', 1000, 1]])
  assert.equal(chartOf('character', {view: 'pvp'}, pvp([known[0], match('Arathi Basin', 28, null)])), undefined)
})

test('progress draws experience per hour by place, and gold where no experience is left to gain', () => {
  const progress = c => chartOf('character', {view: 'detail', section: 'progress'}, c)
  assert.deepEqual(progress(player(ledger([])))[0], {as: 'bar', title: 'Experience per hour', columns: ['place', 'XP'], rows: [['Fixture City', 9000], ['Fixture Vale', 4000]]})
  const sixty = carrier('timeLedger', {since: firstHour * 3600, first: firstHour, rows: '0,1,60,3600,0,0,0,0,5000;1,2,60,1800,0,0,0,0,12345', places: 'm1434 Fixture Vale;m1453 Fixture City', quests: '', levels: '', gold: ''})
  const [chart] = progress(player(sixty))
  assert.equal(chart.title, 'Gold per hour')
  assert.deepEqual(Object.fromEntries(chart.rows), {'Fixture Vale': 0.5, 'Fixture City': 2.47})
})

test('the farm columns are gold, not copper: 60,000 copper is 6 gold', () => {
  const events = (zone, start, copper) => [{key: 'z' + zone, kind: 'location', eventTime: start, data: {zone, mapID: start}},
    ...[300, 900, 1500].map((offset, i) => ({key: zone + i, kind: 'moneyLoot', eventTime: start + offset, data: {copper: copper / 3}}))]
  const farm = {id, events: [...events('Fixture Vale', now - 9000, 30000), ...events('Fixture Hills', now - 7200, 60000), {key: 'end', kind: 'location', eventTime: now - 5400, data: {zone: 'Fixture City', mapID: 3}}]}
  const result = call('activity', {view: 'farm', lang: 'en'}, player({}, {}, {farm})).structuredContent
  const [chart] = result.visual.charts, hills = chart.rows.find(row => row[0] === 'Fixture Hills')
  const zone = result.zones.find(row => row.zone === 'Fixture Hills')
  assert.deepEqual(hills, ['Fixture Hills', zone.goldPerHour.ah, zone.goldPerHour.vendor])
  assert.equal(hills[1], 60000 / 10000 / (zone.minutes / 60))
})

test('the chart of paying crafts reads coins as silver and needs three crafts', () => {
  const columns = ['name', 'house', 'netPerUnit', 'profitPerDay', 'unitsPerDay', 'make'], row = (net, day) => ['Pie', 'neutral', net, day, 1.5, 2]
  const list = {columns, rows: [row('1g2s50c', '2g'), row('5s', '10s5c'), row('-1s50c', '40c')]}
  assert.deepEqual(makeChart(list, 'en').charts[0].rows.map(r => r.slice(1)), [[200, 102.5, 1.5, 2, 'neutral'], [10.1, 5, 1.5, 2, 'neutral'], [0.4, -1.5, 1.5, 2, 'neutral']])
  assert.equal(makeChart({columns, rows: list.rows.slice(1)}, 'en'), undefined)
  assert.equal(makeChart(undefined, 'en'), undefined)
})
