// Items that get stronger in one biome, and the biomes of the current raids. Facts only, each with a dated source.
const GUIDE = {src: 'Wowhead biome guide', as_of: '2026-12-03', url: 'https://www.wowhead.com/forever/guide/biomes-overview-guide'}

// item: [biomes, multiplier, stat]. stat is a key of a captured item's stats, or the effect in words when no stat holds it.
// Effects without a stated multiplier (extra resistances, movement speed) are left out.
const ITEMS = {
  19120: [['forest_grassland'], 3, 'attack_power'], // Rune of the Guard Captain
  270275: [['forest_grassland'], 3, 'attack_power'], // Cleansed Vilebranch Medallion
  270225: [['forest_grassland'], 3, 'spell_power'], // Jewel of the Guard Captain
  270276: [['forest_grassland'], 3, 'spell_power'], // Cleansed Vilebranch Icon
  270226: [['forest_grassland'], 2, 'use effect and duration'], // Golden Banana
  12930: [['marsh_swamp'], 2, 'spell_power'], // Briarwood Reed
  11302: [['wasteland', 'haunted'], 2, 'proc chance'], // Uther's Strength
  20512: [['wasteland', 'haunted'], 2, 'mana restored'], // Sanctified Orb
  249469: [['snowy'], 2, 'use effect spell damage'], // Frozen Heart of the Mountain
  11819: [['mountainous'], 2, 'mana restored'], // Second Wind
  279863: [['stronghold_city'], 2, 'healing and spell damage'], // Black Horn Necklace
  19287: [['stronghold_city'], 2, 'proc frequency'], // Darkmoon Card: Heroism
  249470: [['volcanic'], 2, 'use effect attack power'], // Molten Heart of the Mountain. The guide found no volcanic area yet.
}

export const RAID_BIOMES = [
  // Not in the biome guide. The mage guide calls most of the raid a grassland and names no exceptions.
  {raid: 'Hyjal Summit', biomes: ['forest_grassland'], coverage: 'most of the raid', src: 'Wowhead fire mage guide', as_of: '2026-12-19',
    url: 'https://www.wowhead.com/forever/guide/classes/mage/fire/bis-gear'},
  {raid: "Onyxia's Lair", biomes: ['cavernous_underground'], ...GUIDE},
  // No source names its biome (checked 2026-12-22).
  {raid: 'Barrow Deeps', biomes: null},
]

const inRaid = (row, biomes) => !row.biomes ? 'unknown' : !row.biomes.some(b => biomes.includes(b)) ? row.coverage ? 'mostly no' : 'no'
  : row.coverage ? `yes, ${row.coverage}` : 'yes'

// inBiome is the boosted amount for that one stat. Totals keep the base value from the item's own stats.
export function zoneBonus(item, stats) {
  const row = Object.hasOwn(ITEMS, item) ? ITEMS[item] : null
  if (!row) return null
  const [biomes, multiplier, stat] = row
  const base = stats?.[stat] ?? (stat === 'spell_power' ? stats?.spell_damage_done : undefined)
  return {biomes, stat, multiplier, ...(base > 0 ? {base, inBiome: base * multiplier} : {}),
    raids: Object.fromEntries(RAID_BIOMES.map(raid => [raid.raid, inRaid(raid, biomes)])),
    raidSource: RAID_BIOMES[0].url, ...GUIDE}
}
export const zoneLabel = bonus => `x${bonus.multiplier} ${bonus.stat} in ${bonus.biomes.join(' or ')}`
