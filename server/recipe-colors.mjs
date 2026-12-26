// Old uploaders preserve recipe names but strip new fields. Bind the vector
// to one profession, rank and ordered list, including spell-less legacy rows.
const prefix = '!FLK2:recipeColors'.padEnd(121, '_')
export const recipeColorKey = profession => prefix + profession
const encoder = new TextEncoder()
export function rosterCheck(rows) {
  let check = 0
  for (const row of rows) {
    const key = (row.id ?? 0) + ':' + (row.item ?? 0) + ':' + (row.name ?? '') + '\n'
    for (const byte of encoder.encode(key)) check = (check * 31 + byte) % 2147483647
  }
  return check
}

// What the profession window lists under "Requires": names of [type, name] (0 station, 1 tool, 2 place) and one entry per recipe,
// "1.2,,?". The whole list is dropped when one part cannot be read, because every later row would name the wrong station.
function readNeeds(needs, count) {
  const names = Array.isArray(needs?.names) ? needs.names : null
  if (!names || names.length > 200 || typeof needs.rows !== 'string' || needs.rows.length > 4096) return
  if (!names.every(row => Array.isArray(row) && [0, 1, 2].includes(row[0]) && typeof row[1] === 'string' &&
    row[1].trim() && row[1].length <= 120 && !/[\x00-\x1f\x7f|<>]/.test(row[1]))) return
  const rows = needs.rows.split(',')
  if (rows.length !== count || !rows.every(row => row === '?' || row === '' ||
    row.split('.').every(i => /^[1-9]\d{0,2}$/.test(i) && i <= names.length))) return
  return {names: names.map(([type, name]) => [type, name]), rows: needs.rows}
}

// The requirements of each recipe in list order. An empty list is an answer: nothing is needed. null is unknown.
export function recipeNeeds(needs, count) {
  const read = readNeeds(needs, count)
  return read ? read.rows.split(',').map(row => row === '?' ? null : row ? row.split('.').map(i => read.names[i - 1]) : []) : null
}

export const recipeColors = {o: 'orange', y: 'yellow', g: 'green', t: 'grey'}
export function restoreRecipeColors(character, raw = character) {
  const recipes = character?.recipes
  if (!recipes) return
  for (const [key, packet] of Object.entries(raw?.recipes ?? {})) {
    if (!key.startsWith(prefix)) continue
    delete recipes[key]
    const prof = key.slice(prefix.length)
    if (!prof || prof.length > 120 || !Object.hasOwn(recipes, prof)) continue
    const native = recipes[prof], data = native?.data, parts = packet?.data?.recipes
    if (data?.profession !== prof || packet?.data?.profession !== key ||
        native.source !== 'general.log' || packet.source !== native.source ||
        !(native.eventTime > 0) || native.eventTime !== packet.eventTime ||
        native.lineTime > packet.lineTime || !Array.isArray(data.recipes) ||
        data.recipes.length !== data.count || data.count > 4096 ||
        !Array.isArray(parts) || !parts.length || parts.length > 10 || parts.length !== packet.data.count ||
        !parts.every(row => typeof row?.name === 'string' && row.name.length <= 500)) continue
    let body
    try { body = JSON.parse(parts.map(row => row.name).join('')) } catch { continue }
    if (body?.rank !== data.rank || typeof body?.colors !== 'string' ||
        body.colors.length !== data.count || !/^[oygt?]+$/.test(body.colors) ||
        body.check !== rosterCheck(data.recipes)) continue
    data.colors = body.colors
    const needs = readNeeds(body.needs, data.count)
    if (needs) data.needs = needs
  }
}
