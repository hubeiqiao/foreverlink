import {DurableObject} from 'cloudflare:workers'
import {LiveState} from '../server/live-do.mjs'
import snapshotWorker, {handleMcp} from '../server/worker.mjs'
import {accessTTL, armoryTTL, browserTTL, byteLimit, day, empty, fail, idleTTL, liveInterval, noStore, onboardingTTL, pairLimit, pairTTL,
  pairUses, pairWindow, random, rateLimited, refreshRetryTTL, refreshTTL, registry, requestLimit, reviewOnly, scope, uploads} from './protocol.mjs'

// Tells companions they may send gzip uploads (see data() in worker.mjs).
const acceptGzip = {'X-ForeverLink-Accept-Encoding': 'gzip'}
const privateAdapterKey = 'cloud-internal-upload-validation-only'
const uploadDenied = () => fail(401, 'invalid_upload_token', 'A valid companion upload token is required.')
// Companion accounts need an upload and a pairing. Armory-only accounts are established by their first token
// exchange, then stay while uploads or successful tool calls continue.
const deadline = account => account.armory
  ? account.pairedAt == null ? account.createdAt + onboardingTTL
    : Math.max(account.pairedAt, account.lastUpload ?? 0, account.lastCall ?? 0) + idleTTL
  : account.createdAt != null && (account.lastUpload == null || account.pairedAt == null)
    ? account.createdAt + onboardingTTL : account.lastUpload + idleTTL
const isToolCall = body => {
  try { return JSON.parse(new TextDecoder().decode(body))?.method === 'tools/call' } catch { return false }
}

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

async function mcpResponse(response, origin) {
  if (response.status !== 200) return response
  const message = await response.json()
  const result = message.result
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
    headers: {...noStore, 'Content-Type': 'application/json; charset=utf-8'},
  })
}

export class CloudAccount extends DurableObject {
  #state

  get #kv() { return this.ctx.storage.kv }

  // Only the shared region reference prices reach the account's state; it has no other bindings.
  #live() { return this.#state ??= new LiveState(this.ctx, {referencePrices: region => registry(this.env).referencePrices(region)}) }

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

  armorySignup(upload, id, code, flow) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const pending = this.#kv.get('armory-pending')
      const now = Date.now()
      if (this.#kv.get('account') || !(pending?.expires > now)) return 'invalid'
      if (this.#activeGrants(now) >= 16) return 'limit'
      await this.#create({upload, armory: true})
      this.#kv.delete('armory-pending')
      this.#kv.put('grant:' + id, {...flow, code})
      return 'ok'
    })
  }

  async remove(upload) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#kv.get('account')
      if (!account) return 'missing'
      if (account.upload !== upload) return 'denied'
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

  revokeConnections(upload) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      if (!account || account.upload !== upload) return false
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
    await registry(this.env).clearPair(this.ctx.id.name)
    await this.ctx.storage.deleteAll()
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
      if (account?.upload !== upload) return {denied: true}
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
    if (account?.upload !== upload) return {denied: true}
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
      if (account?.upload !== upload) return 'denied'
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
        if (grant.previousRefresh === proof.hash && grant.previousUntil > now &&
            grant.access === next.access && grant.refresh === next.refresh) return grant.accessUntil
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
    return accessUntil
  }

  revoke(id, proof) {
    const key = 'grant:' + id
    const grant = this.#kv.get(key)
    if (grant?.client === proof.client && issuedBy(grant, proof.origin) && grant[proof.kind === 'a' ? 'access' : 'refresh'] === proof.hash) this.#kv.delete(key)
  }

  #usage() {
    const today = Math.floor(Date.now() / day)
    const saved = this.#kv.get('usage')
    return saved?.day === today ? saved : {day: today, requests: 0, bytes: 0, nextLive: saved?.nextLive ?? 0}
  }

  async fetch(req) {
    const url = new URL(req.url)
    const body = await req.arrayBuffer()
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      const hash = req.headers.get('X-Cloud-Hash')
      const upload = uploads.has(url.pathname)
      if (upload) {
        if (!hash || account?.upload !== hash) return uploadDenied()
      } else {
        if (url.pathname !== '/mcp') return empty(404)
        const key = 'grant:' + req.headers.get('X-Cloud-Grant')
        const grant = this.#kv.get(key)
        // A Glama grant that did not come from the reviewer code would expose a real player; drop it.
        if (grant && reviewOnly(grant.redirect) && !grant.review) {
          this.#kv.delete(key)
          return mcpDenied(url.origin)
        }
        if (!account || !hash || grant?.access !== hash || grant.accessUntil <= Date.now() ||
          !issuedBy(grant, url.origin)) return mcpDenied(url.origin)
      }

      const usage = this.#usage()
      const reset = Math.max(1, Math.ceil(((usage.day + 1) * day - Date.now()) / 1000))
      const wire = Number(req.headers.get('X-Cloud-Wire-Bytes'))
      const sent = Number.isSafeInteger(wire) && wire >= 0 && wire <= body.byteLength ? wire : body.byteLength
      const bytes = upload ? sent : 0
      if (usage.requests >= requestLimit(this.env)) {
        return rateLimited('daily_request_quota', 'Daily companion and MCP request quota reached. It resets at midnight UTC.', reset)
      }
      if (usage.bytes + bytes > byteLimit(this.env)) {
        return rateLimited('daily_upload_bytes', 'Daily upload byte quota reached. It resets at midnight UTC.', reset)
      }
      const live = url.pathname === '/live'
      const interval = liveInterval(this.env)
      const wait = Math.ceil(((usage.nextLive ?? 0) - Date.now()) / 1000)
      if (live && wait > 0) return rateLimited('live_interval', 'Live uploads are too frequent.', wait)
      const budget = await registry(this.env).acceptData(upload ? sent : body.byteLength)
      if (budget) return fail(503, budget.error, 'ForeverLink Cloud reached its daily capacity. Try again after midnight UTC.',
        {'Retry-After': String(budget.retry)})
      usage.requests++
      usage.bytes += bytes
      if (live) usage.nextLive = Date.now() + interval * 1000
      this.#kv.put('usage', usage)
      const state = () => this.#live()
      let label
      const adapter = {LIVE: {idFromName: () => '', get: () => ({
        putDocument(kind, doc) {
          if (kind === 'snapshot') label = characterLabel(doc)
          return state().putDocument(kind, clean(doc))
        },
        put: (doc, market) => state().put(clean(doc), market),
        callTool: (name, args) => state().callTool(name, args),
      })}}
      if (!upload) {
        const message = await handleMcp(new Request(url, {method: req.method, body: req.method === 'POST' ? body : null}), adapter)
        const response = await mcpResponse(message, url.origin)
        if (account.armory && response.status === 200 && isToolCall(body)) {
          const {result} = await response.clone().json()
          if (result && !result.isError) this.#kv.put('account', {...account, lastCall: Date.now()})
        }
        return response
      }

      const request = new Request(url, {method: 'PUT', body, headers: {Authorization: 'Bearer ' + privateAdapterKey}})
      const response = await snapshotWorker.fetch(request, {...adapter, WRITE_TOKEN: privateAdapterKey})
      if (response.status === 204) {
        account.lastUpload = Date.now()
        if (label !== undefined) account.label = label
        this.#kv.put('account', account)
        return empty(204, {...acceptGzip, ...(live ? {'X-ForeverLink-Live-Interval': String(interval)} : {})})
      }
      if (response.status === 409) return fail(409, 'outdated_upload', 'The upload conflicts with a newer capture or a different character.')
      return fail(response.status, 'invalid_upload', 'Check the upload document and the ForeverLink companion version.')
    })
  }
}
