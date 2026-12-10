import {DurableObject} from 'cloudflare:workers'
import {LiveState} from '../server/live-do.mjs'
import snapshotWorker, {handleMcp} from '../server/worker.mjs'
import {accessTTL, armoryTTL, browserTTL, byteLimit, day, empty, fail, idleTTL, idleLiveInterval, liveInterval, noStore, onboardingTTL, pairLimit, pairTTL,
  pairUses, pairWindow, random, rateLimited, refreshRetryTTL, refreshTTL, registry, signingKeys, questionLimit, uploadLimit, reviewOnly, scope, uploads} from './protocol.mjs'

// Tells companions they may send gzip uploads (see data() in worker.mjs).
const acceptGzip = {'X-ForeverLink-Accept-Encoding': 'gzip'}
const privateAdapterKey = 'cloud-internal-upload-validation-only'
export const uploadPaused = () => fail(503, 'uploads_paused', 'ForeverLink Cloud uploads are paused.', {'Retry-After': '300'})
const uploadDenied = () => fail(401, 'invalid_upload_token', 'A valid companion upload token is required.')
// Companion accounts need an upload and a pairing. Armory-only accounts are established by their first token
// exchange, then stay while uploads or successful tool calls continue.
const deadline = account => account.armory
  ? account.pairedAt == null ? account.createdAt + onboardingTTL
    : Math.max(account.pairedAt, account.lastUpload ?? 0, account.lastCall ?? 0) + idleTTL
  : account.createdAt != null && (account.lastUpload == null || account.pairedAt == null)
    ? account.createdAt + onboardingTTL : account.lastUpload + idleTTL
const method = body => {
  try { return JSON.parse(new TextDecoder().decode(body))?.method } catch { return undefined }
}
const liveFresh = 5_000
const recentQuestion = 15 * 60_000
const batchSize = {read: 8, upload: 4}
const uploadFreshnessInterval = 60 * 60_000
const fallbackInterval = (env, usage) => Date.now() - (usage.lastQuestion ?? 0) <= recentQuestion
  ? liveInterval(env) : idleLiveInterval

function characterLabel(doc) {
  const value = doc.characters[0]?.name
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 48) || null : null
}

// Grants keep the origin that issued them. Grants from before multi-origin support have none until their next refresh.
const issuedBy = (grant, origin) => grant.origin === undefined || grant.origin === origin

const mcpDenied = origin => fail(401, 'invalid_token', 'Connect ForeverLink to continue.', {
  'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${scope}"`,
})
export {mcpDenied}

const privateFields = /^(?:realm|realmName|playerGuid|ownerGuid|guid)$/i
function discardIdentifiers(key, value) {
  return privateFields.test(key) || (typeof value === 'string' && /^Player-\d+-[0-9a-f]+$/i.test(value)) ? undefined : value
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

async function mcpResponse(response, origin, call, noteResult) {
  if (response.status !== 200) return response
  const message = await response.json()
  const result = message.result
  if (call) noteResult(result)
  if (result?.tools) {
    const securitySchemes = [{type: 'oauth2', scopes: [scope]}]
    result.tools = result.tools.map(tool => ({
      ...tool, title: tool.name[0].toUpperCase() + tool.name.slice(1), securitySchemes, _meta: {...tool._meta, securitySchemes},
    }))
  }
  for (const item of result?.contents ?? []) {
    item._meta = {...item._meta, 'openai/widgetDomain': origin, ui: {...item._meta.ui, domain: origin}}
  }
  for (const item of result?.content ?? []) {
    if (item.type === 'text') item.text = JSON.stringify(JSON.parse(item.text), discardIdentifiers)
  }
  return new Response(JSON.stringify(message, discardIdentifiers), {
    headers: {...noStore, 'Content-Type': 'application/json; charset=utf-8',
      ...(message.error || result?.isError ? {'X-Cloud-Tool-Error': '1'} : {})},
  })
}

export class CloudAccount extends DurableObject {
  #state
  #leases = {}
  #pull

  ready() { return this.#kv.get('account') === undefined }

  get #kv() { return this.ctx.storage.kv }

  // Only the shared region reference prices reach the account's state; it has no other bindings.
  #live() { return this.#state ??= new LiveState(this.ctx, {hosted: true, referencePrices: region => registry(this.env).referencePrices(region)}) }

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
    for (const prefix of ['offer:', 'link:', 'grant:']) {
      for (const [key] of this.#kv.list({prefix})) this.#kv.delete(key)
    }
  }

  async #erase() {
    this.#disconnect()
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
      const expires = deadline(account)
      if (expires > Date.now()) await this.ctx.storage.setAlarm(expires)
      else await this.#erase()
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

  #connections(now) {
    let connections = 0
    for (const [, grant] of this.#kv.list({prefix: 'grant:'})) {
      if (grant.refreshUntil > now) connections++
    }
    return connections
  }

  pairDetails(hash) {
    const account = this.#account()
    const pending = this.#kv.get('pair')
    if (!account || pending?.hash !== hash || pending.expires <= Date.now()) return null
    return {label: account.label ?? null, expires: pending.expires}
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
    return account && offer?.expires > Date.now() ? {label: account.label ?? null} : null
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
    return account && this.#validLink(id, Date.now()) ? {label: account.label ?? null} : null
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
    return account ? {label: account.label ?? null, expires: Date.now() + pairTTL} : null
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
    if (proof.kind === 'c') {
      if (grant.redirect !== proof.redirect || grant.challenge !== proof.challenge) return null
      if (grant.usedCode === proof.hash) {
        this.#kv.delete(key)
        return null
      }
      if (grant.code !== proof.hash || grant.codeUntil <= now) return null
      if (account.pairedAt == null) this.#kv.put('account', {...account, pairedAt: now})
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
    const accessUntil = now + accessTTL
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

  #disconnect() {
    this.#pull?.finish(false)
    for (const socket of this.ctx.getWebSockets()) socket.close(1000, 'Session ended')
  }

  #connect(req, hash) {
    const account = this.#account()
    if (!this.#owns(account, hash) || account.armory) return uploadDenied()
    if (this.env.CLOUD_UPLOADS_PAUSED === '1') return uploadPaused()
    this.#disconnect()
    const {0: client, 1: server} = new WebSocketPair()
    const renewal = this.#renew(req, account, hash)
    server.serializeAttachment({hash: account.upload, keyId: renewal['X-ForeverLink-Upload-Token'] ? signingKeys(this.env)[0].id : req.headers.get('X-Cloud-Key-ID')})
    this.ctx.acceptWebSocket(server)
    return new Response(null, {status: 101, webSocket: client, headers: renewal})
  }

  async #freshLive() {
    const live = this.#live()
    const socket = this.ctx.getWebSockets().find(ws => ws.readyState === WebSocket.OPEN)
    if (!socket || this.env.CLOUD_UPLOADS_PAUSED === '1') {
      if (live.captureAge() > liveFresh) live.flushLive()
      return
    }
    if (live.captureAge() <= liveFresh) return
    if (!this.#pull) {
      const id = random(12)
      let finish
      const done = new Promise(resolve => { finish = resolve })
      const timer = setTimeout(() => finish(false), 2500)
      this.#pull = {id, socket, done, finish}
      try { socket.send(JSON.stringify({type: 'pull', id})) } catch { finish(false) }
      try {
        if (!await done) live.flushLive()
      } finally {
        clearTimeout(timer)
        this.#pull = undefined
      }
    } else await this.#pull.done
  }

  async webSocketMessage(socket, message) {
    if (socket.readyState !== WebSocket.OPEN || typeof message !== 'string' || message.length > uploads.get('/live')) return
    const size = new TextEncoder().encode(message).byteLength
    if (size > uploads.get('/live')) return
    let data
    try { data = JSON.parse(message) } catch { return }
    const pending = this.#pull
    const final = data?.type === 'close' && data.doc?.heartbeat?.gameRunning === false
    if (!final && !(data?.type === 'live' && pending?.socket === socket && pending.id === data.id)) return
    if (!/^[\w-]{16}$/.test(data?.id ?? '')) return
    const {hash, keyId} = socket.deserializeAttachment() ?? {}
    if (!signingKeys(this.env).some(key => key.id === keyId)) { socket.close(1008, 'Credential expired'); return }
    const result = await this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      if (account?.upload !== hash || socket.readyState !== WebSocket.OPEN) return uploadDenied()
      if (this.env.CLOUD_ENABLED !== '1' || this.env.CLOUD_UPLOADS_PAUSED === '1') return uploadPaused()
      const limited = await this.#admit('upload', size)
      if (limited) return limited
      return this.#upload('https://internal.invalid/live', JSON.stringify(data.doc), account, final, true)
    })
    const ok = result.status === 204
    const retry = Number(result.headers.get('Retry-After')) || undefined
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({type: 'ack', id: data.id, ok, status: result.status, retry}))
    if (pending?.id === data.id) pending.finish(ok)
    if (final || retry) socket.close(1000, 'Session ended')
  }

  webSocketClose(socket) {
    if (this.#pull?.socket === socket) this.#pull.finish(false)
  }

  webSocketError(socket) { this.webSocketClose(socket) }

  #usage() {
    const today = Math.floor(Date.now() / day)
    const saved = this.#kv.get('usage')
    return saved?.day === today ? saved : {day: today, read: 0, upload: 0, bytes: 0,
      lastQuestion: saved?.lastQuestion, lastLive: saved?.lastLive}
  }

  async #admit(lane, bytes, usage = this.#usage(), question = false) {
    const reset = Math.max(1, Math.ceil(((usage.day + 1) * day - Date.now()) / 1000))
    if ((usage[lane] ?? 0) >= (lane === 'read' ? questionLimit(this.env) : uploadLimit(this.env))) {
      return rateLimited('daily_request_quota', 'Daily request quota reached. It resets at midnight UTC.', reset)
    }
    if (lane === 'upload' && usage.bytes + bytes > byteLimit(this.env)) {
      return rateLimited('daily_upload_bytes', 'Daily upload byte quota reached. It resets at midnight UTC.', reset)
    }
    let lease = this.#leases[lane]
    if (lease?.day !== usage.day) lease = {day: usage.day, requests: 0, bytes: 0}
    if (lease.requests < 1 || lease.bytes < bytes) {
      const wanted = lease.requests ? 0 : batchSize[lane]
      const needed = Math.max(0, bytes - lease.bytes)
      const target = needed ? Math.max(needed, 512 << 10) : 0
      const budget = await registry(this.env).reserveData(lane, wanted, needed, target)
      if (budget.error) return fail(503, budget.error, 'ForeverLink Cloud reached its daily capacity. Try again after midnight UTC.',
        {'Retry-After': String(budget.retry)})
      if (usage.day !== budget.day) return this.#admit(lane, bytes, this.#usage(), question)
      lease.requests += budget.requests
      lease.bytes += budget.bytes
      this.#leases[lane] = lease
    }
    lease.requests--
    lease.bytes -= bytes
    usage[lane] = (usage[lane] ?? 0) + 1
    usage.bytes += bytes
    if (question) usage.lastQuestion = Date.now()
    this.#kv.put('usage', usage)
  }

  #adapter(final = false, onSnapshot, beforeTool) {
    const state = () => this.#live()
    return {LIVE: {idFromName: () => '', get: () => ({
      putDocument(kind, doc) {
        if (kind === 'snapshot') onSnapshot(characterLabel(doc))
        return state().putDocument(kind, clean(doc))
      },
      put(doc, market) {
        if (final && doc.heartbeat?.gameRunning !== false) return false
        return state().put(clean(doc), market)
      },
      async callTool(name, args) {
        if (beforeTool) await beforeTool(name)
        return state().callTool(name, args)
      },
    })}}
  }

  async #upload(url, body, account, final = false, socket = false) {
    const path = new URL(url).pathname
    let label
    const adapter = this.#adapter(final, value => { label = value })
    const request = new Request(url, {method: 'PUT', body, headers: {Authorization: 'Bearer ' + privateAdapterKey}})
    const response = await snapshotWorker.fetch(request, {...adapter, WRITE_TOKEN: privateAdapterKey})
    if (response.status === 204) {
      if (final || !account.lastUpload || Date.now() - account.lastUpload >= uploadFreshnessInterval ||
          (label !== undefined && account.label !== label)) {
        account.lastUpload = Date.now()
        if (label !== undefined) account.label = label
        this.#kv.put('account', account)
      }
      if (socket || path !== '/live') return empty(204, acceptGzip)
      const interval = fallbackInterval(this.env, this.#usage())
      return empty(204, {...acceptGzip, 'X-ForeverLink-Live-Interval': String(interval), 'X-ForeverLink-Pull': '1'})
    }
    if (response.status === 409) return fail(409, 'outdated_upload', 'The upload conflicts with a newer capture or a different character.')
    return fail(response.status, 'invalid_upload', 'Check the upload document and the ForeverLink companion version.')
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

  async fetch(req) {
    const url = new URL(req.url)
    const hash = req.headers.get('X-Cloud-Hash')
    if (url.pathname === '/live/socket') return this.#connect(req, hash)
    const body = await req.arrayBuffer()
    if (uploads.has(url.pathname)) {
      return this.ctx.blockConcurrencyWhile(async () => {
        const account = this.#account()
        if (!this.#owns(account, hash)) return uploadDenied()
        if (this.env.CLOUD_UPLOADS_PAUSED === '1') return uploadPaused()
        const usage = this.#usage()
        const live = url.pathname === '/live'
        const final = live && req.headers.get('X-Cloud-Game-Closed') === '1'
        const wait = Math.ceil(((usage.lastLive ?? 0) - Date.now()) / 1000 + fallbackInterval(this.env, usage))
        if (live && !final && wait > 0) return rateLimited('live_interval', 'Live uploads are too frequent.', wait)
        if (live && !final) usage.lastLive = Date.now()
        const wire = Number(req.headers.get('X-Cloud-Wire-Bytes'))
        const sent = Number.isSafeInteger(wire) && wire >= 0 && wire <= body.byteLength ? wire : body.byteLength
        const limited = await this.#admit('upload', sent, usage)
        if (limited) return limited
        const response = await this.#upload(url, body, account, final)
        if (response.status !== 204) return response
        for (const [key, value] of Object.entries(this.#renew(req, account, hash))) response.headers.set(key, value)
        return response
      })
    }
    if (url.pathname !== '/mcp') return empty(404)
    const account = this.#mcpAccount(req, url)
    if (!account) return mcpDenied(url.origin)
    const call = method(body) === 'tools/call'
    const limited = await this.ctx.blockConcurrencyWhile(() => this.#admit('read', 0, this.#usage(), call))
    if (limited) return limited
    const adapter = this.#adapter(false, undefined, async name => {
      if (!account.armory && name !== 'armory' && name !== 'official_news') await this.#freshLive()
      if (!this.#mcpAccount(req, url)) throw Error('Connection ended')
    })
    const message = await handleMcp(new Request(url, {method: req.method, body: req.method === 'POST' ? body : null}), adapter)
    return mcpResponse(message, url.origin, call, result => {
      if (account.armory && result && !result.isError) {
        const current = this.#account()
        if (current) {
          this.#kv.put('account', {...current, lastCall: Date.now()})
        }
      }
    })
  }
}
