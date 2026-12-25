// What a character can really repeat or trade. The one place for these facts: every view that recommends or ranks
// an action reads them here. Add an item or spell only with a source, and leave the rest to what the game reported.
const DAY = 86400

// Tools a player makes or buys once and keeps: adjustor, spanner, hammer, pick, knife, salt shaker and enchanting rods.
// The names cover catalogs without IDs, in either language.
const tools = new Set([10498, 6219, 5956, 2901, 7005, 15846, 6218, 6339, 11130, 11145, 16207])
const toolName = /^(Gyromatic Micro-Adjustor|Arclight Spanner|Blacksmith Hammer|Mining Pick|Skinning Knife|Salt Shaker|Runed .+ Rod|侏儒微调器|扳手|铁匠之锤|矿工锄|剥皮小刀|熟化器|符文.+棒)$/i
export const isOneOffTool = (item, ...names) => tools.has(item) || names.some(name => toolName.test(name ?? ''))

// Forever category 310 shares one clock. The two lesser transmutes and Mooncloth each have their own.
const transmutes = new Set([17187,17559,17560,17561,17562,17563,17564,17565,17566,25146,1317279])
const ownClock = new Set([11479, 11480, 18560])
// The game's skill line for a clock whose upload names no profession the server knows.
export const cooldownSkillLine = id => id === 18560 ? 197 : transmutes.has(id) || ownClock.has(id) ? 171 : undefined
export const cooldownKey = id => transmutes.has(id) ? 'transmute' : id

// Null for a recipe without a cooldown. timer is the recipe's row from professionCooldowns: the addon records a clock
// only for recipes that have one, so an unlisted spell is caught as soon as it was seen once.
export function craftLimit(row, timer, now) {
  const id = row.id ?? row.spell ?? row.recipeId, {lastSeen, status, estimatedReadyAt, as_of} = timer ?? {}
  if (!transmutes.has(id) && !ownClock.has(id) && !lastSeen) return null
  // An old reading no longer proves readiness, but its end can still lie ahead.
  const cooling = status === 'cooling' || Date.parse(estimatedReadyAt) > now * 1000
  const left = lastSeen?.remainingSeconds ?? 0
  return {key: 'cooldown:' + cooldownKey(id), max: cooling ? 0 : 1, perDay: Math.min(1, DAY / Math.max(1, left)),
    shown: {status: cooling ? 'cooling' : status ?? 'unknown', maxCraftsNow: cooling ? 0 : 1,
      craftsPerDayAtMost: Math.round(Math.min(1, DAY / Math.max(1, left)) * 100) / 100,
      ...(cooling ? {readyAt: estimatedReadyAt} : {}), ...(lastSeen ? {as_of} : {why: 'Has a cooldown. Its timer was not observed, so its length and readiness are unknown.'})}}
}

// Bind types 0, 2 and 3 can change hands before use. On pickup, quest and account binding cannot. Null when unknown.
export const canTrade = fact => fact?.bop ? false : fact?.bind == null ? null : [0, 2, 3].includes(fact.bind)

// The client keeps recipes that no vendor sells: at launch players could not buy two schematics that databases listed.
export const SCHEMATIC_NOTE = 'A recipe in the game data does not prove that its schematic can be bought or found now, and database vendor lists can be wrong. ' +
  'Before advising the player to spend gold or a currency on it, cite a dated WoW Forever player report that it is on sale, or have the player look at the vendor first.'
