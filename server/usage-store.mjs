import {dayMs, latencyBucket, usageDays, utcDay} from './usage-metrics.mjs'
import {feedbackLimit} from './feedback.mjs'

export class UsageStore {
  constructor(storage) {
    this.storage = storage
    this.sql = storage.sql
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_calls (
      day INTEGER, tool TEXT, view TEXT, outcome TEXT, client TEXT, bucket INTEGER,
      calls INTEGER NOT NULL, result_bytes INTEGER NOT NULL, PRIMARY KEY (day, tool, view, outcome, client, bucket)
    ) WITHOUT ROWID`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_accounts (
      day INTEGER, account_hash TEXT, PRIMARY KEY (day, account_hash)
    ) WITHOUT ROWID`)
    // Migrate existing usage objects in place. The flag shares the existing daily account row.
    if (!this.sql.exec('PRAGMA table_info(daily_accounts)').toArray().some(column => column.name === 'question_limited')) {
      this.sql.exec('ALTER TABLE daily_accounts ADD COLUMN question_limited INTEGER NOT NULL DEFAULT 0')
    }
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_uploads (
      day INTEGER, account_hash TEXT, live_bytes INTEGER, market_bytes INTEGER, combat_bytes INTEGER,
      socket_bytes INTEGER, saved_bytes INTEGER, live_puts INTEGER, market_puts INTEGER, combat_puts INTEGER,
      checkpoints INTEGER, limited INTEGER, PRIMARY KEY (day, account_hash)
    ) WITHOUT ROWID`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_invalid (
      day INTEGER, tool TEXT, view TEXT, reason TEXT, calls INTEGER NOT NULL,
      PRIMARY KEY (day, tool, view, reason)
    ) WITHOUT ROWID`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_pulls (
      day INTEGER, tool TEXT, view TEXT, waited INTEGER, outcome TEXT, bucket INTEGER, calls INTEGER NOT NULL,
      PRIMARY KEY (day, tool, view, waited, outcome, bucket)
    ) WITHOUT ROWID`)
    // Counts distinct accounts per outcome, to show whether timeouts spread across players or come from a few helpers.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_pull_accounts (
      day INTEGER, account_hash TEXT, outcome TEXT, PRIMARY KEY (day, account_hash, outcome)
    ) WITHOUT ROWID`)
    // Suggestions the addon showed in chat, and how often their link was opened.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_hints (
      day INTEGER, account_hash TEXT, kind TEXT, shown INTEGER NOT NULL, opened INTEGER NOT NULL,
      PRIMARY KEY (day, account_hash, kind)
    ) WITHOUT ROWID`)
    // Totals only: of the accounts that connected on a day, how many came back after n days or weeks. No hash is kept.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS returns (
      connected INTEGER, unit TEXT, n INTEGER, accounts INTEGER NOT NULL, PRIMARY KEY (connected, unit, n)
    ) WITHOUT ROWID`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT NOT NULL, kind TEXT NOT NULL, tool TEXT, view TEXT,
      message TEXT NOT NULL, server_version TEXT NOT NULL, account_hash TEXT NOT NULL
    )`)
    this.sql.exec('CREATE INDEX IF NOT EXISTS feedback_time ON feedback(timestamp DESC)')
  }

  record(row, hash) {
    this.storage.transactionSync(() => {
      this.sql.exec(`INSERT INTO daily_calls VALUES (?, ?, ?, ?, ?, ?, 1, ?)
        ON CONFLICT DO UPDATE SET calls = calls + 1, result_bytes = result_bytes + excluded.result_bytes`,
      row.day, row.tool, row.view, row.outcome, row.client, latencyBucket(row.durationMs), row.resultBytes)
      if (row.invalidReason) {
        this.sql.exec('INSERT INTO daily_invalid VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET calls = calls + 1',
          row.day, row.tool, row.view, row.invalidReason)
      }
      if (row.pull) {
        const {waited, outcome, bucket, helper} = row.pull
        this.sql.exec('INSERT INTO daily_pulls VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET calls = calls + 1',
          row.day, row.tool, row.view, Number(waited), helper ? `${outcome}:${helper}` : outcome, bucket)
        if (hash && waited) {
          this.sql.exec('INSERT INTO daily_pull_accounts VALUES (?, ?, ?) ON CONFLICT DO NOTHING', row.day, hash, outcome)
        }
      }
      if (hash) {
        this.sql.exec(`INSERT INTO daily_accounts (day, account_hash, question_limited) VALUES (?, ?, ?)
          ON CONFLICT DO UPDATE SET question_limited = 1
          WHERE excluded.question_limited = 1 AND daily_accounts.question_limited = 0`,
        row.day, hash, Number(row.outcome === '429:daily_read'))
      }
    })
  }

  recordUpload({day, kind, bytes}, hash) {
    const live = kind === 'live' || kind === 'checkpoint'
    const market = kind === 'market'
    const combat = kind === 'combat'
    this.sql.exec(`INSERT INTO daily_uploads VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET live_bytes = live_bytes + excluded.live_bytes,
      market_bytes = market_bytes + excluded.market_bytes, combat_bytes = combat_bytes + excluded.combat_bytes,
      socket_bytes = socket_bytes + excluded.socket_bytes, saved_bytes = saved_bytes + excluded.saved_bytes,
      live_puts = live_puts + excluded.live_puts, market_puts = market_puts + excluded.market_puts,
      combat_puts = combat_puts + excluded.combat_puts, checkpoints = checkpoints + excluded.checkpoints,
      limited = MAX(limited, excluded.limited)`,
    day, hash, live ? bytes : 0, market ? bytes : 0, combat ? bytes : 0, kind === 'socket' ? bytes : 0,
    kind === 'saved' ? bytes : 0, Number(live), Number(market), Number(combat), Number(kind === 'checkpoint'),
    Number(kind === 'limited'))
  }

  // The addon sends a day's totals again and again. The highest one counts.
  recordHints(rows) {
    this.storage.transactionSync(() => {
      for (const {day, hash, kind, shown, opened} of rows) {
        this.sql.exec(`INSERT INTO daily_hints VALUES (?, ?, ?, ?, ?)
          ON CONFLICT DO UPDATE SET shown = MAX(shown, excluded.shown), opened = MAX(opened, excluded.opened)`,
        day, hash, kind, shown, opened)
      }
    })
  }

  recordReturns(connected, rows) {
    this.storage.transactionSync(() => {
      for (const [unit, n] of rows) {
        this.sql.exec('INSERT INTO returns VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET accounts = accounts + 1', connected, unit, n)
      }
    })
  }

  save(row, hash) {
    this.sql.exec(`INSERT INTO feedback (timestamp, kind, tool, view, message, server_version, account_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, row.timestamp, row.kind, row.tool, row.view, row.message, row.serverVersion, hash)
  }

  pending() {
    return this.sql.exec(`SELECT id, timestamp, kind, tool, view, message, server_version AS serverVersion,
      account_hash AS accountHash FROM feedback ORDER BY id LIMIT 20`).toArray()
  }

  acknowledge(ids) {
    this.storage.transactionSync(() => {
      for (const id of ids) this.sql.exec('DELETE FROM feedback WHERE id = ?', id)
    })
  }

  prune(now = Date.now()) {
    const oldest = utcDay(now) - usageDays + 1
    this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM daily_calls WHERE day < ?', oldest)
      this.sql.exec('DELETE FROM daily_invalid WHERE day < ?', oldest)
      this.sql.exec('DELETE FROM daily_pulls WHERE day < ?', oldest)
      this.sql.exec('DELETE FROM daily_pull_accounts WHERE day < ?', oldest)
      this.sql.exec('DELETE FROM daily_accounts WHERE day < ?', oldest)
      this.sql.exec('DELETE FROM daily_uploads WHERE day < ?', oldest)
      this.sql.exec('DELETE FROM daily_hints WHERE day < ?', oldest)
      this.sql.exec('DELETE FROM returns WHERE connected < ?', oldest)
      this.sql.exec('DELETE FROM feedback WHERE timestamp < ?', new Date(oldest * dayMs).toISOString())
    })
  }
}

export function reserveFeedback(kv, day = utcDay()) {
  const saved = kv.get('feedback-quota')
  const count = saved?.day === day ? saved.count : 0
  if (count >= feedbackLimit) return false
  kv.put('feedback-quota', {day, count: count + 1})
  return true
}
