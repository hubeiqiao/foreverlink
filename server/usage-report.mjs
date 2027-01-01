import {parseArgs, stripVTControlCharacters} from 'node:util'
import {pathToFileURL} from 'node:url'
import {cloudName} from './deploy.mjs'
import {dayMs, latencyBuckets, usageClass, usageDays, usageObject, utcDay} from './usage-metrics.mjs'

function percentile(buckets, total, fraction) {
  if (!total) return null
  let rank = Math.ceil(total * fraction)
  for (const bucket of [...latencyBuckets, -1]) {
    rank -= buckets.get(bucket) ?? 0
    if (rank <= 0) return bucket
  }
  return null
}

const ranked = counts => [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
const increment = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n)
const route = (tool, view) => view === '-' ? tool : `${tool}/${view}`
const timing = ({buckets, calls}) => ({p50: percentile(buckets, calls, 0.5),
  p95: percentile(buckets, calls, 0.95), p99: percentile(buckets, calls, 0.99)})
const latency = value => value === -1 ? Infinity : value
const quotaLabels = {edge: 'per-minute (accounts-minutes)', daily_read: 'daily question limit', daily_protocol: 'daily protocol limit',
  global: 'global', other: 'other', unknown: 'unknown'}
const emptyQuota = () => Object.fromEntries(Object.keys(quotaLabels).map(reason => [reason, 0]))

// Only acknowledged live HTTP bodies count toward the frozen helper's local thresholds.
export const uploadReportSql = `SELECT day,
  SUM(http > 0 AND http < 6291456) AS below6, SUM(http >= 6291456 AND http < 12582912) AS from6To12,
  SUM(http >= 12582912) AS atLeast12, SUM(limited) AS limited, SUM(live_bytes) AS liveBytes,
  SUM(market_bytes) AS marketBytes, SUM(combat_bytes) AS combatBytes, SUM(socket_bytes) AS socketBytes,
  SUM(saved_bytes) AS savedBytes, SUM(live_puts) AS livePuts, SUM(market_puts) AS marketPuts,
  SUM(combat_puts) AS combatPuts, SUM(checkpoints) AS checkpoints
  FROM (SELECT *, live_bytes + market_bytes + combat_bytes AS http FROM daily_uploads
    WHERE day BETWEEN ? AND ?) GROUP BY day`

// players: one per account and day. No account hash leaves the store.
export const hintSql = `SELECT day, kind, COUNT(*) AS players, SUM(shown) AS shown, SUM(opened) AS opened,
  SUM(opened > 0) AS openers FROM daily_hints WHERE day BETWEEN ? AND ? GROUP BY day, kind`

export const returnSql = 'SELECT connected, unit, n, accounts FROM returns WHERE connected BETWEEN ? AND ?'

export const pullAccountSql = `SELECT day, COUNT(*) AS asked, SUM(late) AS late, SUM(timedOut) AS timedOut,
  SUM(timedOut AND outcomes = 1) AS onlyTimedOut, SUM(refused) AS refused
  FROM (SELECT day, MAX(outcome = 'late') AS late, MAX(outcome = 'timeout') AS timedOut,
      MAX(outcome LIKE 'rejected%') AS refused, COUNT(*) AS outcomes
    FROM daily_pull_accounts WHERE day BETWEEN ? AND ? GROUP BY day, account_hash) GROUP BY day`

export function aggregateReport(metrics, accounts, feedback, first, last, clients = [], pulls = [], invalid = [], uploads = [], pullAccounts = [], hints = [], returns = []) {
  const daily = new Map()
  for (let day = first; day <= last; day++) daily.set(day, {day, accounts: 0, calls: 0, errors: 0, savedAnswers: 0,
    quota429: emptyQuota(), questionLimitedAccounts: 0, global503: 0, sampledQuota: false,
    toolViews: new Map(), buckets: new Map(), stats: new Map(), refreshes: new Map(), refused: new Map(), helpers: new Map()})
  for (const {day, accounts: count, questionLimitedAccounts = 0} of accounts) {
    if (daily.has(day)) Object.assign(daily.get(day), {accounts: count, questionLimitedAccounts})
  }
  for (const {day, ...row} of uploads) if (daily.has(day)) daily.get(day).uploads = row
  for (const {day, ...row} of pullAccounts) if (daily.has(day)) daily.get(day).pullAccounts = row
  const outcomes = new Map(), refusedApps = new Map()
  for (const {day, tool, view, outcome: storedOutcome, bucket, calls} of metrics) {
    const total = daily.get(day)
    if (!total) continue
    // An app that may not sign in made no tool call.
    if (tool === 'connect') {
      increment(refusedApps, view, calls)
      continue
    }
    const [outcome, reason] = storedOutcome.split(':', 2)
    if (outcome === '429') total.quota429[Object.hasOwn(quotaLabels, reason) ? reason : 'unknown'] += calls
    if (outcome === '503' && reason === 'global') total.global503 += calls
    if (tool === 'mcp' && (outcome === '429' || storedOutcome === '503:global')) total.sampledQuota = true
    const toolView = route(tool, view)
    const stat = total.stats.get(toolView) ?? {toolView, calls: 0, timeouts: 0, savedAnswers: 0, invalidArguments: 0,
      pullTimeouts: 0, pullRejected: 0, pullSkipped: 0, invalidReasons: new Map(), buckets: new Map()}
    total.stats.set(toolView, stat)
    stat.calls += calls
    if (outcome === 'timeout') stat.timeouts += calls
    if (outcome === '-32602') stat.invalidArguments += calls
    increment(stat.buckets, bucket, calls)
    total.calls += calls
    increment(total.toolViews, toolView, calls)
    increment(total.buckets, bucket, calls)
    if (outcome === 'saved') {
      total.savedAnswers += calls
      stat.savedAnswers += calls
    } else if (outcome !== 'ok') {
      total.errors += calls
      increment(outcomes, outcome, calls)
    }
  }
  for (const {day, tool, view, outcome: storedOutcome, calls} of pulls) {
    const [outcome, reason = 'unknown'] = storedOutcome.split(':', 2)
    if (daily.has(day)) increment(daily.get(day).refreshes, outcome, calls)
    if (daily.has(day) && outcome === 'rejected') increment(daily.get(day).refused, reason, calls)
    if (daily.has(day) && reason !== 'unknown' && ['fresh', 'late', 'timeout'].includes(outcome)) {
      const {helpers} = daily.get(day)
      if (!helpers.has(reason)) helpers.set(reason, {version: reason, asked: 0, late: 0, timeout: 0})
      helpers.get(reason).asked += calls
      if (outcome !== 'fresh') helpers.get(reason)[outcome] += calls
    }
    const stat = daily.get(day)?.stats.get(route(tool, view))
    // The helper answered, but the account refused the capture (another character, outdated, quota).
    if (stat && outcome === 'rejected') stat.pullRejected += calls
    // Answered at once from the dated capture because the helper had just timed out or stopped pinging.
    else if (stat && ['silent', 'backoff'].includes(outcome)) stat.pullSkipped += calls
    else if (stat && outcome === 'timeout') stat.pullTimeouts += calls
  }
  for (const {day, tool, view, reason, calls} of invalid) {
    const stat = daily.get(day)?.stats.get(route(tool, view))
    if (stat) increment(stat.invalidReasons, reason, calls)
  }
  return {daily: [...daily.values()].map(({buckets, toolViews, stats, refreshes, refused, helpers, ...row}) => ({...row, helpers: [...helpers.values()].sort((a, b) => b.asked - a.asked || a.version.localeCompare(b.version)), toolViews: ranked(toolViews), refreshes: ranked(refreshes), refused: ranked(refused),
    ...timing({buckets, calls: row.calls}),
    viewStats: [...stats.values()].map(({buckets, invalidReasons, ...stat}) => ({
      ...stat, ...timing({buckets, calls: stat.calls}), invalidReasons: ranked(invalidReasons),
    })).sort((a, b) => latency(b.p95) - latency(a.p95) || b.calls - a.calls || a.toolView.localeCompare(b.toolView)),
  })), outcomes: ranked(outcomes).slice(0, 5), refusedApps: ranked(refusedApps).slice(0, 20), feedback, clients: clientTotals(clients, first, last),
    hints: hintTotals(hints, first, last), returns: returnTotals(returns, last)}
}

const returnWindows = [['day 1', 'day', 1, 1], ['days 7–13', 'week', 1, 13], ['days 14–20', 'week', 2, 20], ['days 21–27', 'week', 3, 27]]

// Accounts that connected before counting began have no total to divide by, so they are left out. A window counts
// only connection days for which it is over.
function returnTotals(rows, last) {
  const days = new Map()
  for (const {connected, unit, n, accounts} of rows) {
    if (!days.has(connected)) days.set(connected, new Map())
    days.get(connected).set(unit + n, accounts)
  }
  const counted = [...days].filter(([, counts]) => counts.has('connected0'))
  return returnWindows.map(([window, unit, n, end]) => {
    const over = counted.filter(([connected]) => connected + end < last)
    return {window, connected: over.reduce((sum, [, c]) => sum + c.get('connected0'), 0), returned: over.reduce((sum, [, c]) => sum + (c.get(unit + n) ?? 0), 0)}
  }).filter(row => row.connected)
}

function hintTotals(rows, first, last) {
  const totals = new Map()
  for (const {day, kind, ...counts} of rows) {
    if (day < first || day > last) continue
    const total = totals.get(kind) ?? {kind, players: 0, shown: 0, opened: 0, openers: 0}
    totals.set(kind, total)
    for (const key of ['players', 'shown', 'opened', 'openers']) total[key] += counts[key]
  }
  return [...totals.values()].sort((a, b) => b.shown - a.shown || a.kind.localeCompare(b.kind))
}

// Calls per AI client family over the period, from the coarse family recorded with each call.
function clientTotals(rows, first, last) {
  const totals = new Map()
  for (const {day, client, calls} of rows) {
    if (day < first || day > last) continue
    const name = client || 'other'
    totals.set(name, (totals.get(name) ?? 0) + calls)
  }
  return [...totals].sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
}

const date = day => new Date(day * dayMs).toISOString().slice(0, 10)
const duration = bucket => bucket === null ? '—' : bucket === -1 ? '>30000 ms' : `≤${bucket} ms`
const plain = value => stripVTControlCharacters(String(value ?? '')).replace(/[\p{Cc}\p{Cf}]/gu, ' ')

export function formatReport({daily, outcomes, refusedApps = [], feedback, clients = [], hints = [], returns = []}) {
  const lines = ['ForeverLink Cloud usage (UTC)', '']
  if (daily.some(row => row.sampledQuota)) {
    lines.push('Edge and protocol-only quota refusals are sampled per account per minute. Repeated refusals are omitted from call and error totals.', '')
  }
  for (const {day, accounts, calls, errors, savedAnswers = 0, p50, p95, p99, toolViews, refreshes = [], refused = [], helpers = [], viewStats = [], quota429 = emptyQuota(), questionLimitedAccounts = 0, global503 = 0, uploads, pullAccounts} of daily) {
    const rate = calls ? `${(100 * errors / calls).toFixed(1)}%` : '0.0%'
    lines.push(`${date(day)}  ${accounts} distinct accounts  ${calls} calls  ${rate} errors  p50 ${duration(p50)}  p95 ${duration(p95)}  p99 ${duration(p99)}`)
    if (Object.values(quota429).some(Boolean)) {
      lines.push('  429: ' + Object.entries(quotaLabels).map(([reason, label]) => `${quota429[reason]} ${label}`).join(', '))
    }
    if (questionLimitedAccounts) lines.push(`  ${questionLimitedAccounts} distinct accounts hit the daily question limit`)
    if (uploads) {
      lines.push(`  Helper HTTP accounts  <6 MiB ${uploads.below6}  6–12 MiB ${uploads.from6To12}  ≥12 MiB ${uploads.atLeast12}  upload quota hits ${uploads.limited}`)
      if (uploads.livePuts != null) lines.push(`  Successful PUTs  live ${uploads.livePuts} (${uploads.checkpoints} explicit checkpoints, ${uploads.liveBytes} B)  market ${uploads.marketPuts} (${uploads.marketBytes} B)  combat ${uploads.combatPuts} (${uploads.combatBytes} B)  socket ${uploads.socketBytes} B  saves ${uploads.savedBytes} B`)
    }
    // fresh ≤600 ms or already current, late over 600 ms, silent and backoff answered without waiting.
    if (refreshes.length) lines.push('  Live refreshes: ' + refreshes.map(([outcome, count]) => `${outcome} ${count}`).join(', '))
    if (refused.length) lines.push('  Refused refreshes: ' + refused.map(([reason, count]) => `${plain(reason)} ${count}`).join(', ') +
      (pullAccounts?.refused ? ` (${pullAccounts.refused} accounts)` : ''))
    if (helpers.length) lines.push('  Helpers that had to answer, by version: ' + helpers.map(row => `${plain(row.version)} ${row.asked} asked, ${row.late} late, ${row.timeout} timed out`).join('; '))
    if (savedAnswers) lines.push(`  ${savedAnswers} answered from the saved capture after the helper did not reply in time`)
    if (pullAccounts) lines.push(`  Helpers asked: ${pullAccounts.asked} accounts, ${pullAccounts.late} answered late at least once, ` +
      `${pullAccounts.timedOut} timed out at least once, ${pullAccounts.onlyTimedOut} never answered in time`)
    if (global503) lines.push(`  503: ${global503} global pool`)
    for (const [toolView, count] of toolViews) lines.push(`  ${toolView}: ${count}`)
    if (viewStats.length) lines.push('  Views by p95 latency')
    for (const stat of viewStats) {
      const reasons = stat.invalidReasons.map(([key, n]) => `${plain(key)} ${n}`).join(', ')
      lines.push(`    ${plain(stat.toolView)}  ${stat.calls} calls  p95 ${duration(stat.p95)}  ${stat.timeouts} timeouts  ` +
        `${stat.savedAnswers ? `${stat.savedAnswers} saved answers  ` : ''}` +
        `${stat.pullTimeouts} pull timeouts  ${stat.pullRejected ? `${stat.pullRejected} pull rejections  ` : ''}` +
        `${stat.pullSkipped ? `${stat.pullSkipped} unanswered helper skips  ` : ''}` +
        `${stat.invalidArguments} invalid (-32602)` + (reasons ? ` (${reasons})` : ''))
    }
  }
  lines.push('', 'Calls by AI client', ...(clients.length ? clients.map(([client, count]) => `  ${plain(client)}: ${count}`) : ['  None']))
  if (hints.length) lines.push('', 'Chat suggestions in game (players counted once per day)', ...hints.map(row => row.kind === 'off'
    ? `  switched off: ${row.shown} times by ${row.players} players`
    : `  ${plain(row.kind)}: shown ${row.shown} to ${row.players} players, opened ${row.opened} by ${row.openers}`))
  if (returns.length) lines.push('', 'New accounts that came back (last 30 days)', ...returns.map(({window, connected, returned}) =>
    `  ${window}: ${returned} of ${connected} (${Math.round(100 * returned / connected)}%)`))
  lines.push('', 'Top error outcomes across the selected UTC days', ...(outcomes.length ? outcomes.map(([outcome, count]) => `  ${outcome}: ${count}`) : ['  None']),
    ...(refusedApps.length ? ['', 'AI apps refused at sign-in (sampled once a minute)', ...refusedApps.map(([app, count]) => `  ${plain(app)}: ${count}`)] : []),
    '', 'Latest feedback')
  for (const {timestamp, kind, tool, view, message} of feedback) {
    lines.push(`  ${plain(timestamp)}  ${plain(kind)}  ${plain(tool ?? '-')}${view ? `/${plain(view)}` : ''}  ${plain(message)}`)
  }
  if (!feedback.length) lines.push('  None')
  return lines.join('\n')
}

class UsageError extends Error {}

export async function readCloudUsage({account, token, days, last = utcDay(), fetcher = fetch}) {
  const target = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/durable_objects/namespaces`
  const headers = {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}
  async function request(suffix, body) {
    const response = await fetcher(target + suffix, {headers, redirect: 'error', signal: AbortSignal.timeout(20_000),
      ...(body ? {method: 'POST', body: JSON.stringify(body)} : {})})
    const payload = await response.json()
    if (!response.ok || !payload.success || !payload.result) throw new UsageError(`Cloudflare usage request failed (HTTP ${response.status}). Check the account and Workers token permissions.`)
    return payload
  }
  let namespace
  for (let page = 1; ; page++) {
    const {result, result_info: info} = await request(`?per_page=100&page=${page}`)
    namespace = result.find(row => row.script === cloudName && row.class === usageClass)
    if (namespace || page >= (info?.total_pages ?? 1)) break
  }
  if (!/^[\da-f]{32}$/i.test(namespace?.id ?? '')) throw new UsageError('ForeverLink Cloud usage storage was not found in this Cloudflare account.')
  const first = last - days + 1
  const {result} = await request(`/${namespace.id}/query/v2`, {durable_object_name: usageObject, jurisdiction: 'none', queries: [
    {sql: `SELECT day, tool, view, outcome, bucket, SUM(calls) AS calls FROM daily_calls
      WHERE day BETWEEN ? AND ? GROUP BY day, tool, view, outcome, bucket`, params: [first, last]},
    {sql: `SELECT day, COUNT(*) AS accounts,
      EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='daily_invalid') AS hasReasons,
      EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='daily_accounts'
        AND instr(sql, 'question_limited') > 0) AS hasQuestionLimited
      FROM daily_accounts WHERE day BETWEEN ? AND ? GROUP BY day`, params: [first, last]},
    {sql: 'SELECT timestamp, kind, tool, view, message FROM feedback WHERE timestamp >= ? ORDER BY timestamp DESC, id DESC LIMIT 50',
      params: [new Date(first * dayMs).toISOString()]},
    {sql: 'SELECT day, client, SUM(calls) AS calls FROM daily_calls WHERE day BETWEEN ? AND ? GROUP BY day, client',
      params: [first, last]},
    {sql: `SELECT day, tool, view, outcome, SUM(calls) AS calls FROM daily_pulls
      WHERE day BETWEEN ? AND ? AND outcome <> '-' GROUP BY day, tool, view, outcome`, params: [first, last]},
    {sql: "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='daily_uploads') AS hasUploads, EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='daily_pull_accounts') AS hasPullAccounts, EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='daily_hints') AS hasHints, EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='returns') AS hasReturns", params: []},
  ]})
  if (result.error || result.results?.length !== 6) throw new UsageError('Cloudflare could not query the usage tables. Try again after the deployed Worker records its first call.')
  const unpack = ({columns, rows}) =>
    rows.map(row => Object.fromEntries(columns.map((column, index) => [column, row[index]])))
  const [metrics, accounts, feedback, clients, pulls, schema] = result.results.map(unpack)
  let uploads = []
  if (schema[0]?.hasUploads) {
    const {result} = await request(`/${namespace.id}/query/v2`, {durable_object_name: usageObject, jurisdiction: 'none',
      queries: [{sql: uploadReportSql, params: [first, last]}]})
    if (result.error || !result.results?.[0]) throw new UsageError('Cloudflare could not query upload counts.')
    uploads = unpack(result.results[0])
  }
  let pullAccounts = []
  if (schema[0]?.hasPullAccounts) {
    const {result} = await request(`/${namespace.id}/query/v2`, {durable_object_name: usageObject, jurisdiction: 'none',
      queries: [{sql: pullAccountSql, params: [first, last]}]})
    if (result.error || !result.results?.[0]) throw new UsageError('Cloudflare could not query live refresh counts per account.')
    pullAccounts = unpack(result.results[0])
  }
  let hints = []
  if (schema[0]?.hasHints) {
    const {result} = await request(`/${namespace.id}/query/v2`, {durable_object_name: usageObject, jurisdiction: 'none',
      queries: [{sql: hintSql, params: [first, last]}]})
    if (result.error || !result.results?.[0]) throw new UsageError('Cloudflare could not query suggestion counts.')
    hints = unpack(result.results[0])
  }
  let returns = []
  if (schema[0]?.hasReturns) {
    const {result} = await request(`/${namespace.id}/query/v2`, {durable_object_name: usageObject, jurisdiction: 'none',
      queries: [{sql: returnSql, params: [last - usageDays + 1, last]}]})
    if (result.error || !result.results?.[0]) throw new UsageError('Cloudflare could not query return counts.')
    returns = unpack(result.results[0])
  }
  // Reports must also work before the first post-upgrade usage write creates this table.
  let invalid = []
  if (accounts.some(row => row.hasReasons)) {
    const {result} = await request(`/${namespace.id}/query/v2`, {durable_object_name: usageObject, jurisdiction: 'none',
      queries: [{sql: 'SELECT day, tool, view, reason, calls FROM daily_invalid WHERE day BETWEEN ? AND ?', params: [first, last]}]})
    if (result.error || !result.results?.[0]) throw new UsageError('Cloudflare could not query invalid argument counts.')
    invalid = unpack(result.results[0])
  }
  if (accounts.some(row => row.hasQuestionLimited)) {
    const {result} = await request(`/${namespace.id}/query/v2`, {durable_object_name: usageObject, jurisdiction: 'none',
      queries: [{sql: 'SELECT day, SUM(question_limited) AS questionLimitedAccounts FROM daily_accounts WHERE day BETWEEN ? AND ? GROUP BY day',
        params: [first, last]}]})
    if (result.error || !result.results?.[0]) throw new UsageError('Cloudflare could not query question-limited account counts.')
    const limited = new Map(unpack(result.results[0]).map(row => [row.day, row.questionLimitedAccounts]))
    for (const row of accounts) row.questionLimitedAccounts = limited.get(row.day) ?? 0
  }
  return aggregateReport(metrics, accounts, feedback, first, last, clients, pulls, invalid, uploads, pullAccounts, hints, returns)
}

async function main(args, env) {
  const {values} = parseArgs({args, options: {days: {type: 'string', default: '7'}, json: {type: 'boolean', default: false}}})
  const days = Number(values.days)
  if (!/^\d+$/.test(values.days) || days < 1 || days > usageDays) throw new UsageError('Use npm run usage -- --days <1–30>.')
  const account = env.CLOUDFLARE_ACCOUNT_ID
  const token = env.CLOUDFLARE_API_TOKEN
  if (!/^[\da-f]{32}$/i.test(account ?? '') || !token) throw new UsageError('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, as for a token-authenticated Cloud deploy.')
  const report = await readCloudUsage({account, token, days})
  console.log(values.json ? JSON.stringify(report, null, 2) : formatReport(report))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv.slice(2), process.env) }
  catch (error) {
    console.error(error instanceof UsageError ? error.message : 'Usage report failed. Check the command options and Cloudflare connection.')
    process.exitCode = 1
  }
}
