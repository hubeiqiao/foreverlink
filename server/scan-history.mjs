// The prices of every full scan of the last seven days, for one question: how did this item's price move between my scans?
// One row per scan holds every item as [id, units, lowest unit price], so an upload writes one row and a scan of 8,000
// items takes about 45 KB. Each row stands alone: a late, withdrawn or expired scan never changes what another one says.
export const SCAN_DAYS = 7
const DAY = 86400
// About 1,500 full scans. Past that the older ones are thinned, and the answer says so.
export const SCAN_BYTES = 64 << 20
// A value may hold 2 MB. An item takes at most 21 bytes.
const BLOCK_ITEMS = 50_000
const version = 1
const houses = {ahScan: 'faction', ahScanNeutral: 'neutral'}

// [id, lowest or null, units], by ID. Units are all units on sale at any price, which quick and listing scans both report.
// Without a buyout there is only a reference value, which is no price anybody can pay.
export function scanItems(scan) {
  const items = new Map()
  const add = (id, lowest, units) => {
    if (Number.isSafeInteger(id) && id > 0 && units >= 0 && units < 1e12) items.set(id, [id, lowest > 0 && lowest < 1e12 ? lowest : null, Math.round(units)])
  }
  for (const [id, row] of Object.entries(scan?.prices ?? {})) row.length === 2 ? add(Number(id), null, row[1]) : add(Number(id), row[0], row[2])
  for (const [id, , units] of scan?.ref ?? []) add(id, null, units)
  for (const [id, lowest, , units] of scan?.items ?? []) add(id, lowest, units)
  return [...items.values()].sort((a, b) => a[0] - b[0])
}

// A stack's price divided by its size can be a fraction. The last bit tells copper from hundredths of a copper, 0 is no buyout.
const priceCode = price => price === null ? 0 : Number.isInteger(price) ? price * 2 : Math.max(1, Math.round(price * 100)) * 2 + 1
const priceOf = code => code === 0 ? null : code % 2 ? (code - 1) / 200 : code / 2

export function packScan(items) {
  const bytes = new Uint8Array(1 + items.length * 21)
  let at = 0, last = 0
  const write = value => {
    for (; value > 127; value = Math.floor(value / 128)) bytes[at++] = value % 128 + 128
    bytes[at++] = value
  }
  write(version)
  for (const [id, lowest, units] of items) {
    write(id - last)
    write(units)
    write(priceCode(lowest))
    last = id
  }
  return bytes.slice(0, at)
}

// [lowest, units] of one item, or undefined when the scan did not list it.
export function findItem(bytes, item) {
  let at = 1, id = 0
  const read = () => {
    let value = 0, scale = 1
    for (; bytes[at] > 127; scale *= 128) value += (bytes[at++] - 128) * scale
    return value + bytes[at++] * scale
  }
  while (at < bytes.length) {
    id += bytes[at] < 128 ? bytes[at++] : read()
    if (id > item) return
    if (id === item) {
      const units = read()
      return [priceOf(read()), units]
    }
    while (bytes[at++] > 127);
    while (bytes[at++] > 127);
  }
}

// Rows of an unproven login wait under their own owner, like fights do (server/namesakes.mjs heldId). Logins are kept in
// the player's own clock, so such a row keeps that time, and filed is the corrected one it gets with its owner.
export class ScanHistory {
  constructor(storage) {
    this.storage = storage
    this.sql = storage.sql
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scan_history (owner TEXT NOT NULL, house TEXT NOT NULL, at REAL NOT NULL, part INTEGER NOT NULL,
      filed REAL, data BLOB NOT NULL, PRIMARY KEY (owner, house, at, part)) WITHOUT ROWID`)
  }

  // True when this is a new point.
  add(owner, key, scan, filed = null, now = Date.now() / 1000) {
    const at = scan?.at, house = houses[key], time = filed ?? at
    if (!house || !(at > 0) || !(time > now - SCAN_DAYS * DAY) || time > now + 60) return false
    if (this.sql.exec('SELECT 1 FROM scan_history WHERE owner = ? AND house = ? AND at = ? LIMIT 1', owner, house, at).toArray().length) return false
    const items = scanItems(scan)
    if (!items.length) return false
    const blocks = []
    for (let i = 0; i < items.length; i += BLOCK_ITEMS) blocks.push(packScan(items.slice(i, i + BLOCK_ITEMS)))
    // The time of a scan from a fast computer clock is corrected on every upload, each time a little differently.
    if (this.sql.exec('SELECT 1 FROM scan_history WHERE owner = ? AND house = ? AND at > ? AND at < ? AND part = 0 AND data = ? LIMIT 1',
      owner, house, at - 60, at + 60, blocks[0]).toArray().length) return false
    for (const [part, data] of blocks.entries()) this.sql.exec('INSERT INTO scan_history VALUES (?, ?, ?, ?, ?, ?)', owner, house, at, part, filed, data)
    this.#thin()
    return true
  }

  #thinned() { return JSON.parse(this.sql.exec("SELECT v FROM live_meta WHERE k = 'scans:thinned'").toArray()[0]?.v ?? '{}') }

  // Leaves out every second one of the older half, so that a new scan always fits.
  #thin() {
    let total = this.sql.exec('SELECT sum(length(data)) AS total FROM scan_history').one().total
    if (total <= SCAN_BYTES) return
    const thinned = this.#thinned()
    while (total > SCAN_BYTES) {
      const rows = this.sql.exec('SELECT owner, house, at, sum(length(data)) AS bytes FROM scan_history GROUP BY owner, house, at ORDER BY at').toArray()
      if (rows.length < 2) break
      const seen = new Map(), older = rows.slice(0, Math.ceil(rows.length / 2))
      const every = older.filter(({owner, house}) => {
        const count = seen.get(owner + '/' + house) ?? 0
        seen.set(owner + '/' + house, count + 1)
        return count % 2
      })
      for (const {owner, house, at, bytes} of every.length ? every : older.slice(0, 1)) {
        this.sql.exec('DELETE FROM scan_history WHERE owner = ? AND house = ? AND at = ?', owner, house, at)
        thinned[owner + '/' + house] = Math.max(thinned[owner + '/' + house] ?? 0, at)
        total -= bytes
      }
    }
    this.sql.exec("INSERT OR REPLACE INTO live_meta VALUES ('scans:thinned', ?)", JSON.stringify(
      Object.fromEntries(Object.entries(thinned).filter(([, at]) => at > Date.now() / 1000 - SCAN_DAYS * DAY))))
  }

  // Deletes what is older than seven days. Returns when the next point expires, in milliseconds.
  prune(now = Date.now() / 1000) {
    this.sql.exec('DELETE FROM scan_history WHERE coalesce(filed, at) < ?', now - SCAN_DAYS * DAY)
    const first = this.sql.exec('SELECT min(coalesce(filed, at)) AS at FROM scan_history').one().at
    return first == null ? Infinity : Math.floor((first + SCAN_DAYS * DAY) * 1000) + 1
  }

  waiting(owner) {
    return this.sql.exec('SELECT house, at, filed FROM scan_history WHERE owner = ? AND part = 0', owner).toArray()
  }

  file(owner, {house, at, filed}, next) {
    this.sql.exec('UPDATE OR IGNORE scan_history SET owner = ?, at = ?, filed = NULL WHERE owner = ? AND house = ? AND at = ?', next, filed ?? at, owner, house, at)
    this.drop(owner, {house, at})
  }

  drop(owner, {house, at}) {
    this.sql.exec('DELETE FROM scan_history WHERE owner = ? AND house = ? AND at = ?', owner, house, at)
  }

  // One item at one house, oldest first: [time, lowest, units] per scan. Characters who share the house share its scans.
  read(owners, house, item, from, now = Date.now() / 1000) {
    const rows = new Map(), start = now - SCAN_DAYS * DAY
    let since = null
    for (const owner of owners) {
      const first = this.sql.exec('SELECT min(at) AS at FROM scan_history WHERE owner = ? AND house = ? AND at >= ? AND at <= ?', owner, house, start, now + 60).one().at
      if (first !== null) since = Math.min(since ?? first, first)
      // The cursor keeps one scan in memory at a time.
      for (const {at, data} of this.sql.exec('SELECT at, data FROM scan_history WHERE owner = ? AND house = ? AND at >= ? AND at <= ? ORDER BY at, part',
        owner, house, Math.max(start, from), now + 60)) {
        const found = findItem(new Uint8Array(data), item)
        if (found || !rows.has(at)) rows.set(at, [at, ...found ?? [null, 0]])
      }
    }
    const thinned = this.#thinned()
    return {since, rows: [...rows.values()].sort((a, b) => a[0] - b[0]),
      ...(owners.some(owner => thinned[owner + '/' + house] >= Math.max(start, from)) ? {thinned: true} : {})}
  }
}

const SHOWN = 168
const iso = at => new Date(at * 1000).toISOString()
const minute = at => iso(at).slice(0, 16) + 'Z'

// The newest day whole, then an even share of the older scans, always with the lowest and the highest price.
function select(rows) {
  if (rows.length <= SHOWN) return rows
  const priced = rows.filter(row => row[1] !== null).sort((a, b) => a[1] - b[1])
  const keep = new Set([priced[0], priced.at(-1)].filter(Boolean))
  const day = rows.filter(row => row[0] >= rows.at(-1)[0] - DAY)
  for (const row of day.slice(-SHOWN / 2)) keep.add(row)
  const older = rows.filter(row => !keep.has(row)), room = SHOWN - keep.size
  for (let i = 0; i < room; i++) keep.add(older[Math.floor(i * older.length / room)])
  return rows.filter(row => keep.has(row))
}

// What the history of one item says of the player's own scans. step(house) names the marked in-game steps of a scan there.
export function scanPoints(record, item, wanted, {now, days, paused, scanned, step}) {
  const period = Math.min(days, SCAN_DAYS), from = now - period * DAY, houses = {}
  const read = wanted.map(house => [house, record.read(house, item, from)])
  // A player who scans one house needs no walk to the other one.
  const used = wanted.filter((house, i) => read[i][1].since !== null || scanned(house))
  const asked = wanted.length === 1 ? wanted : used.length ? used : ['faction']
  for (const [house, {since, rows, thinned}] of read) {
    const shown = select(rows), absent = shown.some(row => row[1] === null)
    const left = rows.length - shown.length
    houses[house] = {src: 'ForeverLink/own full scans', as_of: rows.length ? iso(rows.at(-1)[0]) : null, since: since === null ? null : iso(since),
      rows: shown.map(([at, lowest, units]) => [minute(at), lowest, units]),
      ...(left ? {notShown: left, notShownNote: `${left} of ${rows.length} scans in this period are left out here for space. The lowest and the highest price are included.`} : {}),
      ...(thinned ? {thinned: 'Some older scans of this period were deleted to save storage.'} : {}),
      ...(rows.length > 1 ? {} : {next: paused ? 'Syncing is paused, so new scans are not recorded now.'
        : (rows.length ? 'Only one scan in this period, so no price movement is known.'
          : since === null ? 'No full scan of this house is recorded yet. Recording starts with the next full scan, and earlier scans cannot be recovered.'
            : 'No full scan in this period. Older ones are recorded: ask for more days.') +
          (asked.includes(house) ? ` Without being asked, tell the player the next step: run a full scan with Auctionator at the ${house} auction house ${rows.length ? now - rows[0][0] < 1800 ? 'about an hour after the last one' : 'now' : 'now and another one later'}, then ask again. No /reload is needed.` + step(house) : '')}),
      ...(rows.length && !absent ? {} : {why: rows.length ? 'null price with 0 units: that scan did not list the item. null price with units: listed, but no buyout price was recorded.'
        : 'No scan in this period. That is unknown, not an unchanged price.'})}
  }
  return {houses, about: {columns: ['scan time (UTC)', 'lowest unit price in copper', 'units on sale at all prices'], from: iso(from), keptDays: SCAN_DAYS,
    note: 'series.<house>.scans.rows has one row per full auction house scan by the player’s own characters, oldest first, recorded since the time in since. ' +
      'Use it for price movement within a day. Between two rows nobody looked: say nothing about the price there, and do not call it unchanged. Fewer units can be sales, expired or cancelled listings.'}}
}
