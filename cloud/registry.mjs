import {DurableObject} from 'cloudflare:workers'
import {newsRegion, refreshNews} from '../server/forever-news.mjs'
import {allowedOrigins, clientTTL, connectTTL, day, globalByteLimit, globalRequestLimit, integer, pairTTL, random, reviewOnly, sameSecret, signingKeys, unusedClientTTL} from './protocol.mjs'
import {readReferenceHistory, referenceRegion, refreshReferencePrices, saveReferenceDay} from '../server/reference-prices.mjs'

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
    sql.exec(`CREATE TABLE IF NOT EXISTS connect_transactions (
      id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL UNIQUE, flow TEXT NOT NULL, browser TEXT NOT NULL,
      landing TEXT, handoff TEXT, provider TEXT, created INTEGER NOT NULL, expires INTEGER NOT NULL,
      retain_until INTEGER NOT NULL, account TEXT, generation TEXT, receipt TEXT, signing_key TEXT,
      claim_version INTEGER NOT NULL DEFAULT 0, approved INTEGER NOT NULL DEFAULT 0,
      outcome TEXT, legacy_attempt TEXT) STRICT`)
    sql.exec('CREATE INDEX IF NOT EXISTS connect_retention ON connect_transactions (retain_until)')
    sql.exec('CREATE TABLE IF NOT EXISTS connect_limits (key TEXT PRIMARY KEY, period INTEGER NOT NULL, count INTEGER NOT NULL) STRICT')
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

  createConnect(transaction, flow, provider, browser, landing, address) {
    const now = Date.now()
    const period = bucket(now, minute)
    const rules = [['global', 240], ['net:' + address, 20], ['browser:' + browser, 12], ['client:' + flow.client, 8]]
    const {sql} = this.ctx.storage
    return this.ctx.storage.transactionSync(() => {
      this.#pruneConnect(now, 16)
      const existing = this.#transaction(transaction, now)
      if (existing) return !existing.outcome && existing.expires > now ? {id: existing.id, handoff: existing.handoff} : null
      sql.exec('DELETE FROM connect_limits WHERE period < ?', period)
      const count = key => sql.exec('SELECT count FROM connect_limits WHERE key = ?', key).toArray()[0]?.count ?? 0
      if (rules.some(([key, max]) => count(key) >= max)) return null
      for (const [key] of rules) sql.exec(`INSERT INTO connect_limits VALUES (?, ?, 1)
        ON CONFLICT(key) DO UPDATE SET count = count + 1`, key, period)
      const id = random(16), handoff = random()
      sql.exec(`INSERT INTO connect_transactions (id, transaction_id, flow, browser, landing, handoff, provider, created, expires, retain_until)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, transaction, JSON.stringify(flow), browser, landing, handoff, provider,
        now, now + connectTTL, now + connectTTL)
      return {id, handoff}
    })
  }

  #transaction(transaction, now) {
    const {sql} = this.ctx.storage
    sql.exec('DELETE FROM connect_transactions WHERE transaction_id = ? AND retain_until <= ?', transaction, now)
    return sql.exec('SELECT * FROM connect_transactions WHERE transaction_id = ?', transaction).toArray()[0]
  }

  #connect(id, origin, companion = false) {
    const row = this.ctx.storage.sql.exec('SELECT * FROM connect_transactions WHERE id = ? AND expires > ?', id, Date.now()).toArray()[0]
    if (!row?.handoff) return null
    const flow = JSON.parse(row.flow)
    const family = allowedOrigins(this.env)
    // Only companion requests may cross the configured primary–legacy pair. Browser finish stays on its issuer.
    const sameIssuer = flow.origin === origin ||
      (companion && family.size === 2 && family.has(this.env.CLOUD_ORIGIN) && family.has(origin) && family.has(flow.origin))
    return sameIssuer && !reviewOnly(flow.redirect) ? {...row, flow} : null
  }

  connectSummary(id, origin, handoff) {
    const row = this.#connect(id, origin, true)
    return row && !row.outcome && sameSecret(row.handoff, handoff)
      ? {provider_name: row.provider, created_at: new Date(row.created).toISOString(), expires_at: new Date(row.expires).toISOString()} : null
  }

  claimConnect(id, origin, handoff, account, generation, signingKey) {
    return this.ctx.storage.transactionSync(() => {
      const row = this.#connect(id, origin, true)
      if (!row || row.outcome || !sameSecret(row.handoff, handoff)) return {status: 'gone'}
      if (row.account !== null && (row.account !== account || row.generation !== generation)) return {status: 'conflict'}
      let version = row.claim_version
      if (!row.approved) {
        version++
        this.ctx.storage.sql.exec(`UPDATE connect_transactions SET account = ?, generation = ?, receipt = ?,
          signing_key = ?, claim_version = ? WHERE id = ?`, account, generation, random(), signingKey, version, id)
      }
      return {status: 'ok', flow: row.flow, expires: row.expires, approved: Boolean(row.approved), version}
    })
  }

  releaseConnect(id, version) {
    this.ctx.storage.sql.exec(`UPDATE connect_transactions SET account = NULL, generation = NULL, receipt = NULL, signing_key = NULL
      WHERE id = ? AND claim_version = ? AND approved = 0 AND outcome IS NULL`, id, version)
  }

  confirmConnect(id, origin, version) {
    return this.ctx.storage.transactionSync(() => {
      const row = this.#connect(id, origin, true)
      if (!row || row.outcome || !row.account || row.claim_version !== version) return null
      this.ctx.storage.sql.exec('UPDATE connect_transactions SET approved = 1 WHERE id = ?', id)
      return {receipt: row.receipt, finish_origin: row.flow.origin}
    })
  }

  finishConnect(id, origin, proof, receipt, decision = null) {
    return this.ctx.storage.transactionSync(() => {
      const row = this.#connect(id, origin)
      if (!row?.approved || (row.outcome && row.outcome !== 'connect') ||
          !sameSecret(decision ? row.browser : row.landing, proof) || !sameSecret(row.receipt, receipt) ||
          !signingKeys(this.env).some(key => key.id === row.signing_key)) return null
      if (decision === 'cancel' && row.outcome) return null
      if (decision && !row.outcome) {
        this.ctx.storage.sql.exec('UPDATE connect_transactions SET outcome = ?, retain_until = ? WHERE id = ?',
          decision === 'cancel' ? 'cancelled' : 'connect', Date.now() + pairTTL, id)
        if (decision === 'cancel') this.#clearConnectProofs(row.id)
      }
      return {flow: row.flow, provider: row.provider, account: row.account, generation: row.generation,
        version: row.claim_version, keyId: row.signing_key}
    })
  }

  beginLegacyConnect(transaction, flow, browser, cancel) {
    const {sql} = this.ctx.storage
    return this.ctx.storage.transactionSync(() => {
      const now = Date.now()
      this.#pruneConnect(now, 16)
      const row = this.#transaction(transaction, now)
      if (row?.outcome) return null
      const attempt = random(16)
      const outcome = cancel ? 'cancelled' : 'legacy'
      if (row) sql.exec('UPDATE connect_transactions SET outcome = ?, legacy_attempt = ?, retain_until = ? WHERE id = ?',
        outcome, attempt, now + pairTTL, row.id)
      else sql.exec(`INSERT INTO connect_transactions (id, transaction_id, flow, browser, created, expires, retain_until, outcome, legacy_attempt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      random(16), transaction, JSON.stringify(flow), browser, now, now + connectTTL, now + pairTTL, outcome, attempt)
      if (row && cancel) this.#clearConnectProofs(row.id)
      return attempt
    })
  }

  releaseLegacyConnect(transaction, attempt) {
    this.ctx.storage.sql.exec(`UPDATE connect_transactions SET outcome = NULL, legacy_attempt = NULL, retain_until = expires
      WHERE transaction_id = ? AND outcome = 'legacy' AND legacy_attempt = ?`, transaction, attempt)
  }

  #clearConnectProofs(id) {
    this.ctx.storage.sql.exec('UPDATE connect_transactions SET handoff = NULL, landing = NULL, receipt = NULL WHERE id = ?', id)
  }

  #pruneConnect(now, limit) {
    const {sql} = this.ctx.storage
    return sql.exec(`DELETE FROM connect_transactions WHERE id IN
      (SELECT id FROM connect_transactions WHERE retain_until <= ? ORDER BY retain_until LIMIT ?)`, now, limit).rowsWritten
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

  // Shared TradeSkillMaster prices, daily history and refresh metadata. No account data.
  referencePrices(region, items) {
    const {kv, sql} = this.ctx.storage
    const key = referenceRegion(region)
    return items === undefined ? kv.get('reference:' + key) ?? null : readReferenceHistory(sql, key, items)
  }

  refreshReferencePrices() {
    const {kv} = this.ctx.storage
    this.referenceRefresh ??= refreshReferencePrices({log: () => {}, store: {
      meta: region => kv.get('reference-meta:' + region) ?? null,
      mark: (region, meta) => kv.put('reference-meta:' + region, meta),
      save: (region, json, meta, daily) => this.ctx.storage.transactionSync(() => {
        kv.put('reference:' + region, json)
        kv.put('reference-meta:' + region, meta)
        saveReferenceDay(this.ctx.storage.sql, region, daily)
      }),
    }}).finally(() => { this.referenceRefresh = null })
    return this.referenceRefresh
  }

  officialNews(region) {
    return this.ctx.storage.kv.get('official-news:' + newsRegion(region)) ?? null
  }

  // Hosted accounts have no LIVE binding. Share one regional document between
  // journal and craft. Only cron contacts the forums and persists a checkpoint.
  async refreshOfficialNews() {
    const refresh = async region => {
      const previous = this.officialNews(region)
      const state = previous ? JSON.parse(previous) : {}
      const cache = await refreshNews({region, state, save: () => {}, fetcher: (url, init) => fetch(url, {...init, redirect: 'manual'})})
      if (!cache.checkedAt) delete cache.market
      const json = JSON.stringify(cache)
      if (json !== previous && new TextEncoder().encode(json).length < 1_900_000) {
        this.ctx.storage.kv.put('official-news:' + region, json)
      }
    }
    this.newsRefresh ??= Promise.allSettled(['US', 'EU'].map(refresh)).finally(() => { this.newsRefresh = null })
    await this.newsRefresh
  }

  async runCron() {
    this.cleanup()
    await Promise.all([this.refreshReferencePrices(), this.refreshOfficialNews()])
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
    sql.exec('DELETE FROM connect_limits WHERE period < ?', bucket(now, minute))
    for (let i = 0; i < 10; i++) {
      const result = sql.exec('DELETE FROM records WHERE key IN (SELECT key FROM records WHERE expires <= ? ORDER BY expires LIMIT 1000)', now)
      if (result.rowsWritten < 1000) break
    }
    for (let i = 0; i < 10; i++) {
      if (this.#pruneConnect(now, 1000) < 1000) break
    }
  }
}
