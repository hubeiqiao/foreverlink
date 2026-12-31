const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', {fatal: true})
const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const pairingPattern = new RegExp('^[' + alphabet + ']{8}$')

export const hour = 3600_000
export const day = 24 * hour
export const idleTTL = 90 * day
export const onboardingTTL = 7 * day
// One pairing code connects several AI apps in one sitting: it lasts half an hour and works for a few connections.
export const pairTTL = 30 * 60_000
export const pairUses = 6
// Each account can mint a limited number of codes per hour. The companion reuses its current code, so this is rarely met.
export const pairWindow = hour
export const pairLimit = 10
// An unconfirmed Armory lookup is kept this long.
export const armoryTTL = 10 * 60_000
// A browser link offer from the companion lasts this long. A linked browser keeps its cookie for half a year.
export const linkTTL = 10 * 60_000
export const browserTTL = 180 * day
// The companion's local pairing page. The consent page links to it.
export const pairPage = 'http://127.0.0.1:47615/'
export const connectTTL = 10 * 60_000
export const codeTTL = 2 * 60_000
// The link that adds a second computer works once within this time. An account can read this many other computers.
export const computerLinkTTL = 30 * 60_000
export const computerLimit = 4
export const accessTTL = 15 * 60_000
// Meta AI (Muse) refuses access tokens that last under an hour, so only its callbacks get one.
export const accessLifetime = redirect => redirectProvider(redirect) === 'Meta AI' ? 60 * 60_000 : accessTTL
export const refreshTTL = 90 * day
// A client that lost the answer to a renewal sends the old token again and gets the same new tokens. Slow networks and
// clients need up to half a minute for that. After this time the old token ends the sign-in.
export const refreshRetryTTL = 60_000
export const clientTTL = 365 * day
export const unusedClientTTL = 30 * day
export const scope = 'mcp:read'
// Clients may ask for scopes copied from their own registration or other servers (offline_access, openid ...).
// RFC 6749 section 3.3 lets the server grant less, and ForeverLink only ever grants mcp:read and says so in
// the token response, so any well-formed scope request is accepted rather than ending the sign-in.
export const acceptableScope = value => value === null || value === undefined ||
  (typeof value === 'string' && value.length <= 1024 && /^[\x21\x23-\x5B\x5D-\x7E]+(?: [\x21\x23-\x5B\x5D-\x7E]+)*$/.test(value))
// The MCP endpoint, written with or without a trailing slash, or the bare origin names the same single resource.
export const acceptableResource = (value, origin) => value === null || value === undefined ||
  [origin + '/mcp', origin + '/mcp/', origin, origin + '/'].includes(value)
// An assistant reads these errors, often after a config file edit that the player never sees. Without a plain sentence
// to pass on, one of them read saved game files instead and asked for /reload each time. OAuth allows only ASCII here.
export const notConnected = why => 'ForeverLink is NOT connected to this app, so it cannot read the character. Tell the player this now, in their language. ' +
  why + ' Do not quietly read saved game files (SavedVariables, .lua) instead: they change only on /reload or logout.'
export const signInNeeded = notConnected('They need to sign in, or sign in again: choose Connect or Authenticate for ForeverLink in this app, ' +
  'then Approve on this computer. Setup: https://wowforeverlink.com/guide (Chinese: https://wowforeverlink.com/zh/guide).')
export const appRefused = notConnected('The player did nothing wrong: ForeverLink does not accept the sign-in address of this app yet. ' +
  'They can send the name of the app to support@wowforeverlink.com, or use another app from https://wowforeverlink.com (Chinese: https://wowforeverlink.com/zh).')
export const serviceDown = notConnected('The problem is on the ForeverLink server, not on their computer. Try again in a few minutes.')
const exactRedirects = new Map([
  ['https://chatgpt.com/connector_platform_oauth_redirect', 'ChatGPT'],
  ['https://claude.ai/api/mcp/auth_callback', 'Claude'],
  ['https://claude.com/api/mcp/auth_callback', 'Claude'],
  // Glama runs health checks and tool indexing as a dedicated test profile.
  ['https://glama.ai/api/mcp/oauth/callback', 'Glama'],
  ['https://glama.ai/api/app/mcp/oauth/callback', 'Glama'],
  // https://antigravity.google/docs/mcp: the page shows a one-time code that the player pastes into Antigravity.
  ['https://antigravity.google/oauth-callback', 'Antigravity'],
  ['https://grok.com/connectors-oauth-exchange-code/', 'Grok'],
  ['https://grok.com/connectors/oauth/callback', 'Grok'],
  ['https://console.x.ai/connectors-oauth-exchange-code/', 'Grok'],
  // Exact callbacks published at https://www.perplexity.ai/.well-known/mcp-client.json
  ['https://www.perplexity.ai/rest/connections/oauth_callback', 'Perplexity'],
  ['https://www.perplexity.com/rest/connections/oauth_callback', 'Perplexity'],
  ['https://enterprise.perplexity.ai/rest/connections/oauth_callback', 'Perplexity'],
  ['https://enterprise.perplexity.com/rest/connections/oauth_callback', 'Perplexity'],
  ['https://staging.perplexity.ai/rest/connections/oauth_callback', 'Perplexity'],
  ['https://staging.perplexity.com/rest/connections/oauth_callback', 'Perplexity'],
  ['https://testing.perplexity.ai/rest/connections/oauth_callback', 'Perplexity'],
  ['https://testing.perplexity.com/rest/connections/oauth_callback', 'Perplexity'],
  ['https://callback.mistral.ai/v1/integrations_auth/oauth2_callback', 'Le Chat'],
  ['https://www.cursor.com/agents/mcp/oauth/callback', 'Cursor'],
  ['https://www.cursor.com/bot/mcp/oauth/callback', 'Cursor'],
  ['https://vscode.dev/redirect', 'VS Code'],
  ['https://agent.meta.ai/api/hatch/oauth/callback', 'Meta AI'],
  ['https://muse.ai/api/hatch/oauth/callback', 'Meta AI'],
  // Muse Connector Platform's sign-in check for submitted connectors.
  ['https://platform.muse.ai/oauth/credential-test/callback', 'Meta AI'],
])
const geminiHosts = new Set([
  'oauth-redirect.googleusercontent.com',
  'oauth-redirect-sandbox.googleusercontent.com',
  'oauth-redirect-test.googleusercontent.com',
])
const loopbackHosts = new Set(['127.0.0.1', '[::1]', 'localhost'])
const desktopProvider = 'a desktop app'

// Returns the name shown on the consent page, or undefined when the callback is not allowed.
// Desktop MCP hosts may use a named callback scheme or a loopback port chosen at run time (RFC 8252).
// Clients are bound to the exact callbacks they registered.
export function redirectProvider(value) {
  if (typeof value !== 'string' || value.length > 300) return undefined
  const exact = exactRedirects.get(value)
  if (exact) return exact
  let url
  try { url = new URL(value) } catch { return undefined }
  if (url.href !== value || url.username || url.password || url.search || url.hash) return undefined
  // The ChatGPT developer portal and published apps call back to a per-app path.
  if (url.protocol === 'https:' && url.host === 'chatgpt.com' &&
    /^\/connector\/oauth\/[A-Za-z0-9_-]{1,64}$/.test(url.pathname)) return 'ChatGPT'
  if (url.protocol === 'https:' && geminiHosts.has(url.host) && value === url.origin + url.pathname &&
    /^\/(r|a)\/[A-Za-z0-9._-]{1,200}$/.test(url.pathname)) return 'Gemini'
  if (/^\/mcp\/[A-Za-z0-9%._~-]{1,100}\/oauth\/callback$/.test(url.pathname) &&
    value === url.protocol + '//' + url.host + url.pathname) {
    if (url.host === 'workbuddy' && (url.protocol === 'workbuddy-ai:' || url.protocol === 'workbuddy:')) return 'WorkBuddy'
    if (url.host === 'codebuddy-ide' && url.protocol === 'codebuddycn:') return 'CodeBuddy'
  }
  if (url.protocol === 'http:' && loopbackHosts.has(url.hostname) && url.port !== '' &&
    /^\/[A-Za-z0-9._~\/-]{0,100}$/.test(url.pathname)) return desktopProvider
  return undefined
}

// Callback names come from the exact registration allowlist. Never echo a client-supplied label.
const familyNames = new Map(Object.entries({chatgpt: 'ChatGPT', claude: 'Claude', cursor: 'Cursor', gemini: 'Gemini',
  mistral: 'Le Chat', copilot: 'Copilot', windsurf: 'Windsurf', perplexity: 'Perplexity'}))
export function appName(grant) {
  const provider = redirectProvider(grant.redirect)
  return provider && provider !== desktopProvider ? provider : familyNames.get(grant.clientFamily) ?? 'Other AI app'
}

export function validateRegistrationRedirects(uris) {
  if (!Array.isArray(uris) || uris.length === 0) return {reason: 'invalid_redirect_uris'}
  // Above six, accept only distinct entries from Perplexity's published list. No loopbacks or other providers.
  if (uris.length > 6 && (uris.length > 8 || new Set(uris).size !== uris.length ||
    !uris.every(uri => exactRedirects.get(uri) === 'Perplexity'))) return {reason: 'too_many_redirect_uris'}
  const providers = uris.map(redirectProvider)
  if (providers.includes(undefined)) {
    return {reason: 'unsupported_redirect_uri', rejected: uris.filter((_, i) => !providers[i])}
  }
  const provider = providers.find(name => name !== desktopProvider) ?? desktopProvider
  // Glama's reviewer-only client must use exclusively Glama callbacks.
  if (providers.every(name => name === provider || (provider !== 'Glama' && name === desktopProvider))) return {provider}
  return {reason: 'mixed_providers'}
}

export const registrationProvider = uris => validateRegistrationRedirects(uris).provider

// Glama only runs health checks and tool indexing, so it may only ever hold the synthetic reviewer account.
export const reviewOnly = redirect => redirectProvider(redirect) === 'Glama'

// CLOUD_ORIGIN is the primary origin. CLOUD_LEGACY_ORIGINS lists earlier origins, separated by commas or spaces,
// that keep serving existing connections and companions. Each host answers with its own origin.
const originCache = new Map()
export function allowedOrigins(env) {
  const key = [env.CLOUD_ORIGIN, env.CLOUD_LEGACY_ORIGINS].join('\n')
  let origins = originCache.get(key)
  if (!origins) {
    origins = new Set([env.CLOUD_ORIGIN, ...String(env.CLOUD_LEGACY_ORIGINS ?? '').split(/[\s,]+/)].filter(value => {
      try { return typeof value === 'string' && value !== '' && new URL(value).origin === value } catch { return false }
    }))
    originCache.set(key, origins)
  }
  return origins
}

export const uploads = new Map([
  ['/snapshot', 16 << 20], ['/questdb', 8 << 20], ['/live', 4 << 20], ['/live/market', 4 << 20],
  ['/live/combat', 256 << 10],
])
export const noStore = {'Cache-Control': 'no-store'}
export const empty = (status, headers) => new Response(null, {status, headers: {...noStore, ...headers}})
export const json = (status, body, headers) => Response.json(body, {status, headers: {...noStore, ...headers}})
export const fail = (status, error, error_description, headers) => json(status, {error, error_description}, headers)
export const rateLimited = (error, message, seconds, headers) => fail(429, error, message, {...headers, 'Retry-After': String(seconds)})
export const liveInterval = env => integer(env.CLOUD_LIVE_INTERVAL_SECONDS, 30, 600, 30)
export const idleLiveInterval = 600
export const socketLiveLimit = (1 << 20) - 1
export const questionLimit = env => integer(env.CLOUD_DAILY_QUESTIONS ?? env.CLOUD_DAILY_REQUESTS, 1, 100_000, 1_200)
export const protocolLimit = env => integer(env.CLOUD_DAILY_PROTOCOL, 1, 100_000, 2_000)
export const uploadLimit = env => integer(env.CLOUD_DAILY_UPLOADS ?? env.CLOUD_DAILY_REQUESTS, 1, 100_000, 8192)
// Three times the 138 MiB heavy-day estimate, rounded up to the next 64 MiB.
export const byteLimit = env => integer(env.CLOUD_DAILY_BYTES, 1, 2 ** 30, 448 << 20)
export const globalRequestLimit = (env, lane) => integer(
  {upload: env.CLOUD_GLOBAL_DAILY_UPLOADS ?? env.CLOUD_GLOBAL_DAILY_REQUESTS,
    read: env.CLOUD_GLOBAL_DAILY_QUESTIONS, protocol: env.CLOUD_GLOBAL_DAILY_PROTOCOL, status: env.CLOUD_GLOBAL_DAILY_STATUS}[lane],
  1, 100_000_000, {upload: 300_000, read: 36_000, protocol: 36_000, status: 120_000}[lane])
export const globalByteLimit = env => integer(env.CLOUD_GLOBAL_DAILY_BYTES, 1, 2 ** 40, 64 * 2 ** 30)

export function exemptAccounts(env) {
  const value = env.CLOUD_EXEMPT_ACCOUNTS
  return typeof value === 'string' ? value.split(',').map(id => id.trim()).filter(id => /^[\w-]{22}$/.test(id)) : []
}

export function integer(value, min, max, fallback) {
  const n = Number(value)
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

const fromBase64url = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))

export const random = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)))
export const digest = async value => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
const key = secret => crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify'])
export async function mac(secret, message) {
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), encoder.encode(message))))
}

export async function verifyMac(secret, message, signature) {
  if (!/^[\w-]{43}$/.test(signature)) return false
  const bytes = Uint8Array.from(atob(signature.replaceAll('-', '+').replaceAll('_', '/') + '='), c => c.charCodeAt(0))
  return base64url(bytes) === signature &&
    crypto.subtle.verify('HMAC', await key(secret), bytes, encoder.encode(message))
}

const idPattern = /^[A-Za-z0-9_-]{1,24}$/
const keyConfig = source => typeof source === 'string' ? {CLOUD_SIGNING_KEY: source} : source
export function signingKeys(source) {
  const env = keyConfig(source)
  const current = {id: env.CLOUD_SIGNING_KEY_ID ?? 'v1', secret: env.CLOUD_SIGNING_KEY}
  const previous = {id: env.CLOUD_PREVIOUS_SIGNING_KEY_ID, secret: env.CLOUD_PREVIOUS_SIGNING_KEY}
  const window = Date.parse(env.CLOUD_PREVIOUS_SIGNING_KEY_UNTIL ?? '')
  const usable = key => idPattern.test(key.id ?? '') && typeof key.secret === 'string' && key.secret.length >= 32
  if (!usable(current)) return []
  return usable(previous) && previous.id !== current.id && previous.secret !== current.secret && window > Date.now()
    ? [current, previous] : [current]
}

export async function sign(env, message) {
  const {id, secret} = signingKeys(env)[0]
  return id + '.' + await mac(secret, id + '.' + message)
}

export async function verifySignature(env, message, value) {
  const [first, second] = value.split('.')
  const entry = signingKeys(env).find(key => key.id === (second ? first : 'v1'))
  return !!entry && verifyMac(entry.secret, second ? first + '.' + message : message, second ?? first)
}

// Links about a second computer name accounts. They are encrypted and authenticated with a key of their own, so whoever
// sees one learns no account ID and cannot change one. The kind is part of the seal: a link does one thing only.
//   'add': the account that offers it and a random number. The account holds the expiry and single use.
//   'remove': the reading account, the account it reads and the number of that link. It ends with the link.
const computerKey = async secret => crypto.subtle.importKey('raw', fromBase64url(await mac(secret, 'computer-link')),
  'AES-GCM', false, ['encrypt', 'decrypt'])
const computerContext = (kind, origin, id) => encoder.encode(JSON.stringify(['computer', kind, origin, id]))
export async function sealComputer(env, origin, kind, ids) {
  const {id, secret} = signingKeys(env)[0]
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: computerContext(kind, origin, id)},
    await computerKey(secret), new Uint8Array(ids.flatMap(id => [...fromBase64url(id)])))
  return id + '.' + base64url(new Uint8Array([...iv, ...new Uint8Array(sealed)]))
}

export async function openComputer(env, origin, kind, value) {
  const [, id, body] = /^([\w-]{1,24})\.([\w-]{80}|[\w-]{102})$/.exec(value ?? '') ?? []
  const key = id && signingKeys(env).find(entry => entry.id === id)
  if (!key) return null
  const bytes = fromBase64url(body)
  try {
    const plain = new Uint8Array(await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes.subarray(0, 12),
      additionalData: computerContext(kind, origin, id)}, await computerKey(key.secret), bytes.subarray(12)))
    return Array.from({length: plain.length / 16}, (_, i) => base64url(plain.subarray(i * 16, (i + 1) * 16)))
  } catch { return null }
}

export async function credential(env, kind, account, grant = '-', parentHash, version) {
  const ring = signingKeys(env)
  const {id, secret} = ring.find(key => key.id === version) ?? ring[0]
  const nonce = parentHash ? await mac(secret, 'successor:' + kind + ':' + parentHash) : random()
  const body = [kind, account, grant, nonce, id].join('.')
  const value = body + '.' + await mac(secret, body)
  return {value, hash: await digest(value)}
}

export async function identify(env, kind, value) {
  if (typeof value !== 'string' || value.length > 200) return null
  const match = /^([ucra])\.([\w-]{22})\.(-|[\w-]{22})\.([\w-]{43})(?:\.([\w-]{1,24}))?\.([\w-]{43})$/.exec(value)
  if (!match || match[1] !== kind || (kind === 'u') !== (match[3] === '-')) return null
  const keys = signingKeys(env)
  const entry = keys.find(key => key.id === (match[5] ?? 'v1'))
  if (!entry || !await verifyMac(entry.secret, value.slice(0, value.lastIndexOf('.')), match[6])) return null
  return {account: match[2], grant: match[3], hash: await digest(value), keyId: entry.id, renew: !match[5] || entry !== keys[0]}
}

// The random credential itself is an ownership proof even after its signing key is retired.
export async function ownerProof(value) {
  if (typeof value !== 'string' || value.length > 200) return null
  const token = /^u\.([\w-]{22})\.-\.[\w-]{43}(?:\.[\w-]{1,24})?\.[\w-]{43}$/.exec(value)
  return token && {account: token[1], hash: await digest(value)}
}

export function clientNetwork(address) {
  if (typeof address !== 'string' || !/^[0-9a-f:.]{1,45}$/i.test(address)) return 'unknown'
  if (!address.includes(':')) {
    const octets = address.split('.')
    return octets.length === 4 && octets.every(part => /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255)
      ? address : 'unknown'
  }
  let ip
  try { ip = new URL('http://[' + address + ']').hostname.slice(1, -1) } catch { return 'unknown' }
  const [head, tail] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const expanded = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]
  if (expanded.slice(0, 5).every(word => word === '0') && expanded[5] === 'ffff') {
    return expanded.slice(6).flatMap(word => [parseInt(word, 16) >> 8, parseInt(word, 16) & 255]).join('.')
  }
  return expanded.slice(0, 4).join(':') + '::/64'
}

export function pairingCode() {
  let value = ''
  while (value.length < 8) {
    for (const byte of crypto.getRandomValues(new Uint8Array(12))) {
      if (byte >= 256 - 256 % alphabet.length) continue
      value += alphabet[byte % alphabet.length]
      if (value.length === 8) break
    }
  }
  return value
}

// Compares two short secrets without returning early on the first differing character.
export function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let difference = 0
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return difference === 0
}

// The operator's reviewer access: reusable pairing codes that only ever grant one configured account.
// CLOUD_REVIEW_CODE_2 lets a second directory get its own code without rotating the first.
// It is active only when the account and at least one code are set and well formed.
export function reviewAccess(env) {
  const codes = [env.CLOUD_REVIEW_CODE, env.CLOUD_REVIEW_CODE_2]
    .filter(code => typeof code === 'string' && pairingPattern.test(code))
  const account = typeof env.CLOUD_REVIEW_ACCOUNT === 'string' && /^[\w-]{22}$/.test(env.CLOUD_REVIEW_ACCOUNT)
    ? env.CLOUD_REVIEW_ACCOUNT : null
  return codes.length && account ? {codes, account} : null
}

export const parsePair = value => typeof value === 'string' && pairingPattern.test(value.trim().toUpperCase())
  ? value.trim().toUpperCase() : null
export const accountStub = (env, id) => env.ACCOUNTS.get(env.ACCOUNTS.idFromName(id))
export const registry = env => env.REGISTRY.get(env.REGISTRY.idFromName('cloud-control-v1'))

export class InputError extends Error {
  constructor(status) { super('Invalid request body'); this.status = status }
}

export async function boundedBody(request, limit) {
  if (Number(request.headers.get('Content-Length')) > limit) throw new InputError(413)
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        void reader.cancel().catch(() => {})
        throw new InputError(413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (chunks.length === 1) return chunks[0]
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

export async function bodyFields(request, format) {
  const mime = request.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase()
  if (mime !== format) throw new InputError(415)
  try {
    const body = decoder.decode(await boundedBody(request, 8192))
    if (format === 'application/json') {
      const data = JSON.parse(body)
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new InputError(400)
      return data
    }
    const pairs = new URLSearchParams(body)
    if (new Set(pairs.keys()).size !== pairs.size) throw new InputError(400)
    return Object.fromEntries(pairs)
  } catch (error) {
    throw error instanceof InputError ? error : new InputError(400)
  }
}

export const form = req => bodyFields(req, 'application/x-www-form-urlencoded')
export const bearer = req => /^Bearer ([^\s]+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1]
// Companions gzip uploads once Cloud advertises it. The decoded body keeps the same size limit.
export async function decodeUpload(encoding, wire, limit) {
  if (encoding === '' || encoding === 'identity') return wire
  if (encoding !== 'gzip') throw new InputError(415)
  // A runtime that already decoded the body leaves plain JSON behind.
  if (wire[0] !== 0x1f || wire[1] !== 0x8b) return wire
  try {
    return await boundedBody(new Response(new Blob([wire]).stream().pipeThrough(new DecompressionStream('gzip'))), limit)
  } catch (error) {
    throw error instanceof InputError ? error : new InputError(400)
  }
}
