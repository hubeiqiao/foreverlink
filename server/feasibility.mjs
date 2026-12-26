// What a character can really repeat or trade. The one place for these facts: every view that recommends or ranks
// an action reads them here. Add an item or spell only with a source, and leave the rest to what the game reported.
const DAY = 86400

// Tools a player makes or buys once and keeps: adjustor, spanner, hammer, pick, knife, salt shaker and enchanting rods.
// The names cover catalogs without IDs, in either language.
const tools = new Set([10498, 6219, 5956, 2901, 7005, 15846, 6218, 6339, 11130, 11145, 16207])
const toolName = /^(Gyromatic Micro-Adjustor|Arclight Spanner|Blacksmith Hammer|Mining Pick|Skinning Knife|Salt Shaker|Runed .+ Rod|侏儒微调器|扳手|铁匠之锤|矿工锄|剥皮小刀|熟化器|符文.+棒)$/i
export const isOneOffTool = (item, ...names) => tools.has(item) || names.some(name => toolName.test(name ?? ''))

// Hours before the next craft, from the WoW Forever client tables 1.60.1.71619 (SpellCooldowns). These are all the recipes with a
// cooldown. Category 310 shares one clock. The two lesser transmutes and Mooncloth each have their own.
const transmuteHours = {17187: 47, 17559: 23, 17560: 23, 17561: 23, 17562: 23, 17563: 23, 17564: 23, 17565: 23, 17566: 23,
  22430: 2, 25146: 1 / 6, 1317279: 47}
export const MOONCLOTH = 18560
const ownHours = {11479: 1, 11480: 1, [MOONCLOTH]: 95}
const transmutes = new Set(Object.keys(transmuteHours).map(Number)), ownClock = new Set(Object.keys(ownHours).map(Number))
// The game's skill line for a clock whose upload names no profession the server knows.
export const cooldownSkillLine = id => id === MOONCLOTH ? 197 : transmutes.has(id) || ownClock.has(id) ? 171 : undefined
export const cooldownKey = id => transmutes.has(id) ? 'transmute' : id

// Null for a recipe without a cooldown. timer is the recipe's row from professionCooldowns: the addon records a clock
// only for recipes that have one, so an unlisted spell is caught as soon as it was seen once.
export function craftLimit(row, timer, now) {
  const id = row.id ?? row.spell ?? row.recipeId, {lastSeen, status, estimatedReadyAt, as_of} = timer ?? {}
  if (!transmutes.has(id) && !ownClock.has(id) && !lastSeen) return null
  // An old reading no longer proves readiness, but its end can still lie ahead.
  const cooling = status === 'cooling' || Date.parse(estimatedReadyAt) > now * 1000
  const left = lastSeen?.remainingSeconds ?? 0, hours = transmuteHours[id] ?? ownHours[id]
  // A clock that is ready says nothing about its length. One craft a day is the most to plan with for a short or unknown one.
  const perDay = Math.min(1, DAY / Math.max(1, left, (hours ?? 0) * 3600))
  return {key: 'cooldown:' + cooldownKey(id), max: cooling ? 0 : 1, perDay,
    shown: {status: cooling ? 'cooling' : status ?? 'unknown', maxCraftsNow: cooling ? 0 : 1,
      craftsPerDayAtMost: Math.round(perDay * 100) / 100, ...(hours ? {cooldownHours: Math.round(hours * 100) / 100} : {}),
      ...(transmutes.has(id) ? {sharedWith: 'all transmutes on one clock'} : {}),
      ...(cooling ? {readyAt: estimatedReadyAt} : {}), ...(lastSeen ? {as_of} : {why: 'Has a cooldown. Its timer was not observed, so ' + (hours ? 'its readiness is' : 'its length and readiness are') + ' unknown.'})}}
}

// Bind types 0, 2 and 3 can change hands before use. On pickup, quest and account binding cannot. Null when unknown.
export const canTrade = fact => fact?.bop ? false : fact?.bind == null ? null : [0, 2, 3].includes(fact.bind)

// The client keeps recipes that no vendor sells: at launch players could not buy two schematics that databases listed.
export const SCHEMATIC_NOTE = 'A recipe in the game data does not prove that its schematic can be bought or found now, and database vendor lists can be wrong. ' +
  'Before advising the player to spend gold or a currency on it, cite a dated WoW Forever player report that it is on sale, or have the player look at the vendor first.'
