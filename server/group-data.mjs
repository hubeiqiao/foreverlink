// The operator of the China realms bans players for sending or storing other players' data without their permission.
// This file decides, per character, whether other players' data may be kept or shown.
const codes = {1: 'US', 2: 'KR', 3: 'EU', 4: 'TW', 5: 'CN'}
const names = new Set(Object.values(codes))
const read = value => {
  const name = codes[value] ?? (typeof value === 'string' ? value.trim().toUpperCase() : null)
  return names.has(name) ? name : null
}

/** One region from several observations: any that says CN wins, null when none is usable. */
export function knownRegion(...values) {
  const regions = values.map(read)
  return regions.includes('CN') ? 'CN' : regions.find(Boolean) ?? null
}

/** The region observations one save or live document holds for a character. Without an id, for all of them. */
export function regionsIn(doc, id) {
  const rows = doc?.characters
  if (!rows || typeof rows !== 'object') return []
  if (Array.isArray(rows)) return id === undefined || rows.some(row => row?.id === id) ? [doc.region] : []
  if (id !== undefined && !Object.hasOwn(rows, id) && doc.currentCharacter !== id) return []
  const own = id === undefined ? Object.values(rows) : [rows[id]]
  return [doc.region, ...own.map(row => row?.sections?.player?.data?.region)]
}

/** Null when other players' data may be kept, else 'cn' or 'unknown'. A region nobody reported is treated as CN. */
export const groupDataBlock = region => region === 'CN' ? 'cn' : region ? null : 'unknown'

export const GROUP_DATA_REASONS = {
  cn: 'ForeverLink does not collect other players’ combat data on China realms, because the operator’s rules there forbid ' +
    'sending it without their permission. The player’s own fights, when recorded, are in combat view encounters.',
  unknown: 'The realm region of this character is not known yet, so ForeverLink keeps no other players’ combat data for it. ' +
    'The player’s own fights, when recorded, are in combat view encounters.',
}

/** An encounter without its group section and the player's place among other players. */
export const ownEncounter = ({raid: _raid, rank: _rank, ...own}) => own

/** Removes other players' data from an uploaded or stored document, in place. */
export function dropGroupData(doc) {
  if (Array.isArray(doc?.combat?.encounters)) doc.combat.encounters = doc.combat.encounters.map(row => row && ownEncounter(row))
  for (const row of Object.values(doc?.characters ?? {})) dropGroupMembers(row)
  return doc
}
export function dropGroupMembers(character) {
  const group = character?.sections?.player?.data?.group
  if (group) delete group.members
}

/** The same for a stored state that other reads share: copies only what changes. */
export function withoutGroupMembers(character) {
  const player = character?.sections?.player
  if (!player?.data?.group?.members) return character
  const {members: _members, ...group} = player.data.group
  return {...character, sections: {...character.sections, player: {...player, data: {...player.data, group}}}}
}

/** Deleting rows that are already stored needs the owner's approval. Nothing calls the purge while this is false. */
export const PURGE_CN_GROUP_ROWS = false
