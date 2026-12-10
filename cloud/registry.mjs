import {DurableObject} from 'cloudflare:workers'
import {clientTTL, day, globalByteLimit, globalRequestLimit, integer, pairTTL, unusedClientTTL} from './protocol.mjs'
import {referenceRegion, refreshReferencePrices} from '../server/reference-prices.mjs'

const minute = 60_000
const pairingFailureCeiling = 300
const counter = (sql, key) => sql.exec('SELECT value FROM records WHERE key = ?', key).toArray()[0]?.value ?? 0
const increment = (sql, key, expiry) => sql.exec(`INSERT INTO records VALUES (?, ?, 1, NULL)
  ON CONFLICT(key) DO UPDATE SET value = value + 1`, key, expiry)
const bucket = (now, size) => Math.floor(now / size)
const seconds = (now, expiry) => Math.ceil((expiry - now) / 1000)

// Independent OAuth client registrations never contain an account identifier.
export class CloudRegistry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    const {sql} = ctx.storage
    sql.exec('CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY, expires INTEGER NOT NULL, value ANY NOT NULL, account TEXT) STRICT')
    sql.exec('CREATE INDEX IF NOT EXISTS records_expiry ON records (expires)')
    sql.exec('CREATE INDEX IF NOT EXISTS records_account ON records (account) WHERE account IS NOT NULL')
  }

  limit(kind, address, human = false) {
    const now = Date.now()
    const today = bucket(now, day)
    const thisMinute = bucket(now, minute)
    const midnight = (today + 1) * day
    const rules = kind === 'signup'
      ? [[`limit:signup:${today}:${address}`, midnight, human ? 50 : 5], [`limit:signup:${today}`, midnight, integer(this.env.CLOUD_SIGNUP_DAILY, 1, 100_000, 100)]]
      // Every Armory lookup can reach the Blizzard Armory, so it has its own network and global ceilings.
      : kind === 'armory'
        ? [[`limit:armory:${thisMinute}:${address}`, (thisMinute + 1) * minute, 10],
          [`limit:armory-day:${today}:${address}`, midnight, human ? 150 : 50], [`limit:armory-day:${today}`, midnight, integer(this.env.CLOUD_ARMORY_DAILY, 1, 100_000, 200)], [`limit:armory:${thisMinute}`, (thisMinute + 1) * minute, 120]]
        : [[`limit:register:${thisMinute}:${address}`, (thisMinute + 1) * minute, 20],
          [`limit:register-day:${today}:${address}`, midnight, 120], [`limit:register-day:${today}`, midnight, integer(this.env.CLOUD_REGISTER_DAILY, 1, 100_000, 800)]]
    const {sql} = this.ctx.storage
    if (kind !== 'register' && (this.env.CLOUD_ENROLLMENT_PAUSED === '1' ||
        ['read', 'upload'].some(lane => {
          const row = sql.exec('SELECT value FROM records WHERE key = ?', `budget:${lane}:${today}`).toArray()[0]
          return row && JSON.parse(row.value).requests >= globalRequestLimit(this.env, lane) *
            integer(this.env.CLOUD_ENROLLMENT_CUTOFF_PERCENT, 1, 100, 75) / 100
        }))) return seconds(now, midnight)
    const restricted = rules.filter(([key, , limit]) => counter(sql, key) >= limit)
    if (restricted.length) return seconds(now, Math.max(...restricted.map(([, until]) => until)))
    this.ctx.storage.transactionSync(() => {
      for (const [key, expiry] of rules) increment(sql, key, expiry)
    })
    return 0
  }

  // A matched reviewer code passes the same lock and backoff checks as any code but, being valid, records no failure.
  probePair(address, hashes, review = false) {
    const now = Date.now()
    const period = bucket(now, minute)
    const expiry = (period + 1) * minute
    const global = `limit:pair:${period}`
    const local = global + ':' + address
    const {sql} = this.ctx.storage
    const lockKey = 'pair-lock:' + address
    const lock = sql.exec('SELECT expires FROM records WHERE key = ? AND expires > ?', lockKey, now).toArray()[0]
    if (lock) return {retry: seconds(now, lock.expires)}
    const attempts = counter(sql, local)
    const failures = counter(sql, global)
    // After a burst of failures, back off prefixes that failed while allowing a fresh prefix to pair.
    if (attempts >= 10 || (attempts > 0 && failures >= pairingFailureCeiling)) return {retry: seconds(now, expiry)}
    if (review) return {review: true}
    for (const hash of hashes) {
      const account = this.pairAccount(hash)
      if (account) return {account, hash}
    }
    if (failures >= pairingFailureCeiling) return {retry: seconds(now, expiry)}
    this.ctx.storage.transactionSync(() => {
      increment(sql, local, expiry)
      increment(sql, global, expiry)
      if (attempts === 9) sql.exec('INSERT OR REPLACE INTO records VALUES (?, ?, 1, NULL)', lockKey, now + minute)
    })
    return {}
  }

  reserveData(lane, requests, bytes, wantedBytes) {
    const now = Date.now()
    const today = bucket(now, day)
    const expiry = (today + 1) * day
    const key = `budget:${lane}:${today}`
    const {sql} = this.ctx.storage
    const row = sql.exec('SELECT value FROM records WHERE key = ?', key).toArray()[0]
    const used = row ? JSON.parse(row.value) : {requests: 0, bytes: 0}
    const granted = Math.max(0, Math.min(requests, globalRequestLimit(this.env, lane) - used.requests))
    const availableBytes = lane === 'upload' ? globalByteLimit(this.env) - used.bytes : 0
    if (requests && granted < 1) return {error: 'global_daily_requests', retry: seconds(now, expiry)}
    if (availableBytes < bytes) return {error: 'global_daily_bytes', retry: seconds(now, expiry)}
    const grant = {day: today, requests: granted, bytes: Math.min(availableBytes, wantedBytes)}
    used.requests += grant.requests
    used.bytes += grant.bytes
    sql.exec(`INSERT INTO records VALUES (?, ?, ?, NULL)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, expiry, JSON.stringify(used))
    return grant
  }

  ready() { return this.ctx.storage.sql.exec('SELECT 1 AS ready FROM records LIMIT 1').toArray().length >= 0 }

  register(id, client) {
    this.ctx.storage.sql.exec('INSERT INTO records VALUES (?, ?, ?, NULL)', 'client:' + id,
      Date.now() + unusedClientTTL, JSON.stringify(client))
  }

  touchClient(id) {
    this.ctx.storage.sql.exec('UPDATE records SET expires = ? WHERE key = ? AND expires < ?', Date.now() + clientTTL, 'client:' + id, Date.now() + clientTTL - 7 * day)
  }

  client(id) {
    const row = this.ctx.storage.sql.exec('SELECT value, expires FROM records WHERE key = ? AND expires > ?', 'client:' + id, Date.now())
      .toArray()[0]
    return row ? {...JSON.parse(row.value), expires: row.expires} : null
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

  // Shared TradeSkillMaster region prices (public data, no account data): keys reference:US, reference:EU and
  // their reference-meta: entries in this object's key-value storage.
  referencePrices(region) {
    return this.ctx.storage.kv.get('reference:' + referenceRegion(region)) ?? null
  }

  refreshReferencePrices() {
    const {kv} = this.ctx.storage
    this.referenceRefresh ??= refreshReferencePrices({log: () => {}, store: {
      meta: region => kv.get('reference-meta:' + region) ?? null,
      mark: (region, meta) => kv.put('reference-meta:' + region, meta),
      save: (region, json, meta) => this.ctx.storage.transactionSync(() => {
        kv.put('reference:' + region, json)
        kv.put('reference-meta:' + region, meta)
      }),
    }}).finally(() => { this.referenceRefresh = null })
    return this.referenceRefresh
  }

  async runCron() {
    this.cleanup()
    await this.refreshReferencePrices()
    const now = Date.now()
    const fresh = ['US', 'EU'].every(region => {
      const meta = this.ctx.storage.kv.get('reference-meta:' + region)
      return meta?.ok === true && now - meta.checkedAt < 30 * 3600_000
    })
    return fresh ? 'fresh' : 'stale'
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
