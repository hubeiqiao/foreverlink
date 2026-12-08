import {DurableObject} from 'cloudflare:workers'
import {LiveState} from '../live-do.mjs'
import snapshotWorker, {handleMcp} from '../worker.mjs'
import {accessTTL, byteLimit, day, empty, fail, idleTTL, json, liveInterval, noStore, pairTTL,
  rateLimited, refreshTTL, registry, requestLimit, scope, uploads} from './protocol.mjs'

const privateAdapterKey = 'cloud-internal-upload-validation-only'
const uploadDenied = () => fail(401, 'invalid_upload_token', 'A valid companion upload token is required.')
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

  #account() {
    const data = this.#kv.get('account')
    return data && Date.now() < data.lastUpload + idleTTL ? data : null
  }

  async create(upload) {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.#kv.get('account')) return false
      const now = Date.now()
      await this.ctx.storage.setAlarm(now + idleTTL)
      this.#kv.put('account', {upload, lastUpload: now})
      return true
    })
  }

  async remove(upload) {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.#kv.get('account')?.upload !== upload) return false
      await this.#erase()
      return true
    })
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
      if (!account) return
      const expires = account.lastUpload + idleTTL
      if (expires > Date.now()) await this.ctx.storage.setAlarm(expires)
      else await this.#erase()
    })
  }

  async pair(upload, hashes) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const account = this.#account()
      if (account?.upload !== upload) return {denied: true}
      const now = Date.now()
      const attempts = (this.#kv.get('pair-attempts') ?? []).filter(at => at > now - pairTTL)
      if (attempts.length >= 3) return {retry: Math.ceil((attempts[0] + pairTTL - now) / 1000)}
      const expires = now + pairTTL
      for (const [index, hash] of hashes.entries()) {
        if (!await registry(this.env).setPair(this.ctx.id.name, hash, expires)) continue
        this.#kv.put('pair-attempts', [...attempts, now])
        this.#kv.put('pair', {hash, expires})
        return {index}
      }
      return {retry: 1}
    })
  }

  authorize(pair, id, code, flow) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const pending = this.#kv.get('pair')
      const now = Date.now()
      if (!this.#account() || pending?.hash !== pair || pending.expires <= now) return 'invalid'
      const grants = this.#kv.list({prefix: 'grant:'})
      let active = 0
      for (const [key, grant] of grants) {
        if ((grant.refreshUntil ?? grant.codeUntil) <= now) this.#kv.delete(key)
        else active++
      }
      if (active >= 16) return 'limit'
      await registry(this.env).clearPair(this.ctx.id.name)
      this.#kv.delete('pair')
      this.#kv.put('grant:' + id, {...flow, code})
      return 'ok'
    })
  }

  exchange(id, proof, next) {
    if (!this.#account()) return false
    const key = 'grant:' + id
    const grant = this.#kv.get(key)
    const now = Date.now()
    if (grant?.client !== proof.client) return false
    if (proof.kind === 'c') {
      if (grant.code !== proof.hash || grant.codeUntil <= now || grant.redirect !== proof.redirect ||
        grant.challenge !== proof.challenge) return false
    } else {
      if (!(grant.refreshUntil > now)) return false
      if (grant.refresh !== proof.hash) {
        // A previously rotated refresh token from this signed grant invalidates the family.
        this.#kv.delete(key)
        return false
      }
    }
    this.#kv.put(key, {client: grant.client, access: next.access, refresh: next.refresh,
      accessUntil: now + accessTTL, refreshUntil: now + refreshTTL})
    return true
  }

  revoke(id, proof) {
    const key = 'grant:' + id
    const grant = this.#kv.get(key)
    if (grant?.client === proof.client && grant[proof.kind === 'a' ? 'access' : 'refresh'] === proof.hash) this.#kv.delete(key)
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
        const grant = this.#kv.get('grant:' + req.headers.get('X-Cloud-Grant'))
        if (!account || !hash || grant?.access !== hash || grant.accessUntil <= Date.now()) return mcpDenied(url.origin)
      }

      const usage = this.#usage()
      const reset = Math.max(1, Math.ceil(((usage.day + 1) * day - Date.now()) / 1000))
      const bytes = upload ? body.byteLength : 0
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
      usage.requests++
      usage.bytes += bytes
      if (live) usage.nextLive = Date.now() + interval * 1000
      this.#kv.put('usage', usage)
      const state = () => this.#state ??= new LiveState(this.ctx, {})
      const adapter = {LIVE: {idFromName: () => '', get: () => ({
        putDocument: (kind, doc) => state().putDocument(kind, clean(doc)),
        put: (doc, market) => state().put(clean(doc), market),
        callTool: (name, args) => state().callTool(name, args),
      })}}
      if (!upload) {
        const message = await handleMcp(new Request(url, {method: req.method, body: req.method === 'POST' ? body : null}), adapter)
        return mcpResponse(message, url.origin)
      }

      const request = new Request(url, {method: 'PUT', body, headers: {Authorization: 'Bearer ' + privateAdapterKey}})
      const response = await snapshotWorker.fetch(request, {...adapter, WRITE_TOKEN: privateAdapterKey})
      if (response.status === 204) {
        account.lastUpload = Date.now()
        this.#kv.put('account', account)
        return empty(204, live ? {'X-ForeverLink-Live-Interval': String(interval)} : {})
      }
      if (response.status === 409) return fail(409, 'outdated_upload', 'The upload conflicts with a newer capture or a different character.')
      return fail(response.status, 'invalid_upload', 'Check the upload document and the ForeverLink companion version.')
    })
  }
}
