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
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_invalid (
      day INTEGER, tool TEXT, view TEXT, reason TEXT, calls INTEGER NOT NULL,
      PRIMARY KEY (day, tool, view, reason)
    ) WITHOUT ROWID`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily_pulls (
      day INTEGER, tool TEXT, view TEXT, waited INTEGER, outcome TEXT, bucket INTEGER, calls INTEGER NOT NULL,
      PRIMARY KEY (day, tool, view, waited, outcome, bucket)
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
        const {waited, outcome, bucket} = row.pull
        this.sql.exec('INSERT INTO daily_pulls VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET calls = calls + 1',
          row.day, row.tool, row.view, Number(waited), outcome, bucket)
      }
      if (hash) {
        this.sql.exec(`INSERT INTO daily_accounts (day, account_hash, question_limited) VALUES (?, ?, ?)
          ON CONFLICT DO UPDATE SET question_limited = 1
          WHERE excluded.question_limited = 1 AND daily_accounts.question_limited = 0`,
        row.day, hash, Number(row.outcome === '429:daily_read'))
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
      this.sql.exec('DELETE FROM daily_accounts WHERE day < ?', oldest)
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
