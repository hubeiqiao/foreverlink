import {day, rateLimited} from './protocol.mjs'
import {companionReleaseVersion} from '../server/live-schema.mjs'

// 0.4.9–45 count successful live HTTP bodies locally. Leave a MiB for the
// expedited game-close capture and its last market, even on exempt accounts.
const MiB = 1 << 20
const regular = 11 * MiB
const hard = 12 * MiB

// Only a live heartbeat identifies the uploader. Market and combat PUTs have
// no version. Before 0.4.15, gzip negotiation and checkpoints distinguish the
// capped releases from 0.4.2–8. Count the first plain PUT before negotiation.
export function helperKind(heartbeat, capable) {
  const version = companionReleaseVersion(heartbeat?.companionVersion)
  if (version) {
    const [major, minor, patch] = version.split('.').map(Number)
    if (major || minor !== 4 || patch < 9 || patch > 45) return 'uncapped'
    return patch < 26 ? 'early' : 'capped'
  }
  if (typeof heartbeat?.gameRunning === 'boolean') return capable ? 'early' : 'plain'
}

// From 0.4.36 a live_interval wait holds back only /live. Earlier helpers pause every
// endpoint, including the save that ends a character switch, so they keep the plain 409.
const spaced = value => {
  const version = companionReleaseVersion(value)
  if (!version) return false
  const [major, minor, patch] = version.split('.').map(Number)
  return major > 0 || minor > 4 || (minor === 4 && patch >= 36)
}

// A restarted helper owes a full capture and resends a refused one on every log line. That
// exhausts the burst allowance, whose 429 pauses its saves too. Returns the seconds to
// wait, or 0 for a permanent refusal. Slow down after five minutes unless the player is asking.
export function refusalDelay(usage, heartbeat, reason, now) {
  const prior = usage.liveRefusal
  const repeated = prior?.reason === reason && now - prior.at < 5 * 60_000
  const since = repeated ? prior.since : now
  usage.liveRefusal = {reason, since, at: now}
  // One capture that lost a race is ordinary. The next one usually succeeds.
  const lasting = repeated || reason === 'different_character' || reason === 'identity_conflict'
  if (!lasting || !spaced(heartbeat?.companionVersion)) return 0
  if (now - since < 5 * 60_000) return 15
  return now - (usage.lastQuestion ?? 0) <= 15 * 60_000 ? 30 : 60
}

export function helperDelay(usage, path, {size, kind, final}, now, connected) {
  if (kind !== 'capped' && kind !== 'early') return
  const reset = (usage.day + 1) * day
  const {bytes = 0, nextMarket = 0, closedAt = 0} = usage.helperBudget ?? {}
  const market = path === '/live/market'
  const projected = bytes + size
  let due = now
  if (projected >= hard) due = reset
  else if (!final && !(market && closedAt && now - closedAt < 60_000)) {
    if (market) {
      due = projected > regular ? reset : nextMarket
    } else {
      // A disconnected helper can spend the whole allowance on checkpoints
      // alone. Release background capacity through UTC midnight, leaving room
      // for a market after /live. Compact fight batches get another 512 KiB.
      const requested = usage.lastQuestion > (usage.lastLive ?? 0) && now - usage.lastQuestion <= 15 * 60_000
      const burst = (path === '/live/combat' || requested ? 4.5 : 4) * MiB
      due = reset - day + day * (projected - burst) / (6.5 * MiB)
    }
  }
  // A market refusal also pauses other HTTP endpoints. Let the helper check
  // in at least as often as the idle checkpoint or disconnected status poll.
  // The next market deadline stays fixed across these shorter waits.
  const wait = Math.min(connected ? 600 : 120, Math.ceil((Math.min(reset, due) - now) / 1000))
  if (wait > 0) return rateLimited(path === '/live' ? 'live_interval' : 'helper_interval',
    'Allow time for the next helper upload.', wait, {'X-Cloud-Quota-Lane': 'upload'})
}

// Call only after durable acceptance, inside the account's admission gate.
export function recordHelperUpload(usage, path, size, final, now) {
  const budget = usage.helperBudget ??= {bytes: 0}
  budget.bytes += size
  if (path === '/live') budget.closedAt = final ? now : 0
  if (path !== '/live/market') return
  budget.closedAt = 0
  // Start unrestricted. As the tally grows, spread the affordable scans
  // over the remaining day. A rejection must never push this deadline out.
  const pressure = Math.max(0, Math.min(1, (budget.bytes - 2 * MiB) / (2 * MiB)))
  const available = Math.max(size, (regular - budget.bytes) * 0.75)
  budget.nextMarket = now + pressure * ((usage.day + 1) * day - now) * size / available
}
