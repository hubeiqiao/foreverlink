// Verified enchant effects for WoW Forever. Forever changed many Classic enchants, so names such as
// "Minor" or "Lesser" do not fix an amount: every effect here comes from data/enchant_effects.json,
// built by tools/build_enchant_effects.py from Forever sources. Unverified enchants carry no effect.
import shipped from '../data/enchant_effects.json' with {type: 'json'}

export const ENCHANT_RULE = "Never infer an enchant's stat amount from its name; use effect."
export const UNKNOWN_EFFECT = 'effect unknown — check in game'

const table = db => db?.enchantEffects ?? shipped
const own = (rows, key) => rows && Object.hasOwn(rows, key) ? rows[key] : undefined

// Effect fields for an applied enchant ID.
export function enchantEffect(db, id) {
  const row = own(table(db).enchants, String(id))
  if (row?.verified && row.effect && row.text) {
    const effectSource = row.url ?? row.source
    return {effect: row.effect, effectText: row.text, ...(effectSource ? {effectSource} : {})}
  }
  // No effect key: the amount is unverified for Forever, and effectText says so.
  return {effectText: UNKNOWN_EFFECT, ...(row?.note ? {effectNote: row.note} : {})}
}

// Enchant applied by a crafting spell, or null when the spell is not an enchant recipe.
export function recipeEnchant(db, spell) {
  const enchant = own(table(db).spells, String(spell))?.enchant
  return Number.isSafeInteger(enchant) ? enchant : null
}

// Effect fields for a recipe row; empty for recipes that make items.
export function recipeEffect(db, spell) {
  const enchant = spell == null ? null : recipeEnchant(db, spell)
  return enchant === null ? {} : {enchantId: enchant, ...enchantEffect(db, enchant)}
}

// Enchanting recipes with a verified effect for one catalog slot, with reagents, so slot advice never
// rests on a guessed amount. unverified counts the slot's recipes whose effect is unknown.
export function slotOptions(db, slot, itemName = () => null) {
  const rows = Object.entries(table(db).spells ?? {}).filter(([, row]) => row.slot === slot && row.profession === 'enchanting')
  const options = [], unverified = new Set()
  for (const [spell, row] of rows) {
    const {effect, effectText} = enchantEffect(db, row.enchant)
    if (!effect) { unverified.add(row.name ?? spell); continue }
    options.push({spell: Number(spell), name: row.name ?? null, ...(row.learnedAt != null ? {learnedAt: row.learnedAt} : {}),
      effect, effectText, reagents: (row.reagents ?? []).map(([item, count]) => ({item, count, name: itemName(item) ?? null}))})
  }
  options.sort((a, b) => (a.learnedAt ?? 0) - (b.learnedAt ?? 0) || a.spell - b.spell)
  return {options, unverified: unverified.size}
}
