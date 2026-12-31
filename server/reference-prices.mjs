// Optional region reference prices from TradeSkillMaster's public data files. A scheduled job downloads each
// region file at most once a day; tools look up single items. The player's own scans always come first.

export const REFERENCE_SOURCE = 'TradeSkillMaster'
export const REFERENCE_CREDIT = 'Pricing data from TradeSkillMaster'
export const REFERENCE_LINK = 'https://tradeskillmaster.com'
export const REFERENCE_NOTE = 'WoW Forever region-wide TradeSkillMaster market value, not a current listing.'
export const referenceScope = region => `WoW Forever ${region} region value, separate from own scans and CN listings.`
export const REFERENCE_REGIONS = ['US', 'EU']
export const REFERENCE_OBJECT = 'reference-prices'
export const USER_AGENT = 'ForeverLink (+https://github.com/hubeiqiao/foreverlink)'
export const referenceUrl = region => `https://public-data.tradeskillmaster.com/forever/${region.toLowerCase()}/region/items.csv`

const HOUR = 3600_000
const DAY = 24 * HOUR
const REFRESH_AFTER = 20 * HOUR // the files change once a day
const RETRY_AFTER = 3 * HOUR // after a failed download
const DUE_AFTER = HOUR - 60_000 // when the day's file was not out yet. The job runs hourly, and the question is a conditional one
// A file comes out about a day after its own timestamp, so the newest one is up to two days old when the next appears.
const STALE_AFTER_HOURS = 54
const DROP_AFTER_HOURS = 14 * 24 // a file this old means the source stopped; show nothing
const MAX_CSV_BYTES = 8 << 20
const MAX_STORED_CHARS = 1_800_000 // under the 2 MB Durable Object value limit
export const REFERENCE_HISTORY_DAYS = 35
export const TREND_BASIS = 'Changes are percentages. Volatility is the coefficient of variation of seven daily prices. ' +
  'Positive days count increases over seven daily comparisons.'
const HISTORY_ITEMS = 16_384
const MEMORY_TTL = HOUR
const FETCH_TIMEOUT_MS = 15_000
export const MAX_REFERENCES_PER_CALL = 40
export const needsReference = new Set(['gear_upgrades', 'price', 'price_history', 'professions', 'craft_plan', 'vendor_flips', 'inventory_lookup'])
const COLUMNS = ['itemId', 'marketValue', 'historical', 'avgSalePrice', 'saleRate', 'soldPerDay', 'updatedAt']

// Keep CN separate. Wuxian reports house-specific listings and has no TSM region file.
export function referenceRegion(...hints) {
  const region = hints.find(value => typeof value === 'string' && value)?.toUpperCase()
  return region === 'EU' || region === 'CN' ? region : 'US'
}

const price = value => Number.isFinite(value) && value > 0
const percent = (current, base) => price(current) && price(base) ? Math.round((current - base) / base * 10000) / 100 : null
const consecutive = rows => rows.every(({day, marketValue}, i) => price(marketValue) &&
  (!i || Date.parse(day) - Date.parse(rows[i - 1].day) === DAY))

// Ascending observations. Changes are percentages between exact calendar endpoints. Volatility is
// population standard deviation / mean over seven prices. Positive days count seven one-day returns.
export function regionMetrics(series) {
  const last = series.at(-1)
  const end = Date.parse(last?.day)
  const change = days => percent(last?.marketValue,
    series.find(row => Date.parse(row.day) === end - days * DAY)?.marketValue)
  const week = series.slice(-7)
  let volatility7d = null, positiveDays = null
  if (week.length === 7 && consecutive(week)) {
    const mean = week.reduce((sum, row) => sum + row.marketValue, 0) / 7
    const variance = week.reduce((sum, row) => sum + (row.marketValue - mean) ** 2, 0) / 7
    volatility7d = Math.round(Math.sqrt(variance) / mean * 1e6) / 1e6
    const eight = series.slice(-8)
    if (eight.length === 8 && consecutive(eight)) {
      positiveDays = week.filter((row, i) => row.marketValue > eight[i].marketValue).length
    }
  }
  return {change7d: change(7), change30d: change(30), volatility7d, positiveDays}
}

// Flag the start of the latest three-day window only when both medians shift at least 20%.
// Sales can move in either direction. Missing volume or a zero baseline cannot confirm a break.
export function structuralBreak(series) {
  const rows = series.slice(-10)
  if (rows.length !== 10 || !consecutive(rows) ||
      rows.some(row => !Number.isFinite(row.soldPerDay) || row.soldPerDay < 0)) return null
  const median = (window, key) => window.map(row => row[key]).sort((a, b) => a - b)[Math.floor(window.length / 2)]
  const prior = rows.slice(0, 7), recent = rows.slice(7)
  for (const key of ['marketValue', 'soldPerDay']) {
    const base = median(prior, key)
    if (!base || Math.abs(median(recent, key) - base) / base < 0.2) return null
  }
  return {date: recent[0].day, changePercent: percent(median(recent, 'marketValue'), median(prior, 'marketValue'))}
}

function csvFields(line) {
  const fields = []
  let field = '', quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char !== '"') field += char
      else if (line[i + 1] === '"') { field += '"'; i++ }
      else quoted = false
    } else if (char === '"') quoted = true
    else if (char === ',') { fields.push(field); field = '' }
    else field += char
  }
  fields.push(field)
  return fields
}

const count = value => {
  const n = Number(value)
  return value?.trim() && Number.isFinite(n) && n >= 0 ? n : null
}

// Only rows that differ from the file timestamp have a sixth field. Intern
// repeated timestamps so a mixed snapshot still fits the storage budget.
export function parseReferenceCsv(text) {
  if (typeof text !== 'string' || !text) return null
  const lines = text.split(/\r?\n/)
  const header = csvFields(lines[0].replace(/^﻿/, '').trim())
  const at = Object.fromEntries(COLUMNS.map(name => [name, header.indexOf(name)]))
  if (Object.values(at).some(index => index < 0)) return null
  const items = {}
  let latest = -Infinity
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue
    const row = csvFields(line)
    const id = row[at.itemId]
    if (!/^\d{1,9}$/.test(id ?? '')) continue
    const time = Date.parse(row[at.updatedAt])
    if (!Number.isFinite(time) || time < items[id]?.[5]) continue
    const values = ['marketValue', 'historical', 'avgSalePrice', 'saleRate', 'soldPerDay'].map(name => count(row[at[name]]))
    if (values.slice(0, 3).every(v => v === null || v === 0)) continue
    items[id] = values.map((v, i) => v === null ? null : i < 3 ? Math.round(v) : Math.round(v * 1000) / 1000)
    items[id].push(time)
    latest = Math.max(latest, time)
  }
  if (!Number.isFinite(latest)) return null
  const doc = {updatedAt:new Date(latest).toISOString(), items}
  const frequency = new Map()
  for (const values of Object.values(items)) {
    const time = values[5]
    if (time === latest) values.pop()
    else frequency.set(time, (frequency.get(time) ?? 0) + 1)
  }
  // Assign the shortest indices to the most common times, after deduping
  // item IDs. Leave singletons and excess timestamps in absolute form.
  const repeated = [...frequency].filter(([,n]) => n > 1).sort((a,b) => b[1] - a[1]).slice(0,256)
  if (!repeated.length) return doc
  const times = repeated.map(([time]) => time)
  const savings = repeated.reduce((sum,[time,n],index) => sum + n * (String(time).length - String(index).length), 0)
  // Count the exact additional JSON field without serializing the snapshot twice.
  if (savings <= ',"times":'.length + JSON.stringify(times).length) return doc
  const indices = new Map(times.map((time,index) => [time,index]))
  for (const values of Object.values(items)) {
    const index = indices.get(values[5])
    if (index != null) values[5] = index
  }
  return {...doc, times}
}

// Older snapshots and overflow entries contain absolute epoch milliseconds.
const itemTime = (doc, key) => doc.times?.[key] ?? key

const HISTORY_QUERY_LIMIT = 64
const PAGE_SIZE = 256
const dayNumber = date => Math.floor(Date.parse(date) / DAY)
const isoDay = n => new Date(n * DAY).toISOString().slice(0, 10)

function packReferenceDay(doc) {
  const {items, updatedAt} = doc
  const day = dayNumber(updatedAt)
  const samples = new Map()
  for (const key of Object.keys(items)) {
    const [value, , , , sold, stamp] = items[key]
    const time = itemTime(doc, stamp)
    if (time != null && Math.floor(time / DAY) !== day) continue
    if (!/^[1-9]\d{0,8}$/.test(key) || !price(value)) continue
    samples.set(Number(key), [value, sold])
    if (samples.size === HISTORY_ITEMS) break
  }
  return {day, samples}
}

// Each indexed row is [first UTC day number, copper, sold, copper, sold, ...].
// A missing date occupies [null, null]. Trim elapsed calendar days and replace any
// same-day observation before appending, including a correction that drops an item.
function advanceSeries(old, day, sample) {
  const first = Math.max(old[0], day - REFERENCE_HISTORY_DAYS + 1)
  const prior = old.slice(1 + 2 * (first - old[0]), 1 + 2 * (day - old[0]))
  if (!prior.some(value => value !== null)) return sample ? [day, ...sample] : null
  if (sample) {
    while (prior.length < 2 * (day - first)) prior.push(null, null)
    prior.push(...sample)
  }
  return [first, ...prior]
}

// Only the shared object's scheduled snapshot transaction enters here. One indexed row per
// item keeps the read cost independent of the number of days. Page both input and output so
// even disjoint daily item sets and a long outage cannot require the full archive in memory.
export function saveReferenceDay(sql, region, {day, samples}) {
  sql.exec(`CREATE TABLE IF NOT EXISTS reference_history (
    region TEXT NOT NULL, item INTEGER NOT NULL, samples TEXT NOT NULL,
    PRIMARY KEY(region, item)) WITHOUT ROWID`)
  const pending = new Map(samples)
  const write = rows => {
    if (!Object.keys(rows).length) return
    sql.exec(`INSERT INTO reference_history(region,item,samples)
      SELECT ?, CAST(key AS INTEGER), value FROM json_each(?) WHERE true
      ON CONFLICT(region,item) DO UPDATE SET samples=excluded.samples`, region, JSON.stringify(rows))
  }
  let after = 0
  for (;;) {
    const page = sql.exec(`SELECT item,samples FROM reference_history
      WHERE region=? AND item>? ORDER BY item LIMIT ?`, region, after, PAGE_SIZE).toArray()
    const updates = {}, expired = []
    for (const {item, samples: raw} of page) {
      after = item
      const old = JSON.parse(raw)
      const sample = pending.get(item)
      const next = advanceSeries(old, day, sample)
      pending.delete(item)
      if (!sample && next?.length === old.length) continue
      if (next) updates[item] = next
      else expired.push(item)
    }
    if (expired.length) sql.exec('DELETE FROM reference_history WHERE region=? AND item IN (SELECT value FROM json_each(?))',
      region, JSON.stringify(expired))
    write(updates)
    if (page.length < PAGE_SIZE) break
  }
  // All new samples together are bounded by HISTORY_ITEMS and the snapshot byte limit.
  write(Object.fromEntries(Array.from(pending, ([item, sample]) => [item, [day, ...sample]])))
}

function historyIds(items) {
  const ids = new Set()
  if (Array.isArray(items)) for (const item of items) {
    if ((typeof item === 'number' || typeof item === 'string') && /^[1-9]\d{0,8}$/.test(item)) ids.add(Number(item))
    if (ids.size === HISTORY_QUERY_LIMIT) break
  }
  return [...ids]
}

// This branch of the shared RPC never reads the current CSV or creates a table on demand.
export function readReferenceHistory(sql, region, items) {
  const ids = historyIds(items)
  if (!ids.length || !REFERENCE_REGIONS.includes(region)) return {}
  // Drive the index probes from the bounded VALUES list. In workerd, IN (...) also
  // counts a temporary row per ID against rowsRead for multi-item requests.
  const rows = sql.exec(`WITH requested(id) AS (VALUES ${ids.map(() => '(?)').join(',')})
    SELECT item,samples FROM requested CROSS JOIN reference_history WHERE region=? AND item=id`, ...ids, region)
  return Object.fromEntries(Array.from(rows, ({item, samples}) => [item, samples]))
}

// Opt in once with the candidate IDs before using the synchronous reader. Never attach this
// request's results to the isolate's current-price cache or to an account's durable storage.
export async function withReferenceHistory(source, items) {
  const ids = historyIds(items)
  if (!ids.length || !source?.doc || !source.load || !REFERENCE_REGIONS.includes(source.region)) return source
  try {
    const rows = await source.load(source.region, ids)
    const history = {}
    for (const id of ids) {
      if (typeof rows?.[id] === 'string') history[id] = JSON.parse(rows[id])
    }
    return {...source, history}
  } catch {
    // During rollout an old snapshot may predate the first scheduled history write.
    return source
  }
}

// Downloads each region file once per daily update. A check that comes before the day's file is repeated after three
// hours with If-Modified-Since, so a file published just after a check is not missed for most of a day. Without a
// Last-Modified date every check is a full download, so it waits the full time.
// store: {meta(region), save(region, doc, meta, daily), mark(region, meta)}.
// Failures are logged and ignored; the previous copy stays in use.
export async function refreshReferencePrices({store, fetchImpl = (...args) => fetch(...args), now = Date.now(),
  regions = REFERENCE_REGIONS, log = (...args) => console.warn(...args)}) {
  const outcome = {}
  for (const region of regions) {
    try {
      const meta = await store.meta(region) ?? {}
      const wait = meta.ok === false ? RETRY_AFTER : meta.unchanged && meta.modified ? DUE_AFTER : REFRESH_AFTER
      if (Number.isFinite(meta.checkedAt) && now - meta.checkedAt < wait) { outcome[region] = 'fresh'; continue }
      const {unchanged: _, ...known} = meta
      const unchanged = async extra => {
        await store.mark(region, {...known, ...extra, checkedAt: now, ok: true, unchanged: true})
        outcome[region] = 'unchanged'
      }
      let doc = null, modified
      try {
        const response = await fetchImpl(referenceUrl(region), {signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          headers: {'User-Agent': USER_AGENT, Accept: 'text/csv',
            ...(meta.updatedAt && meta.modified ? {'If-Modified-Since': meta.modified} : {})}})
        if (response.status === 304 && meta.modified) { await unchanged(); continue }
        if (!response.ok) throw Error('HTTP ' + response.status)
        if (Number(response.headers.get('Content-Length')) > MAX_CSV_BYTES) throw Error('file too large')
        modified = response.headers.get('Last-Modified') ?? undefined
        const text = await response.text()
        if (text.length > MAX_CSV_BYTES) throw Error('file too large')
        doc = parseReferenceCsv(text)
        if (!doc || Date.parse(doc.updatedAt) > now + 60_000) throw Error('unexpected file format or scan time')
      } catch (error) {
        log(`Reference prices ${region}: download failed (${error?.message ?? error})`)
        await store.mark(region, {...meta, checkedAt: now, ok: false})
        outcome[region] = 'failed'
        continue
      }
      if (meta.updatedAt && doc.updatedAt <= meta.updatedAt) { await unchanged({modified}); continue }
      const next = {checkedAt: now, ok: true, updatedAt: doc.updatedAt, ...(modified ? {modified} : {})}
      const json = JSON.stringify({...doc, region, fetchedAt: new Date(now).toISOString()})
      if (json.length > MAX_STORED_CHARS) {
        log(`Reference prices ${region}: file too large to store`)
        await store.mark(region, {...meta, checkedAt: now, ok: false})
        outcome[region] = 'failed'
        continue
      }
      await store.save(region, json, next, packReferenceDay(doc))
      outcome[region] = 'stored'
    } catch (error) {
      log(`Reference prices ${region}: ${error?.message ?? error}`)
      outcome[region] = 'failed'
    }
  }
  return outcome
}

// One parsed copy per region per isolate, re-read from storage at most once an hour.
const memory = new Map()
const inFlight = new Map()
export async function cachedReference(region, load, now = Date.now()) {
  const held = memory.get(region)
  if (held && now - held.at < MEMORY_TTL) return held.doc
  if (inFlight.has(region)) return inFlight.get(region)
  const pending = Promise.resolve().then(async () => {
    let doc = held?.doc ?? null
    try {
      const raw = await load(region)
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      doc = parsed?.items && parsed.updatedAt ? parsed : null
    } catch {
      // Keep the copy already in memory, if any.
    }
    if (inFlight.get(region) === pending) memory.set(region, {at: now, doc})
    return doc
  })
  inFlight.set(region, pending)
  try { return await pending } finally {
    if (inFlight.get(region) === pending) inFlight.delete(region)
  }
}
export const clearReferenceCache = () => { memory.clear(); inFlight.clear() }

const fresh = quote => quote && quote.kind !== 'last_seen' && quote.current !== false && quote.stale !== true

// Per call: single-item lookups, capped so no answer lists a large share of the table.
export function referenceLookup(source, now = Date.now() / 1000, limit = MAX_REFERENCES_PER_CALL) {
  const doc = source?.doc
  const updated = Date.parse(doc?.updatedAt)
  const age = time => Math.max(0, Math.round((now * 1000 - time) / HOUR * 10) / 10)
  const ageHours = Number.isFinite(updated) ? age(updated) : null
  const region = referenceRegion(source?.region, doc?.region)
  const usable = REFERENCE_REGIONS.includes(region) && Boolean(doc?.items) && ageHours !== null && ageHours <= DROP_AFTER_HOURS
  const shown = new Set()
  const allowed = key => usable && /^\d{1,9}$/.test(key) && (shown.has(key) || shown.size < limit)
  const row = (item, peek = false) => {
    const key = String(item)
    if (!(peek ? usable && /^\d{1,9}$/.test(key) : allowed(key)) || !Object.hasOwn(doc.items, key)) return null
    const [marketValue, historical, avgSalePrice, saleRate, soldPerDay, stamp] = doc.items[key]
    const time = itemTime(doc, stamp)
    const values = {marketValue, historical, avgSalePrice, saleRate, soldPerDay}
    // Volume peeks do not merge the header. Apply its observation time
    // here too when a row shares the snapshot timestamp.
    const hours = age(time ?? updated)
    if (!Number.isFinite(hours) || hours > DROP_AFTER_HOURS) return null
    if (hours > STALE_AFTER_HOURS) values.stale = true
    if (time != null) {
      values.updatedAt = values.as_of = new Date(time).toISOString()
      values.ageHours = hours
    }
    if (!peek) shown.add(key)
    return values
  }
  const header = () => ({source: REFERENCE_SOURCE, region, scope: referenceScope(region), updatedAt: doc.updatedAt, as_of: doc.updatedAt, ageHours,
    ...(ageHours > STALE_AFTER_HOURS ? {stale: true} : {}), credit: REFERENCE_CREDIT, link: REFERENCE_LINK})
  const end = usable ? dayNumber(doc.updatedAt) : null
  const itemHistory = (item, days = REFERENCE_HISTORY_DAYS) => {
    if (!Number.isFinite(days) || days < 1) return []
    const start = end - Math.min(REFERENCE_HISTORY_DAYS, Math.floor(days)) + 1
    const points = source.history?.[item]
    const rows = []
    if (points) for (let day = Math.max(start, points[0]); day <= end; day++) {
      const offset = 1 + 2 * (day - points[0])
      if (price(points[offset])) rows.push({day: isoDay(day), marketValue: points[offset], soldPerDay: points[offset + 1]})
    }
    return rows
  }
  const trend = (values, series) => {
    // A missing current observation cannot inherit changes from the last day this item was priced.
    const current = series.at(-1)?.day === isoDay(end) ? series : []
    return {basis: 'Market value vs 60-day historical. ' + TREND_BASIS, vsHistoricalPercent: percent(values.marketValue, values.historical),
      ...regionMetrics(current), structuralBreak: structuralBreak(current)}
  }
  return {
    get used() { return shown.size > 0 },
    get region() { return region },
    stamp(item) {
      const values = row(item, true)
      return values && {source: REFERENCE_SOURCE, scope: referenceScope(region), region, as_of: values.as_of ?? doc.updatedAt}
    },
    get updatedAt() { return usable ? doc.updatedAt : null },
    regionTrend(item) {
      const values = row(item)
      return values ? {...header(), ...values, ...trend(values, itemHistory(item))} : null
    },
    regionHistory(item, days) {
      const key = String(item)
      if (!allowed(key)) return []
      const series = itemHistory(key, days)
      if (series.length) shown.add(key)
      return series
    },
    // Full object for one item, beside the player's own quote(s).
    full(item, quotes = []) {
      const values = row(item)
      if (!values) return null
      const note = [quotes].flat().some(fresh) ? {} : {note: REFERENCE_NOTE}
      const series = itemHistory(item)
      const days = source.days ?? 0
      return {...header(), ...values, ...note, trend: trend(values, series),
        ...(days > 0 ? {history: itemHistory(item, days)} : {})}
    },
    // Compact line for reagent lists; the response carries one summary with the credit.
    line(item, quote) {
      const values = row(item)
      if (!values) return null
      const {historical, ...rest} = values
      return {source: REFERENCE_SOURCE, region, scope: referenceScope(region), as_of: doc.updatedAt, ...rest, ...(fresh(quote) ? {} : {note: REFERENCE_NOTE})}
    },
    // Region-wide units sold per day, for turnover estimates. peek reads it for ranking without counting it as shown;
    // anything returned to the player must be read without peek so it counts toward the per-call cap.
    averageSale(item, peek = false) {
      const values = row(item, peek)
      return !values?.stale && values?.avgSalePrice > 0 ? values.avgSalePrice : null
    },
    soldPerDay(item, peek = false) {
      const values = row(item, peek)
      return values?.stale ? null : values?.soldPerDay ?? null
    },
    summary() {
      return shown.size ? {...header(), items: shown.size,
        about: 'Region-wide TradeSkillMaster market values for comparison. They are not current listings and are never used in costs or profit. Craft plans cap the region_reference fallback at 3 units per day per seller when local evidence is missing. Sell recommendations exclude region rates.'} : null
    },
  }
}
