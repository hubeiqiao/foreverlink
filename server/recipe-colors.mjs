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
  }
}
