import assert from 'node:assert/strict'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import demo from '../demo/worker.mjs'
import {feedbackInput} from '../server/feedback.mjs'
import {localUsage} from '../server/local-usage.mjs'
import {metricRoute, toolNames, tools} from '../server/tool-query.mjs'
import {accountHash, clientFamily, latencyBucket, returnsToCount, startMetric, utcDay} from '../server/usage-metrics.mjs'
import {aggregateReport, formatReport, readCloudUsage, uploadReportSql, pullAccountSql, hintSql, returnSql} from '../server/usage-report.mjs'
import {reserveFeedback, UsageStore} from '../server/usage-store.mjs'
import {dispatchMcp} from '../server/worker.mjs'

const report = {kind: 'missing_data', tool: 'character', view: 'detail', message: 'The requested section was unavailable.'}
const day = utcDay(Date.parse('2026-12-12T00:00:00Z'))
const syntheticSalt = 'fixture salt for testing only'.padEnd(32, '.')
const request = (name, args) => ({jsonrpc: '2.0', id: 'fixture', method: 'tools/call', params: {name, arguments: args}})
const post = body => new Request('https://fixture.example/mcp', {method: 'POST', body: JSON.stringify(body)})

test('feedback exposes four fields, rejects invalid input and works in the storage-free demo', async () => {
  const descriptor = tools.at(-1)
  assert.deepEqual(Object.keys(descriptor.inputSchema.properties).sort(), ['kind', 'message', 'tool', 'view'])
  assert.deepEqual(descriptor.inputSchema.properties.tool.enum, tools.map(tool => tool.name))
  assert.equal(descriptor.annotations.readOnlyHint, false)
  assert.deepEqual(feedbackInput(report, toolNames), report)
  for (const args of [{...report, other: 'fixture'}, {...report, message: '😀'.repeat(501)}, {...report, message: '  '},
    {...report, kind: 'other_data'}, {...report, view: 'v'.repeat(41)}, {...report, tool: 'fixture'},
    {...report, message: 'The token is Bearer synthetic-test-credential'}, {...report, message: 'Contact fixture@example.invalid'},
    {...report, message: 'Client at 192.0.2.1'}, {...report, message: '\u001b[2J'}, {...report, view: null}]) {
    assert.equal(feedbackInput(args, toolNames), null)
  }
  assert.equal(feedbackInput({...report, message: 'FixtureName has stale data.'}, toolNames, 'FixtureName'), null)
  assert.ok(feedbackInput({...report, message: '😀'.repeat(500)}, toolNames))
  const demoEnv = new Proxy({}, {get: (_target, prop) => { assert.equal(prop, 'DEMO_MODE'); return '1' }})
  const accepted = await demo.fetch(post(request('send_feedback', report)), demoEnv)
  assert.match((await accepted.json()).result.content[0].text, /without saving/)
  const invalid = await demo.fetch(post(request('send_feedback', {...report, message: 'x'.repeat(501)})), demoEnv)
  assert.equal((await invalid.json()).error.code, -32602)
})

test('feedback quotas are atomic across local instances and reset at UTC midnight', async () => {
  const kv = new Map()
  kv.put = kv.set
  for (let i = 0; i < 10; i++) assert.ok(reserveFeedback(kv, day))
  assert.equal(reserveFeedback(kv, day), false)
  assert.ok(reserveFeedback(kv, day + 1))

  const dir = await mkdtemp(join(tmpdir(), 'foreverlink-feedback-'))
  try {
    const stores = [localUsage(dir), localUsage(dir)]
    const row = {...report, serverVersion: '1.0.0', timestamp: new Date().toISOString()}
    const outcomes = await Promise.all(Array.from({length: 14}, (_, i) => stores[i % 2].feedback({...row, message: `Issue ${i}`})))
    assert.equal(outcomes.filter(Boolean).length, 10)
    const file = join(dir, 'feedback.jsonl')
    let saved = []
    for (let i = 0; saved.length < 10 && i < 50; i++) {
      await delay(10)
      const content = await readFile(file, 'utf8').catch(() => '')
      saved = content.trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
    }
    assert.equal(saved.length, 10)
    assert.equal(new Set(saved.map(record => record.accountHash)).size, 1)
    assert.match(saved[0].accountHash, /^[\da-f]{64}$/)
    assert.deepEqual(Object.keys(saved[0]).sort(), Object.keys({...row, accountHash: ''}).sort())
  } finally { await rm(dir, {recursive: true, force: true}) }
})

test('call metrics resolve routes and omit arguments and results, while a failed sink leaves the call intact', async () => {
  assert.deepEqual(metricRoute('character', {}), {tool: 'character', view: 'detail'})
  assert.deepEqual(metricRoute('summary', {}), {tool: 'summary', view: 'overview'})
  assert.deepEqual(metricRoute('fixture-secret', {view: 'fixture-view'}), {tool: 'unknown', view: '-'})
  assert.deepEqual(metricRoute('character', {view: 'fixture-view'}), {tool: 'character', view: '-'})
  assert.deepEqual(metricRoute('send_feedback', {view: 'fixture-view'}), {tool: 'send_feedback', view: '-'})
  assert.deepEqual(['ChatGPT/1', 'Claude Desktop', 'Fixture', 'Cursor/2.1', 'gemini-cli', 'Le Chat', 'Visual Studio Code'].map(clientFamily),
    ['chatgpt', 'claude', 'other', 'cursor', 'gemini', 'mistral', 'copilot'])
  assert.equal(latencyBucket(49), 50)
  const first = await accountHash(syntheticSalt, 'fixture-account', `usage:${day}`)
  assert.equal(await accountHash(syntheticSalt, 'fixture-account', `usage:${day}`), first)
  assert.notEqual(await accountHash(syntheticSalt, 'fixture-account', `usage:${day + 1}`), first)
  assert.notEqual(await accountHash(syntheticSalt, 'fixture-account', 'feedback'), first)

  const result = {content: [{type: 'text', text: 'synthetic result é'}]}
  const live = (callTool) => ({LIVE: {idFromName: value => value, get: () => ({callTool})}})
  const rows = []
  const tasks = []
  const write = row => { rows.push(row); throw Error('synthetic write failure') }
  const message = request('character', {view: 'detail', item: 'synthetic input'})
  const dispatch = (rpc, callTool, pullExpired = false) => {
    const metric = startMetric(rpc.params.name, rpc.params.arguments, 'claude', write, pending => tasks.push(pending))
    if (pullExpired) metric.timedOut(pullExpired === 'saved')
    return dispatchMcp(rpc, 'https://fixture.example', live(callTool), undefined, undefined, {metric})
  }
  assert.deepEqual((await (await dispatch(message, () => result)).json()).result, result)
  assert.deepEqual((await (await dispatch(message, () => result, true)).json()).result, result)
  assert.deepEqual((await (await dispatch(message, () => result, 'saved')).json()).result, result)
  assert.equal((await (await dispatch(message, () => { throw new DOMException('fixture', 'TimeoutError') })).json()).error.code, -32602)
  assert.equal((await (await dispatch(request('synthetic name', {view: 'synthetic view'}), () => result)).json()).error.code, -32602)
  await Promise.all(tasks)
  assert.deepEqual(rows.map(({outcome, tool, view, resultBytes}) => [outcome, tool, view, resultBytes]), [
    ['ok', 'character', 'detail', Buffer.byteLength(JSON.stringify(result))],
    ['timeout', 'character', 'detail', Buffer.byteLength(JSON.stringify(result))],
    ['saved', 'character', 'detail', Buffer.byteLength(JSON.stringify(result))],
    ['timeout', 'character', 'detail', 0], ['-32602', 'unknown', '-', 0],
  ])
  assert.equal(rows[4].invalidReason, 'tool_or_view')
  await dispatch(request('economy', {view: 'inventory', item: '', id: 'synthetic-id'}), () => result)
  await dispatch(request('character', {view: 'detail', id: 'synthetic-id'}), () => { throw Error('Unknown character id "synthetic-id"') })
  await Promise.all(tasks)
  assert.deepEqual(rows.slice(5).map(row => row.invalidReason), ['item', 'character_id'])
  assert.doesNotMatch(JSON.stringify(rows), /synthetic/)
})

test('authenticated report formats synthetic daily counts, histograms, errors and feedback', async () => {
  const account = 'a'.repeat(32)
  const token = 'synthetic-cloud-api-token'
  const namespace = 'b'.repeat(32)
  const endpoints = []
  const data = await readCloudUsage({account, token, days: 2, last: day, fetcher: async (url, init) => {
    endpoints.push(url)
    assert.equal(new URL(url).origin, 'https://api.cloudflare.com')
    assert.equal(init.headers.Authorization, `Bearer ${token}`)
    assert.equal(init.redirect, 'error')
    if (!init.body) return Response.json({success: true, result: [
      {class: 'CloudUsage', script: 'foreverlink-staging', id: 'c'.repeat(32)},
      {class: 'CloudUsage', script: 'foreverlink-cloud', id: namespace},
    ]})
    const {queries, durable_object_name: name, jurisdiction} = JSON.parse(init.body)
    assert.equal(name, 'usage')
    assert.equal(jurisdiction, 'none')
    if (queries.length === 1 && queries[0].sql.includes('FROM daily_uploads')) {
      assert.equal(queries[0].sql, uploadReportSql)
      return Response.json({success: true, result: {results: [
        {columns: ['day', 'below6', 'from6To12', 'atLeast12', 'limited'], rows: [[day, 4, 2, 1, 1]]},
      ]}})
    }
    if (queries.length === 1 && queries[0].sql.includes('FROM daily_pull_accounts')) {
      assert.equal(queries[0].sql, pullAccountSql)
      return Response.json({success: true, result: {results: [
        {columns: ['day', 'asked', 'late', 'timedOut', 'onlyTimedOut'], rows: [[day, 5, 2, 1, 0]]},
      ]}})
    }
    if (queries.length === 1 && queries[0].sql.includes('SUM(question_limited)')) {
      assert.doesNotMatch(queries[0].sql, /account_hash/)
      return Response.json({success: true, result: {results: [
        {columns: ['day', 'questionLimitedAccounts'], rows: [[day, 1]]},
      ]}})
    }
    if (queries.length === 1) {
      assert.match(queries[0].sql, /^SELECT .* FROM daily_invalid/)
      return Response.json({success: true, result: {results: [
        {columns: ['day', 'tool', 'view', 'reason', 'calls'], rows: [[day, 'character', 'detail', 'character_id', 2]]},
      ]}})
    }
    assert.equal(queries.length, 6)
    assert.ok(queries.every(({sql}) => sql.startsWith('SELECT ')))
    assert.deepEqual(queries[0].params, [day - 1, day])
    assert.doesNotMatch(queries.map(({sql}) => sql).join('\n'), /account_hash/)
    return Response.json({success: true, result: {results: [
      {columns: ['day', 'tool', 'view', 'outcome', 'bucket', 'calls'], rows: [
        [day, 'character', 'detail', 'ok', 10, 12], [day, 'character', 'detail', 'ok', 25, 5],
        [day, 'character', 'detail', '-32602', 50, 2], [day, 'combat', 'group', 'timeout', 5000, 1],
      ]},
      {columns: ['day', 'accounts', 'hasReasons', 'hasQuestionLimited'], rows: [[day, 3, 1, 1]]},
      {columns: ['timestamp', 'kind', 'tool', 'view', 'message'], rows: [['2026-12-12T01:00:00Z', 'missing_data', 'character', 'detail', report.message]]},
      {columns: ['day', 'client', 'calls'], rows: [[day, 'chatgpt', 15], [day, 'claude', 4], [day, 'cursor', 1]]},
      {columns: ['day', 'tool', 'view', 'outcome', 'calls'], rows: [[day, 'combat', 'group', 'timeout', 1],
        [day, 'character', 'detail', 'rejected', 1], [day, 'character', 'detail', 'rejected:quota', 2], [day, 'character', 'detail', 'silent', 2], [day, 'character', 'detail', 'fresh', 9], [day, 'character', 'detail', 'backoff', 4]]},
      {columns: ['hasUploads', 'hasPullAccounts'], rows: [[1, 1]]},
    ]}})
  }})
  assert.equal(new URL(endpoints[1]).pathname.split('/').at(-3), namespace)
  assert.deepEqual(data.daily[1].viewStats.map(r => [r.toolView, r.calls, r.p95, r.timeouts, r.invalidArguments]),
    [['combat/group', 1, 5000, 1, 0], ['character/detail', 19, 50, 0, 2]])
  assert.equal(formatReport(data), `ForeverLink Cloud usage (UTC)

2026-12-11  0 distinct accounts  0 calls  0.0% errors  p50 —  p95 —  p99 —
2026-12-12  3 distinct accounts  20 calls  15.0% errors  p50 ≤10 ms  p95 ≤50 ms  p99 ≤5000 ms
  1 distinct accounts hit the daily question limit
  Helper HTTP accounts  <6 MiB 4  6–12 MiB 2  ≥12 MiB 1  upload quota hits 1
  Live refreshes: fresh 9, backoff 4, rejected 3, silent 2, timeout 1
  Refused refreshes: quota 2, unknown 1
  Helpers asked: 5 accounts, 2 answered late at least once, 1 timed out at least once, 0 never answered in time
  character/detail: 19
  combat/group: 1
  Views by p95 latency
    combat/group  1 calls  p95 ≤5000 ms  1 timeouts  1 pull timeouts  0 invalid (-32602)
    character/detail  19 calls  p95 ≤50 ms  0 timeouts  0 pull timeouts  3 pull rejections  6 unanswered helper skips  2 invalid (-32602) (character_id 2)

Calls by AI client
  chatgpt: 15
  claude: 4
  cursor: 1

Top error outcomes across the selected UTC days
  -32602: 2
  timeout: 1

Latest feedback
  2026-12-12T01:00:00Z  missing_data  character/detail  The requested section was unavailable.`)
})

test('usage migration keeps old rows and marks each question-limited account once per day', () => {
  const db = new DatabaseSync(':memory:')
  const sql = {exec(statement, ...params) {
    const query = db.prepare(statement)
    if (statement.startsWith('PRAGMA')) return {toArray: () => query.all(...params)}
    query.run(...params)
  }}
  try {
    db.exec('CREATE TABLE daily_accounts (day INTEGER, account_hash TEXT, PRIMARY KEY (day, account_hash)) WITHOUT ROWID')
    db.prepare('INSERT INTO daily_accounts VALUES (?, ?)').run(day, 'fixture-a')
    const storage = {sql, transactionSync: work => work()}
    const store = new UsageStore(storage)
    const row = {day, tool: 'character', view: 'detail', outcome: '429:daily_read', client: 'other', durationMs: 1, resultBytes: 0}
    assert.equal(db.prepare('SELECT SUM(question_limited) AS n FROM daily_accounts').get().n, 0)
    store.record(row, 'fixture-a')
    store.record(row, 'fixture-a')
    store.record({...row, outcome: 'ok'}, 'fixture-a')
    store.record({...row, outcome: '429:daily_protocol'}, 'fixture-b')
    store.record(row, 'fixture-c')
    store.record({...row, day: day + 1}, 'fixture-a')
    store.record({...row, outcome: '429:edge'}, null)
    assert.deepEqual(db.prepare('SELECT day, SUM(question_limited) AS n FROM daily_accounts GROUP BY day').all()
      .map(({day, n}) => [day, n]), [[day, 2], [day + 1, 1]])
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM daily_accounts').get().n, 4)
    new UsageStore(storage)
    assert.equal(db.prepare('SELECT SUM(question_limited) AS n FROM daily_accounts').get().n, 3)
  } finally { db.close() }
})

test('upload buckets count distinct accounts, ignore other traffic and expire with daily usage', () => {
  const db = new DatabaseSync(':memory:')
  const sql = {exec(statement, ...params) {
    const query = db.prepare(statement)
    if (statement.startsWith('PRAGMA')) return {toArray: () => query.all(...params)}
    query.run(...params)
  }}
  try {
    const store = new UsageStore({sql, transactionSync: work => work()})
    const push = (hash, kind, bytes, at = day) => store.recordUpload({day: at, kind, bytes}, hash)
    push('a', 'live', (6 << 20) - 1)
    push('a', 'socket', 8 << 20)
    push('b', 'market', 5 << 20)
    push('b', 'combat', 1 << 20)
    push('c', 'checkpoint', 12 << 20)
    push('c', 'limited', 0)
    push('c', 'limited', 0)
    push('d', 'saved', 1 << 20)
    push('a', 'live', 8, day - 31)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM daily_uploads').get().n, 5)
    store.prune(day * 86400_000)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM daily_uploads').get().n, 4)
    const [row] = db.prepare(uploadReportSql).all(day, day)
    assert.deepEqual([row.below6, row.from6To12, row.atLeast12, row.limited], [1, 1, 1, 1])
    assert.equal(row.marketBytes, 5 << 20)
    assert.equal(row.checkpoints, 1)
    assert.equal(row.socketBytes, 8 << 20)
    assert.doesNotMatch(uploadReportSql, /account_hash/)
    const report = aggregateReport([], [], [], day, day, [], [], [], [row])
    assert.match(formatReport(report), /<6 MiB 1.*6–12 MiB 1.*≥12 MiB 1.*quota hits 1/)
  } finally { db.close() }
})

test('suggestions keep the highest total per account and day, and are reported without an account', () => {
  const db = new DatabaseSync(':memory:')
  const sql = {exec(statement, ...params) {
    const query = db.prepare(statement)
    if (statement.startsWith('PRAGMA')) return {toArray: () => query.all(...params)}
    query.run(...params)
  }}
  try {
    const store = new UsageStore({sql, transactionSync: work => work()})
    const push = (hash, kind, shown, opened, at = day) => store.recordHints([{day: at, hash, kind, shown, opened}])
    push('a', 'wipe', 1, 0)
    push('a', 'wipe', 2, 1)
    push('a', 'wipe', 1, 0) // an older record that arrives late
    push('b', 'wipe', 3, 0)
    push('b', 'off', 1, 0)
    push('a', 'wipe', 1, 1, day - 1)
    push('a', 'sell', 1, 1, day - 31)
    store.prune(day * 86400_000)
    assert.doesNotMatch(hintSql, /account_hash/)
    const rows = db.prepare(hintSql).all(day - 31, day)
    const report = aggregateReport([], [], [], day - 6, day, [], [], [], [], [], rows)
    assert.deepEqual(report.hints, [{kind: 'wipe', players: 3, shown: 6, opened: 2, openers: 2}, {kind: 'off', players: 1, shown: 1, opened: 0, openers: 0}])
    assert.match(formatReport(report), /wipe: shown 6 to 3 players, opened 2 by 2\n  switched off: 1 times by 1 players/)
    assert.doesNotMatch(formatReport(aggregateReport([], [], [], day, day)), /Chat suggestions/)
  } finally { db.close() }
})

test('an account is counted once per day and once per week after it connected', () => {
  const uses = [0, 0, 1, 6, 7, 9, 9, 21]
  let counted
  const rows = uses.map(n => {
    const row = returnsToCount(day, day + n, counted)
    if (row) counted = day + n
    return row
  })
  assert.deepEqual(rows, [[['day', 0], ['week', 0]], null, [['day', 1]], [['day', 6]], [['day', 7], ['week', 1]], [['day', 9]], null, [['day', 21], ['week', 3]]])
  assert.equal(returnsToCount(day, day + 30, undefined), null)
  assert.equal(returnsToCount(day, day - 1, undefined), null)
})

test('returns are totals without an account, and only finished windows are divided', () => {
  const db = new DatabaseSync(':memory:')
  const sql = {exec(statement, ...params) {
    const query = db.prepare(statement)
    if (statement.startsWith('PRAGMA')) return {toArray: () => query.all(...params)}
    query.run(...params)
  }}
  try {
    const store = new UsageStore({sql, transactionSync: work => work()})
    const add = (connected, times, ...rows) => { for (let i = 0; i < times; i++) store.recordReturns(connected, rows) }
    add(day - 14, 4, ['connected', 0])
    add(day - 14, 3, ['day', 1])
    add(day - 14, 2, ['day', 8], ['week', 1])
    add(day - 5, 6, ['connected', 0])
    add(day - 5, 1, ['day', 1])
    add(day - 20, 9, ['week', 1]) // connected before counting began
    add(day - 31, 1, ['connected', 0])
    store.prune(day * 86400_000)
    const rows = db.prepare(returnSql).all(day - 60, day)
    assert.deepEqual(Object.keys(rows[0]), ['connected', 'unit', 'n', 'accounts'])
    assert.ok(rows.every(row => row.connected >= day - 29))
    const report = aggregateReport([], [], [], day, day, [], [], [], [], [], [], rows)
    assert.deepEqual(report.returns, [{window: 'day 1', connected: 10, returned: 4}, {window: 'days 7–13', connected: 4, returned: 2}])
    assert.match(formatReport(report), /day 1: 4 of 10 \(40%\)\n  days 7–13: 2 of 4 \(50%\)/)
  } finally { db.close() }
})

test('an answer from the saved capture is reported apart from failures', () => {
  const row = (outcome, calls) => ({day, tool: 'economy', view: 'craft', outcome, bucket: 5000, calls})
  const report = aggregateReport([row('ok', 6), row('saved', 3), row('timeout', 1)], [], [], day, day, [],
    [{day, tool: 'economy', view: 'craft', outcome: 'timeout', calls: 4}])
  const [total] = report.daily
  assert.deepEqual([total.calls, total.errors, total.savedAnswers], [10, 1, 3])
  assert.deepEqual([total.viewStats[0].timeouts, total.viewStats[0].savedAnswers, total.viewStats[0].pullTimeouts], [1, 3, 4])
  assert.deepEqual(report.outcomes, [['timeout', 1]])
  const text = formatReport(report)
  assert.match(text, /10\.0% errors/)
  assert.match(text, /3 answered from the saved capture after the helper did not reply in time/)
  assert.match(text, /1 timeouts  3 saved answers  4 pull timeouts/)
})

test('live refresh timeouts are counted per account without naming one', () => {
  const db = new DatabaseSync(':memory:')
  const sql = {exec(statement, ...params) {
    const query = db.prepare(statement)
    if (statement.startsWith('PRAGMA')) return {toArray: () => query.all(...params)}
    query.run(...params)
  }}
  try {
    const store = new UsageStore({sql, transactionSync: work => work()})
    const pull = (hash, outcome, waited = true, at = day) => store.record({day: at, tool: 'character', view: 'detail', outcome: 'ok',
      client: 'other', durationMs: 1, resultBytes: 0, pull: {outcome, waited, bucket: 1}}, hash)
    pull('a', 'fresh')
    pull('a', 'timeout')
    pull('b', 'timeout')
    pull('b', 'timeout')
    pull('c', 'late')
    pull('c', 'rejected:different_character/waiting')
    pull('c', 'rejected:different_character/waiting')
    pull('d', 'backoff', false) // The helper was not asked.
    pull(null, 'timeout')
    pull('a', 'timeout', true, day - 31)
    store.prune(day * 86400_000)
    const [row] = db.prepare(pullAccountSql).all(day - 31, day)
    assert.deepEqual({...row}, {day, asked: 3, late: 1, timedOut: 2, onlyTimedOut: 1, refused: 1})
    const pulls = db.prepare('SELECT day, tool, view, outcome, SUM(calls) AS calls FROM daily_pulls GROUP BY 1, 2, 3, 4').all()
    const report = formatReport(aggregateReport([], [], [], day, day, [], pulls, [], [], [row]))
    assert.match(report, /Refused refreshes: different_character\/waiting 2 \(1 accounts\)/)
    assert.match(report, /Helpers asked: 3 accounts, 1 answered late at least once, 2 timed out at least once, 1 never answered in time/)
  } finally { db.close() }
})

test('quota samples are isolated by key, renew after 60 seconds and bound memory', async () => {
  const {allowQuotaSample} = await import('../server/usage-metrics.mjs')
  const samples = new Map()
  assert.equal(allowQuotaSample(samples, 'a', 0), true)
  assert.equal(allowQuotaSample(samples, 'a', 59_999), false)
  assert.equal(allowQuotaSample(samples, 'b', 59_999), true)
  assert.equal(allowQuotaSample(samples, 'a', 60_000), true)
  assert.equal(allowQuotaSample(samples, 'a', 60_001), false)
  for (let i = 0; i < 1000; i++) assert.equal(allowQuotaSample(samples, 'fixture-' + i, 60_001), true)
  assert.equal(samples.size, 1000)
  assert.equal(samples.has('a'), false)
  assert.equal(samples.has('b'), false)
})

test('daily report emits only nonzero quota lines', () => {
  const metric = (day, outcome) => ({day, tool: 'mcp', view: '-', outcome, bucket: 10, calls: 1})
  const data = aggregateReport([metric(day, '429:edge'), metric(day + 2, '503:global')],
    [{day: day + 1, accounts: 1, questionLimitedAccounts: 1}], [], day - 1, day + 2)
  const output = formatReport(data)
  assert.equal((output.match(/^  429:/gm) ?? []).length, 2) // daily detail plus overall error outcome
  assert.equal((output.match(/distinct accounts hit the daily question limit/g) ?? []).length, 1)
  assert.equal((output.match(/^  503:/gm) ?? []).length, 2)
  assert.doesNotMatch(output, /0 distinct accounts hit the daily question limit|503: 0 global pool/)
  assert.match(output, /Repeated refusals are omitted from call and error totals/)
  assert.doesNotMatch(formatReport(aggregateReport([], [], [], day, day)), /sampled per account/)
})

test('apps refused at sign-in are listed apart from tool calls', () => {
  const day = 20000
  const report = aggregateReport([{day, tool: 'connect', view: 'new-app.example', outcome: 'refused_app', bucket: 0, calls: 3}], [], [], day, day)
  assert.deepEqual([report.daily[0].calls, report.daily[0].errors, report.outcomes, report.refusedApps], [0, 0, [], [['new-app.example', 3]]])
  assert.match(formatReport(report), /AI apps refused at sign-in[^\n]*\n {2}new-app\.example: 3/)
})

test('daily quota breakdown preserves old 429 rows and actual global 503 outcomes', () => {
  const metrics = [['429', 2], ['429:edge', 14], ['429:daily_read', 9],
    ['429:daily_protocol', 3], ['429:other', 1], ['503:global', 4]].map(([outcome, calls]) =>
    ({day, tool: 'character', view: 'detail', outcome, bucket: 10, calls}))
  const data = aggregateReport(metrics, [{day, accounts: 3, questionLimitedAccounts: 2}], [], day - 1, day)
  assert.deepEqual(data.daily[1].quota429, {edge: 14, daily_read: 9, daily_protocol: 3, global: 0, other: 1, unknown: 2})
  assert.equal(data.daily[1].questionLimitedAccounts, 2)
  assert.equal(data.daily[1].global503, 4)
  assert.deepEqual(data.outcomes, [['429', 29], ['503', 4]])
  assert.match(formatReport(data), /429: 14 per-minute \(accounts-minutes\), 9 daily question limit, 3 daily protocol limit, 0 global, 1 other, 2 unknown/)
  assert.match(formatReport(data), /2 distinct accounts hit the daily question limit/)
  assert.match(formatReport(data), /503: 4 global pool/)
})

test('metrics add less than 2 ms locally, including result sizing and scheduling a stalled sink', async () => {
  const params = {view: 'detail'}
  const message = request('character', params)
  const fixture = {content: [{type: 'text', text: '测'.repeat(16_000)}]}
  const env = {LIVE: {idFromName: value => value, get: () => ({callTool: () => fixture})}}
  const never = new Promise(() => {})
  const run = async measure => {
    const start = performance.now()
    const metric = measure ? startMetric('character', params, 'other', () => never) : undefined
    const response = await dispatchMcp(message, 'https://fixture.example', env, undefined, undefined, {metric})
    assert.equal(response.status, 200)
    return performance.now() - start
  }
  const overhead = []
  for (let i = 0; i < 300; i++) {
    const baseline = await run(false)
    const tracked = await run(true)
    if (i >= 50) overhead.push(tracked - baseline)
  }
  overhead.sort((a, b) => a - b)
  const p95 = overhead[Math.ceil(overhead.length * 0.95) - 1]
  console.log(`Metrics overhead p95 ${p95.toFixed(3)} ms (250 paired calls, 48 KB synthetic results).`)
  assert.ok(p95 < 2)
})

test('late and missed refreshes are counted by helper version, without an account', () => {
  const db = new DatabaseSync(':memory:')
  const sql = {exec(statement, ...params) {
    const query = db.prepare(statement)
    if (statement.startsWith('PRAGMA')) return {toArray: () => query.all(...params)}
    query.run(...params)
  }}
  try {
    const store = new UsageStore({sql, transactionSync: work => work()})
    const rows = []
    const pull = (outcome, helper, asked = true) => {
      const metric = startMetric('character', {view: 'detail'}, 'other', row => rows.push(row))
      metric.pull({outcome, helper, ...(asked ? {waitMs: 700} : {})})
      metric.finish('ok')
    }
    pull('fresh', '0.4.79'); pull('late', '0.4.79'); pull('timeout', '0.4.61'); pull('timeout', undefined)
    pull('fresh', '0.4.79', false) // Already current, so no helper was asked.
    pull('rejected:identity_conflict', '0.4.79')
    return Promise.resolve().then(() => Promise.resolve()).then(() => {
      assert.equal(rows.length, 6)
      for (const row of rows) store.record({...row, day}, 'a')
      const pulls = db.prepare('SELECT day, tool, view, outcome, SUM(calls) AS calls FROM daily_pulls GROUP BY day, tool, view, outcome').all()
      const report = aggregateReport([], [], [], day, day, [], pulls), [total] = report.daily
      assert.deepEqual(total.helpers, [{version: '0.4.79', asked: 2, late: 1, timeout: 0}, {version: '0.4.61', asked: 1, late: 0, timeout: 1}])
      assert.deepEqual([total.refreshes.find(([name]) => name === 'timeout')[1], total.refused], [2, [['identity_conflict', 1]]])
      assert.match(formatReport(report), /0\.4\.61 1 asked, 0 late, 1 timed out/)
      assert.deepEqual(db.prepare('SELECT DISTINCT outcome FROM daily_pull_accounts ORDER BY outcome').all().map(row => row.outcome),
        ['fresh', 'late', 'rejected:identity_conflict', 'timeout'])
    }).finally(() => db.close())
  } catch (error) { db.close(); throw error }
})
