import {withPetRoster} from './pet-roster.mjs'
import {panelNeeds, unread} from './character-panels.mjs'
import {byKey, english, placeName, spellName} from './name-catalog.mjs'
import {blockedInstance, classicOrigin, foreverRaids, gateBeforeOpen, instanceInfo, raidSummary, unavailableInstance} from './forever-content.mjs'
import {loadedBefore, meterCause, meterUnreported} from './causes.mjs'
import { NO_PET, petless, unreadMeaning, characterCashObservation, characterLevelObservation, characterExperience, characterState, defaultCharacter, feedStatus, fullScanSources, itemNames, loadedAddonVersion, observedCharacterName, placedFight, profName, sectionFreshness } from './live-tools.mjs'
import {enchantGaps, equipmentLoadout, IN_GAME_GEAR, shootsAmmo} from './gear-tools.mjs'
import {gearScore} from './gear-score.mjs'
import {ENCHANT_RULE} from './enchant-effects.mjs'
import {activeGearAdvice, closestEncounter} from './live-schema.mjs'
import {statCaptures} from './compact-reads.mjs'
import {ownsKey} from './context-tools.mjs'
import {ownedCounter} from './known.mjs'
import {falseStart, reviewFight, reviewGroup, uncountedPetDeath} from './combat-review.mjs'
import {lifetimeBossKills} from './statistics.mjs'
import {wipeHealth} from './histories.mjs'
import {raidSupplies} from './raid-supplies.mjs'
import {GROUP_DATA_REASONS} from './group-data.mjs'
import {placeMatches, textMatches} from './instance-names.mjs'
import {mobFights} from './mob-fights.mjs'
import {spellEstimates} from './spell-damage.mjs'
import {attacksOf, classHit, hitNeeds, unknownHit, WEAPON_SKILL_NOTE as HIT_BOSS_NOTE} from './class-hit.mjs'
import {readAgain, steps} from './player-steps.mjs'

const tool = (name, title, description, properties = {}) => ({
  name, title, description,
  inputSchema: {type: 'object', properties, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
})
const lang = {type: 'string', enum: ['zh', 'en'], description: 'Name language. Defaults to English. zh gives Chinese names where available.'}
export const companionTools = [
  tool('whoami', 'Character and data sources', 'Orient a new client with the owner, available tools and their data freshness.'),
  tool('loadout_audit', 'Hunter loadout audit', 'Review equipped gear and enchants with their effect, missing Hunter abilities, lower ranks on bars or macros, unknown macro spells and remaining ammo. ' + ENCHANT_RULE,
    {lang, spec: {type: 'string', enum: ['bm', 'mm', 'surv'], description: 'Optional Hunter specialization override.'}}),
  tool('raid_ready', 'Raid readiness', 'See announced Forever raids, entry requirements, reputation gates and observed character readiness.',
    {lang, instance: {type: 'string', description: 'A Forever raid name, such as Barrow Deeps, Hyjal Summit or Onyxia.'}}),
  tool('my_combat', 'My encounter performance', 'Read damage, DPS, abilities, deaths, casts and idle time, mana, damage taken, boss versus adds damage, anonymous group rank and addon-reported threat from completed encounters with attributable owner or pet activity.',
    {lang, limit: {type: 'integer', minimum: 1, maximum: 20}, instance: {type: 'string'}}),
  tool('raid_combat', 'Group encounter breakdown', 'Read one completed boss encounter for every member of the player’s own party or raid: damage, healing and overheal, deaths with the killing ability, damage taken, interrupts, dispels, activity, hits from creature abilities that struck several members, and group pace. Never covers players outside the group.',
    {lang, encounter: {type: 'string', description: 'Encounter key from the encounters view or otherEncounters. Defaults to the latest.'},
      anonymous: {type: 'boolean', description: 'Replace member names with Player 1..N by damage, for screenshots and sharing.'}}),
  tool('pvp_status', 'PvP status', 'Read the owner’s honorable kills, current rank, progress, honor and Forever rank thresholds.'),
]
// Only boss fights are encounters. Point a question about ordinary kills at what is recorded.
const ordinaryKills = (c, measured) => {
  const loot = c?.sections?.lootLedger?.data, totals = c?.sections?.statistics?.data
  return loot || totals ? {ordinaryKills: ['Encounters are boss fights. ' + (measured ? 'ordinaryFights has the newest other fights. For counts of kills, in character view detail:'
    : 'Kills of ordinary creatures are not recorded one by one or by time. Closest, in character view detail:'),
    loot && 'section loot has the corpses this player looted per creature since recording began, which is fewer than the kills.',
    totals && 'section statistics.Creatures has the game’s lifetime creature kill totals, not split by creature name.'].filter(Boolean).join(' ')} : {}
}
// What is known about fights outside boss encounters: the measured ones, and what the player's spells should do.
const ordinary = (c, nameOf) => {
  const fights = mobFights(c, nameOf, loadedAddonVersion(c)), measured = fights?.status === 'known'
  return {...ordinaryKills(c, measured), ...(fights ? {ordinaryFights: fights} : {}), ...spellEstimates(c, nameOf)}
}
const COMBAT_FIELD_GUIDE = 'Times are seconds from the pull. In encounters, dps is the player alone, petDps the pet and totalDps both; dps in review is both. casts: total and perMinute count the player’s successful casts, and perMinute and activePct cover the whole fight, time dead included; ' +
  'activePct is the share of the fight not idle, where idle is any gap beyond 2.5 s between the player’s casts, cast starts, swings ' +
  'or shots (a cast start to its own cast success counts as active; channels and movement can read as idle). ' +
  'mana.pct is mana percent at the end of each bucketSeconds window (null where no sample), below10At is when mana first fell under 10%, ' +
  'gains counts mana energize events to the player such as potions. taken is damage the player took by source ability (id 0 Melee, -1 environment); ' +
  'killedBy is the last hit before each death. split divides player and pet damage between the boss (the creature the whole group damaged ' +
  'most, or one named like the encounter) and adds. rank is the player’s place by player+pet damage among all players seen in the log, ' +
  'with sharePct of the group total; no other player is identified. threat is the addon’s reading of the player’s own threat ' +
  'against the target and boss units: maxPct is the highest scaled threat percent (100 means the player pulled aggro), ' +
  'aggroCount how many times the player became the one being attacked, samples the number of reads (at most two a second).'
const MANA_NOTES = {
  advanced_log_off: 'No mana data: turn on Advanced Combat Logging in System > Network for mana curves.' + steps('advanced_log'),
  no_mana_samples: 'The advanced combat log was on but recorded no mana for the player (not a mana user, or no own casts were logged).',
}
const THREAT_NOTE = 'Not reported. Threat needs a ForeverLink addon 0.4.10 or newer and a game client with UnitDetailedThreatSituation.'
const RAID_FIELD_GUIDE = 'One encounter, members of the player’s own party or raid only (from the combat log’s group flags). ' +
  'Times are seconds from the pull. damage excludes overkill; petDamage is the ' +
  'member’s pets, guardians and totems. healing is effective healing (amount minus overheal); absorbs are shield absorbs credited ' +
  'to the caster. takenBy rows are [spellId, name, damage, hits] (spellId 0 Melee, -1 environment); deaths rows are ' +
  '[spellId, name, at] for the last hit before each death (null when unknown); interrupted rows are [spellId, name, count] ' +
  'for the enemy casts the member interrupted. The group deaths timeline rows are [at, player, spellId, name], first 10 in order. avoidable lists creature abilities that hit at least two members; a member’s ' +
  'avoidable rows are [spellId, hits] on those abilities, which may or may not be avoidable: judge per ability. activePct uses ' +
  'the same 2.5 s idle rule as the player’s own casts and counts time after death as idle. pace.dps is group damage per second ' +
  'in each bucketSeconds window. No class or role is recorded. self marks the player. Players are ordered by name, not by performance, ' +
  'up to 15 per page: pass offset nextOffset for the rest.'
const RAID_PAGE = 15
const RAID_PAGE_BYTES = 10_500 // The first page also carries the review. Only 40 members with full rows and long names reach this.
// The addon reads these from the game's damage meter, so they need no combat log and hold no other player's numbers.
// Checked live against a combat log (Hunter, 2026-12-24): damage was player plus pet to the point, and the hits on the pet were not in damage taken.
const METER_GUIDE = 'A fight with source damageMeter comes from the game’s damage meter, own character only. Its damage and dps include the pet’s, ' +
  'so never call them the player’s alone, and damage taken leaves out hits on the pet. It has no idle time, mana or buffs, ' +
  'and no split between player and pet or boss and adds: never judge those from it. taken.abilities name the creature, and avoidable is the game’s own mark. ' +
  'A missing or null value is unknown, not zero. Per-second numbers use meterSeconds, the meter’s own length, when it is given. ' +
  'When the combat log also recorded a pull, only the log record is listed.'
// The two clocks can differ by seconds, and wipes on one boss can follow each other quickly, so pulls are matched by overlap.
const samePullTime = (log, fight) => log.id === fight.id &&
  Math.min(log.eventTime, fight.eventTime) - Math.max(log.start ?? log.eventTime - log.duration, fight.start) >= Math.min(log.duration, fight.duration) / 2
function meterFights(c, encounters, now) {
  const sec = c?.sections?.ownfights
  const seen = f => (c.events ?? []).find(e => ['encounter', 'bosskill'].includes(e.kind) && e.data?.id === f.id && Math.abs(e.eventTime - f.eventTime) <= 60)?.data
  return (sec?.data?.fights ?? []).map(f => ({id: f.id, encounter: f.name, difficulty: f.diff, success: f.ok, start: f.start, eventTime: f.start + f.secs,
    duration: f.secs, meter: f}))
    .filter(f => f.eventTime > now - HISTORY_SECONDS && f.eventTime <= now + 60 && !encounters.some(e => samePullTime(e, f)))
    .map(f => ({...f, instance: seen(f)?.instance, encounter: f.encounter ?? seen(f)?.name ?? encounters.find(e => e.id === f.id)?.encounter}))
}
function meterNote(c, groupBlock) {
  const data = c?.sections?.ownfights?.data
  const cause = meterCause(c)
  if (cause?.state === 'unavailable') return cause.text + ' The addon reads the player’s own boss fights from it.'
  if (cause && cause.state !== 'on') return cause.text + steps('damage_meter')
  if (data) return (cause ? cause.text + ' ' : '') + 'The game’s damage meter holds no boss fight of this character yet.'
  if (!loadedBefore(c, '0.4.68')) return meterUnreported(c) + steps('boss_fight')
  if (!groupBlock) return null
  return 'Boss reviews need ForeverLink addon 0.4.68 or later. It reads the player’s own boss fights from the game’s damage meter.' +
      steps(loadedAddonVersion(c)?.localeCompare('0.4.68', 'en', {numeric: true}) < 0 && 'update_addon', 'boss_fight')
}
export const companionNames = new Set(companionTools.map(t => t.name))

const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null
const latest = values => values.filter(Boolean).sort().at(-1) ?? null
const normalized = s => String(s ?? '').normalize('NFKC').trim().toLowerCase()
const instanceKey = s => normalized(s).replace(/[^\p{L}\p{N}]/gu, '')
const asOf = (c, ...kinds) => latest(kinds.map(k => iso(c?.sections?.[k]?.eventTime)))
const localName = (row, args) => (args.lang !== 'en' && row?.nameZh) || row?.name || null

const FAMILY_KEYS = {'猫科': 'cat', '猫': 'cat', '狼': 'wolf', '野猪': 'boar', '熊': 'bear', '蝙蝠': 'bat', '风蛇': 'windserpent',
  '掠食者': 'ravager', '狐狸': 'fox', '猛禽': 'raptor', '蜘蛛': 'spider', '巨猩猩': 'gorilla', '海龟': 'turtle'}
const HUNTER_SHOTS = new Set([
  3044, 14281, 14282, 14283, 14284, 14285, 14286, 14287, // Arcane Shot
  19434, 20900, 20901, 20902, 20903, 20904, // Aimed Shot
  1978, 13549, 13550, 13551, 13552, 13553, 13554, 13555, 25295, // Serpent Sting
  2643, 14288, 14289, 14290, 25294, // Multi-Shot
  20736, 14274, 15629, 15630, 15631, 15632, // Distracting Shot
  1310687, 1310785, 1310786, // Sniper Shot
  3034, 14279, 14280, 3043, 5116, 19503, 19801, // Other stings and shots
])

function onboarding({live, snapshot, char, id, c, base, tools, db, gear, histories, scanTimes, args}) {
  const liveSections = Object.fromEntries(Object.entries(c?.sections || {}).map(([name, s]) =>
    [name, {as_of: iso(s.eventTime), source: s.source, ...sectionFreshness(c, name, base.feed.confirmedAt)}]))
  for (const [name, s] of Object.entries(c?.recipes || {})) {
    if (!name.trim()) continue
    const profession = args.lang === 'en' ? profName(name, args, db, s.data?.skillLine) : name
    liveSections['recipes:' + profession] = {as_of: iso(s.eventTime), source: s.source}
  }
  for (const [name, u] of Object.entries(c?.unavailable || {})) {
    if (!c.sections?.[name] || u.eventTime >= c.sections[name].eventTime) {
      liveSections[name] = {as_of: iso(u.eventTime), status: 'unavailable', reason: u.reason, meaning: unreadMeaning(c, name)}
    }
  }
  const [cash, cashAt, cashSource] = characterCashObservation(snapshot, char, c)
  const p = c?.sections?.player?.data
  const advice = !gear?.items && activeGearAdvice(c, p?.class ?? char?.job)
  const scans = snapshot?.auctionScans?.[char?.auctionMarket] || {}
  return {
    character: id ? {id, name: observedCharacterName(c, char) ?? null, realm: p?.realm ?? null, ...characterLevelObservation(char, c),
      class: p?.class ?? char?.job ?? null, race: char?.race ?? null, zone: (args.lang === 'en' ? placeName(db, p?.zone,
        p?.zone === p?.instance?.name ? p?.instance?.instanceID : undefined, 'instances') : p?.zone) ?? null,
      copper: cash, cash_as_of: cashAt, cash_source: cashSource,
      ...(characterExperience(c) ? {experience: characterExperience(c)} : {}), goals: snapshot?.goals ?? null} : null,
    status: id ? 'known' : 'unknown', feed: base.feed,
    as_of: latest([cashAt, ...Object.values(liveSections).map(s => s.as_of), ...Object.values(snapshot?.savedUTC || {})]),
    sources: {
      live: liveSections, channels: Object.fromEntries(Object.entries(live?.sources || {}).map(([k, v]) => [k, iso(v.lastLineAt)])),
      snapshotFiles: snapshot?.savedUTC ?? {}, characterSections: char?.context?.saved_at ?? {},
      snapshotStatic: snapshot?.staticSources ?? {}, indexedAddons: snapshot?.knowledge?.sources ?? {},
      savedAuctionScans: Object.fromEntries(Object.entries(scans).filter(([, s]) => !s?.sibling).map(([house, s]) => [house, iso(s?.at)])),
      auctionFullScans: fullScanSources(c, snapshot, char, scanTimes),
      questDatabase: db ? {as_of: db.as_of ?? null, build: db.build ?? null} : null,
      gearDatabase: advice ? {from: IN_GAME_GEAR, as_of: iso(advice.eventTime), version: null, spec: advice.data.spec}
        : gear ? {as_of: gear.as_of ?? null, version: gear.version ?? null} : null,
      combatAndFarmHistory: histories ?? null,
    },
    addon: c?.client ? {version: c.client.data?.version, build: c.client.data?.build, as_of: iso(c.client.eventTime),
      caps: c.client.data?.caps} : null,
    tools,
  }
}

function macroReferences(body) {
  return (body || '').split(/\r?\n/).flatMap(line => {
    const [, action, text] = line.match(/^\s*\/(cast|castrandom|castsequence)\s+(.+)$/i) || []
    if (!action) return []
    return text.replace(/\[[^\]]*\]/g, '').replace(/\breset=\S+\s*/gi, '')
      .split(/[;,]/).map(v => v.trim().replace(/^!/, '')).filter(v => v && v.toLowerCase() !== 'null')
  })
}

// The newest recorded fight in which the player used each spell, keyed by spell family.
function recentCasts(encounters, familyOf) {
  const casts = new Map()
  for (const e of [...encounters].sort((a, b) => b.eventTime - a.eventTime)) {
    for (const a of [...e.casts?.abilities ?? [], ...(e.abilities ?? []).filter(row => !row.pet)]) {
      const family = familyOf(a)
      if (!casts.has(family)) casts.set(family, e.eventTime)
    }
  }
  return casts
}

function audit({snapshot, live, char, c, id, now, args, base, names, db, gear, encounters}) {
  const sections = c?.sections || {}
  const bars = sections.actionbars?.data?.slots
  const macros = sections.macros?.data?.items
  const tabs = sections.spellbook?.data?.tabs
  const eq = equipmentLoadout(gear, db, snapshot, char, c, args.lang)
  const score = gearScore(eq?.items, sections.player?.data?.class ?? char?.job)
  const out = {...base, as_of: latest([asOf(c, 'actionbars', 'macros', 'spellbook', 'bags'), eq?.source.at]),
    ...(eq ? {equipment: eq.items} : {}), ...(score ? {gearScore: {...score, src: eq.source.src, as_of: eq.source.as_of}} : {}),
    ammo: withAmmo(sections.bags?.data?.ammo, names)}
  if (!Array.isArray(tabs) || !Array.isArray(bars)) {
    return {...out, status: 'unknown', reason: 'Loadout audit needs observed action slots and spellbook data.' + readAgain(c)}
  }

  // Only a confirmed Hunter can use this class-specific catalog and its rotations.
  const job = sections.player?.data?.class ?? char?.job
  const hunter = typeof job === 'string' && job.toUpperCase() === 'HUNTER'
  const catalog = hunter ? snapshot?.knowledge?.spells || [] : []
  const rotations = snapshot?.knowledge?.rotations || {}
  const unchecked = hunter && !Object.keys(rotations).length
  const families = new Map(), labels = new Map()
  for (const family of catalog) {
    for (const id of family.ids) families.set(id, family)
    for (const name of [family.name, family.nameZh]) if (name) labels.set(normalized(name), family)
  }
  // A captured bar or sanitized macro may have only an ID. Link every observed
  // rank to the same spellbook name even when no class catalog is available.
  const observed = new Map()
  const key = id => families.get(id)?.ids[0] ?? observed.get(id) ?? id
  const known = new Map(), knownNames = new Map()
  for (const spell of tabs.flatMap(t => t.spells || [])) {
    const label = normalized(spell.name)
    const family = families.get(spell.id)?.ids[0] ?? labels.get(label)?.ids[0] ?? knownNames.get(label) ?? spell.id
    observed.set(spell.id, family)
    if ((known.get(family)?.rank ?? -1) <= (spell.rank ?? 0)) known.set(family, spell)
    if (label) knownNames.set(label, family)
  }
  const talents = sections.talents?.data
  const trees = talents?.groups?.find(g => g.group === talents.active)?.trees || talents?.groups?.[0]?.trees || []
  const order = trees.map((t, i) => [t.points || 0, ['bm', 'mm', 'surv'][i]]).sort((a, b) => b[0] - a[0])
  const spec = hunter ? args.spec ?? (order[0]?.[0] > (order[1]?.[0] ?? 0) ? order[0][1] : null) : null
  const recommended = new Set(hunter ? [75, 5384, 136, 883, ...((spec ? rotations[spec] : null) ?? Object.values(rotations).flat())] : [])
  const using = new Set(), lowerRank = [], unknownMacroSpells = [], onBars = new Map()
  const rankOf = new Map(tabs.flatMap(tab => tab.spells || []).map(spell => [spell.id, spell.rank]))
  const name = (id, fallback) => localName(families.get(id), args) ??
    (args.lang === 'en' ? spellName(db, id, fallback) : fallback) ?? null
  for (const row of bars) {
    if (row.type !== 'spell') continue
    const family = families.get(row.id)?.ids[0] ?? observed.get(row.id) ?? knownNames.get(normalized(row.name)) ?? row.id
    using.add(family)
    const highest = known.get(family)
    const entry = onBars.get(row.id) ?? {spell: name(row.id, row.name ?? highest?.name), id: row.id, slots: [], ...(rankOf.get(row.id) > 0 ? {rank: rankOf.get(row.id)} : {}),
      state: !highest ? 'not_in_spellbook' : row.id === highest.id ? 'highest_learned' : 'lower_rank', ...(highest && row.id !== highest.id && highest.rank > 0 ? {highestRank: highest.rank} : {})}
    entry.slots.push(row.slot)
    onBars.set(row.id, entry)
    if (highest && row.id !== highest.id) {
      lowerRank.push({slot: row.slot, used: row.id, highest: highest.id, name: name(row.id, highest.name)})
    }
  }
  const boundMacros = new Set(bars.filter(row => row.type === 'macro').map(row => row.id))
  // The client can give the spell a macro shows as the slot's ID instead of the macro index.
  const indexes = new Set((macros || []).map(macro => macro.id))
  const shown = new Set([...boundMacros].filter(id => !indexes.has(id)).map(key).filter(family => known.has(family)))
  for (const family of shown) using.add(family)
  for (const macro of macros || []) if (macro.spells?.some(spell => shown.has(key(spell.id)))) boundMacros.add(macro.id)
  for (const macro of macros || []) for (const reference of new Set(macroReferences(macro.body))) {
    const [, spell, rank] = reference.match(/^(.*?)\s*\(\s*(?:rank|等级|等級)\s*(\d+)\s*\)$/i) || [null, reference, null]
    const family = labels.get(normalized(spell))
    const familyId = family?.ids[0] ?? knownNames.get(normalized(spell))
    const highest = known.get(familyId)
    if (!highest) {
      unknownMacroSpells.push({macro: macro.name, spell: reference.slice(0, 120)})
      continue
    }
    if (boundMacros.has(macro.id)) {
      using.add(familyId)
      if (rank && highest.rank > Number(rank)) {
        lowerRank.push({macro: macro.name, usedRank: Number(rank), highest: highest.id, name: name(highest.id, highest.name)})
      }
    }
  }
  for (const macro of macros || []) {
    if (macro.unresolved > 0) unknownMacroSpells.push({macro: macro.id, spell: null, unresolved: macro.unresolved})
    if (!boundMacros.has(macro.id)) continue
    for (const spell of macro.spells || []) {
      const family = key(spell.id), highest = known.get(family)
      if (!highest) { unknownMacroSpells.push({macro: macro.id, spell: name(spell.id)}); continue }
      using.add(family)
      if (spell.rank && highest.rank > spell.rank) lowerRank.push({macro: macro.id, usedRank: spell.rank,
        highest: highest.id, name: name(highest.id, highest.name)})
    }
  }
  // A bound shot starts Auto Shot. An active pet already satisfies Call Pet's purpose.
  const triggeredByBoundShot = [...using].some(id => HUNTER_SHOTS.has(id))
  const pet = readinessObservation('pet', characterState(live, id, now), char, observedPet)
  const covered = id => using.has(id) || (id === 75 && triggeredByBoundShot) || (id === 883 && pet?.present === true)
  const casts = recentCasts(encounters, a => families.get(a.id)?.ids[0] ?? labels.get(normalized(a.name))?.ids[0] ??
    observed.get(a.id) ?? knownNames.get(normalized(a.name)) ?? a.id)
  const offBars = [...recommended].filter(id => known.has(id) && !covered(id))
  const spellRow = id => ({id: known.get(id).id, name: name(id, known.get(id).name)})
  const castAnyway = offBars.filter(id => casts.has(id)).slice(0, 20).map(id => ({...spellRow(id),
    lastCastAt: iso(casts.get(id)), src: 'Combat log/encounters', as_of: iso(casts.get(id))}))
  return {...out, status: 'known', spec, sources: {spellbook: asOf(c, 'spellbook'), bars: asOf(c, 'actionbars'),
    macros: asOf(c, 'macros'), knowledge: snapshot?.knowledge?.sources?.DungeonsForeverClass ?? null},
    learned: known.size, occupiedSlots: bars.length, macroCount: macros?.length ?? null,
    ...(hunter && known.has(75) ? {autoShot: {bound: using.has(75), triggeredByBoundShot}} : {}),
    ...(hunter ? {} : {classNote: 'Missing and unlearned ability checks cover Hunters only. Action bars, macros and ranks are audited for every class.'}),
    missing: unchecked && !offBars.length ? null : offBars.filter(id => !casts.has(id)).map(spellRow).slice(0, 20),
    ...(castAnyway.length ? {castRecentlyButNotSeenOnBars: castAnyway,
      castRecentlyNote: 'The player cast these in recorded fights, so they are bound somewhere this capture cannot see, such as an unresolved macro. ' +
        'They are not missing. lastCastAt is the end of the newest fight that used the spell.'} : {}),
    unlearned: hunter && !catalog.length ? null : [...recommended].filter(id => families.has(id) && !known.has(id) && !casts.has(id))
      .map(id => ({id, ...classicOrigin, name: name(id), trainingLevel: families.get(id).level || null})).slice(0, 12),
    lowerRank: lowerRank.slice(0, 20), unknownMacroSpells: unknownMacroSpells.slice(0, 20),
    barSpells: [...onBars.values()],
    barMacros: (macros || []).filter(macro => boundMacros.has(macro.id)).map(macro => ({macro: macro.id,
      spells: (macro.spells || []).map(spell => ({spell: name(spell.id, known.get(key(spell.id))?.name), id: spell.id, ...(spell.rank > 0 ? {rank: spell.rank} : {})})),
      ...(macro.unresolved > 0 ? {unresolved: macro.unresolved} : {})})),
    barNote: 'barSpells covers every spell slot that was read. highest_learned: compared with the spellbook, not with what a trainer still sells. ' +
      'not_in_spellbook: its rank could not be checked. A macro spell without a rank casts the highest one. unresolved: lines in that macro whose spell was not recognised. ' +
      'The text of a macro never leaves the computer, so only the player can read it in game with /macro.',
  }
}

function withAmmo(ammo, names) {
  return ammo ? {...ammo, ...(ammo.id ? {name: names[ammo.id] ?? null} : {})} : null
}

function reputationGate(gate, snapshot, char, c, raid, now) {
  const factions = snapshot?.factions_en ?? {}
  const matches = row => [row.name, factions[row.id]].some(name => normalized(name) === normalized(gate.faction))
  const live = c?.sections?.rep
  const observed = live?.data?.factions?.find(matches)
  const saved = char?.context?.reputation?.find(matches)
  const liveAt = iso(live?.eventTime)
  const savedAt = char?.context?.saved_at?.reputation
  const useLive = observed && (!saved || (liveAt || '') >= (savedAt || ''))
  const record = useLive ? observed : saved
  const pending = !record && gateBeforeOpen(raid, gate, now)
  if (pending) return {...gate, standing: null, value: null, as_of: null, ...pending}
  return {...gate, standing: record?.label ?? record?.standing ?? null, value: record?.value ?? null,
    as_of: (useLive ? liveAt : saved && savedAt) ?? null,
    ...(record ? {origin: useLive ? 'live-game' : 'saved-game', src: useLive ? 'ForeverLink/rep' : 'Saved reputation standing'} : {}),
    gate_status: 'unconfirmed', why: 'The exact reputation threshold has not been verified.'}
}

function readinessObservation(kind, state, char, select, equipment) {
  const recent = state?.[kind]
  const saved = char?.readiness?.[kind]
  const source = recent?.source !== 'savedvariables' && state?.feed?.status === 'live' ? 'live' : 'snapshot'
  const candidates = [
    {data: recent, source, asOf: recent?.eventTime ?? null, src: `${recent?.source || 'ForeverLink'}/${kind}`},
    {data: saved?.data, source: 'snapshot', asOf: iso(saved?.eventTime), src: `Owner snapshot/ForeverLink/${kind}`},
    ...(equipment ? [equipment] : []),
  ]
  return candidates.flatMap(({data, ...stamp}) => {
    const value = select(data)
    return value ? [{...value, ...stamp}] : []
  }).sort((a, b) => (Date.parse(b.asOf) || 0) - (Date.parse(a.asOf) || 0))[0] ?? null
}

const observedPet = data => typeof data?.present === 'boolean' ? data : null

function observedDurability(data) {
  if (!Array.isArray(data?.items)) return null
  const tracked = data.items.filter(Array.isArray).flatMap(([slot, , d]) =>
    Number.isFinite(d?.cur) && Number.isFinite(d.max) && d.max > 0 ? [{slot, percent: Math.round(d.cur / d.max * 100)}] : [])
  return tracked.length ? {observedSlots: tracked.length, lowestPercent: Math.min(...tracked.map(i => i.percent)),
    low: tracked.filter(i => i.percent < 50)} : null
}

function hitComponents(data) {
  const hitModifier = Number.isFinite(data?.hitModifier) ? data.hitModifier : null
  const rangedHitModifier = Number.isFinite(data?.rangedHitModifier) ? data.rangedHitModifier : null
  const rangedHitRatingBonus = Number.isFinite(data?.ratingBonus?.rangedHit) ? data.ratingBonus.rangedHit : null
  // Addons before 0.4.71 sent 0 when no equip line had wording they know. That is not a hit of 0.
  const itemHitPercent = data?.itemHitPercent > 0 ? data.itemHitPercent : null
  // Forever's PaperDollFrame_SetHitChance adds the ranged modifier and rating conversion.
  // Captures without the ranged API use the melee modifier. The equip lines repeat what the rating bonus already holds
  // (5.7 and 5.7 on a real character), so they count only when the rating is missing.
  const native = rangedHitModifier !== null
  const parts = native ? [rangedHitModifier, rangedHitRatingBonus] : [hitModifier, rangedHitRatingBonus ?? itemHitPercent]
  if (parts.every(value => value === null)) return null
  const partial = rangedHitRatingBonus === null || parts.includes(null)
  const totalPercent = Math.round(parts.reduce((sum, value) => sum + (value ?? 0), 0) * 100) / 100
  const components = native
    ? 'Character sheet: GetRangedHitModifier() (non-rating) + GetCombatRatingBonus(CR_HIT_RANGED). Melee and direct equip hit shown for reference.'
    : 'Legacy estimate: GetHitModifier() (melee non-rating) + ranged rating %. Direct physical equip effects replace a missing rating and are otherwise shown for reference. Capture ranged modifier for the sheet total.'
  return {partial, hit: {hitModifier, rangedHitRatingBonus, itemHitPercent, totalPercent,
    ...(native ? {rangedHitModifier} : {}), totalBasis: native ? 'forever_character_sheet' : 'legacy_estimate',
    note: components + ' ' + (partial ? 'Available subtotal. ' : '') + HIT_BOSS_NOTE}}
}

function observedHit(data, ratingOnly = false) {
  const hit = hitComponents(data)?.hit
  if (!hit || (ratingOnly ? hit.rangedHitRatingBonus : hit.rangedHitModifier ?? hit.hitModifier) === null) return null
  return hit
}

const shoots = attacks => attacks.length === 1 && attacks[0] === 'ranged'

function hitOnly(current, saved, confirmedAt) {
  const captures = statCaptures(current, saved, confirmedAt)
  const attacks = attacksOf(current, saved), needs = hitNeeds(current)
  for (const capture of captures) {
    const measured = shoots(attacks) ? hitComponents(capture.data) : classHit(capture.data, attacks, needs)
    if (!measured) continue
    return {status: measured.partial ? 'partial' : 'known', ...measured.hit, src: capture.src, as_of: capture.as_of, ...capture.freshness}
  }
  if (!shoots(attacks)) return {status: 'unknown', ...unknownHit(attacks, needs), src: captures[0]?.src ?? null, as_of: captures[0]?.as_of ?? null}
  return {status: 'unknown', totalPercent: null, hitModifier: null, rangedHitRatingBonus: null, itemHitPercent: null,
    src: captures[0]?.src ?? null, as_of: captures[0]?.as_of ?? null, note: HIT_BOSS_NOTE, needs: hitNeeds(current)}
}

function raidReady({snapshot, live, c, char, id, args, now, base, names, db, gear}) {
  const date = iso(now).slice(0, 10)
  const goalDates = snapshot?.goals?.raid_dates ?? []
  const lockouts = c?.sections?.lockouts
  const owned = ownsKey(ownedCounter(snapshot, char, c, now))
  const level = c?.sections?.player?.data?.level ?? char?.level ?? null
  const raids = foreverRaids.map(raid => ({
    ...raidSummary(raid, now, owned), meets_level: level == null || raid.level == null ? null : level >= raid.level,
    gates: (raid.gates || []).map(g => reputationGate(g, snapshot, char, c, raid, now)),
    lockout_observed: lockouts?.data?.lockouts?.find(row => instanceInfo(row.name)?.name === raid.name) ?? null,
  }))
  const upcoming = goalDates.map(r => typeof r === 'string' ? {date: r} : r)
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r?.date) && r.date >= date && (!r.instance || raids.some(
      raid => raid.name === instanceInfo(r.instance)?.name &&
        r.date >= raid.opens_at.slice(0, 10)))).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5)
    .map(r => ({...r, ...(r.instance ? {instance: instanceInfo(r.instance).name} : {})}))
  const requested = args.instance || upcoming.find(r => r.instance)?.instance
  const excluded = blockedInstance(requested)
  if (excluded) return {...base, ...unavailableInstance(excluded), raids, upcoming}
  const profile = raids.find(r => r.name === instanceInfo(requested)?.name)
  if (requested && !profile) return {...base, status: 'unverified_for_forever', forever_verified: false,
    reason: 'The requested instance has no verified Forever raid entry.', raids, upcoming}
  const state = characterState(live, id, now, false, args.lang === 'en' ? {db, snapshot} : null)
  const ammo = withAmmo(state?.ammo, names)
  const savedEquipment = Array.isArray(char?.equipment) && {data: {items: char.equipment.map(row => [row.slot, row.id, row])},
    source: 'snapshot', asOf: snapshot?.savedUTC?.[id.split('-')[0] + '-BagBrother'] ?? null, src: 'SavedVariables:BagBrother/equip'}
  const durability = readinessObservation('equip', state, char, observedDurability, savedEquipment)
  const pet = readinessObservation('pet', state, char, observedPet)
  const attacks = attacksOf(c, char), needs = hitNeeds(c)
  const hit = shoots(attacks) ? readinessObservation('stats', state, char, observedHit) ??
    readinessObservation('stats', state, char, data => observedHit(data, true))
    : readinessObservation('stats', state, char, data => classHit(data, attacks, needs)?.hit) ??
      (state?.stats || char?.readiness?.stats ? unknownHit(attacks, needs) : null)
  const stats = readinessObservation('stats', state, char, data => data?.resistances ? {resistances: data.resistances} : null)
  const family = pet?.family && (FAMILY_KEYS[pet.family] ?? instanceKey(pet.family))
  const abilities = family && snapshot?.knowledge?.petAbilities?.[family]
  const selected = profile ?? null
  const meetsLevel = level == null || !selected ? null : level >= selected.level
  const attunement = selected?.attunement ?? {status: 'unknown'}
  const levelStatus = meets => meets == null ? 'unknown' : meets ? 'ready' : 'needs_level'
  const attunementStatus = a => a?.status === 'required' && a.item
    ? a.owned > 0 ? 'ready' : a.owned === 0 ? 'missing_item' : 'unknown' : a?.status ?? 'unknown'
  // Without a named raid, answer each confirmed raid rather than one unknown.
  const perRaid = (check, status) => {
    if (selected) return {check, status: status(selected)}
    const byRaid = raids.map(raid => ({instance: raid.name, status: status(raid)}))
    // With no character evidence (no level), stay unknown rather than restating static raid facts.
    return level != null && byRaid.some(row => row.status !== 'unknown') ? {check, status: 'choose_instance', byRaid}
      : {check, status: 'unknown'}
  }

  // The level and the attunement have their own reasons.
  const noPet = !pet && petless(c?.sections?.player?.data?.class ?? char?.job)
  const unread = [!durability && 'durability', ammo?.usesAmmo !== false && ammo?.count == null && shootsAmmo(c?.sections?.player?.data?.class ?? char?.job) && 'ammunition',
    !pet && !noPet && 'pet', (!hit || hit.unknown) && 'hit'].filter(Boolean)
  return {...base, status: 'known', raids, upcoming, raid: selected,
    ...(unread.length ? {checklistNeeds: `Not read yet: ${unread.join(', ')}.` + steps(unread.includes('pet') && 'pet') +
      (unread.some(check => check !== 'pet') ? readAgain(c) : '')} : {}), instance: selected?.name ?? null,
    ...(upcoming.length ? {} : {scheduleHint: 'No raid night is saved. If it matters, ask the player which raid and when, then pass that raid as instance.'}),
    level, meets_level: meetsLevel, attunement, ammo, hit,
    durability: durability && {...durability, as_of: durability.asOf,
      repairQuote: state?.repair?.copper != null ? state.repair : null},
    pet: noPet ? {...NO_PET} : pet && withPetRoster({...pet, ...(abilities?.length ? {possibleAbilities: abilities.slice(0, 8).map(a => ({name: a.name, ...classicOrigin}))} : {})}, c, args.lang === 'en' ? db : null),
    as_of: latest([asOf(c, 'bags', 'rep', 'lockouts'), state?.auras?.eventTime, durability?.asOf, pet?.asOf, hit?.asOf, stats?.asOf]),
    resistances: stats?.resistances ?? null, buffs: state?.auras?.buffs ?? null,
    ...(state?.auras?.partial ? {buffsPartial: true, buffsAsOf: state.auras.eventTime} : {}),
    ...(state?.auras?.reason || state?.auras?.state === 'as_of' && state.auras.explain ? {buffsNote: state.auras.reason ?? state.auras.explain} : {}),
    checklist: [
      perRaid('level', raid => levelStatus(raid === selected ? meetsLevel : raid.meets_level)),
      perRaid('attunement', raid => attunementStatus(raid === selected ? attunement : raid.attunement)),
      {check: 'durability', status: durability ? (durability.low.length ? 'repair' : 'ready') : 'unknown'},
      {check: 'ammo', status: ammo?.usesAmmo === false || ammo?.count == null && !shootsAmmo(c?.sections?.player?.data?.class ?? char?.job) ? 'not_applicable' :
        ammo?.count == null ? 'unknown' : ammo.count > 0 ? 'observed' : 'empty'},
      {check: 'pet', status: noPet ? 'not_applicable' : pet?.present === false ? 'call_pet' :
        pet?.happiness == null ? pet ? 'observed' : 'unknown' : pet.happiness < 3 ? 'feed_pet' : 'ready'},
      {check: 'hit', status: !hit || hit.unknown?.length === attacks.length ? 'unknown' : hit.unknown ? 'partial' : 'observed'},
    ],
    raidSupplies: raidSupplies({snapshot, live, c, char, args, now, db, resistances: stats?.resistances, raids: selected ? [selected] : raids,
      enchants: enchantGaps(gear, db, snapshot, char, c, args.lang)}),
    notes: 'Raid availability tracks the published launch window. Personal access and lockout eligibility require in-game evidence.',
  }
}

const bgMarks = {20558: 'Warsong Gulch Mark of Honor', 20559: 'Arathi Basin Mark of Honor', 20560: 'Alterac Valley Mark of Honor'}
const bgFactions = {889: 'Warsong Outriders', 890: 'Silverwing Sentinels', 509: 'The League of Arathor', 510: 'The Defilers',
  729: 'Frostwolf Clan', 730: 'Stormpike Guard'}

// The scoreboard's Honor column can stay at 0 for a whole match. Only a measured change in the
// character's own Honor, recorded by newer addons, can confirm a gain of 0.
const honorGain = ({honorGained, honorChange}) => honorGained > 0 ? honorGained : honorChange >= 0 ? honorChange : null

// Own battleground results: each match, then totals per map for efficiency comparisons.
function battlegrounds(matches) {
  if (!Array.isArray(matches) || !matches.length) return {}
  const rows = matches.map(({honorChange, winner, ...m}) => ({...m, ...(m.result !== 'win' && m.result !== 'loss' && winner > 1 ? {result: 'draw'} : {}),
    ...(m.result === 'loss' && winner === undefined ? {resultUnconfirmed: true} : {}), honorGained: honorGain({...m, honorChange}), startedAt: iso(m.startedAt), endedAt: iso(m.endedAt),
    ...(m.marks ? {marks: m.marks.map(([item, count]) => ({item, name: bgMarks[item] ?? null, count}))} : {}),
    ...(m.reputation ? {reputation: m.reputation.map(([faction, gained]) => ({faction, name: bgFactions[faction] ?? null, gained}))} : {})}))
  const byMap = new Map()
  for (const m of matches) {
    const t = byMap.get(m.map ?? 'unknown') ?? {map: m.map ?? null, matches: 0, wins: 0, losses: 0, draws: 0, unknownResults: 0, unconfirmedLosses: 0, seconds: 0, timed: 0, honor: 0, honorKnown: 0, rankPoints: 0, rankKnown: 0, queueSeconds: 0, queued: 0}
    t.matches++
    if (m.result === 'win') t.wins++
    // Addons before 0.4.71 wrote every match that was not a win as a loss, draws too. Only a row with the winner is certain.
    if (m.result === 'loss') t.losses++
    if (m.result === 'loss' && m.winner === undefined) t.unconfirmedLosses++
    if (m.result !== 'win' && m.result !== 'loss') m.winner > 1 ? t.draws++ : t.unknownResults++
    if (Number.isFinite(m.durationSeconds)) { t.seconds += m.durationSeconds; t.timed++ }
    if (Number.isFinite(m.queueSeconds)) { t.queueSeconds += m.queueSeconds; t.queued++ }
    const honor = honorGain(m)
    if (honor !== null) { t.honor += honor; t.honorKnown++ }
    if (Number.isFinite(m.rankPointsGained)) { t.rankPoints += m.rankPointsGained; t.rankKnown++ }
    byMap.set(m.map ?? 'unknown', t)
  }
  const perMap = [...byMap.values()].map(t => {
    const hours = (t.seconds + t.queueSeconds) / 3600
    return {map: t.map, matches: t.matches, wins: t.wins, losses: t.losses,
      ...(t.draws ? {draws: t.draws} : {}), ...(t.unknownResults ? {unknownResults: t.unknownResults} : {}),
      ...(t.unconfirmedLosses ? {unconfirmedLosses: t.unconfirmedLosses} : {}),
      averageMinutes: t.timed ? Math.round(t.seconds / t.timed / 6) / 10 : null,
      averageQueueMinutes: t.queued ? Math.round(t.queueSeconds / t.queued / 6) / 10 : null,
      honorGained: t.honorKnown ? t.honor : null, rankPointsGained: t.rankKnown ? t.rankPoints : null,
      ...(t.honorKnown < t.matches ? {honorUnknownMatches: t.matches - t.honorKnown} : {}),
      ...(t.rankKnown < t.matches ? {rankPointsUnknownMatches: t.matches - t.rankKnown} : {}),
      honorPerHour: hours > 0 && t.timed === t.matches && t.honorKnown === t.matches ? Math.round(t.honor / hours) : null,
      rankPointsPerHour: hours > 0 && t.timed === t.matches && t.rankKnown === t.matches ? Math.round(t.rankPoints / hours) : null}
  })
  return {battlegrounds: {matches: rows, perMap,
    note: 'The player\'s own results from the last 20 battlegrounds this character finished with ForeverLink 0.4.41 or later. Per hour counts match time plus queue time. Reputation and marks are what the character had more of after leaving.' +
      (matches.some(m => honorGain(m) === null) ? ' A null honorGained was not measured. It is not a gain of 0.' : '') +
      (matches.some(m => m.result === 'loss' && m.winner === undefined) ? ' Addons before 0.4.71 also wrote a draw as a loss, so unconfirmedLosses and resultUnconfirmed can be draws.' : '') +
      (matches.some(m => !m.marks || !m.reputation) ? ' A match without marks or reputation has no confirmed change there. Do not call it 0.' : '')}}
}

// Spendable Honor from the newer of the PvP and currency reads.
const HONOR_CURRENCY = 1792
function honorPoints(c) {
  const {pvp, meta} = c.sections
  const listed = meta?.data?.currencies?.find(row => row.id === HONOR_CURRENCY)?.quantity
  const [best] = [[pvp.data.honor, pvp, 'pvp'], [listed, meta, 'meta']]
    .filter(([value]) => Number.isFinite(value)).sort((a, b) => (b[1].eventTime ?? 0) - (a[1].eventTime ?? 0))
  if (!best) return {honor: null, honorAsOf: null, honorNote: 'Honor Points were not readable at the last capture. This is unknown, not 0. Open the PvP panel in game, then ask again.' + steps('pvp')}
  return {honor: best[0], honorAsOf: iso(best[1].eventTime), honorSource: (best[1].source || 'ForeverLink') + '/' + best[2]}
}

function pvp({snapshot, c, base}) {
  const sec = c?.sections?.pvp
  if (!sec) return {...base, status: 'unknown', as_of: null, reason: 'No live or saved PvP capture. Open the PvP panel in game, then check again.' + steps('pvp')}
  const next = Number.isFinite(sec.data.rank) ? snapshot?.knowledge?.ranks?.[sec.data.rank + 1] : null
  // Older addons stored yesterday's dishonorable kills as yesterdayHonor.
  const {matches, yesterdayHonor, season, ...data} = sec.data
  return {...base, status: 'known', as_of: iso(sec.eventTime), ...data, ...honorPoints(c),
    season: season ? {...season, ...(season.endsAt ? {endsAt: iso(season.endsAt)} : {}),
      ...(season.points != null && season.weekMaxPoints ? {pointsToWeekCap: Math.max(0, season.weekMaxPoints - season.points)} : {})}
      : unread(panelNeeds(c, 'pvp')), ...battlegrounds(matches),
    ...(matches ? {} : {battlegroundsNote: 'No battleground results yet. ' + (loadedBefore(c, '0.4.41') ? 'ForeverLink 0.4.41 or later records' : 'ForeverLink records') + ' each battleground the character finishes.'}),
    nextRank: next ? {rank: sec.data.rank + 1, rankPoints: next.points, cumulativeRankPoints: next.cumulative} : null,
    rankSource: snapshot?.knowledge?.sources?.DungeonsForeverPvP ?? null}
}

function recentDamage(c, now, groupBlock) {
  const sec = c?.sections?.recentDamageTaken
  const rows = (sec?.data?.rows ?? []).filter(row => row.lastAt > now - 600 && row.lastAt <= now)
  if (!rows.length) return {status: 'unknown', as_of: null, rows: [],
    reason: 'No recent NPC hits on your character were captured outside a boss encounter.' +
      (groupBlock ? '' : ' If combat logging is off, type /combatlog in game before the next fight.' + steps('combat_log'))}
  return {status: 'known', src: 'combatlog/recentDamageTaken', as_of: iso(sec.eventTime), windowSeconds: 600,
    note: 'Top recorded NPC damage to your character outside bosses over roughly the last 10 minutes of the capture.',
    rows: rows.map(row => ({...row, lastAt: iso(row.lastAt)}))}
}

function encounterSync({c, encounters, raid, args, now, db, base}) {
  if (args.encounter || args.offset > 0 || base.feed.status === 'game_closed') return
  let end = c?.encounterEnd
  for (const e of c?.events ?? []) {
    if (e.kind !== 'encounter' || e.data?.phase !== 'end' || !Number.isFinite(e.eventTime) ||
        !['general.log', 'general.log:clog', 'combatlog'].includes(e.source) ||
        // Only a player who is in an instance now can have just finished a fight the helper could not place.
        (!placedFight(e) && !['party', 'raid'].includes(c?.sections?.player?.data?.instance?.type))) continue
    if (!end || e.eventTime >= end.at) {
      end = {id: e.data.id, at: e.eventTime, instance: e.data.instance, source: e.source}
    }
  }
  if (!end || !Number.isSafeInteger(end.id) || end.at > now + 2 || now - end.at > 45 * 60) return
  // The addon clock has whole seconds. A previous wipe on the same boss can be less than a
  // minute earlier, so the much wider legacy threat join would hide a new attempt here.
  if (raid?.latestCombatAt >= end.at - 2 || [...encounters, ...raid?.encounters ?? []].some(row =>
    row.eventTime > end.at + 2 || (row.id === end.id && Math.abs(row.eventTime - end.at) <= 2))) return
  const instance = end.instance ?? c?.sections?.player?.data?.instance?.name
  if (blockedInstance(instance)) return
  if (args.instance && !placeMatches(args.instance, [instance, placeName(db, instance, undefined, 'instances')])) return
  const endedAt = iso(end.at)
  const ageSeconds = Math.max(0, Math.round(now - end.at))
  const delayed = ageSeconds > 120 || base.feed.status === 'capture_stale'
  const source = end.source === 'combatlog' ? 'combat log' : 'addon'
  const evidence = `The ${source} reported ENCOUNTER_END at ${endedAt}. `
  return {status: delayed ? 'delayed' : 'syncing', endedAt, ageSeconds, retryAfterSeconds: 30,
    explain: evidence + (delayed
      ? 'The measured fight is still missing. Sync may be delayed or the log may be incomplete. Check again in about 30 s.'
      : 'This fight is probably still syncing. Check again in about 30 s. Any earlier result is a different fight.')}
}

// The addon stores one death twice when it reads the same game recap again. The copies carry the same hits,
// within the 15 s the addon allows between a death and its recap. The first time is the death.
function sameRecap(a, b) {
  const [x, y] = [a.hits ?? [], b.hits ?? []]
  const shared = Math.min(x.length, y.length)
  return shared > 0 && Math.abs(a.at - b.at) <= 20 && x.slice(0, shared).every((hit, i) =>
    ['id', 'spell', 'env', 'by', 'amount', 'overkill', 'hp'].every(k => (hit[k] ?? null) === (y[i][k] ?? null)) &&
    Math.abs((hit.before ?? 0) - (y[i].before ?? 0)) < 0.2)
}
function uniqueDeaths(list) {
  const kept = []
  for (const death of [...list].sort((a, b) => a.at - b.at)) {
    const i = kept.findIndex(row => sameRecap(row, death))
    if (i < 0) kept.push(death)
    else if ((death.hits?.length ?? 0) > kept[i].hits.length) kept[i] = {...kept[i], hits: death.hits}
  }
  return kept.reverse()
}

function deathSummary(hits, maxHealth) {
  const seconds = 5
  const recent = hits.filter(h => Number.isFinite(h.before) && h.before >= 0 && h.before <= seconds)
  const damage = recent.length && recent.every(h => Number.isFinite(h.amount))
    ? recent.reduce((total, h) => total + h.amount, 0) : null
  const counts = new Map()
  let mostRepeated = null
  for (const {id, what} of recent) {
    const key = id || what
    if (!key) continue
    const count = (counts.get(key) ?? 0) + 1
    counts.set(key, count)
    if (count > (mostRepeated?.hits ?? 1)) mostRepeated = {what, hits: count, ...(!what && {spellId: id})}
  }
  const last = hits[0] // The game supplies the killing hit first.
  return {seconds, damage, percentOfMaxHealth: damage != null && maxHealth > 0 ? Math.round(1000 * damage / maxHealth) / 10 : null,
    hits: recent.length, mostRepeated,
    killingBlow: last ? {what: last.what, amount: last.amount ?? null, overkill: last.overkill ?? null} : null}
}

// Boss fights the addon or the log saw, without a measured encounter to review. Releasing outside or a reload during
// a fight cuts its log short, and then the game reports no end: such a fight is known by its start, or by a boss death.
const HISTORY_SECONDS = 14 * 86400
const LONGEST_FIGHT = 1800
function unrecordedFights({c, encounters, groupBlock, measured = encounters, latestMeasuredAt = 0, args, now, base, db, bossName, inScope, health}) {
  const seen = []
  const events = (c?.events ?? []).filter(e => Number.isFinite(e.eventTime) && placedFight(e) &&
    (e.kind === 'encounter' && e.data?.phase === 'end' || e.kind === 'bosskill'))
    // An encounter end says more than the boss kill the client reports beside it.
    .sort((a, b) => (a.kind === 'bosskill') - (b.kind === 'bosskill'))
  const same = (a, b) => (a.id === b.id || (a.name && a.name === b.name)) && Math.abs(a.at - b.at) <= 60
  for (const e of events) {
    const fight = {id: e.data.id, name: e.data.name, instance: e.data.instance, at: e.eventTime,
      success: e.kind === 'bosskill' ? true : e.data.success, logged: [e.source, ...e.alsoSeenIn ?? []].includes('combatlog')}
    if (!seen.some(row => same(row, fight))) seen.push(fight)
  }
  const end = c?.encounterEnd
  if (end && !seen.some(row => same(row, end))) seen.push({...end})
  const starts = (c?.events ?? []).filter(e => e.kind === 'encounter' && e.data?.phase === 'start' && Number.isFinite(e.eventTime) && placedFight(e))
    .map(e => ({id: e.data.id, name: e.data.name, instance: e.data.instance, at: e.eventTime})).sort((a, b) => a.at - b.at)
  starts.forEach((start, i) => {
    const next = starts.slice(i + 1).find(row => row.id === start.id && row.at - start.at > 5)
    const until = Math.min(next?.at ?? Infinity, start.at + LONGEST_FIGHT)
    if (until > now || seen.some(row => row.id === start.id && Math.abs(row.at - start.at) <= 5 || row.id === start.id && row.at > start.at && row.at <= until)) return
    seen.push({...start, until, cut: true})
  })
  const during = (fight, at) => at >= (fight.start ?? fight.at) - 5 && at <= (fight.cut ? fight.until : fight.eventTime ?? fight.at) + 60 ||
    !fight.start && !fight.cut && at <= fight.at && fight.at - at < LONGEST_FIGHT
  for (const death of uniqueDeaths((c?.sections?.deaths?.data?.list ?? []).filter(d => d.at > 0))) {
    if (death.boss !== true || !death.instance || [...encounters, ...measured, ...seen].some(f => during(f, death.at))) continue
    seen.push({name: death.hits?.find(hit => hit.by)?.by, instance: death.instance, at: death.at, died: true, cut: true, until: death.at})
  }
  const newest = Math.max(latestMeasuredAt, ...measured.map(e => e.eventTime))
  const client = c?.client
  const rows = seen.filter(f => f.at > now - HISTORY_SECONDS && f.at <= now + 2 && !blockedInstance(f.instance) && inScope(f.instance, f.name) &&
    // The sync notice already covers a fight that ended moments ago.
    !(base.encounterSync?.status === 'syncing' && Math.abs(Date.parse(base.encounterSync.endedAt) / 1000 - f.at) <= 2) &&
    ![...encounters, ...measured].some(e => same({id: e.id, name: e.encounter, at: f.cut ? e.start : e.eventTime}, f)))
    .sort((a, b) => b.at - a.at).slice(0, 5).map(f => {
      const loggingOn = client?.data?.combatLogging === true && client.eventTime <= f.at && f.at - client.eventTime < 12 * 3600
      const [reasonCode, reason] = f.cut ? ['cut_short', 'The record stopped before the fight ended. This happens when the player releases outside, disconnects or reloads during the fight. Staying in the instance until the boss resets keeps the next one complete.']
        : groupBlock ? ['not_measured', 'No measured record of this fight exists.']
        : f.logged ? ['no_player_activity', 'The combat log saw this fight end but holds no complete record with this character’s activity. Releasing outside, disconnecting or reloading during the fight causes this.']
        : loggingOn ? ['log_incomplete', `Combat logging was on at ${iso(client.eventTime)}, so the log was probably turned off later, incomplete or not read yet.`]
          : ['combat_logging_off', 'Most likely combat logging was not on. Type /combatlog in game before the pull.' +
            (loadedBefore(c, '0.4.68') ? '' : ' The addon’s own record of this fight, read from the game’s damage meter, has not arrived either.') + steps('combat_log')]
      return {boss: f.name ? bossName({encounter: f.name}) : bossName(encounters.find(e => e.id === f.id) ?? {encounter: null}),
        ...(f.instance ? {instance: args.lang === 'en' ? placeName(db, f.instance, undefined, 'instances') : f.instance} : {}),
        ...(f.died ? {diedAt: iso(f.at), bossBasis: 'the source of the killing hit'} : f.cut ? {startedAt: iso(f.at)} : {endedAt: iso(f.at)}),
        ...(typeof f.success === 'boolean' ? {success: f.success} : {}), ...bossesLeft(health, f.id, f.at, f.success), newerThanLastMeasured: f.at > newest, reasonCode, reason,
        src: f.logged ? 'combatlog/encounter' : 'ForeverLink/encounter'}
    })
  return rows.length ? {unrecorded: rows, unrecordedNote: 'Boss fights that were seen but not measured, newest first. ' +
    (rows.some(f => f.newerThanLastMeasured) ? 'At least one is newer than every measured fight, so the newest measured fight is not the last one played.'
      : 'All are older than the newest measured fight.')} : {}
}

const bossesLeft = (health, id, at, success) => {
  const left = success === true ? null : health.of(id, at)
  return left ? {bossHealthAtWipe: left} : {}
}

// Kills and wipes per boss in the kept history, so nobody has to page through fights to count them.
function fightTally(rows, bossName, health, now) {
  const bosses = new Map()
  for (const r of rows) {
    const row = bosses.get(r.id) ?? bosses.set(r.id, {boss: bossName(r), kills: 0, wipes: 0, lastAt: iso(r.eventTime)}).get(r.id)
    if (r.success === true) row.kills++
    else if (r.success === false) row.wipes++
  }
  return {src: rows.every(r => r.meter) ? 'ForeverLink/ownfights' : 'Combat log/encounters', as_of: iso(rows[0].eventTime), from: iso(rows.at(-1).eventTime),
    note: 'Only fights this connection measured in the last 14 days, not a lifetime count. Use lifetimeBossKills for that.',
    bosses: [...bosses].map(([id, row]) => {
      const bestWipe = health.best(id, now - HISTORY_SECONDS)
      return {...row, ...(bestWipe ? {bestWipe} : {})}
    })}
}
function combat({encounters, args, snapshot, base, db, c, now, char, groupBlock}) {
  const spellNames = {}
  const bosses = args.lang === 'en' ? {} : snapshot?.knowledge?.encountersZh || {}
  for (const row of snapshot?.knowledge?.spells || []) for (const id of row.ids) spellNames[id] = localName(row, args)
  const term = instanceKey(args.instance)
  const excluded = blockedInstance(args.instance)
  if (excluded) return {...base, ...unavailableInstance(excluded), encounters: []}
  if (/^ordinary$/i.test(args.encounter ?? '')) {
    const book = new Map((c?.sections?.spellbook?.data?.tabs ?? []).flatMap(tab => tab.spells ?? []).map(row => [row.id, row.name]))
    const nameOf = ({id}) => ({id, name: (args.lang === 'en' ? english(spellNames[id], db?.names?.spells?.[id]) : spellNames[id]) ?? book.get(id) ?? null})
    const fights = mobFights(c, nameOf, loadedAddonVersion(c), args) ?? {status: 'unknown', reason: 'This character has no record of ordinary fights.'}
    return {...base, status: fights.status, as_of: fights.as_of ?? null, ...(fights.reason ? {reason: fights.reason} : {}), ordinaryFights: fights, encounters: []}
  }
  const instance = r => args.lang === 'en' ? placeName(db, r.instance, r.instanceID, 'instances') : r.instance
  const bossName = r => (args.lang === 'en' && byKey(db?.names?.bosses, r.encounter)) || bosses[r.encounter] || r.encounter
  // The filter may be in the other language, name one wing, or name the boss.
  const scope = (name, r = {instance: name}) => !term || placeMatches(args.instance, [name, instance(r), placeName(db, name, r.instanceID, 'instances')]) ||
    [r.encounter, bossName(r), byKey(db?.names?.bosses, r.encounter), snapshot?.knowledge?.encountersZh?.[r.encounter]].some(n => textMatches(args.instance, n))
  const inScope = (name, r) => Boolean(scope(name, r))
  const metered = meterFights(c, encounters, now)
  const available = [...encounters, ...metered].filter(r => !blockedInstance(r.instance))
  const matching = available.filter(r => inScope(r.instance, r)).sort((a, b) => b.eventTime - a.eventTime)
  // The response cuts the rows before the offset (server/evidence.mjs), so keep them here.
  const shown = (args.offset > 0 ? args.offset : 0) + Math.max(1, Math.min(args.limit || 8, 20))
  const rows = matching.slice(0, shown)
  const dps = (damage, duration) => Math.round(damage / duration * 10) / 10
  const named = a => ({...a, name: args.lang === 'en' ? english(spellNames[a.id], db?.names?.spells?.[a.id]) || a.name : spellNames[a.id] || a.name})
  const bookNames = new Map((c?.sections?.spellbook?.data?.tabs ?? []).flatMap(tab => tab.spells ?? []).map(row => [row.id, row.name]))
  const spellNamed = row => ({id: row.id, name: named({id: row.id, name: row.name ?? bookNames.get(row.id) ?? null}).name})
  const pending = c?.pendingThreat
  const match = closestEncounter(encounters, pending)
  const recentDamageTaken = !term ? recentDamage(c, now, groupBlock) : null
  const recentKnown = recentDamageTaken?.status === 'known'
  // The client's own death recap, so trash and open-world deaths are covered too. Newest first.
  const recap = c?.sections?.deaths
  const recentDeaths = uniqueDeaths((recap?.data?.list ?? []).filter(d => d.at > 0 && !blockedInstance(d.instance) &&
    (!term || placeMatches(args.instance, [d.instance ?? d.zone, placeName(db, d.instance ?? d.zone, d.instanceID, 'instances')]))))
    .slice(0, 5).map(({at, hits, bossRead, ...d}) => {
      const recorded = (hits ?? []).slice(0, 8).map(h => ({...h,
        what: (h.id && named({id: h.id, name: h.spell}).name) || h.spell || h.env || null}))
      return {diedAt: iso(at), ...d, summary: deathSummary(recorded, d.maxHealth),
        hits: recorded.map(({before, id, spell, env, by, player, what, ...h}) => ({
          secondsBeforeDeath: Math.round((before ?? 0) * 10) / 10,
          ...(id ? {spellId: id} : {}), what: what ?? (id ? null : 'Melee'),
          source: by ?? (player ? 'a player' : env ? 'environment' : null), ...h}))}
    })
  const addon = loadedAddonVersion(c)
  const deathInfo = recentDeaths.length ? {recentDeaths, recentDeathsSource: {src: 'ForeverLink/deaths', as_of: iso(recap.eventTime)},
    recentDeathsGuide: 'Up to 8 last hits per death from the game\'s death recap, newest first. boss false means no boss fight was active. A death without boss was not checked: say unknown. hp is health at the hit. Summaries cover recorded hits only in the final five seconds. Damage sums the recorded amounts. Overkill is shown separately. Healing and unused defensives are unknown.'}
    : !groupBlock && addon && addon.localeCompare('0.4.51', 'en', {numeric: true}) < 0
      ? {recentDeathsNote: `The loaded ForeverLink addon is ${addon}. Version 0.4.51 or later also records the last hits before a death outside boss fights.`} : {}
  const known = rows.length || recentKnown || recentDeaths.length
  const health = wipeHealth(c, db, args.lang)
  const missed = unrecordedFights({c, encounters, measured: [...encounters, ...metered], groupBlock, args, now, base, db, bossName, health,
    inScope: (name, encounter) => inScope(name, {instance: name, encounter})})
  // Stored rows carry no key. This is how the companion builds it, and what the group view returns.
  const keyOf = r => r.key ?? `${r.id}:${r.difficulty}:${Math.round(r.start * 1000)}`
  const fight = typeof args.encounter === 'string' && args.encounter ? available.find(r => keyOf(r) === args.encounter) : rows[0]
  const families = new Map((snapshot?.knowledge?.spells ?? []).flatMap(row => row.ids.map(id => [id, row.ids[0]])))
  const review = !fight ? null : fight.meter ? {status: 'unavailable', reason: 'The damage meter does not record enough for computed findings. Read the numbers of this fight in encounters.'}
    : reviewFight(fight, available.filter(r => !r.meter), {named, bossName,
    job: String(c?.sections?.player?.data?.class ?? char?.job ?? '').toUpperCase(), familyOf: a => families.get(a.id) ?? (normalized(a.name) || a.id)})
  return {...base, ...deathInfo, status: known ? 'known' : 'unknown', as_of: iso(rows[0]?.eventTime) ?? recentDamageTaken?.as_of ?? recentDeaths[0]?.diedAt ?? null,
    ...(recentDamageTaken ? {recentDamageTaken} : {}),
    ...(known ? {} : {reason: ['No boss fight of this character was measured in the last 14 days.', !available.length && meterNote(c, groupBlock)].filter(Boolean).join(' ') + steps('boss_fight')}),
    ...(metered.length ? {damageMeter: {src: 'ForeverLink/ownfights', as_of: iso(c.sections.ownfights.eventTime)}}
      : available.length ? {} : meterNote(c, groupBlock) ? {damageMeterNote: meterNote(c, groupBlock)} : {}),
    ...(groupBlock && encounters.length ? {rankNote: GROUP_DATA_REASONS[groupBlock]} : {}),
    ...missed, ...(review ? {review} : args.encounter ? {review: {status: 'unknown', reason: 'No measured fight with that encounter key in the last 14 days.'}} : {}),
    // Totals do not change from page to page.
    ...(args.offset > 0 || args.instance || args.encounter ? {} : ordinary(c, spellNamed)),
    ...(args.offset > 0 ? {} : {lifetimeBossKills: lifetimeBossKills(c, args.lang, args.instance),
      ...(matching.length ? {measuredFights: fightTally(matching, bossName, health, now)} : {})}),
    ...(term && matching.some(r => scope(r.instance, r) === 'wing') ? {wingNote: 'The game logs both wings of Blackrock Spire under one name, so these fights can be from either wing.'} : {}),
    ...(matching.length > shown ? {olderFights: {count: matching.length - shown, nextOffset: shown}} : {}),
    ...(health.meta.src || matching.some(r => r.success === false) ? {bossHealth: health.meta} : {}),
    ...(rows.some(r => !r.meter) ? {fieldGuide: COMBAT_FIELD_GUIDE} : {}),
    ...(rows.some(r => r.meter) ? {damageMeterGuide: METER_GUIDE} : {}),
    encounters: rows.map(r => {
      if (r.meter) {
        const {done, heal, taken, casts, interrupts, dispels, deaths, meterSecs, status, reason} = r.meter
        const ability = ([id, total]) => ({...named({id}), total})
        const perSecond = total => dps(total, meterSecs ?? r.duration)
        return {key: keyOf(r), source: 'damageMeter', id: r.id, encounter: bossName(r) ?? null, difficulty: r.difficulty ?? null, ...(r.instance ? {instance: instance(r)} : {}),
          success: r.success ?? null, start: r.start, endedAt: iso(r.eventTime), duration: r.duration, ...(meterSecs ? {meterSeconds: meterSecs} : {}),
          ...bossesLeft(health, r.id, r.eventTime, r.success),
          ...(status ? {status, reason: 'The game’s damage meter did not give this fight' + (reason ? ': ' + reason : '') + '.' +
            (reason === 'no data' && meterCause(c)?.state === 'off' ? ' ' + meterCause(c).text + steps('damage_meter') : '')} : {}),
          damage: done?.total ?? null, dps: done ? perSecond(done.total) : null,
          ...(done ? {abilities: done.spells.map(([id, damage, overkill]) => ({...named({id}), damage, ...(overkill ? {overkill} : {})}))} : {}),
          ...(heal ? {healing: {total: heal.total, hps: perSecond(heal.total), abilities: heal.spells.map(ability)}} : {}),
          ...(taken ? {taken: {total: taken.total, abilities: taken.spells.map(row => ({...ability(row), ...(row[2] === 1 ? {avoidable: true} : {}), ...(row[3] ? {creature: row[3]} : {})}))}} : {}),
          ...(casts ? {casts: {abilities: casts.map(([id, count]) => ({...named({id}), casts: count}))}} : {}),
          interrupts: interrupts ?? null, dispels: dispels ?? null, deaths: deaths ?? null}
      }
      const petDamageObserved = r.petDamageObserved ?? (r.petDamage > 0 || r.abilities.some(a => a.pet))
      const {manaReason, raid: _raid, ...rest} = r
      const threat = r.threat ?? (r === match
        ? {maxPct: pending.maxPct, aggroCount: pending.aggroCount, samples: pending.samples} : null)
      return {...rest, encounter: bossName(r),
        instance: instance(r), endedAt: iso(r.eventTime), dps: dps(r.damage, r.duration), petDps: dps(r.petDamage, r.duration),
        totalDps: dps(r.damage + (r.petDamage ?? 0), r.duration), ...bossesLeft(health, r.id, r.eventTime, r.success), ...(uncountedPetDeath(r) ? {petDeathsNote: uncountedPetDeath(r)} : {}),
        petDamageObserved, ...(!petDamageObserved ? {petDamageNote: 'No attributable pet damage was recorded for this encounter.'} : {}),
        abilities: r.abilities.map(named),
        ...(r.casts ? {casts: {...r.casts, abilities: (r.casts.abilities ?? []).map(named)},
          mana: r.mana ?? null, ...(r.mana ? {} : {manaNote: groupBlock ? 'No mana data was recorded.' : MANA_NOTES[manaReason] ?? MANA_NOTES.advanced_log_off}),
          taken: {...r.taken, abilities: (r.taken?.abilities ?? []).map(named), killedBy: (r.taken?.killedBy ?? []).map(named)},
          rank: r.rank ?? null} : {metricsNote: 'Recorded by an older companion: no casts, mana, damage taken, boss/adds split or rank.'}),
        threat, ...(threat ? {} : {threatNote: THREAT_NOTE})}
    }),
  }
}

function raidView({raid, encounters, args, snapshot, base, db, c, now, groupBlock}) {
  if (groupBlock) return {...base, status: 'unavailable', reasonCode: 'group_data_not_kept', as_of: null, players: [], reason: GROUP_DATA_REASONS[groupBlock]}
  const spellNames = {}
  for (const row of snapshot?.knowledge?.spells || []) for (const id of row.ids) spellNames[id] = localName(row, args)
  const bosses = args.lang === 'en' ? {} : snapshot?.knowledge?.encountersZh || {}
  const rows = (raid?.encounters ?? []).filter(r => r?.raid && !blockedInstance(r.instance))
    .sort((a, b) => b.eventTime - a.eventTime)
  const chosen = typeof args.encounter === 'string' && args.encounter ? rows.find(r => r.key === args.encounter) : rows[0]
  const others = rows.filter(r => r !== chosen).slice(0, 5).map(r => ({key: r.key, encounter: bossName(r), endedAt: iso(r.eventTime),
    success: r.success ?? null, ...(falseStart(r) ? {falseStart: true} : {})}))
  function bossName(r) { return (args.lang === 'en' && byKey(db?.names?.bosses, r.encounter)) || bosses[r.encounter] || r.encounter }
  // Asking for one encounter by key cannot be mistaken for asking about the last one.
  const health = wipeHealth(c, db, args.lang)
  const missed = args.encounter || args.offset > 0 ? {} : unrecordedFights({c, encounters, health, measured: raid?.encounters ?? [],
    latestMeasuredAt: raid?.latestCombatAt ?? 0, args, now, base, db, bossName, inScope: () => true})
  // Older fights may have a personal record that this view did not load.
  if (missed.unrecorded) missed.unrecorded = missed.unrecorded.filter(f => f.newerThanLastMeasured)
  if (!missed.unrecorded?.length) { delete missed.unrecorded; delete missed.unrecordedNote }
  if (!chosen) {
    return {...base, status: 'unknown', as_of: null, players: [], ...missed, otherEncounters: others,
      reason: args.encounter ? 'No group breakdown with that encounter key in the last 14 days.'
        : 'No group breakdown yet. It needs a boss encounter in a party or raid, with combat logging on and the companion running.' + steps('boss_fight')}
  }
  const {raid: section, duration} = chosen
  const isWipe = r => r.success === false && !falseStart(r)
  const wipe = rows.find(isWipe)
  const spellIn = row => {
    const recorded = Object.fromEntries(row.raid.spells ?? [])
    return id => id === null || id === undefined ? null
      : (args.lang === 'en' ? english(spellNames[id], db?.names?.spells?.[id]) : spellNames[id]) || recorded[id] || null
  }
  const spell = spellIn(chosen)
  const rate = amount => Math.round((amount ?? 0) / duration * 10) / 10
  // By name, so the list is not a ranking of players. Members without a name come last.
  const ordered = [...section.players].sort((a, b) => !a.name - !b.name || (a.name ?? '').localeCompare(b.name ?? '', 'en'))
  const anonymous = args.anonymous === true
  const label = (p, i) => anonymous || !p.name ? `Player ${i + 1}` : p.name
  const players = ordered.map((p, i) => ({name: label(p, i), ...(p.self ? {self: true} : {}),
    damage: p.damage ?? 0, dps: rate((p.damage ?? 0) + (p.petDamage ?? 0)), petDamage: p.petDamage ?? 0,
    healing: p.healing ?? 0, hps: rate(p.healing), overheal: p.overheal ?? 0, absorbs: p.absorbs ?? 0,
    deaths: (p.deaths ?? []).map(([id, at]) => [id, spell(id), at]),
    taken: p.taken ?? 0, takenBy: (p.takenBy ?? []).map(([id, damage, hits]) => [id, spell(id), damage, hits]),
    interrupts: p.interrupts ?? 0, interrupted: (p.interrupted ?? []).map(([id, count]) => [id, spell(id), count]),
    dispels: p.dispels ?? 0, casts: p.casts ?? 0, activePct: p.activePct ?? null,
    avoidable: p.avoidable ?? []}))
  const deaths = players.flatMap(p => p.deaths.map(([id, name, at]) => [at, p.name, id, name]))
    .sort((a, b) => a[0] - b[0]).slice(0, 10)
  const totals = section.totals ?? {}
  const healing = totals.healing ?? 0, overheal = totals.overheal ?? 0
  const offset = Number.isSafeInteger(args.offset) && args.offset >= 0 ? args.offset : 0
  const page = players.slice(offset, offset + RAID_PAGE)
  while (!offset && page.length > 1 && new TextEncoder().encode(JSON.stringify(page)).byteLength > RAID_PAGE_BYTES) page.pop()
  const review = offset ? null : reviewGroup(chosen, rows, {spellIn, nameOf: p => players[ordered.indexOf(p)].name})
  return {...base, status: 'known', as_of: iso(chosen.eventTime), anonymous,
    encounter: {key: chosen.key, name: bossName(chosen),
      instance: args.lang === 'en' ? placeName(db, chosen.instance, chosen.instanceID, 'instances') : chosen.instance,
      difficulty: chosen.difficulty, success: chosen.success ?? null,
      ...(falseStart(chosen) ? {falseStart: true} : {}), endedAt: iso(chosen.eventTime), duration, ...bossesLeft(health, chosen.id, chosen.eventTime, chosen.success)},
    ...(health.meta.src || isWipe(chosen) ? {bossHealth: health.meta} : {}),
    ...(isWipe(chosen) ? {} : {lastWipe: wipe ? {key: wipe.key, name: bossName(wipe), endedAt: iso(wipe.eventTime)}
      : {status: 'none', note: 'No boss wipe is in the kept fights. Trash wipes are not recorded.'}}),
    totals: {players: players.length, damage: totals.damage ?? 0, dps: rate(totals.damage), healing, hps: rate(healing),
      overheal, overhealPct: healing + overheal ? Math.round(overheal * 1000 / (healing + overheal)) / 10 : 0,
      absorbs: totals.absorbs ?? 0, deaths: totals.deaths ?? deaths.length, unattributedPetDamage: totals.unattributedPetDamage ?? 0},
    ...missed, ...(review ? {review} : {}), pace: section.pace ?? null, deaths,
    avoidable: (section.abilities ?? []).map(([id, damage, hits, members]) => ({spellId: id, spell: spell(id), damage, hits, members})),
    fieldGuide: RAID_FIELD_GUIDE,
    players: page, playersShown: [offset, offset + page.length],
    ...(offset + page.length < players.length ? {nextOffset: offset + page.length} : {}),
    otherEncounters: others}
}

export function companionQuery(snapshot, live, name, args = {}, now = Date.now() / 1000, options = {}) {
  const id = options.owner ?? snapshot?.characters?.find(c => c.context)?.id ?? defaultCharacter(live, snapshot)
  const char = snapshot?.characters?.find(c => c.id === id)
  const c = live?.characters?.[id]
  const base = {character: id, feed: feedStatus(live, c, now)}
  if (name === 'raid_ready' && args.focus === 'hit') return hitOnly(c, char, base.feed.confirmedAt)
  const names = itemNames(c, char, args, null,
    {...snapshot?.auctionItems?.itemNames, ...(args.lang === 'en' ? {} : snapshot?.auctionItems?.itemNamesZh)})
  const view = {tools: {}, encounters: [], ...options, snapshot, live, args, now, id, char, c, base, names}
  if (name === 'my_combat' || (name === 'raid_combat' && !view.groupBlock)) {
    const sync = encounterSync(name === 'my_combat' ? {...view, encounters: [...view.encounters, ...meterFights(c, view.encounters, now)]} : view)
    if (sync) base.encounterSync = sync
  }
  if (name === 'whoami') return onboarding(view)
  if (name === 'loadout_audit') return audit(view)
  if (name === 'raid_ready') return raidReady(view)
  if (name === 'pvp_status') return pvp(view)
  if (name === 'my_combat') return combat(view)
  if (name === 'raid_combat') return raidView(view)
  throw Error('Invalid companion query')
}
