import {DurableObject} from 'cloudflare:workers'
import {
  AUCTION_DAY, AUCTION_HOUR, AUCTION_ITEM_LIMIT, AUCTION_MATCH_LIMIT, AUCTION_MAX_AGE, AUCTION_RETRY, AUCTION_STALE, SELL_ITEM_LIMIT, addRemoval,
  auctionCandidateKeys, auctionClient, auctionFailure, auctionSlot, auctionTargets,
  fetchAuctionData, hasAuctionCredentials, packAuctionRows, parseAuctionIndex,
  rollupAuctionDay, summarizeAuctions, validAuctionItem,
} from '../server/public-auctions.mjs'
import {WuxianAuctionCache} from '../server/wuxian-auctions.mjs'
import {WuxianRecipeCache} from '../server/wuxian-recipes.mjs'

const indexInterval = AUCTION_DAY
const historyHours = 24
const demandInterval = 5 * 60_000
const indexKey = region => 'market-index:' + region
const emptyRun = () => ({attempted: 0, refreshed: 0, unchanged: 0, failed: 0, unmapped: 0,
  oldestAgeMinutes: null, newestAgeMinutes: null, failures: []})
export const cnAuctionsEnabled = env => env.CLOUD_ENABLED === '1' && Boolean(env.PUBLIC_AUCTIONS)
export const publicAuctionsEnabled = env => cnAuctionsEnabled(env) && hasAuctionCredentials(env)
export const auctionCoordinator = env => env.PUBLIC_AUCTIONS.get(env.PUBLIC_AUCTIONS.idFromName('demand'))
export const cnAuctionCoordinator = env => env.PUBLIC_AUCTIONS.get(env.PUBLIC_AUCTIONS.idFromName('wuxian-auctions'))

// One coordinator holds only shared demand and discovery state. Each region/house has an independent
// object so reading or refreshing one large house does not read another's history.
export class PublicAuctionMarket extends DurableObject {
  #client
  #cron
  #cn
  #recipes
  #historySql
  #dayLeft

  #wuxian() { return this.#cn ??= new WuxianAuctionCache(this.ctx.storage.kv) }

  foreverRecipe(request) {
    this.#recipes ??= new WuxianRecipeCache(this.ctx.storage.kv)
    return this.#recipes.resolve(request, pending => this.ctx.waitUntil(pending))
  }

  cnMarket(key, items, scan, requestLimit) {
    return cnAuctionsEnabled(this.env) ? this.#wuxian().market(key, items, scan, requestLimit) : null
  }

  cnCachedMarket(key, items, selected = false, gear = false) {
    if (!cnAuctionsEnabled(this.env)) return null
    const provider = this.#wuxian()
    if (gear) return provider.cachedGear(key, items)
    return selected ? provider.selectMarket(key, items) : provider.cachedMarket(key, items)
  }

  runCnCron(now = Date.now()) {
    return cnAuctionsEnabled(this.env) ? this.#wuxian().runCron(now) : null
  }

  #house(region, id) {
    const binding = this.env.PUBLIC_AUCTIONS
    return binding.get(binding.idFromName(`house:${region}:${id}`))
  }

  async market(keys, items, days, mode = false) {
    if (!publicAuctionsEnabled(this.env)) return []
    const {kv} = this.ctx.storage
    const now = Date.now()
    const reads = []
    for (const key of new Set(keys.slice(0, 2))) {
      const slot = auctionSlot(key)
      if (!slot) continue
      const stored = 'd:' + key
      const old = kv.get(stored)
      const mapping = kv.get(indexKey(slot.region))?.houses
      const id = mapping?.[slot.ruleset + '/' + slot.side] ?? null
      if (!(old?.demandAt > now - demandInterval)) kv.put(stored, {...old, demandAt: now, id})
      if (id && items.length) reads.push(this.#house(slot.region, id).quotes(items, days, now, mode)
        .then(quotes => quotes && {...slot, ...quotes, ...(old?.failure ? {refreshFailure: old.failure} : {})})
        // A house that could not be read now is different from one without a snapshot.
        .catch(() => ({key, unread: true})))
    }
    return (await Promise.all(reads)).filter(Boolean)
  }

  async candidates(fallback, items, at) {
    const now = Date.now()
    const slot = auctionSlot(fallback)
    if (!slot || !publicAuctionsEnabled(this.env) || !(at <= now && at > now - AUCTION_STALE)) return null
    const {kv} = this.ctx.storage
    const mapping = kv.get(indexKey(slot.region))?.houses
    const probes = []
    for (const key of auctionCandidateKeys(fallback)) {
      const id = mapping?.[key.slice(slot.region.length + 1)]
      if (mapping && !id) continue
      const name = 'd:' + key
      const old = kv.get(name)
      // Probe each candidate for this scan window. Only the selected house gets ongoing demand.
      if (!(old?.probeAt >= at)) kv.put(name, {...old, probeAt: at})
      if (id) probes.push(this.#house(slot.region, id).sample(items, at).then(row => row && {...row, key})
        .catch(() => null).then(row => row ?? {key, missing: true}))
    }
    if (!mapping) return null
    // A house that is unread or stale is reported as missing, not as a failed comparison, so the
    // others can still identify the player's house. The probe above has asked the cron to read it.
    const results = await Promise.all(probes)
    return results.some(row => !row.missing) ? results : null
  }

  runCron(now = Date.now()) {
    if (!publicAuctionsEnabled(this.env)) return emptyRun()
    if (this.#cron) return emptyRun()
    this.#cron = this.#refreshDemand(now).finally(() => { this.#cron = undefined })
    return this.#cron
  }

  async #refreshDemand(now) {
    const {kv} = this.ctx.storage
    const demand = []
    for (const [name, row] of kv.list({prefix: 'd:'})) {
      if (!(row.demandAt > now - AUCTION_MAX_AGE || row.probeAt > now - AUCTION_STALE)) kv.delete(name)
      else demand.push({...row, key: name.slice(2)})
    }
    const metrics = emptyRun()
    const selected = auctionTargets(demand, now)
    if (!selected.length) return metrics

    this.#client ??= auctionClient(this.env)
    let access
    const indexes = new Map(), seen = new Set(), ages = []
    for (const row of selected) {
      const slot = auctionSlot(row.key)
      if (!slot) continue
      const name = 'd:' + row.key
      const record = updates => kv.put(name, {...row, ...kv.get(name), ...updates, triedAt: now})
      let id = row.id
      try {
        if (!indexes.has(slot.region)) {
          const index = indexKey(slot.region)
          const cached = kv.get(index)
          if (cached?.at > now - indexInterval) indexes.set(slot.region, cached.houses)
          else {
            // One index fetch per region per run, even when it fails.
            indexes.set(slot.region, null)
            access ??= await this.#client.token()
            const result = await fetchAuctionData(slot.region, access)
            if (result.status === 401) { this.#client.invalidate(); access = undefined }
            const houses = parseAuctionIndex(slot.region, result.doc)
            kv.put(index, {at: now, houses})
            indexes.set(slot.region, houses)
          }
        }
        const index = indexes.get(slot.region)
        if (!index) throw Error('Auction index unavailable')
        id = index[slot.ruleset + '/' + slot.side] ?? null
        if (!id) {
          metrics.unmapped++
          record({id, failures: 0, retryAt: now + indexInterval})
          continue
        }
        const house = slot.region + '/' + id
        if (seen.has(house)) continue
        seen.add(house)
        access ??= await this.#client.token()
        metrics.attempted++
        const outcome = await this.#house(slot.region, id).refresh(slot.region, id, access)
        if (outcome.status === 401) { this.#client.invalidate(); access = undefined }
        if (Number.isFinite(outcome.ageMinutes)) ages.push(outcome.ageMinutes)
        if (!outcome.ok) throw outcome
        if (outcome.unchanged) metrics.unchanged++
        else metrics.refreshed++
        record({id, failures: 0, failure: undefined, retryAt: 0, observedAt: outcome.observedAt})
      } catch (error) {
        // No vendor errors, response bodies, request headers or tokens are emitted.
        metrics.failed++
        const failure = auctionFailure(error)
        metrics.failures.push(row.key + ':' + failure)
        const failures = (row.failures ?? 0) + 1
        record({id, failures, failure, retryAt: now + AUCTION_RETRY})
      }
    }
    metrics.oldestAgeMinutes = ages.length ? Math.max(...ages) : null
    metrics.newestAgeMinutes = ages.length ? Math.min(...ages) : null
    return metrics
  }

  #initHistory() {
    if (this.#historySql) return this.#historySql
    const {sql} = this.ctx.storage
    sql.exec(`CREATE TABLE IF NOT EXISTS auction_snapshots (
      observed INTEGER PRIMARY KEY, fetched INTEGER NOT NULL, modified INTEGER, daily INTEGER NOT NULL)`)
    sql.exec(`CREATE TABLE IF NOT EXISTS auction_summaries (
      observed INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (observed, first)) WITHOUT ROWID`)
    return this.#historySql = sql
  }

  #prune(now) {
    const {kv, sql} = this.ctx.storage
    const remove = 'observed <= ? AND (daily = 0 OR observed < ?)'
    // Blizzard's API terms allow keeping its data for 30 days at most.
    const startDaily = Math.floor(now / AUCTION_DAY) * AUCTION_DAY - 28 * AUCTION_DAY
    const hourly = now - 7 * AUCTION_DAY
    sql.exec(`DELETE FROM auction_summaries WHERE observed IN (SELECT observed FROM auction_snapshots WHERE ${remove})`, hourly, startDaily)
    sql.exec(`DELETE FROM auction_snapshots WHERE ${remove}`, hourly, startDaily)
    const cached = kv.get('diff')
    if (cached?.at <= now - AUCTION_MAX_AGE) {
      for (let i = 0; i < cached.shards; i++) kv.delete('diff:' + i)
      for (let i = 0; i < (cached.depthShards ?? 0); i++) kv.delete('depth:' + i)
      kv.delete('diff')
    }
  }

  async alarm() {
    const sql = this.#initHistory()
    this.ctx.storage.transactionSync(() => this.#prune(Date.now()))
    if (sql.exec('SELECT 1 FROM auction_snapshots LIMIT 1').toArray().length) {
      await this.ctx.storage.setAlarm(Date.now() + AUCTION_DAY)
    }
  }

  async refresh(region, id, access) {
    const storage = this.ctx.storage
    const {kv} = storage
    const sql = this.#initHistory()
    const last = sql.exec('SELECT * FROM auction_snapshots ORDER BY observed DESC LIMIT 1').toArray()[0]
    const feeds = kv.get('feeds')
    const previousAt = feeds ? Math.min(...feeds.map(feed => feed.at)) : last?.observed
    const ageOf = observed => Number.isFinite(observed) ? Math.max(0, Math.floor((Date.now() - observed) / 60_000)) : null
    const ageMinutes = ageOf(previousAt)
    try {
      const read = (feed, modifiedAt) => fetchAuctionData(region, access, {houseId: id, commodity: feed === 1, modifiedAt})
      const results = [await read(0, feeds?.[0].modified), await read(1, feeds?.[1].modified)]
      const unchanged = {ok: true, unchanged: true, ageMinutes, observedAt: previousAt}
      const failure = results.find(result => result.status)
      if (failure) return {ok: false, status: failure.status, ageMinutes}
      if (results.every(result => result.unchanged)) return unchanged
      for (const [i, result] of results.entries()) {
        // If feeds roll over at different instants, rebuild from both without retaining raw auction rows.
        if (result.unchanged) {
          results[i] = await read(i)
          if (results[i].status) return {ok: false, status: results[i].status, ageMinutes}
        }
      }
      const fetched = Date.now()
      const next = results.map(({modifiedAt}) => ({at: modifiedAt ?? fetched, modified: modifiedAt}))
      if (next.some(({at}, i) => at < fetched - AUCTION_MAX_AGE || at > fetched + 60_000 || at < feeds?.[i].at)) {
        return {ok: false, reason: next.some(({at}) => at < fetched - AUCTION_MAX_AGE) ? 'too_old' : next.some(({at}) => at > fetched + 60_000) ? 'future' : 'older_feed', ageMinutes}
      }
      const observedAt = Math.min(...next.map(feed => feed.at))
      const observed = Math.max(...next.map(feed => feed.at))
      if (observed < last?.observed) return {ok: false, reason: 'older_snapshot', ageMinutes}
      const elapsed = feeds ? next.map((feed, i) => feed.at - feeds[i].at) : []
      if (elapsed.length && elapsed.every(gap => gap === 0)) return unchanged
      const slot = Math.floor(observed / AUCTION_DAY) * AUCTION_DAY

      const cached = kv.get('diff')
      function* previous() {
        for (let i = 0; i < (cached?.shards ?? 0); i++) yield* JSON.parse(kv.get('diff:' + i))
      }
      const salt = kv.get('salt') ?? crypto.randomUUID()
      const {items, diffRows, depth} = await summarizeAuctions(results.map(result => result.rows), previous(), elapsed, salt)
      // Keep the lowest observed listing and measured removals when the
      // closing snapshot replaces an earlier one. Index 7 stays internal.
      const previousDay = new Map()
      if (last?.observed >= slot) {
        for (const {data} of sql.exec('SELECT data FROM auction_summaries WHERE observed = ?', last.observed))
          for (const [id, row] of JSON.parse(data)) previousDay.set(id, row)
      }
      rollupAuctionDay(items, previousDay, observed - (last?.observed ?? observed))
      const summary = packAuctionRows([...items].sort(([a], [b]) => a - b), 256)
      const diff = packAuctionRows(diffRows, 12_000)
      // Keep exact buyout levels only for the latest snapshot, outside the historical summaries.
      const books = packAuctionRows(depth, 12000)
      if (await storage.getAlarm() === null) await storage.setAlarm(fetched + AUCTION_DAY)
      this.#dayLeft = null
      storage.transactionSync(() => {
        this.#prune(fetched)
        sql.exec('UPDATE auction_snapshots SET daily = 0 WHERE observed >= ? AND daily = 1', slot)
        sql.exec('INSERT OR REPLACE INTO auction_snapshots VALUES (?, ?, ?, 1)', observed, fetched, next[0].modified)
        if (last?.observed === observed) sql.exec('DELETE FROM auction_summaries WHERE observed = ?', observed)
        for (const {first, last, json} of summary) sql.exec('INSERT INTO auction_summaries VALUES (?, ?, ?, ?)', observed, first, last, json)
        for (const [i, shard] of diff.entries()) kv.put('diff:' + i, shard.json)
        for (let i = diff.length; i < (cached?.shards ?? 0); i++) kv.delete('diff:' + i)
        for (const [i, shard] of books.entries()) kv.put('depth:' + i, shard.json)
        for (let i = books.length; i < (cached?.depthShards ?? 0); i++) kv.delete('depth:' + i)
        kv.put('diff', {at: observed, shards: diff.length, depthShards: books.length})
        kv.put('salt', salt)
        kv.put('feeds', next)
      })
      return {ok: true, observedAt, ageMinutes: ageOf(observedAt)}
    } catch (error) {
      return {ok: false, reason: auctionFailure(error), ageMinutes}
    }
  }

  quotes(items, days, now = Date.now(), mode = false) {
    return this.#quotes(items, days, now, mode === 'gear' ? items.length : mode ? SELL_ITEM_LIMIT : AUCTION_ITEM_LIMIT, mode)
  }

  sample(items, at) {
    if (!this.ctx.storage.kv.get('feeds')) return null
    const snapshot = this.#quotes(items, 0, Date.now(), AUCTION_MATCH_LIMIT)
    if (!snapshot || Math.abs(at - snapshot.observedAt) > AUCTION_STALE) return null
    return {observedAt: snapshot.observedAt, prices: Object.entries(snapshot.current).map(([id, values]) => [Number(id), values[0]])}
  }

  // What left the house over the last day, per item: [units, measured time, snapshots]. Three intervals called whatever
  // nobody bought in those hours unsold. Counted once per snapshot, so a question reads no more than before.
  #leftToday(observed) {
    if (this.#dayLeft?.observed === observed) return this.#dayLeft.items
    const items = new Map()
    for (const row of this.#historySql.exec('SELECT observed, data FROM auction_summaries WHERE observed > ? ORDER BY observed', observed - historyHours * AUCTION_HOUR)) {
      for (const [id, summary] of JSON.parse(row.data)) {
        if (summary.length === 1) continue
        const removed = summary[5], entry = items.get(id)
        if (!entry) items.set(id, {at: row.observed, left: [0, 0, 1]})
        else {
          addRemoval(entry.left, row.observed - entry.at, removed)
          entry.at = row.observed
        }
      }
    }
    this.#dayLeft = {observed, items}
    return items
  }

  #quotes(items, days, now, limit, mode = false) {
    const sql = this.#initHistory()
    const latest = sql.exec('SELECT * FROM auction_snapshots ORDER BY observed DESC LIMIT 1').toArray()[0]
    const feeds = this.ctx.storage.kv.get('feeds')
    const observedAt = feeds ? Math.min(...feeds.map(feed => feed.at)) : latest?.observed
    if (!latest || now - observedAt >= AUCTION_MAX_AGE) return null
    const wanted = [...new Set(items.filter(validAuctionItem))].slice(0, limit)
    const current = {}, history = {}
    if (mode === 'gear') {
      // Read the latest cached shards once. No per-candidate SQL or history,
      // and only matching public IDs and summaries leave this house.
      const ids = new Set(wanted)
      for (const {data} of sql.exec('SELECT data FROM auction_summaries WHERE observed = ?', latest.observed)) {
        for (const [id, summary] of JSON.parse(data)) if (ids.has(id) && summary.length > 1) current[id] = summary.slice(0, 7)
      }
      return {observedAt, fetchedAt: latest.fetched, current, complete: true}
    }
    if (mode) {
      // A whole recipe book would otherwise issue a SQL query per product and
      // reagent. Read each cached shard once for the last three hourly intervals
      // (the whole day only as a count) and fourteen prior closing snapshots. Keep p25 separate from actual daily lows.
      const ids = new Set(wanted)
      const recent = sql.exec('SELECT observed FROM auction_snapshots ORDER BY observed DESC LIMIT 4').toArray().at(-1).observed
      const today = Math.floor(now / AUCTION_DAY)
      for (const {observed, daily, data} of sql.exec(`SELECT v.observed, s.daily, v.data FROM auction_summaries v
          JOIN auction_snapshots s ON s.observed = v.observed
          WHERE s.observed >= ? OR (s.daily = 1 AND s.observed >= ?)
          ORDER BY v.observed`, recent, (today - 14) * AUCTION_DAY)) {
        for (const [id, summary] of JSON.parse(data)) {
          if (!ids.has(id)) continue
          if (observed === latest.observed && summary.length > 1) current[id] = summary.slice(0, 7)
          const series = history[id] ??= {hourly: [], daily: [], lows: [], rates: []}
          if (observed >= recent && summary.length > 1) series.hourly.push([observed, ...summary.slice(0, 7)])
          if (!daily) continue
          const day = Math.floor(observed / AUCTION_DAY)
          if (summary[1] > 0 && day >= today - 7) series.daily.push([day, summary[1], summary[3]])
          const [low, flow] = summary.length === 1 ? summary[0] : summary[7] ?? [summary[0]]
          if (low > 0) series.lows.push([day, low])
          if (day < today && flow?.[1] >= AUCTION_DAY / 2) series.rates.push(flow[0] * AUCTION_DAY / flow[1])
        }
      }
      const left = this.#leftToday(latest.observed)
      for (const [id, series] of Object.entries(history)) {
        const rates = series.rates.sort((a, b) => a - b)
        delete series.rates
        if (rates.length >= 3) series.usualLeft = rates[Math.floor((rates.length - 1) / 2)]
        const entry = left.get(Number(id))
        if (entry?.left[1]) series.left = entry.left
      }
      const depth = {}
      if (mode === 'flips') {
        const {kv} = this.ctx.storage, cached = kv.get('diff')
        if (cached?.at === latest.observed) for (let i = 0; i < cached.depthShards; i++) {
          for (const [id, levels] of JSON.parse(kv.get('depth:' + i))) if (ids.has(id)) depth[id] = levels
        }
      }
      return {observedAt, fetchedAt: latest.fetched, current, history, complete: true, ...(mode === 'flips' && {depth})}
    }
    const dailySince = Math.floor(now / AUCTION_DAY) * AUCTION_DAY - (days - 1) * AUCTION_DAY
    const hourlySince = now - historyHours * AUCTION_HOUR
    const byShard = new Map()
    for (const item of wanted) {
      const rows = days > 0
        ? sql.exec(`SELECT s.observed, s.daily, v.first, v.last, v.data FROM auction_snapshots s
            JOIN auction_summaries v ON v.observed = s.observed AND v.first = (
              SELECT first FROM auction_summaries WHERE observed = s.observed AND first <= ? ORDER BY first DESC LIMIT 1)
            WHERE s.observed > ? OR (s.daily = 1 AND s.observed >= ?) ORDER BY s.observed`, item, hourlySince, dailySince)
        : sql.exec(`SELECT observed, first, last, data FROM auction_summaries
            WHERE observed = ? AND first <= ? ORDER BY first DESC LIMIT 1`, latest.observed, item)
      for (const row of rows) {
        if (row.last < item) continue
        const key = row.observed + ':' + row.first
        if (!byShard.has(key)) byShard.set(key, new Map(JSON.parse(row.data)))
        const summary = byShard.get(key).get(item)
        if (!summary || summary.length === 1) continue
        if (row.observed === latest.observed) current[item] = summary.slice(0, 7)
        if (days > 0) {
          const series = history[item] ??= {hourly: [], daily: []}
          const quote = [row.observed, ...summary.slice(0, 7), ...(summary.length === 6 ? [null] : [])]
          if (row.observed > hourlySince) series.hourly.push(quote)
          if (row.daily && row.observed >= dailySince) series.daily.push(quote)
        }
      }
    }
    return {observedAt, fetchedAt: latest.fetched, current, history}
  }
}
