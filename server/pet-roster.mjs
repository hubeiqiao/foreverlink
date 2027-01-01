import {spellName} from './name-catalog.mjs'
import {missing} from './panels.mjs'
import {steps} from './player-steps.mjs'

// What a hunter already has, beside every answer about the pet: the stabled pets and the Beast Training list. Without
// them an AI recommends a new pet although a better one stands in the stable, or an ability that is already learned.
const iso = seconds => new Date(seconds * 1000).toISOString()
const ADVICE = 'Before advising to tame, level, stable or abandon a pet: ' +
  '1. Compare with stabledPets and learnedAbilities first, and prefer a pet the player already has. ' +
  '2. Give the full plan at once, in order, with what to keep. ' +
  '3. Never advise abandoning a pet that has something the player lacks. ' +
  '4. Wild beasts on Forever know other abilities than in Classic, and public databases can be wrong. Before taming, the player checks that very beast with Beast Lore (野兽知识). ' +
  'After taming, ForeverLink reads its real list.'
const MOST_BLOCKED = 12

// "name,state,rank,cost,level,spell,needs" and, for earlier reads, "name,state,rank,spell". See docs/OLD-HELPERS.md.
const number = cell => cell ? Number(cell) : null
function decode({names, rows, earlier = []}) {
  const cells = text => text ? text.split(';').map(row => row.split(',')) : []
  return [...cells(rows).map(([name, state, rank, cost, level, spell, needs]) => ({name: names[name - 1], state: Number(state), rank: number(rank),
    cost: number(cost), level: number(level), spell: number(spell), needs: needs ? needs.split('.').map(at => names[at - 1]) : []})),
  ...earlier.flatMap(group => cells(group.rows).map(([name, state, rank, spell]) => ({name: names[name - 1], state: Number(state), rank: number(rank),
    spell: number(spell), before: true})))]
}

function ranks(rows) {
  const list = [...new Set(rows.map(row => row.rank).filter(Boolean))].sort((a, b) => a - b), out = []
  for (const rank of list) {
    if (out.length && out.at(-1)[1] === rank - 1) out.at(-1)[1] = rank
    else out.push([rank, rank])
  }
  return out.map(([from, to]) => from === to ? String(from) : `${from}-${to}`).join(', ')
}

function abilities(rows, db, more) {
  const groups = new Map()
  for (const row of rows) groups.set(row.name, [...groups.get(row.name) ?? [], row])
  return [...groups].map(([name, list]) => {
    const text = ranks(list)
    list.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    return {ability: (db ? spellName(db, list.find(row => row.spell)?.spell, name) : name) ?? name, ...(text ? {ranks: text} : {}), ...more(list)}
  })
}

function learned(c, db) {
  const section = c.sections.beastTraining
  if (!section) return missing(c, 'beastTraining', 'one look at the Beast Training window, with the pet summoned' + steps('beast_training'))
  const {data} = section, rows = decode(data), key = row => row.name + ':' + row.rank
  const teach = rows.filter(row => row.state === 2), taught = new Set(teach.map(key))
  const onPet = rows.filter(row => row.state === 1 && !taught.has(key(row))), known = new Set([...taught, ...onPet.map(key)])
  const blocked = abilities(rows.filter(row => row.state === 3 && !known.has(key(row))), db, ([first]) => {
    const requires = [...(first.level > data.pet.level ? [`pet level ${first.level}`] : []), ...first.needs]
    return requires.length ? {requires} : {}
  })
  return {status: 'known', src: (section.source || 'ForeverLink') + '/beastTraining', as_of: iso(Math.min(data.readAt, section.eventTime)),
    readWith: data.pet,
    // The price and the level belong to the highest rank that this read offered.
    canTeach: abilities(teach, db, list => {
      const top = list.findLast(row => !row.before)
      return top ? {...(top.cost != null ? {trainingPoints: top.cost} : {}), ...(top.level > 1 ? {petLevel: top.level} : {})} : {}
    }),
    alreadyKnown: abilities(onPet, db, () => ({})),
    ...(blocked.length ? {notAvailable: blocked.slice(0, MOST_BLOCKED), ...(blocked.length > MOST_BLOCKED ? {moreNotAvailable: blocked.length - MOST_BLOCKED} : {})} : {}),
    ...(data.hidden ? {partial: `The window’s filter hid these rows: ${data.hidden.map(kind => kind === 'used' ? 'already known' : kind).join(', ')}.` + steps('beast_training')} : {}),
    note: 'As of that read. canTeach: the game offered it, so the hunter has learned it. alreadyKnown: the pet that was out had it, which does not prove that another pet can be taught it. ' +
      'notAvailable: listed but blocked, no proof either way. Without requires, the game gave no reason. An ability that is not listed is unconfirmed, not unlearned: the list can depend on the pet. ' +
      'trainingPoints are the pet’s points, not gold. ForeverLink does not read the pet trainer’s window, so what the trainer still sells and its gold price are unknown here. ' +
      'Look them up in a WoW Forever source and name it, or the player opens the pet trainer in a city to see the list. Never add up a total from Classic prices as if it were certain.'}
}

function stabled(c, db) {
  const section = c.sections.stable
  if (!section) return missing(c, 'stable', 'one visit to a stable master. Open the stable once and the addon reads it' + steps('stable'))
  const {readAt, pets} = section.data, pet = c.sections.pet?.data, now = pet?.present === false ? pet.lastSeen : pet
  const same = row => row.name === now?.name && row.family === now?.family
  return {status: 'known', src: (section.source || 'ForeverLink') + '/stable', as_of: iso(Math.min(readAt, section.eventTime)),
    pets: pets.filter(row => row.slot > 1 || !same(row)).map(row => ({name: row.name, family: row.family, level: row.level,
      ...(row.loyaltyLevel != null || row.loyalty ? {loyalty: row.loyaltyLevel ?? row.loyalty} : {}), ...(row.slot === 1 ? {wasOut: true} : {}),
      ...(row.abilities ? {abilities: row.abilities.map(({spell, name, rank}) => [(db ? spellName(db, spell, name) : name) ?? `spell ${spell}`, rank].filter(Boolean).join(' '))} : {})})),
    ...(pets.some(row => row.slot > 1 && same(row)) ? {note: 'The pet that is out now was in the stable at that read, so the stable has changed since.'} : {})}
}

// Hunters get their first pet at level 10.
export function withPetRoster(answer, c, db) {
  const player = c?.sections?.player?.data
  if (!answer || player?.class !== 'HUNTER' || player.level < 10) return answer
  return {...answer, stabledPets: stabled(c, db), learnedAbilities: learned(c, db), petAdvice: ADVICE}
}
