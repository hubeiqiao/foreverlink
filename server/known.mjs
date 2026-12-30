import {readLayout} from './bag-layout.mjs'
import {compareInstants, inventoryCapture, mailboxCapture} from './live-tools.mjs'

const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null

// A total is a fact only when every part was read. value is null when one is missing, and missing says which.
// known is the sum of what was read, for an answer that says "at least".
export function sumKnown(parts) {
  const missing = Object.keys(parts).filter(name => !Number.isFinite(parts[name]))
  const read = Object.values(parts).filter(Number.isFinite)
  const known = read.length ? read.reduce((a, b) => a + b, 0) : null
  return {value: missing.length ? null : known, known, missing}
}

const count = states => Object.values(states ?? {}).reduce((sum, n) => sum + (Number(n) || 0), 0)

// The newest read of each place that is not from Syndicator.
function placeReads(snapshot, char, c, now) {
  const captures = Object.fromEntries(['bags', 'bank'].map(kind => {
    const capture = inventoryCapture(snapshot, char, c, kind, now)
    return [kind, capture && {counts: capture.counts, at: capture.meta.as_of, partial: capture.partial}]
  }))
  const mail = mailboxCapture(c, now)
  captures.mail = mail && {counts: mail.counts, at: mail.meta.as_of}
  const worn = Array.isArray(c?.sections?.equip?.data?.items)
    ? {rows: c.sections.equip.data.items.map(row => row?.[1]), at: iso(c.sections.equip.eventTime)}
    : Array.isArray(char?.equipment) ? {rows: char.equipment.map(row => row?.id), at: snapshot?.savedUTC?.[char.id.split('-')[0] + '-BagBrother'] ?? null} : null
  captures.equipped = worn && {counts: worn.rows.reduce((map, id) => map.set(id, (map.get(id) ?? 0) + 1), new Map()), at: worn.at}
  return captures
}

// Syndicator reads bags and worn gear at login. It lists a bank or a mailbox only after a visit.
const visitedPlaces = saved => new Set(['bags', 'equipped', ...Object.values(saved ?? {}).flatMap(Object.keys)])

// How many of one item the character has. Each place counts from its newest read: the live one, or the Syndicator
// save. {owned, atLeast, missing}: owned is null while a place that could hold more is unread, so 0 means that
// bags, bank and worn gear were all looked at. A visited mailbox adds its items. An unvisited one is not asked for.
// Addons before 0.4.83 leave out the key ring. For an item that can be on it (key, the default), not seeing it live then
// says nothing, and only Syndicator can answer 0. A later addon lists the key ring as a container of its own.
export function ownedCounter(snapshot, char, c, now) {
  const saved = char?.context?.bindings, savedAt = char?.context?.saved_at?.bindings ?? null
  const captures = placeReads(snapshot, char, c, now)
  const visited = visitedPlaces(saved), ringRead = readLayout(c?.sections?.bagLayout?.data?.slots)?.some(([bag]) => bag < 0)
  return (item, {key: onRing = true} = {}) => {
    const key = onRing && !ringRead
    const parts = {}
    let more = 0 // seen in a place that was only partly read
    for (const [place, capture] of Object.entries(captures)) {
      const fromSave = saved && visited.has(place) ? count(saved[item]?.[place]) : null
      const seen = capture?.counts.get(item) ?? 0
      const live = !capture || capture.partial || !seen && key && place === 'bags' ? null : seen
      const newer = live === null ? -1 : fromSave === null ? 1 : compareInstants(capture.at, savedAt)
      // Two reads of the same moment, or a key ring that only one of them sees: the one that found it is right.
      const both = live !== null && fromSave !== null && (newer === 0 || key && place === 'bags')
      const value = both ? Math.max(live, fromSave) : newer > 0 ? live : fromSave
      if (place !== 'mail' || value !== null) parts[place] = value
      if (value === null) more += seen
    }
    const {value, known, missing} = sumKnown(parts)
    return {owned: value, atLeast: (known ?? 0) + more || null, missing}
  }
}

// Units of each item that can be sold, with every place counted from its newest read. Only Syndicator tells bound from
// unbound, so a newer count keeps the bound share it saw. An item it never saw counts only when it cannot bind.
export function unboundStock(snapshot, char, c, now, neverBinds) {
  const saved = char?.context?.bindings, savedAt = char?.context?.saved_at?.bindings ?? null
  const visited = visitedPlaces(saved), captures = placeReads(snapshot, char, c, now)
  const newer = Object.entries(captures).filter(([place, capture]) => capture && !capture.partial &&
    (!visited.has(place) || (savedAt && compareInstants(capture.at, savedAt) > 0)))
  const replaced = new Set(newer.map(([place]) => place))
  const stock = new Map()
  for (const item of new Set([...Object.keys(saved ?? {}).map(Number), ...newer.flatMap(([, capture]) => [...capture.counts.keys()])])) {
    const places = Object.entries(saved?.[item] ?? {}), never = neverBinds(item)
    const bound = Object.fromEntries(places.map(([place, row]) => [place, (row.bound ?? 0) + (row.unknown ?? 0)]))
    const sum = rows => rows.reduce((total, [, row]) => total + (row.unbound ?? 0), 0)
    const unbound = sum(places), free = never || (unbound > 0 && !Object.values(bound).some(Boolean))
    let units = sum(places.filter(([place]) => !replaced.has(place)))
    for (const [place, {counts}] of newer) {
      const seen = counts.get(item) ?? 0
      // Putting an item on can bind it.
      units += place === 'equipped' && !never ? Math.min(seen, saved?.[item]?.equipped?.unbound ?? 0) : Math.max(0, seen - (never ? 0 : bound[place] ?? 0))
    }
    if (!free) units = Math.min(units, unbound)
    if (units > 0) stock.set(item, units)
  }
  return stock
}
