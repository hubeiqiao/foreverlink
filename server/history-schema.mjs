// Records behind the addon's small histories (docs/OLD-HELPERS.md): compact text to rows, rows checked again after
// storage, and the merge with what already arrived. No imports, because live-schema.mjs needs this while it loads.
const DAY = 86400
// One malformed row makes the whole record unreliable.
const whole = n => Number.isSafeInteger(n) && n >= 0
const id = n => whole(n) && n > 0 && n < 2 ** 31
const time = n => whole(n) && n > 1e9 && n < 1e11
// An empty cell is a value the client did not give. Only the time ledger has them.
const cells = (text, limit, empty = NaN) => typeof text === 'string' && text.length <= limit
  ? text === '' ? [] : text.split(';').map(row => row.split(',').map(cell => cell === '' ? empty : /^-?\d{1,15}(?:\.\d)?$/.test(cell) ? Number(cell) : NaN)) : null
const optional = test => value => value === null || test(value)
const amount = n => whole(n) && n < 2 ** 31
const copper = n => Number.isSafeInteger(n)
const hour = n => whole(n) && time(n * 3600)
const place = key => typeof key === 'string' && /^(?:\?|[im]\d{1,9})$/.test(key)
// Every row has exactly these cells, or the record is unreliable.
const table = (rows, limit, ...tests) => Array.isArray(rows) && rows.length <= limit &&
  rows.every(row => Array.isArray(row) && row.length === tests.length && row.every((cell, i) => tests[i](cell))) ? rows.map(row => [...row]) : undefined
// Every history names the saved file that counted it. Two computers, or a file that was deleted, count apart, so their
// numbers add up. Two versions of one file never do. The capture time says which login a file was last seen in.
const FILES = 16
const fileList = (files, extra = []) => {
  const rows = table(files, FILES, id, time, optional(at => Number.isFinite(at) && at > 1e9 && at < 1e11), ...extra)
  return rows?.length && new Set(rows.map(row => row[0])).size === rows.length ? rows : undefined
}
const sinceOf = files => Math.min(...files.map(row => row[1]))
const ownFile = (data, ...extra) => {
  data.files = [[data.file, data.since, null, ...extra]]
  const {file} = data
  delete data.file
  return row => [...row, file]
}
// A vendor's list stays compact text: one entry per slot, "item,stack,price,stock,flags" and then kind, ID and amount of
// each other cost. Trailing empty cells are left out. Reads null when any slot is malformed.
export function vendorSlots(text) {
  if (typeof text !== 'string' || !text || text.length > 6000) return null
  const slots = []
  for (const entry of text.split(';')) {
    const parts = entry.split(',')
    if (!parts.every(cell => /^\d{0,16}$/.test(cell))) return null
    const [item, stack, price, stock, flags, ...rest] = parts.map(cell => cell === '' ? null : Number(cell))
    const costs = Array.from({length: Math.ceil(rest.length / 3)}, (_, i) => rest.slice(i * 3, i * 3 + 3))
    if (!id(item) || !optional(id)(stack ?? null) || !optional(whole)(price ?? null) || !optional(amount)(stock ?? null) || (flags ?? 0) > 15 ||
      costs.length > 20 || !costs.every(cost => cost.length === 3 && [1, 2].includes(cost[0]) && id(cost[1]) && id(cost[2]))) return null
    slots.push({id: item, stack: stack ?? 1, price: price ?? null, stock: stock ?? null, costs,
      unusable: Boolean(flags & 1), unavailable: Boolean(flags & 2), unread: Boolean(flags & 4), currency: Boolean(flags & 8)})
  }
  return slots.length <= 1000 ? slots : null
}
export function vendorNames(text) {
  const names = {}
  if (typeof text !== 'string' || text.length > 2000) return null
  for (const entry of text ? text.split(';') : []) {
    const [, key, name] = /^(\d{1,10}) ([^|\p{Cc}]{1,160})$/u.exec(entry) ?? []
    if (!name) return null
    names[key] = name
  }
  return names
}
export const unpackHistory = {
  vendors(data) {
    const own = ownFile(data, data.skipped)
    delete data.skipped
    data.rows = Array.isArray(data.rows) ? data.rows.map(row => Array.isArray(row) ? own(row) : row) : null
    data.more ??= []
  },
  bossHealth(data) {
    const {file} = data
    ownFile(data)
    data.rows = cells(data.rows, 4096)?.map(([at, id, difficulty, ...units]) => ({at, id, difficulty,
      units: Array.from({length: Math.ceil(units.length / 2)}, (_, i) => units.slice(i * 2, i * 2 + 2)), file}))
  },
  timeLedger(data) {
    const start = data.first * 3600, names = {}, keys = [], own = ownFile(data)
    for (const entry of typeof data.places === 'string' ? data.places.split(';') : []) {
      const [, key, name] = /^(\S+) ?(.*)$/.exec(entry) ?? []
      keys.push(key)
      if (name) names[key] = name
    }
    const shift = (rows, by) => rows?.map(([id, at, ...rest]) => own([id, by + at, ...rest]))
    data.rows = cells(data.rows, 8192, null)?.map(([hour, place, ...rest]) => own([data.first + hour, keys[place - 1], ...rest]))
    data.places = names
    data.quests = shift(cells(data.quests ?? '', 4096, null), start)
    data.levels = shift(cells(data.levels ?? '', 2048, null), start)
    data.gold = cells(data.gold ?? '', 4096)?.map(([day, ...rest]) => own([Math.floor(data.first / 24) + day, ...rest]))
    delete data.first
  },
  lootLedger(data) {
    const {file} = data
    ownFile(data, data.skipped)
    delete data.skipped
    data.rows = cells(data.rows, 8192)?.map(([creature, start, day, corpses, grouped, more, ...items]) => [creature, file, start,
      [day, corpses, grouped, more, Array.from({length: Math.ceil(items.length / 3)}, (_, i) => items.slice(i * 3, i * 3 + 3))], null])
    data.names = Object.fromEntries((typeof data.names === 'string' ? data.names.split(';') : []).map(entry => {
      const [, key, name] = /^(\d+) (.+)$/.exec(entry) ?? []
      return [key, name]
    }))
  },
}
// [first day, corpses looted, of those in a group, 1 when more kinds of items dropped than listed, [item, corpses with it, count]]
const lootCounts = (value, limit) => {
  const [day, corpses, grouped, more, items] = Array.isArray(value) && value.length === 5 ? value : []
  if (!whole(day) || !time(day * DAY) || !id(corpses) || !whole(grouped) || grouped > corpses || ![0, 1].includes(more)) return
  const drops = table(items, limit, id, n => id(n) && n <= corpses, id)
  return drops && !drops.some(([, drops, count]) => count < drops) ? [day, corpses, grouped, more, drops] : undefined
}
const CLOSED_ITEMS = 200
export function addLoot(a, b) {
  if (!a || !b) return a ?? b
  const items = new Map(a[4].map(row => [row[0], row]))
  for (const [item, drops, count] of b[4]) {
    const old = items.get(item)
    items.set(item, [item, drops + (old?.[1] ?? 0), count + (old?.[2] ?? 0)])
  }
  const listed = [...items.values()]
  return [Math.min(a[0], b[0]), a[1] + b[1], a[2] + b[2], a[3] || b[3] || listed.length > CLOSED_ITEMS ? 1 : 0, listed.slice(0, CLOSED_ITEMS)]
}
const VENDORS = 60, VENDOR_TEXT = 48_000
const label = value => typeof value === 'string' && value.length <= 160 && !/[\p{Cc}|]/u.test(value)
const tenth = n => n === -1 || whole(n) && n <= 1000
export const historySections = {
  // files: also the windows that named no vendor. rows: vendor, when, list state (0 complete, 1 may be filtered,
  // 2 incomplete), slots shown, 1 with recipes or other costs, map, position in tenths, name, zone, slots, item names,
  // file. more: vendors seen whose list had no room.
  vendors(value) {
    const files = fileList(value?.files, [amount]), more = value?.more
    if (!files || !Array.isArray(more) || more.length > 200 || !more.every(id)) return
    const rows = table(value.rows, VENDORS * 2, id, time, n => [0, 1, 2].includes(n), n => id(n) && n <= 10_000, n => n === 0 || n === 1, amount, tenth, tenth, label, label,
      text => vendorSlots(text) !== null, text => vendorNames(text) !== null, file => files.some(row => row[0] === file))
    // A list with fewer entries than the window had slots is never a whole one.
    if (!rows || !rows.every(row => { const read = vendorSlots(row[10]).length; return row[2] === 2 ? read < row[3] : read === row[3] })) return
    return rows.length || files.some(row => row[3]) ? {files, since: sinceOf(files), rows, more: [...more]} : undefined
  },
  bossHealth(value) {
    const files = fileList(value?.files), rows = value?.rows
    if (!files || !Array.isArray(rows) || rows.length > 120) return
    const clean = []
    for (const row of rows) {
      if (!time(row?.at) || !id(row.id) || !whole(row.difficulty) || !Array.isArray(row.units) || !row.units.length || row.units.length > 8 ||
        !row.units.every(unit => Array.isArray(unit) && unit.length === 2 && id(unit[0]) && unit[1] >= 0 && unit[1] <= 100) ||
        !files.some(([file]) => file === row.file)) return
      clean.push({at: row.at, id: row.id, difficulty: row.difficulty, units: row.units.map(unit => [...unit]), file: row.file})
    }
    return clean.length ? {files, since: sinceOf(files), rows: clean} : undefined
  },
  // Every row ends with its file.
  // rows: hour, place, level, active and AFK seconds, experience, the part gained while rested, the part from quests, copper.
  // gold: day, then copper by source and the net change, and how many changes that was.
  timeLedger(value) {
    const files = fileList(value?.files), places = value?.places
    if (!files) return
    const level = n => id(n) && n <= 1000, file = n => files.some(row => row[0] === n)
    const rows = table(value.rows, 400, hour, place, level, amount, ...Array(4).fill(optional(amount)), optional(copper), file)
    const quests = table(value.quests, 200, id, time, optional(amount), optional(amount), file)
    const levels = table(value.levels, 100, level, time, optional(amount), file)
    const gold = table(value.gold, 120, n => whole(n) && time(n * DAY), ...Array(8).fill(copper), whole, file)
    if (!rows?.length || !quests || !levels || !gold || !places || typeof places !== 'object' || Array.isArray(places)) return
    const names = Object.entries(places)
    if (names.length > 400 || !names.every(([key, name]) => place(key) && typeof name === 'string' && name.length <= 160 && !/[\p{Cc}|]/u.test(name))) return
    return {files, since: sinceOf(files), rows, places: Object.fromEntries(names), quests, levels, gold}
  },
  // files: also the windows left out. rows: creature, file, when its counter started in that file, its counts, and the
  // sum of the earlier counters that the file closed for this creature. Newest first.
  lootLedger(value) {
    const files = fileList(value?.files, [amount]), {rows, names} = value ?? {}
    if (!files || !Array.isArray(rows) || rows.length > LOOT_ROWS || !names || typeof names !== 'object' || Array.isArray(names)) return
    const clean = []
    for (const row of rows) {
      const [creature, file, start, counts, closed] = Array.isArray(row) && row.length === 5 ? row : []
      const open = lootCounts(counts, 60), before = closed === null ? null : lootCounts(closed, CLOSED_ITEMS)
      if (!id(creature) || !id(start) || !files.some(row => row[0] === file) || !open || before === undefined) return
      clean.push([creature, file, start, open, before])
    }
    const labels = Object.entries(names)
    if (!labels.every(([key, name]) => id(Number(key)) && typeof name === 'string' && name.length <= 160 && !/[\p{Cc}|]/u.test(name))) return
    return clean.length || files.some(row => row[3]) ? {files, since: sinceOf(files), rows: clean, names: Object.fromEntries(labels)} : undefined
  },
}
const LOOT_ROWS = 400, LOOT_ITEMS = 18_000

// Every capture brings its file's whole history, so a repeated or late one changes nothing. The newest files stay.
const stamped = section => section.data.files.map(([file, since, at, ...rest]) => [file, since, at ?? section.eventTime, ...rest])
function mergeFiles(prior, next) {
  const files = new Map()
  for (const row of [...stamped(prior), ...stamped(next)]) {
    const old = files.get(row[0])
    files.set(row[0], old ? [row[0], Math.min(old[1], row[1]), Math.max(old[2], row[2]), ...row.slice(3).map((n, i) => Math.max(n, old[i + 3]))] : row)
  }
  return [...files.values()].sort((a, b) => b[2] - a[2] || a[0] - b[0]).slice(0, FILES)
}
const later = (a, b) => (b?.[1] ?? 0) >= (a?.[1] ?? 0) ? b : a
// Within one file a counter only grows until the addon drops the creature. Its next counter starts later.
function mergeCounter(old, row) {
  if (!old) return row
  const [creature, file, start, counts, closed] = row
  if (start < old[2]) return old
  if (start === old[2]) return [creature, file, start, later(old[3], counts), later(old[4], closed)]
  return [creature, file, start, counts, closed ?? addLoot(old[4], old[3])]
}
const merges = {
  // The newest complete list of a vendor stays, and a partial one only while it is newer.
  vendors(prior, next, files, now) {
    const known = new Map()
    for (const row of [...prior.rows, ...next.rows]) {
      if (row[1] > now + DAY) continue // a wrong clock must not outlive every later visit
      const old = known.get(row[0]) ?? {}, kind = row[2] === 0 ? 'full' : 'part'
      if (!old[kind] || row[1] >= old[kind][1]) known.set(row[0], {...old, [kind]: row})
    }
    const vendors = [...known.values()].map(({full, part}) => [full, part].filter(row => row && !(row === part && full && full[1] >= part[1])))
    const newest = lists => Math.max(...lists.map(row => row[1])), special = lists => Math.max(...lists.map(row => row[4]))
    vendors.sort((a, b) => special(b) - special(a) || newest(b) - newest(a))
    const rows = [], left = [...next.more, ...prior.more]
    let size = 0, count = 0
    for (const lists of vendors) {
      const bytes = lists.reduce((sum, row) => sum + row[10].length + row[11].length, 0)
      if (count >= VENDORS || size + bytes > VENDOR_TEXT) { left.unshift(lists[0][0]); continue }
      size += bytes
      count++
      rows.push(...lists)
    }
    const held = new Set(rows.map(row => row[0]))
    return {files, rows, more: [...new Set(left)].filter(npc => !held.has(npc)).slice(0, 200)}
  },
  bossHealth(prior, next, files, now) {
    const rows = new Map([...prior.rows, ...next.rows].map(row => [`${row.at}:${row.id}`, row]))
    return {files, rows: [...rows.values()].filter(row => row.at > now - 14 * DAY).sort((a, b) => a.at - b.at).slice(-120)}
  },
  // An hour or a day of one file only grows: the version with more seconds or more changes is the later one.
  timeLedger(prior, next, files) {
    const union = (kind, key, size) => {
      const rows = new Map()
      for (const row of [...prior[kind], ...next[kind]]) {
        const old = rows.get(key(row))
        if (!old || size(row) >= size(old)) rows.set(key(row), row)
      }
      return [...rows.values()]
    }
    const rows = union('rows', row => [row[9], row[0], row[1], row[2], row[5] === null, row[8] === null].join(), row => row[3] + (row[4] ?? 0))
      .sort((a, b) => a[0] - b[0]).slice(-400)
    const used = new Set(rows.map(row => row[1]))
    return {files, rows, places: Object.fromEntries(Object.entries({...prior.places, ...next.places}).filter(([key]) => used.has(key))),
      quests: union('quests', row => row[0] + ':' + row[1], () => 0).sort((a, b) => a[1] - b[1]).slice(-200),
      levels: union('levels', row => row[0], row => row[2] ?? -1).sort((a, b) => a[1] - b[1]).slice(-100),
      gold: union('gold', row => row[10] + ':' + row[0], row => row[9]).sort((a, b) => a[0] - b[0]).slice(-120)}
  },
  lootLedger(prior, next, files) {
    const key = row => row[0] + ':' + row[1], old = new Map(prior.rows.map(row => [key(row), row])), sent = new Set(next.rows.map(key))
    const rows = []
    let items = 0
    for (const row of [...next.rows.map(row => mergeCounter(old.get(key(row)), row)), ...prior.rows.filter(row => !sent.has(key(row)))]) {
      items += row[3][4].length + (row[4]?.[4].length ?? 0)
      if (rows.length >= LOOT_ROWS || items > LOOT_ITEMS) break
      rows.push(row)
    }
    const names = {...prior.names, ...next.names}
    return {files, rows, names: Object.fromEntries(rows.filter(row => names[row[0]]).map(row => [row[0], names[row[0]]]))}
  },
}
const fileOf = {bossHealth: row => row.file, timeLedger: row => row.at(-1), lootLedger: row => row[1], vendors: row => row.at(-1)}
// Keep the rows of these files only.
function ofFiles(kind, data, files) {
  const kept = new Set(files.map(row => row[0])), out = {...data, files}
  for (const list of ['rows', 'quests', 'levels', 'gold']) if (data[list]) out[list] = data[list].filter(row => kept.has(fileOf[kind](row)))
  return historySections[kind](out)
}
const readable = (kind, section) => section?.data && historySections[kind](section.data) ? section : undefined

// The addon sends these only when they change. A helper that starts over does not have them, and nothing would send them again.
const sentOnce = ['ownfights', 'mobfights', 'statistics']

// A client that crashes never saves, and the addon drops its oldest rows, so keep what already arrived. A history is an
// extra: whatever is wrong with one must not refuse the upload that carries it.
export function mergeHistories(row, previous, now = Date.now() / 1000) {
  if (!row?.sections) return
  for (const kind of sentOnce) {
    const prior = previous?.sections?.[kind]
    if (prior && !row.sections[kind] && !row.unavailable?.[kind]) row.sections[kind] = prior
  }
  for (const [kind, merge] of Object.entries(merges)) {
    try {
      const prior = readable(kind, previous?.sections?.[kind]), next = readable(kind, row.sections[kind])
      if (!prior || !next) {
        if (prior ?? next) row.sections[kind] = prior ?? next
        else delete row.sections[kind]
        continue
      }
      const files = mergeFiles(prior, next), data = ofFiles(kind, merge(prior.data, next.data, files, now), files)
      if (data) row.sections[kind] = {...(prior.eventTime > next.eventTime ? prior : next), data}
    } catch (error) {
      console.error('History not merged', kind, error?.name)
    }
  }
}

// A merged history carries one time but holds several files. Judge each file by its own last capture.
export function certainHistory(kind, section, uncertain) {
  if (!readable(kind, section)) return
  const files = stamped(section).filter(row => !uncertain(row[2]))
  if (!files.length) return
  const data = files.length === section.data.files.length ? section.data : ofFiles(kind, section.data, files)
  return data && {...section, eventTime: Math.max(...files.map(row => row[2])), data}
}
