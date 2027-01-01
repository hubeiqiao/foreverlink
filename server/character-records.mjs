import {steps} from './player-steps.mjs'
// File tokens and localized display names (including gendered forms) are
// comparable only when both resolve to a known class. Never guess from a label.
const classNames = {
  warrior: 'Krieger|Kriegerin|Guerrier|Guerrière|Guerrero|Guerrera|Воин|Воительница|战士|戰士|전사|Guerreiro|Guerreira|Guerriero|Guerriera',
  paladin: 'Paladinin|Paladine|Paladín|Paladina|Паладин|圣骑士|聖騎士|성기사|Paladino',
  hunter: 'Jäger|Jägerin|Chasseur|Chasseuse|Chasseresse|Cazador|Cazadora|Охотник|Охотница|猎人|獵人|사냥꾼|Caçador|Caçadora|Cacciatore|Cacciatrice',
  rogue: 'Schurke|Schurkin|Voleur|Voleuse|Pícaro|Pícara|Разбойник|Разбойница|潜行者|潛行者|盗贼|盜賊|도적|Ladino|Ladina|Ladro|Ladra',
  priest: 'Priester|Priesterin|Prêtre|Prêtresse|Sacerdote|Sacerdotisa|Sacerdotessa|Жрец|Жрица|牧师|牧師|사제',
  shaman: 'Schamane|Schamanin|Chaman|Chamane|Chamán|Chamana|Шаман|Шаманка|萨满|薩滿|萨满祭司|薩滿祭司|주술사|Xamã|Sciamano|Sciamana',
  mage: 'Magier|Magierin|Mago|Maga|Маг|Волшебница|法师|法師|마법사',
  warlock: 'Hexenmeister|Hexenmeisterin|Démoniste|Brujo|Bruja|Чернокнижник|Чернокнижница|术士|術士|흑마법사|Bruxo|Bruxa|Stregone|Strega',
  druid: 'Druide|Druidin|Druidesse|Druida|Друид|Друидка|德鲁伊|德魯伊|드루이드|Druido',
  deathknight: 'Death Knight|Todesritter|Todesritterin|Chevalier de la mort|Chevalière de la mort|Caballero de la Muerte|Caballera de la Muerte|Рыцарь смерти|死亡骑士|死亡騎士|죽음의 기사|Cavaleiro da Morte|Cavaleira da Morte|Cavaliere della Morte',
  monk: 'Mönch|Nonne|Moine|Moniale|Monje|Monja|Монах|Монахиня|武僧|수도사|Monge|Monaco|Monaca',
  demonhunter: 'Demon Hunter|Dämonenjäger|Dämonenjägerin|Chasseur de démons|Chasseuse de démons|Cazador de demonios|Cazadora de demonios|Охотник на демонов|Охотница на демонов|恶魔猎手|惡魔獵人|악마사냥꾼|Caçador de Demônios|Caçadora de Demônios|Cacciatore di Demoni|Cacciatrice di Demoni',
  evoker: 'Rufer|Ruferin|Évocateur|Évocatrice|Evocador|Evocadora|Пробудитель|Пробудительница|唤魔师|喚能師|기원사|Conjurante|Evocatore|Evocatrice',
}
function aliasIndex(groups, key) {
  const index = new Map()
  for (const [token, names] of Object.entries(groups)) {
    index.set(token, token)
    for (const name of names.split('|')) index.set(key(name), token)
  }
  return index
}
const classes = aliasIndex(classNames, name => name.toLowerCase())

export function canonicalClass(raw) {
  if (typeof raw === 'string' && raw.length <= 64) return classes.get(raw.normalize('NFC').trim().toLowerCase())
}

export function normalizedLabel(raw) {
  if (typeof raw !== 'string' || raw.length > 64) return
  const value = raw.normalize('NFC').toLowerCase().replace(/[\s_-]/gu, '')
  if (value && value !== 'unknown' && value !== '未知') return value
}

// The eight Forever races in quest-tools. UnitRace uses Scourge for Undead.
const races = aliasIndex({
  human: 'Mensch|Humain|Humaine|Humano|Humana|Человек|人类|人類|인간|Umano|Umana',
  orc: 'Orcin|Orque|Orco|Orca|Орк|Орчиха|兽人|獸人|오크',
  dwarf: 'Zwerg|Zwergin|Nain|Naine|Enano|Enana|Дворф|Дворфийка|矮人|드워프|Anão|Anã|Nano|Nana',
  nightelf: 'Nachtelf|Nachtelfe|Elfe de la nuit|Elfo de la noche|Elfa de la noche|Ночной эльф|Ночная эльфийка|暗夜精灵|暗夜精靈|夜精灵|夜精靈|나이트 엘프|Elfo Noturno|Elfa Noturna|Elfo della Notte|Elfa della Notte',
  undead: 'Scourge|Untoter|Untote|Mort-vivant|Morte-vivante|No-muerto|No-muerta|Нежить|亡灵|亡靈|不死族|언데드|Morto-vivo|Morta-viva|Non Morto|Non Morta',
  tauren: 'Taure|Taurin|Taurène|Таурен|Тауренка|牛头人|牛頭人|타우렌',
  gnome: 'Gnom|Gnomin|Gnomo|Gnoma|Гном|Гномка|侏儒|地精|노움',
  troll: 'Trollin|Trollesse|Trol|Тролль|Троллиха|巨魔|食人妖|트롤',
}, normalizedLabel)

export function identityLabel(raw) {
  return races.get(normalizedLabel(raw))
}

// Keep the newest nonempty observation. Only another disagreement extends a warning.
// Race changes are possible on a single character, so that signal is shorter and weaker.
const warningWindow = {job: 7 * 86400_000, race: 86400_000}
const label = (row, field) => field === 'job' ? canonicalClass(row?.job ?? row?.class) : identityLabel(row?.race)

function observeAt(at, previous, ...observations) {
  const identity = {...previous}
  // Older records could attach a deadline to an unidentified display label.
  if (identity.jobUntil && !canonicalClass(identity.job)) delete identity.jobUntil
  if (identity.raceUntil && !identityLabel(identity.race)) delete identity.raceUntil
  for (const row of observations) {
    for (const field of ['job', 'race']) {
      const value = label(row, field)
      if (!value) continue
      const before = label(identity, field)
      if (before && before !== value) identity[field + 'Until'] = at + warningWindow[field]
      identity[field] = value
    }
  }
  return identity
}

export function observeIdentity(previous, ...observations) {
  return observeAt(Date.now(), previous, ...observations)
}

// Compare each source with its own last capture. A heartbeat, a switch or a
// newer save of the same fields must not replay an old disagreement. An
// omitted source is unchanged. An explicit null means it is no longer present.
export function observeChanges(previous, snapshot, player, nextSaved = snapshot?.characters?.[0], nextPlayer = player?.data) {
  const changed = (before, after) => {
    const delta = {}
    for (const field of ['job', 'race']) {
      const value = label(after, field)
      if (value && value !== label(before, field)) delta[field] = value
    }
    return delta
  }
  const initial = previous ?? capturedIdentity(snapshot, player)
  const identity = observeIdentity(initial, changed(snapshot?.characters?.[0], nextSaved), changed(player?.data, nextPlayer))
  return reconcileRace(identity, nextSaved, nextPlayer)
}

// A single source repeating itself is not corroboration. Agreement between the
// current snapshot and live player resolves a race change, even on a cold read.
export function reconcileRace(identity, saved, player) {
  if (!identity?.raceUntil) return identity
  const race = identityLabel(saved?.race)
  if (!race || race !== identityLabel(player?.race)) return identity
  const {raceUntil, ...settled} = identity
  return {...settled, race}
}

function snapshotTime(snapshot) {
  const saved = snapshot?.characters?.[0]
  const generation = snapshot?.generation ?? 0
  return Object.values(snapshot?.savedUTC ?? {}).reduce((latest, time) =>
    Math.max(latest, Date.parse(time) || 0), Math.max(Date.parse(saved?.cashAt) || 0, Date.parse(saved?.levelAt) || 0))
    || (generation < 1e11 ? generation * 1000 : generation)
}

// Legacy documents may predate the stored identity. Date any disagreement
// from the captures themselves, never from the time of a tool call.
export function capturedIdentity(snapshot, player) {
  const at = Math.max(snapshotTime(snapshot), (player?.eventTime || player?.lineTime || 0) * 1000)
  return observeAt(at, null, snapshot?.characters?.[0], player?.data)
}

// For same-name folders in one numeric bucket, old helpers hash the same key. They
// strip the GUID before upload. Keep the original record instead of inventing
// a new owner for a bank, mailbox or history batch with no independent ID.
const level = row => Number.isInteger(row?.level) && row.level > 0 && row.level <= 255 ? row.level : 0
export function collisionGuard(identity, saved, player, next, live) {
  const lock = identity?.collision
  const job = lock?.job ?? label(saved, 'job') ?? label(player?.data, 'job') ?? label(identity, 'job')
  const incoming = label(next, 'job')
  // A bare historical class label, without a name or level, may be a stale
  // display label. Retain the existing advisory for those incomplete records.
  const known = saved ?? player?.data
  const changed = job && incoming && job !== incoming &&
    (known?.name || level(known) || level(player?.data) || level(next))
  // Do not compare a stale BagBrother level with a newer live one. Race alone
  // can change legitimately, and a log re-read is not a new observation.
  const before = live ? player?.data : saved
  const newer = live ? live.source === 'general.log' && live.eventTime > player?.eventTime
    : Date.parse(next?.levelAt) > Date.parse(saved?.levelAt)
  const dropped = newer && level(next) && level(next) < level(before)
  if (!lock && !changed && !dropped) return
  const collision = lock ?? {job, minLevel: dropped ? level(before) : 0,
    ...(classConflict(identity) ? {unverifiedThrough: Date.now() / 1000} : {})}
  const blocked = !next || !!dropped || (!!collision.job && incoming !== collision.job) || level(next) < collision.minLevel
  return {collision, blocked}
}

// The helper can send the other character's cached sections and unacknowledged
// events again on the original character's next login. The storage windows
// need a new log observation. A tie without line times proves no ordering.
export function isolateReturn(doc, row) {
  const player = row.sections.player
  const start = player.source === 'general.log' && player.eventTime > 0 ? player.eventTime : Infinity
  for (const key of ['bank', 'mail', 'guildbank']) {
    const section = row.sections[key]
    if (!section) continue
    const laterLine = section.eventTime === start && player.lineTime != null && section.lineTime > player.lineTime
    // Each guild tab has its own clock. Only the enclosing record has a log line time.
    if (section.source !== 'general.log' || !(section.eventTime > start || laterLine) ||
        (key === 'guildbank' && section.data.tabs.some(tab => tab.at <= start))) delete row.sections[key]
  }
  for (const key of ['equip', 'skills', 'craftCooldowns']) {
    if (!(row.sections[key]?.eventTime >= start)) delete row.sections[key]
  }
  for (const [key, recipe] of Object.entries(row.recipes ?? {})) {
    if (!(recipe.eventTime >= start)) delete row.recipes[key]
  }
  const current = event => event.eventTime >= start
  if (row.events) row.events = row.events.filter(current)
  let excluded = 0
  for (const [batch, key] of [[doc.farm, 'events'], [doc.combat, 'encounters']]) {
    if (!batch?.[key]) continue
    const rows = batch[key]
    batch[key] = rows.filter(current)
    excluded += rows.length - batch[key].length
  }
  return excluded
}

export function classConflict(identity) {
  return !identity?.settled && (!!identity?.collision || (identity?.jobUntil > Date.now() && !!canonicalClass(identity.job)))
}

// Before Cloud refused collisions, a class warning could coexist with the
// sibling's storage. Hide that evidence on reads without changing a historical
// document. Once locked, freshly opened log windows become usable again.
export function hideMixedStorage(input) {
  const {identity, owner, snapshot, live} = input
  if (!identity?.settled && !classConflict(identity)) return
  const through = identity.settled || identity.collision ? identity.collision?.unverifiedThrough : Infinity
  if (!through) return
  const saved = snapshot?.characters?.[0]
  if (saved?.bank) input.snapshot = {...snapshot, characters: [{...saved, bank: undefined}]}
  const row = live?.characters?.[owner]
  if (!row) return
  const sections = {...row.sections}
  for (const key of ['bank', 'mail', 'guildbank']) {
    if (!(sections[key]?.source === 'general.log' && sections[key].eventTime > through) ||
        (key === 'guildbank' && sections[key].data.tabs.some(tab => tab.at <= through))) delete sections[key]
  }
  input.live = {...live, characters: {[owner]: {...row, sections}}}
}

// Only Cloud separates records, so only Cloud may promise it.
export const separateSteps = 'Update the ForeverLink addon, then log in once on each character. Each one then gets its own record.' + steps('update_addon')
export function identityWarning(identity) {
  if (identity?.settled) return identity.mixedUntil ? 'Data from before ' + new Date(identity.mixedUntil * 1000).toISOString() +
    ' may include another character with the same first name. Each now has its own record.' : undefined
  if (identity?.collision) return 'Two characters with the same first name appear to share this ID. Cloud refused the conflicting upload and kept the earlier record. Do not attribute it to the other character. ' + separateSteps
  if (classConflict(identity)) return 'Two characters with the same first name may be merged in this record. ' +
    (identity.cloud ? separateSteps : 'Verify bank, professions and equipment in game.')
  if (identity?.raceUntil > Date.now() && identityLabel(identity.race)) return 'The recorded race changed. This can happen after a race change or when two characters share the same first name. Check the character in game.'
}

// Only callers that have authenticated a single owner can register a record.
// Never enumerate arbitrary keys in a legacy multi-character document.
export function describeCharacter(snapshot, live, identity) {
  const saved = snapshot?.characters?.[0]
  const id = saved?.id ?? live?.currentCharacter
  if (!id) return null
  const character = live?.characters?.[id]
  const player = character?.sections?.player?.data
  const savedAt = snapshotTime(snapshot)
  const liveAt = character ? Math.max(live.updatedAt || live.heartbeat?.at || 0,
    ...Object.values(character.sections ?? {}).map(s => s.eventTime || s.lineTime || 0),
    ...Object.values(character.recipes ?? {}).map(r => r.eventTime || 0)) * 1000 : 0
  const time = Math.max(savedAt, liveAt)
  const warning = identityWarning(reconcileRace(identity, saved, player))
  return {...(warning ? {identityConflict: warning} : {}), id, job: player?.class ?? saved?.job ?? null, source: character && liveAt >= savedAt ? 'live' : 'snapshot',
    as_of: time > 0 && time < 1e14 ? new Date(time).toISOString() : null}
}

// What the overview says about each character, so comparing them needs no question per character.
export function withProgress(record, character) {
  const sec = character?.sections?.player, {level, xp, xpMax, rested} = sec?.data ?? {}
  if (!record || !(level > 0)) return record
  const leveling = level < 60 && Number.isSafeInteger(xp) && Number.isSafeInteger(xpMax) && xp >= 0 && xpMax > 0 && xp <= xpMax
  return {...record, level, ...(leveling ? {levelPercent: Math.floor(xp / xpMax * 1000) / 10,
    ...(Number.isSafeInteger(rested) && rested >= 0 ? {restedXp: rested, restedPercent: Math.floor(rested / xpMax * 1000) / 10} : {})} : {}),
    ...(sec.eventTime > 0 && sec.eventTime < 1e11 ? {progressAsOf: new Date(sec.eventTime * 1000).toISOString()} : {})}
}

export function characterObservation(record, current, now) {
  const at = Date.parse(record.as_of) / 1000
  return {...record, current: record.id === current, ageSeconds: at <= now ? Math.round(now - at) : null}
}

// Market uploads are independently acknowledged and may arrive before /live.
export function withMarketCapture(live, market, owner) {
  if (!owner || !market) return live
  const sections = Object.hasOwn(market.scans ?? {}, owner) ? market.scans[owner] : null
  if (!sections && !Object.hasOwn(market.priceHistory ?? {}, owner)) return live
  const character = live?.characters?.[owner]
  return {...live, currentCharacter: owner,
    characters: {[owner]: {...character, sections: {...character?.sections, ...sections}}},
    priceHistory: market.priceHistory, historyCoverage: market.historyCoverage}
}
