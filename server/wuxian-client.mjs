import {AUCTION_DAY, AUCTION_HOUR, readAuctionText} from './public-auctions.mjs'
import {USER_AGENT} from './reference-prices.mjs'

export const WUXIAN_ORIGIN = 'https://wuxianwow.com'
export const WUXIAN_SOURCE = '无限图鉴 wuxianwow.com'
export const wuxianDay = now => Math.floor((now + 8 * AUCTION_HOUR) / AUCTION_DAY)

const dailyRequests = 300
// Each of the 12 professions needs one guide read a day. Other lookups leave room for them.
const guideRequests = 12
// Auction quotes change with every snapshot and can use a whole day's budget. Recipe pages are kept
// for 30 days, so a small share is enough to keep them answering until midnight.
export const recipeShare = 80
// Why the last read found nothing, with the time a new request can be made.
export function wuxianBlock(kv, now) {
  const used = kv.get('budget'), day = wuxianDay(now), retryAt = kv.get('retryAt') ?? 0
  if (used?.day === day && used.count >= dailyRequests) return {reason: 'daily_limit', retryAt: (day + 1) * AUCTION_DAY - 8 * AUCTION_HOUR}
  return retryAt > now ? {reason: 'rate_limited', retryAt} : {reason: 'request_failed'}
}

export function reserveWuxianRequest(kv, now, permit, keep = guideRequests) {
  const day = wuxianDay(now)
  const used = kv.get('budget')
  const count = used?.day === day ? used.count : 0
  if (!permit.remaining || count >= dailyRequests - keep || (kv.get('retryAt') ?? 0) > now) return false
  permit.remaining--
  kv.put('budget', {day, count: count + 1})
  return true
}

export async function readWuxian(path, request, fetchImpl = (...args) => fetch(...args)) {
  const response = await fetchImpl(WUXIAN_ORIGIN + path, {
    redirect: 'manual', signal: AbortSignal.timeout(4500),
    ...request, headers: {'User-Agent': USER_AGENT, ...request?.headers},
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw Object.assign(Error('Wuxian request failed'), {status: response.status})
  }
  return {text: await readAuctionText(response, 512 << 10), type: response.headers.get('Content-Type')}
}

export async function readWuxianTool(name, args, fetchImpl) {
  const {text, type} = await readWuxian('/mcp', {method: 'POST',
    headers: {'Content-Type': 'application/json', Accept: 'application/json, text/event-stream'},
    body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}})}, fetchImpl)
  let reply
  if (type?.startsWith('text/event-stream')) {
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart())
      if (!data.length) continue
      const message = JSON.parse(data.join('\n'))
      if (message.id === 1) { reply = message; break }
    }
  } else reply = JSON.parse(text)
  const part = reply?.result?.content?.find(part => part.type === 'text')
  if (reply?.jsonrpc !== '2.0' || reply.id !== 1 || reply.error || reply.result?.isError || typeof part?.text !== 'string') {
    throw Error('Invalid Wuxian tool response')
  }
  // fetch with format=markdown returns a raw text block. The index tools return JSON.
  if (name === 'fetch' && args.format === 'markdown') return part.text
  return JSON.parse(part.text)
}
