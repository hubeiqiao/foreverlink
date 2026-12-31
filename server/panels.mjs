import {unread} from './character-panels.mjs'
import {feedStatus, loadedAddonVersion} from './live-tools.mjs'
import {enchantName, spellName} from './name-catalog.mjs'
import {INV} from './gear-tools.mjs'
import {newerAddon, readAgain, steps} from './player-steps.mjs'

// Panels the addon reads by itself: the stable, saved gear sets, titles, the Legacy reward track, coats on the
// weapons, and the XP and food of the pet that is out. A panel that was not read says so, never zero or an empty list.
const iso = seconds => new Date(seconds * 1000).toISOString()
const MOOD = {1: 'unhappy', 2: 'content', 3: 'happy'}
const LOGIN = 'the first read. The addon reads it within a minute of login, outside combat'

// Read only while the player has the window open, so a login does not bring it.
const WINDOWS = {stable: 'stable', beastTraining: 'beast_training'}

export function missing(c, kind, capture) {
  if (c?.unavailable?.[kind]) return {status: 'unknown', why: 'The addon found more here than it can send.'}
  const version = loadedAddonVersion(c), since = kind === 'beastTraining' ? '0.4.72' : '0.4.66'
  return unread(version && version.localeCompare(since, 'en', {numeric: true}) >= 0
    ? capture + (WINDOWS[kind] ? '' : readAgain(c)) : newerAddon(version, since, steps(WINDOWS[kind])))
}
const found = (section, kind, at = section.eventTime) => ({status: 'known', src: (section.source || 'ForeverLink') + '/' + kind, as_of: iso(at)})
const experience = pet => pet.xpNeeded ? {experience: {have: pet.xp, need: pet.xpNeeded}} : {}

export const isPanelSection = section => typeof section === 'string' && ['stable', 'gearsets', 'titles'].includes(section.toLowerCase())
export const panelSections = c => [['statistics', 'statistics'], ...(c?.sections?.skills?.data?.other ? [['skills', 'skills']] : []),
  ...(c?.sections?.meta?.data?.currencyDetails ? [['meta', 'currencies']] : []), ['stable', 'stable'], ['gearSets', 'gearsets'], ['titles', 'titles'],
  ['completedQuests', 'completedQuests'], ['flightMap', 'flights'], [['mountList', 'petList', 'toyList', 'appearances'], 'collections'], ['vendors', 'vendors']]
  .filter(([kinds]) => [kinds].flat().some(kind => c?.sections?.[kind])).map(([, section]) => section)

export function panelDetail(c, section, {db, lang, nameOf}) {
  const kind = section.toLowerCase()
  if (kind === 'stable') return {stable: stable(c, db, lang)}
  return kind === 'titles' ? {titles: titles(c)} : {gearSets: gearSets(c, nameOf)}
}

function stable(c, db, lang) {
  const job = c?.sections?.player?.data?.class
  if (job && job !== 'HUNTER') return {status: 'not_applicable', reason: 'Only hunters have a stable.'}
  const section = c?.sections?.stable
  if (!section) return missing(c, 'stable', 'one visit to a stable master. Open the stable once and the addon reads it' + steps('stable'))
  const {readAt, slots, maxSlots, nextCost, pets} = section.data
  const about = pet => ({name: pet.name, family: pet.family, level: pet.level, ...experience(pet),
    ...(pet.happiness ? {mood: MOOD[pet.happiness]} : {}), ...(pet.loyalty ? {loyalty: pet.loyalty} : {}),
    ...(pet.loyaltyLevel != null ? {loyaltyLevel: pet.loyaltyLevel} : {}), ...(pet.foods ? {foods: pet.foods} : {}),
    ...(pet.abilities ? {abilities: pet.abilities.map(row => ({...row,
      name: (lang === 'zh' ? row.name : spellName(db, row.spell, row.name)) ?? null}))} : {})})
  const current = pets.find(pet => pet.slot === 1)
  return {...found(section, 'stable', Math.min(readAt, section.eventTime)), note: 'As it was the last time the stable was open.',
    currentPet: current ? about(current) : 'none', stabledPets: pets.filter(pet => pet.slot > 1).map(about), stableSlots: slots,
    ...(maxSlots ? {maxStableSlots: maxSlots} : {}), ...(nextCost ? {nextSlotCostCopper: nextCost} : {})}
}

function gearSets(c, nameOf) {
  const section = c?.sections?.gearSets
  if (!section) return missing(c, 'gearSets', LOGIN)
  const {usable, sets} = section.data
  if (!usable) return {...found(section, 'gearSets'), status: 'unavailable', reason: 'The game does not let this character use gear sets now.'}
  return {...found(section, 'gearSets'), sets: sets.map(set => ({name: set.name, worn: set.worn, missingItems: set.lost,
    items: set.items.map(([slot, id]) => ({slot: INV[slot], id, name: nameOf(id) ?? null})),
    ...(set.ignored?.length ? {ignoredSlots: set.ignored.map(slot => INV[slot])} : {})}))}
}

// Beside the worn gear: which sets the player saved in the game. Their items stay in the section gearsets.
export function savedGearSets(c) {
  const {sets, ...out} = gearSets(c, () => null)
  if (!sets) return out
  return {...out, sets: sets.map(({name, worn}) => ({name, worn})), note: sets.length
    ? 'The items of each set are in character detail, section gearsets.'
    : 'The player has saved no gear set in the game. Other gear in the bags or bank is no proof of a second set.'}
}

function titles(c) {
  const section = c?.sections?.titles
  if (!section) return missing(c, 'titles', LOGIN)
  const {current, known} = section.data
  return {...found(section, 'titles'), shown: known.find(([id]) => id === current)?.[1] ?? 'none', count: known.length,
    known: known.map(([, name]) => name)}
}

// The track counts Legacy points ever earned, as the game's own reward bar does.
export function rewardTrack(c, nameOf) {
  const section = c?.sections?.legacyTrack
  if (!section) return missing(c, 'legacyTrack', LOGIN)
  if (!section.data.level && c.sections.legacy?.data?.earned > 0) return {status: 'unknown', why: 'The game had not loaded the reward track when the addon read it.'}
  const {level: points} = section.data, levels = section.data.levels.filter(row => row.rewards)
  const next = levels.find(row => row.level > points)
  return {...found(section, 'legacyTrack'), points, ...(next ? {next: {at: next.level, pointsNeeded: next.level - points}} : {}),
    rewards: levels.map(({level, rewards}) => ({at: level, reached: level <= points, rewards: rewards.map(row => {
      const name = row.name ?? (row.kind === 'item' ? nameOf(row.id) : null)
      return {...row, ...(name ? {name} : {})}
    })})),
    // Seen live: a reward of level 40 collected at 15 points, and the reward of level 15 not.
    note: 'reached says whether the points are enough. collected is the game’s own flag for the reward and does not follow reached, so never say that a reward was claimed or is waiting because of it.'}
}

// How long ago the coats were read, or null when they cannot be counted down: whether the game stops the timer while
// the player is away is not known, so only a running game that has not logged in since counts. Both times in the record
// are from the PC's clock. The Cloud measures how far ahead that clock runs when it receives an upload.
function sinceRead(live, c, readAt, now) {
  const {stamp, received, retired} = live?.uploadClock ?? {}
  if (feedStatus(live, c, now).status !== 'live' || retired || c.client?.eventTime > readAt) return null
  const seconds = now + (stamp > received ? (stamp - received) / 1000 : 0) - readAt
  return seconds >= 0 ? seconds : null
}

// Poisons, stones and oils.
export function weaponEnchants(live, c, db, lang, now) {
  const section = c?.sections?.weaponEnchants
  if (!section) return missing(c, 'weaponEnchants', LOGIN)
  const {readAt, rows} = section.data, passed = sinceRead(live, c, readAt, now)
  const timer = expiresAt => {
    const whenRead = Math.max(0, expiresAt - readAt)
    if (passed === null) return {remainingSecondsWhenRead: whenRead}
    const left = Math.floor(whenRead - passed)
    // The addon reports the end itself, and a small clock error is not measured. Until then the coat is only about to end.
    return left > 0 ? {expiresAt: iso(Math.round(now + whenRead - passed)), remainingSeconds: left} : {endingNow: true}
  }
  return {...found(section, 'weaponEnchants'), enchants: rows.map(({slot, id, expiresAt, charges}) => {
    const name = enchantName(db, id, lang, [INV[slot]])
    return {slot: INV[slot], id, ...(name ? {name} : {}), ...(charges ? {chargesWhenRead: charges} : {}), ...(expiresAt ? timer(expiresAt) : {})}
  })}
}

// XP and food belong to one pet, so they join only the pet with that name. The addon withdraws them when another pet
// comes out, because two pets can share a name.
export function withPetCare(pet, c) {
  if (c?.sections?.player?.data?.class !== 'HUNTER') return pet
  const target = pet.present === false ? pet.lastSeen : pet
  if (!target?.name) return pet
  const section = c.sections.petCare
  if (!section) return {...pet, xpAndFood: missing(c, 'petCare', 'the pet summoned. The addon reads it within a minute, outside combat' + steps('pet'))}
  const {data} = section
  if (data.changed) return {...pet, xpAndFood: unread('the first read of this pet. The addon reads it within a minute, outside combat' + steps('pet'))}
  if (data.name !== target.name) return {...pet, xpAndFood: {status: 'unknown', why: 'Last read for another pet.'}}
  const care = {...(data.level === target.level ? experience(data) : {}), ...(data.foods ? {foods: data.foods} : {}), xpAndFoodAsOf: iso(section.eventTime)}
  return pet.present === false ? {...pet, lastSeen: {...target, ...care}} : {...pet, ...care}
}
