import { DurableObject } from 'cloudflare:workers'
import { FARM_DAYS } from './farm-tools.mjs'

const farmKinds = new Set(['location', 'loot', 'moneyLoot', 'encounter', 'death', 'equip', 'repair'])
const utf8 = new TextEncoder()
const farmRecord = e => farmKinds.has(e.kind) ? {kind: e.kind, eventTime: e.eventTime, data: e.data} : null
const combatRecord = e => Number.isFinite(e.duration) && e.duration > 0 && Array.isArray(e.abilities) ? {
  ...Object.fromEntries(['id', 'encounter', 'difficulty', 'instance', 'start', 'eventTime', 'duration', 'success',
    'damage', 'petDamage', 'deaths', 'petDeaths', 'ownerEvents'].map(k => [k, e[k]])),
  abilities: e.abilities.slice(0, 8).map(a => ({id: a.id, name: a.name, pet: a.pet, damage: a.damage})),
} : null
const histories = [
  {field: 'farm', rows: 'events', table: 'farm_event', limit: 8192, bytes: 768, pack: farmRecord},
  {field: 'combat', rows: 'encounters', table: 'combat_event', limit: 256, bytes: 3072, pack: combatRecord},
]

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
    for (const {table} of histories) {
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS ${table} (
        owner TEXT NOT NULL, key TEXT NOT NULL, at REAL NOT NULL, json TEXT NOT NULL,
        PRIMARY KEY (owner, key))`)
      const index = table === 'farm_event' ? 'farm_time' : 'combat_time'
      ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS ${index} ON ${table} (at)`)
    }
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
      for (const spec of histories) {
        const history = doc[spec.field]
        delete doc[spec.field]
        if (typeof history?.id === 'string' && /^[\w-]{1,64}$/.test(history.id) && Object.hasOwn(doc.characters, history.id)
            && Array.isArray(history[spec.rows])) this.#appendHistory(spec, history.id, history[spec.rows])
      }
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

  #appendHistory({table, limit, bytes, pack}, id, events) {
    const {sql} = this.ctx.storage
    const now = Date.now() / 1000
    const cutoff = now - FARM_DAYS * 86400
    for (const e of events) {
      if (!Number.isFinite(e?.eventTime) || e.eventTime < cutoff || e.eventTime > now + 60
          || typeof e.key !== 'string' || !/^[\w:-]{1,80}$/.test(e.key)) continue
      const record = pack(e)
      if (!record) continue
      const json = JSON.stringify(record)
      if (utf8.encode(json).length > bytes) continue
      sql.exec(`INSERT OR IGNORE INTO ${table} (owner, key, at, json) VALUES (?, ?, ?, ?)`, id, e.key, e.eventTime, json)
    }
    sql.exec(`DELETE FROM ${table} WHERE at < ?`, cutoff)
    sql.exec(`DELETE FROM ${table} WHERE rowid IN
      (SELECT rowid FROM ${table} ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?)`, limit)
  }

  #getHistory({table, rows}, id) {
    const {sql} = this.ctx.storage
    const cutoff = Date.now() / 1000 - FARM_DAYS * 86400
    id ??= sql.exec(`SELECT owner FROM ${table} WHERE at >= ? ORDER BY at DESC LIMIT 1`, cutoff).toArray()[0]?.owner ?? null
    return {id, [rows]: id ? sql.exec(`SELECT json FROM ${table} WHERE at >= ? AND owner = ? ORDER BY at, rowid`, cutoff, id)
      .toArray().map(row => JSON.parse(row.json)) : []}
  }

  getFarm(id = null) { return this.#getHistory(histories[0], id) }

  getCombat(id = null) { return this.#getHistory(histories[1], id) }

  historyStatus(id = null) {
    const cutoff = Date.now() / 1000 - FARM_DAYS * 86400
    const {sql} = this.ctx.storage
    return Object.fromEntries(histories.map(({field, table}) => {
      const row = sql.exec(`SELECT count(*) AS count, max(at) AS newest FROM ${table} WHERE at >= ? AND (? IS NULL OR owner = ?)`,
        cutoff, id, id).one()
      return [field, {count: row.count, as_of: row.newest ? new Date(row.newest * 1000).toISOString() : null}]
    }))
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
