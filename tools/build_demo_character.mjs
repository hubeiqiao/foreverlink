import {writeFile} from 'node:fs/promises'

// Fixed observations from an invented character. This generator reads no files.
const now = Date.parse('2026-12-12T19:00:00Z') / 1000
const at = now - 60
const iso = time => new Date(time * 1000).toISOString()
const asOf = iso(at)
const id = 'demo-hunter'
const copper = 1843725
const section = data => ({eventTime: at, observedAt: at, source: 'ForeverLink demo', data})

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
  [16, 12940, 'Dal’Rend’s Sacred Charge', 3, 63, 58, 'Main Hand'],
  [17, 12939, 'Dal’Rend’s Tribal Guardian', 3, 63, 58, 'Off Hand'],
  [18, 12651, 'Blackcrow', 3, 60, 55, 'Ranged'],
  [null, 14855, 'Vanguard Legplates', 2, 57, 52, 'Legs'],
]
const itemNames = {
  ...Object.fromEntries(gearRows.map(([, item, name]) => [item, name])),
  7068: 'Elemental Fire', 7972: 'Ichor of Undeath', 11285: 'Jagged Arrow',
  8925: 'Crystal Vial', 12820: 'Winterfall Firewater', 13446: 'Major Healing Potion',
  13457: 'Greater Fire Protection Potion', 13463: 'Dreamfoil', 13464: 'Golden Sansam',
  13465: 'Mountain Silversage', 16309: 'Drakefire Amulet',
}
const gear = {version: 1, as_of: asOf, items: Object.fromEntries(gearRows.map(([slot, item, name, quality, level, required, type]) => {
  const weapon = slot >= 16
  const subclass = weapon ? (slot === 18 ? 18 : 7) : item === 14855 ? 4 : name.startsWith('Beaststalker') ? 3 : 0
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
const bags = [[16309, 1], [13457, 3], [7068, 8], [13463, 12], [8925, 16], [11285, 860], [13446, 5], [13464, 8], [13465, 4]]
const bank = [[7068, 6], [13463, 12], [12820, 5]]
const inventory = rows => rows.map(([item, count]) => ({id: item, count}))
const vendor = {
  7068: [400, null, 0], 7972: [400, null, 0], 8925: [125, 500, 0], 12820: [1250, null, 0],
  13446: [1000, null, 0], 13457: [750, null, 0], 13463: [100, null, 0], 13464: [100, null, 0], 13465: [150, null, 0],
}
const factionPrices = [[7068, 24000, 20], [8925, 650, 40], [12820, 33500, 35], [13446, 10900, 38],
  [13457, 49500, 24], [13463, 4500, 64], [13464, 3000, 60], [13465, 6000, 42], [7972, 1800, 28]]
const scan = section({at, market: 'faction', items: factionPrices.map(([item, price, units]) =>
  [item, price, units, units + 10, price, [[price, units], [price + 500, 10]]])})
const priceHistory = Object.fromEntries(factionPrices.map(([item, price, units]) =>
  [item, [[Math.floor(now / 86400) - 1, price + 200, units, units + 15], [Math.floor(now / 86400), price, units, units + 10]]]))
const skills = [{name: 'Alchemy', skillLine: 171, rank: 300, max: 300}, {name: 'Herbalism', skillLine: 182, rank: 300, max: 300}]
const recipes = {
  Alchemy: section({profession: 'Alchemy', skillLine: 171, rank: 300, max: 300, count: 2, recipes: [
    {id: 17574, name: itemNames[13457], item: 13457, min: 1, max: 1, mats: [[7068, 1], [13463, 1], [8925, 1]]},
    {id: 17556, name: itemNames[13446], item: 13446, min: 1, max: 1, mats: [[13464, 2], [13465, 1], [8925, 1]]},
  ]}),
}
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
    slot, item, {name, itemLevel, ...(slot === 18 ? {subclass: 18} : {}), ...([2, 11, 13].includes(slot) ? {} : {cur: 45, max: 50})},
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
  auctions: section({houses: {faction: {at, items: [
    {item: 13457, quantity: 4, buyout: 204000, unitBuyout: 51000, timeLeft: 3},
    {item: 12820, quantity: 5, buyout: 167500, unitBuyout: 33500, timeLeft: 2},
  ]}}}),
  auctionResults: section({items: [
    {item: 13457, quantity: 2, house: 'faction', status: 'expired', depositLost: 500, at: at - 3600},
    {item: 13457, quantity: 8, house: 'faction', status: 'sold', gross: 400000, net: 380000,
      seenListedAt: at - 7200, at: at - 1800},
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
  ...farmRun('Eastern Plaguelands', 1423, at - 5800, 7972, 4, 9000),
  ...farmRun('Winterspring', 1452, at - 2100, 12820, 2, 14000),
]}
const combat = {id, encounters: [{
  id: 1084, encounter: 'Onyxia', instance: 'Onyxia’s Lair', eventTime: at - 86400,
  duration: 290, success: false, damage: 102950, petDamage: 23200, deaths: 1,
  abilities: [{id: 75, name: 'Auto Shot', damage: 65000}, {id: 25294, name: 'Multi-Shot', damage: 21000}],
}]}
const snapshot = {
  version: 1, generation: now, savedUTC: {'demo-BagBrother': asOf},
  characters: [{
    id, name: 'Demohunter', realm: 'Demo Realm', job: 'HUNTER', race: 'NightElf', faction: 'Alliance', level: 60,
    copper, market: 'demo-faction', postingAccount: 'demo', equipment, questieCompleted: [6501, 6502],
    bags: {0: inventory(bags)}, bank: {0: inventory(bank)},
    context: {
      money: copper, reputation, saved_at: {bindings: asOf, reputation: asOf, ledger: asOf},
      bindings: {...Object.fromEntries(bags.map(([item, count]) => [item, {bags: {unbound: count}}])),
        16309: {bags: {bound: 1}}},
      ledger: {observed_from: at - 86400 * 8, entries: [
        {t: at - 3600, kind: 'Questing', gold_copper: 30000}, {t: at - 3300, kind: 'Repairing', gold_copper: -2000},
      ]},
    },
  }],
  markets: {'demo-faction': {}}, auctionItems: {itemNames, vendor},
  auctionPostings: {demo: {13457: [[at - 9000, 50000, 8]]}},
  goals: {gold_target_copper: 5000000, priorities: ['gear', 'gold'], raid_dates: [{date: '2026-12-13', instance: "Onyxia's Lair"}]},
  knowledge: {spells, rotations: {mm: [75, 3044, 2643, 19801, 1499]}, sources: {}},
}
const live = {
  version: 1, currentCharacter: id, updatedAt: at, heartbeat: {at, gameRunning: false},
  characters: {[id]: {sections, recipes, events: [], unavailable: {}}}, farm, combat,
}
const db = {as_of: asOf, quests, items: Object.fromEntries(Object.entries(itemNames).map(([item, n]) => [item, {n}])),
  objects: {}, npcs: {}, gear}
const market = {version: 1, scans: {[id]: {ahScan: scan}}, priceHistory: {[id]: {faction: priceHistory}}}

const output = new URL('../demo/character.json', import.meta.url)
await writeFile(output, JSON.stringify({now, snapshot, live, db, market}) + '\n')
