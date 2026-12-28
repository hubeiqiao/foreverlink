// Helpers timestamp saves in milliseconds and live documents in seconds. Some
// early saves use seconds. Keep the raw order separate from visible freshness.
export const generation = (d, kind) => Number.isSafeInteger(d?.generation) ? (d.generation < 1e11 ? d.generation * 1000 : d.generation)
  : Date.parse(kind === 'catalog' ? d?.as_of : Object.values(d?.savedUTC || {}).sort().at(-1)) || 0
export const latestAt = d => d?.updatedAt ?? d?.heartbeat?.at ?? 0

const skew = 60_000
// A Windows helper's clock moves in steps of about 16 ms, so an answer over the socket and the upload after it can carry
// the same time. Both show the same moment.
const twinWindow = 2_000
const recoveryWindow = 5 * 60_000 // One helper save-refresh interval.

// Older Cloud versions did not keep a per-document receipt. In that case
// require a recent game observation newer than the last trustworthy evidence.
function advanced(now, stamp, evidence, previous) {
  const floor = previous.reduce((at, time) => time > at && time <= now + skew ? time : at, 0)
  return stamp > floor && stamp <= now + skew && evidence > floor && evidence <= stamp &&
    evidence >= now - recoveryWindow
}

function observedAt(doc, kind) {
  if (kind === 'catalog') return Date.parse(doc.as_of)
  if (kind === 'market') {
    let newest = 0
    for (const scans of Object.values(doc.scans ?? {})) {
      for (const row of Object.values(scans)) newest = Math.max(newest, row.data?.at || 0)
    }
    return newest * 1000
  }
  const row = doc.characters?.[0]
  return Date.parse(doc.savedUTC?.[row?.id?.split('-')[0] + '-ForeverLink'] ?? row?.levelAt ?? row?.cashAt)
}

// uploadClock is Cloud-only metadata, stripped by the input projections. A fast
// helper still has a reliable ordering within its own clock. After a correction,
// compare to this stream's receipt and remember the displaced range for retries.
function order(doc, clock, kind, now, next, stored, legacyAdvanced) {
  const prior = clock?.stamp ?? stored
  const older = kind === 'live' ? 'older_capture' : 'older_generation'
  let retired = clock?.retired
  if (retired && retired[1] <= now) retired = undefined
  if (retired && next > now + skew && next >= retired[0] && next <= retired[1]) return older
  if (next === prior && clock) {
    if (kind === 'live' && clock.stamp && !(now - clock.received < twinWindow)) return older
    // An idempotent retry retains the original receipt, even across a cold start.
    doc.uploadClock = clock
    return
  }
  if (next < prior) {
    if (prior <= (clock?.received ?? now) + skew || next > now + skew) return older
    if (clock?.received != null) {
      // Both bounds matter once the wall clock starts catching up to an old
      // fast packet. Only a current upload can establish a clock correction.
      const receipt = next % 1000 === 0 ? Math.floor(clock.received / 1000) * 1000 : clock.received
      if (next < receipt || next < now - skew) return older
    } else if (!legacyAdvanced()) return 'future_record'
    retired = [clock?.first ?? prior, prior]
  }
  if (next > now) {
    const first = next < prior ? next : clock?.first ?? next
    doc.uploadClock = {stamp: next, received: now, first, ...(retired ? {retired} : {})}
  } else if (retired) doc.uploadClock = {retired}
}

// Preserve the age of a cached observation on a fast PC. Simply stamping every
// future scan with "now" would make the same unopened auction scan look new.
export function boundTime(time, stamp, received) {
  return time > received ? Math.max(0, Math.min(received, time - Math.max(0, stamp - received))) : time
}

export function boundSection(row, stamp, received) {
  for (const field of ['eventTime', 'lineTime', 'observedAt']) {
    if (row[field] > received) row[field] = boundTime(row[field], stamp, received)
  }
  if (row.data?.at > received) row.data.at = boundTime(row.data.at, stamp, received)
}

export function documentOrder(doc, previous, kind, receivedAt) {
  const now = Date.now(), next = generation(doc, kind)
  const rejected = order(doc, previous?.uploadClock, kind, now, next, generation(previous, kind), () =>
    advanced(now, next, observedAt(doc, kind), [receivedAt, observedAt(previous, kind)]))
  if (rejected) return rejected
  const receipt = doc.uploadClock?.received ?? now
  if (next > receipt && doc.generation != null) doc.generation = doc.generation < 1e11 ? Math.floor(receipt / 1000) : receipt
  const boundDate = (row, key) => {
    const at = Date.parse(row?.[key])
    if (at > receipt) row[key] = new Date(boundTime(at, next, receipt)).toISOString()
  }
  if (kind === 'market') {
    for (const scans of Object.values(doc.scans ?? {})) {
      for (const row of Object.values(scans)) boundSection(row, next / 1000, receipt / 1000)
    }
  } else if (kind === 'catalog') boundDate(doc, 'as_of')
  else {
    for (const key of Object.keys(doc.savedUTC ?? {})) boundDate(doc.savedUTC, key)
    for (const key of ['levelAt', 'cashAt']) boundDate(doc.characters?.[0], key)
  }
}

export function liveOrder(doc, previous, id, receivedAt) {
  const now = Date.now(), next = latestAt(doc) * 1000, stored = latestAt(previous) * 1000
  const clock = previous?.uploadClock ?? (previous?.helperAt ? {stamp: previous.helperAt * 1000, received: stored} : null)
  const rejected = order(doc, clock, 'live', now, next, stored, () => {
    const player = doc.characters[id]?.sections?.player
    const old = previous.characters?.[id]?.sections
    return doc.currentCharacter === id && player?.source === 'general.log' &&
      doc.heartbeat?.at * 1000 >= now - recoveryWindow && doc.heartbeat.at * 1000 <= next &&
      advanced(now, next, player.eventTime * 1000, [receivedAt, previous.heartbeat?.at * 1000,
        ...Object.values(old ?? {}).map(row => row.eventTime * 1000)])
  })
  if (rejected) return rejected
  // The second of two uploads from one moment keeps the first one's receipt, so it never looks newer.
  const received = (doc.uploadClock?.stamp === next ? doc.uploadClock.received : now) / 1000
  if (next > received * 1000) doc.updatedAt = received
  if (doc.heartbeat?.at > received) doc.heartbeat.at = received
  if (next > received * 1000) {
    for (const row of Object.values(doc.characters ?? {})) {
      for (const section of Object.values(row.sections ?? {})) boundSection(section, next / 1000, received)
      for (const tab of row.sections?.guildbank?.data?.tabs ?? []) tab.at = boundTime(tab.at, next / 1000, received)
      for (const recipe of Object.values(row.recipes ?? {})) boundSection(recipe, next / 1000, received)
    }
  }
}
