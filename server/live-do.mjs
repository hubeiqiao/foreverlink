import { DurableObject } from 'cloudflare:workers'
import { FARM_DAYS } from './farm-tools.mjs'
import {assembleState, callTool, cleanLive, mergeMarket, needsMarket, reportSaveWait, reportUploadFailure} from './mcp-core.mjs'
import {characterCard} from './character-card.mjs'
import {compactScalar, loadCatalog, needsNews} from './tool-query.mjs'
import {cachedMarketNews, newsRegion, refreshNews} from './forever-news.mjs'
import {primeQuestIndex} from './quest-tools.mjs'
import {primeGearIndex} from './gear-tools.mjs'
import {ArmoryCache, loadArmory, migrateArmoryRecord} from './armory.mjs'
import {COMBAT_RECORD_BYTES, RAID_RECORD_BYTES, combatRecord, newerCraftSequence, projectMarket, raidRecord, restoreCraftCooldowns} from './live-schema.mjs'
import {REFERENCE_OBJECT, cachedReference, needsReference, readReferenceHistory, referenceRegion, refreshReferencePrices,
  saveReferenceDay, withReferenceHistory} from './reference-prices.mjs'
import {publicAuctionTools} from './public-auctions.mjs'
import {withPublicMarket} from './public-market-results.mjs'
import {withForeverRecipe} from './forever-recipe-result.mjs'
import {WuxianRecipeCache} from './wuxian-recipes.mjs'
import {reserveFeedback, UsageStore} from './usage-store.mjs'
import {accountHash, background, utcDay} from './usage-metrics.mjs'
import {capturedIdentity, collisionGuard, describeCharacter, hideMixedStorage, identityWarning, isolateReturn,
  observeChanges, withMarketCapture} from './character-records.mjs'
import {preRaidRequest} from './pre-raid.mjs'
import {levelingRequest} from './leveling.mjs'
import {archiveStock, craftReportRequested, feedStatus, inventoryNames, marketNotesRequested, marketScanTimes, observedCharacterName} from './live-tools.mjs'
import {mergeSavedBank} from './bank.mjs'
import {documentOrder, generation, latestAt, liveOrder} from './upload-order.mjs'

const checkpointInterval = 2 * 60 * 60_000
const secondsPerDay = 86_400
// How long live data for another character waits for that character's save before it switches on its own.
const switchWait = 3 * 60_000
// Two computers playing at once never switch, so stop asking for auction retries after a while.
const switchRetry = 10 * 60_000
const farmKinds = new Set(['location', 'loot', 'moneyLoot', 'encounter', 'death', 'equip', 'repair', 'timeline'])
const utf8 = new TextEncoder()
// The projection's own event key shape (server/live-schema.mjs eventKey). Companion skill-up keys end in a
// fractional log-line time, so the dot is part of the shape.
const HISTORY_KEY = /^[\w:.-]{1,96}$/
const farmFields = {location: ['zone', 'mapID', 'instance', 'instanceID'], loot: ['id', 'count', 'name', 'instance', 'vendor', 'bind'],
  timeline: [], moneyLoot: ['copper'], encounter: ['instance'], death: [], equip: ['items'], repair: ['copper', 'missing']}
const farmRecord = e => farmKinds.has(e.kind) ? {kind: e.kind, eventTime: e.eventTime, ...(e.recent ? {recent: e.recent} : {}),
  data: Object.fromEntries(farmFields[e.kind].filter(k => Object.hasOwn(e.data ?? {}, k)).map(k => [k, e.data[k]]))} : null
const histories = [
  {field: 'farm', rows: 'events', table: 'farm_event', limit: 8192, bytes: 768, pack: farmRecord},
  {field: 'combat', rows: 'encounters', table: 'combat_event', limit: 256, bytes: COMBAT_RECORD_BYTES, pack: combatRecord},
  // The group breakdown arrives inside each combat encounter and is kept apart, keyed by the same encounter key,
  // so owner-only reads never load it. Same owner, retention window and row count as the combat history.
  {field: 'raid', source: 'combat', rows: 'encounters', table: 'raid_event', limit: 256, bytes: RAID_RECORD_BYTES, pack: raidRecord},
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

// A delta is relative to the last checkpoint, so a cold read only needs two documents.
function captureDelta(base, next) {
  const operations = []
  function compare(before, after, path) {
    if (before === after) return
    if (before && after && typeof before === 'object' && typeof after === 'object' &&
        !Array.isArray(before) && !Array.isArray(after)) {
      for (const key of Object.keys(before)) {
        if (!Object.hasOwn(after, key)) operations.push([path.concat(key)])
      }
      for (const [key, value] of Object.entries(after)) {
        compare(Object.hasOwn(before, key) ? before[key] : undefined, value, path.concat(key))
      }
    } else if (path.at(-1) === 'events' && Array.isArray(before) && Array.isArray(after) && after.length) {
      // The recent timeline is a rolling ring. Keep its overlapping suffix and store the new events.
      const offset = before.findIndex(event => event.key === after[0].key)
      const overlap = Math.min(before.length - offset, after.length)
      if (offset >= 0 && JSON.stringify(before.slice(offset, offset + overlap)) === JSON.stringify(after.slice(0, overlap))) {
        if (offset || overlap !== before.length || overlap !== after.length) {
          operations.push([path, after.slice(overlap), [offset, offset + overlap]])
        }
      } else operations.push([path, after])
    } else if (JSON.stringify(before) !== JSON.stringify(after)) {
      operations.push([path, after])
    }
  }
  compare(base, next, [])
  return operations
}

function applyCaptureDelta(content, delta) {
  for (const [path, value, overlap] of delta) {
    const key = path.at(-1)
    const row = path.slice(0, -1).reduce((node, part) => node[part], content)
    if (value === undefined) delete row[key]
    else Object.defineProperty(row, key, {value: overlap ? row[key].slice(...overlap).concat(value) : value,
      enumerable: true, writable: true, configurable: true})
  }
  return content
}

// One strongly consistent copy of the live state. Workers KV can lag up to 60 s between
// locations and allows 1,000 writes a day on the Free plan, so live state lives here.
export class LiveState extends DurableObject {
  #usageStore
  #usageDay
  #recipes

  #foreverRecipe(request) {
    this.#recipes ??= new WuxianRecipeCache(this.ctx.storage.kv)
    return this.#recipes.resolve(request, pending => this.ctx.waitUntil(pending))
  }

  #usage() { return this.#usageStore ??= new UsageStore(this.ctx.storage) }

  #pruneUsage() {
    const day = utcDay()
    if (this.#usageDay === day) return
    this.#usage().prune()
    this.#usageDay = day
  }

  recordCallMetric(row, hash) {
    this.#pruneUsage()
    this.#usage().record(row, hash)
  }

  queueFeedback(row) {
    if (!reserveFeedback(this.ctx.storage.kv)) return false
    background(pending => this.ctx.waitUntil(pending), async () => {
      const hash = await accountHash(this.env.USAGE_SALT ?? this.env.WRITE_TOKEN, this.env.OAUTH_OWNER_ID ?? 'owner', 'feedback')
      this.#pruneUsage()
      this.#usage().save(row, hash)
    })
    return true
  }

  pendingFeedback() { this.#pruneUsage(); return this.#usage().pending() }
  acknowledgeFeedback(ids) { this.#usage().acknowledge(ids) }

  constructor(ctx, env) {
    super(ctx, env)
    this.documents = new Map()
    this.liveCache = new Map()
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS live (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
    // Additive migration. Older Worker versions can still read the live and history tables.
    ctx.storage.transactionSync(() => {
      const {sql} = ctx.storage
      sql.exec('CREATE TABLE IF NOT EXISTS live_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID')

    })
    const armory = JSON.parse(this.read('a*') ?? 'null')
    const migrated = migrateArmoryRecord(armory)
    if (migrated !== armory) ctx.storage.transactionSync(() => this.replace('a', JSON.stringify(migrated)))
    for (const {table} of histories) {
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS ${table} (
        owner TEXT NOT NULL, key TEXT NOT NULL, at REAL NOT NULL, json TEXT NOT NULL,
        PRIMARY KEY (owner, key))`)
      const index = table.replace(/_event$/, '_time')
      ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS ${index} ON ${table} (at)`)
    }
    this.#migrateHistory()
    // Older objects may already have group rows but no expiry alarm.
    const next = this.pruneRaids()
    if (Number.isFinite(next)) ctx.blockConcurrencyWhile(() => this.#scheduleRaids(next))
  }

  pruneRaids() {
    const {sql} = this.ctx.storage
    const window = FARM_DAYS * secondsPerDay
    sql.exec('DELETE FROM raid_event WHERE at < ?', Date.now() / 1000 - window)
    const first = sql.exec('SELECT min(at) AS at FROM raid_event').one().at
    // Reads include the exact cutoff. Wake at the first millisecond after it.
    return first == null ? Infinity : Math.floor((first + window) * 1000) + 1
  }

  async #scheduleRaids(next) {
    if (!Number.isFinite(next)) return
    // Hosted objects share this alarm with account expiry and pending approvals.
    const current = await this.ctx.storage.getAlarm()
    if (current === null || next < current) await this.ctx.storage.setAlarm(next)
  }

  async alarm() {
    // Self-hosted LiveState owns its alarm. CloudAccount combines all its deadlines.
    await this.#scheduleRaids(this.pruneRaids())
  }
  #migrateHistory() {
    const {sql} = this.ctx.storage
    // Schema 3 adds raid_event_daily. Every step is idempotent, so a rerun after a rollback is harmless.
    if (sql.exec("SELECT v FROM live_meta WHERE k = 'schema'").toArray()[0]?.v === '3') return
    this.ctx.storage.transactionSync(() => {
      for (const {table} of histories) {
        const summary = table + '_daily'
        sql.exec(`CREATE TABLE IF NOT EXISTS ${summary} (
          owner TEXT NOT NULL, day INTEGER NOT NULL, count INTEGER NOT NULL, newest REAL NOT NULL, PRIMARY KEY(owner, day))`)
        sql.exec(`INSERT OR IGNORE INTO ${summary}
          SELECT owner, CAST(at / 86400 AS INTEGER), count(*), max(at) FROM ${table} GROUP BY owner, CAST(at / 86400 AS INTEGER)`)
        sql.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_added AFTER INSERT ON ${table} BEGIN
          INSERT INTO ${summary} VALUES (new.owner, CAST(new.at / 86400 AS INTEGER), 1, new.at)
          ON CONFLICT(owner, day) DO UPDATE SET count = count + 1, newest = max(newest, new.at);
        END`)
        sql.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_removed AFTER DELETE ON ${table} BEGIN
          DELETE FROM ${summary} WHERE owner = old.owner AND day = CAST(old.at / 86400 AS INTEGER) AND count = 1;
          UPDATE ${summary} SET count = count - 1 WHERE owner = old.owner AND day = CAST(old.at / 86400 AS INTEGER);
        END`)
      }
      sql.exec("INSERT OR REPLACE INTO live_meta VALUES ('schema', '3')")
    })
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

  async putDocument(kind, doc, receivedAt) {
    if (kind !== 'snapshot' && kind !== 'catalog') throw Error('Unknown document kind')
    await this.document(kind)
    const current = this.documents.get(kind)
    const version = generation(doc, kind)
    const prior = this.env.hosted && current?.uploadClock?.stamp != null ? current.uploadClock.stamp : generation(current, kind)
    const replay = version > 0 && version === prior && doc.generation != null && current?.generation != null
    if (this.env.hosted) {
      // Compare unmodified retries of pre-clamp documents to the original bytes.
      const rejected = (!replay || current.uploadClock) && documentOrder(doc, current, kind, receivedAt)
      if (rejected) return {rejected}
    } else if (current && version < prior) return false
    let previous
    if (kind === 'snapshot') {
      const next = doc.characters[0]
      const returning = next.id !== current?.characters?.[0]?.id && this.hasAlt(next.id)
      previous = returning ? JSON.parse(this.read('z' + next.id + ':p*')) : current
      // After a switch without a save, the active save can be older than an archived one or missing. A delayed
      // save must then also be newer than its own archive, or a retry would bring the old character back.
      if (this.env.hosted && returning && previous && this.#getSwitch('live') && version <= generation(previous, kind)) {
        return {rejected: 'older_generation'}
      }
      if (this.env.hosted && !replay) {
        const saved = previous?.characters?.[0]
        const live = returning ? JSON.parse(this.read('z' + next.id + ':s*')) : this.get(false)
        const guard = this.#guard(next.id, saved?.id === next.id ? saved : null,
          live?.characters?.[next.id]?.sections?.player, next)
        if (guard?.blocked) return {rejected: 'identity_conflict'}
        // BagBrother's file timestamp cannot establish who opened the bank.
        if (guard) delete next.bank
      }
      mergeSavedBank(doc, previous)
    }
    if (replay) {
      return JSON.stringify(doc) === JSON.stringify(current)
    }
    if (kind === 'catalog') {
      primeQuestIndex(doc)
      primeGearIndex(doc.gear)
    }
    this.ctx.storage.transactionSync(() => {
      if (kind === 'snapshot') {
        const next = doc.characters[0]
        this.#switchCharacter(current, next.id)
        this.#setSwitch('waiting')
        this.#setSwitch('live')
        const sameOwner = previous?.characters?.[0]?.id === next.id ? previous : undefined
        this.#observe(next.id, sameOwner, this.get(false)?.characters?.[next.id]?.sections?.player, next)
      }
      this.replace(kind === 'snapshot' ? 'p' : 'q', JSON.stringify(doc))
    })
    this.documents.set(kind, doc)
    return true
  }

  #identity(id) {
    const row = this.ctx.storage.sql.exec('SELECT v FROM live_meta WHERE k = ?', 'identity:' + id).toArray()[0]
    return row ? JSON.parse(row.v) : undefined
  }

  #guard(id, saved, player, next, live) {
    const identity = this.#identity(id) ?? capturedIdentity(saved && {characters: [saved]}, player)
    const guard = collisionGuard(identity, saved, player, next, live)
    if (guard && !identity?.collision) {
      const guarded = {...identity, collision: guard.collision}
      this.ctx.storage.sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', 'identity:' + id, JSON.stringify(guarded))
      // A refused return to an archived character leaves its index in place.
      const key = 'alt:' + id
      const archived = this.ctx.storage.sql.exec('SELECT v FROM live_meta WHERE k = ?', key).toArray()[0]
      if (archived) this.ctx.storage.sql.exec('UPDATE live_meta SET v = ? WHERE k = ?',
        JSON.stringify({...JSON.parse(archived.v), identity: guarded}), key)
    }
    return guard
  }

  #observe(id, snapshot, player, nextSaved, nextPlayer) {
    const previous = this.#identity(id)
    const next = observeChanges(previous, snapshot, player, nextSaved, nextPlayer)
    if (JSON.stringify(next) !== JSON.stringify(previous ?? {})) {
      this.ctx.storage.sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', 'identity:' + id, JSON.stringify(next))
    }
  }

  // A validated single-character snapshot is the switch boundary. Keep the same
  // per-account storage, chunk sizes and deletion lifecycle as the active documents.
  #switchCharacter(snapshot, next) {
    if (snapshot?.characters?.[0]?.id === next) return
    const live = this.get(false)
    const id = snapshot?.characters?.[0]?.id ?? live?.currentCharacter
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || id === next) return
    const {sql} = this.ctx.storage
    // Every released helper drops currentCharacter from its last capture once it sees another character
    // log in, before it uploads that character's snapshot. put() admitted only this owner's record, so it
    // is still this character's capture: archive it instead of losing its live sections.
    const owned = live && Object.hasOwn(live.characters ?? {}, id) && (live.currentCharacter ?? id) === id
    const state = owned ? {...live, currentCharacter: id, characters: {[id]: live.characters[id]}} : null
    this.#observe(id, snapshot, state?.characters?.[id]?.sections?.player)
    const record = describeCharacter(snapshot, state)
    if (!record) return
    const observedName = observedCharacterName(state?.characters?.[id], snapshot?.characters?.[0]) ?? null
    sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', 'alt:' + id,
      JSON.stringify({...record, observedName, identity: this.#identity(id)}))
    this.replace('z' + id + ':s', JSON.stringify(state))
    // Archive the filtered snapshot, never the raw multi-character legacy document.
    if (snapshot) this.replace('z' + id + ':p', JSON.stringify(snapshot))
    sql.exec("UPDATE live SET k = ? || k WHERE k GLOB 'm*'", 'z' + id + ':')
    const returning = this.hasAlt(next)
    const restored = returning ? JSON.parse(this.read('z' + next + ':s*')) : null
    if (returning) {
      sql.exec('UPDATE live SET k = substr(k, ?) WHERE k GLOB ?', next.length + 3, 'z' + next + ':m*')
      sql.exec('DELETE FROM live WHERE k GLOB ?', 'z' + next + ':*')
      sql.exec('DELETE FROM live_meta WHERE k = ?', 'alt:' + next)
    }
    this.replace('s', restored ? JSON.stringify({...restored, archived: true}) : '')
    sql.exec("DELETE FROM live WHERE k GLOB 'd*' OR k GLOB '[0-9]*'")
    sql.exec("DELETE FROM live_meta WHERE k IN ('capture', 'delta')")
    this.capture = this.checkpointContent = this.lastCheckpoint = this.marketDocument = undefined
    this.liveCache.clear()
  }

  #getSwitch(key) {
    return JSON.parse(this.ctx.storage.sql.exec('SELECT v FROM live_meta WHERE k = ?', 'switch:' + key).toArray()[0]?.v ?? 'null')
  }

  #setSwitch(key, value) {
    const {sql} = this.ctx.storage
    if (value) sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', 'switch:' + key, JSON.stringify(value))
    else if (this.#getSwitch(key)) sql.exec('DELETE FROM live_meta WHERE k = ?', 'switch:' + key)
  }

  // A character's save normally starts the switch. A released helper can lose the ability to send saves while its live
  // feed keeps working, and then the new character would never get in. Switch without the save once the new character
  // has waited out the normal save delay, logged in after everything known about the old one, and the old one sent nothing.
  #liveSwitch(doc, snapshot, previous, owner) {
    const [id, ...others] = Object.keys(doc.characters)
    const player = doc.characters[id]?.sections?.player
    if (others.length || doc.currentCharacter !== id || doc.heartbeat?.gameRunning !== true ||
        player?.source !== 'general.log' || !player.data?.class || !/^[\w-]{1,64}$/.test(id)) return false
    const saved = Date.parse(snapshot?.savedUTC?.[owner.split('-')[0] + '-ForeverLink']) / 1000 || 0
    if (!(player.eventTime > Math.max(saved, previous?.characters?.[owner]?.sections?.player?.eventTime ?? 0))) return false
    const waiting = this.#getSwitch('waiting')
    if (waiting?.id !== id) {
      this.#setSwitch('waiting', {id, since: Date.now()})
      return false
    }
    if (Date.now() - waiting.since < switchWait) return false
    const returning = this.hasAlt(id)
    const restored = returning ? JSON.parse(this.read('z' + id + ':p*')) : null
    const live = returning ? JSON.parse(this.read('z' + id + ':s*')) : null
    if (latestAt(doc) <= latestAt(live) || this.#guard(id, restored?.characters?.[0],
      live?.characters?.[id]?.sections?.player, player.data, player)?.blocked) return false
    return this.ctx.storage.transactionSync(() => {
      this.#switchCharacter(snapshot, id)
      if (!this.hasAlt(owner)) return false
      this.replace('p', restored ? JSON.stringify(restored) : '')
      this.documents.set('snapshot', restored)
      this.#setSwitch('waiting')
      this.#setSwitch('live', {id})
      return true
    })
  }

  hasAlt(id) {
    return typeof id === 'string' && /^[\w-]{1,64}$/.test(id) &&
      this.ctx.storage.sql.exec('SELECT 1 FROM live_meta WHERE k = ?', 'alt:' + id).toArray().length > 0
  }

  #altMarket(id) {
    return JSON.parse(this.read('z' + id + ':m*'))
  }

  #alt(id, market) {
    const snapshot = JSON.parse(this.read('z' + id + ':p*'))
    const live = JSON.parse(this.read('z' + id + ':s*'))
    const state = market ? withMarketCapture(live, this.#altMarket(id), id) : live
    return {snapshot, state: state && {...state, archived: true}}
  }

  officialNews() {
    return this.read('n*')
  }

  async refreshOfficialNews(region) {
    if (!this.newsRefresh) {
      this.newsRefresh = refreshNews({region, state: JSON.parse(this.officialNews() ?? '{}'),
        // Workers supports manual redirects. A1 rejects the resulting 3xx.
        fetcher: (url, init) => fetch(url, {...init, redirect: 'manual'}),
        save: cache => this.ctx.storage.transactionSync(() => this.replace('n', JSON.stringify(cache))),
      })
    }
    try {
      await this.newsRefresh
    } finally {
      this.newsRefresh = null
    }
  }

  // One object per Worker. Preserve the original snapshot and metadata keys, with indexed history in SQLite.
  referencePrices(region, items) {
    const key = referenceRegion(region)
    return items === undefined ? this.read('t' + key + '*') : readReferenceHistory(this.ctx.storage.sql, key, items)
  }

  async refreshReferencePrices() {
    this.referenceRefresh ??= refreshReferencePrices({store: {
      meta: region => JSON.parse(this.read('r' + region + '*') ?? 'null'),
      mark: (region, meta) => this.ctx.storage.transactionSync(() => this.replace('r' + region, JSON.stringify(meta))),
      save: (region, json, meta, daily) => this.ctx.storage.transactionSync(() => {
        this.replace('t' + region, json)
        this.replace('r' + region, JSON.stringify(meta))
        saveReferenceDay(this.ctx.storage.sql, region, daily)
      }),
    }}).finally(() => { this.referenceRefresh = null })
    return this.referenceRefresh
  }

  async callTool(name, args, {waitForFirstSave = false, armoryOnly = false, renderCard = false, cloudUpload, reconnecting = false, unanswered = false} = {}) {
    const scalar = compactScalar(name, args)
    const [activeSnapshot, db] = await Promise.all([this.document('snapshot'),
      (renderCard || (!scalar && loadCatalog(name))) ? this.document('catalog') : null])
    const market = !scalar && (needsMarket.has(name) || preRaidRequest(name, args))
    const activeLive = this.get(false)
    const current = activeSnapshot?.characters?.[0]?.id ?? activeLive?.currentCharacter
    const alt = args.id && args.id !== current && this.hasAlt(args.id)
    let {snapshot, state} = alt ? this.#alt(args.id, market) : {snapshot: activeSnapshot,
      state: !market ? activeLive : activeLive?.characters?.[current] ? this.get(true)
        : withMarketCapture(activeLive, this.market()?.value, current)}
    const owner = snapshot?.characters?.[0]?.id ?? state?.currentCharacter
    const scanTimes = name === 'whoami' && owner
      ? marketScanTimes(alt ? this.#altMarket(args.id) : this.market()?.value, owner) : undefined
    const identity = owner && this.#identity(owner)
    if (waitForFirstSave && !owner && name !== 'armory' && name !== 'official_news') {
      const feed = name === 'whoami' || name === 'live_status' ? feedStatus(null, null, Date.now() / 1000) : null
      reportSaveWait(feed)
      reportUploadFailure(feed, cloudUpload)
      const message = 'Waiting for your first save. Log in to WoW with ForeverLink enabled and type /reload in game.\n' +
        '正在等待首次保存。请启用 ForeverLink 插件，登录魔兽世界并在游戏中输入 /reload。' + (feed ? '\n' + feed.explain : '')
      const structuredContent = {status: 'waiting_for_first_save', message, ...(feed ? {feed} : {})}
      if (renderCard) structuredContent.card = characterCard('summary', {}, {}, args.lang ?? 'en')
      return {content: [{type: 'text', text: message}], structuredContent}
    }
    if (name === 'dungeon_log' && state?.characters?.[owner]) {
      const live = state.characters[owner]
      const since = Date.now() / 1000 - 60 * (args.sinceMinutes > 0 ? args.sinceMinutes : 240)
      const events = this.recentHistory(owner, since, live.events ?? [])
      state = {...state, characters: {...state.characters, [owner]: {...live, events}}}
    }
    const report = name === 'craft_plan' && craftReportRequested(args)
    const area = (snapshot?.region ?? state?.region ?? 'US').toUpperCase()
    const region = newsRegion(area)
    const loadNews = this.env.officialNews ?? (this.env.LIVE
      ? key => this.env.LIVE.get(this.env.LIVE.idFromName('official-news-' + key)).officialNews() : null)
    // Market relevance is resolved later against the entire learned graph,
    // independently of the journal's character and profession filters.
    const journal = this.env.hosted ? name === 'official_news' : needsNews.has(name)
    const loadMarketNotes = () => loadNews ? cachedMarketNews(area, loadNews, Date.now(), job => this.ctx.waitUntil(job)) : null
    // Start a cold market read alongside reference prices. Journal reads
    // always use the current document, independent of the five-minute memo.
    const news = !loadNews || scalar ? null : journal ? loadNews(region).then(JSON.parse).catch(() => null)
      : marketNotesRequested(name, snapshot, state) || preRaidRequest(name, args) ? loadMarketNotes() : null
    // The linked Armory character and its last result live in this object's storage, one per owner or Cloud account.
    this.armory ??= new ArmoryCache({
      read: () => JSON.parse(this.read('a*') ?? 'null'),
      write: value => this.ctx.storage.transactionSync(() => this.replace('a', JSON.stringify(value))),
    }, {waitUntil: pending => this.ctx.waitUntil(pending)})
    const armory = alt ? undefined : await loadArmory(name, args, this.armory, {hasAddon: Boolean(owner), renderCard})
    const list = name === 'summary' || name === 'live_status'
    const knownCharacters = list
      ? [describeCharacter(activeSnapshot, activeLive, alt ? this.#identity(current) : identity)].filter(Boolean) : undefined
    const otherNames = (args.id && args.id !== owner) || armory?.status === 'known' ? [] : undefined
    const altStock = levelingRequest(name, args) ? [] : null
    if (altStock && alt) altStock.push(archiveStock(current, activeSnapshot, activeLive, this.#identity(current)))
    if (list || otherNames || altStock) {
      for (const {v} of this.ctx.storage.sql.exec("SELECT v FROM live_meta WHERE k GLOB 'alt:*' ORDER BY k").toArray()) {
        const {observedName, identity: prior, identityConflict, ...record} = JSON.parse(v)
        if (altStock && record.id !== owner && this.hasAlt(record.id)) {
          const old = this.#alt(record.id, false)
          altStock.push(archiveStock(record.id, old.snapshot, old.state, prior))
        }
        if (list) {
          const warning = identityWarning(prior)
          knownCharacters.push(warning ? {identityConflict: warning, ...record} : record)
        }
        if (otherNames && observedName === undefined) {
          // Only older archive indexes need a document read to check for namesakes.
          const old = this.#alt(record.id, false)
          otherNames.push(observedCharacterName(old.state?.characters?.[record.id], old.snapshot?.characters?.[0]))
        } else if (otherNames) otherNames.push(observedName)
      }
    }
    // Cloud accounts pass their own reader; a self-hosted Worker reads its shared reference object.
    const loadReference = this.env.referencePrices ?? (this.env.LIVE
      ? (region, items) => this.env.LIVE.get(this.env.LIVE.idFromName(REFERENCE_OBJECT)).referencePrices(region, items) : null)
    const loadPublic = publicAuctionTools.has(name) || name === 'gear_upgrades' ? this.env.publicMarket : null
    const savedArmory = (needsReference.has(name) && loadReference) || loadPublic
      ? JSON.parse(this.read('a*') ?? 'null') : null
    let referencePrices = null
    if (needsReference.has(name) && loadReference) {
      const region = referenceRegion(snapshot?.region, state?.region, savedArmory?.link?.region)
      if (region !== 'CN') {
        const doc = await cachedReference(region, loadReference)
        referencePrices = {region, doc, load: loadReference}
        // A one-day request is a current quote. Resolve names locally before sending only the
        // single unambiguous public ID to the shared object, never the user's search text.
        if (doc && name === 'price_history') {
          const days = Number.isFinite(args.days) ? Math.max(1, Math.floor(args.days)) : 14
          if (days > 1) {
            const term = String(args.item ?? '').trim().toLowerCase()
            const matches = /^\d+$/.test(term) ? [Number(term)] : term
              ? [...inventoryNames(snapshot, snapshot?.characters?.[0], state?.characters?.[owner], db, args.lang).matches(term)] : []
            if (matches.length === 1 && doc.items[matches[0]]) {
              referencePrices = await withReferenceHistory({...referencePrices, days}, matches)
            }
          }
        }
      }
    }
    const input = assembleState(snapshot, state, db, {
      armory, armoryOnly, referencePrices, cloudUpload, current, knownCharacters, altStock, identity, otherNames,
      news: await news,
      farm: name === 'farm_report' ? this.getFarm(owner) : null,
      combat: ['my_combat', 'loadout_audit'].includes(name) ? this.getCombat(owner) : null,
      raid: name === 'raid_combat' ? this.getRaid(owner, args.encounter) : null,
      histories: name === 'whoami' ? this.historyStatus(owner) : null,
      scanTimes,
    })
    if (this.env.hosted) hideMixedStorage(input)
    // Only this response carries the transient connection state. Never persist it or mark an alt.
    if (reconnecting && !alt && input.live) input.live.reconnecting = true
    if (unanswered && !alt && input.live) input.live.unanswered = true
    const loadRecipe = this.env.foreverRecipe ?? (this.env.hosted ? null : request => this.#foreverRecipe(request))
    const result = await withForeverRecipe(callTool, loadRecipe, name, args, input, undefined,
      {renderCard, replacer: this.env.discardIdentifiers, loadMarketNotes})
    if (!loadPublic && !report) return result
    return withPublicMarket(result, name, args, input, savedArmory, loadPublic, undefined, undefined,
      {renderCard, replacer: this.env.discardIdentifiers}).catch(() => result)
  }

  captureAge() {
    const live = this.get(false)
    const age = Date.now() - latestAt(live) * 1000
    return live && !live.archived && age >= 0 ? age : Infinity
  }

  saveCapture(content, freshness, checkpoint) {
    const {sql} = this.ctx.storage
    if (checkpoint) {
      this.replace('s', JSON.stringify(content))
      const value = JSON.stringify({...freshness, persistedAt: Date.now()})
      sql.exec(`INSERT INTO live_meta VALUES ('capture', ?)
        ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE live_meta.v <> excluded.v`, value)
      sql.exec("DELETE FROM live_meta WHERE k = 'delta'")
      sql.exec("DELETE FROM live WHERE k GLOB 'd*'")
      this.checkpointContent = content
      this.lastCheckpoint = Date.now()
    } else {
      const patch = JSON.stringify({delta: captureDelta(this.checkpointContent, content), freshness})
      if (patch.length < 32768) {
        sql.exec(`INSERT INTO live_meta VALUES ('delta', ?)
          ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE live_meta.v <> excluded.v`, patch)
        sql.exec("DELETE FROM live WHERE k GLOB 'd*'")
      } else {
        this.replace('d', patch)
        sql.exec("DELETE FROM live_meta WHERE k = 'delta'")
      }
    }
  }

  async put(doc, market = false, {checkpoint = false, combatOnly = false, receivedAt} = {}) {
    const snapshot = await this.document('snapshot')
    const previous = (market || combatOnly) && snapshot?.characters?.[0] ? null : this.get(false)
    // A released helper can clear currentCharacter during a handoff. The
    // single previously admitted owner still owns its rows until a save lands.
    const existing = Object.keys(previous?.characters ?? {})
    const owner = snapshot?.characters?.[0]?.id ?? previous?.currentCharacter ??
      (this.env.hosted && existing.length === 1 ? existing[0] : undefined)
    const ids = market ? [...Object.keys(doc.scans), ...Object.keys(doc.priceHistory)] : Object.keys(doc.characters)
    if ((owner && ids.some(id => id !== owner)) || (combatOnly && (!owner || doc.combat?.id !== owner))) {
      if (!this.env.hosted) return false
      if (!market && !combatOnly && this.#liveSwitch(doc, snapshot, previous, owner)) {
        return this.put(doc, market, {checkpoint, combatOnly, receivedAt})
      }
      // Released helpers never resend an auction scan after a permanent refusal. Ask for a retry while its character waits.
      const waiting = market && this.#getSwitch('waiting')
      if (waiting && ids.every(id => id === waiting.id) && Date.now() - waiting.since < switchRetry) {
        return {rejected: 'different_character', retry: 60}
      }
      return {rejected: 'different_character'}
    }
    const { sql } = this.ctx.storage
    const hasGroups = doc.combat?.encounters?.some(row => row?.raid)
    const saved = this.ctx.storage.transactionSync(() => {
      if (this.env.hosted && owner && (market || combatOnly) && this.#identity(owner)?.collision) {
        return {rejected: 'identity_conflict'}
      }
      if (market) {
        return this.putMarket(doc, receivedAt)
      }
      if (combatOnly) {
        // A history delta has no character sections or heartbeat. Never replace the live capture
        // or advance its freshness just because a fight arrived.
        return {history: this.#storeHistory({characters: doc.characters, combat: doc.combat})}
      }
      const rejected = this.env.hosted ? liveOrder(doc, previous, owner, receivedAt)
        : latestAt(doc) < latestAt(previous) && 'older_capture'
      if (rejected) {
        // A delayed helper envelope can still contain a new measurement. Keep
        // the previous character and feed metadata, accepting only that sequence.
        const row = previous?.characters?.[owner]
        const sections = doc.characters[owner]?.sections
        const timer = sections?.craftCooldowns
        if (rejected !== 'older_capture' || !row || !newerCraftSequence(timer, row.sections?.craftCooldowns)) {
          return this.env.hosted ? {rejected} : false
        }
        if (this.env.hosted && collisionGuard(this.#identity(owner), snapshot?.characters?.[0], row.sections?.player,
            sections.player?.data, sections.player)) return {rejected}
        doc = {...previous, characters: {[owner]: {...row, sections: {...row.sections, craftCooldowns: timer}}}}
      }
      if (!this.env.hosted) {
        const received = Date.now() / 1000
        if (latestAt(doc) > received) doc.updatedAt = received
      }
      let excluded = 0
      if (this.env.hosted && owner) {
        const row = doc.characters[owner]
        const player = row?.sections?.player
        const guard = this.#guard(owner, snapshot?.characters?.[0], previous?.characters?.[owner]?.sections?.player,
          player?.data, player)
        if (guard?.blocked) return {rejected: 'identity_conflict'}
        if (guard) excluded = isolateReturn(doc, row)
      }
      const embedded = takeMarket(doc)
      // Heartbeats can arrive before a helper has re-read its character row.
      if (!ids.length && owner && previous?.characters?.[owner] && (!doc.currentCharacter || doc.currentCharacter === owner)) {
        doc.currentCharacter = owner
        doc.characters[owner] = previous.characters[owner]
      }
      cleanLive(doc, previous, owner)
      if (embedded) this.putMarket(embedded)
      // cleanLive merged the bank by observation time. Mail still uses the last present section.
      for (const [id, row] of Object.entries(doc.characters)) {
        restoreCraftCooldowns(row, previous?.characters?.[id])
        const prior = previous?.characters?.[id]?.sections
        if (row.sections?.player || prior?.player) {
          this.#observe(id, snapshot, prior?.player, undefined, row.sections?.player?.data)
        }
        if (prior?.mail && row.sections && !row.sections.mail) row.sections.mail = prior.mail
      }
      const character = doc.characters[doc.currentCharacter]
      if (this.env.hosted && character && !Object.hasOwn(character, 'events')) {
        const owner = doc.currentCharacter
        const known = previous?.characters?.[owner]?.events ?? []
        const deltas = (doc.farm?.events ?? []).map(row => row.recent).filter(Boolean)
        const events = new Map([...known, ...deltas].map(event => [event.key, event]))
        character.events = [...events.values()].slice(-300)
      }
      const history = this.#storeHistory(doc, excluded)
      if (sql.exec("SELECT 1 FROM live WHERE k = '000000'").toArray().length) {
        // Move pre-split rows before the first small state replaces them.
        if (!embedded && !this.read('m*')) {
          const legacy = takeMarket(JSON.parse(this.read('[0-9]*')))
          if (legacy) this.putMarket(projectMarket(legacy))
        }
        sql.exec("DELETE FROM live WHERE k GLOB '[0-9]*'")
      }
      let result
      if (this.env.hosted) {
        const {heartbeat, updatedAt, uploadClock, generation, ...content} = doc
        const checkpointDue = !this.checkpointContent || Date.now() - this.lastCheckpoint >= checkpointInterval
        const persist = heartbeat?.gameRunning === false || checkpoint || checkpointDue
        this.saveCapture(content, {heartbeat, updatedAt, uploadClock, generation}, persist)
        result = {checkpoint: persist, ...(history ? {history} : {})}
      } else {
        this.replace('s', JSON.stringify(doc))
      }
      this.liveCache.clear()
      this.liveCache.set(false, doc)
      // The active character is still sending, so another one waiting to take over starts again.
      if (this.env.hosted) this.#setSwitch('waiting')
      return result
    })
    if (hasGroups && saved !== false && !saved?.rejected) {
      await this.ctx.blockConcurrencyWhile(() => this.#scheduleRaids(this.pruneRaids()))
    }
    return saved
  }

  #storeHistory(doc, excluded = 0) {
    let historyReceived = excluded > 0
    const received = Object.fromEntries(histories.map(spec => [spec.field, doc[spec.field]]))
    for (const spec of histories) delete doc[spec.field]
    const accepted = {}
    for (const spec of histories) {
      const history = received[spec.source ?? spec.field]
      const rows = history?.[spec.rows]
      const owned = typeof history?.id === 'string' && /^[\w-]{1,64}$/.test(history.id) && Object.hasOwn(doc.characters, history.id)
      if (spec.source) {
        // A derived table (the group breakdown inside each combat encounter). Rows its source already excluded
        // were counted there; a derived row rejected on its own is counted here, so nothing is dropped silently.
        if (Array.isArray(rows) && owned) {
          excluded += this.#appendHistory(spec, history.id, rows.filter(e => accepted[spec.source]?.has(e?.key))).excluded
        }
        continue
      }
      if (Array.isArray(rows) && rows.length) {
        historyReceived = true
        if (owned) {
          const result = this.#appendHistory(spec, history.id, rows)
          excluded += result.excluded
          accepted[spec.field] = result.accepted
        } else excluded += rows.length
      }
    }
    return historyReceived ? {excluded} : null
  }

  #appendHistory({table, limit, bytes, pack}, id, events) {
    const {sql} = this.ctx.storage
    const now = Date.now() / 1000
    const cutoff = now - FARM_DAYS * 86400
    let excluded = 0
    const accepted = new Set()
    for (const e of events) {
      if (!Number.isFinite(e?.eventTime) || e.eventTime < cutoff || e.eventTime > now + 60
          || typeof e.key !== 'string' || !HISTORY_KEY.test(e.key)) { excluded++; continue }
      const record = pack(e)
      if (record === undefined) continue
      if (!record) { excluded++; continue }
      const json = JSON.stringify(record)
      if (utf8.encode(json).length > bytes) { excluded++; continue }
      accepted.add(e.key)
      sql.exec(`INSERT OR IGNORE INTO ${table} (owner, key, at, json) VALUES (?, ?, ?, ?)`, id, e.key, e.eventTime, json)
    }
    sql.exec(`DELETE FROM ${table} WHERE at < ?`, cutoff)
    sql.exec(`DELETE FROM ${table} WHERE rowid IN
      (SELECT rowid FROM ${table} ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?)`, limit)
    return {excluded, accepted}
  }

  #getHistory({table, rows}, id) {
    const {sql} = this.ctx.storage
    const cutoff = Date.now() / 1000 - FARM_DAYS * 86400
    id ??= sql.exec(`SELECT owner FROM ${table} WHERE at >= ? ORDER BY at DESC LIMIT 1`, cutoff).toArray()[0]?.owner ?? null
    return {id, [rows]: id ? sql.exec(`SELECT json FROM ${table} WHERE at >= ? AND owner = ? ORDER BY at, rowid`, cutoff, id)
      .toArray().map(row => JSON.parse(row.json)).filter(row => row.kind !== 'timeline') : []}
  }

  recentHistory(owner, since, liveEvents) {
    const cutoff = Math.max(since, Date.now() / 1000 - FARM_DAYS * 86400)
    const archived = this.ctx.storage.sql.exec('SELECT json FROM farm_event WHERE at >= ? AND owner = ? ORDER BY at', cutoff, owner)
      .toArray().map(row => JSON.parse(row.json).recent).filter(Boolean)
    const merged = new Map([...archived, ...liveEvents].map(event => [event.key, event]))
    return [...merged.values()].sort((a, b) => (a.eventTime || a.observedAt) - (b.eventTime || b.observedAt))
  }

  getFarm(id = null) { return this.#getHistory(histories[0], id) }

  getCombat(id = null) { return this.#getHistory(histories[1], id) }

  latestCombatAt(id) {
    const cutoff = Date.now() / 1000 - FARM_DAYS * secondsPerDay
    return this.ctx.storage.sql.exec('SELECT max(at) AS latest FROM combat_event WHERE owner = ? AND at >= ?', id, cutoff).one().latest
  }

  // One owner's latest group breakdowns (at most 10), plus the requested encounter key when it is older.
  getRaid(id = null, key = null) {
    const {sql} = this.ctx.storage
    const cutoff = Date.now() / 1000 - FARM_DAYS * secondsPerDay
    id ??= sql.exec('SELECT owner FROM raid_event WHERE at >= ? ORDER BY at DESC LIMIT 1', cutoff).toArray()[0]?.owner ?? null
    if (!id) return {id: null, encounters: []}
    const rows = sql.exec('SELECT key, json FROM raid_event WHERE at >= ? AND owner = ? ORDER BY at DESC, rowid DESC LIMIT 10',
      cutoff, id).toArray()
    if (typeof key === 'string' && !rows.some(row => row.key === key)) {
      rows.push(...sql.exec('SELECT key, json FROM raid_event WHERE at >= ? AND owner = ? AND key = ?', cutoff, id, key).toArray())
    }
    return {id, latestCombatAt: this.latestCombatAt(id), encounters: rows.map(row => ({...JSON.parse(row.json), key: row.key}))}
  }

  historyStatus(id = null) {
    const cutoff = Date.now() / 1000 - FARM_DAYS * secondsPerDay
    const firstDay = Math.floor(cutoff / secondsPerDay)
    const {sql} = this.ctx.storage
    return Object.fromEntries(histories.map(({field, table}) => {
      const filter = id ? ' AND owner = ?' : ''
      const args = id ? [id] : []
      const aggregate = sql.exec(`SELECT sum(count) AS count, max(newest) AS newest FROM ${table}_daily WHERE day > ?${filter}`,
        firstDay, ...args).one()
      const boundary = sql.exec(`SELECT count(*) AS count, max(at) AS newest FROM ${table} WHERE at >= ? AND at < ?${filter}`,
        cutoff, (firstDay + 1) * secondsPerDay, ...args).one()
      const newest = Math.max(aggregate.newest ?? 0, boundary.newest ?? 0)
      return [field, {count: (aggregate.count ?? 0) + boundary.count, as_of: newest ? new Date(newest * 1000).toISOString() : null}]
    }))
  }

  market() {
    if (this.marketDocument === undefined) {
      const packed = this.read('m*')
      this.marketDocument = packed ? {packed, value: JSON.parse(packed)} : null
    }
    return this.marketDocument
  }

  putMarket(doc, receivedAt) {
    const old = this.market()
    const previous = old && (old.projected ? old.value : projectMarket(old.value))
    if (this.env.hosted && doc.generation != null) {
      const rejected = documentOrder(doc, old?.value, 'market', receivedAt)
      if (rejected) return {rejected}
    }
    if (old) {
      if (previous.generation != null && doc.generation == null) {
        doc = {...doc, generation: previous.generation, priceHistory: previous.priceHistory,
          historyCoverage: previous.historyCoverage}
        if (this.env.hosted && old.value.uploadClock) doc.uploadClock = old.value.uploadClock
      } else if (!this.env.hosted && generation(doc) < generation(previous)) return false
      doc.scans = Object.assign(Object.create(null), doc.scans)
      for (const [id, rows] of Object.entries(previous.scans || {})) {
        const next = doc.scans[id] ??= {}
        for (const [section, value] of Object.entries(rows)) {
          const at = value?.data?.at ?? 0
          // A pre-clamp market can also have a future scan inside it. Do not
          // merge it back over a corrected scan after accepting the envelope.
          const prior = this.env.hosted && at > Date.now() / 1000 ? (receivedAt ?? 0) / 1000 : at
          if ((next[section]?.data?.at ?? 0) < prior || (!next[section] && at > 0)) next[section] = value
        }
      }
    }
    const json = JSON.stringify(doc)
    if (old?.packed !== json) {
      this.replace('m', json)
      this.marketDocument = {packed: json, value: doc, projected: true}
      this.liveCache.delete(true)
    }
  }

  replace(prefix, json) {
    const {sql} = this.ctx.storage
    const old = new Map(sql.exec('SELECT k, v FROM live WHERE k GLOB ?', prefix + '*').toArray().map(({k, v}) => [k, v]))
    let changed = false
    // 32K UTF-16 code units fit under 128 KiB even in UTF-8. Keep surrogate pairs together.
    for (let start = 0, part = 0; start < json.length; part++) {
      let end = Math.min(start + 32768, json.length)
      const code = json.charCodeAt(end - 1)
      if (end < json.length && code >= 0xd800 && code <= 0xdbff) end--
      const k = prefix + String(part).padStart(6, '0')
      const value = json.slice(start, end)
      if (old.get(k) !== value) {
        sql.exec('INSERT INTO live VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, value)
        changed = true
      }
      old.delete(k)
      start = end
    }
    for (const k of old.keys()) {
      sql.exec('DELETE FROM live WHERE k = ?', k)
      changed = true
    }
    return changed
  }

  read(pattern) {
    const rows = this.ctx.storage.sql.exec('SELECT v FROM live WHERE k GLOB ? ORDER BY k', pattern).toArray()
    return rows.length ? rows.map(row => row.v).join('') : null
  }

  get(includeMarket = true) {
    if (this.liveCache.has(includeMarket)) return this.liveCache.get(includeMarket)
    const warm = this.liveCache.get(false)
    const state = warm ? null : this.read('s*')
    const json = warm ? null : state ?? this.read('[0-9]*')
    if (!warm && this.env.hosted && this.lastCheckpoint === undefined) {
      this.capture = JSON.parse(this.ctx.storage.sql.exec("SELECT v FROM live_meta WHERE k = 'capture'").toArray()[0]?.v ?? 'null')
      this.lastCheckpoint = this.capture?.persistedAt ?? 0
      this.checkpointContent = state ? JSON.parse(state) : null
    }
    if (!warm && !json) return null
    const storedDelta = !warm && state && this.env.hosted
      ? this.ctx.storage.sql.exec("SELECT v FROM live_meta WHERE k = 'delta'").toArray()[0]?.v ?? this.read('d*') : null
    const recovered = storedDelta ? JSON.parse(storedDelta) : null
    const doc = warm ? {...warm, characters: Object.fromEntries(Object.entries(warm.characters)
      .map(([id, character]) => [id, {...character}]))}
      : cleanLive({...applyCaptureDelta(JSON.parse(json), recovered?.delta ?? []),
        ...(recovered ? recovered.freshness : state && this.capture)}, recovered ? this.checkpointContent : null)
    delete doc.persistedAt
    const market = includeMarket ? this.market()?.value : null
    if (market) {
      if (!state && !warm) takeMarket(doc)
      mergeMarket(doc, market)
    }
    this.liveCache.set(includeMarket, doc)
    return doc
  }
}
