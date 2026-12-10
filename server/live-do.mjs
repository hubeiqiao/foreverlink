import { DurableObject } from 'cloudflare:workers'
import { FARM_DAYS } from './farm-tools.mjs'
import {assembleState, callTool, cleanLive, mergeMarket, needsMarket} from './mcp-core.mjs'
import {loadCatalog, needsNews} from './tool-query.mjs'
import {newsRegion, refreshNews} from './forever-news.mjs'
import {primeQuestIndex} from './quest-tools.mjs'
import {primeGearIndex} from './gear-tools.mjs'
import {ArmoryCache, loadArmory, migrateArmoryRecord} from './armory.mjs'
import {projectMarket} from './live-schema.mjs'
import {REFERENCE_OBJECT, cachedReference, needsReference, referenceRegion, refreshReferencePrices} from './reference-prices.mjs'

const generation = (d, kind) => Number.isSafeInteger(d?.generation) ? (d.generation < 1e11 ? d.generation * 1000 : d.generation)
  : Date.parse(kind === 'catalog' ? d?.as_of : Object.values(d?.savedUTC || {}).sort().at(-1)) || 0
const latestAt = d => d?.updatedAt ?? d?.heartbeat?.at ?? 0
const farmKinds = new Set(['location', 'loot', 'moneyLoot', 'encounter', 'death', 'equip', 'repair'])
const utf8 = new TextEncoder()
const farmFields = {location: ['zone', 'mapID', 'instance', 'instanceID'], loot: ['id', 'count', 'name', 'instance', 'vendor', 'bind'],
  moneyLoot: ['copper'], encounter: ['instance'], death: [], equip: ['items'], repair: ['copper', 'missing']}
const farmRecord = e => farmKinds.has(e.kind) ? {kind: e.kind, eventTime: e.eventTime,
  data: Object.fromEntries(farmFields[e.kind].filter(k => Object.hasOwn(e.data ?? {}, k)).map(k => [k, e.data[k]]))} : null
const combatRecord = e => Number.isFinite(e.duration) && e.duration > 0 && Array.isArray(e.abilities) ? {
  ...Object.fromEntries(['id', 'encounter', 'difficulty', 'instance', 'start', 'eventTime', 'duration', 'success',
    'damage', 'petDamage', 'deaths', 'petDeaths', 'ownerEvents'].map(k => [k, e[k]])),
  ...(typeof e.petDamageObserved === 'boolean' ? {petDamageObserved: e.petDamageObserved} : {}),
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
  const {priceHistory, historyCoverage} = state
  delete state.priceHistory
  delete state.historyCoverage
  return priceHistory !== undefined || historyCoverage !== undefined || Object.keys(scans).length
    ? {version: 1, scans, priceHistory: priceHistory ?? {}, historyCoverage} : null
}

// One strongly consistent copy of the live state. Workers KV can lag up to 60 s between
// locations and allows 1,000 writes a day on the Free plan, so live state lives here.
export class LiveState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.documents = new Map()
    this.liveCache = new Map()
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS live (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
    const armory = JSON.parse(this.read('a*') ?? 'null')
    const migrated = migrateArmoryRecord(armory)
    if (migrated !== armory) ctx.storage.transactionSync(() => this.replace('a', JSON.stringify(migrated)))
    for (const {table} of histories) {
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS ${table} (
        owner TEXT NOT NULL, key TEXT NOT NULL, at REAL NOT NULL, json TEXT NOT NULL,
        PRIMARY KEY (owner, key))`)
      const index = table === 'farm_event' ? 'farm_time' : 'combat_time'
      ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS ${index} ON ${table} (at)`)
    }
  }
  async document(kind) {
    if (this.documents.has(kind)) return this.documents.get(kind)
    const json = this.read(kind === 'snapshot' ? 'p*' : 'q*')
    let doc = json ? JSON.parse(json) : null
    if (!doc && this.env.DATA) {
      if (kind === 'snapshot') doc = await this.env.DATA.get('latest', 'json')
      else {
        const atomic = await this.env.DATA.get('catalog', 'json')
        if (atomic) doc = atomic
        else {
          const [db, gear] = await Promise.all([this.env.DATA.get('questdb', 'json'), this.env.DATA.get('gear', 'json')])
          if (db) doc = {...db, gear: db.gear ?? (db.generation != null && gear?.generation === db.generation ? gear : null)}
        }
      }
    }
    if (kind === 'snapshot' && doc?.characters?.length > 1) {
      const owner = doc.characters.filter(c => c?.context)
      doc = {...doc, characters: owner.length === 1 ? owner : []}
    }
    if (!this.documents.has(kind)) {
      if (kind === 'catalog') {
        primeQuestIndex(doc)
        primeGearIndex(doc?.gear)
      }
      this.documents.set(kind, doc)
    }
    return this.documents.get(kind)
  }

  async putDocument(kind, doc) {
    if (kind !== 'snapshot' && kind !== 'catalog') throw Error('Unknown document kind')
    await this.document(kind)
    const current = this.documents.get(kind)
    const version = generation(doc, kind), prior = generation(current, kind)
    if (current && version < prior) return false
    if (current && version && version === prior && doc.generation != null && current.generation != null) {
      return JSON.stringify(doc) === JSON.stringify(current)
    }
    if (kind === 'catalog') {
      primeQuestIndex(doc)
      primeGearIndex(doc.gear)
    }
    this.ctx.storage.transactionSync(() => this.replace(kind === 'snapshot' ? 'p' : 'q', JSON.stringify(doc)))
    this.documents.set(kind, doc)
    return true
  }

  officialNews() {
    return this.read('n*')
  }

  async refreshOfficialNews(region) {
    if (!this.newsRefresh) {
      this.newsRefresh = refreshNews({region, state: JSON.parse(this.officialNews() ?? '{}'),
        save: cache => this.ctx.storage.transactionSync(() => this.replace('n', JSON.stringify(cache))),
      })
    }
    try {
      await this.newsRefresh
    } finally {
      this.newsRefresh = null
    }
  }

  // Region reference prices live in one object per Worker (keys tUS*, tEU* and their small rUS*, rEU* metadata).
  referencePrices(region) {
    return this.read('t' + referenceRegion(region) + '*')
  }

  async refreshReferencePrices() {
    this.referenceRefresh ??= refreshReferencePrices({store: {
      meta: region => JSON.parse(this.read('r' + region + '*') ?? 'null'),
      mark: (region, meta) => this.ctx.storage.transactionSync(() => this.replace('r' + region, JSON.stringify(meta))),
      save: (region, json, meta) => this.ctx.storage.transactionSync(() => {
        this.replace('t' + region, json)
        this.replace('r' + region, JSON.stringify(meta))
      }),
    }}).finally(() => { this.referenceRefresh = null })
    return this.referenceRefresh
  }

  async callTool(name, args) {
    const [snapshot, db] = await Promise.all([this.document('snapshot'),
      loadCatalog(name) ? this.document('catalog') : null])
    const state = this.get(needsMarket.has(name))
    const owner = snapshot?.characters?.[0]?.id ?? state?.currentCharacter
    const region = newsRegion(snapshot?.region ?? state?.region)
    const newsDocument = needsNews.has(name) && this.env.LIVE
      ? await this.env.LIVE.get(this.env.LIVE.idFromName('official-news-' + region)).officialNews().catch(() => null)
      : null
    // The linked Armory character and its last result live in this object's storage, one per owner or Cloud account.
    this.armory ??= new ArmoryCache({
      read: () => JSON.parse(this.read('a*') ?? 'null'),
      write: value => this.ctx.storage.transactionSync(() => this.replace('a', JSON.stringify(value))),
    })
    const armory = await loadArmory(name, args, this.armory, {hasAddon: Boolean(owner)})
    // Cloud accounts pass their own reader; a self-hosted Worker reads its shared reference object.
    const loadReference = this.env.referencePrices ?? (this.env.LIVE
      ? region => this.env.LIVE.get(this.env.LIVE.idFromName(REFERENCE_OBJECT)).referencePrices(region) : null)
    let referencePrices = null
    if (needsReference.has(name) && loadReference) {
      const region = referenceRegion(snapshot?.region, state?.region, JSON.parse(this.read('a*') ?? 'null')?.link?.region)
      referencePrices = {region, doc: await cachedReference(region, loadReference)}
    }
    const input = assembleState(snapshot, state, db, {
      armory, referencePrices,
      news: newsDocument ? JSON.parse(newsDocument) : null,
      farm: name === 'farm_report' ? this.getFarm(owner) : null,
      combat: name === 'my_combat' ? this.getCombat(owner) : null,
      histories: name === 'whoami' ? this.historyStatus(owner) : null,
    })
    return callTool(name, args, input)
  }

  async put(doc, market = false) {
    const snapshot = await this.document('snapshot')
    const owner = snapshot?.characters?.[0]?.id ?? this.get(false)?.currentCharacter
    const ids = market ? [...Object.keys(doc.scans), ...Object.keys(doc.priceHistory)] : Object.keys(doc.characters)
    if (owner && ids.some(id => id !== owner)) return false
    const { sql } = this.ctx.storage
    return this.ctx.storage.transactionSync(() => {
      if (market) {
        return this.putMarket(doc)
      }
      const embedded = takeMarket(doc)
      const previous = this.get(false)
      if (latestAt(doc) < latestAt(previous)) return false
      cleanLive(doc)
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
          if (legacy) this.putMarket(projectMarket(legacy))
        }
        sql.exec("DELETE FROM live WHERE k GLOB '[0-9]*'")
      }
      this.replace('s', JSON.stringify(doc))
      this.liveCache.clear()
      this.liveCache.set(false, doc)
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
    const old = this.read('m*')
    if (old) {
      const previous = projectMarket(JSON.parse(old))
      if (previous.generation != null && doc.generation == null) {
        doc = {...doc, generation: previous.generation, priceHistory: previous.priceHistory,
          historyCoverage: previous.historyCoverage}
      } else if (generation(doc) < generation(previous)) return false
      doc.scans = Object.assign(Object.create(null), doc.scans)
      for (const [id, rows] of Object.entries(previous.scans || {})) {
        const next = doc.scans[id] ??= {}
        for (const [section, value] of Object.entries(rows)) {
          if ((next[section]?.data?.at ?? 0) < (value?.data?.at ?? 0)) next[section] = value
        }
      }
    }
    const json = JSON.stringify(doc)
    if (old !== json) {
      this.replace('m', json)
      this.liveCache.delete(true)
    }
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
    if (this.liveCache.has(includeMarket)) return this.liveCache.get(includeMarket)
    const state = this.read('s*')
    const json = state ?? this.read('[0-9]*')
    if (!json) return null
    const doc = cleanLive(JSON.parse(json))
    const market = includeMarket ? this.read('m*') : null
    if (market) {
      if (!state) takeMarket(doc)
      mergeMarket(doc, JSON.parse(market))
    }
    this.liveCache.set(includeMarket, doc)
    return doc
  }
}
