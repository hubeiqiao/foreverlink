// The printable BiS table of gear_upgrades: the best ranked options per slot, one per way of getting them.
import {blockedInstance, dungeonSource, raidSource, unconfirmedRaid} from './forever-content.mjs'
import {rankReward} from './pre-raid-sources.mjs'
import {zoneLabel} from './biomes.mjs'

export const BIS_BYTES = 5600
const MAX_ZONE_ITEMS = 6
// Routes a player can start today without a raid group.
const DIRECT = new Set(['quest', 'crafted', 'vendor', 'reputation', 'market'])
const standing = /声望|崇拜|崇敬|尊敬|友善|\b(?:reputation|exalted|revered|honou?red|friendly)\b/i
const clip = (text, max) => [...text].length > max ? [...text].slice(0, max - 1).join('') + '…' : text

// kind is the catalog's acquisition type; label its source text ("type|place").
export function bisRoute({item, kind, label, names = [], factions}) {
  if (raidSource(label)) return 'raid'
  if (kind === 'quest' || kind === 'crafted') return kind
  const parts = String(label ?? '').split(/[|·]/).map(part => part.trim())
  if (rankReward(item, [label, ...names].filter(Boolean))) return 'pvp'
  if (kind === 'vendor') return standing.test(label) || parts.some(part => factions?.has(part.toLowerCase())) ? 'reputation' : 'vendor'
  if (kind === 'world') return 'market'
  return kind === 'drop' ? dungeonSource(label) ? 'dungeon' : 'drop' : kind
}

// The route column already says how, so keep only the place.
function place(source) {
  const rest = String(source ?? '').split('|').slice(1).join('|') || (/^(?:任务奖励|商人(?:出售)?|专业制作|世界掉落|首领掉落|怪物掉落)$|^(?:quest|vendor|crafted|world|drop)/i.test(source ?? '') ? '' : source)
  return rest && !blockedInstance(rest) ? clip(rest, 24) : null
}

const best = (ranks, specs) => {
  const rows = Object.entries(ranks).filter(([spec]) => !specs || specs.includes(spec))
  return rows.length ? rows.reduce((a, b) => b[1] < a[1] ? b : a) : null
}

export const statsText = stats => stats ? Object.entries(stats).map(([stat, value]) => stat + ' ' + value).join(', ') : null

const encoder = new TextEncoder()
const bytes = value => encoder.encode(JSON.stringify(value)).byteLength

function selectRows(rows, capacity, specs, limit) {
  const equipped = rows.filter(row => row.have === 'equipped')
  // Ranks of different specs do not compare, so an option counts when it beats the held items within one spec.
  const beats = (row, held) => Object.entries(row.ranks).some(([spec, rank]) => (!specs || specs.includes(spec)) &&
    rank < (held.map(item => item.ranks[spec] ?? Infinity).sort((a, b) => a - b)[capacity - 1] ?? Infinity))
  const order = (a, b) => Number(a.unconfirmed) - Number(b.unconfirmed) || a.rank - b.rank || Number(a.kind === 'unknown') - Number(b.kind === 'unknown') ||
    (b.diff ?? 0) - (a.diff ?? 0) || a.item - b.item
  const stored = rows.filter(row => row.have && row.have !== 'equipped' && beats(row, equipped)).sort(order)[0]
  // A better item in the bank closes the slot too: only list what beats everything the player owns.
  const owned = rows.filter(row => row.have)
  const open = rows.filter(row => !row.have && beats(row, owned)).sort(order)
  const have = [...equipped, ...(stored ? [stored] : [])].sort((a, b) => a.rank - b.rank)
  const picks = new Set()
  const add = row => row && picks.size < Math.max(2, limit - have.length) && picks.add(row)
  add(open[0])
  // A quest already in the log is the nearest upgrade, whatever else ranks above it.
  add(open.find(row => row.fromQuest) ?? open.find(row => DIRECT.has(row.kind)))
  for (const row of open) if (![...picks].some(pick => pick.kind === row.kind)) add(row)
  // A single-slot question has room for more than one option per route.
  if (limit > 3) for (const row of open) add(row)
  return {have, open: [...picks]}
}

const questNote = ({state, missing}) => state === 'ready_to_turn_in' ? 'quest ready to turn in'
  : 'quest in log' + (missing ? ', missing ' + clip(missing.join('; '), 80) : '')

const HINT = 'Print as a table. Advise from all routes: quest, crafted, vendor, reputation, dungeon, market, pvp, not only raid. ' +
  'have: equipped, bags, bank or null (not owned). A slot without an equipped row wears an unranked item. ' +
  'ilvlDiff: against the weakest worn item. quest: chain steps done. For more rows pass slot.'
const NOTE = 'Ranks come from the DungeonsForeverGear addon, are not verified for Forever and can lag behind current guides. Cross-check with a current Forever guide.'

// candidates: {group, slot, item, name, ranks, kind, source, have, diff, quest, needsLevel, unconfirmed, bonus, fromQuest, breaksSet}. slots: [{group, slot, capacity, ranked}].
export function bisTable({candidates, slots, specs, limit = 3, version, src, as_of, zoneItems = [], progress}) {
  const known = specs?.length === 1 ? specs[0] : null
  const chosen = slots.map(({group, capacity}) => {
    const rows = candidates.filter(row => row.group === group).flatMap(row => {
      const top = best(row.ranks, specs)
      return top ? [{...row, spec: top[0], rank: top[1]}] : []
    })
    return selectRows(rows, capacity, specs, limit)
  })
  // Picks stay in order of importance for trimming, and print by rank.
  const shown = () => chosen.flatMap(({have, open}) => [...have, ...[...open].sort((a, b) => a.rank - b.rank)])
  const chains = progress(shown().filter(row => !row.have && row.quest).map(row => row.quest))
  const build = truncated => {
    const rows = shown().map(row => [row, [row.bonus ? zoneLabel(row.bonus) : null, row.needsLevel ? 'needs level ' + row.needsLevel : null,
      row.unconfirmed ? 'raid not confirmed on Forever' : null, row.fromQuest ? questNote(row.fromQuest) : null, row.breaksSet ? 'breaks ' + row.breaksSet : null].filter(Boolean).join(', ') || null])
    const notes = rows.some(([, note]) => note)
    const noRank = slots.filter(row => !row.ranked).map(row => row.slot)
    return {spec: known, ...(known ? {} : {specNote: 'Active spec unknown. rank is the best one of this class; spec names whose rank it is.'}),
      columns: ['slot', 'item', 'name', 'rank', ...(known ? [] : ['spec']), 'kind', 'source', 'have', 'ilvlDiff', 'quest', ...(notes ? ['note'] : [])],
      rows: rows.map(([row, note]) => [row.slot, row.item, row.name ? clip(row.name, 40) : null, row.rank, ...(known ? [] : [row.spec]), row.kind, place(row.source),
        row.have, row.have === 'equipped' ? null : row.diff, chains[row.quest] && !row.have ? `${chains[row.quest].done}/${chains[row.quest].steps}` : null, ...(notes ? [note] : [])]),
      ...(noRank.length ? {noRank} : {}), ...(truncated ? {truncated} : {}),
      ...(zoneItems.length ? {zoneItems: {columns: ['item', 'name', 'have', 'bonus', 'raids', 'stats'],
        rows: zoneItems.slice(0, MAX_ZONE_ITEMS).map(({item, name, have, bonus, stats}) => [item, name ? clip(name, 40) : null, have,
          zoneLabel(bonus) + (bonus.inBiome ? `: ${bonus.base} to ${bonus.inBiome}` : ''), Object.entries(bonus.raids).map(([raid, value]) => `${raid}: ${value}`).join('; '), statsText(stats)]),
        source: [zoneItems[0].bonus.url, zoneItems[0].bonus.raidSource], src: zoneItems[0].bonus.src, as_of: zoneItems[0].bonus.as_of}} : {}),
      ...(version != null ? {addonVersion: version} : {}), forever_verified: false, note: NOTE, hint: HINT, src, as_of,
      why: 'An empty cell means not owned, not measured or not known.' + (as_of ? '' : ' No recorded source timestamp.')}
  }
  let table = build(false)
  while (bytes(table) > BIS_BYTES) {
    const longest = chosen.filter(({open}) => open.length > 1).sort((a, b) => b.open.length - a.open.length || b.have.length - a.have.length)[0]
    if (!longest) break
    longest.open.pop()
    table = build(true)
  }
  return table
}
