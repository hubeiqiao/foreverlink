// Legacy ID pairs are used only to identify an already applied enchant on older uploads.
import legacy from '../data/enchant_effects.json' with {type: 'json'}

export const ENCHANT_RULE = "Never infer an enchant's stat amount from its name; use effect. crit is critical strike, never hit."
export const UNKNOWN_EFFECT = 'effect unknown — check in game'

export function appliedSpell(db, id, slot) {
  const local = db?.names?.enchants?.[id]
  const variant = local?.variants?.[slot] ?? local
  if (variant?.spell && (!variant.slot || variant.slot === slot)) return variant.spell
  const matches = Object.entries(legacy.spells).filter(([, row]) => row.enchant === id && row.slot === slot)
  return matches.length === 1 ? Number(matches[0][0]) : null
}

const slotNames = {
  neck: ['项链', 'necklace', 'neck'], cloak: ['披风', 'cloak'], chest: ['胸甲', 'chest'],
  bracer: ['护腕', 'bracer', 'bracers'], gloves: ['手套', 'gloves'], boots: ['靴子', 'boots'],
  ring: ['戒指', 'ring'], shield: ['盾牌', 'shield'], offhand: ['副手', 'off-hand'],
  weapon_1h: ['武器', 'weapon'], weapon_2h: ['双手武器', '2h weapon', 'two-handed weapon'],
}
export const supportedEnchantSlot = slot => slot === 'ranged' || Object.hasOwn(slotNames, slot)
export function enchantSlot(name, skillLine) {
  if (typeof name !== 'string') return null
  if (skillLine === 202) return /(?:瞄准镜|\bscope)$/i.test(name) ? 'ranged' : null
  if (skillLine !== 333) return null
  const match = /^(?:附魔|enchant +)(.+)\s*[-–—]\s*.+$/i.exec(name.trim())
  return match ? Object.keys(slotNames).find(key => slotNames[key].includes(match[1].trim().toLowerCase())) ?? null : null
}

const stats = {敏捷: 'agility', 力量: 'strength', 智力: 'intellect', 精神: 'spirit', 耐力: 'stamina',
  所有属性: 'all_stats', 全属性: 'all_stats', 'all stats': 'all_stats', 攻击伤害: 'damage', 伤害: 'damage',
  远程伤害: 'damage', 'ranged damage': 'damage', 爆击几率: 'crit', 暴击几率: 'crit', 'critical strike': 'crit',
  命中率: 'hit', 护甲: 'armor', 防御技能: 'defense', 生命值: 'health', 法力值: 'mana', 抗性: 'resistance'}
const statNames = [...new Set([...Object.keys(stats), ...Object.values(stats)])].sort((a, b) => b.length - a.length).join('|')
// Only extract a single unambiguous stat from effect text. Procs and compound effects stay verbatim.
const prefix = '(?:^|[，。：:]|使(?:其|它)?|获得) *'
const suffix = ' *(?:点)?(?:的效果)?[。.]?$'
const after = new RegExp(prefix + '(' + statNames + ') *(?:提高|增加|[+]) *(\\d+)(%?)' + suffix, 'i')
const before = new RegExp(prefix + '[+] *(\\d+)(%?) *(' + statNames + ')' + suffix, 'i')
export function singleStat(text) {
  if (typeof text !== 'string' || text.match(/\d+/g)?.length !== 1 || /有几率|触发|持续|最多|每秒|chance on/i.test(text)) return null
  const tail = after.exec(text.trim()), head = before.exec(text.trim())
  if (!tail && !head) return null
  const label = (tail?.[1] ?? head[3]).toLowerCase()
  const stat = stats[label] ?? label
  const amount = Number(tail?.[2] ?? head[1])
  const percent = tail?.[3] ?? head[2]
  return amount > 0 && Number.isSafeInteger(amount) ? {stat, amount, ...(percent ? {unit: 'percent'} : {})} : null
}

export function enchantEffect(text, source = 'in-game tooltip') {
  const effect = singleStat(text)
  return effect ? {effect, effectText: text, effectSource: source} : {effectText: UNKNOWN_EFFECT}
}

// A captured name and spell ID alone are insufficient evidence of a stat amount.
export function recipeEffect(row, profession) {
  const line = profession === 'Enchanting' ? 333 : profession === 'Engineering' ? 202 : null
  if (!enchantSlot(row.nameZh ?? row.name, line)) return {}
  return {enchantId: row.enchantId ?? null, ...enchantEffect(row.effectText)}
}

const primaryByClass = {
  WARRIOR: ['strength', 'strength', 'stamina'], PALADIN: ['intellect', 'stamina', 'strength'],
  HUNTER: ['agility', 'agility', 'agility'], ROGUE: ['agility', 'agility', 'agility'],
  PRIEST: ['intellect', 'spirit', 'intellect'], SHAMAN: ['intellect', 'agility', 'intellect'],
  MAGE: ['intellect', 'intellect', 'intellect'], WARLOCK: ['intellect', 'intellect', 'intellect'],
  DRUID: ['intellect', 'agility', 'intellect'],
}
const fallbackPrimary = {PALADIN: 'strength', PRIEST: 'intellect', SHAMAN: 'intellect', DRUID: 'intellect'}
const attributes = new Set(['strength', 'agility', 'stamina', 'intellect', 'spirit'])

export function primaryStat(job, talents) {
  const trees = (talents?.groups?.find(group => group.group === talents.active) ?? talents?.groups?.[0])?.trees ?? []
  const ranked = trees.map((tree, index) => ({index, points: tree.points ?? 0})).sort((a, b) => b.points - a.points)
  const spec = ranked[0]?.points > (ranked[1]?.points ?? 0) ? ranked[0].index : null
  return primaryByClass[job]?.[spec] ?? fallbackPrimary[job] ?? primaryByClass[job]?.[0]
}

const finite = value => value > 0 ? value : Infinity
// The finished scroll or scope and its reagents are two ways to pay for one effect.
export const optionCost = option => Math.min(finite(option.productPrice?.copper), finite(option.reagentCost?.copper))

// Options above budget.limit follow the ones that fit, cheapest first. An unknown cost sits between the two.
// Without a budget, or when a level 60 character can pay for everything priced, only the effect decides.
export function orderEnchantOptions(options, primary, budget = null) {
  const ordered = orderByEffect(options, primary)
  if (!budget) return ordered
  const rows = ordered.map(option => {
    const cost = optionCost(option)
    return {option, cost, group: cost === Infinity ? 1 : cost > budget.limit ? 2 : 0}
  })
  if (!budget.leveling && !rows.some(row => row.group === 2)) return ordered
  return rows.sort((a, b) => a.group - b.group || (a.group === 2 ? a.cost - b.cost : 0)).map(({option, cost, group}) =>
    group < 2 ? option : {...option, costNote: cost > budget.cash ? 'Costs more than this character has.'
      : 'Costs over a quarter of this character\'s gold. Gear below level 60 is soon replaced.'})
}

// Lookups are capped, so a small budget reads the easiest option for the leading stat first,
// then the best one, then the rest from easy to hard.
export function thriftyOrder(options) {
  const [lead] = options
  const same = options.filter(row => row.effect?.stat === lead?.effect?.stat).reverse()
    .sort((a, b) => (a.learnedAt ?? 999) - (b.learnedAt ?? 999))
  return [...new Set([...same.slice(0, 1), ...options.slice(0, 1), ...same, ...options])]
}

function orderByEffect(options, primary) {
  const rank = stat => (primary && stat === primary) || stat === 'all_stats' ? 0 : attributes.has(stat) ? 1 : 2
  return options.map(option => {
    const effects = Array.isArray(option.effect) ? option.effect : [option.effect]
    const tier = Math.min(...effects.map(effect => rank(effect?.stat)))
    const amount = Math.max(...effects.filter(effect => rank(effect?.stat) === tier).map(effect => effect?.amount ?? 0))
    return {option, tier, amount}
  }).sort((a, b) => a.tier - b.tier || b.amount - a.amount || (a.option.spell ?? a.option.recipeId) - (b.option.spell ?? b.option.recipeId)).map(row => row.option)
}
