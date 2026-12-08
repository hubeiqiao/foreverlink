import {DurableObject} from 'cloudflare:workers'
import {clientTTL, day, pairTTL} from './protocol.mjs'

const windows = {
  signup: {ms: day, ip: 5, total: 500},
  register: {ms: 60_000, ip: 20, total: 120},
  pair: {ms: 60_000, ip: 10, total: 60},
}
const counter = (sql, key) => sql.exec('SELECT value FROM records WHERE key = ?', key).toArray()[0]?.value ?? 0

// Independent OAuth client registrations never contain an account identifier.
export class CloudRegistry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    const {sql} = ctx.storage
    sql.exec('CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY, expires INTEGER NOT NULL, value ANY NOT NULL, account TEXT) STRICT')
    sql.exec('CREATE INDEX IF NOT EXISTS records_expiry ON records (expires)')
    sql.exec('CREATE INDEX IF NOT EXISTS records_account ON records (account) WHERE account IS NOT NULL')
  }

  limit(kind, address) {
    const rule = windows[kind]
    const now = Date.now()
    const bucket = Math.floor(now / rule.ms)
    const expiry = (bucket + 1) * rule.ms
    const global = `limit:${kind}:${bucket}`
    const local = global + ':' + address
    const {sql} = this.ctx.storage
    if (counter(sql, global) >= rule.total || counter(sql, local) >= rule.ip) return Math.ceil((expiry - now) / 1000)
    this.ctx.storage.transactionSync(() => {
      for (const key of [global, local]) sql.exec(`INSERT INTO records VALUES (?, ?, 1, NULL)
        ON CONFLICT(key) DO UPDATE SET value = value + 1`, key, expiry)
    })
    return 0
  }

  register(id, client) {
    this.ctx.storage.sql.exec('INSERT INTO records VALUES (?, ?, ?, NULL)', 'client:' + id, Date.now() + clientTTL, JSON.stringify(client))
  }

  client(id) {
    const row = this.ctx.storage.sql.exec('SELECT value FROM records WHERE key = ? AND expires > ?', 'client:' + id, Date.now())
      .toArray()[0]
    return row ? JSON.parse(row.value) : null
  }

  setPair(account, hash, expires) {
    return this.ctx.storage.transactionSync(() => {
      const {sql} = this.ctx.storage
      // Keep at most one current code for each account. A collision can be retried.
      sql.exec('DELETE FROM records WHERE key = ? AND expires <= ?', 'pair:' + hash, Date.now())
      if (sql.exec('SELECT 1 FROM records WHERE key = ?', 'pair:' + hash).toArray().length) return false
      this.clearPair(account)
      sql.exec('INSERT INTO records VALUES (?, ?, ?, ?)', 'pair:' + hash, Math.min(expires, Date.now() + pairTTL), '', account)
      return true
    })
  }

  pairAccount(hash) {
    return this.ctx.storage.sql.exec('SELECT account FROM records WHERE key = ? AND expires > ?', 'pair:' + hash, Date.now())
      .toArray()[0]?.account ?? null
  }

  clearPair(account) {
    this.ctx.storage.sql.exec('DELETE FROM records WHERE account = ?', account)
  }

  cleanup() {
    const now = Date.now()
    const {sql} = this.ctx.storage
    for (let i = 0; i < 10; i++) {
      const result = sql.exec('DELETE FROM records WHERE key IN (SELECT key FROM records WHERE expires <= ? ORDER BY expires LIMIT 1000)', now)
      if (result.rowsWritten < 1000) break
    }
  }
}
