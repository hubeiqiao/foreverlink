// Sample the observer separately from the hidden buyers. The same event always has the same
// visibility when replayed tomorrow, and changing the policy cannot advance the market RNG.
import {day} from './engine.mjs'

export const modes = ['perfect', 'last', 'mail', 'mixed']
export function draw(seed, item, at, house) {
  let x = Math.imul(seed, 16777619) ^ item ^ at ^ (house === 'neutral' ? 8171 : 0)
  x = Math.imul(x ^ (x >>> 16), 2246822507)
  return ((x ^ (x >>> 13)) >>> 0) / 2 ** 32
}

export function observe(events, mode, seed) {
  const results = [], postings = {}
  for (const {postedAt, offered, seenListedAt, ...r} of events) {
    const u = draw(seed, r.item, r.at, r.house)
    const start = postedAt ?? seenListedAt
    const partial = offered > r.quantity
    if (mode === 'mixed' && u < 0.2) continue
    if (mode === 'perfect' || (mode === 'mixed' && u > 0.8)) {
      if (r.gross && start) {
        const posts = postings[r.item] ??= []
        if (!posts.some(([at]) => at === start)) posts.push([start, r.gross / r.quantity, offered ?? r.quantity])
      }
      if (mode === 'perfect' && start) r.seenListedAt = start
    }
    if (mode === 'last' || (mode === 'mixed' && u > 0.5 && !partial))
      r.seenListedAt = Math.max(start ?? r.at - day, r.at - (u < 0.5 ? 300 : 1200))
    if (mode === 'mixed' && partial && r.quantity >= 2 && r.gross) {
      // Two partial invoices share the same observation time, with no equal-size original lot.
      const n = Math.floor(r.quantity / 2), gross = Math.round(n * r.gross / r.quantity)
      results.push({...r, quantity: n, gross}, {...r, quantity: r.quantity - n, gross: r.gross - gross})
    } else results.push(r)
  }
  return {results, postings}
}
