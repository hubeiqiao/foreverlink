import { DurableObject } from 'cloudflare:workers'
import { FARM_DAYS } from './farm-tools.mjs'
import {assembleState, callTool, cleanLive, cnSyncPaused, keepRecipes, mergeMarket, needsMarket, reportSaveWait, reportUploadFailure} from './mcp-core.mjs'
import {characterCard} from './character-card.mjs'
import {compactScalar, loadCatalog, needsNews} from './tool-query.mjs'
import {cachedMarketNews, newsRegion, refreshNews} from './forever-news.mjs'
import {primeQuestIndex} from './quest-tools.mjs'
import {primeGearIndex} from './gear-tools.mjs'
import {ArmoryCache, expireArmory, loadArmory, migrateArmoryRecord} from './armory.mjs'
import {COMBAT_RECORD_BYTES, RAID_RECORD_BYTES, combatRecord, newerCraftSequence, projectMarket, raidRecord, restoreCraftCooldowns} from './live-schema.mjs'
import {REFERENCE_OBJECT, cachedReference, needsReference, readReferenceHistory, referenceRegion, refreshReferencePrices,
  saveReferenceDay, withReferenceHistory} from './reference-prices.mjs'
import {publicAuctionTools} from './public-auctions.mjs'
import {steps, withPlayerSteps} from './player-steps.mjs'
import {withPublicMarket} from './public-market-results.mjs'
import {withForeverRecipe} from './forever-recipe-result.mjs'
import {WuxianRecipeCache} from './wuxian-recipes.mjs'
import {reserveFeedback, UsageStore} from './usage-store.mjs'
import {accountHash, background, utcDay} from './usage-metrics.mjs'
import {canonicalClass, capturedIdentity, classConflict, collisionGuard, describeCharacter, hideMixedStorage, identityWarning, isolateReturn,
  observeChanges, withMarketCapture, withProgress} from './character-records.mjs'
import {dateByEquipment, baseId, claimRecord, derivedId, heldId, isolateLogin, isolateMarket, isolateSave, joinSaves, lastLogin, newFamily, noteSave, noteUnproven, ownerAt, proven,
  renameLive, sameGear, saveOwner, separated, splitFromItself, splitHistory, takeNameProof, uncertainAfter, waits, withdrawBagRows, withoutUncertain} from './namesakes.mjs'
import {preRaidRequest} from './pre-raid.mjs'
import {levelingRequest} from './leveling.mjs'
import {enchanterOf} from './auction-disenchant.mjs'
import {archiveScans, archiveStock, craftReportRequested, dungeonSince, feedStatus, inventoryNames, marketNotesRequested, marketScanTimes, observedCharacterName, sameHouse, withSiblingScans} from './live-tools.mjs'
import {mergeSavedBank} from './bank.mjs'
import {mergeHistories} from './history-schema.mjs'
import {dayOf, dropGrowth, foldGrowth, newKinds} from './growth-record.mjs'
import {isGrowthSection} from './growth.mjs'
import {ScanHistory} from './scan-history.mjs'
import {boundSection, boundTime, documentOrder, generation, latestAt, liveOrder} from './upload-order.mjs'
import {PURGE_CN_GROUP_ROWS, dropGroupData, dropGroupMembers, groupDataBlock, knownRegion, ownEncounter, regionsIn} from './group-data.mjs'

const checkpointInterval = 2 * 60 * 60_000
const secondsPerDay = 86_400
const firstSaveSay = 'Nothing is broken. In one sentence, tell the player that this question is answered from their own character once these steps are done. Say it once, then give the steps.'
// How long live data for another character waits for that character's save before it switches on its own.
const switchWait = 3 * 60_000
// What no login has claimed by then belongs to a character that did not come back.
const heldFor = 7 * 24 * 60 * 60_000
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
  #scans
  #scanExpiry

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
    this.#scans = new ScanHistory(ctx.storage)
    // Older objects may already have group rows but no expiry alarm.
    const next = this.pruneExpired()
    if (Number.isFinite(next)) ctx.blockConcurrencyWhile(() => this.#wakeAt(next))
  }

  pruneRaids() {
    const {sql} = this.ctx.storage
    const window = FARM_DAYS * secondsPerDay
    sql.exec('DELETE FROM raid_event WHERE at < ?', Date.now() / 1000 - window)
    const first = sql.exec('SELECT min(at) AS at FROM raid_event').one().at
    // Reads include the exact cutoff. Wake at the first millisecond after it.
    return first == null ? Infinity : Math.floor((first + window) * 1000) + 1
  }

  // Removes a stored Armory page after 30 days even if the player never asks again.
  pruneArmory() {
    const saved = JSON.parse(this.read('a*') ?? 'null')
    const {value, expires} = expireArmory(saved, Date.now())
    if (value !== saved) this.ctx.storage.transactionSync(() => this.replace('a', JSON.stringify(value)))
    return expires
  }

  pruneExpired() { return Math.min(this.pruneRaids(), this.pruneArmory(), this.#scans.prune(), this.#pruneHeld()) }

  async #wakeAt(next) {
    if (!Number.isFinite(next)) return
    // Hosted objects share this alarm with account expiry and pending approvals.
    const current = await this.ctx.storage.getAlarm()
    if (current === null || next < current) await this.ctx.storage.setAlarm(next)
  }

  async alarm() {
    // Self-hosted LiveState owns its alarm. CloudAccount combines all its deadlines.
    await this.#wakeAt(this.pruneExpired())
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
    // Used once to file the save, never stored.
    const claim = kind === 'snapshot' ? doc.characters?.[0]?.claim : undefined
    if (claim) delete doc.characters[0].claim
    const proof = kind === 'snapshot' ? takeNameProof(doc) : undefined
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
      const filed = this.env.hosted ? this.#routeSave(doc, current, claim, proof) : undefined
      if (filed?.archive) return this.#archiveSave(doc, filed)
      if (filed?.rejected) return filed
      const next = doc.characters[0]
      if (groupDataBlock(this.characterRegion(next.id, doc))) dropGroupData(doc)
      const returning = next.id !== current?.characters?.[0]?.id && this.hasAlt(next.id)
      previous = returning ? JSON.parse(this.read('z' + next.id + ':p*')) : current
      if (filed?.record) previous = withdrawBagRows(previous)
      // After a switch without a save, the active save can be older than an archived one or missing. A delayed
      // save must then also be newer than its own archive, or a retry would bring the old character back.
      if (this.env.hosted && returning && previous && this.#getSwitch('live') && version <= generation(previous, kind)) {
        return {rejected: 'older_generation'}
      }
      if (this.env.hosted && !replay) {
        const saved = previous?.characters?.[0]
        const live = returning ? JSON.parse(this.read('z' + next.id + ':s*')) : this.get(false)
        const guard = !filed?.record && this.#guard(next.id, saved?.id === next.id ? saved : null,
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

  // Where a character plays. /live/combat carries no region, so the last known one is kept for each character.
  characterRegion(id, upload) {
    if (typeof id !== 'string') return null
    const {sql} = this.ctx.storage, key = 'region:' + id
    const row = sql.exec('SELECT v FROM live_meta WHERE k = ?', key).toArray()[0], saved = row && JSON.parse(row.v)
    const old = !this.hasAlt(id) ? {snapshot: this.documents.get('snapshot'), state: this.get(false)} : saved ? {} : this.#alt(id, false)
    // A character never changes region, so CN stays CN even while its save is not loaded.
    const region = knownRegion(saved, ...regionsIn(upload, id), ...regionsIn(old.snapshot, id), ...regionsIn(old.state, id))
    if (region && region !== saved) sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', key, JSON.stringify(region))
    return region
  }

  async activeRegion() {
    const snapshot = await this.document('snapshot')
    return this.characterRegion(snapshot?.characters?.[0]?.id ?? this.get(false)?.currentCharacter)
  }

  // Deletes other players' rows stored for CN characters before the server refused them.
  purgeCnGroupRows(enabled = PURGE_CN_GROUP_ROWS) {
    const purged = {groups: 0, ranks: 0}
    if (!enabled) return purged
    const {sql} = this.ctx.storage
    this.ctx.storage.transactionSync(() => {
      for (const {owner} of sql.exec('SELECT owner FROM raid_event UNION SELECT owner FROM combat_event').toArray()) {
        if (this.characterRegion(owner) !== 'CN') continue
        purged.groups += sql.exec('SELECT count(*) AS n FROM raid_event WHERE owner = ?', owner).one().n
        sql.exec('DELETE FROM raid_event WHERE owner = ?', owner)
        const ranked = "owner = ? AND json_type(json, '$.rank') IS NOT NULL"
        purged.ranks += sql.exec(`SELECT count(*) AS n FROM combat_event WHERE ${ranked}`, owner).one().n
        sql.exec(`UPDATE combat_event SET json = json_remove(json, '$.rank') WHERE ${ranked}`, owner)
      }
    })
    return purged
  }

  #identity(id) {
    const row = this.ctx.storage.sql.exec('SELECT v FROM live_meta WHERE k = ?', 'identity:' + id).toArray()[0]
    return row ? JSON.parse(row.v) : undefined
  }

  #guard(id, saved, player, next, live) {
    const identity = this.#identity(id) ?? capturedIdentity(saved && {characters: [saved]}, player)
    const guard = collisionGuard(identity, saved, player, next, live)
    if (guard && !identity?.collision) {
      this.#saveIdentity(id, {...identity, collision: guard.collision})
    }
    return guard
  }

  // How one character grew (server/growth-record.mjs), in the same per-account storage and deleted with it.
  #growth(id) {
    const row = this.ctx.storage.sql.exec('SELECT v FROM live_meta WHERE k = ?', 'growth:' + id).toArray()[0]
    return row ? JSON.parse(row.v) : null
  }

  // One write when a later day begins, with the last capture of the day before. A kind that was never read before is
  // added at once, so that its starting point is not lost. That happens once per kind.
  #recordGrowth(id, before, after) {
    try {
      const day = dayOf(after.sections?.player?.eventTime), last = dayOf(before?.sections?.player?.eventTime)
      if (!(day > 0)) return
      const saved = this.documents.get('snapshot')?.characters?.find(row => row.id === id)
      const rolled = last > 0 && last < day
      let record = this.growthKnown?.id === id ? this.growthKnown.record : this.#growth(id)
      if (record && !rolled && !newKinds(record, after, saved).length) {
        this.growthKnown = {id, record: {kinds: record.kinds}}
        return
      }
      record = this.#growth(id)
      if (rolled) record = foldGrowth(record, before, saved, this.#bossKills(id, before))
      if (newKinds(record, after, saved).length) record = foldGrowth(record, after, saved)
      if (!record) return
      this.ctx.storage.sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', 'growth:' + id, JSON.stringify(record))
      this.growthKnown = {id, record: {kinds: record.kinds}}
    } catch (error) {
      // An extra must not refuse the upload that carries it.
      console.error('Growth not recorded', error?.name)
    }
  }

  // The first kill of each boss in the kept fights, from the combat log and the game's own damage meter.
  #bossKills(id, character) {
    const logged = this.ctx.storage.sql.exec(`SELECT json_extract(json, '$.id') AS boss, json_extract(json, '$.encounter') AS name, min(at) AS at
      FROM combat_event WHERE owner = ? AND json_extract(json, '$.success') = 1 GROUP BY boss`, id).toArray().map(({boss, name, at}) => [boss, name, at])
    const metered = (character?.sections?.ownfights?.data?.fights ?? []).filter(row => row.ok && row.name).map(row => [row.id, row.name, row.start + row.secs])
    return [...logged, ...metered].filter(([boss, name]) => boss > 0 && name)
  }

  // Characters that share a helper ID (server/namesakes.mjs). Keyed by that ID, in the same per-account storage.
  #family(id) {
    const row = this.ctx.storage.sql.exec('SELECT v FROM live_meta WHERE k = ?', 'names:' + baseId(id)).toArray()[0]
    return row ? JSON.parse(row.v) : undefined
  }

  // Whether this account knows the character under another helper ID than base.
  #elsewhere(base) {
    const tokens = new Set()
    for (const {k, v} of this.ctx.storage.sql.exec("SELECT k, v FROM live_meta WHERE k GLOB 'names:*'").toArray()) {
      if (k !== 'names:' + base) for (const record of JSON.parse(v).records) for (const token of record.tokens) tokens.add(token)
    }
    return token => tokens.has(token)
  }

  // Joins what an earlier version split (server/namesakes.mjs splitFromItself). True when something changed.
  #joinSplit(claim, snapshot, live, owner) {
    const {sql} = this.ctx.storage
    let joined = false
    for (const {k, v} of sql.exec("SELECT k, v FROM live_meta WHERE k GLOB 'names:*'").toArray()) {
      const base = k.slice(6), family = JSON.parse(v)
      if (!separated(family) || base === owner || !this.hasAlt(base)) continue
      // Reading both records can take megabytes. Once per login and object is enough.
      const login = [base, claim.token, claim.since].join()
      if (this.joinRefused === login) continue
      const own = splitFromItself(family, claim, this.#elsewhere(base), id => {
        this.joinRefused = login
        return this.#evidence(id, snapshot, live, owner)
      })
      if (!own) continue
      this.ctx.storage.transactionSync(() => this.#rename(own, base, {...family, records: [{...own, id: base}]}, own.id === owner))
      joined = true
    }
    if (joined) {
      this.documents.delete('snapshot')
      this.capture = this.checkpointContent = this.lastCheckpoint = this.marketDocument = this.growthKnown = this.altScanTimes = undefined
      this.liveCache.clear()
    }
    return joined
  }

  // Gives a record its helper ID. The ID occurs in keys and inside documents, and nothing else can contain its suffix.
  #rename({id}, base, family, active) {
    const {sql} = this.ctx.storage, old = 'z' + base + ':', from = active ? '' : 'z' + id + ':', to = active ? '' : old
    const saved = joinSaves(JSON.parse(this.read(old + 'p*')), JSON.parse(this.read(from + 'p*')))
    const kept = {m: this.read(from + 'm*') || this.read(old + 'm*'), s: this.read(from + 's*'), p: saved && JSON.stringify(saved), ...(active ? {d: this.read('d*')} : {})}
    sql.exec('DELETE FROM live WHERE k GLOB ?', old + '*')
    if (!active) sql.exec('DELETE FROM live WHERE k GLOB ?', from + '*')
    for (const [part, text] of Object.entries(kept)) this.replace(to + part, text ? text.replaceAll(id, base) : '')
    sql.exec('DELETE FROM live_meta WHERE k = ?', 'alt:' + base)
    for (const {k, v} of sql.exec('SELECT k, v FROM live_meta WHERE instr(k, ?) OR instr(v, ?)', id, id).toArray()) {
      sql.exec('DELETE FROM live_meta WHERE k = ?', k)
      sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', k.replaceAll(id, base), v.replaceAll(id, base))
    }
    this.#saveFamily(base, family)
    for (const {table} of histories) {
      // A copy and a deletion keep the daily counts right. An update would not.
      sql.exec(`INSERT OR IGNORE INTO ${table} SELECT ?, key, at, json FROM ${table} WHERE owner = ?`, base, id)
      sql.exec(`DELETE FROM ${table} WHERE owner = ?`, id)
    }
    sql.exec('UPDATE OR IGNORE scan_history SET owner = ? WHERE owner = ?', base, id)
    sql.exec('DELETE FROM scan_history WHERE owner = ?', id)
  }

  #separated(id) { return typeof id === 'string' && separated(this.#family(id)) }

  #saveFamily(base, family) {
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', 'names:' + base, JSON.stringify(family))
  }

  #saveIdentity(id, identity) {
    const {sql} = this.ctx.storage
    sql.exec('INSERT OR REPLACE INTO live_meta VALUES (?, ?)', 'identity:' + id, JSON.stringify(identity))
    // A refused return to an archived character leaves its index in place.
    const archived = sql.exec('SELECT v FROM live_meta WHERE k = ?', 'alt:' + id).toArray()[0]
    if (archived) sql.exec('UPDATE live_meta SET v = ? WHERE k = ?', JSON.stringify({...JSON.parse(archived.v), identity}), 'alt:' + id)
  }

  #noteUnproven(base, family, at, stored) {
    const before = JSON.stringify(family)
    noteUnproven(family.records[0], at, base, stored)
    if (JSON.stringify(family) !== before) this.#saveFamily(base, family)
  }

  // The record a shared helper ID means right now, for checks that run before an upload is filed.
  activeRecord(id) {
    const owner = this.documents.get('snapshot')?.characters?.[0]?.id ?? this.get(false)?.currentCharacter
    return owner && baseId(owner) === id && this.#separated(id) ? owner : id
  }

  #evidence(id, snapshot, live, owner) {
    const identity = this.#identity(id)
    if (id === owner) return {identity, snapshot, saved: snapshot?.characters?.[0], live: live?.characters?.[id],
      lastLineAt: live?.currentCharacter === id ? live.sources?.['general.log']?.lastLineAt : undefined}
    if (!this.hasAlt(id)) return {identity}
    const saved = JSON.parse(this.read('z' + id + ':p*'))
    return {identity, snapshot: saved, saved: saved?.characters?.[0], live: JSON.parse(this.read('z' + id + ':s*'))?.characters?.[id]}
  }

  // Once every login is told apart, the old warning is answered. What was stored before that stays, with a date.
  #settle(family) {
    for (const {id, tokens, unverifiedUntil} of family.records) {
      const identity = this.#identity(id)
      if (!tokens.length || (identity?.settled && (identity.mixedUntil ?? 0) === (unverifiedUntil ?? 0))) continue
      const {jobUntil, raceUntil, ...rest} = identity ?? {}
      const through = identity?.collision?.unverifiedThrough ?? (classConflict(identity) && !identity.collision ? unverifiedUntil : undefined)
      this.#saveIdentity(id, {...rest, settled: true, ...(unverifiedUntil ? {mixedUntil: unverifiedUntil} : {}),
        ...(identity?.collision || through ? {collision: {minLevel: 0, ...identity?.collision, ...(through ? {unverifiedThrough: through} : {})}} : {})})
    }
  }

  // Files one /live, market or combat upload. Returns {rejected}, or the proven record and what belongs elsewhere.
  #route(doc, snapshot, live, owner, {market, combatOnly}) {
    const ids = market ? [...new Set([...Object.keys(doc.scans), ...Object.keys(doc.priceHistory)])] : Object.keys(doc.characters)
    const claim = ids.length === 1 ? doc.characters?.[ids[0]]?.claim : undefined
    for (const character of Object.values(doc.characters ?? {})) delete character.claim
    const unproven = {rejected: 'identity_conflict'}
    if ([...ids, doc.currentCharacter].some(id => typeof id === 'string' && derivedId(id))) return unproven
    const id = ids[0] ?? doc.currentCharacter ?? (owner && baseId(owner))
    if (ids.length > 1 || typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return
    let family = this.#family(id)
    const current = () => owner && baseId(owner) === id && family.records.find(record => record.id === owner)
    if (market || combatOnly) {
      if (!family?.strict) return
      const active = current()
      if (market) return {record: active, ...isolateMarket(doc, id, active, family, this.market()?.value)}
      // Helpers keep refused fights and send them again with the /live that switches.
      if (!active) return {rejected: 'different_character'}
      const split = splitHistory(doc, at => ownerAt(family, at) === active, active, family)
      renameLive(doc, id, owner)
      return {record: active, ...split}
    }
    const row = doc.characters[id]
    const evidence = key => this.#evidence(key, snapshot, live, owner)
    if (!claim) {
      if (separated(family)) return row || doc.heartbeat?.gameRunning !== false ? unproven : undefined
      const [record] = family?.records ?? []
      if (!record?.tokens.length || !row) return
      const prior = evidence(id)
      if (sameGear(prior.live?.sections?.equip ?? prior.saved?.readiness?.equip, row.sections?.equip)) return
      if (family.strict) return unproven
      // One character as far as anyone knows. A missing token or new gear is no reason to refuse it.
      this.#noteUnproven(id, family, row.sections?.player?.eventTime ?? latestAt(doc), prior)
      return
    }
    family ??= newFamily(id)
    const before = JSON.stringify(family)
    const {record, ends} = claimRecord(family, claim, doc, id, evidence, this.#elsewhere(id))
    if (JSON.stringify(family) !== before) this.#saveFamily(id, family)
    const active = current(), split = separated(family)
    for (const other of family.records) {
      const archived = other.id !== owner
      // Until now this ID was one character. Anything after its last proven moment may be from an unseen login of the other.
      if (ends[other.id]) this.#withdraw(other, archived, ends[other.id])
      // Never for a late or replayed upload of a login that ended before the other one began.
      if (record && other !== record && lastLogin(record)[0] === claim.since && !(lastLogin(other)?.[0] >= claim.since)) {
        this.#withdraw(other, archived, claim.since - 0.001)
      }
    }
    if (!record) return unproven
    if (split) {
      // This version stores nothing unproven once an ID is split. A rolled back one did, under the shared ID.
      for (const other of family.records) {
        const at = evidence(other.id).live?.sections?.player?.eventTime, end = lastLogin(other)?.[1]
        if (at > end && !proven(other, at)) this.#withdraw(other, other.id !== owner, end)
      }
      this.#settle(family)
    }
    let filed = {elsewhere: [], excluded: 0}
    if (family.strict) filed = isolateLogin(doc, id, claim, record, family,
      this.#evidence(record.id, this.documents.get('snapshot'), this.get(false), owner).live)
    renameLive(doc, id, record.id)
    return {record, ...filed, claim, active}
  }

  // A scan, fight or save can arrive before the first /live of the character it belongs to, while the ID still looks
  // like one character. Once a login shows that it was not certain, remove it. Losing it is better than showing it there.
  #withdraw(record, archived, after) {
    const {id} = record, uncertain = uncertainAfter(record, after), from = Math.min(after, ...record.unproven ?? [])
    this.ctx.storage.transactionSync(() => {
      const {sql} = this.ctx.storage
      for (const {table} of histories) {
        for (const {key, at} of sql.exec(`SELECT key, at FROM ${table} WHERE owner = ? AND at >= ?`, id, from).toArray()) {
          if (uncertain(at)) sql.exec(`DELETE FROM ${table} WHERE owner = ? AND key = ?`, id, key)
        }
      }
      for (const row of this.#scans.waiting(id)) if (row.at >= from && uncertain(row.at)) this.#scans.drop(id, row)
      const growth = this.#growth(id)
      if (growth) {
        const kept = dropGrowth(growth, uncertain)
        if (kept) sql.exec('UPDATE live_meta SET v = ? WHERE k = ?', JSON.stringify(kept), 'growth:' + id)
        else sql.exec('DELETE FROM live_meta WHERE k = ?', 'growth:' + id)
        this.growthKnown = undefined
      }
      const prefix = archived ? 'z' + id + ':' : ''
      const market = archived ? this.#altMarket(id) : this.market()?.value
      if (market) {
        const scans = Object.fromEntries(Object.entries(market.scans?.[id] ?? {}).filter(([, scan]) => !uncertain(scan?.data?.at)))
        const next = {...market, scans: {...market.scans, [id]: scans}}
        // Price history has a day and no visitor.
        const today = Math.floor(from / secondsPerDay)
        if (market.priceHistory?.[id] && !(generation(market) <= from * 1000)) next.priceHistory = {...market.priceHistory,
          [id]: Object.fromEntries(Object.entries(market.priceHistory[id]).map(([house, items]) => [house,
            Object.fromEntries(Object.entries(items).map(([item, rows]) => [item, rows.filter(row => row[0] < today)]).filter(([, rows]) => rows.length))]))}
        if (JSON.stringify(next) !== JSON.stringify(market)) {
          this.replace(prefix + 'm', JSON.stringify(next))
          if (!archived) {
            this.marketDocument = undefined
            this.liveCache.delete(true)
          }
        }
      }
      const live = archived ? JSON.parse(this.read(prefix + 's*')) : this.get(false)
      if (live?.characters?.[id]) {
        const row = withoutUncertain(live.characters[id], uncertain)
        if (JSON.stringify(row) !== JSON.stringify(live.characters[id])) {
          const next = {...live, characters: {...live.characters, [id]: row}}
          if (archived) this.replace(prefix + 's', JSON.stringify(next))
          else {
            const {heartbeat, updatedAt, uploadClock, generation, ...content} = next
            this.saveCapture(content, {heartbeat, updatedAt, uploadClock, generation}, true)
            this.liveCache.clear()
          }
        }
      }
      const saved = archived ? JSON.parse(this.read(prefix + 'p*')) : this.documents.get('snapshot')
      if (saved?.characters?.[0]?.id === id && uncertain(Date.parse(saved.characters[0].levelAt) / 1000)) {
        this.replace(prefix + 'p', '')
        if (!archived) this.documents.set('snapshot', null)
      }
    })
  }

  // Between two characters of one family the token settles who is playing. Only a login that started after
  // everything known about the current character can replace it, so a late or replayed upload cannot.
  #claimSwitch(doc, snapshot, live, {record, claim, active}) {
    const known = lastLogin(active)?.[0] ?? Math.max(live?.characters?.[active.id]?.sections?.player?.eventTime ?? 0,
      Date.parse(snapshot?.characters?.[0]?.levelAt) / 1000 || 0)
    if (!(claim.since > known) || lastLogin(record)?.[0] !== claim.since || latestAt(doc) <= latestAt(live)) return false
    return this.#activate(snapshot, record.id, active.id)
  }

  #routeSave(doc, snapshot, claim, proof) {
    const id = doc.characters[0].id
    if (derivedId(id)) return {rejected: 'identity_conflict'}
    const family = this.#family(id)
    if (!family) return
    // Another character is known here, by its token or only because an upload of it was refused.
    const lock = this.#identity(id)?.collision
    const named = claim && family.records.some(record => record.tokens.includes(claim.token))
    const shared = separated(family) || family.strict || (named && !!lock)
    if (claim?.equipAt) {
      if (shared) dateByEquipment(doc.characters[0], claim.equipAt)
      else claim = undefined
    }
    const live = this.get(false), owner = snapshot?.characters?.[0]?.id ?? live?.currentCharacter
    const at = Date.parse(doc.characters[0].levelAt) / 1000
    if (!separated(family)) {
      const [record] = family.records
      if (!record.tokens.length && !family.strict) return
      const owned = saveOwner(family, doc, claim)
      if (!shared && (owned || proven(record, at))) return
      const prior = this.#evidence(id, snapshot, live, owner)
      // The class lock below already refuses the only other character known here.
      if (family.siblings === false && lock?.job && !lock.minLevel && lock.job === canonicalClass(doc.characters[0].job)) return
      if (!owned && !proven(record, at)) {
        const gear = [prior.live?.sections?.equip, prior.saved?.readiness?.equip].filter(Boolean).sort((a, b) => b.eventTime - a.eventTime)[0]
        const same = sameGear(gear, doc.characters[0].readiness?.equip)
        if (!same && family.strict) return {rejected: 'identity_conflict'}
        if (!same) this.#noteUnproven(id, family, at, prior)
        if (!shared) return
      }
      // A token or a proven login outranks the class and level, which a bag addon can take from the other character.
      if (!owned && this.#guard(id, prior.saved, prior.live?.sections?.player, doc.characters[0])?.blocked) return {rejected: 'identity_conflict'}
      if (owned) noteSave(record, doc)
      isolateSave(doc, record, withdrawBagRows(prior.snapshot), prior.live?.sections?.player?.data, owned && proof)
      this.#saveFamily(id, family)
      return {record}
    }
    const record = saveOwner(family, doc, claim)
    if (!record) return {rejected: 'identity_conflict'}
    // The helper reads saves every few minutes, so one can arrive after the switch it precedes. It then belongs in
    // the archive. Only a save newer than anything known about the current character shows who is playing.
    const active = owner && baseId(owner) === id && record.id !== owner && family.records.find(other => other.id === owner)
    const late = active && !(at > Math.max(lastLogin(active)?.[1] ?? 0, Date.parse(snapshot?.characters?.[0]?.levelAt) / 1000 || 0))
    if (record.id !== owner && (late ? !this.hasAlt(record.id) : at < lastLogin(record)[0])) return {rejected: 'different_character'}
    const prior = this.#evidence(record.id, snapshot, live, owner)
    prior.snapshot = withdrawBagRows(prior.snapshot)
    noteSave(record, doc)
    isolateSave(doc, record, prior.snapshot, prior.live?.sections?.player?.data, proof)
    if (late) return {archive: record.id, family, prior}
    this.#saveFamily(id, family)
    return {record}
  }

  // File a late save of the character that is not playing. Nothing about the current one changes.
  #archiveSave(doc, {archive: id, family, prior}) {
    if (generation(doc, 'snapshot') <= generation(prior.snapshot, 'snapshot') ||
        Date.parse(doc.characters[0].levelAt) < Date.parse(prior.saved?.levelAt)) return {rejected: 'older_generation'}
    mergeSavedBank(doc, prior.snapshot)
    this.ctx.storage.transactionSync(() => {
      const {sql} = this.ctx.storage, key = 'alt:' + id
      this.#saveFamily(baseId(id), family)
      this.replace('z' + id + ':p', JSON.stringify(doc))
      const {observedName, identity} = JSON.parse(sql.exec('SELECT v FROM live_meta WHERE k = ?', key).one().v)
      sql.exec('UPDATE live_meta SET v = ? WHERE k = ?',
        JSON.stringify({...describeCharacter(doc, JSON.parse(this.read('z' + id + ':s*'))), observedName, identity}), key)
    })
    return true
  }

  // Scans whose login is not proven yet, for one helper ID. Released helpers never send a scan again, so it waits here.
  #held() {
    this.heldMarket ??= {value: JSON.parse(this.read('w*') ?? 'null')}
    return this.heldMarket.value
  }

  #saveHeld(value) {
    this.heldMarket = {value}
    return this.replace('w', value ? JSON.stringify(value) : '')
  }

  #holdMarket(doc) {
    const [base] = Object.keys(doc.scans), before = this.#held()
    this.#recordScans(heldId(base), doc.scans[base], {stamp: generation(doc), received: Date.now()})
    const same = before?.base === base ? before : undefined
    const scans = {...doc.scans[base]}
    for (const [key, scan] of Object.entries(same?.doc.scans[base] ?? {})) {
      if (!(scans[key]?.data?.at > scan?.data?.at)) scans[key] = scan
    }
    const next = {...doc, scans: {[base]: scans}}
    // The same scans again are no news.
    if (same && JSON.stringify([same.doc.scans, same.doc.priceHistory]) === JSON.stringify([next.scans, next.priceHistory])) return
    this.#saveHeld({base, received: Date.now(), doc: next})
    this.#scanExpiry = Math.min(this.#scanExpiry ?? Infinity, this.#pruneHeld())
    return {held: true}
  }

  // The privacy page promises seven days for a scan. A player who never comes back sends nothing that would file it,
  // and a newer scan of the other house must not extend its life.
  #pruneHeld() {
    const held = this.#held()
    if (!held) return Infinity
    const until = scan => Math.min(scan?.data?.at * 1000 || Infinity, held.received) + heldFor
    const rows = Object.entries(held.doc.scans[held.base] ?? {}), kept = rows.filter(([, scan]) => until(scan) > Date.now())
    if (kept.length < rows.length || !rows.length) this.ctx.storage.transactionSync(() => this.#saveHeld(kept.length
      ? {...held, doc: {...held.doc, scans: {[held.base]: Object.fromEntries(kept)}}} : null))
    return Math.min(Infinity, ...kept.map(([, scan]) => until(scan)))
  }

  // Keeps the prices of each accepted full scan (server/scan-history.mjs). With a stamp the scan still waits for its owner.
  #recordScans(owner, scans, held) {
    try {
      let added = false
      for (const [key, scan] of Object.entries(scans ?? {})) {
        const at = scan?.data?.at
        added = this.#scans.add(owner, key, scan?.data, held ? boundTime(at, held.stamp / 1000, held.received / 1000) : null) || added
      }
      if (added) this.#scanExpiry = this.#scans.prune()
    } catch (error) {
      // An extra must not refuse the upload that carries it.
      console.error('Scan history not recorded', error?.name)
    }
  }

  // After a /live, file what it proved. A namesake's part goes to the namesake.
  #fileHeld(owner) {
    const base = baseId(owner), family = this.#family(base), held = this.#held(), {sql} = this.ctx.storage
    if (held?.base === base) {
      const {received, doc} = held, waiting = {}
      // Held by a version that kept no history.
      this.#recordScans(heldId(base), doc.scans[base], {stamp: generation(doc), received})
      if (!family?.strict) {
        if (!this.#identity(owner)?.collision) this.putMarket(doc, undefined, false)
      } else for (const [key, scan] of Object.entries(doc.scans[base])) {
        const at = scan.data.at, id = ownerAt(family, at)?.id
        if (id === owner || this.hasAlt(id)) this.#fileScan(id, id === owner, key, scan, generation(doc), received)
        else if ((id || waits(family, at)) && Date.now() - received < heldFor) waiting[key] = scan
      }
      if (!Object.keys(waiting).length) this.#saveHeld(null)
      else if (Object.keys(waiting).length < Object.keys(doc.scans[base]).length) this.#saveHeld({...held, doc: {...doc, scans: {[base]: waiting}}})
    }
    for (const row of this.#scans.waiting(heldId(base))) {
      const id = family?.strict ? ownerAt(family, row.at)?.id : this.#identity(owner)?.collision ? undefined : owner
      if (id) this.#scans.file(heldId(base), row, id)
      else if (!family?.strict || !waits(family, row.at)) this.#scans.drop(heldId(base), row)
    }
    if (!family?.strict) return
    for (const {table} of histories.filter(({field}) => field !== 'farm')) {
      for (const {key, at} of sql.exec(`SELECT key, at FROM ${table} WHERE owner = ?`, heldId(base)).toArray()) {
        const id = ownerAt(family, at)?.id
        if (!id && waits(family, at)) continue
        if (id) sql.exec(`INSERT OR IGNORE INTO ${table} SELECT ?, key, at, json FROM ${table} WHERE owner = ? AND key = ?`, id, heldId(base), key)
        sql.exec(`DELETE FROM ${table} WHERE owner = ? AND key = ?`, heldId(base), key)
      }
    }
  }

  #fileScan(id, active, key, scan, stamp, received) {
    // Logins are kept in the player's own clock, so the time is corrected only now.
    scan = structuredClone(scan)
    boundSection(scan, stamp / 1000, received / 1000)
    const market = active ? this.market()?.value : this.#altMarket(id)
    if (market?.scans?.[id]?.[key]?.data?.at >= scan.data.at) return
    if (active) this.putMarket({version: 1, scans: {[id]: {[key]: scan}}, priceHistory: market?.priceHistory ?? {}}, undefined, false)
    else this.replace('z' + id + ':m', JSON.stringify({version: 1, priceHistory: {}, ...market, scans: {...market?.scans, [id]: {...market?.scans?.[id], [key]: scan}}}))
  }

  #heldFights(id) {
    const base = typeof id === 'string' && baseId(id)
    return base ? this.ctx.storage.sql.exec('SELECT count(*) AS count, max(at) AS newest FROM combat_event WHERE owner = ?', heldId(base)).one() : {count: 0}
  }

  // Whether something arrived after the newest capture, which therefore could not prove whose it is.
  awaitsProof() {
    const live = this.get(false), scans = Object.values(this.#held()?.doc.scans ?? {}).flatMap(Object.values)
    return Math.max(this.#heldFights(live?.currentCharacter).newest ?? 0, ...scans.map(scan => scan?.data?.at ?? 0)) > latestAt(live)
  }

  // What an answer about this character may say of it: that it arrived, not what it holds.
  #arriving(id) {
    if (typeof id !== 'string') return
    const held = this.#held(), houses = {}, fights = this.#heldFights(id).count
    if (held?.base === baseId(id)) for (const [key, scan] of Object.entries(held.doc.scans[held.base])) {
      if (scan?.data?.at > 0) houses[key === 'ahScan' ? 'faction' : 'neutral'] = scan.data.at
    }
    return fights || Object.keys(houses).length ? {houses, fights} : undefined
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
  // At login the save file still names whoever logged out last, and no other comes before /reload or logout. The token
  // of a newer addon already proves this login, so it does not wait for a save.
  // {why} says what keeps the current character. The usage report counts it for socket answers.
  #liveSwitch(doc, snapshot, previous, owner, routed) {
    const claim = routed?.claim
    const [id, ...others] = Object.keys(doc.characters)
    const player = doc.characters[id]?.sections?.player
    if (others.length || doc.currentCharacter !== id || doc.heartbeat?.gameRunning !== true ||
        player?.source !== 'general.log' || !player.data?.class || !/^[\w-]{1,64}$/.test(id)) return {why: 'no_login'}
    const saved = Date.parse(snapshot?.savedUTC?.[owner.split('-')[0] + '-ForeverLink']) / 1000 || 0
    if (!(player.eventTime > Math.max(saved, previous?.characters?.[owner]?.sections?.player?.eventTime ?? 0))) return {why: 'older_login'}
    // Anything the game reported about the current character after this login means that both are being played.
    const quiet = !Object.values(previous?.characters?.[owner]?.sections ?? {}).some(row => row?.eventTime >= claim?.since)
    const settled = claim && quiet && claim.since > saved && lastLogin(routed.record)?.[0] === claim.since
    if (!settled) {
      const waiting = this.#getSwitch('waiting')
      if (waiting?.id !== id) {
        this.#setSwitch('waiting', {id, since: Date.now()})
        return {why: 'waiting'}
      }
      if (Date.now() - waiting.since < switchWait) return {why: 'waiting'}
    }
    const returning = this.hasAlt(id)
    const restored = returning ? JSON.parse(this.read('z' + id + ':p*')) : null
    const live = returning ? JSON.parse(this.read('z' + id + ':s*')) : null
    if (latestAt(doc) <= latestAt(live)) return {why: 'older_capture'}
    // Waiting longer cannot help, so do not report a switch that is still under way. Only a token that already told
    // namesakes apart outranks the class known for this ID.
    if (!(claim && separated(this.#family(baseId(id)))) && this.#guard(id, restored?.characters?.[0], live?.characters?.[id]?.sections?.player, player.data, player)?.blocked) {
      return {rejected: 'identity_conflict'}
    }
    return this.#activate(snapshot, id, owner)
  }

  #activate(snapshot, id, owner) {
    const restored = this.hasAlt(id) ? JSON.parse(this.read('z' + id + ':p*')) : null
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

  // A character's scans, when one is newer than the asking character's own. A saved record can take megabytes, and most
  // price questions need none of it, so this object remembers when each was made until that record is written again.
  #altScans(id, index, identity, own) {
    if (!own) return null
    const read = () => {
      const {snapshot, state} = this.#alt(id, true)
      return archiveScans(id, snapshot, state, identity)
    }
    this.altScanTimes ??= new Map()
    let known = this.altScanTimes.get(id), scans
    if (known?.index !== index) {
      scans = read()
      known = {index, row: scans && {...scans, faction: {at: scans.faction?.at ?? 0}, neutral: {at: scans.neutral?.at ?? 0}}}
      this.altScanTimes.set(id, known)
    }
    const {row} = known
    if (!row || !sameHouse(row, own) || !['faction', 'neutral'].some(house => row[house].at > (own[house]?.at ?? 0))) return null
    return scans ?? read()
  }

  // The player's other characters whose scans are of the same auction house.
  #houseMates(own, rows, current) {
    if (!own) return []
    const known = [...rows.filter(row => row && row.id === current), ...[...this.altScanTimes?.values() ?? []].map(({row}) => row)]
    return known.filter(row => row && row.id !== own.id && sameHouse(row, own)).map(row => row.id)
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

  async callTool(name, args, {waitForFirstSave = false, armoryOnly = false, renderCard = false, cloudUpload, reconnecting = false, unanswered = false, helperGone = false, syncPaused = false} = {}) {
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
    // Another character of this account can play in a region that still syncs.
    const arriving = alt || !this.env.hosted ? undefined : this.#arriving(owner)
    const paused = syncPaused && (!owner || this.characterRegion(owner) === 'CN')
    const known = identity => this.env.hosted && identity ? {...identity, cloud: true} : identity
    const identity = owner && known(this.#identity(owner))
    if (waitForFirstSave && !owner && name !== 'armory' && name !== 'official_news') {
      const feed = name === 'whoami' || name === 'live_status' ? feedStatus(null, null, Date.now() / 1000) : null
      reportSaveWait(feed)
      reportUploadFailure(feed, cloudUpload)
      if (paused && feed) feed.explain = cnSyncPaused
      const message = paused ? cnSyncPaused : 'Your AI is connected. Your character has not arrived yet. Log in to WoW with ForeverLink enabled and type /reload in game.\n' +
        '你的 AI 已经连接，还差你的角色。请启用 ForeverLink 插件，登录魔兽世界并在游戏中输入 /reload。' + (feed && !paused ? '\n' + feed.explain : '')
      const structuredContent = withPlayerSteps({status: paused ? 'cn_sync_paused' : 'waiting_for_first_save',
        message: message + (paused ? '' : steps('first_save', 'choose_account')), ...(paused ? {} : {say: firstSaveSay}), ...(feed ? {feed} : {})}, args.lang)
      const {playerSteps, say} = structuredContent
      if (renderCard) structuredContent.card = characterCard('summary', {}, {}, args.lang ?? 'en')
      return {content: [{type: 'text', text: structuredContent.message + (playerSteps ? '\n' + JSON.stringify({say, playerSteps}) : '')}], structuredContent}
    }
    let dungeonFarm
    if (name === 'dungeon_log' && state?.characters?.[owner]) {
      const live = state.characters[owner]
      const since = dungeonSince(args, Date.now() / 1000)
      dungeonFarm = {id: owner, events: []}
      const events = this.recentHistory(owner, since, live.events ?? [], dungeonFarm.events)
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
      write: value => {
        this.ctx.storage.transactionSync(() => this.replace('a', JSON.stringify(value)))
        return this.#wakeAt(expireArmory(value, Date.now()).expires)
      },
    }, {waitUntil: pending => this.ctx.waitUntil(pending)})
    const armory = alt ? undefined : await loadArmory(name, args, this.armory, {hasAddon: Boolean(owner), renderCard})
    const list = name === 'summary' || name === 'live_status'
    const knownCharacters = list
      ? [describeCharacter(activeSnapshot, activeLive, alt ? known(this.#identity(current)) : identity)].filter(Boolean) : undefined
    // Same-name records differ by class and level. Other accounts keep the shorter rows.
    const withLevel = (record, snapshot, live) => {
      const level = live?.characters?.[record.id]?.sections?.player?.data?.level ?? snapshot?.characters?.[0]?.level
      return level > 0 ? {...record, level} : record
    }
    if (knownCharacters?.[0] && this.#separated(knownCharacters[0].id)) knownCharacters[0] = withLevel(knownCharacters[0], activeSnapshot, activeLive)
    const overview = name === 'summary'
    if (overview && knownCharacters?.[0]) knownCharacters[0] = withProgress(knownCharacters[0], activeLive?.characters?.[knownCharacters[0].id])
    const otherNames = (args.id && args.id !== owner) || armory?.status === 'known' ? [] : undefined
    const checkEnchanting = name === 'vendor_flips'
    let enchanter = checkEnchanting && enchanterOf(owner, snapshot, state, identity)
    if (checkEnchanting && !enchanter && alt) enchanter = enchanterOf(current, activeSnapshot, activeLive, this.#identity(current))
    const altStock = levelingRequest(name, args) ? [] : null
    if (altStock && alt) altStock.push(archiveStock(current, activeSnapshot, activeLive, this.#identity(current)))
    // Prices can come from another character's scan of the same auction house.
    const scanRows = market || name === 'whoami' ? [] : null
    if (scanRows && alt) scanRows.push(archiveScans(current, activeSnapshot, this.get(true), this.#identity(current)))
    const ownScans = scanRows && archiveScans(owner, snapshot, state, this.#identity(owner))
    if (list || otherNames || altStock || scanRows) {
      for (const {v} of this.ctx.storage.sql.exec("SELECT v FROM live_meta WHERE k GLOB 'alt:*' ORDER BY k").toArray()) {
        const {observedName, identity: prior, identityConflict, ...record} = JSON.parse(v)
        if (checkEnchanting && !enchanter && record.id !== owner && !identityConflict && this.hasAlt(record.id)) {
          const old = this.#alt(record.id, false)
          enchanter = enchanterOf(record.id, old.snapshot, old.state, prior)
        }
        if (altStock && record.id !== owner && this.hasAlt(record.id)) {
          const old = this.#alt(record.id, false)
          altStock.push(archiveStock(record.id, old.snapshot, old.state, prior))
        }
        if (scanRows && record.id !== owner && this.hasAlt(record.id)) {
          const scans = this.#altScans(record.id, v, prior, ownScans)
          if (scans) scanRows.push(scans)
        }
        if (list) {
          const warning = identityWarning(known(prior))
          const apart = this.#separated(record.id)
          const old = (apart || overview) && this.hasAlt(record.id) && this.#alt(record.id, false)
          const leveled = old && apart ? withLevel(record, old.snapshot, old.state) : record
          const row = old && overview ? withProgress(leveled, old.state?.characters?.[record.id]) : leveled
          knownCharacters.push(warning ? {identityConflict: warning, ...row} : row)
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
    // Read only by the price history of one item, once its ID is known.
    const scanOwners = name === 'price_history' && !scalar && owner ? [owner, ...this.#houseMates(ownScans, scanRows, alt && current)] : null
    const scanRecord = scanOwners ? {read: (house, item, from) => this.#scans.read(scanOwners, house, item, from)} : name === 'price' && owner ? {} : undefined
    const growth = name === 'character' && isGrowthSection(args.section) && owner
    const input = assembleState(scanRows ? withSiblingScans(snapshot, scanRows) : snapshot, state, db, {
      armory, armoryOnly, referencePrices, cloudUpload, current, knownCharacters, altStock, identity, otherNames, enchanter,
      news: await news,
      farm: name === 'farm_report' || name === 'next_steps' ? this.getFarm(owner) : growth ? this.#growthHistory(owner) : dungeonFarm ?? null,
      combat: ['my_combat', 'loadout_audit', 'dungeon_log'].includes(name) || growth ? this.getCombat(owner) : null,
      ...(growth ? {growth: this.#growth(owner)} : {}),
      raid: name === 'raid_combat' ? this.getRaid(owner, args.encounter) : null,
      histories: name === 'whoami' ? this.historyStatus(owner) : null,
      scanTimes, scanRecord, region: this.characterRegion(owner), syncPaused: paused, arriving,
    })
    if (this.env.hosted) hideMixedStorage(input)
    // Only this response carries the transient connection state. Never persist it or mark an alt.
    if (reconnecting && !alt && input.live) input.live.reconnecting = true
    if (unanswered && !alt && input.live) input.live.unanswered = true
    if (helperGone && !alt && input.live) input.live.helperGone = true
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

  async put(doc, market = false, {checkpoint = false, combatOnly = false, receivedAt, routed} = {}) {
    const snapshot = await this.document('snapshot')
    const previous = (market || combatOnly) && snapshot?.characters?.[0] ? null : this.get(false)
    // A released helper can clear currentCharacter during a handoff. The
    // single previously admitted owner still owns its rows until a save lands.
    const existing = Object.keys(previous?.characters ?? {})
    const owner = snapshot?.characters?.[0]?.id ?? previous?.currentCharacter ??
      (this.env.hosted && existing.length === 1 ? existing[0] : undefined)
    const ids = market ? [...Object.keys(doc.scans), ...Object.keys(doc.priceHistory)] : Object.keys(doc.characters)
    if (this.env.hosted && !routed) {
      const claim = !market && !combatOnly && ids.length === 1 && doc.characters[ids[0]]?.claim
      if (claim && this.#joinSplit(claim, snapshot, previous, owner)) return this.put(doc, market, {checkpoint, combatOnly, receivedAt})
      routed = this.#route(doc, snapshot, previous ?? this.get(false), owner, {market, combatOnly})
      if (routed?.rejected) return routed
      if (market && routed?.held && !routed.record) return this.ctx.storage.transactionSync(() => this.#holdMarket(routed.held))
      if (routed?.record) return this.put(doc, market, {checkpoint, combatOnly, receivedAt, routed})
    }
    if ((owner && ids.some(id => id !== owner)) || (combatOnly && (!owner || doc.combat?.id !== owner))) {
      if (!this.env.hosted) return false
      let why
      if (!market && !combatOnly) {
        const switched = routed?.active ? this.#claimSwitch(doc, this.documents.get('snapshot'), this.get(false), routed)
          : this.#liveSwitch(doc, snapshot, previous, owner, routed)
        if (switched?.rejected) return switched
        why = switched?.why
        if (switched && !why) return this.put(doc, market, {checkpoint, combatOnly, receivedAt, routed: {...routed, switched: true}})
      }
      // Released helpers never resend an auction scan after a permanent refusal, and a retry would pause the /live that
      // completes the switch.
      const waiting = market && this.#getSwitch('waiting')
      if (waiting && ids.every(id => id === waiting.id)) {
        const scans = {[waiting.id]: doc.scans[waiting.id] ?? {}}
        return this.ctx.storage.transactionSync(() => this.#holdMarket({...doc, scans}))
      }
      return {rejected: 'different_character', ...(why ? {why} : {})}
    }
    const { sql } = this.ctx.storage
    const hasGroups = [...(doc.combat?.encounters ?? []), ...(combatOnly && routed?.held || [])].some(row => row?.raid)
    const saved = this.ctx.storage.transactionSync(() => {
      if (this.env.hosted && owner && (market || combatOnly) && !routed?.record && this.#identity(owner)?.collision) {
        return {rejected: 'identity_conflict'}
      }
      if (market) {
        const result = this.putMarket(doc, receivedAt)
        return routed?.held && !result?.rejected ? this.#holdMarket(routed.held) : result
      }
      if (combatOnly) {
        // A history delta has no character sections or heartbeat. Never replace the live capture
        // or advance its freshness just because a fight arrived.
        for (const other of routed?.elsewhere ?? []) this.#storeHistory(other)
        const history = this.#storeHistory({characters: doc.characters, combat: doc.combat}, routed?.excluded)
        if (!routed?.held?.length) return {history}
        const id = heldId(baseId(owner))
        const waiting = this.#storeHistory({characters: {[id]: {}}, combat: {id, encounters: routed.held}}, 0, owner)
        return {history: {excluded: (history?.excluded ?? 0) + waiting.excluded}, held: true}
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
        if (this.env.hosted && !routed?.claim && collisionGuard(this.#identity(owner), snapshot?.characters?.[0], row.sections?.player,
            sections.player?.data, sections.player)) return {rejected}
        doc = {...previous, characters: {[owner]: {...row, sections: {...row.sections, craftCooldowns: timer}}}}
      }
      if (!this.env.hosted) {
        const received = Date.now() / 1000
        if (latestAt(doc) > received) doc.updatedAt = received
      }
      let excluded = routed?.excluded ?? 0, mixed = false
      if (this.env.hosted && owner && !routed?.claim) {
        const row = doc.characters[owner]
        const player = row?.sections?.player
        const guard = this.#guard(owner, snapshot?.characters?.[0], previous?.characters?.[owner]?.sections?.player,
          player?.data, player)
        if (guard?.blocked) return {rejected: 'identity_conflict'}
        mixed = !!guard
        if (guard) excluded = isolateReturn(doc, row)
      }
      const embedded = takeMarket(doc)
      // Heartbeats can arrive before a helper has re-read its character row.
      if (!ids.length && owner && previous?.characters?.[owner] && (!doc.currentCharacter || doc.currentCharacter === owner)) {
        doc.currentCharacter = owner
        doc.characters[owner] = previous.characters[owner]
      }
      cleanLive(doc, previous, owner)
      for (const [id, row] of Object.entries(doc.characters)) {
        if (groupDataBlock(this.characterRegion(id, doc))) dropGroupMembers(row)
      }
      // Two characters may share this record. Lists from before this login could be the other one's.
      if (!mixed) keepRecipes(doc, previous)
      if (embedded) this.putMarket(embedded)
      // cleanLive merged the bank by observation time. Mail still uses the last present section.
      for (const [id, row] of Object.entries(doc.characters)) {
        restoreCraftCooldowns(row, previous?.characters?.[id])
        if (!mixed) mergeHistories(row, previous?.characters?.[id])
        const prior = previous?.characters?.[id]?.sections
        if (row.sections?.player || prior?.player) {
          this.#observe(id, snapshot, prior?.player, undefined, row.sections?.player?.data)
        }
        if (prior?.mail && row.sections && !row.sections.mail) row.sections.mail = prior.mail
        if (!mixed) this.#recordGrowth(id, previous?.characters?.[id], row)
      }
      const character = doc.characters[doc.currentCharacter]
      if (this.env.hosted && character && !Object.hasOwn(character, 'events')) {
        const owner = doc.currentCharacter
        const known = previous?.characters?.[owner]?.events ?? []
        const deltas = (doc.farm?.events ?? []).map(row => row.recent).filter(Boolean)
        const events = new Map([...known, ...deltas].map(event => [event.key, event]))
        character.events = [...events.values()].slice(-300)
      }
      for (const other of routed?.elsewhere ?? []) this.#storeHistory(other)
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
        result = {checkpoint: persist, ...(history ? {history} : {}),
          // The token names this login, also while a known namesake was never uploaded.
          ...(routed?.claim && this.#family(baseId(routed.record.id))?.strict ? {proven: true} : {})}
      } else {
        this.replace('s', JSON.stringify(doc))
      }
      this.liveCache.clear()
      this.liveCache.set(false, doc)
      // The active character is still sending, so another one waiting to take over starts again.
      if (this.env.hosted) this.#setSwitch('waiting')
      if (this.env.hosted && doc.currentCharacter) this.#fileHeld(doc.currentCharacter)
      return result
    })
    const next = Math.min(hasGroups && saved !== false && !saved?.rejected ? this.pruneRaids() : Infinity, this.#scanExpiry ?? Infinity)
    this.#scanExpiry = undefined
    if (Number.isFinite(next)) await this.ctx.blockConcurrencyWhile(() => this.#wakeAt(next))
    return saved
  }

  #storeHistory(doc, excluded = 0, character) {
    let historyReceived = excluded > 0
    const received = Object.fromEntries(histories.map(spec => [spec.field, doc[spec.field]]))
    for (const spec of histories) delete doc[spec.field]
    const accepted = {}
    for (const spec of histories) {
      const history = received[spec.source ?? spec.field]
      const rows = history?.[spec.rows]
      const owned = typeof history?.id === 'string' && /^[\w-]{1,64}$/.test(history.id) && Object.hasOwn(doc.characters, history.id)
      const withheld = owned && spec.field !== 'farm' && groupDataBlock(this.characterRegion(character ?? history.id, doc))
      if (spec.source) {
        // A derived table (the group breakdown inside each combat encounter). Rows its source already excluded
        // were counted there; a derived row rejected on its own is counted here, so nothing is dropped silently.
        // Not counted as excluded: the helper has nothing to resend or report.
        if (Array.isArray(rows) && owned && !withheld) {
          excluded += this.#appendHistory(spec, history.id, rows.filter(e => accepted[spec.source]?.has(e?.key))).excluded
        }
        continue
      }
      if (Array.isArray(rows) && rows.length) {
        historyReceived = true
        if (owned) {
          const result = this.#appendHistory(spec, history.id, withheld ? rows.map(row => row && ownEncounter(row)) : rows)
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
    id ??= sql.exec(`SELECT owner FROM ${table} WHERE at >= ? AND owner NOT LIKE '%-n0' ORDER BY at DESC LIMIT 1`, cutoff).toArray()[0]?.owner ?? null
    return {id, [rows]: id ? sql.exec(`SELECT key, json FROM ${table} WHERE at >= ? AND owner = ? ORDER BY at, rowid`, cutoff, id)
      .toArray().map(row => rows === 'events' ? {...JSON.parse(row.json), key: row.key} : JSON.parse(row.json)).filter(row => row.kind !== 'timeline') : []}
  }

  recentHistory(owner, since, liveEvents, older = []) {
    const cutoff = Math.max(since, Date.now() / 1000 - FARM_DAYS * 86400)
    const archived = []
    for (const {key, json} of this.ctx.storage.sql.exec('SELECT key, json FROM farm_event WHERE at >= ? AND owner = ? ORDER BY at', cutoff, owner)) {
      const row = JSON.parse(json)
      if (row.recent) archived.push(row.recent)
      // Keep thin item receipts visible, but never invent an origin. A full
      // event in the live ring wins on its original key below.
      else if (row.kind === 'loot') archived.push({...row, key, source: 'ForeverLink/farm'})
      else if (['death', 'moneyLoot', 'location'].includes(row.kind)) older.push({...row, key})
    }
    const merged = new Map([...archived, ...liveEvents].map(event => [event.key, event]))
    return [...merged.values()].sort((a, b) => (a.eventTime || a.observedAt) - (b.eventTime || b.observedAt))
  }

  getFarm(id = null) { return this.#getHistory(histories[0], id) }

  #growthHistory(id) {
    // Gear milestones use all 14 days. For this week also keep event keys so old farm
    // projections can be matched to the same observations still in the live ring.
    const now = Date.now() / 1000
    const rows = this.ctx.storage.sql.exec(`SELECT key, json FROM farm_event WHERE owner = ? AND at >= ?
      AND json_extract(json, '$.kind') IN ('equip','loot','moneyLoot','encounter','timeline','location','death')
      ORDER BY at, rowid`, id, now - FARM_DAYS * secondsPerDay)
    return {id, events: rows.toArray().map(row => ({...JSON.parse(row.json), key: row.key}))}
  }

  getCombat(id = null) {
    const history = this.#getHistory(histories[1], id)
    return groupDataBlock(this.characterRegion(history.id)) ? {...history, encounters: history.encounters.map(ownEncounter)} : history
  }

  latestCombatAt(id) {
    const cutoff = Date.now() / 1000 - FARM_DAYS * secondsPerDay
    return this.ctx.storage.sql.exec('SELECT max(at) AS latest FROM combat_event WHERE owner = ? AND at >= ?', id, cutoff).one().latest
  }

  // One owner's latest group breakdowns (at most 10), plus the requested encounter key when it is older.
  getRaid(id = null, key = null) {
    const {sql} = this.ctx.storage
    const cutoff = Date.now() / 1000 - FARM_DAYS * secondsPerDay
    id ??= sql.exec("SELECT owner FROM raid_event WHERE at >= ? AND owner NOT LIKE '%-n0' ORDER BY at DESC LIMIT 1", cutoff).toArray()[0]?.owner ?? null
    if (!id) return {id: null, encounters: []}
    // Rows stored before the region was known stay hidden.
    if (groupDataBlock(this.characterRegion(id))) return {id, latestCombatAt: this.latestCombatAt(id), encounters: []}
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

  putMarket(doc, receivedAt, record = true) {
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
    }
    // Before the merge below, so that an older scan that arrives late is kept as well.
    if (record) for (const [id, scans] of Object.entries(doc.scans ?? {})) this.#recordScans(id, scans)
    if (old) {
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
    if (prefix.startsWith('z')) this.altScanTimes = undefined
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
