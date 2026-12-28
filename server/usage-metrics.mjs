import {metricRoute} from './tool-query.mjs'

export const dayMs = 86_400_000
export const usageDays = 30
export const usageObject = 'usage'
export const usageClass = 'CloudUsage'
export const utcDay = (now = Date.now()) => Math.floor(now / dayMs)
const utf8 = new TextEncoder()
export const byteLength = value => utf8.encode(value).byteLength

// What to add to the totals when an account asks something, given the last day it was counted. null: counted today
// already, or connected too long ago. Week 1 is days 7 to 13.
export function returnsToCount(connected, today, counted) {
  const n = today - connected, week = Math.floor(n / 7)
  if (!(n >= 0 && n < usageDays) || counted >= today) return null
  return [['day', n], ...(counted >= connected && Math.floor((counted - connected) / 7) === week ? [] : [['week', week]])]
}

export function clientFamily(name) {
  if (typeof name !== 'string') return 'other'
  if (/\b(?:chatgpt|openai)\b/i.test(name)) return 'chatgpt'
  if (/\b(?:claude|anthropic)\b/i.test(name)) return 'claude'
  // Coarse families only: the raw client name is never stored.
  if (/\bcursor\b/i.test(name)) return 'cursor'
  if (/\b(?:gemini|google)\b/i.test(name)) return 'gemini'
  if (/\b(?:mistral|le ?chat)\b/i.test(name)) return 'mistral'
  if (/\b(?:copilot|vs ?code|visual studio)\b/i.test(name)) return 'copilot'
  if (/\b(?:windsurf|codeium)\b/i.test(name)) return 'windsurf'
  if (/\bperplexity\b/i.test(name)) return 'perplexity'
  return 'other'
}

// Limit best-effort refusal telemetry without touching shared storage.
export function allowQuotaSample(samples, key, now = Date.now()) {
  const previous = samples.get(key)
  if (previous !== undefined && now - previous < 60_000) return false
  samples.delete(key)
  if (samples.size >= 1000) samples.delete(samples.keys().next().value)
  samples.set(key, now)
  return true
}

export function background(waitUntil, work) {
  const pending = Promise.resolve().then(work).catch(() => {})
  try { waitUntil?.(pending) } catch { /* The write must never affect the caller. */ }
  return pending
}

export async function accountHash(secret, account, purpose) {
  if (typeof secret !== 'string' || secret.length < 32) throw Error('Missing usage salt')
  const key = await crypto.subtle.importKey('raw', utf8.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign'])
  const hash = await crypto.subtle.sign('HMAC', key, utf8.encode(JSON.stringify(['foreverlink', purpose, account])))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

// Fixed labels only. Never store the error text, an argument name supplied by a client or its value.
function invalidReason(message = '') {
  if (message.startsWith('Unknown character id')) return 'character_id'
  if (message.startsWith('Unknown tool or view')) return 'tool_or_view'
  if (message.startsWith('Use the feedback')) return 'feedback'
  if (message.startsWith('Give a positive item')) return 'item'
  if (message.startsWith('Put the exact recipe')) return 'recipe'
  if (message.startsWith('Give one stat') || message.startsWith('stat applies')) return 'stat'
  if (message.startsWith('focus applies')) return 'focus'
  if (message.startsWith('Unsupported argument')) return 'extra_fields'
  return 'other'
}

export function startMetric(name, args, client, write, waitUntil) {
  if (!write) return undefined
  const start = performance.now()
  const day = utcDay()
  let timeout
  let pull
  return {
    // The helper missed the deadline. With a saved capture the player still got a dated answer.
    timedOut(saved = false) { timeout = saved ? 'saved' : 'timeout' },
    // The version shows whether late answers come from one helper release. It is counted without the account.
    pull({outcome, waitMs, helper}) {
      pull = {outcome, ...(helper && waitMs !== undefined && ['fresh', 'late', 'timeout'].includes(outcome) ? {helper} : {}), waited: waitMs !== undefined, bucket: waitMs === undefined ? 0 : latencyBucket(waitMs)}
    },
    finish(outcome, resultBytes = 0, message) {
      const row = {day, ...metricRoute(name, args), outcome: timeout && outcome === 'ok' ? timeout : outcome,
        ...(outcome === '-32602' ? {invalidReason: invalidReason(message)} : {}),
        durationMs: Math.max(0, Math.round(performance.now() - start)), resultBytes, client, ...(pull ? {pull} : {})}
      background(waitUntil, () => write(row))
    },
  }
}

export const outcomeOf = ({error, result}) => error ? String(error.code) : result?.isError ? 'tool_error' : 'ok'
export const timeoutError = error => ['TimeoutError', 'AbortError'].includes(error?.name) || error?.code === 'ETIMEDOUT'

// Fixed upper bounds in milliseconds, plus an overflow bucket.
export const latencyBuckets = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000]
export function latencyBucket(ms) {
  return latencyBuckets.find(bound => ms <= bound) ?? -1
}
