import {writeFile} from 'node:fs/promises'

// Fixed observations from an invented character. This generator reads no files.
const now = Date.parse('2026-12-12T19:00:00Z') / 1000
const at = now - 60
const iso = time => new Date(time * 1000).toISOString()
const asOf = iso(at)
const id = 'demo-hunter'
const copper = 1843725
const section = (data, eventTime = at) => ({eventTime, observedAt: eventTime, source: 'ForeverLink demo', data})

// Item and quest keys use game IDs. The sample catalog uses the same compact
// shape as the Questie and DungeonsForeverGear catalogs used by the connector.
const gearRows = [
  [1, 16677, 'Beaststalker’s Cap', 3, 62, 57, 'Head'],
  [2, 15411, 'Mark of Fordring', 3, 63, 58, 'Neck'],
  [3, 16679, 'Beaststalker’s Mantle', 3, 61, 55, 'Shoulder'],
  [5, 16674, 'Beaststalker’s Tunic', 3, 63, 58, 'Chest'],
  [6, 16680, 'Beaststalker’s Belt', 3, 58, 53, 'Waist'],
  [7, 16678, 'Beaststalker’s Pants', 3, 61, 56, 'Legs'],
  [8, 16675, 'Beaststalker’s Boots', 3, 59, 54, 'Feet'],
  [9, 16681, 'Beaststalker’s Bindings', 3, 57, 52, 'Wrist'],
  [10, 16676, 'Beaststalker’s Gloves', 3, 59, 54, 'Hands'],
  [11, 19325, 'Don Julio’s Band', 4, 65, 60, 'Finger'],
  [13, 13965, 'Blackhand’s Breadth', 3, 63, 55, 'Trinket'],
  [14, 12846, 'Argent Dawn Commission', 1, 1, 0, 'Trinket'],
  [15, 13340, 'Cape of the Black Baron', 3, 63, 58, 'Back'],
  [16, 12940, 'Dal’Rend’s Sacred Charge', 3, 63, 58, 'Main Hand'],
  [17, 12939, 'Dal’Rend’s Tribal Guardian', 3, 63, 58, 'Off Hand'],
  [18, 12651, 'Blackcrow', 3, 60, 55, 'Ranged'],
  [null, 11311, 'Emberscale Cape', 3, 47, 42, 'Back'],
  [null, 12065, 'Ward of the Elements', 2, 60, 0, 'Trinket'],
  [null, 16309, 'Drakefire Amulet', 3, 63, 50, 'Neck'],
]
const itemNames = {
  ...Object.fromEntries(gearRows.map(([, item, name]) => [item, name])),
  2319: 'Medium Leather', 2592: 'Wool Cloth', 2841: 'Bronze Bar', 3858: 'Mithril Ore', 3860: 'Mithril Bar',
  4382: 'Bronze Framework', 6037: 'Truesilver Bar', 7910: 'Star Ruby', 7972: 'Ichor of Undeath',
  10548: 'Sniper Scope', 10559: 'Mithril Tube', 10620: 'Thorium Ore', 11285: 'Jagged Arrow',
  12359: 'Thorium Bar', 12820: 'Winterfall Firewater', 16000: 'Thorium Tube',
}
const gear = {version: 1, as_of: asOf, items: Object.fromEntries(gearRows.map(([slot, item, name, quality, level, required, type]) => {
  const weapon = slot >= 16
  const subclass = weapon ? (slot === 18 ? 18 : 7) : name.startsWith('Beaststalker') ? 3 : 0
  return [item, [name, quality, level, required, weapon ? 2 : 4, subclass, type, '', 0, 0]]
}))}
const worn = gearRows.filter(([slot]) => slot !== null)
const equipment = worn.map(([slot, item]) => ({slot, id: item}))
const quests = {
  5121: {n: 'High Chief Winterfall', l: 59, rl: 52, z: 'Winterspring'},
  5181: {n: 'Villains of Darrowshire', l: 57, rl: 50, z: 'Eastern Plaguelands'},
  6024: {n: 'Hameya’s Plea', l: 60, rl: 54, z: 'Eastern Plaguelands'},
  6501: {n: 'The Dragon’s Eye', l: 60, rl: 50, p1: [], r: 77},
  6502: {n: 'Drakefire Amulet', l: 60, rl: 50, p1: [6501], r: 77},
}
const questLog = [[5121, true, 'monster', 1, 1], [6024, true, 'item', 1, 1], [5181, false, 'item', 1, 2]]
  .map(([quest, complete, type, have, need]) => ({
    id: quest, title: quests[quest].n, level: quests[quest].l, zone: quests[quest].z,
    complete, objectives: [{type, done: complete, have, need}],
  }))
const bags = [[16309, 1], [11285, 860], [10620, 12], [3858, 15], [10559, 2], [7910, 2], [6037, 4]]
const bank = [[11311, 1], [12065, 1], [12359, 32], [2841, 12], [2319, 6], [2592, 8], [12820, 5]]
const inventory = rows => rows.map(([item, count]) => ({id: item, count}))
const onyxia = "Onyxia's Lair"
const fireSwaps = [
  {item: 16309, location: 'bags', slot: 'neck', fire_resistance: 15},
  {item: 12065, location: 'bank', slot: 'trinket', fire_resistance: 7},
  {item: 11311, location: 'bank', slot: 'back', fire_resistance: 4},
].map(swap => ({...swap, name: itemNames[swap.item]}))
const cloakEnchant = {spell: 25081, name: 'Greater Fire Resistance', slot: 'back', fire_resistance: 15}
const ownedGain = fireSwaps.reduce((total, swap) => total + swap.fire_resistance, 0)
const raidPreparation = {[onyxia]: {
  src: 'ForeverLink demo/raid preparation plan', as_of: asOf,
  owned_swaps: fireSwaps,
  owned_item_gain: ownedGain,
  additional_enchant: cloakEnchant,
  reachable_unbuffed: ownedGain + cloakEnchant.fire_resistance,
}}
const vendor = {
  2319: [50, null, 0], 2592: [33, null, 0], 2841: [50, null, 0], 3858: [250, null, 0], 3860: [400, null, 0],
  4382: [600, null, 0], 6037: [1250, null, 0], 7910: [5000, null, 0], 7972: [400, null, 0],
  10548: [2500, null, 0], 10559: [750, null, 0], 10620: [250, null, 0], 12359: [600, null, 0],
  12820: [1250, null, 0], 16000: [3750, null, 0],
}
const prices = {
  faction: [[2319, 1200, 40], [2592, 700, 48], [2841, 1500, 32], [3858, 950, 55], [3860, 1250, 42],
    [4382, 3000, 27], [6037, 4500, 30], [7910, 11000, 16], [7972, 1800, 28], [10548, 32500, 6],
    [10559, 7500, 14], [10620, 1300, 40], [12359, 1800, 30], [12820, 33500, 35], [16000, 16500, 18]],
  neutral: [[4382, 5000, 9], [10548, 39000, 4], [10620, 1600, 12], [12359, 2250, 10], [16000, 23000, 6]],
}
const scan = (house, time = at) => section({at: time, market: house, items: prices[house].map(([item, price, units]) =>
  [item, price, units, units + 10, price, [[price, units], [price + 500, 10]]])}, time)
const day = Math.floor(now / 86400)
const priceHistory = Object.fromEntries(Object.entries(prices).map(([house, rows]) => [house, Object.fromEntries(
  rows.map(([item, price, units]) => [item, [[day - 1, price + 200, price + 200, units + 15], [day, price, price, units + 10]]]),
)]))
const skills = [{name: 'Engineering', skillLine: 202, rank: 300, max: 300}, {name: 'Mining', skillLine: 186, rank: 300, max: 300}]
const learned = {
  Engineering: [
    [19795, 16000, itemNames[16000], [[12359, 6]]],
    [12620, 10548, itemNames[10548], [[10559, 1], [7910, 1], [6037, 2]]],
    [3953, 4382, itemNames[4382], [[2841, 2], [2319, 1], [2592, 1]]],
  ],
  Mining: [
    [16153, 12359, 'Smelt Thorium', [[10620, 1]]],
    [10097, 3860, 'Smelt Mithril', [[3858, 1]]],
  ],
}
const recipes = Object.fromEntries(skills.map(({name, skillLine, rank, max}) => [name, section({
  profession: name, skillLine, rank, max, count: learned[name].length,
  recipes: learned[name].map(([id, item, name, mats]) => ({id, name, item, min: 1, max: 1, mats})),
})]))
const spells = [
  {ids: [75], name: 'Auto Shot'}, {ids: [3044, 14287], name: 'Arcane Shot'},
  {ids: [2643, 25294], name: 'Multi-Shot'}, {ids: [19801], name: 'Tranquilizing Shot'},
  {ids: [1499, 14311], name: 'Freezing Trap'}, {ids: [5384], name: 'Feign Death'},
]
const spellbook = spells.map(({ids, name}) => ({id: ids.at(-1), name}))
const actions = [3044, 25294, 5384].map((spell, index) => ({
  slot: index + 1, id: spell, type: 'spell', name: spells.find(row => row.ids.includes(spell)).name,
}))
const reputation = [{id: 529, name: 'Argent Dawn', value: 12000, standing: 6, min: 9000, max: 21000}]
const sections = {
  player: section({class: 'HUNTER', level: 60, zone: 'Winterspring', money: copper}),
  bags: section({money: copper, items: bags, ammo: {id: 11285, count: 860, usesAmmo: true}}),
  equip: section({items: worn.map(([slot, item, name, , itemLevel]) => [
    slot, item, {name, itemLevel, ...(slot === 18 ? {subclass: 18} : {}), ...([2, 11, 13, 14, 15].includes(slot) ? {} : {cur: 45, max: 50})},
  ])}),
  stats: section({resistances: {fire: 0, frost: 10, nature: 15, shadow: 0, arcane: 0, holy: 0}, hitModifier: 5}),
  pet: section({present: true, happiness: 3, level: 60, family: 'Cat'}),
  auras: section({buffs: []}),
  pvp: section({rank: 3, rankProgress: 0.4}),
  quests: section({count: questLog.length, quests: questLog}),
  skills: section({skills}),
  actionbars: section({slots: actions}),
  spellbook: section({tabs: [{name: 'Hunter abilities', spells: spellbook}]}),
  macros: section({items: []}),
  rep: section({factions: reputation}),
  lockouts: section({lockouts: []}),
  auctions: section({houses: {
    faction: {at, items: [
      {item: 10548, quantity: 1, buyout: 36000, unitBuyout: 36000, timeLeft: 3},
      {item: 4382, quantity: 2, buyout: 6200, unitBuyout: 3100, timeLeft: 2},
    ]},
    neutral: {at: at - 600, items: [
      {item: 16000, quantity: 3, buyout: 69000, unitBuyout: 23000, timeLeft: 3},
    ]},
  }}),
  auctionResults: section({items: [
    {item: 4382, quantity: 1, house: 'faction', status: 'sold', gross: 3000, net: 2850, at: at - 86400},
    {item: 4382, quantity: 9, house: 'faction', status: 'expired', depositLost: 1800, at: at - 5400},
    {item: 10548, quantity: 3, house: 'faction', status: 'sold', gross: 97500, net: 92625,
      seenListedAt: at - 7200, at: at - 3600},
    {item: 16000, quantity: 6, house: 'faction', status: 'sold', gross: 99000, net: 94050, at: at - 3000},
    {item: 10548, quantity: 2, house: 'neutral', status: 'sold', gross: 78000, net: 66300, at: at - 2400},
    {item: 16000, quantity: 4, house: 'neutral', status: 'sold', gross: 92000, net: 78200,
      seenListedAt: at - 4800, at: at - 1800},
  ]}),
}
const farmRun = (zone, mapID, start, item, units, lootCopper) => [
  {kind: 'location', eventTime: start, data: {zone, mapID}},
  ...Array.from({length: 5}, (_, step) => [
    {kind: 'moneyLoot', eventTime: start + step * 420 + 1, data: {copper: lootCopper}},
    {kind: 'loot', eventTime: start + step * 420 + 2, data: {id: item, count: units}},
  ]).flat(),
]
const farm = {id, events: [
  ...farmRun('Un’Goro Crater', 1449, at - 9200, 10620, 8, 10000),
  ...farmRun('Eastern Plaguelands', 1423, at - 5800, 7972, 4, 9000),
  ...farmRun('Winterspring', 1452, at - 2100, 12820, 2, 14000),
]}
const combat = {id, encounters: [{
  id: 1084, encounter: 'Onyxia', instance: 'Onyxia’s Lair', eventTime: at - 86400,
  duration: 290, success: false, damage: 102950, petDamage: 23200, deaths: 1,
  abilities: [{id: 75, name: 'Auto Shot', damage: 65000}, {id: 25294, name: 'Multi-Shot', damage: 21000}],
  casts: {total: 118, perMinute: 24.4, petTotal: 21, activePct: 86.2, idleSeconds: 40, longestGapSeconds: 11.4, longestGapAt: 132.5,
    abilities: [{id: 25294, name: 'Multi-Shot', casts: 24, firstAt: 2.1}, {id: 14287, name: 'Arcane Shot', casts: 41, firstAt: 1.4},
      {id: 25295, name: 'Serpent Sting', casts: 9, firstAt: 0.6}]},
  mana: {bucketSeconds: 10, pct: [100, 94, 88, 81, 77, 70, 64, 58, 52, 47, 41, 36, 30, 26, 21, 16, 12, 9, 7, 12, 10, 8, 6, 5, 4, 4, 3, 3, 2],
    minPct: 2, below10At: 171.3, gains: {count: 1, total: 1800}},
  taken: {total: 9850, abilities: [{id: 18435, name: 'Flame Breath', damage: 6100, hits: 1}, {id: 0, name: 'Melee', damage: 2150, hits: 2},
    {id: 18392, name: 'Fireball', damage: 1600, hits: 1}], killedBy: [{id: 18435, name: 'Flame Breath', at: 287.6}]},
  split: {owner: {boss: 91200, adds: 11750}, pet: {boss: 20100, adds: 3100}},
  rank: {rank: 9, players: 38, sharePct: 3.4},
}]}
const snapshot = {
  version: 1, generation: now, savedUTC: {'demo-BagBrother': asOf},
  characters: [{
    id, name: 'Demohunter', job: 'HUNTER', race: 'NightElf', faction: 'Alliance', level: 60,
    copper, market: 'demo-faction', postingAccount: 'demo', equipment, questieCompleted: [6501, 6502],
    bags: {0: inventory(bags)}, bank: {0: inventory(bank)},
    context: {
      money: copper, reputation, saved_at: {bindings: asOf, reputation: asOf, ledger: asOf},
      bindings: {...Object.fromEntries(bags.map(([item, count]) => [item, {bags: {unbound: count}}])),
        16309: {bags: {bound: 1}}, 11311: {bank: {bound: 1}}, 12065: {bank: {bound: 1}}},
      ledger: {observed_from: at - 86400 * 8, entries: [
        {t: at - 3600, kind: 'Questing', gold_copper: 30000}, {t: at - 3300, kind: 'Repairing', gold_copper: -2000},
      ]},
    },
  }],
  markets: {'demo-faction': {}}, auctionItems: {itemNames, vendor},
  auctionPostings: {demo: {10548: [[at - 9000, 32500, 3]], 16000: [[at - 6000, 23000, 4]]}},
  goals: {gold_target_copper: 5000000, priorities: ['gear', 'gold'], raid_dates: [{date: '2026-12-13', instance: onyxia}]},
  knowledge: {spells, rotations: {mm: [75, 3044, 2643, 19801, 1499]}, sources: {}},
}
const live = {
  version: 1, currentCharacter: id, updatedAt: at, heartbeat: {at, gameRunning: false},
  characters: {[id]: {sections, recipes, events: [], unavailable: {}}}, farm, combat,
}
const db = {as_of: asOf, quests, items: Object.fromEntries(Object.entries(itemNames).map(([item, n]) => [item, {n}])),
  objects: {}, npcs: {}, gear}
const market = {version: 1, scans: {[id]: {ahScan: scan('faction'), ahScanNeutral: scan('neutral', at - 600)}}, priceHistory: {[id]: priceHistory}}

const output = new URL('../demo/character.json', import.meta.url)
await writeFile(output, JSON.stringify({now, snapshot, live, db, market, raidPreparation}) + '\n')
