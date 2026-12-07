import { DurableObject } from 'cloudflare:workers'
import { FARM_DAYS } from './farm-tools.mjs'

const FARM_ROWS = 8192
const FARM_ROW_BYTES = 768
const farmKinds = new Set(['location', 'loot', 'moneyLoot', 'encounter', 'death', 'equip', 'repair'])
const utf8 = new TextEncoder()

// Previous companions sent both documents together on /live.
function takeMarket(state) {
  const scans = Object.create(null)
  for (const [id, c] of Object.entries(state.characters)) {
    const sections = c?.sections
    if (!sections) continue
    for (const key of ['ahScan', 'ahScanNeutral']) {
      if (!Object.hasOwn(sections, key)) continue
      const matching = scans[id] ??= {}
      matching[key] = sections[key]
      delete sections[key]
    }
  }
  const {priceHistory} = state
  delete state.priceHistory
  return priceHistory !== undefined || Object.keys(scans).length
    ? {version: 1, scans, priceHistory: priceHistory ?? {}} : null
}

// One strongly consistent copy of the live state. Workers KV can lag up to 60 s between
// locations and allows 1,000 writes a day on the Free plan, so live state lives here.
export class LiveState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS live (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS farm_event (
      owner TEXT NOT NULL, key TEXT NOT NULL, at REAL NOT NULL, json TEXT NOT NULL,
      PRIMARY KEY (owner, key))`)
    ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS farm_time ON farm_event (at)')
  }
  put(doc, market = false) {
    const { sql } = this.ctx.storage
    this.ctx.storage.transactionSync(() => {
      if (market) {
        this.putMarket(doc)
        return
      }
      const embedded = takeMarket(doc)
      if (embedded) this.putMarket(embedded)
      const farm = doc.farm
      delete doc.farm
      if (typeof farm?.id === 'string' && /^[\w-]{1,64}$/.test(farm.id) && Object.hasOwn(doc.characters, farm.id)
          && Array.isArray(farm.events)) this.appendFarm(farm)
      if (sql.exec("SELECT 1 FROM live WHERE k = '000000'").toArray().length) {
        // Move pre-split rows before the first small state replaces them.
        if (!embedded && !this.read('m*')) {
          const legacy = takeMarket(JSON.parse(this.read('[0-9]*')))
          if (legacy) this.putMarket(legacy)
        }
        sql.exec("DELETE FROM live WHERE k GLOB '[0-9]*'")
      }
      this.replace('s', JSON.stringify(doc))
    })
  }

  appendFarm({id, events}) {
    const {sql} = this.ctx.storage
    const now = Date.now() / 1000
    const cutoff = now - FARM_DAYS * 86400
    for (const e of events) {
      if (!farmKinds.has(e?.kind) || !Number.isFinite(e.eventTime) || e.eventTime < cutoff || e.eventTime > now + 60
          || typeof e.key !== 'string' || !/^[\w:-]{1,80}$/.test(e.key)) continue
      const json = JSON.stringify({kind: e.kind, eventTime: e.eventTime, data: e.data})
      if (utf8.encode(json).length > FARM_ROW_BYTES) continue
      sql.exec('INSERT OR IGNORE INTO farm_event (owner, key, at, json) VALUES (?, ?, ?, ?)', id, e.key, e.eventTime, json)
    }
    sql.exec('DELETE FROM farm_event WHERE at < ?', cutoff)
    sql.exec(`DELETE FROM farm_event WHERE rowid IN
      (SELECT rowid FROM farm_event ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?)`, FARM_ROWS)
  }

  getFarm(id = null) {
    const {sql} = this.ctx.storage
    const cutoff = Date.now() / 1000 - FARM_DAYS * 86400
    id ??= sql.exec('SELECT owner FROM farm_event WHERE at >= ? ORDER BY at DESC LIMIT 1', cutoff).toArray()[0]?.owner ?? null
    return {id, events: id ? sql.exec('SELECT json FROM farm_event WHERE at >= ? AND owner = ? ORDER BY at, rowid', cutoff, id)
      .toArray().map(row => JSON.parse(row.json)) : []}
  }

  putMarket(doc) {
    const json = JSON.stringify(doc)
    if (this.read('m*') !== json) this.replace('m', json)
  }

  replace(prefix, json) {
    const { sql } = this.ctx.storage
    sql.exec('DELETE FROM live WHERE k GLOB ?', prefix + '*')
    // 32K UTF-16 code units fit under 128 KiB even in UTF-8. Keep surrogate pairs together.
    for (let start = 0, part = 0; start < json.length; part++) {
      let end = Math.min(start + 32768, json.length)
      const code = json.charCodeAt(end - 1)
      if (end < json.length && code >= 0xd800 && code <= 0xdbff) end--
      sql.exec('INSERT INTO live (k, v) VALUES (?, ?)', prefix + String(part).padStart(6, '0'), json.slice(start, end))
      start = end
    }
  }

  read(pattern) {
    const rows = this.ctx.storage.sql.exec('SELECT v FROM live WHERE k GLOB ? ORDER BY k', pattern).toArray()
    return rows.length ? rows.map(row => row.v).join('') : null
  }

  get(includeMarket = true) {
    const state = this.read('s*')
    const json = state ?? this.read('[0-9]*')
    if (!json) return null
    const doc = JSON.parse(json)
    const market = includeMarket ? this.read('m*') : null
    if (market) {
      if (!state) takeMarket(doc)
      const {scans, priceHistory} = JSON.parse(market)
      for (const [id, sections] of Object.entries(scans)) {
        if (Object.hasOwn(doc.characters, id)) {
          const c = doc.characters[id]
          if (c) c.sections = {...c.sections, ...sections}
        }
      }
      doc.priceHistory = priceHistory
    }
    return doc
  }
}
