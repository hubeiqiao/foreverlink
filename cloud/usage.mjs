import {DurableObject} from 'cloudflare:workers'
import {accountHash, dayMs, usageObject, utcDay} from '../server/usage-metrics.mjs'
import {UsageStore} from '../server/usage-store.mjs'

export const usageStub = env => env.USAGE.get(env.USAGE.idFromName(usageObject))

export function usageWriter(env, account, feedback = false) {
  return async row => {
    const purpose = feedback ? 'feedback' : `usage:${row.day}`
    const hash = await accountHash(env.CLOUD_USAGE_SALT ?? env.CLOUD_SIGNING_KEY, account, purpose)
    const stub = usageStub(env)
    if (feedback) await stub.saveFeedback(row, hash)
    else await stub.recordCall({...row, pull: row.pull ?? {waited: false, outcome: '-', bucket: 0}}, hash)
  }
}

// A distinct daily salt keeps upload counters separate from questions and feedback.
const uploadHash = (env, identity, day) => accountHash(env.CLOUD_USAGE_SALT ?? env.CLOUD_SIGNING_KEY, identity, 'uploads:' + day)

export async function recordUpload(env, identity, kind, bytes = 0, day = utcDay()) {
  const hash = await uploadHash(env, identity, day)
  await usageStub(env).recordUpload({day, kind, bytes}, hash)
}

// Another salt per day, so one account's suggestions cannot be followed from day to day.
export async function recordHints(env, identity, rows, today = utcDay()) {
  const kept = rows.filter(([day]) => day > today - 7 && day <= today + 1)
  if (!kept.length) return
  await usageStub(env).recordHints(await Promise.all(kept.map(async ([day, kind, shown, opened]) => ({day, kind, shown, opened,
    hash: await accountHash(env.CLOUD_USAGE_SALT ?? env.CLOUD_SIGNING_KEY, identity, 'hints:' + day)}))))
}

// No account ID and no hash: only the day of the first connection and what to add one to.
export const recordReturns = (env, connected, rows) => usageStub(env).recordReturns(connected, rows)

// Best-effort carry-in for accounts already playing when the pacer ships.
export async function earlierHelperBytes(env, identity, day) {
  return usageStub(env).helperBytes(day, await uploadHash(env, identity, day))
}

export class CloudUsage extends DurableObject {
  #store = new UsageStore(this.ctx.storage)
  #day

  async #retain() {
    const today = utcDay()
    if (this.#day === today) return
    this.#store.prune()
    await this.ctx.storage.setAlarm((today + 1) * dayMs)
    this.#day = today
  }

  async recordCall(row, hash) {
    await this.#retain()
    this.#store.record(row, hash)
  }

  async recordUpload(row, hash) {
    await this.#retain()
    this.#store.recordUpload(row, hash)
  }

  async recordHints(rows) {
    await this.#retain()
    this.#store.recordHints(rows)
  }

  async recordReturns(connected, rows) {
    await this.#retain()
    this.#store.recordReturns(connected, rows)
  }

  helperBytes(day, hash) {
    return this.ctx.storage.sql.exec(`SELECT live_bytes + market_bytes + combat_bytes AS bytes
      FROM daily_uploads WHERE day = ? AND account_hash = ?`, day, hash).toArray()[0]?.bytes ?? 0
  }

  async saveFeedback(row, hash) {
    await this.#retain()
    this.#store.save(row, hash)
  }

  async alarm() {
    this.#day = undefined
    await this.#retain()
  }
}
