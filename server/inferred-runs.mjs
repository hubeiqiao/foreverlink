// The farm view treats ten quiet minutes as a break. Allow three such intervals
// between bosses (trash and recovery are often invisible), but only one outside.
import {outdoor, dropEvent} from './dungeon-events.mjs'
import {knownInstance, place, counter} from './recap-places.mjs'

const OUTSIDE = 600, HOUR = 3600
export const GAP = 3 * OUTSIDE
const spireWing = name => name === 'Upper Blackrock Spire' || name === 'Lower Blackrock Spire'
export const sameInstance = (a, b) => a === b || a === 'Blackrock Spire' && spireWing(b) || b === 'Blackrock Spire' && spireWing(a)
const identity = p => p.id > 0 ? p.id : p.name
const differentMode = (a, b) => ['difficulty', 'size'].some(k => a[k] > 0 && b[k] > 0 && a[k] !== b[k])

// Pair a start with at most one outcome. An interrupted start is still a pull,
// but neither a wipe nor a kill. Never replace a contradictory combat clock.
export function pairStarts(pulls, starts, sections, from) {
  const pending = new Map()
  const timeline = [...starts, ...pulls].sort((a, b) => a.at - b.at)
  for (const p of timeline) {
    const key = p.instance + '/' + identity(p)
    if (p.kind === 'start') {
      pending.set(key, p)
      continue
    }
    const start = pending.get(key)
    pending.delete(key)
    if (start && p.at - start.at <= GAP) {
      start.paired = true
      if (differentMode(start, p) || p.start != null && Math.abs(p.start - start.at) > 5) p.conflict = true
      p.name ??= start.name
      p.start ??= start.at
      p.size ??= start.size
      p.difficulty ??= start.difficulty
    }
    // The owner's meter carries no instance. Only use a uniquely matching placed outcome.
    const meter = sections.ownfights?.data?.fights?.filter(f => f.id === p.id && f.start >= from &&
      f.secs > 0 && Math.abs(f.start + f.secs - p.at) <= 5 && f.ok === p.success)
    if (meter?.length === 1 && p.start == null && !(p.difficulty && meter[0].diff !== p.difficulty)) {
      p.start = meter[0].start
      p.difficulty ??= meter[0].diff
    }
    if (p.start > p.at || p.start < from) p.conflict = true
  }
  return timeline.filter(p => !p.paired)
}

// An hourly total has no order within the hour. Only bridge a gap if even
// putting every unobserved second inside that gap leaves less than GAP unexplained.
function supportedHours(ledger) {
  const hours = new Map()
  for (const [hour, key, , active] of ledger?.rows ?? []) {
    if (!key.startsWith('i') || !active) continue
    const name = place(ledger.places?.[key])
    if (name) hours.set(hour + '/' + name, Math.max(hours.get(hour + '/' + name) ?? 0, active))
  }
  return (name, a, b) => {
    if (b - a > 2 * HOUR) return false
    let missing = b - a
    for (let h = Math.floor(a / HOUR); h * HOUR < b; h++) {
      const overlap = Math.min(b, (h + 1) * HOUR) - Math.max(a, h * HOUR)
      const active = hours.get(h + '/' + name) ?? 0
      if (active <= HOUR) missing -= Math.max(0, active + overlap - HOUR)
    }
    return missing < GAP
  }
}

export function inferRuns(pulls, events, windows, sections, from, now) {
  const runs = [], supported = supportedHours(sections.timeLedger?.data)
  const timeline = windows.map(v => ({at: v.enter, window: v}))
  const closed = windows.filter(v => v.closed)
  let tracker = 0
  for (const p of pulls) {
    // End timestamps are ordered. A tracker containing the outcome also owns
    // a pull whose clock precedes its entry. Never count that pull again.
    while (tracker < closed.length && closed[tracker].leave <= p.at) tracker++
    if (closed[tracker]?.enter <= p.at) continue
    const at = !p.conflict && p.start != null ? p.start : p.at
    timeline.push({at, pull: p})
  }
  for (const e of events) {
    if (['location', 'savedDeath', 'death', 'moneyLoot', 'loot'].includes(e.kind)) timeline.push({at: e.eventTime, event: e})
  }
  for (const s of [sections.pos, sections.player]) {
    if (!(s?.eventTime >= from && s.eventTime <= now)) continue
    const d = s.data, type = d.instanceType ?? d.instance?.type
    if (!['none', 'party', 'raid'].includes(type)) continue
    const instance = type === 'none' ? null : typeof d.instance === 'string' ? d.instance : d.instance?.name
    timeline.push({at: s.eventTime, event: {kind: 'location', data: {instance, zone: d.zone ?? d.map}}})
  }
  // A counter starts on the first observed corpse of that creature in a file.
  // Its cumulative drops and corpse count have no per-run timestamps.
  const ledger = sections.lootLedger?.data
  for (const [npc, , at] of ledger?.rows ?? []) {
    if (at >= from && at <= now && ledger.names?.[npc]) timeline.push({at, corpse: ledger.names[npc]})
  }
  let current, outside, open, trackerUntil = 0
  for (const {at, pull, event, window, corpse} of timeline.sort((a, b) => a.at - b.at)) {
    if (window) {
      current = null
      open = window.closed ? null : window
      if (window.closed) trackerUntil = Math.max(trackerUntil, window.leave)
      continue
    }
    if (at < trackerUntil) continue
    if (pull) {
      if (!knownInstance(pull.instance) || pull.conflict) { current = null; continue }
      if (current && (!sameInstance(pull.instance, current.instance) || differentMode(current, pull) ||
          current.killed.has(identity(pull)) || outside && at - outside >= OUTSIDE ||
          at - current.seen > GAP && !supported(current.instance, current.seen, at))) current = null
      if (!current) {
        current = {inferred: true, instance: pull.instance, first: at, seen: at, pulls: [], killed: new Set(), events: []}
        // An entry without an exit can still own a continuous chain of
        // fights. It proves no duration and must not earn a second count.
        if (open && sameInstance(open.instance, pull.instance) && at - open.enter <= GAP) current.entry = open
        open = null
        runs.push(current)
      }
      outside = null
      if (spireWing(pull.instance)) current.instance = pull.instance
      current.pulls.push(pull)
      current.seen = Math.max(current.seen, pull.at)
      if (pull.success) current.killed.add(identity(pull))
      if (pull.difficulty > 0) current.difficulty = pull.difficulty
      if (pull.size > 0) current.size = pull.size
      continue
    }
    if (!current) continue
    if (corpse) {
      const boss = counter(current.instance, corpse)
      if (boss && current.pulls.some(p => p.counter === boss && p.success && at >= p.at && at - p.at <= OUTSIDE)) {
        current.corpse = at
        current.seen = Math.max(current.seen, at)
      }
      continue
    }
    const {kind, data} = event
    if (kind === 'loot' && !dropEvent(event)) continue
    const name = place(data.instance)
    if (outdoor(name) || kind === 'location' && !name && data.zone) {
      outside ??= at
      continue
    }
    if (name && !sameInstance(name, current.instance)) {
      if (kind === 'location' || knownInstance(name)) current = null
      continue
    }
    if (outside && (!name || at - outside >= OUTSIDE)) {
      if (name) current = null
      continue
    }
    if (name) outside = null
    if (at - current.seen > GAP) continue
    if (kind !== 'location') current.events.push(event)
    if (name) current.seen = Math.max(current.seen, at)
  }
  for (const v of runs) {
    const first = v.pulls[0], last = v.pulls.findLast(p => p.success)
    v.events = v.events.filter(e => e.data.instance || e.eventTime <= v.pulls.at(-1).at)
    if (v.entry) continue
    // A missing first start is not permission to use the first kill as a pull.
    if (first.start != null && last?.at > first.start) {
      v.firstPull = first.start
      v.lastKill = last.at
      v.span = last.at - first.start
    }
    const ids = v.pulls.filter(p => p.success).map(p => p.id)
    if (v.span && v.pulls.at(-1).success && ids.every(n => n > 0) &&
        v.pulls.every(p => typeof p.success === 'boolean' && (p.difficulty > 0 || p.size > 0))) {
      v.route = JSON.stringify(['inferred', v.instance, v.difficulty, v.size, ids])
    }
  }
  return runs
}
