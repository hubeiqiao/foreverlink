// Recipes that only work beside one object. In WoW Forever most of these objects are used up: a player places one at a campfire,
// it stands for 15 minutes, and every camp object shares one cooldown of an hour. So it is a fixed cost of the whole batch.
// Spell and focus IDs: WoW Forever client tables 1.60.1.71619 (SpellCastingRequirements, SpellFocusObject, SpellReagents).
// From addon 0.4.76 the game itself lists what a recipe requires, and that reading wins over this table.
import {MOONCLOTH} from './feasibility.mjs'

const minutes = 15, cooldownMinutes = 60
const recipes = {
  2267: [
    1266930, 1266931, 1266932, 1266933, 1266941, 1266942, 1266943, 1293849, 1293850, 1306546, 1306547, 1308178, 1308179,
    1308180, 1308182, 1308183, 1308184, 1308185, 1308186],
  2259: [
    1306126],
  2257: [
    18240, 18242, 18244, 18245, 18246, 18247, 24801, 25659, 1250143, 1250144, 1250145, 1250146, 1250147, 1250148, 1250149,
    1250152, 1250158, 1294014],
  2248: [
    3449, 3454, 11456, 11473, 1249632],
  663: [
    17632, 17634, 17635, 17636, 17637, 17638, 1293559, 1293560, 1293561, 1293562],
  2261: [
    16724, 16729, 16741, 16742, 16744, 16745, 16986, 16987, 16988, 16990, 16992, 16993, 16994, 16995, 23633, 27585, 27829,
    27830, 27832, 28461, 28462, 28463, 1252344, 1252345, 1252346, 1252347, 1252348, 1252349, 1252350, 1252366, 1252367,
    1252368, 1292945, 1292946, 1292947, 1292948, 1292949, 1292950, 1292951, 1292952, 1292953, 1292954, 1292955, 1292956,
    1292981, 1292982, 1292983, 1292984, 1292985, 1292986, 1292987, 1292988, 1297138, 1297139, 1297140, 1297141, 1297142,
    1297143, 1306533, 1306534, 1306535, 1306536, 1306537, 1306538, 1306539],
  2250: [
    3862, 8770, 12067, 12070, 12092, 18422, 18436, 18440, 18447, 18448, 18452, 19435, 22867, 22868, 22869, 22870, 22902, 23662,
    23664, 26086, 1257419, 1257420, 1257421, 1257422, 1257423, 1257424, 1257426, 1257427, 1257428, 1257429, 1257430, 1257431,
    1257436, 1257437, 1257438, 1257439, 1257440, 1257441, 1257444, 1257445, 1257446, 1257447, 1257448, 1257449, 1257450,
    1257451, 1257452, 1257453, 1257454, 1257455, 1257456, 1257457, 1257458, 1257459, 1257460, 1257461, 1257466, 1257467,
    1257468, 1257469, 1257470, 1257471, 1257473, 1257474, 1257475, 1257476, 1257477, 1257478, 1257479, 1257480, 1257481,
    1257482, 1257483, 1257484],
  2265: [
    18454, 18455, 18456, 18457, 18458, 20849, 22866, 23663, 23665, 23666, 23667, 24901, 24902, 24903, 1257495, 1292941,
    1292942, 1292943, 1292944, 1292957, 1292958, 1292959, 1292960, 1292961, 1292962, 1292963, 1292964, 1292977, 1292978,
    1292979, 1292980, 1297120, 1297121, 1297122, 1297123, 1297124, 1297125, 1306540, 1306541, 1306542, 1306543, 1306544,
    1306545],
  2249: [
    3778, 10619, 10621, 10630, 10632, 10647, 10650, 19047, 19050, 22711, 23399, 1255000, 1255001, 1255002, 1255003, 1255004,
    1255005, 1255006, 1255007, 1255008, 1255009, 1255010, 1255011, 1255060, 1255061, 1255062, 1255063, 1255064, 1255065,
    1255066, 1255067, 1255068, 1255069, 1255070, 1255071, 1255075, 1255076, 1255077, 1255078, 1255079, 1255080, 1255081,
    1255082, 1255083, 1255084, 1255085, 1255086, 1255087],
  2264: [
    19054, 19093, 19094, 19095, 19097, 19106, 19107, 22921, 22922, 22923, 22926, 22927, 22928, 23629, 23704, 23706, 23707,
    24654, 24703, 24846, 24847, 24848, 24849, 24850, 24851, 26279, 1254967, 1254968, 1254969, 1254970, 1255012, 1255013,
    1255014, 1255015, 1255016, 1255017, 1292920, 1292921, 1292923, 1292924, 1292925, 1292926, 1292927, 1292928, 1292929,
    1292930, 1292931, 1292932, 1292933, 1292934, 1292935, 1292936, 1292937, 1292938, 1292939, 1292940, 1292965, 1292966,
    1292967, 1292968, 1292969, 1292970, 1292971, 1292972, 1292973, 1292974, 1292975, 1292976, 1297126, 1297127, 1297128,
    1297129, 1297130, 1297131, 1297132, 1297133, 1297134, 1297135, 1297136, 1297137, 1299914, 1299915, 1299916, 1299917,
    1306526, 1306527, 1306528, 1306529, 1306530, 1306531, 1306532],
  2266: [
    1248650, 1249128, 1249152, 1249154, 1306520, 1306521, 1306522, 1306523, 1306524, 1306525],
  543: [
    14891, 15596, 1249107, 1249112, 1249114],
  623: [
    15292, 15293, 15294, 15295, 15296, 19796, 20872, 20873, 20874, 20876, 20890, 20897, 21161, 23636, 23637, 23638, 23639,
    23650, 23652, 23653, 24399, 460460, 461667],
  883: [
    MOONCLOTH],
  1362: [
    28242, 28243, 28244, 1223787, 1223789, 1223791],
}
// item is the object a player places and mats is what one costs to make. skill is the rank in the recipe's own
// profession that the player who places it needs.
const STATIONS = [
  {focus: 2267, item: 279989, skill: 300, en: "Anarchist's Workbench", zh: '无政府主义者的工作台', mats: [[273129, 1], [15994, 2]]},
  {focus: 2259, item: 279952, skill: 300, en: "Molten Foundry", zh: '熔火铸造厂', mats: [[12359, 5], [12365, 2], [6037, 1]]},
  {focus: 2257, item: 279982, skill: 300, en: "Iron Oven", zh: '铁炉', mats: [[10284, 10], [159, 5], [3713, 4]]},
  {focus: 2248, item: 279970, skill: 140, en: "Fermenter", zh: '发酵桶', mats: [[3372, 1], [3356, 1], [2452, 1]]},
  {focus: 663, item: 279990, skill: 300, en: "Alchemy Laboratory", zh: '炼金实验室', mats: [[273125, 1], [8925, 1], [13463, 2]]},
  {focus: 2261, item: 279955, skill: 300, en: "Master Forge", zh: '大师级熔炉', mats: [[273127, 1], [12359, 5], [8170, 2]]},
  {focus: 2250, item: 279943, skill: 140, en: "Spinning Wheel", zh: '纺车', mats: [[4470, 2], [4305, 5], [2321, 3]]},
  {focus: 2265, item: 279959, skill: 300, en: "Loom", zh: '织布机', mats: [[273131, 1], [14048, 4], [4470, 4]]},
  {focus: 2249, item: 279941, skill: 125, en: "Tanning Rack", zh: '制革架', mats: [[2319, 5], [2321, 3], [4470, 2]]},
  {focus: 2264, item: 279945, skill: 300, en: "Sewing Machine", zh: '缝纫机', mats: [[273130, 1], [8170, 5], [14341, 1]]},
  {focus: 2266, item: 279987, skill: 300, en: "Arcane Forge", zh: '奥术熔炉', mats: [[273128, 1], [14344, 2], [16203, 4]]},
  {focus: 543, en: 'Black Forge in Blackrock Depths', zh: '黑石深渊的黑熔炉'},
  {focus: 623, en: 'Black Anvil in Blackrock Depths', zh: '黑石深渊的黑铁砧'},
  {focus: 883, en: 'moonwell', zh: '月亮井'},
  {focus: 1362, en: 'Icebellow Anvil in Naxxramas', zh: '纳克萨玛斯的冰怒铁砧'},
]
const bySpell = new Map(STATIONS.flatMap(station => recipes[station.focus].map(spell => [spell, station])))
const byName = new Map(STATIONS.filter(station => station.item).flatMap(station => [[station.en, station], [station.zh, station]]))
byName.set('Alchemy Lab', byName.get('Alchemy Laboratory'))

// What the recipe needs beside it, when that is more than an anvil, a forge or a cooking fire. x.requires is the game's own list.
export function stationOf(x, zh) {
  const focus = x?.requires?.filter(([type]) => type === 0)
  const station = focus && !focus.length ? null : bySpell.get(x?.id ?? x?.spell) ?? focus?.map(([, name]) => byName.get(name)).find(Boolean)
  return station ? {...station, name: zh ? station.zh : station.en} : null
}

// cost(item, need) is the total price of a purchase or null. A ready-made object can be bought, otherwise its materials set the price.
export function pricedStation({item, name, skill, mats}, cost) {
  if (!item) return {name, fixedPlace: true, costCopper: 0}
  const whole = cost(item, 1), parts = whole == null ? mats.map(([id, n]) => cost(id, n)) : []
  const costCopper = whole ?? (parts.some(part => part == null) ? null : parts.reduce((a, b) => a + b, 0))
  return {name, item, costCopper, ...(whole == null && costCopper != null ? {costBasis: 'materials'} : {}), usedUp: true, lastsMinutes: minutes, placingNeedsSkill: skill}
}

// The fixed cost of one batch. Null when one of the objects has no price.
export const stationTotal = stations => stations.some(s => s.costCopper == null) ? null : stations.reduce((sum, s) => sum + s.costCopper, 0)

// A batch is what a week of expected sales takes, and never less than one craft.
export const WEEK = 7
export const stationShare = (total, salesPerDay, perCraft, available = Infinity) =>
  total / Math.max(perCraft, Math.min(WEEK * salesPerDay, available))

export const stationNote = zh => zh
  ? `这些配方要在 stations 列出的设施旁边才能做。告诉玩家：设施要放在营火旁，放下就消耗掉，只存在 ${minutes} 分钟，所有营地设施共用 ${cooldownMinutes} 分钟冷却，所以材料先备齐，一次做完一整批。stationCostCopper 是每批的固定成本。有本地销量时，利润已按一周的预计销量扣掉这笔钱，否则没有扣。breakEvenCrafts 是回本至少要做几次。放设施的人，专业技能要达到 placingNeedsSkill。旁边已有别人放好的就不用花这笔钱。`
  : `These recipes only work beside the object in stations. Tell the player: place it at a campfire, it is used up, it stands for ${minutes} minutes, and all camp objects share a ${cooldownMinutes}-minute cooldown, so gather every material first and craft the whole batch at once. stationCostCopper is the fixed cost of one batch. With local sales the profits already carry it, spread over a week of expected sales. Otherwise they do not. breakEvenCrafts is the smallest batch that pays it back. Whoever places it needs the profession skill in placingNeedsSkill. It costs nothing beside an object someone else placed.`

// Tools and places the game lists for a recipe, such as a spanner that must be in the bags. Ordinary stations are included.
export const requiredNames = x => x?.requires?.length ? {requires: x.requires.map(([type, name]) => ({name, kind: ['station', 'tool', 'place'][type]}))} : {}
