// Which slot holds what. The addon sends "container:item,itemxcount,,item;container:..." in slot order: an empty cell
// is an empty slot, and the empty slots at the end are left out.
const CELL = /^(?:[1-9]\d{0,8}(?:x[1-9]\d{0,8})?)?$/
const MOST_PLACES = 6
export const LAYOUT_ADDON = '0.4.69'

// Returns [container, cells] pairs, or undefined. One unreadable cell would move every later one, so nothing is kept in part.
export function readLayout(text) {
  if (typeof text !== 'string' || !text || text.length > 12 * 1024) return
  const rows = text.split(';').map(row => /^(-?\d{1,3}):(.*)$/s.exec(row)?.slice(1))
  if (rows.length > 20 || !rows.every(Boolean) || new Set(rows.map(([id]) => id)).size !== rows.length) return
  const out = rows.map(([id, cells]) => [Number(id), cells ? cells.split(',') : []])
  return out.every(([, cells]) => cells.length <= 200 && cells.every(cell => CELL.test(cell))) ? out : undefined
}

// A restarted helper sends the bank slots again only after another visit. The newer read wins, as for the bank itself.
export function keepBankLayout(sections, previous) {
  if (previous && !(sections.bankLayout?.eventTime >= previous.eventTime)) sections.bankLayout = previous
}

// The first container is the backpack or the built-in bank. Forever's bank tabs follow it, Era's bank bags start at 5.
export const containerName = (kind, id, first) => kind === 'bags' && id < 0 ? 'key ring' : id === first ? kind === 'bank' ? 'built-in bank' : 'backpack'
  : kind === 'bank' ? `bank bag ${first < 0 ? id - 4 : id - first}` : id === 5 ? 'reagent bag' : `bag ${id}`

// Item ID to its total and its places, such as "bag 2 slot 5 (20)".
export function itemPlaces(kind, rows) {
  const places = new Map()
  for (const [id, cells] of rows) for (const [i, cell] of cells.entries()) {
    if (!cell) continue
    const [item, count = 1] = cell.split('x').map(Number), row = places.get(item) ?? {count: 0, stacks: 0, list: []}
    row.count += count
    if (++row.stacks <= MOST_PLACES) row.list.push(`${containerName(kind, id, rows[0][0])} slot ${i + 1} (${count})`)
    places.set(item, row)
  }
  return places
}
export const placeText = ({list, stacks}) => list.join(', ') + (stacks > list.length ? `, and ${stacks - list.length} more slots not listed` : '')
