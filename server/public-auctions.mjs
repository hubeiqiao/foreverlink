// WoW Forever's undocumented Game Data endpoints. Only Normal is used for the URL:
// the ruleset in the path does not filter the house index or identify a listing's ruleset.
export const AUCTION_HOUR = 3600_000
export const AUCTION_DAY = 24 * AUCTION_HOUR
export const AUCTION_STALE = 3 * AUCTION_HOUR
export const AUCTION_MAX_AGE = 48 * AUCTION_HOUR
export const AUCTION_ROW_BYTES = 1_800_000
export const AUCTION_ITEM_LIMIT = 16
export const DEFAULT_AUCTION_RULESET = 'normal'
export const PUBLIC_AUCTION_SOURCE = 'Blizzard Game Data API'
export const PUBLIC_AUCTION_CREDIT = 'Auction data from Blizzard Game Data API'
export const publicAuctionTools = new Set(['price', 'price_history', 'craft_plan', 'vendor_flips', 'inventory_lookup'])
const regions = new Set(['us', 'eu', 'kr', 'tw'])
const minimumTimeLeft = new Map([['SHORT', 0], ['MEDIUM', AUCTION_HOUR / 2], ['LONG', 2 * AUCTION_HOUR], ['VERY_LONG', 12 * AUCTION_HOUR]])
const rulesetNames = new Map([['normal', 'normal'], ['pve', 'normal'], ['pvp', 'pvp'], ['hardcore', 'hardcore'],
  ['rp', 'rp'], ['roleplay', 'rp'], ['rp pvp', 'rp-pvp'], ['roleplay pvp', 'rp-pvp']])
// Validated by index name. These IDs were identified for EU in Blizzard's API discussion #60822.
const euHouses = new Map([
  [110, 'pvp/alliance'], [113, 'pvp/horde'], [116, 'pvp/neutral'],
  [111, 'normal/alliance'], [114, 'normal/horde'], [117, 'normal/neutral'],
  [112, 'hardcore/alliance'], [115, 'hardcore/horde'], [118, 'hardcore/neutral'],
  [119, 'rp/alliance'], [120, 'rp/horde'], [121, 'rp/neutral'],
  [123, 'rp-pvp/alliance'], [124, 'rp-pvp/horde'], [125, 'rp-pvp/neutral'],
])
const names = {alliance: 'Alliance', horde: 'Horde', neutral: 'Blackwater (neutral)'}
const rulesets = {normal: 'Normal', pvp: 'PvP', hardcore: 'Hardcore', rp: 'RP', 'rp-pvp': 'RP-PvP'}
const encoder = new TextEncoder()
const validId = n => Number.isSafeInteger(n) && n > 0
export const validAuctionItem = n => validId(n) && n < 1e9
export const hasAuctionCredentials = env => Boolean(env.BLIZZARD_CLIENT_ID && env.BLIZZARD_CLIENT_SECRET)

async function readJson(response, maxBytes) {
  if (Number(response.headers.get('Content-Length')) > maxBytes) {
    await response.body?.cancel()
    throw Error('Blizzard response too large')
  }
  const reader = response.body?.getReader()
  if (!reader) throw Error('Missing Blizzard response')
  const decoder = new TextDecoder('utf-8', {fatal: true})
  const parts = []
  let size = 0
  try {
    for (;;) {
      const {value, done} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) throw Error('Blizzard response too large')
      parts.push(decoder.decode(value, {stream: true}))
    }
    parts.push(decoder.decode())
    return JSON.parse(parts.join(''))
  } catch {
    await reader.cancel().catch(() => {})
    throw Error('Invalid Blizzard response')
  } finally {
    reader.releaseLock()
  }
}

export function auctionClient(env, fetchImpl = (...args) => fetch(...args), clock = Date.now) {
  if (!hasAuctionCredentials(env)) return null
  let held
  const token = async () => {
    if (held?.expires > clock()) return held.value
    const response = await fetchImpl('https://oauth.battle.net/token', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20_000),
      headers: {Authorization: 'Basic ' + btoa(env.BLIZZARD_CLIENT_ID + ':' + env.BLIZZARD_CLIENT_SECRET),
        'Content-Type': 'application/x-www-form-urlencoded'},
      body: 'grant_type=client_credentials',
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw Error('Blizzard authentication failed')
    }
    const data = await readJson(response, 16 * 1024)
    if (typeof data?.access_token !== 'string' || !/^[\w.~+\/-]{1,4096}=*$/.test(data.access_token) ||
        !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw Error('Invalid Blizzard token response')
    const lifetime = Math.min(data.expires_in, 86_400) * 1000
    held = {value: data.access_token, expires: clock() + lifetime - Math.min(60_000, lifetime / 10)}
    return held.value
  }
  return {token, invalidate: () => { held = null }}
}

export async function fetchAuctionData(region, access, houseId = null, modifiedAt = null, fetchImpl = (...args) => fetch(...args)) {
  if (!regions.has(region) || (houseId !== null && !validId(houseId))) throw Error('Unknown auction house')
  const url = `https://${region}.api.blizzard.com/data/wow/ruleset/2/auctions/${houseId ?? ''}?namespace=dynamic-forever-${region}&locale=en_US`
  const response = await fetchImpl(url, {redirect: 'manual', signal: AbortSignal.timeout(25_000),
    headers: {Authorization: 'Bearer ' + access, Accept: 'application/json',
      ...(modifiedAt ? {'If-Modified-Since': new Date(modifiedAt).toUTCString()} : {})}})
  if (response.status === 304 && modifiedAt) return {unchanged: true}
  if (!response.ok) {
    await response.body?.cancel()
    return {status: response.status}
  }
  const modified = Date.parse(response.headers.get('Last-Modified'))
  return {doc: await readJson(response, houseId === null ? 256 << 10 : 16 << 20),
    modifiedAt: Number.isFinite(modified) && modified > 0 ? modified : null}
}

function indexName(value) {
  const raw = typeof value === 'string' ? value : value?.en_US ?? value?.en_GB
  if (typeof raw !== 'string' || raw.length > 120) return null
  const name = raw.toLowerCase().replace(/[^a-z]+/g, ' ').trim()
  const match = /\b(alliance|horde|blackwater(?: neutral)?|neutral blackwater)(?: auction house)?\b/.exec(name)
  if (!match) return null
  const rest = (name.slice(0, match.index) + ' ' + name.slice(match.index + match[0].length)).trim()
  const ruleset = rulesetNames.get(rest)
  if (rest && !ruleset) return null
  const side = match[1].includes('blackwater') ? 'neutral' : match[1]
  return {side, ruleset}
}

export function parseAuctionIndex(region, doc) {
  if (!Array.isArray(doc?.auctions) || !doc.auctions.length || doc.auctions.length > 100) {
    throw Error('Invalid Blizzard auction index')
  }
  const ids = new Set()
  const candidates = new Map()
  let recognized = 0
  for (const entry of doc.auctions) {
    if (!validId(entry?.id) || ids.has(entry.id)) throw Error('Invalid Blizzard auction house ID')
    ids.add(entry.id)
    const name = indexName(entry.name)
    if (!name) continue
    recognized++
    const known = region === 'eu' ? euHouses.get(entry.id) : null
    const key = name.ruleset ? name.ruleset + '/' + name.side : known?.endsWith('/' + name.side) ? known : null
    if (!key) continue
    const rank = name.ruleset ? 2 : 1
    const before = candidates.get(key)
    if (!before || rank > before.rank) candidates.set(key, {id: entry.id, rank})
    else if (rank === before.rank) before.id = null
  }
  if (!recognized) throw Error('Unrecognized Blizzard auction house names')
  return Object.fromEntries([...candidates].filter(([, row]) => row.id !== null).map(([key, row]) => [key, row.id]))
}

export function auctionDemand(region, faction) {
  const area = typeof region === 'string' ? region.toLowerCase() : null
  if (!regions.has(area)) return []
  const side = typeof faction === 'string' ? faction.toLowerCase() : null
  const prefix = area + '/' + DEFAULT_AUCTION_RULESET + '/'
  return [...(side === 'alliance' || side === 'horde' ? [prefix + side] : []), prefix + 'neutral']
}

export function auctionSlot(key) {
  const [region, ruleset, side, extra] = typeof key === 'string' ? key.split('/') : []
  if (extra !== undefined || !regions.has(region) || !Object.hasOwn(rulesets, ruleset) || !Object.hasOwn(names, side)) return null
  return {region, ruleset, side, house: side === 'neutral' ? 'neutral' : 'faction',
    label: names[side] + ' · ' + rulesets[ruleset] + (ruleset === DEFAULT_AUCTION_RULESET ? ' (assumed)' : '')}
}

export function auctionTargets(rows, now) {
  return rows.filter(row => row.demandAt > now - AUCTION_MAX_AGE &&
    (row.retryAt ?? 0) <= now && (row.triedAt ?? 0) <= now - AUCTION_HOUR)
    .sort((a, b) => (a.triedAt ?? 0) - (b.triedAt ?? 0) || b.demandAt - a.demandAt || a.key.localeCompare(b.key)).slice(0, 8)
}

export function parseAuctionListings(doc, houseId) {
  if (doc?.id !== houseId || !Array.isArray(doc.auctions) || doc.auctions.length > 100_000) {
    throw Error('Invalid Blizzard auction snapshot')
  }
  const seen = new Set()
  return doc.auctions.map(row => {
    const {id, item, quantity, unit_price, buyout, bid, time_left} = row ?? {}
    if (!validId(id) || seen.has(id) || !validAuctionItem(item?.id) || !validId(quantity) || quantity > 1e9 ||
        !minimumTimeLeft.has(time_left)) throw Error('Invalid Blizzard auction row')
    const unitPrice = validId(unit_price) ? unit_price : validId(buyout) ? buyout / quantity : null
    if (unitPrice === null && !validId(bid)) throw Error('Invalid Blizzard auction price')
    seen.add(id)
    return [id, item.id, quantity, unitPrice, minimumTimeLeft.get(time_left)]
  })
}

// The diff cache retains an opaque join key, item, quantity and lower bound on time left.
// The salt is private to a house object. Raw auction IDs and seller fields never reach storage.
async function auctionFingerprint(salt, id) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(salt + ':' + id))
  return btoa(String.fromCharCode(...new Uint8Array(digest, 0, 12)))
}

export async function summarizeAuctions(rows, previous, elapsed, salt) {
  const items = new Map(), active = new Set(), diffRows = []
  for (let start = 0; start < rows.length; start += 512) {
    const batch = rows.slice(start, start + 512)
    const keys = await Promise.all(batch.map(([id]) => auctionFingerprint(salt, id)))
    for (const [i, [, item, quantity, price, expiry]] of batch.entries()) {
      const key = keys[i]
      active.add(key)
      if (expiry > 0) diffRows.push([key, item, quantity, expiry])
      if (!items.has(item)) items.set(item, {quantity: 0, count: 0, priced: []})
      const summary = items.get(item)
      summary.quantity += quantity
      summary.count++
      if (price !== null) summary.priced.push([price, quantity])
    }
  }
  const comparable = elapsed > 0 && elapsed <= 2 * AUCTION_HOUR
  const removed = new Map()
  if (comparable) for (const [key, item, quantity, expiry] of previous) {
    if (expiry > elapsed && !active.has(key)) removed.set(item, (removed.get(item) ?? 0) + quantity)
  }
  const summaries = new Map()
  for (const [item, {quantity, count, priced}] of items) {
    priced.sort((a, b) => a[0] - b[0])
    const volume = priced.reduce((sum, [, amount]) => sum + amount, 0)
    let cumulative = 0, p25 = null, median = null
    for (const [price, amount] of priced) {
      cumulative += amount
      if (p25 === null && cumulative >= volume / 4) p25 = price
      if (cumulative >= volume / 2) { median = price; break }
    }
    summaries.set(item, [priced[0]?.[0] ?? null, p25, median, quantity, count, comparable ? removed.get(item) ?? 0 : null])
  }
  for (const [item, quantity] of removed) if (!summaries.has(item)) summaries.set(item, [null, null, null, 0, 0, quantity])
  return {items: summaries, diffRows}
}

export function unpackAuctionSummary([minUnitPrice, p25, median, totalQuantity, listingCount, removedQuantity]) {
  return {minUnitPrice, p25, median, totalQuantity, listingCount, removedQuantity}
}

// Only normalized numbers, null and ASCII fingerprints enter these rows, so chars equal UTF-8 bytes.
export function packAuctionRows(rows, maxRows) {
  const shards = []
  let chunk = [], size = 2, first, last
  const finish = () => { shards.push({first, last, json: '[' + chunk.join(',') + ']'}) }
  for (const row of rows) {
    const packed = JSON.stringify(row)
    const bytes = packed.length + 1
    if (bytes + 2 > AUCTION_ROW_BYTES) throw Error('Auction row exceeds storage limit')
    if (chunk.length >= maxRows || size + bytes > AUCTION_ROW_BYTES) {
      finish()
      chunk = []
      size = 2
    }
    if (!chunk.length) first = row[0]
    last = row[0]
    chunk.push(packed)
    size += bytes
  }
  if (chunk.length) finish()
  return shards
}
