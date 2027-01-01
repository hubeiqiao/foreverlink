import {DurableObject} from 'cloudflare:workers'
import {LiveState} from '../server/live-do.mjs'
import {lastAddonRecord, observedCharacterName, recentGameClose} from '../server/live-tools.mjs'
import {answeredFromNotice, computerAddedNotice, computerName, linkedComputerNotice, otherComputerNotice, readerNotice, withNotices} from '../server/player-steps.mjs'
import {knownRegion, regionsIn} from '../server/group-data.mjs'
import {dispatchMcp, measureResult, normalizeUpload} from '../server/worker.mjs'
import {feedbackName} from '../server/feedback.mjs'
import {normalizeArguments, resolveTool} from '../server/tool-query.mjs'
import {allowQuotaSample, background, clientFamily, returnsToCount, startMetric, utcDay} from '../server/usage-metrics.mjs'
import {reserveFeedback} from '../server/usage-store.mjs'
import {earlierHelperBytes, recordHints, recordReturns, recordUpload, usageStub, usageWriter} from './usage.mjs'
import {needsLivePull} from './live-pull.mjs'
import {helperDelay, helperKind, recordHelperUpload, refusalDelay} from './helper-budget.mjs'
import {companionReleaseVersion} from '../server/live-schema.mjs'
import {auctionCoordinator, cnAuctionCoordinator, cnAuctionsEnabled, publicAuctionsEnabled} from './public-auctions.mjs'
import {auctionSlot, detectAuctionHouse} from '../server/public-auctions.mjs'
import {marketDeadline, marketWithin} from '../server/public-market-results.mjs'
import {CN_MATCH_ITEMS} from '../server/wuxian-auctions.mjs'
import {appName, accessLifetime, accountStub, armoryTTL, boundedBody, browserTTL, byteLimit, codeTTL, computerLimit, computerLinkTTL, day, decodeUpload, digest, exemptAccounts, InputError, json, empty, fail, idleTTL, idleLiveInterval, liveInterval, noStore, onboardingTTL, pairLimit, pairTTL,
  pairUses, pairWindow, protocolLimit, random, rateLimited, refreshRetryTTL, refreshTTL, registry, reviewAccess, sealComputer, signingKeys, questionLimit, uploadLimit, reviewOnly, scope, signInNeeded, socketLiveLimit, uploads} from './protocol.mjs'

// Tells companions they may send gzip uploads (see data() in worker.mjs).
const acceptGzip = {'X-ForeverLink-Accept-Encoding': 'gzip'}
export const uploadPaused = () => fail(503, 'uploads_paused', 'ForeverLink Cloud uploads are paused.', {'Retry-After': '300'})
// Released helpers wait as long as Retry-After says (at most 7 days). A day keeps retries rare, and syncing returns within a
// day once the switch is off.
const cnSyncPaused = () => fail(503, 'cn_sync_paused', 'ForeverLink has paused syncing for China realms.', {'Retry-After': '86400'})
const uploadDenied = () => fail(401, 'invalid_upload_token', 'A valid companion upload token is required.')
// Companion accounts need an upload and a pairing. Armory-only accounts are established by their first token
// exchange, then stay while uploads or successful tool calls continue.
const deadline = account => account.armory
  ? account.pairedAt == null ? account.createdAt + onboardingTTL
    : Math.max(account.pairedAt, account.lastUpload ?? 0, account.lastCall ?? 0) + idleTTL
  : account.createdAt != null && (account.lastUpload == null || account.pairedAt == null)
    ? account.createdAt + onboardingTTL : account.lastUpload + idleTTL
const decoder = new TextDecoder()
const encoder = new TextEncoder()
const liveFresh = 5_000
const pullBudget = 2500
const reconnectWait = 2100 // One normal 1–2 s retry, inside the existing tool deadline.
const recentContact = 45_000
// A helper that is alive can stay away this long: its longest wait between two connection attempts is 512 s, and a
// refused request pauses it for at most 600 s plus 60 s of jitter. A deploy or a short network drop is over much sooner.
const helperGoneAfter = 12 * 60_000
// Nothing at all for this long, while the last report did not say the game closed: no reconnect explains that.
const helperLost = day
// Helpers ping every 15 s and give up after 23 s. Allow one lost ping and scheduling delay.
const socketSilence = 40_000
// The candidate budget from the latency audit; keep the full deadline while measuring late successes.
const livePullTarget = 600
const recentQuestion = 15 * 60_000
// How often an undetected house is checked again against the same fresh scan.
const SELECTION_RETRY = 15 * 60_000
// Retries stop once the scan is this old: the next scan gets its own check.
const SELECTION_FRESH = 3 * 3600_000
const readRetryWindow = 10_000
// A computer that needed longer than pullBudget last time gets its own time plus a margin. One that needed longer than
// slowReply was stuck, not slow, and waiting longer would not help the player.
const slowReply = 4000, slowMargin = 1000
// A linked computer that does not say in time whether its game runs is left out of this answer.
const computerWait = 1500
// Its whole answer: the pull (pullBudget) and the slowest market read (3.5 s) fit well within this. Then this account answers.
const computerAnswer = 10_000
// Clocks differ a little. A game time further ahead than this does not count. Uploads already correct a whole fast clock.
const clockTolerance = 60_000
// While the game runs here, a linked computer answers only when its game was active this much later.
const computerLead = 5 * 60_000
// The approval writes this account's entry first. A question in between must not take it for a dead one.
const computerSettle = 60_000
// How many answers of each connected app carry the notice about a new computer.
const computerNotices = 3
const within = (pending, ms) => {
  let timer
  const late = new Promise(resolve => { timer = setTimeout(resolve, ms) })
  return Promise.race([pending.catch(() => undefined), late]).finally(() => clearTimeout(timer))
}
// Without being asked, an answer offers a second computer once a day. After three offers that nobody used, once a month.
const computerOffers = 3
// A link shown again must leave the player time to walk to the other computer.
const computerLinkLeft = 10 * 60_000
const maxRecentReads = 24
const captureReads = new Set(['whoami', 'summary', 'character', 'live_status', 'talents', 'pvp_status', 'quests',
  'quest_chain', 'attunements', 'reputation', 'reputation_plan', 'next_steps', 'gear_upgrades', 'upgrade_per_gold',
  'net_worth', 'income', 'price', 'price_history', 'my_auctions', 'vendor_flips', 'craft_plan', 'farm_report',
  'dungeon_log', 'raid_ready', 'loadout_audit', 'my_combat', 'raid_combat', 'professions'])
const orderedKeys = (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value
// Reserve at most 32 uploads per registry round trip. Actual requests and bytes are
// still charged individually in the account, including after a cold wake.
const batchSize = {read: 8, protocol: 8, upload: 32, status: 12}
// Daily allowance per account, by plan. Only tools/call spends the read (question) lane, so that is the
// unit a plan sells. Free accounts also draw on the service-wide pool; every other plan (exempt today,
// paid later) is bounded by its own allowance only, so free traffic can never lock a paying account out.
const planAllowance = {
  free: {read: questionLimit, protocol: protocolLimit, upload: uploadLimit, status: () => 1024, bytes: byteLimit},
  exempt: {read: env => Math.max(questionLimit(env), 5_000), protocol: protocolLimit,
    upload: env => Math.max(uploadLimit(env), 16_384), status: () => 1024, bytes: env => Math.max(byteLimit(env), 2 ** 31)},
}
// The edge rate binding is local to a Cloudflare location. This bucket is shared across locations,
// HTTP paths and socket replies. Allow login bursts (snapshot, catalogs, live and market together).
function spendUpload(usage, size, now) {
  const prior = usage.uploadRate
  const minutes = Math.max(0, now - (prior?.at ?? now)) / 60_000
  const requests = Math.min(40, (prior?.requests ?? 40) + minutes * 20) - 1
  const bytes = Math.min(48 << 20, (prior?.bytes ?? (48 << 20)) + minutes * (16 << 20)) - size
  if (requests < 0 || bytes < 0) return Math.ceil(60 * Math.max(-requests / 20, -bytes / (16 << 20)))
  usage.uploadRate = {at: now, requests, bytes}
  return 0
}

function mcpQuotaMessage(lane, seconds, shared = false) {
  const hours = Math.ceil(seconds / 3600)
  const wait = `about ${hours} ${hours === 1 ? 'hour' : 'hours'}`
  const reason = lane === 'read' ? shared ? "ForeverLink reached today's service-wide question limit."
    : "You've used today's ForeverLink questions."
    : `ForeverLink daily ${shared ? 'service-wide ' : ''}protocol request limit reached.`
  return `${reason} It resets at midnight UTC (in ${wait}). Do not retry before the Retry-After time.`
}
const uploadFreshnessInterval = 60 * 60_000
const fallbackInterval = (env, usage) => env.CLOUD_LIVE_MODE === 'polling' || Date.now() - (usage.lastQuestion ?? 0) <= recentQuestion
  ? liveInterval(env) : idleLiveInterval

function combatGap(doc, combatRead, state) {
  const owner = doc.currentCharacter
  const character = doc.characters[owner]
  if (!character || doc.farm?.id !== owner || !doc.farm.events?.length) return false
  // The supplement is independent of the history queue. Without it, only a combat question
  // warrants checking for a gap between the log cursor and the delivered activity batch.
  const marker = character.encounterEnd?.at
  const cursor = doc.sources?.combatlog?.lastLineAt
  const hit = character.sections?.recentDamageTaken?.eventTime
  const at = marker ?? (combatRead && cursor !== hit ? cursor : null)
  const now = Date.now() / 1000
  if (!at || at > now + 2 || at < now - 45 * 60) return false
  if (doc.combat?.encounters?.some(row => row.eventTime >= at - 2)) return false
  if (!marker && doc.farm.events.some(row => row.eventTime >= at - 2)) return false
  return state.latestCombatAt(state.activeRecord(owner)) < at - 2 ? `${owner}:${at}` : null
}

function characterLabel(doc) {
  const {name, job, level} = doc.characters[0] ?? {}
  const clipped = typeof name === 'string' && name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 48)
  if (clipped) return clipped
  const className = typeof job === 'string' && /^[a-z ]{1,24}$/i.test(job)
    ? job.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase()) : null
  return [Number.isInteger(level) && level > 0 && level <= 255 ? 'Level ' + level : null, className].filter(Boolean).join(' ') || null
}

// Grants keep the origin that issued them. Grants from before multi-origin support have none until their next refresh.
const issuedBy = (grant, origin) => grant.origin === undefined || grant.origin === origin

const mcpDenied = origin => fail(401, 'invalid_token', signInNeeded, {
  'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${scope}"`,
})
export {mcpDenied}

// Map keys and labels can embed a GUID next to a letter or underscore.
const playerGuid = /Player-\d+-[0-9a-f]+/i
const privateFields = /^(?:realm|realmName|playerGuid|ownerGuid|guid)$/i
function discardIdentifiers(key, value) {
  return privateFields.test(key) || playerGuid.test(key) || (typeof value === 'string' && playerGuid.test(value)) ? undefined : value
}
function clean(doc) {
  const pending = [doc]
  while (pending.length) {
    const node = pending.pop()
    for (const [key, value] of Object.entries(node)) {
      if (discardIdentifiers(key, value) === undefined) delete node[key]
      else if (value !== null && typeof value === 'object') pending.push(value)
    }
  }
  return doc
}

function mcpResponse(message, origin, call, noteResult, metric) {
  const result = message.result
  if (call) noteResult(result)
  if (result?.tools) {
    const securitySchemes = [{type: 'oauth2', scopes: [scope]}]
    result.tools = result.tools.map(tool => ({
      ...tool, title: tool.name[0].toUpperCase() + tool.name.slice(1).replaceAll('_', ' '), securitySchemes, _meta: {...tool._meta, securitySchemes},
    }))
  }
  for (const item of result?.contents ?? []) {
    item._meta = {...item._meta, 'openai/widgetDomain': origin, ui: {...item._meta.ui, domain: origin}}
  }
  const body = JSON.stringify(message, discardIdentifiers)
  measureResult(metric, message, body)
  return new Response(body, {
    headers: {...noStore, 'Content-Type': 'application/json; charset=utf-8',
      ...(message.error || result?.isError ? {'X-Cloud-Tool-Error': '1'} : {})},
  })
}

// At a login the save file still holds the character that logged out last. Cloud refuses it until the next save, while
// live data goes on. The reason stays in the connection status, but nothing has stopped.
// Helpers repeat a failed upload by themselves, so a failure counts after 15 minutes. A refused save or fight stops
// nothing while Cloud has accepted newer data since.
const stopsSync = (failure, accepted = 0, now = Date.now()) => Boolean(failure) && now - (failure.since ?? 0) >= 15 * 60_000 &&
  (!failure.path || failure.path === '/live' || accepted <= (failure.since ?? now)) && !(failure.error === 'outdated_upload' &&
  (failure.path === '/snapshot' || failure.path?.startsWith('/live/')) && ['identity_conflict', 'different_character'].includes(failure.reason))

export class CloudAccount extends DurableObject {
  #state
  #pull
  #reconnect
  // Pulls whose deadline passed on a socket that is still open. A helper busy longer than the deadline
  // still answers; its capture is newer than anything stored and must not be dropped.
  #latePulls = new Map()
  #lastCombatCheck
  #pullBackoff
  #exempt
  #recentReads = new Map()
  #quotaSamples = new Map()

  constructor(ctx, env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    // Compare IDs so a hibernating socket gets the same allowance even without a caller supplying the name.
    this.#exempt = exemptAccounts(env).some(id => ctx.id.equals(env.ACCOUNTS.idFromName(id)))
  }

  // A paid plan will be read from the account record here.
  #plan() { return this.#exempt ? 'exempt' : 'free' }

  ready() { return this.#kv.get('account') === undefined }

  get #kv() { return this.ctx.storage.kv }

  #live() {
    return this.#state ??= new LiveState(this.ctx, {
      hosted: true, discardIdentifiers, officialNews: region => registry(this.env).officialNews(region),
      referencePrices: (region, items) => registry(this.env).referencePrices(region, items),
      ...(this.env.PUBLIC_AUCTIONS ? {foreverRecipe: request => cnAuctionCoordinator(this.env).foreverRecipe(request)} : {}),
      ...(cnAuctionsEnabled(this.env) ? {publicMarket: request => this.#publicMarket(request)} : {}),
    })
  }

  async #publicMarket(request) {
    if (request.region === 'cn') {
      const cached = await this.#cachedCnPublicMarket(request).catch(() => [])
      this.ctx.waitUntil(this.#readCnPublicMarket(request).catch(() => []))
      return cached
    }
    const pending = this.#readPublicMarket(request)
    this.ctx.waitUntil(pending.catch(() => {}))
    return marketWithin(pending, marketDeadline(request))
  }

  #cnSelection({keys: [fallback], owner}) {
    const storage = 'public-auction-selection:' + owner + ':' + fallback
    const saved = owner ? this.#kv.get(storage) : null
    return {storage, saved, key: saved?.detected ?? fallback, selection: saved?.detected ? 'detected from your scan' : 'assumed'}
  }

  async #cachedCnPublicMarket(request) {
    const {key, selection} = this.#cnSelection(request)
    const row = await cnAuctionCoordinator(this.env).cnCachedMarket(key, request.items, false, request.gear)
    return row ? [{...row, selection}] : []
  }

  async #readCnPublicMarket(request) {
    const choice = this.#cnSelection(request)
    const market = cnAuctionCoordinator(this.env)
    const scan = request.owner && request.scans.faction
    const currentScan = scan && !(choice.saved?.evaluatedAt >= scan.at) ? scan : null
    // Only send public item IDs to the shared coordinator.
    const count = Math.min(currentScan?.prices.length ?? 0, CN_MATCH_ITEMS)
    const sample = currentScan && {at: currentScan.at,
      ids: Array.from({length: count}, (_, i) => currentScan.prices[Math.floor(i * currentScan.prices.length / count)][0])}
    const result = await market.cnMarket(choice.key, request.items, sample, request.requestLimit)
    if (!result?.market) return []
    if (!result.candidates || !currentScan) return [{...result.market, selection: choice.selection}]
    const saved = this.#kv.get(choice.storage)
    if (!(saved?.evaluatedAt >= currentScan.at)) {
      this.#kv.put(choice.storage, {evaluatedAt: currentScan.at,
        detected: detectAuctionHouse(currentScan, result.candidates) ?? saved?.detected ?? null})
    }
    const next = this.#cnSelection(request)
    const row = next.key === choice.key ? result.market : await market.cnCachedMarket(next.key, request.items, true)
    return row ? [{...row, selection: next.selection}] : []
  }

  async #readPublicMarket({keys, items, days, owner, market: realm, scans, sell, gear}) {
    if (!publicAuctionsEnabled(this.env)) return []
    const market = auctionCoordinator(this.env)
    const selected = await Promise.all(keys.map(async fallback => {
      const {house} = auctionSlot(fallback)
      // Characters on one realm and faction share an auction house, so a detection made from any of their scans applies to all.
      const shared = typeof realm === 'string' && /^[\w-]{1,80}$/.test(realm) ? realm : null
      const key = 'public-auction-selection:' + (shared ?? owner) + ':' + fallback
      let stored = owner ? this.#kv.get(key) ?? (shared ? this.#kv.get('public-auction-selection:' + owner + ':' + fallback) : null) : null
      const scan = scans[house]
      // Until a house is detected, an inconclusive check of a fresh scan is repeated after the
      // hourly public refresh may have read the houses that were missing or stale.
      const due = row => !(row?.evaluatedAt >= scan.at) ||
        (!row.detected && Date.now() - scan.at * 1000 < SELECTION_FRESH && !(row.checkedAt > Date.now() - SELECTION_RETRY))
      if (owner && scan && due(stored)) {
        // Keep the player's prices on their account. The shared reader only receives item IDs.
        const candidates = await market.candidates(fallback, scan.prices.map(([item]) => item), scan.at).catch(() => null)
        stored = this.#kv.get(key)
        if (candidates && due(stored)) {
          const detected = detectAuctionHouse(scan, candidates)
          stored = {detected: detected ?? stored?.detected ?? null, evaluatedAt: scan.at, ...(detected ? {} : {checkedAt: Date.now()})}
          this.#kv.put(key, stored)
        }
      }
      return {key: stored?.detected ?? fallback, selection: stored?.detected ? 'detected from your scan' : 'assumed'}
    }))
    const quotes = await market.market(selected.map(row => row.key), items, days, gear ? 'gear' : sell)
    const read = quotes.filter(row => !row.unread)
      .map(row => ({...row, selection: selected.find(choice => choice.key === row.key)?.selection ?? 'assumed'}))
    return read.length < quotes.length ? Object.assign(read, {late: true}) : read
  }

  #account() {
    const data = this.#kv.get('account')
    return data && Date.now() < deadline(data) ? data : null
  }

  async create(upload) {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.#kv.get('account')) return false
      await this.#create({upload})
      return true
    })
  }

  async #create(fields) {
    const now = Date.now()
    await this.ctx.storage.setAlarm(now + onboardingTTL)
    this.#kv.put('account', {...fields, createdAt: now})
  }

  // An Armory lookup waiting for confirmation. It is stored as this object's Armory record, so a confirmed account
  // starts with it and needs no refetch. Unconfirmed lookups are erased by the alarm after the pairing window.
  async armoryPending(record) {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.#kv.get('account') || this.#kv.get('armory-pending')) return false
      const expires = Date.now() + armoryTTL
      await this.ctx.storage.setAlarm(expires)
      this.#kv.put('armory-pending', {expires})
      const live = this.#live()
      this.ctx.storage.transactionSync(() => live.replace('a', JSON.stringify(record)))
      return true
    })
  }

  armorySignup(receipt, id, code, flow) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const pending = this.#kv.get('armory-pending')
      const now = Date.now()
      if (this.#kv.get('account') || !(pending?.expires > now)) return 'invalid'
      if (this.#activeGrants(now) >= 16) return 'limit'
      await this.#create({receipt, armory: true})
      this.#kv.delete('armory-pending')
      this.#kv.put('grant:' + id, {...flow, code})
      return 'ok'
    })
  }

  removeArmory(receipt) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#kv.get('account')
      if (!account?.armory || account.receipt !== receipt) return false
      await this.#erase()
      return true
    })
  }

  #owns(account, hash) {
    return Boolean(hash && (account?.upload === hash || account?.renewedFrom === hash))
  }

  #renew(req, account, hash) {
    const next = req.headers.get('X-Cloud-Renew-Hash')
    if (!next || (account.upload !== hash && account.upload !== next)) return {}
    if (next !== account.upload) {
      account.upload = next
      account.renewedFrom = hash
      this.#kv.put('account', account)
    }
    return {'X-ForeverLink-Upload-Token': req.headers.get('X-Cloud-Renew-Value')}
  }

  async remove(upload) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#kv.get('account')
      if (!account) return 'missing'
      if (!this.#owns(account, upload)) return 'denied'
      await this.#erase()
      return 'ok'
    })
  }

  rotate(upload, next, key, revokeConnections = false) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      if (!account) return false
      if (account.upload !== upload) {
        return Boolean(key && account.rotation?.key === key && account.rotation.from === upload &&
          Boolean(account.rotation.revokeConnections) === revokeConnections && account.upload === next)
      }
      if (this.#kv.get('pair')) await registry(this.env).clearPair(this.ctx.id.name)
      this.#disconnect()
      delete account.renewedFrom
      delete account.recoveryFrom
      account.upload = next
      if (key) account.rotation = {from: upload, key, revokeConnections}
      else delete account.rotation
      this.ctx.storage.transactionSync(() => {
        this.#kv.delete('pair')
        if (revokeConnections) this.#clearConnections()
        this.#kv.put('account', account)
      })
      return true
    })
  }

  recover(hash, next) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      if (account?.upload === next && account.recoveryFrom === hash) return true
      if (!this.#owns(account, hash)) return false
      this.#disconnect()
      this.ctx.storage.transactionSync(() => {
        this.#kv.delete('pair')
        this.#clearConnections()
        delete account.renewedFrom
        delete account.rotation
        this.#kv.put('account', {...account, upload: next, recoveryFrom: hash})
      })
      // A stale registry pointer grants nothing once the account's pair record is cleared.
      await registry(this.env).clearPair(this.ctx.id.name).catch(() => {})
      return true
    })
  }

  revokeConnections(upload) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      if (!this.#owns(account, upload)) return false
      if (this.#kv.get('pair')) await registry(this.env).clearPair(this.ctx.id.name)
      this.ctx.storage.transactionSync(() => {
        this.#kv.delete('pair')
        this.#clearConnections()
      })
      return true
    })
  }

  #clearConnections() {
    this.#recentReads = new Map()
    this.#kv.put('connect-generation', random(16))
    this.#leaveComputers()
    for (const prefix of ['offer:', 'link:', 'grant:', 'connect-pending:', 'computer-offer:', 'computer:', 'reader:']) {
      for (const [key] of this.#kv.list({prefix})) this.#kv.delete(key)
    }
  }

  // The other side drops its entry too. It only tidies up: a read needs both entries, and this side's are gone.
  #leaveComputers() {
    const self = this.ctx.id.name
    if (!self) return
    for (const id of this.#computers()) this.#tidy(accountStub(this.env, id).forgetReader(self))
    for (const [key] of this.#kv.list({prefix: 'reader:'})) this.#tidy(accountStub(this.env, key.slice(7)).forgetComputer(self))
  }

  #tidy(pending) { this.ctx.waitUntil(pending.catch(() => {})) }

  async #erase() {
    this.#disconnect()
    this.#recentReads = new Map()
    this.#leaveComputers()
    await this.ctx.storage.deleteAll()
    await registry(this.env).clearPair(this.ctx.id.name).catch(() => {})
    this.#state = undefined
  }

  // Each object wakes at its own deadline. Uploads advance the stored deadline without writing a new alarm.
  async alarm() {
    await this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#kv.get('account')
      if (!account) {
        const pending = this.#kv.get('armory-pending')
        if (pending?.expires > Date.now()) await this.ctx.storage.setAlarm(pending.expires)
        else if (pending) await this.#erase()
        return
      }
      const expires = Math.min(deadline(account), this.#pruneConnect(Date.now()))
      if (!(expires > Date.now())) return this.#erase()
      const kept = account.armory || account.lastUpload || account.lastCall ? this.#live().pruneExpired() : Infinity
      this.#recentReads.clear()
      await this.ctx.storage.setAlarm(Math.min(expires, kept))
    })
  }

  async pair(upload, hashes) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      if (!this.#owns(account, upload)) return {denied: true}
      const now = Date.now()
      const attempts = (this.#kv.get('pair-attempts') ?? []).filter(at => at > now - pairWindow)
      if (attempts.length >= pairLimit) return {retry: Math.ceil((attempts[0] + pairWindow - now) / 1000)}
      const expires = now + pairTTL
      for (const [index, hash] of hashes.entries()) {
        if (!await registry(this.env).setPair(this.ctx.id.name, hash, expires)) continue
        const id = random(12)
        this.#kv.put('pair-attempts', [...attempts, now])
        this.#kv.put('pair', {hash, expires, uses: pairUses, id})
        return {index, id, expires, uses: pairUses, connections: this.#connections(now)}
      }
      return {retry: 1}
    })
  }

  // The current code's state, so the companion can keep showing a code that still works instead of minting another.
  pairStatus(upload) {
    const account = this.#account()
    if (!account) return {expired: true}
    if (!this.#owns(account, upload)) return {denied: true}
    const now = Date.now()
    const pending = this.#kv.get('pair')
    const live = pending && pending.expires > now
    return {id: live ? pending.id ?? null : null, expires: live ? pending.expires : null,
      uses: live ? pending.uses ?? 1 : 0, connections: this.#connections(now)}
  }

  // Read only owner records. A normal LiveState constructor creates tables, prunes history and schedules
  // alarms, even on a cold read. Reuse its checkpoint/delta decoder without running any of that maintenance.
  homeSummary(upload, versionsOnly = false) {
    const account = this.#account()
    if (!this.#owns(account, upload) || account.armory) return null
    if (versionsOnly) return {}
    const now = Date.now()
    const apps = []
    for (const [, grant] of this.#kv.list({prefix: 'grant:'})) {
      if (!(grant.refreshUntil > now) || grant.review || reviewOnly(grant.redirect)) continue
      // Refresh replaces the original expiry. Do not present a renewal as a connection date.
      const connected = grant.previousRefresh ? null : grant.refreshUntil - refreshTTL
      apps.push({name: appName(grant), connected_at: connected > 0 && connected <= now ? connected : null})
      if (apps.length === 64) break
    }
    const computers = new Set(this.#computers()), incoming = []
    const keys = signingKeys(this.env)
    for (const [key, reader] of this.#kv.list({prefix: 'reader:'})) {
      if (reader.usedAt + refreshTTL > now && keys.some(k => k.id === reader.keyId)) {
        computers.add(key.slice(7))
        if (reader.nonce && !this.#reviewer()) incoming.push([key.slice(7), reader.nonce, reader.createdAt])
      }
    }
    const characters = [], received = {}, observed = {}, socket = this.#openSocket()
    const result = {characters, received, observed, apps, incoming, linked_computers: computers.size,
      sync_stopped: stopsSync(this.#usage().uploadFailure),
      // Between questions a connected helper may send nothing for a long time. That is not a fault.
      online: Boolean(socket)}
    const {sql} = this.ctx.storage
    if (!sql.exec("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='live'").toArray().length) return result
    const reader = {ctx: this.ctx, env: {hosted: true}, liveCache: new Map(), read: LiveState.prototype.read}
    const live = LiveState.prototype.get.call(reader, false)
    const read = pattern => JSON.parse(reader.read(pattern))
    const snapshot = read('p*')
    // A legacy snapshot may have unrelated bag records. Only its unique context belongs here.
    const rows = snapshot?.characters ?? []
    const selected = rows.length > 1 ? rows.filter(row => row.context) : rows
    const saved = selected.length === 1 ? selected[0] : null
    const id = saved?.id ?? live?.currentCharacter
    const current = live?.characters?.[id]
    const add = (name, player, job, synced, asOf) => {
      characters.push({name: typeof name === 'string' ? name.slice(0, 64) : null,
        level: Number.isInteger(player?.level) && player.level > 0 && player.level <= 255 ? player.level : null,
        job: typeof job === 'string' && /^[a-zA-Z ]{1,24}$/.test(job) ? job : null,
        synced_at: synced || null, as_of: asOf || null})
    }
    // A checkpoint is a real server receipt. A section's eventTime is only an observation. In particular,
    // a heartbeat or a newer upload of a different kind is never a receipt for an older section.
    const checkpoint = reader.capture?.persistedAt
    const base = reader.checkpointContent?.characters?.[id]
    const note = (key, at, receipt) => {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(key) && key !== 'recipes:*') return
      if (at > 0 && at <= now) observed[key] = Math.max(observed[key] ?? 0, at)
      if (receipt > 0 && receipt <= now) received[key] = Math.max(received[key] ?? 0, receipt)
    }
    if (id) {
      const player = current?.sections?.player?.data
      const savedAt = (snapshot?.generation < 1e11 ? snapshot.generation * 1000 : snapshot?.generation) ||
        Date.parse(saved?.levelAt)
      const receipt = saved && snapshot.uploadClock?.received
      if (saved) {
        note('snapshot', savedAt, receipt)
        for (const part of ['savedRecipes', 'readiness', 'bank', 'bags', 'questieCompleted', 'equipment', 'context',
          'markets', 'auctionScans', 'auctionHistory', 'auctionPostings', 'auctionItems', 'talentTrees', 'goals']) {
          const value = saved[part] ?? snapshot[part]
          if (value && (Array.isArray(value) || Object.keys(value).length)) note(part, savedAt, receipt)
        }
        for (const [part, when] of Object.entries(saved.context?.saved_at ?? {})) {
          note(part, Date.parse(when), receipt)
        }
      }
      for (const [key, row] of Object.entries(current?.sections ?? {})) {
        note(key, row.eventTime * 1000, base?.sections?.[key]?.eventTime === row.eventTime ? checkpoint : null)
      }
      for (const [key, row] of Object.entries(current?.recipes ?? {})) {
        note('recipes:*', row.eventTime * 1000, base?.recipes?.[key]?.eventTime === row.eventTime ? checkpoint : null)
      }
      for (const event of current?.events ?? []) note('events', event.eventTime * 1000,
        base?.events?.some(row => row.key === event.key) ? checkpoint : null)
      if (current?.client) note('hello', current.client.eventTime * 1000,
        base?.client?.eventTime === current.client.eventTime ? checkpoint : null)
      const market = read('m*')
      for (const [key, row] of Object.entries(market?.scans?.[id] ?? {})) note(key, row.eventTime * 1000, market.uploadClock?.received)
      // The character's own sync time counts every accepted live upload, bounded by its receipt. Sections stay strict.
      // A connected helper uploads only when asked, and released ones know no `online`, so its last ping counts too.
      const heard = socket && live?.heartbeat?.gameRunning !== false ? this.lastPing(socket) || 0 : 0
      const sent = current ? Math.min(now, Math.max(live.updatedAt * 1000 || 0, heard)) : 0
      result.sync_stopped = stopsSync(this.#usage().uploadFailure,
        Math.max(receipt || 0, base ? checkpoint || 0 : 0, current ? live.updatedAt * 1000 || 0 : 0))
      add(observedCharacterName(current, saved), player?.level ? player : saved, player?.class ?? saved?.job,
        Math.max(receipt || 0, base ? checkpoint || 0 : 0, sent), Math.max(0, ...Object.values(observed)))
    }
    // Bound the work even on an account with years of archives. Never return internal character keys.
    let remaining = 8 * 1024 * 1024
    const archived = pattern => {
      if (remaining <= 0) return null
      const length = sql.exec('SELECT sum(length(CAST(v AS BLOB))) AS n FROM live WHERE k GLOB ?', pattern).one().n
      if (!length || length > remaining) return null
      remaining -= length
      return read(pattern)
    }
    for (const {v} of sql.exec("SELECT v FROM live_meta WHERE k GLOB 'alt:*' ORDER BY k LIMIT 49").toArray()) {
      const alt = JSON.parse(v)
      if (!/^[\w-]{1,64}$/.test(alt.id) || alt.id === id) continue
      const prefix = 'z' + alt.id + ':'
      const old = archived(prefix + 'p*')?.characters?.[0]
      const seen = archived(prefix + 's*')?.characters?.[alt.id]?.sections?.player
      // A character that only reloads rarely has a save from many levels ago.
      const player = seen?.data?.level && !(old?.level && Date.parse(old.levelAt) > seen.eventTime * 1000) ? seen.data : old
      add(alt.observedName, player, alt.job, null, Date.parse(alt.as_of))
    }
    return result
  }

  #character(account) {
    if (account.saved || account.label) return {label: account.label ?? null, saved: true}
    const snapshot = this.#live().read('p*')
    return {label: snapshot ? characterLabel(JSON.parse(snapshot)) : null, saved: !!snapshot}
  }

  #connections(now) {
    let connections = 0
    for (const [, grant] of this.#kv.list({prefix: 'grant:'})) {
      if (grant.refreshUntil > now) connections++
    }
    // AI apps on another computer that read this one count as one connection.
    for (const [, reader] of this.#kv.list({prefix: 'reader:'})) if (reader.usedAt + refreshTTL > now) connections++
    return connections
  }

  pairDetails(hash) {
    const account = this.#account()
    const pending = this.#kv.get('pair')
    if (!account || pending?.hash !== hash || pending.expires <= Date.now()) return null
    return {...this.#character(account), expires: pending.expires}
  }

  // A linked browser connects with one click: the companion offers a one-time link, the browser redeems it and
  // keeps a signed cookie naming this link. At most ten links are kept, for up to 180 days each.
  linkOffer(upload, nonce, expires) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      if (!this.#owns(account, upload)) return 'denied'
      const now = Date.now()
      let open = 0
      for (const [key, offer] of this.#kv.list({prefix: 'offer:'})) {
        if (offer.expires <= now) this.#kv.delete(key)
        else open++
      }
      if (open >= 5) return 'limit'
      this.#kv.put('offer:' + nonce, {expires})
      return 'ok'
    })
  }

  linkOfferDetails(nonce) {
    const account = this.#account()
    const offer = this.#kv.get('offer:' + nonce)
    return account && offer?.expires > Date.now() ? this.#character(account) : null
  }

  redeemLink(nonce, id) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const details = this.linkOfferDetails(nonce)
      if (!details) return null
      this.#kv.delete('offer:' + nonce)
      this.#addLink(id)
      return details
    })
  }

  #addLink(id) {
    const links = [...this.#kv.list({prefix: 'link:'})].sort(([, a], [, b]) => a.createdAt - b.createdAt)
    for (const [key] of links.slice(0, Math.max(0, links.length - 9))) this.#kv.delete(key)
    this.#kv.put('link:' + id, {createdAt: Date.now()})
  }

  linkDetails(id) {
    const account = this.#account()
    return account && this.#validLink(id, Date.now()) ? this.#character(account) : null
  }

  #validLink(id, now) {
    const link = this.#kv.get('link:' + id)
    return Number.isFinite(link?.createdAt) && link.createdAt + browserTTL > now ? link : null
  }

  linkAuthorize(link, id, code, flow) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const now = Date.now()
      const record = this.#validLink(link, now)
      if (!this.#account() || !record) return 'invalid'
      if (this.#activeGrants(now) >= 16) return 'limit'
      this.#kv.put('link:' + link, {...record, lastUsed: now})
      this.#kv.put('grant:' + id, {...flow, code})
      return 'ok'
    })
  }

  unlink(id) {
    this.#kv.delete('link:' + id)
  }

  connectOwner(upload) {
    const account = this.#account()
    // The old upload bearer can recover a lost renewal response elsewhere. Connect requires the current one.
    return upload && account?.upload === upload
      ? {generation: this.#kv.get('connect-generation') ?? null} : null
  }

  #pruneConnect(now) {
    let next = Infinity
    for (const [key, pending] of this.#kv.list({prefix: 'connect-pending:'})) {
      if (pending.expires <= now) this.#kv.delete(key)
      else next = Math.min(next, pending.expires)
    }
    return next
  }

  prepareConnect(id, upload, generation, claim, selected) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const owner = this.connectOwner(upload)
      if (!owner || owner.generation !== generation) return 'denied'
      const now = Date.now()
      if (claim.expires <= now || reviewOnly(claim.flow.redirect)) return 'invalid'
      this.#pruneConnect(now)
      const key = 'connect-pending:' + id
      const existing = this.#kv.get(key)
      if (existing?.version > claim.version) return 'superseded'
      if (existing?.version === claim.version) {
        return existing.identity.name === selected.name && existing.identity.wowAccount === selected.wowAccount ? 'ok' : 'invalid'
      }
      if (claim.approved || this.#kv.get('grant:' + id)) return 'invalid'
      const snapshot = await this.#live().document('snapshot')
      if (!snapshot) return 'snapshot_required'
      const character = snapshot.characters.find(entry => typeof entry?.name === 'string' && entry.name.normalize('NFC') === selected.name)
      if (!character) return 'character_mismatch'
      const {client, redirect, challenge, origin, computer, nonce} = claim.flow
      const {level, job} = character
      const identity = {...selected, level: Number.isInteger(level) && level > 0 && level <= 255 ? level : null,
        job: typeof job === 'string' && /^[a-z ]{1,24}$/i.test(job)
          ? job.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase()) : null}
      this.#kv.put(key, {client, redirect, challenge, origin, ...(computer ? {computer, nonce} : {}), generation, version: claim.version, expires: claim.expires, identity})
      const alarm = await this.ctx.storage.getAlarm()
      if (alarm === null || claim.expires < alarm) await this.ctx.storage.setAlarm(claim.expires)
      return 'ok'
    })
  }

  #pendingConnect(id, generation, version) {
    const pending = this.#kv.get('connect-pending:' + id)
    return this.#account() && (this.#kv.get('connect-generation') ?? null) === generation &&
      pending?.generation === generation && pending.version === version && pending.expires > Date.now() ? pending : null
  }

  connectDetails(id, generation, version) {
    const pending = this.#pendingConnect(id, generation, version)
    return pending?.identity ?? null
  }

  finishConnect(id, generation, version, code, keyId) {
    const pending = this.#pendingConnect(id, generation, version)
    // An approval that adds this computer to another account never gives an app a grant here.
    if (!pending || pending.computer || !signingKeys(this.env).some(key => key.id === keyId)) return 'invalid'
    const key = 'grant:' + id
    const now = Date.now()
    const existing = this.#kv.get(key)
    // A lost response can be replayed through the same browser until exchange or expiry.
    if (pending.issued) return existing?.code === code && existing.codeUntil > now ? 'ok' : 'invalid'
    if (existing || reviewOnly(pending.redirect)) return 'invalid'
    if (this.#activeGrants(now) >= 16) return 'limit'
    const {client, redirect, challenge, origin} = pending
    const codeUntil = Math.min(pending.expires, now + codeTTL)
    this.ctx.storage.transactionSync(() => {
      this.#kv.put(key, {client, redirect, challenge, origin, code, codeUntil, connect: true})
      this.#kv.put('connect-pending:' + id, {...pending, issued: true, expires: codeUntil})
    })
    return 'ok'
  }

  // A second computer. The account the AI app is connected to keeps 'computer:<id>' for each account it may also read.
  // That other account keeps 'reader:<id>', written after its own player approved, and checks it on every read.
  #computers() { return [...this.#kv.list({prefix: 'computer:'})].map(([key]) => key.slice('computer:'.length)) }

  #reviewer() {
    const review = reviewAccess(this.env)
    return Boolean(review && this.ctx.id.equals(this.env.ACCOUNTS.idFromName(review.account)))
  }

  // A helper holds its socket only while the game runs. Without one, its last report has to be recent.
  #playing() {
    const socket = this.#openSocket()
    if (socket && !this.#silent(socket)) return true
    const live = this.#live().get(false)
    if (live?.heartbeat?.gameRunning !== true) return false
    return this.#recentContact() || Date.now() - Math.max(this.#usage().lastLive ?? 0, live.updatedAt * 1000) <= helperGoneAfter
  }

  // What decides which computer answers. activity is the last thing the game itself wrote: a game left open on a
  // character screen writes nothing, and a computer that is not asked sends nothing newer, so the choice stays put.
  #computerStatus(id) {
    const live = this.#live().get(false)
    const account = this.#kv.get('account'), usage = this.#usage(), now = Date.now()
    const owner = live?.currentCharacter
    return {live: this.#playing(), activity: Math.min(now, 1000 * (lastAddonRecord(live?.characters?.[owner], (now + clockTolerance) / 1000) ?? 0)),
      uploaded: Math.min(now, Math.max(account?.lastUpload ?? 0, usage.lastLive ?? 0, usage.lastSocketAt ?? 0, 1000 * (live?.updatedAt ?? 0))),
      label: observedCharacterName(live?.characters?.[owner]) ?? account?.label ?? null, knows: !id || id === owner || Boolean(this.#live().hasAlt(id))}
  }

  // The same rules as an AI app's grant: it ends with the account, a revocation, 90 unused days or a retired signing key.
  #readableBy(reader) {
    const key = 'reader:' + reader
    const entry = this.#kv.get(key)
    const now = Date.now(), keys = signingKeys(this.env)
    if (!entry || !this.#account() || this.#reviewer()) return false
    if (!(entry.usedAt + refreshTTL > now) || !keys.some(({id}) => id === entry.keyId)) {
      this.#kv.delete(key)
      return false
    }
    return true
  }

  // Only an answer counts as use. Being asked whether the game runs does not.
  #used(reader) {
    const key = 'reader:' + reader, entry = this.#kv.get(key), keyId = signingKeys(this.env)[0].id
    if (Date.now() - entry.usedAt > day || entry.keyId !== keyId) this.#kv.put(key, {...entry, usedAt: Date.now(), keyId})
  }

  computerStatus(reader, id) { return this.#readableBy(reader) ? this.#computerStatus(id) : null }

  // A scan or fight that overtook the newest capture is in the answer only after the next one.
  #pullsFor(name, args) { return (needsLivePull(name, args) || this.#live().awaitsProof()) && !this.#live().hasAlt(args.id) }

  async computerTool(reader, name, args, renderCard) {
    if (!this.#readableBy(reader)) return null
    let pull
    if (this.#pullsFor(name, args)) {
      if (!this.#openSocket()) this.#noteQuestion()
      pull = await this.#freshLive(name)
    }
    let result, error
    try {
      if (!this.#readableBy(reader)) return null
      result = await this.#callTool(name, args, true, {renderCard, reconnecting: pull?.reconnecting,
        unanswered: pull?.timedOut || pull?.unanswered, helperGone: pull?.helperGone})
    } catch (failure) { error = {name: failure?.name, message: String(failure?.message ?? '')} }
    if (!this.#readableBy(reader)) return null
    this.#used(reader)
    return {pull, result, error}
  }

  // A helper without a socket uploads more often after a question.
  #noteQuestion() { this.#kv.put('usage', {...this.#usage(), lastQuestion: Date.now(), reconnectPending: true}) }

  // The computer where the game runs answers, else the one with the newest upload. A character ID that only some of them
  // know limits the choice to those.
  // Whoever finds an offered link could add their own computer and keep it busy. So a game that runs here is read first,
  // and gives way only to a computer that was active clearly later.
  async #chooseComputer(computers, name, id) {
    const self = this.ctx.id.name
    const others = await Promise.all(computers.map(async computer => {
      const status = await within(accountStub(this.env, computer).computerStatus(self, id), computerWait)
      if (status === null) this.#dropComputer(computer)
      return status && {computer, ...status}
    }))
    const linked = others.filter(Boolean), names = new Map(linked.map(row => [row.computer, computerName(row.label)]))
    let own = this.#computerStatus(id)
    const ahead = () => linked.some(row => row.live && row.knows && row.activity > own.activity + computerLead)
    if (own.live && own.knows && ahead() && this.#openSocket()) {
      await this.#freshLive(name)
      own = this.#computerStatus(id)
    }
    if (own.live && own.knows && !ahead()) return {playing: true, names}
    const all = [own, ...linked]
    const playing = all.some(row => row.live)
    const known = all.filter(row => row.knows)
    const choices = known.length ? known : all
    const live = choices.filter(row => row.live)
    const newest = (rows, key) => rows.reduce((best, row) => row[key] > best[key] ? row : best)
    return {playing, names, computer: (live.length ? newest(live, 'activity') : newest(choices, 'uploaded')).computer}
  }

  #dropComputer(computer) {
    const key = 'computer:' + computer
    if (!(Date.now() - this.#kv.get(key)?.createdAt < computerSettle)) this.#kv.delete(key)
  }

  // What an answer says about linked computers. names holds those that could be asked just now.
  async #computerNotices(name, origin, grantKey, lang, names, computer) {
    const zh = lang === 'zh', self = this.ctx.id.name
    const asked = name === 'whoami' || name === 'live_status'
    const link = ids => sealComputer(this.env, origin, 'remove', ids).then(ticket => `${origin}/computer/remove?t=${ticket}`)
    const added = [], listed = []
    for (const id of this.#computers()) {
      const key = 'computer:' + id, entry = this.#kv.get(key), told = entry.told?.[grantKey] ?? 0
      const fresh = told < computerNotices && names?.has(id)
      if (fresh) {
        const grants = Object.entries(entry.told ?? {}).filter(([grant]) => this.#kv.get(grant))
        this.#kv.put(key, {...entry, told: {...Object.fromEntries(grants), [grantKey]: told + 1}})
      }
      if (fresh || asked) (fresh ? added : listed).push([id, entry.nonce])
    }
    const readers = asked ? [...this.#kv.list({prefix: 'reader:'})].map(([key, {nonce, createdAt}]) => [key.slice('reader:'.length), nonce, createdAt]) : []
    const texts = (rows, text) => Promise.all(rows.map(async row => text(row, await link(row[2] ? [row[0], self, row[1]] : [self, ...row]))))
    const fields = {
      computerAdded: await texts(added, ([id], url) => computerAddedNotice(names.get(id), url, zh)),
      linkedComputers: await texts(listed, ([id], url) => linkedComputerNotice(names?.get(id), url, zh)),
      readByOtherComputer: await texts(readers, ([, , at], url) => readerNotice(new Date(at).toISOString().slice(0, 10), url, zh)),
    }
    return {...(computer ? {answeredFrom: answeredFromNotice(names.get(computer), zh)} : {}),
      ...Object.fromEntries(Object.entries(fields).filter(([, rows]) => rows.length))}
  }

  async #computerLabels(computers) {
    const rows = await Promise.all(computers.map(id => within(accountStub(this.env, id).computerStatus(this.ctx.id.name), computerWait)))
    return rows.map(row => row?.label)
  }

  // One link at a time. Only a question about the connection itself brings one again before the next day: the same
  // link while it has time left, since an AI may have left it out of the earlier answer, else a new one in its place.
  async #offerComputer(name, origin, grant, lang) {
    const computers = this.#computers().length
    const asked = name === 'whoami' || name === 'live_status'
    if (this.env.CONNECT_LOCAL !== '1' || grant?.review || this.#reviewer() || this.#playing() || !this.#account()?.saved ||
      computers >= computerLimit || (computers && !asked) || await this.#cnPaused()) return
    const now = Date.now()
    let open
    for (const [key, offer] of this.#kv.list({prefix: 'computer-offer:'})) {
      if (offer.expires <= now + (asked ? computerLinkLeft : 0)) this.#kv.delete(key)
      else open = {nonce: key.slice('computer-offer:'.length), expires: offer.expires}
    }
    const shown = this.#kv.get('computer-shown') ?? {at: 0, count: 0}
    const notice = async (nonce, minutes) => otherComputerNotice(`${origin}/computer?t=${await sealComputer(this.env, origin, 'add', [this.ctx.id.name, nonce])}`,
      minutes, lang === 'zh', asked)
    if (open && asked) return notice(open.nonce, Math.floor((open.expires - now) / 60_000))
    if (open || (!asked && now - shown.at < (shown.count < computerOffers ? day : 30 * day))) return
    const nonce = random(16)
    this.#kv.put('computer-offer:' + nonce, {expires: now + computerLinkTTL})
    this.#kv.put('computer-shown', {at: now, count: shown.count + (asked ? 0 : 1)})
    return notice(nonce, computerLinkTTL / 60_000)
  }

  computerOffer(nonce) {
    return Boolean(this.#account() && !this.#reviewer() && this.#kv.get('computer-offer:' + nonce)?.expires > Date.now())
  }

  redeemComputer(nonce, computer) {
    if (computer === this.ctx.id.name) return 'self'
    if (!this.#account() || this.#reviewer()) return 'expired'
    const existing = this.#kv.get('computer:' + computer)
    // The same confirmation, sent again after a lost response.
    if (existing?.nonce === nonce) return 'linked'
    if (!this.computerOffer(nonce)) return 'expired'
    if (!existing && this.#computers().length >= computerLimit) return 'limit'
    this.ctx.storage.transactionSync(() => {
      this.#kv.delete('computer-offer:' + nonce)
      this.#kv.delete('computer-shown')
      this.#kv.put('computer:' + computer, {nonce, createdAt: Date.now(), ...(existing ? {previous: {...existing, previous: undefined}} : {})})
    })
    return 'linked'
  }

  // The other side did not write its part. A link that worked before this one stays.
  undoComputer(computer, nonce) {
    const key = 'computer:' + computer, entry = this.#kv.get(key)
    if (entry?.nonce !== nonce) return
    if (entry.previous) this.#kv.put(key, entry.previous)
    else this.#kv.delete(key)
  }

  hasComputer(computer, nonce) { return this.#kv.get('computer:' + computer)?.nonce === nonce }

  // The name the remove page shows, or null when this account has no such link.
  readerDetails(reader, nonce) {
    return this.#kv.get('reader:' + reader)?.nonce === nonce ? {name: computerName(this.#computerStatus().label)} : null
  }

  forgetComputer(computer) { this.#kv.delete('computer:' + computer) }

  forgetReader(reader) { this.#kv.delete('reader:' + reader) }

  // The reader is the account named in the request this player approved, never one the caller supplies.
  allowComputer(id, generation, version, keyId) {
    const pending = this.#pendingConnect(id, generation, version)
    const reader = pending?.computer
    if (!reader || reader === this.ctx.id.name || this.#reviewer() || !signingKeys(this.env).some(key => key.id === keyId)) return false
    const now = Date.now()
    if (pending.issued) return this.#kv.get('reader:' + reader) !== undefined
    const account = this.#account()
    const older = [...this.#kv.list({prefix: 'reader:'})].filter(([key]) => key !== 'reader:' + reader)
      .sort(([, a], [, b]) => b.usedAt - a.usedAt).slice(computerLimit - 1)
    this.ctx.storage.transactionSync(() => {
      for (const [key] of older) this.#kv.delete(key)
      this.#kv.put('reader:' + reader, {nonce: pending.nonce, createdAt: now, usedAt: now, keyId: signingKeys(this.env)[0].id})
      this.#kv.put('connect-pending:' + id, {...pending, issued: true})
      // Like an app's first token, this shows the account is in use and ends the seven-day cleanup.
      if (account.pairedAt == null) this.#kv.put('account', {...account, pairedAt: now})
    })
    return true
  }

  // Each connection uses up one of the code's uses. The last one clears the code.
  // A successful code connection also links the browser it came from, when given a link id.
  authorize(pair, id, code, flow, link) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const pending = this.#kv.get('pair')
      const now = Date.now()
      if (!this.#account() || pending?.hash !== pair || pending.expires <= now) return 'invalid'
      if (this.#activeGrants(now) >= 16) return 'limit'
      const uses = (pending.uses ?? 1) - 1
      if (uses > 0) this.#kv.put('pair', {...pending, uses})
      else {
        await registry(this.env).clearPair(this.ctx.id.name)
        this.#kv.delete('pair')
      }
      this.#kv.put('grant:' + id, {...flow, code})
      if (link) this.#addLink(link)
      return 'ok'
    })
  }

  // Reviewer access never consumes a code. At the connection limit the grant that lapses first makes room,
  // so the shared reviewer code keeps working for later reviews.
  reviewDetails() {
    const account = this.#account()
    return account ? {...this.#character(account), expires: Date.now() + pairTTL} : null
  }

  reviewAuthorize(id, code, flow) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const now = Date.now()
      if (!this.#account()) return 'invalid'
      if (this.#activeGrants(now) >= 16) {
        const [oldest] = [...this.#kv.list({prefix: 'grant:'})]
          .sort(([, a], [, b]) => (a.refreshUntil ?? a.codeUntil) - (b.refreshUntil ?? b.codeUntil))[0]
        this.#kv.delete(oldest)
      }
      this.#kv.put('grant:' + id, {...flow, code, review: true})
      return 'ok'
    })
  }

  #activeGrants(now) {
    let active = 0
    for (const [key, grant] of this.#kv.list({prefix: 'grant:'})) {
      if ((grant.refreshUntil ?? grant.codeUntil) <= now) this.#kv.delete(key)
      else active++
    }
    return active
  }

  exchange(id, proof, next) {
    const account = this.#account()
    if (!account) return null
    const key = 'grant:' + id
    const grant = this.#kv.get(key)
    const now = Date.now()
    if (grant?.client !== proof.client || !issuedBy(grant, proof.origin)) return null
    if (reviewOnly(grant.redirect) && !grant.review) return null
    if (proof.kind === 'c') {
      if (grant.redirect !== proof.redirect || grant.challenge !== proof.challenge) return null
      if (grant.usedCode === proof.hash) {
        this.#kv.delete(key)
        return null
      }
      if (grant.code !== proof.hash || grant.codeUntil <= now) return null
      if (grant.connect) this.#kv.delete('connect-pending:' + id)
      if (account.pairedAt == null) {
        this.#kv.put('account', {...account, pairedAt: now})
        if (!grant.review) {
          this.#kv.put('counted', -1) // never counted yet
          this.#countReturns(utcDay(now), [['connected', 0]])
        }
      }
    } else {
      if (!(grant.refreshUntil > now)) return null
      if (grant.refresh !== proof.hash) {
        if (grant.previousRefresh === proof.hash && grant.previousUntil > now) {
          const variant = [next, ...(next.previous ?? [])].find(candidate =>
            grant.access === candidate.access && grant.refresh === candidate.refresh)
          if (variant) return {expires: grant.accessUntil, version: variant.version}
          return null
        }
        this.#kv.delete(key)
        return null
      }
    }
    const accessUntil = now + accessLifetime(grant.redirect)
    this.#kv.put(key, {client: grant.client, redirect: grant.redirect, challenge: grant.challenge, origin: grant.origin ?? proof.origin,
      ...(grant.review ? {review: true} : {}),
      usedCode: grant.usedCode ?? grant.code, access: next.access, refresh: next.refresh,
      ...(proof.kind === 'r' ? {previousRefresh: grant.refresh, previousUntil: Math.min(now + refreshRetryTTL, grant.refreshUntil)} : {}),
      accessUntil, refreshUntil: now + refreshTTL})
    return {expires: accessUntil, version: next.version}
  }

  revoke(id, proof) {
    const key = 'grant:' + id
    const grant = this.#kv.get(key)
    if (grant?.client === proof.client && issuedBy(grant, proof.origin) && grant[proof.kind === 'a' ? 'access' : 'refresh'] === proof.hash) this.#kv.delete(key)
  }

  #forgetContact() {
    this.#kv.delete('socketContact')
    this.#reconnect?.finish()
  }

  #disconnect(replacing = false) {
    if (!replacing) this.#forgetContact()
    this.#pull?.finish('no_socket')
    this.#latePulls.clear()
    for (const socket of this.ctx.getWebSockets()) socket.close(1000, 'Session ended')
  }

  // Emergency switch, off by default. A document that names its region decides, otherwise the stored character does.
  // An unknown region is never paused.
  async #cnPaused(doc) {
    if (this.env.CN_SYNC_PAUSED !== '1') return false
    return (knownRegion(...regionsIn(doc)) ?? await this.#live().activeRegion()) === 'CN'
  }

  // A new account whose first upload was refused has no stored region to tell its questions why nothing arrives.
  #refuseCn() {
    if (!this.#kv.get('cn-refused')) this.#kv.put('cn-refused', true)
    return cnSyncPaused()
  }

  #connect(req, hash) {
    const account = this.#account()
    if (!this.#owns(account, hash) || account.armory) return uploadDenied()
    if (this.env.CLOUD_UPLOADS_PAUSED === '1') return uploadPaused()
    const foreground = this.#reconnect || (this.#pull && !this.#pull.background)
    this.#disconnect(true)
    // Keep timeout deduplication on the same socket, but let a retry join the replacement.
    for (const entry of this.#recentReads.values()) if (entry.unanswered) entry.disconnected = true
    const {0: client, 1: server} = new WebSocketPair()
    const session = random(12)
    const renewal = this.#renew(req, account, hash)
    server.serializeAttachment({session, hash: account.upload, keyId: renewal['X-ForeverLink-Upload-Token'] ? signingKeys(this.env)[0].id : req.headers.get('X-Cloud-Key-ID')})
    this.ctx.acceptWebSocket(server)
    this.#kv.put('socketContact', {session, at: Date.now()})
    // Foreground reads own the remaining deadline and must not race a new background pull.
    this.#reconnect?.finish(server)
    if (!foreground) this.ctx.waitUntil(this.#resumePull(server))
    return new Response(null, {status: 101, webSocket: client, headers: renewal})
  }

  async #resumePull(socket) {
    // A replacement can arrive while the old socket's question is still unwinding.
    if (this.#pull) await this.#pull.done
    if (socket.readyState !== WebSocket.OPEN || this.#pull) return
    const usage = this.#usage()
    // Earlier Workers only tracked HTTP cadence. Keep that demand across an upgrade.
    const pending = usage.reconnectPending ?? (usage.lastQuestion > (usage.lastLive ?? 0))
    if (!pending || Date.now() - usage.lastQuestion > recentQuestion) return
    // Claim once, even on timeout. Fallback polling still uses the original question time.
    usage.reconnectPending = false
    this.#kv.put('usage', usage)
    if (this.#live().captureAge() > liveFresh) await this.#requestPull(socket, false, true)
  }

  livePullDeadline(finish, budget) {
    const timer = setTimeout(() => finish('timeout'), budget)
    return () => clearTimeout(timer)
  }

  liveReconnectDeadline(finish, budget) {
    const timer = setTimeout(finish, budget)
    return () => clearTimeout(timer)
  }

  #openSocket() {
    return this.ctx.getWebSockets().find(ws => ws.readyState === WebSocket.OPEN)
  }

  #recentContact() {
    const contact = this.#kv.get('socketContact')
    if (!contact) return false
    const at = Math.max(contact.at, this.#usage().lastSocketAt ?? 0)
    return at > Date.now() - recentContact && !recentGameClose(this.#live().get(false), Date.now() / 1000)
  }

  // For the first hours only a helper that has used a socket can be missed: older ones upload on a timer and never
  // leave a contact.
  #helperGone(socket) {
    const contact = this.#kv.get('socketContact')
    const live = this.#live().get(false)
    if (!live?.heartbeat || live.heartbeat.gameRunning === false) return false
    // A quota refusal pauses the helper until the date it was given.
    const usage = this.#usage()
    if (usage.uploadFailure?.retryAt * 1000 > Date.now()) return false
    const heard = Math.max(usage.lastSocketAt ?? 0, usage.lastLive ?? 0, live.updatedAt * 1000)
    // A refused capture came from a helper that runs, and has no time of its own. Its reason is in the answer.
    if (!socket && !usage.uploadFailure?.path && Date.now() - Math.max(heard, contact?.at ?? 0) > helperLost) return true
    if (!contact || live.heartbeat.gameRunning !== true) return false
    // A deploy ends the connection without a close event, so its absence counts from the first question that meets it.
    if (!socket && !contact.missing) {
      this.#kv.put('socketContact', {...contact, missing: Date.now()})
      return false
    }
    const seen = socket ? this.lastPing(socket) : contact.missing
    return Date.now() - Math.max(seen, heard) > helperGoneAfter
  }

  #waitForSocket(deadline) {
    if (!this.#reconnect) {
      const {promise, resolve} = Promise.withResolvers()
      const finish = socket => {
        cancel()
        this.#reconnect = undefined
        resolve(socket)
      }
      const cancel = this.liveReconnectDeadline(finish, Math.min(reconnectWait, deadline - Date.now()))
      this.#reconnect = {promise, finish, deadline}
    }
    return this.#reconnect.promise
  }

  // The runtime answers helper pings without waking this object and keeps the time of the last one.
  lastPing(socket) { return this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() }

  // No recorded ping proves nothing, so that socket is still asked.
  #silent(socket) {
    const pinged = this.lastPing(socket)
    return pinged !== undefined && Date.now() - Math.max(pinged, this.#usage().lastSocketAt ?? 0) > socketSilence
  }

  // Answer from the dated capture now, and let the next connection refresh it.
  #unasked(outcome) {
    const usage = this.#usage()
    if (!usage.reconnectPending) this.#kv.put('usage', {...usage, lastQuestion: Date.now(), reconnectPending: true})
    return {outcome, unanswered: true}
  }

  // However recent, a capture from before a held scan cannot answer for it.
  #captureAge() {
    const age = this.#live().captureAge()
    return this.#live().awaitsProof() ? Math.max(age, liveFresh + 1) : age
  }

  // A /reload or logout before the next question would leave a held scan or fight without an owner for good. Fights
  // arrive in a row, so for them the idle interval is enough.
  #proveHeld(market) {
    const socket = this.#openSocket()
    if (!socket || this.#pull || !(market || this.#live().captureAge() > idleLiveInterval * 1000)) return
    this.ctx.waitUntil(this.#requestPull(socket, false, true))
  }

  async #freshLive(name) {
    if (this.env.CLOUD_UPLOADS_PAUSED === '1' || this.env.CLOUD_LIVE_MODE === 'polling' || await this.#cnPaused()) return {outcome: 'no_socket'}
    let socket = this.#openSocket()
    const age = this.#captureAge()
    if (!socket && !this.#recentContact()) return {outcome: 'no_socket', helperGone: this.#helperGone()}
    if (age <= liveFresh) return {outcome: socket ? 'fresh' : 'no_socket'}
    // A burst of different recipe queries otherwise waits 2.5 s on the same
    // unresponsive socket each time. Reuse the dated capture for one retry window.
    const held = Number.isFinite(age) && socket && !this.#pull
    if (held && this.#silent(socket)) return {...this.#unasked('silent'), helperGone: this.#helperGone(socket)}
    if (held && this.#pullBackoff?.socket === socket && this.#pullBackoff.until > Date.now()) return this.#unasked('backoff')
    const started = performance.now()
    const slow = socket?.deserializeAttachment()?.slow
    // A background pull may be nearly out of time. The question that joins it gets a full wait of its own.
    const deadline = (this.#pull?.background ? undefined : this.#pull?.deadline) ?? this.#reconnect?.deadline ??
      Date.now() + (slow ? slow + slowMargin : pullBudget)
    let status = 'no_socket'
    let interrupted = !socket
    // Never hold the admission gate while waiting. A read interrupted mid-pull can transfer once
    // to the replacement socket. All participants share the original deadline.
    for (let attempt = 0; attempt < 2 && Date.now() < deadline; attempt++) {
      if (!socket && this.#recentContact()) socket = await this.#waitForSocket(deadline)
      if (this.#captureAge() <= liveFresh) return {outcome: 'fresh', waitMs: performance.now() - started}
      if (!socket || Date.now() >= deadline) break
      status = await this.#requestPull(socket, name === 'my_combat' || name === 'raid_combat', false, deadline)
      if (status !== 'no_socket') break
      interrupted = true
      const replacement = this.#openSocket()
      if (replacement === socket) break
      socket = replacement
    }
    if (status === 'timeout') this.#pullBackoff = {socket, until: Date.now() + readRetryWindow}
    const waitMs = performance.now() - started
    // A reply the account refused (an outdated capture, another character, a quota) is not a timeout.
    const outcome = status === true ? (waitMs > livePullTarget ? 'late' : 'fresh')
      : status === 'no_socket' ? status : String(status).startsWith('rejected:') ? status : 'timeout'
    // A new authenticated session may still be preparing its first capture. An old close
    // cannot establish that the game is closed now, even if the handshake already succeeded.
    const syncing = status === 'timeout' && (interrupted || this.#live().get(false)?.heartbeat?.gameRunning === false)
    return {outcome, waitMs, helper: companionReleaseVersion(this.#live().get(false)?.heartbeat?.companionVersion), timedOut: status === 'timeout',
      saved: Boolean(this.#account()?.saved || this.#live().get(false)),
      reconnecting: (status === 'no_socket' || syncing) && this.#recentContact()}
  }

  async #requestPull(socket, combat, background = false, deadline = Date.now() + pullBudget) {
    if (!this.#pull) {
      const id = random(12)
      let finish
      const done = new Promise(resolve => { finish = resolve })
      let cancelDeadline
      const wait = until => {
        cancelDeadline?.()
        this.#pull.deadline = until
        cancelDeadline = this.livePullDeadline(finish, Math.max(0, until - Date.now()))
      }
      this.#pull = {id, socket, done, finish, combat, background, wait, sent: Date.now()}
      wait(deadline)
      try { socket.send(JSON.stringify({type: 'pull', id})) } catch { finish('no_socket') }
      let status
      try {
        status = await done
        if (status !== true && !this.#pull.background && this.#account()) {
          const usage = this.#usage()
          usage.lastQuestion = Date.now()
          usage.reconnectPending = true
          this.#kv.put('usage', usage)
        }
        return status
      } finally {
        cancelDeadline()
        const {id: last, socket: asked, sent} = this.#pull
        this.#pull = undefined
        if (status === 'timeout' && asked.readyState === WebSocket.OPEN) {
          this.#latePulls.set(last, {socket: asked, sent})
          for (const key of this.#latePulls.keys()) if (this.#latePulls.size > 4) this.#latePulls.delete(key)
        }
      }
    }
    if (!background && this.#pull.background) {
      this.#pull.background = false
      this.#pull.wait(deadline)
    }
    if (combat) this.#pull.combat = true
    return this.#pull.done
  }

  async webSocketMessage(socket, message) {
    const current = this.#pull
    const expected = current?.socket === socket || [...this.#latePulls.values()].some(asked => asked.socket === socket)
    if (!expected || socket.readyState !== WebSocket.OPEN ||
        typeof message !== 'string' || message.length > socketLiveLimit) return
    const size = encoder.encode(message).byteLength
    if (size > socketLiveLimit) return
    let data
    try { data = JSON.parse(message) } catch { return }
    if (data?.type !== 'live' || !/^[\w-]{16}$/.test(data?.id ?? '')) return
    // The answer to an expired pull is stored like any other capture, but no question waits for it.
    const overdue = this.#latePulls.get(data.id)
    const late = !(current?.socket === socket && current.id === data.id) && overdue?.socket === socket
    if (!late && (current?.socket !== socket || current.id !== data.id)) return
    if (late) this.#latePulls.delete(data.id)
    // Kept on the socket, because this object's memory is gone after a few idle seconds.
    const took = Date.now() - (late ? overdue : current).sent, known = socket.deserializeAttachment()
    const slow = took > pullBudget && took <= slowReply ? took : undefined
    if (slow || known?.slow) socket.serializeAttachment({...known, slow})
    const pending = late ? {id: data.id, followed: true, finish() {}} : current
    const {hash, keyId} = socket.deserializeAttachment() ?? {}
    if (!signingKeys(this.env).some(key => key.id === keyId)) { socket.close(1008, 'Credential expired'); return }
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      // Like HTTP uploads, accept the credential this socket opened with after another request renewed it.
      if (!this.#owns(account, hash) || socket.readyState !== WebSocket.OPEN) return uploadDenied()
      if (this.env.CLOUD_ENABLED !== '1' || this.env.CLOUD_UPLOADS_PAUSED === '1') return uploadPaused()
      if (await this.#cnPaused(data.doc)) return this.#refuseCn()
      // This authenticated response proves contact even if the capture is stale.
      // Record it with the upload charge instead of writing another row per pull.
      const limited = await this.#admit('upload', size, {...this.#usage(), lastSocketAt: Date.now()})
      if (limited) return limited
      const response = await this.#upload('/live', data.doc, account, {pull: pending})
      if (response.status === 204) this.#measureUpload('socket', size)
      return response
    })
    const ok = result.status === 204
    const retry = Number(result.headers.get('Retry-After')) || undefined
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({type: 'ack', id: data.id, ok, status: result.status, retry,
      checkpoint: result.headers.get('X-ForeverLink-Live-Checkpoint') === '1',
      excluded: Number(result.headers.get('X-ForeverLink-History-Excluded')) || 0}))
    // Older helpers pin an outbox batch until the ACK. The next ordered frame wakes the
    // capture loop after that ACK. Share the original deadline and allow just one follow-up.
    if (ok && pending === this.#pull && pending.gap && pending.gap !== this.#lastCombatCheck &&
        !pending.followed && socket.readyState === WebSocket.OPEN) {
      pending.followed = true
      pending.id = random(12)
      try {
        socket.send(JSON.stringify({type: 'pull', id: pending.id}))
        this.#lastCombatCheck = pending.gap
      } catch { pending.finish(true) }
    } else if (pending.id === data.id) {
      pending.finish(ok || 'rejected:' + (result.status === 429 ? 'quota' : pending.refused ?? 'other'))
    }
    if (retry) socket.close(1000, 'Session ended')
  }

  webSocketClose(socket) {
    // Only the current session may record a drop. A replaced or revoked socket can close late.
    const session = socket.deserializeAttachment()?.session
    if (session && this.#kv.get('socketContact')?.session === session) {
      this.#kv.put('socketContact', {session, at: Date.now(), missing: Date.now()})
    }
    if (this.#pull?.socket === socket) this.#pull.finish('no_socket')
    for (const [id, asked] of this.#latePulls) if (asked.socket === socket) this.#latePulls.delete(id)
    if (socket.readyState !== WebSocket.CLOSED) socket.close(1000, 'Session ended')
  }

  webSocketError(socket) { this.webSocketClose(socket) }

  #usage() {
    const today = Math.floor(Date.now() / day)
    const saved = this.#kv.get('usage')
    // Midnight resets daily allowances and leases. The burst bucket refills only with elapsed time.
    return saved?.day === today ? saved : {day: today, read: 0, upload: 0, bytes: 0, uploadRate: saved?.uploadRate,
      lastQuestion: saved?.lastQuestion, lastLive: saved?.lastLive, lastSocketAt: saved?.lastSocketAt,
      reconnectPending: saved?.reconnectPending, helperKind: saved?.helperKind}
  }

  #measureUpload(kind, bytes = 0) {
    if (!this.env.USAGE || (kind === 'limited' && !allowQuotaSample(this.#quotaSamples, 'upload:' + utcDay()))) return
    const day = utcDay()
    background(job => this.ctx.waitUntil(job), () => recordUpload(this.env, this.ctx.id.toString(), kind, bytes, day))
  }

  #countReturns(connected, rows) {
    if (this.env.USAGE) background(job => this.ctx.waitUntil(job), () => recordReturns(this.env, connected, rows))
  }

  // One count per account and day. The account keeps the last day it was counted; the totals keep no account.
  #noteReturn(account, grant) {
    if (!this.env.USAGE || account.pairedAt == null || grant?.review) return
    const counted = this.#kv.get('counted')
    if (counted == null) return // connected before counting began, so it is not in the total to divide by
    const connected = utcDay(account.pairedAt), today = utcDay()
    const rows = returnsToCount(connected, today, counted)
    if (!rows) return
    this.#kv.put('counted', today)
    this.#countReturns(connected, rows)
  }

  // The helper repeats the counts with every capture. Only a change is worth a write.
  #noteHints(rows) {
    if (!rows || !this.env.USAGE) return
    background(job => this.ctx.waitUntil(job), async () => {
      // The account keeps a digest, never the counts themselves.
      const seen = await digest(JSON.stringify(rows))
      if (this.#kv.get('hintUse') === seen) return
      this.#kv.put('hintUse', seen)
      await recordHints(this.env, this.ctx.id.toString(), rows)
    })
  }

  #noteUploadFailure(status, error, retryAt, path, reason) {
    // Do not advance lastLive for a quota refusal or serve a cached healthy status after a failure.
    const usage = this.#usage()
    const prior = usage.uploadFailure
    if (prior?.error === error && prior.path === path && prior.reason === reason) return
    usage.uploadFailure = {status, error, ...(retryAt ? {retryAt} : {}), ...(path ? {path, reason} : {}),
      since: prior && prior.path === path && prior.since || Date.now()}
    this.#kv.put('usage', usage)
    this.#recentReads = new Map()
  }

  async #admit(lane, bytes, usage = this.#usage(), question = false) {
    const reset = Math.max(1, Math.ceil(((usage.day + 1) * day - Date.now()) / 1000))
    const plan = this.#plan()
    const allowance = planAllowance[plan]
    const limit = allowance[lane](this.env)
    const remaining = limit - (usage[lane] ?? 0)
    const mcpLane = lane === 'read' || lane === 'protocol'
    const quota = (error, message) => {
      if (lane === 'upload') {
        this.#measureUpload('limited')
        this.#noteUploadFailure(429, error, (usage.day + 1) * day / 1000)
      }
      return rateLimited(error, message, reset, {'X-Cloud-Quota-Lane': lane})
    }
    if (remaining < 1) {
      const message = mcpLane ? mcpQuotaMessage(lane, reset)
        : 'Daily request quota reached. It resets at midnight UTC.'
      return quota('daily_request_quota', message)
    }
    if (lane === 'upload' && usage.bytes + bytes > allowance.bytes(this.env)) {
      return quota('daily_upload_bytes', 'Daily upload byte quota reached. It resets at midnight UTC.')
    }
    if (lane === 'upload') {
      const retry = spendUpload(usage, bytes, Date.now())
      if (retry) {
        this.#measureUpload('limited')
        return rateLimited('upload_rate', 'Upload burst limit reached. Retry after the indicated delay.', retry,
          {'X-Cloud-Quota-Lane': lane})
      }
    }
    const leases = usage.leases ??= {}
    const lease = leases[lane] ??= {requests: 0, bytes: 0}
    if (plan === 'free' && (lease.requests < 1 || lease.bytes < bytes)) {
      const wanted = lease.requests ? 0 : Math.min(batchSize[lane], remaining)
      const needed = Math.max(0, bytes - lease.bytes)
      const target = needed ? Math.max(needed, 512 << 10) : 0
      const budget = await registry(this.env).reserveData(lane, wanted, needed, target)
      if (budget.error) {
        if (lane === 'upload') this.#measureUpload('limited')
        const message = mcpLane ? mcpQuotaMessage(lane, budget.retry, true)
          : 'ForeverLink Cloud reached its daily capacity. Try again after midnight UTC.'
        return fail(503, budget.error, message, {'Retry-After': String(budget.retry), 'X-Cloud-Quota-Lane': lane})
      }
      if (usage.day !== budget.day) return this.#admit(lane, bytes, this.#usage(), question)
      lease.requests += budget.requests
      lease.bytes += budget.bytes
    }
    if (plan === 'free') {
      lease.requests--
      lease.bytes -= bytes
    }
    usage[lane] = (usage[lane] ?? 0) + 1
    if (lane === 'upload') {
      usage.bytes += bytes
      if (!usage.uploadFailure?.path) delete usage.uploadFailure
    }
    if (question) {
      usage.lastQuestion = Date.now()
      usage.reconnectPending = true
    }
    this.#kv.put('usage', usage)
  }

  #adapter(beforeTool, companionAccount) {
    return {LIVE: {idFromName: () => '', get: () => ({
      callTool: async (name, args, {renderCard}) => {
        const {answer, notices, ...state} = await beforeTool(name, args, renderCard)
        return answer ?? withNotices(await this.#callTool(name, args, companionAccount, {renderCard, ...state}), notices)
      },
    })}}
  }

  async #callTool(name, args, companionAccount, state) {
    const syncPaused = this.env.CN_SYNC_PAUSED === '1' &&
      (await this.#live().activeRegion() ?? (this.#kv.get('cn-refused') ? 'CN' : null)) === 'CN'
    const {since: _, ...failure} = this.#usage().uploadFailure ?? {}
    const cloudUpload = (name === 'live_status' || name === 'whoami') && failure.error ? failure : undefined
    return this.#live().callTool(name, args, {waitForFirstSave: companionAccount, armoryOnly: !companionAccount,
      cloudUpload, syncPaused, ...state})
  }

  async #upload(path, input, account, {final = false, pull, checkpoint = false, http} = {}) {
    const upload = normalizeUpload(path, input, {hosted: true})
    const combatOnly = path === '/live/combat'
    if (!upload || (upload.kind === 'snapshot' && playerGuid.test(upload.doc.characters[0].id)) ||
        (upload.doc.characters && !upload.kind && Object.keys(upload.doc.characters).some(id => playerGuid.test(id))) ||
        (combatOnly && (!upload.doc.currentCharacter || upload.doc.currentCharacter !== upload.doc.combat?.id ||
        !upload.doc.combat.encounters?.length))) {
      this.#noteUploadFailure(400, 'invalid_upload')
      return fail(400, 'invalid_upload', 'Check the upload document and the ForeverLink companion version.')
    }
    const {kind, market, doc} = upload
    clean(doc)
    let hintUse
    if (!kind) for (const row of Object.values(doc.characters ?? {})) {
      hintUse ??= row.hintUse
      delete row.hintUse
    }
    const state = this.#live()
    if (pull && !pull.followed) pull.gap = combatGap(doc, pull.combat, state)
    const saved = kind ? await state.putDocument(kind, doc, account.lastUpload)
      : await state.put(doc, market, {checkpoint, combatOnly, receivedAt: account.lastUpload})
    if (saved === false || saved?.rejected) {
      // Released helpers recognize this code and retain their pending history.
      const reason = saved?.rejected ?? 'conflicting_generation'
      this.#noteUploadFailure(409, 'outdated_upload', undefined, path, reason)
      if (pull) pull.refused = saved?.why ? reason + '/' + saved.why : reason
      // A socket reply answers one question and a final capture is sent once. Only polling repeats.
      if (path === '/live' && !pull && !final) {
        const usage = this.#usage()
        const wait = refusalDelay(usage, doc.heartbeat, reason, Date.now())
        this.#kv.put('usage', usage)
        if (wait) {
          return rateLimited('live_interval', 'Cloud kept the existing record (' + reason + '). Retry after the indicated delay.',
            wait, {'X-Cloud-Quota-Lane': 'upload'})
        }
      }
      return fail(409, 'outdated_upload', 'Cloud kept the existing record (' + reason + '). Check character status.')
    }
    this.#noteHints(hintUse)
    const usage = this.#usage()
    // A save from the moment of a login cannot tell namesakes apart. Live data that proves the login answers that refusal.
    // An accepted capture also settles who is playing, and carries every fight that was refused for it.
    const recovered = usage.uploadFailure?.path === path ||
      (path === '/live' && usage.uploadFailure?.path?.startsWith('/live/') && usage.uploadFailure.reason === 'different_character') ||
      (saved?.proven && usage.uploadFailure?.path === '/snapshot' &&
      usage.uploadFailure.error === 'outdated_upload' && ['identity_conflict', 'different_character'].includes(usage.uploadFailure.reason))
    if (recovered) delete usage.uploadFailure
    if (saved?.held) this.#proveHeld(market)
    const resumed = path === '/live' && usage.liveRefusal
    if (resumed) delete usage.liveRefusal
    this.#recentReads = new Map()
    if (kind === 'snapshot' || path === '/live') this.#pullBackoff = undefined
    const label = kind === 'snapshot' ? characterLabel(doc) : undefined
    if (final || !account.lastUpload || Date.now() - account.lastUpload >= uploadFreshnessInterval ||
        (label !== undefined && (!account.saved || account.label !== label))) {
      account.lastUpload = Date.now()
      if (label !== undefined) {
        account.saved = true
        account.label = label
      }
      this.#kv.put('account', account)
    }
    const headers = saved?.history ? {'X-ForeverLink-History-Excluded': String(saved.history.excluded)} : {}
    // A delta is acknowledged normally. Only a full checkpoint may postpone the helper's
    // first fallback upload after a socket drop.
    if (saved?.checkpoint) headers['X-ForeverLink-Live-Checkpoint'] = '1'
    if (kind) {
      if (recovered) this.#kv.put('usage', usage)
      return empty(204, {...acceptGzip, ...headers})
    }
    // Socket replies identify the helper but only successful HTTP PUTs spend its local tally.
    const helper = pull ? helperKind(doc.heartbeat, true) : http.kind
    const changed = helper && helper !== usage.helperKind
    if (changed) usage.helperKind = helper
    const counted = http && helper && helper !== 'uncapped'
    if (counted) recordHelperUpload(usage, path, http.size, final, Date.now())
    // Only an accepted capture (including a late reply) can settle a missed question.
    const settled = path === '/live' && usage.lastQuestion && usage.reconnectPending !== false
    if (settled) usage.reconnectPending = false
    const advance = path === '/live' && !pull && !final
    if (advance) usage.lastLive = Date.now()
    if (changed || counted || settled || recovered || resumed || advance) this.#kv.put('usage', usage)
    if (path !== '/live') return empty(204, {...acceptGzip, ...headers})
    if (this.#reconnect && !pull && state.captureAge() <= liveFresh) this.#reconnect.finish()
    if (doc.heartbeat?.gameRunning === false) this.#forgetContact()
    if (pull) return empty(204, {...acceptGzip, ...headers})
    // Through 0.4.25 even a new scan waits for this interval. Match the later
    // one-minute market push on an open socket without accelerating polling.
    let interval = fallbackInterval(this.env, usage)
    if (helper === 'early' && this.#openSocket()) {
      interval = Math.min(interval, 60)
    }
    return empty(204, {...acceptGzip, ...headers, 'X-ForeverLink-Live-Interval': String(interval), 'X-ForeverLink-Pull': '1',
      'X-ForeverLink-Combat': '1'})
  }

  #mcpAccount(req, url) {
    const hash = req.headers.get('X-Cloud-Hash')
    const account = this.#account()
    const key = 'grant:' + req.headers.get('X-Cloud-Grant')
    const grant = this.#kv.get(key)
    if (grant && reviewOnly(grant.redirect) && !grant.review) {
      this.#kv.delete(key)
      return null
    }
    if (!account || !hash || grant?.access !== hash || grant.accessUntil <= Date.now() || !issuedBy(grant, url.origin)) return null
    return account
  }

  async #mcp(req, url, account, message) {
    const started = Date.now()
    const call = message?.method === 'tools/call'
    const params = message?.params
    const args = params?.arguments
    const toolArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
    const read = call && params?.name !== feedbackName
    const grantKey = 'grant:' + req.headers.get('X-Cloud-Grant')
    const client = req.headers.get('X-Cloud-Client')
    const waitUntil = pending => this.ctx.waitUntil(pending)
    const identity = this.ctx.id.toString()
    const metric = call && this.env.USAGE ? startMetric(params?.name, toolArgs,
      client && client !== 'other' ? client : this.#kv.get(grantKey)?.clientFamily ?? 'other',
      usageWriter(this.env, identity), waitUntil) : undefined
    const id = message?.id
    const readArgs = read ? normalizeArguments(params?.name, toolArgs) : toolArgs
    const name = read ? resolveTool(params?.name, readArgs) : null
    const pullNeeded = read && !account.armory && this.#pullsFor(name, readArgs)
    // Read from this object, so an account without a second computer makes no further request.
    const computers = call ? this.#computers() : []
    // A linked computer checks its permission on every read, so its answers are never repeated from this memory.
    const retryable = read && !computers.length && message.jsonrpc === '2.0' && !account.armory && !toolArgs.armory &&
      (id === null || Number.isFinite(id) || (typeof id === 'string' && id.length <= 128)) &&
      captureReads.has(name)
    const key = retryable ? await digest(JSON.stringify([url.origin, req.headers.get('X-Cloud-Hash'), params], orderedKeys)) : null
    const admission = await this.ctx.blockConcurrencyWhile(async () => {
      if (!this.#mcpAccount(req, url)) return mcpDenied(url.origin)
      const cache = this.#recentReads
      const now = Date.now()
      const usage = this.#usage()
      const hit = key && cache.get(key)
      const connected = pullNeeded && this.env.CLOUD_LIVE_MODE !== 'polling' && this.#openSocket()
      const retry = hit && hit.expires > now && hit.day === usage.day
      // A cached disconnected answer must not hide the new socket. Reuse the paid admission
      // and original expiry, then let concurrent identical retries join the replacement promise.
      if (retry && !(connected && hit.disconnected) && !(hit.reconnecting && !this.#recentContact())) return {hit}
      if (!retry) {
        const limited = await this.#admit(read ? 'read' : 'protocol', 0, usage, pullNeeded && !connected && !computers.length)
        if (limited) return limited
      }
      if (!key) return {}
      const entry = {...Promise.withResolvers(), expires: retry ? hit.expires : now + readRetryWindow, day: usage.day}
      if (cache.size >= maxRecentReads) cache.delete(cache.keys().next().value)
      cache.set(key, entry)
      return {entry, cache}
    })
    if (admission instanceof Response) {
      const status = String(admission.status)
      const quotaLane = admission.headers.get('X-Cloud-Quota-Lane')
      const reason = quotaLane && (await admission.clone().json().catch(() => null))?.error
      const outcome = status === '429'
        ? reason === 'daily_request_quota' && quotaLane === 'read' ? '429:daily_read'
          : reason === 'daily_request_quota' && quotaLane === 'protocol' ? '429:daily_protocol' : '429:other'
        : status === '503' && reason === 'global_daily_requests' ? '503:global' : status
      if (metric) metric.finish(outcome)
      else if (this.env.USAGE && (status === '429' || outcome === '503:global') &&
        allowQuotaSample(this.#quotaSamples, outcome)) {
        // Sample protocol-only refusals once per outcome per account per minute.
        background(waitUntil, () => usageStub(this.env).recordCall({day: utcDay(started), tool: 'mcp', view: '-',
          outcome, client: client ?? 'other', durationMs: Math.max(0, Date.now() - started), resultBytes: 0}, null))
      }
      return admission
    }
    if (admission.hit) {
      const reply = await admission.hit.promise
      if (!this.#mcpAccount(req, url)) {
        metric?.finish('401')
        return mcpDenied(url.origin)
      }
      if (!reply) {
        metric?.finish('503')
        return fail(503, 'temporarily_unavailable', 'ForeverLink Cloud could not complete the request. Try again later.')
      }
      if (admission.hit.timedOut) metric?.timedOut(admission.hit.saved)
      return mcpResponse({...reply, id}, url.origin, false, undefined, metric)
    }
    if (message?.method === 'initialize') {
      const family = clientFamily(params?.clientInfo?.name)
      const grant = family !== 'other' && this.#mcpAccount(req, url) && this.#kv.get(grantKey)
      if (grant && grant.clientFamily !== family) this.#kv.put(grantKey, {...grant, clientFamily: family})
    }
    if (read) this.#noteReturn(account, this.#kv.get(grantKey))
    const {entry} = admission
    let cache = admission.cache
    let reply
    const adapter = this.#adapter(async (name, args, renderCard) => {
      let pull, choice
      const notices = async computer => {
        const linked = await this.#computerNotices(name, url.origin, grantKey, args.lang, choice?.names, computer)
        // An answer that announces a new computer does not ask for another one.
        const otherComputer = pullNeeded && !choice?.playing && !pull?.reconnecting && !linked.computerAdded
          ? await this.#offerComputer(name, url.origin, this.#kv.get(grantKey), args.lang) : undefined
        return {...linked, ...(otherComputer ? {otherComputer} : {})}
      }
      if (computers.length) {
        choice = await this.#chooseComputer(computers, name, args.id)
        if (choice.computer) {
          const reply = await within(accountStub(this.env, choice.computer).computerTool(this.ctx.id.name, name, args, renderCard), computerAnswer)
          if (reply) {
            if (reply.pull) metric?.pull(reply.pull)
            if (reply.pull?.timedOut) metric?.timedOut(reply.pull.saved)
            if (!this.#mcpAccount(req, url)) throw Error('Connection ended')
            if (reply.error) throw Object.assign(Error(reply.error.message), {name: reply.error.name})
            return {answer: withNotices(reply.result, await notices(choice.computer))}
          }
          if (reply === null) this.#dropComputer(choice.computer)
        }
        if (pullNeeded && !this.#openSocket()) this.#noteQuestion()
      }
      if (pullNeeded) {
        pull = await this.#freshLive(name)
        if (entry) {
          entry.disconnected = pull.outcome === 'no_socket'
          entry.reconnecting = pull.reconnecting
          entry.unanswered = pull.timedOut || pull.unanswered
        }
        metric?.pull(pull)
        if (pull.timedOut) {
          metric?.timedOut(pull.saved)
          if (entry) Object.assign(entry, {timedOut: true, saved: pull.saved})
        }
      }
      if (!this.#mcpAccount(req, url)) throw Error('Connection ended')
      // A fresh socket pull can replace the generation before the tool starts reading.
      if (entry && cache !== this.#recentReads && !this.#recentReads.has(key) && this.#recentReads.size < maxRecentReads) {
        cache = this.#recentReads
        cache.set(key, entry)
      }
      return {notices: read && !account.armory ? await notices() : {},
        ...(pull && {reconnecting: pull.reconnecting, unanswered: pull.timedOut || pull.unanswered, helperGone: pull.helperGone})}
    }, !account.armory)
    try {
      const response = await dispatchMcp(message, url.origin, adapter, undefined, (result, observer) => {
        reply = result
        return mcpResponse(result, url.origin, read, toolResult => {
          if (account.armory && toolResult && !toolResult.isError) {
            const current = this.#account()
            if (current) this.#kv.put('account', {...current, lastCall: Date.now()})
          }
        }, observer)
      }, {metric, privateLabel: read || !computers.length ? account.label : [account.label, ...await this.#computerLabels(computers)], saveFeedback: row => {
        if (!this.env.USAGE || !this.#mcpAccount(req, url)) throw Error('Feedback unavailable')
        if (!reserveFeedback(this.#kv)) return false
        background(waitUntil, () => usageWriter(this.env, identity, true)(row))
        return true
      }})
      return this.#mcpAccount(req, url) ? response : mcpDenied(url.origin)
    } finally {
      if (entry) {
        if ((!reply?.result || reply.result.isError) && cache.get(key) === entry) cache.delete(key)
        entry.resolve(reply)
      }
    }
  }

  async fetch(req) {
    const url = new URL(req.url)
    const hash = req.headers.get('X-Cloud-Hash')
    if (url.pathname === '/live/socket') {
      if (this.env.CLOUD_LIVE_MODE === 'polling') return empty(426)
      if (this.#owns(this.#account(), hash) && await this.#cnPaused()) return cnSyncPaused()
      return this.#connect(req, hash)
    }
    if (url.pathname === '/live/status') {
      if (!this.#owns(this.#account(), hash)) return uploadDenied()
      return this.ctx.blockConcurrencyWhile(async () => {
        const usage = this.#usage()
        const limited = await this.#admit('status', 0, usage)
        if (limited) return limited
        const interval = fallbackInterval(this.env, usage)
        const hot = interval < idleLiveInterval
        const waiting = hot && (usage.lastQuestion ?? 0) > (usage.lastLive ?? 0)
        const retry = Math.max(0, Math.ceil(((usage.lastLive ?? 0) - Date.now()) / 1000 + interval))
        return json(200, {hot, due: waiting && retry === 0, ...(waiting && retry > 0 ? {retry} : {})})
      })
    }
    if (uploads.has(url.pathname)) {
      // Reject a paced market before buffering or inflating its body. Repeat
      // under the gate below in case another request wins the same window.
      if (url.pathname === '/live/market') {
        if (!this.#owns(this.#account(), hash)) return uploadDenied()
        if (this.env.CLOUD_UPLOADS_PAUSED === '1') return uploadPaused()
        const usage = this.#usage()
        const delayed = helperDelay(usage, url.pathname, {size: 0, kind: usage.helperKind}, Date.now(), this.#openSocket())
        if (delayed) return delayed
      }
      let wire
      let input
      try {
        wire = await boundedBody(req, uploads.get(url.pathname))
        input = JSON.parse(decoder.decode(await decodeUpload(req.headers.get('X-Cloud-Encoding') ?? '', wire, uploads.get(url.pathname))))
      } catch (error) {
        return fail(error instanceof InputError ? error.status : 400, 'invalid_request', 'Check the request format and size.')
      }
      return this.ctx.blockConcurrencyWhile(async () => {
        const account = this.#account()
        if (!this.#owns(account, hash)) return uploadDenied()
        if (this.env.CLOUD_UPLOADS_PAUSED === '1') return uploadPaused()
        if (await this.#cnPaused(input)) return this.#refuseCn()
        const usage = this.#usage()
        const live = url.pathname === '/live'
        // 0.4.25 also flags unknown process state as closed and retries a 409 indefinitely.
        // Give it the ordinary /live cadence, validation and 204 receipt unless the game explicitly stopped.
        const final = live && req.headers.get('X-Cloud-Game-Closed') === '1' && input?.heartbeat?.gameRunning === false
        const checkpoint = req.headers.get('X-Cloud-Checkpoint') === '1'
        const gzip = req.headers.get('X-Cloud-Encoding') === 'gzip'
        let http
        if (url.pathname.startsWith('/live')) {
          const heartbeat = live ? input?.heartbeat : undefined
          const kind = helperKind(heartbeat, checkpoint || gzip) ?? usage.helperKind ??
            helperKind(this.#live().get(false)?.heartbeat, gzip)
          http = {size: wire.byteLength, kind: kind === 'plain' && gzip ? 'early' : kind, final}
          // A mid-day deploy may find accepted traffic but no local tally.
          // The old aggregate also includes saves, sockets and failed writes.
          if (this.env.USAGE && !usage.helperBudget && http.kind && http.kind !== 'uncapped' &&
              Math.max(usage.lastLive ?? 0, usage.lastSocketAt ?? 0) >= usage.day * day) {
            const bytes = await earlierHelperBytes(this.env, this.ctx.id.toString(), usage.day).catch(() => 0)
            usage.helperBudget = {bytes}
            this.#kv.put('usage', usage)
          }
          const delayed = helperDelay(usage, url.pathname, http, Date.now(), this.#openSocket())
          if (delayed) return delayed
        }
        const wait = Math.ceil(((usage.lastLive ?? 0) - Date.now()) / 1000 + fallbackInterval(this.env, usage))
        if (live && !final && !checkpoint && wait > 0) {
          return rateLimited('live_interval', 'Live uploads are too frequent.', wait, {'X-Cloud-Quota-Lane': 'upload'})
        }
        const limited = await this.#admit('upload', wire.byteLength, usage)
        if (limited) return limited
        const response = await this.#upload(url.pathname, input, account, {final, checkpoint, http})
        if (response.status !== 204) return response
        const kind = live ? (checkpoint ? 'checkpoint' : 'live')
          : url.pathname === '/live/market' ? 'market' : url.pathname === '/live/combat' ? 'combat' : 'saved'
        this.#measureUpload(kind, wire.byteLength)
        for (const [key, value] of Object.entries(this.#renew(req, account, hash))) response.headers.set(key, value)
        return response
      })
    }
    if (url.pathname !== '/mcp') return empty(404)
    const account = this.#mcpAccount(req, url)
    if (!account) return mcpDenied(url.origin)
    if (req.method !== 'POST') return empty(405, {Allow: 'POST'})
    let message
    try { message = JSON.parse(decoder.decode(await boundedBody(req, 32768))) }
    catch (error) { return empty(error instanceof InputError ? error.status : 400) }
    return this.#mcp(req, url, account, message)
  }
}
