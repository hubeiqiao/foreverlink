const integer = new Intl.NumberFormat('en-US', {maximumFractionDigits: 1})
const date = new Intl.DateTimeFormat('en-US', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'})
const happiness = ['Unhappy', 'Content', 'Happy']
const standing = ['Hated', 'Hostile', 'Unfriendly', 'Neutral', 'Friendly', 'Honored', 'Revered', 'Exalted']
const label = value => value?.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  .replace(/\b\p{L}/gu, letter => letter.toUpperCase())
export const raidTitle = name => name.replaceAll("'", '’')
export const fmt = value => value == null ? '—' : integer.format(value)

function coins(copper) {
  const gold = Math.floor(copper / 10000)
  const silver = Math.floor(copper / 100) % 100
  const amounts = [gold ? gold + 'g' : '', silver ? silver + 's' : '', copper % 100 ? copper % 100 + 'c' : '']
  return amounts.filter(Boolean).join(' ') || '0c'
}

function saveAge(savedAt, now) {
  if (!savedAt) return 'Save time unavailable'
  const hours = Math.floor(Math.max(0, now - savedAt) / 3600000)
  const age = hours < 1 ? 'less than 1 hour ago' : hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`
  return `Saved ${date.format(savedAt)} UTC · ${age}`
}

// Both the HTML card and the image use this view. The hidden name never enters either renderer.
export function cardView(model, {hideName = true, savedAt, isSample = false, now = Date.now()} = {}) {
  const {character, raid, durability, repair, ammo, pet, missingEnchants, gate, fire} = model
  const identity = [hideName ? 'Name hidden' : character.name,
    [character.level == null ? null : `Level ${fmt(character.level)}`, label(character.race), label(character.class)]
      .filter(Boolean).join(' ')].filter(Boolean).join(' · ')
  const checks = []
  if (durability || repair != null) {
    const detail = [durability ? `${durability.lowestPercent}% lowest` : null, repair != null ? `${coins(repair)} saved quote` : null]
    checks.push(['Durability & repairs', detail.filter(Boolean).join(' · ')])
  }
  if (ammo) checks.push(['Ammunition', ammo.required ? `${fmt(ammo.count)} in bags` : 'Not required'])
  if (pet) checks.push(['Pet happiness', pet.present ? happiness[pet.happiness - 1] : 'Pet not summoned'])
  if (missingEnchants) checks.push(['Missing enchants', missingEnchants.join(', ') || 'None on observed slots'])
  if (gate) checks.push(['Progression gate', `${gate.item} after boss ${gate.after_bosses} · ${gate.faction}${
    standing[gate.standing - 1] ? ' ' + standing[gate.standing - 1] : ''} threshold unconfirmed`])
  const rows = [...fire.items.map(item => ({...item, source: item.kind === 'bags' ? 'Bags' : 'Bank'})),
    ...(fire.enchant ? [{...fire.enchant, source: 'Enchant'}] : [])]
  const fireNotes = [
    fire.withOwned == null ? 'Gear projection unavailable from this capture.' : `+${fmt(fire.ownedGain)} from catalogued gear · ${fmt(fire.withOwned)} before enchant`,
    fire.partial ? 'Some inventory or gear data is unavailable.' : null,
  ].filter(Boolean)
  const entry = model.amulet ? [raid.attunement.item_name, model.amulet] :
    raid.attunement.status === 'not_required' ? ['Entrance attunement', 'Not required'] : null

  return {raid: raidTitle(raid.name), identity, verdict: model.verdict, tone: model.tone,
    actions: model.actions.join(' · '), entry, fire: {...fire, rows, notes: fireNotes}, checks,
    saved: saveAge(savedAt, now) + (isSample ? ' · Synthetic sample' : '')}
}
