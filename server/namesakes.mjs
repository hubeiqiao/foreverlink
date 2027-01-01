// Released helpers send one ID for two characters that differ only by surname. The addon adds a random token
// per character, always beside the player record it describes. Cloud keeps the first record under the helper's
// ID and gives every other character a derived one. Once an ID is split nothing here guesses: an upload is filed by its
// own token, or by a time inside a login that a token already proved. A scan or fight can overtake the /live that proves
// its login, so it is held apart, never shown, until its owner is known. Anything else is refused. Until then every
// upload is accepted as it was before tokens existed.
import {canonicalClass, identityLabel} from './character-records.mjs'
import {certainHistory, historySections} from './history-schema.mjs'

const token = value => typeof value === 'string' && /^[0-9a-f]{24}$/.test(value)
const time = value => Number.isFinite(value) && value > 0 ? value : 0
const maxRecords = 8, maxTokens = 16, maxLogins = 12, maxSaves = 12
// Item data can load a few seconds after login. Then stop waiting for evidence and keep the login separate.
const equipmentWait = 120
const addonRecord = 'SavedVariables:ForeverLink identity', bagRecord = 'SavedVariables:BagBrother'

// The token belongs to exactly one player observation. A record left over from another login, or a newer login
// line without its player yet, proves nothing.
export function readClaim(row, character) {
  const player = character?.sections?.player
  const parts = row?.data?.recipes
  if (player?.source !== 'general.log' || row?.source !== 'general.log' || row.eventTime !== player.eventTime ||
      !Array.isArray(parts) || parts.length > 2) return
  let data
  try { data = JSON.parse(parts.map(part => part.name).join('')) } catch { return }
  if (!token(data?.token) || !time(data.since) || data.since > player.eventTime ||
      time(character.client?.eventTime) > player.eventTime + 2) return
  const siblings = Array.isArray(data.siblings) ? data.siblings.filter(token).slice(0, 8).filter(id => id !== data.token) : []
  const logins = readLogins(character.logins)
  return {token: data.token, since: data.since, siblings, open: data.open === true, ...(logins.length ? {logins} : {})}
}
// Logins that have ended, as [token, start, last record]. Helpers up to 0.4.84 do not send them.
const readLogins = rows => (Array.isArray(rows) ? rows.slice(-maxLogins) : []).filter(row => Array.isArray(row) && row.length === 3 &&
  token(row[0]) && time(row[1]) && time(row[2]) && row[1] <= row[2])

// The addon stores the same token with the equipment in its save, which released helpers pass on unchanged.
export function readSaveClaim(saved) {
  const equip = saved?.readiness?.equip, login = equip?.data?.login, at = Date.parse(saved?.levelAt) / 1000
  if (!token(login?.token) || !time(login.since) || !(login.since <= equip.eventTime)) return
  if (saved.levelSource === addonRecord) return login.since <= at ? {token: login.token, since: login.since} : undefined
  // A bag addon's level is dated by its file, which is always newer than ForeverLink's own player record.
  return {token: login.token, since: login.since, equipAt: equip.eventTime}
}
// The bag addon keys its rows by first name, so its level can be the other character's. Only the equipment is proven.
export function dateByEquipment(saved, at) {
  saved.level = null
  saved.levelSource = addonRecord
  saved.levelAt = new Date(at * 1000).toISOString()
}

const newest = (doc, base, since) => {
  const row = doc.characters[base]
  const times = [...Object.entries(row.sections ?? {}).filter(([key]) => key !== 'craftCooldowns').map(([, entry]) => entry),
    ...Object.values(row.recipes ?? {}), ...(row.events ?? [])].map(entry => time(entry?.eventTime))
  // While this character is current, every addon line the helper has read belongs to its login.
  if (doc.currentCharacter === base) times.push(Math.floor(time(doc.sources?.['general.log']?.lastLineAt)))
  return times.reduce((latest, at) => Math.max(latest, at), since)
}
// saves holds the player record times of filed saves. They prove those moments, not the time between.
export const proven = (record, at) => time(at) > 0 && (record.saves?.includes(at) || !!record.logins?.some(([start, end]) => at >= start && at <= end))
export const ownerAt = (family, at) => {
  const owners = family.records.filter(record => proven(record, at))
  return owners.length === 1 ? owners[0] : undefined
}
export const lastLogin = record => record?.logins?.at(-1)
// Only the newest login can still grow, and only a later one can begin. A time before that start stays unproven.
export const waits = (family, at) => time(at) > 0 && family.records.every(record =>
  !proven(record, at) && (record.logins ?? []).every(([start]) => at >= start))
// Helper IDs are two hashes. Only Cloud adds this suffix.
const suffix = /-n\d{1,2}$/
export const baseId = id => id.replace(suffix, '')
export const derivedId = id => suffix.test(id)
// Owner of held fights. No record and no upload can have this ID.
export const heldId = base => base + '-n0'

const worn = section => new Map((section?.data?.items ?? []).filter(row => row?.[1] > 0).map(row => [row[0], row[1]]))
// Gear at login equals gear at the last logout. Two characters of one class do not share half of it.
export function sameGear(before, after) {
  const old = worn(before), next = worn(after)
  if (old.size < 5 || !next.size) return
  let same = 0
  for (const [slot, item] of old) if (next.get(slot) === item) same++
  return same * 2 >= old.size
}

const job = row => canonicalClass(row?.job ?? row?.class)
// Experience never falls within a level. A different requirement means the level table changed. This only tells a
// second token apart. Without tokens it refuses nothing.
const lostExperience = (before, next) => next.level > 0 && next.level === before.level && next.xpMax > 0 &&
  next.xpMax === before.xpMax && next.xp < before.xp

function contradicts(evidence, player, alone) {
  const {identity, saved, live} = evidence, next = player.data ?? {}
  const before = live?.sections?.player
  const known = identity?.collision?.job ?? job(before?.data) ?? job(saved) ?? identity?.job
  if (known && job(next) && known !== job(next)) return true
  const level = Math.max(identity?.collision?.minLevel ?? 0,
    before?.eventTime < player.eventTime ? before.data?.level ?? 0 : 0,
    Date.parse(saved?.levelAt) / 1000 < player.eventTime ? saved.level ?? 0 : 0)
  if (next.level > 0 && next.level < level) return true
  if (before?.eventTime < player.eventTime && lostExperience(before.data, next)) return true
  // A lone character may have bought a race change.
  const race = identityLabel(before?.data?.race ?? saved?.race)
  return !alone && !!race && !!identityLabel(next.race) && race !== identityLabel(next.race)
}

// Returns the record for this login, 'wait' while its evidence is still loading, or undefined when full.
// evidence(id) reads what is stored for a record. It is only needed for a token not seen before.
function resolve(family, claim, row, base, evidence, elapsed, elsewhere) {
  const {records} = family
  const known = records.find(record => record.tokens.includes(claim.token))
  if (known) {
    const rival = known.tokens.findIndex(id => claim.siblings.includes(id))
    if (rival < 0) return known
    // Two installations that had each seen one character joined them here. This one has seen both. The first token
    // keeps the record. What it holds cannot be separated, so it stays and is labelled.
    known.unverifiedUntil = claim.since
    known.logins = []
    if (known.tokens.indexOf(claim.token) < rival) {
      known.tokens = known.tokens.filter(id => !claim.siblings.includes(id))
      return known
    }
    known.tokens = known.tokens.filter(id => id !== claim.token)
  }
  const player = row.sections.player
  const original = records[0]
  const stored = evidence(original.id)
  const empty = !stored.live && !stored.saved
  const lock = stored.identity?.collision
  const alone = !claim.siblings.length && records.length === 1 && !lock
  const theirs = record => record.tokens.some(id => claim.siblings.includes(id))
  if (!original.tokens.length && empty) return original
  // No other character is proven anywhere. A new token is then a reinstall or a second computer, whatever it wears.
  // An old name on record (open) is no proof: it can be this character before a rename.
  if (alone && !contradicts(stored, player, true)) return original
  let undecided = false
  const matches = records.filter(record => {
    const seen = record === original ? stored : evidence(record.id)
    if (theirs(record) || contradicts(seen, player, false)) return false
    const craft = seen.live?.sections?.craftCooldowns
    if (craft?.data?.installationId === claim.token || Object.hasOwn(craft?.sequences ?? {}, claim.token)) return true
    const prior = seen.live?.sections?.equip ?? seen.saved?.readiness?.equip
    const gear = row.sections.equip?.eventTime >= claim.since ? sameGear(prior, row.sections.equip) : undefined
    if (gear === undefined && worn(prior).size >= 5 && !(row.sections.equip?.eventTime >= claim.since)) undecided = true
    return gear
  })
  if (matches.length === 1) return matches[0]
  // The original record is unclaimed and every other character with this name is already elsewhere, often under a
  // helper ID of its own,
  // or the refused one is known to be another class.
  if (!original.tokens.length && !contradicts(stored, player, false) &&
      ((claim.siblings.length && !claim.open && claim.siblings.every(id => elsewhere(id) || records.some(record => record.tokens.includes(id)))) ||
       (lock && !lock.minLevel))) return original
  if (undecided && elapsed < equipmentWait) return 'wait'
  if (records.length >= maxRecords || base.length > 60) return
  const added = {id: base + '-n' + (records.length + 1), tokens: []}
  records.push(added)
  return added
}

// An earlier version did not look under other helper IDs, and split a character from its own older save. This login names
// every character with its first name that the addon knows. When each of the others has an ID of its own, nobody else
// can own the unclaimed original. Returns the record to join with it. evidence is as in resolve.
export function splitFromItself(family, claim, elsewhere, evidence) {
  const [original, own, more] = family.records
  if (!own || more || original.tokens.length || !own.tokens.length || claim.open || !claim.siblings.length || claim.siblings.length > 7) return
  const all = [claim.token, ...claim.siblings], first = own.logins?.[0]?.[0]
  if (!all.some(id => own.tokens.includes(id)) || !all.every(id => own.tokens.includes(id) || elsewhere(id))) return
  const old = evidence(original.id), now = evidence(own.id)
  const player = now.live?.sections?.player
  if (!old.saved || old.live?.sections?.player || old.identity?.collision || !player || !(Date.parse(old.saved.levelAt) / 1000 < first)) return
  return job(old.saved) && !contradicts(old, player, false) ? own : undefined
}
// The save as it would be without the split: the newer one, with what only the older one holds.
export function joinSaves(old, next) {
  if (!old || !next) return next ?? old
  const saved = {...next.characters[0]}
  for (const key of personal) if (saved[key] === undefined && old.characters[0][key] !== undefined) saved[key] = old.characters[0][key]
  const doc = {...next, characters: [saved], savedUTC: {...old.savedUTC, ...next.savedUTC}}
  for (const key of markets) if (!doc[key] && old[key]) doc[key] = old[key]
  return doc
}

export const newFamily = base => ({records: [{id: base, tokens: []}]})
export const separated = family => family?.records.length > 1

// Only a capture from the proven login itself extends it. A later one without the token may be another login, and
// storage can have merged its sections into this capture, so the login ends before it.
function extendLogin(record, base, {live, lastLineAt}) {
  const last = lastLogin(record), at = live?.sections?.player?.eventTime
  if (!last || !(at >= last[0] && at <= last[1])) return
  const seen = newest({currentCharacter: base, characters: {[base]: live}, sources: {'general.log': {lastLineAt}}}, base, last[0])
  last[1] = Math.max(last[1], Math.min(seen, ...(record.unproven ?? []).filter(start => start > last[1]).map(start => start - 1)))
}

// While an ID is one character, an upload that proves no owner is accepted like any other. Note when it began. If a
// second character turns up, everything from there to the next proven login is withdrawn.
export function noteUnproven(record, at, base, stored) {
  if (!time(at) || proven(record, at)) return
  // The upload will replace the capture that shows how far the last proven login went.
  extendLogin(record, base, stored)
  const starts = [...record.unproven ?? [], at].sort((a, b) => a - b)
  record.unproven = starts.filter((start, i) => !i || record.logins?.some(([login]) => login > starts[i - 1] && login <= start))
}
export function uncertainAfter(record, after) {
  const spans = (record.unproven ?? []).map(start =>
    [start, Math.min(...(record.logins ?? []).map(([login]) => login).filter(login => login > start), Infinity)])
  return at => !proven(record, at) && (at > after || spans.some(([start, end]) => at >= start && at < end))
}

// Remove what does not belong to this character from its stored live record.
export function withoutUncertain(row, uncertain) {
  const next = structuredClone(row)
  for (const [key, entry] of Object.entries(next.sections ?? {})) {
    if (Object.hasOwn(historySections, key)) {
      const kept = certainHistory(key, entry, uncertain)
      if (kept) next.sections[key] = kept
      else delete next.sections[key]
    } else if (uncertain(key === 'craftCooldowns' ? entry.lineTime : entry.eventTime)) delete next.sections[key]
    else if (key === 'guildbank') {
      entry.data.tabs = entry.data.tabs.filter(tab => !uncertain(tab.at))
      if (!entry.data.tabs.length) delete next.sections[key]
    }
  }
  for (const part of ['recipes', 'unavailable']) {
    for (const [key, entry] of Object.entries(next[part] ?? {})) if (uncertain(entry.eventTime)) delete next[part][key]
  }
  for (const part of ['events', 'errors']) if (next[part]) next[part] = next[part].filter(entry => !uncertain(entry.eventTime))
  for (const part of ['encounterEnd', 'pendingThreat']) if (uncertain(next[part]?.at)) delete next[part]
  if (uncertain(next.client?.eventTime)) delete next.client
  return next
}

// Returns how far each login was proven when a namesake first became known.
// Without a namesake only the player record's time is kept, so an upload with the same one adds no write.
function track(family, base, evidence) {
  const ends = {}
  if (family.strict) return ends
  family.strict = true
  for (const other of family.records) {
    if (!other.logins?.length) continue
    extendLogin(other, base, evidence(other.id))
    ends[other.id] = lastLogin(other)[1]
  }
  return ends
}

// An addon session ID is the second in which the addon loaded, modulo 2^20, and three random digits. The login starts when
// its saved variables are read, a moment later. So a record's key names its login, also one that a /reload has ended.
const sessionRange = 2 ** 20, sessionStart = 10
function extendBySession(family, doc, base) {
  const logins = family.records.flatMap(record => record.logins ?? []).sort((a, b) => a[0] - b[0])
  for (const {key, eventTime: at} of [...(doc.farm?.events ?? []), ...(doc.characters[base]?.events ?? [])]) {
    const session = /^([0-9a-f]{4,8}):\d+$/.exec(key)?.[1]
    const login = session && logins.findLast(([start]) => at >= start)
    if (!login || at <= login[1] || at - login[0] >= sessionRange) continue
    const loaded = Math.floor(parseInt(session, 16) / 1000)
    if ((login[0] - loaded + sessionRange) % sessionRange <= sessionStart) login[1] = at
  }
}

// While its socket is open a helper uploads only when the player asks, so a login can go on long after its last /live. The
// helper then says how far its log followed each login that has ended. One addon session wrote all of it, so this proves what
// a /live at that moment would have proven, and no more: it ends where another character is known to begin.
function addLogins(family, claim) {
  // What came before a full list is forgotten, also where another character was playing.
  const from = Math.max(...family.records.map(({logins}) => logins?.length >= maxLogins ? logins[0][0] : 0))
  for (const [id, since, last] of claim.logins ?? []) {
    const record = family.records.find(record => record.tokens.includes(id))
    if (!record || since >= claim.since || since < Math.max(from, record.unverifiedUntil ?? 0)) continue
    const others = family.records.filter(other => other !== record).flatMap(other => other.logins ?? [])
    if (others.some(([start, end]) => start <= since && end >= since)) continue
    const logins = record.logins ??= [], login = logins.find(([start]) => start === since)
    const starts = [claim.since, ...others.map(([start]) => start).filter(start => start > since),
      ...(record.unproven ?? []).filter(start => start > (login?.[1] ?? since - 1))]
    const end = Math.min(last, ...starts.map(start => start - 1))
    if (login) login[1] = Math.max(login[1], end)
    else if (end >= since) record.logins = [...logins, [since, end]].sort((a, b) => a[0] - b[0]).slice(-maxLogins)
  }
}

// Records the claim and login even if the upload itself is refused later: both are facts about the past.
// Returns {record, ends}. Without a record the login is still undecided.
export function claimRecord(family, claim, doc, base, evidence, elsewhere = () => false) {
  const row = doc.characters[base]
  const record = resolve(family, claim, row, base, evidence, (doc.updatedAt ?? doc.heartbeat?.at ?? 0) - claim.since, elsewhere)
  // From here on nothing is filed under this ID without a proven login, even while this one is undecided.
  const ends = record === 'wait' || separated(family) || claim.siblings.length || evidence(base).identity?.collision
    ? track(family, base, evidence) : {}
  // A namesake known only from a class lock is kept out by its class. One known by its token can be any class.
  if (family.strict) family.siblings = !!family.siblings || claim.siblings.length > 0
  if (!record || record === 'wait') {
    // This login is not decided, but the ones before it are. What they prove must not be withdrawn.
    if (family.strict) addLogins(family, claim)
    return {ends}
  }
  if (!record.tokens.includes(claim.token)) {
    if (!record.tokens.length) {
      const {live, saved} = evidence(record.id)
      // Nothing proved whose uploads these were. They stay, and are labelled if a second character appears.
      if (live || saved) record.unverifiedUntil = claim.since
    }
    record.tokens = [...record.tokens, claim.token].slice(-maxTokens)
  }
  const logins = record.logins ??= [], end = family.strict ? newest(doc, base, claim.since) : row.sections.player.eventTime
  const login = logins.find(row => row[0] === claim.since)
  if (login) login[1] = Math.max(login[1], end)
  else if (!logins.length || claim.since > logins.at(-1)[0]) {
    // A new login ends this character's previous one, and any other character's that seemed to run past it.
    for (const other of family.records) {
      for (const row of other.logins ?? []) if (row[0] < claim.since && row[1] >= claim.since) row[1] = claim.since - 1
    }
    logins.push([claim.since, end])
    record.logins = logins.slice(-maxLogins)
  }
  if (family.strict) {
    addLogins(family, claim)
    extendBySession(family, doc, base)
  }
  return {record, ends}
}

// Keep only what this login, or an earlier proven login of the same character, observed. Missing pieces come
// from the character's own stored record with their original dates. Returns the rows that belong elsewhere.
export function isolateLogin(doc, base, claim, record, family, prior) {
  const row = doc.characters[base]
  // This helper saw another character at that moment. A login on a second computer does not change that.
  const foreign = (claim.logins ?? []).filter(([id]) => !record.tokens.includes(id))
  const own = at => at >= claim.since || (proven(record, at) && !foreign.some(([, start, end]) => at >= start && at <= end))
  for (const [key, entry] of Object.entries(row.sections)) {
    if (key === 'craftCooldowns') {
      // Its eventTime is a receipt. Use the character's own counter ID or the log line.
      if (entry.data?.installationId !== claim.token && !own(entry.lineTime)) delete row.sections[key]
    } else if (key === 'guildbank' && own(entry.eventTime)) {
      entry.data.tabs = entry.data.tabs.filter(tab => own(tab.at))
      if (!entry.data.tabs.length) delete row.sections[key]
    } else if (!own(entry.eventTime)) delete row.sections[key]
  }
  for (const part of ['recipes', 'unavailable']) {
    for (const [key, entry] of Object.entries(row[part] ?? {})) if (!own(entry.eventTime)) delete row[part][key]
  }
  if (row.client && !own(row.client.eventTime)) delete row.client
  if (row.errors) row.errors = row.errors.filter(entry => own(entry.eventTime))
  if (row.encounterEnd && !own(row.encounterEnd.at)) delete row.encounterEnd
  if (row.pendingThreat && !own(row.pendingThreat.at)) delete row.pendingThreat
  if (row.events) {
    row.events = [...new Map([...(prior?.events ?? []), ...row.events.filter(event => own(event.eventTime))]
      .map(event => [event.key, event])).values()].slice(-300)
  }
  for (const [key, entry] of Object.entries(prior?.sections ?? {})) {
    // Storage carries the cooldown record across by its own counter.
    if (key !== 'craftCooldowns' && !row.sections[key] && !row.unavailable?.[key]) row.sections[key] = structuredClone(entry)
  }
  for (const [key, entry] of Object.entries(prior?.recipes ?? {})) {
    row.recipes ??= {}
    if (!row.recipes[key] && !row.unavailable?.recipes) row.recipes[key] = structuredClone(entry)
  }
  // A house-wide series mixes both characters' visits and carries no login time.
  delete doc.priceHistory
  delete doc.historyCoverage
  return splitHistory(doc, own, record, family)
}

// Farm events and fights carry their own times. File each under the character whose login contains it.
export function splitHistory(doc, own, record, family) {
  const elsewhere = new Map(), held = []
  let excluded = 0
  for (const [field, rows] of [['farm', 'events'], ['combat', 'encounters']]) {
    if (!Array.isArray(doc[field]?.[rows])) continue
    const kept = []
    for (const entry of doc[field][rows]) {
      const other = own(entry.eventTime) ? record : ownerAt(family, entry.eventTime)
      if (!other && field === 'combat' && waits(family, entry.eventTime)) held.push(entry)
      else if (!other) excluded++
      else if (other === record) kept.push(entry)
      else {
        const target = elsewhere.get(other.id) ?? elsewhere.set(other.id, {characters: {[other.id]: {}}}).get(other.id)
        ;(target[field] ??= {id: other.id, [rows]: []})[rows].push(entry)
      }
    }
    doc[field][rows] = kept
  }
  return {elsewhere: [...elsewhere.values()], excluded, held}
}

export function renameLive(doc, base, id) {
  if (doc.currentCharacter === base) doc.currentCharacter = id
  if (doc.characters?.[base]) doc.characters = {[id]: doc.characters[base]}
  for (const field of ['farm', 'combat']) if (doc[field]?.id === base) doc[field].id = id
}

// A save names no surname, but the helper compares the full name before it adds ForeverLink's own player record,
// equipment, pet and stats. All of those belong to one character, so a proven time of any of them proves the rest.
// /live follows only a question, so the player record is usually newer than the last proven moment. Most other fields
// have no time of their own or are keyed by first name, so they never move between characters.
export function saveOwner(family, doc, claim) {
  const [saved] = doc.characters
  const at = Date.parse(saved.levelAt) / 1000
  if (saved.levelSource !== addonRecord || !time(at)) return
  const times = [at, ...Object.values(saved.readiness ?? {}).map(entry => entry?.eventTime).filter(seen => seen <= at)]
  const owners = new Set(times.map(seen => ownerAt(family, seen)).filter(Boolean))
  if (claim) {
    const named = family.records.find(record => record.tokens.includes(claim.token))
    if (!named) return
    owners.add(named)
  }
  return owners.size === 1 ? [...owners][0] : undefined
}
export function noteSave(record, doc) {
  const at = Date.parse(doc.characters[0].levelAt) / 1000
  if (!proven(record, at)) record.saves = [...record.saves ?? [], at].slice(-maxSaves)
}
const markets = ['auctionScans', 'auctionHistory', 'auctionPostings']
const personal = ['equipment', 'bags', 'bank', 'questieCompleted', 'savedRecipes', 'context']
// An earlier version filed a bag addon's rows under the token of the saved equipment. Such a save has no level, and
// its other addon files are newer than that equipment. Rows carried over by isolateSave keep an older date.
export function withdrawBagRows(snapshot) {
  const [saved] = snapshot?.characters ?? [], at = Date.parse(saved?.levelAt)
  if (!saved || saved.level !== null || saved.levelSource !== addonRecord) return snapshot
  const other = Object.entries(snapshot.savedUTC ?? {}).filter(([key, date]) => !key.endsWith('-ForeverLink') && Date.parse(date) >= at)
  if (!other.length) return snapshot
  const {bankSavedAt, ...next} = structuredClone(snapshot)
  for (const key of personal) delete next.characters[0][key]
  for (const [key] of other) delete next.savedUTC[key]
  return next
}
// What each part of the saved context holds: its fields, and the dates of the files it came from.
const contextParts = {ledger: [['ledger'], ['ledger']], bindings: [['bindings', 'money'], ['bindings']], attune: [['attune'], ['attune']],
  reputation: [['reputation'], ['reputation']], runs: [['runs'], ['runs', 'nit']]}
// Parts that stand beside the context, by the file they came from.
const saveParts = {bags: [['equipment', 'bags', 'bank'], '-BagBrother'], questie: [['questieCompleted'], '-Questie']}
// Current helpers list the parts whose every record names the character in full, and mark a visit that only
// ForeverLink's own events place here. Those are kept by first name. Used once to file the save, never stored.
export function takeNameProof(doc) {
  const {context, level, levelSource, levelAt} = doc.characters?.[0] ?? {}
  const proof = {parts: context?.full_name ?? [], unsure: new Set(), ...(levelSource === bagRecord ? {level: {level, levelSource, levelAt}} : {})}
  if (!context) return proof
  delete context.full_name
  for (const row of context.runs?.entries ?? []) {
    if (row.observed) proof.unsure.add(row)
    delete row.observed
  }
  return proof
}
function namedContext(context, before, {parts, unsure}) {
  if (!context || !parts.length) return before
  const next = {...before, saved_at: {...before?.saved_at}}
  for (const part of parts) {
    if (!contextParts[part]) continue
    const [fields, files] = contextParts[part]
    for (const [to, from, keys] of [[next, context, fields], [next.saved_at, context.saved_at ?? {}, files]]) {
      for (const key of keys) {
        if (from[key] === undefined) delete to[key]
        else to[key] = from[key]
      }
    }
  }
  if (!parts.includes('runs') || !context.runs) return next
  const {owner_observation_at, ...runs} = context.runs
  next.runs = {...runs, entries: (runs.entries ?? []).filter(row => !unsure.has(row))}
  if (unsure.size) {
    const until = Math.max(runs.unattributed_until ?? 0, ...[...unsure].map(row => row.enter + 3600))
    const saved = Math.max(0, ...['runs', 'nit'].map(key => Date.parse(context.saved_at?.[key]) / 1000 || 0))
    next.runs.unattributed_until = until
    if (until > saved) next.runs.window = {entries: next.runs.entries.filter(row => row.enter > saved - 3600 && row.counts_toward_window !== false).length,
      minutes_until_next_slot: null, complete: false}
  }
  return next
}
// proof is given only when the save itself showed whose it is. The full name that the helper matched is then this character's.
export function isolateSave(doc, record, prior, player, proof) {
  const [saved] = doc.characters, own = at => proven(record, at)
  const before = prior?.characters?.[0]
  const next = {...saved, id: record.id, job: player?.class ?? null, race: player?.race ?? null}
  for (const key of personal) {
    if (before?.[key] === undefined) delete next[key]
    else next[key] = before[key]
  }
  const named = Object.entries(saveParts).filter(([part]) => proof?.parts.includes(part)).map(([, held]) => held)
  for (const [fields] of named) {
    for (const key of fields) {
      if (saved[key] === undefined) delete next[key]
      else next[key] = saved[key]
    }
  }
  const bags = !!proof?.parts.includes('bags')
  // dateByEquipment removed the level because a bag addon's row can be the other character's. This one is not.
  if (bags && proof.level) Object.assign(next, proof.level)
  if (proof) {
    const context = namedContext(saved.context, before?.context, proof)
    if (context) next.context = context
  }
  if (!(bags && saved.cashSource === bagRecord) && (saved.cashSource !== addonRecord || !own(Date.parse(saved.cashAt) / 1000))) {
    next.copper = null
    delete next.cashAt
    delete next.cashSource
  }
  doc.characters = [next]
  // What was carried over keeps the date of its own save.
  doc.savedUTC = {...prior?.savedUTC, ...Object.fromEntries(Object.entries(doc.savedUTC ?? {}).filter(([key]) =>
    ['-ForeverLink', ...named.map(([, file]) => file)].some(file => key.endsWith(file))))}
  for (const key of markets) {
    if (prior?.[key]) doc[key] = prior[key]
    else delete doc[key]
  }
}

// Scans keep the time the auction house was read. The price history mixes both characters' visits.
// Without a record none of these characters is active. Returns the scans to hold, or {rejected}.
export function isolateMarket(doc, base, record, family, previous) {
  const kept = {}, held = {}
  let foreign = !record, refused = false
  for (const [key, scan] of Object.entries(doc.scans[base] ?? {})) {
    const at = scan?.data?.at, owner = ownerAt(family, at)
    if (owner && owner === record) kept[key] = scan
    else if (waits(family, at)) held[key] = scan
    else {
      refused = true
      foreign ||= !!owner
    }
  }
  const waiting = Object.keys(held).length > 0
  if (!waiting && !Object.keys(kept).length && (refused || !record)) return {rejected: foreign ? 'different_character' : 'identity_conflict'}
  if (record) {
    doc.scans = Object.keys(kept).length ? {[record.id]: kept} : {}
    const history = previous?.priceHistory?.[record.id]
    doc.priceHistory = history ? {[record.id]: history} : {}
    if (previous?.historyCoverage) doc.historyCoverage = previous.historyCoverage
    else delete doc.historyCoverage
  }
  return waiting ? {held: {...doc, scans: {[base]: held}, priceHistory: {}}} : {}
}
