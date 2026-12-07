import { auctionCost, characterCash, characterState, defaultCharacter, feedStatus, itemNames, priceBook } from './live-tools.mjs'

const tool = (name, title, description, properties = {}) => ({
  name, title, description,
  inputSchema: {type: 'object', properties, additionalProperties: false},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
})
const lang = {type: 'string', enum: ['zh', 'en'], description: 'Name language. Defaults to English. Pass zh for available Chinese names.'}
export const companionTools = [
  tool('whoami', 'Character and data sources', 'Orient a new client with the owner, available tools and their data freshness.'),
  tool('loadout_audit', 'Hunter loadout audit', 'Find missing recommended Hunter abilities, lower ranks on bars or macros, unknown macro spells and remaining ammo.',
    {lang, spec: {type: 'string', enum: ['bm', 'mm', 'surv'], description: 'Optional Hunter specialization override.'}}),
  tool('raid_ready', 'Raid readiness', 'Check access, durability, ammo, pet, resistances, buffs and shopping costs for an upcoming raid or specified instance.',
    {lang, instance: {type: 'string', description: 'An instance name or abbreviation, such as Molten Core or MC.'}}),
  tool('my_combat', 'My encounter performance', 'Read damage, DPS, abilities and deaths from completed encounters with attributable owner or pet activity.',
    {lang, limit: {type: 'integer', minimum: 1, maximum: 20}, instance: {type: 'string'}}),
  tool('pvp_status', 'PvP status', 'Read the owner’s honorable kills, current rank, progress, honor and Forever rank thresholds.'),
]
export const companionNames = new Set(companionTools.map(t => t.name))

const iso = t => Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString() : null
const latest = values => values.filter(Boolean).sort().at(-1) ?? null
const normalized = s => String(s ?? '').normalize('NFKC').trim().toLowerCase()
const instanceKey = s => normalized(s).replace(/[^\p{L}\p{N}]/gu, '')
const asOf = (c, ...kinds) => latest(kinds.map(k => iso(c?.sections?.[k]?.eventTime)))
const localName = (row, args) => (args.lang !== 'en' && row?.nameZh) || row?.name || null

const RAID_PROFILES = [
  {key: 'MoltenCore', name: 'Molten Core', zh: '熔火之心', alias: 'MC', quest: [7848], extra: [[13457, 3]], resistance: 'fire', access: 'shortcut'},
  {key: 'BlackwingLair', name: 'Blackwing Lair', zh: '黑翼之巢', alias: 'BWL', quest: [7761], resistance: 'fire', access: 'shortcut'},
  {key: 'Onyxia', name: "Onyxia's Lair", zh: '奥妮克希亚的巢穴', alias: 'Onyxia', keyItem: 16309, resistance: 'fire'},
  {key: 'OnyxiasLairNew', name: "Onyxia's Lair (Forever)", zh: '奥妮克希亚的巢穴（无限）', alias: 'OnyxiaForever', keyItem: 16309, resistance: 'fire'},
  {key: 'Naxxramas', name: 'Naxxramas', zh: '纳克萨玛斯', alias: 'Naxx', quest: [9121, 9122, 9123], resistance: 'frost'},
  {key: 'TheRuinsofAhnQiraj', name: "Ruins of Ahn'Qiraj", zh: '安其拉废墟', alias: 'AQ20', resistance: 'nature'},
  {key: 'TheTempleofAhnQiraj', name: "Temple of Ahn'Qiraj", zh: '安其拉神殿', alias: 'AQ40', resistance: 'nature'},
  {key: 'MountHyjal', name: 'Mount Hyjal', zh: '海加尔山', alias: 'Hyjal'},
]
const CONSUMABLES = [[13444, 3, 'Major Mana Potion', '特效法力药水'], [13446, 3, 'Major Healing Potion', '特效治疗药水'],
  [13452, 2, 'Elixir of the Mongoose', '猫鼬药剂']]
const FIRE_POTION = {id: 13457, name: 'Greater Fire Protection Potion', zh: '强效火焰防护药水'}
const WORLD_BUFFS = [
  {id: 22888, name: 'Rallying Cry of the Dragonslayer', nameZh: '屠龙者的咆哮'},
  {id: 15366, name: 'Songflower Serenade', nameZh: '风歌夜曲'},
  {id: 24425, name: 'Spirit of Zandalar', nameZh: '赞达拉之魂'},
]
const FAMILY_KEYS = {'猫科': 'cat', '猫': 'cat', '狼': 'wolf', '野猪': 'boar', '熊': 'bear', '蝙蝠': 'bat', '风蛇': 'windserpent',
  '掠食者': 'ravager', '狐狸': 'fox', '猛禽': 'raptor', '蜘蛛': 'spider', '巨猩猩': 'gorilla', '海龟': 'turtle'}

function onboarding({live, snapshot, char, id, c, now, tools, db, gear, histories}) {
  const liveSections = Object.fromEntries(Object.entries(c?.sections || {}).map(([name, s]) =>
    [name, {as_of: iso(s.eventTime), source: s.source}]))
  for (const [name, s] of Object.entries(c?.recipes || {})) {
    liveSections['recipes:' + name] = {as_of: iso(s.eventTime), source: s.source}
  }
  for (const [name, u] of Object.entries(c?.unavailable || {})) {
    if (!c.sections?.[name] || u.eventTime >= c.sections[name].eventTime) {
      liveSections[name] = {as_of: iso(u.eventTime), status: 'unavailable', reason: u.reason}
    }
  }
  const [cash, cashAt] = characterCash(snapshot, char, c)
  const p = c?.sections?.player?.data
  const scans = snapshot?.auctionScans?.[char?.auctionMarket] || {}
  const priceDays = Object.values(live?.priceHistory?.[id] || {}).flatMap(house =>
    Object.values(house).flatMap(days => days.map(([day]) => day)))
  return {
    character: id ? {id, name: p?.name ?? null, realm: p?.realm ?? null, level: p?.level ?? char?.level ?? null,
      class: p?.class ?? char?.job ?? null, race: char?.race ?? null, zone: p?.zone ?? null,
      copper: cash, cash_as_of: cashAt, goals: snapshot?.goals ?? null} : null,
    status: id ? 'known' : 'unknown', feed: feedStatus(live, c, now),
    as_of: latest([cashAt, ...Object.values(liveSections).map(s => s.as_of), ...Object.values(snapshot?.savedUTC || {})]),
    sources: {
      live: liveSections, channels: Object.fromEntries(Object.entries(live?.sources || {}).map(([k, v]) => [k, iso(v.lastLineAt)])),
      snapshotFiles: snapshot?.savedUTC ?? {}, characterSections: char?.context?.saved_at ?? {},
      snapshotStatic: snapshot?.staticSources ?? {}, indexedAddons: snapshot?.knowledge?.sources ?? {},
      savedAuctionScans: Object.fromEntries(Object.entries(scans).map(([house, s]) => [house, iso(s?.at)])),
      livePriceHistory: iso(Math.max(...priceDays) * 86400),
      questDatabase: db ? {as_of: db.as_of ?? null, build: db.build ?? null} : null,
      gearDatabase: gear ? {as_of: gear.as_of ?? null, version: gear.version ?? null} : null,
      combatAndFarmHistory: histories ?? null,
    },
    addon: c?.client ? {version: c.client.data?.version, build: c.client.data?.build, as_of: iso(c.client.eventTime),
      caps: c.client.data?.caps} : null,
    tools: tools.map(t => ({name: t.name, answers: t.description.split('. ')[0], ...(t.views ? {views: t.views} : {})})),
  }
}

function macroReferences(body) {
  return (body || '').split(/\r?\n/).flatMap(line => {
    const [, action, text] = line.match(/^\s*\/(cast|castrandom|castsequence)\s+(.+)$/i) || []
    if (!action) return []
    return text.replace(/\[[^\]]*\]/g, '').replace(/\breset=\S+\s*/gi, '')
      .split(/[;,]/).map(v => v.trim().replace(/^!/, '')).filter(v => v && v.toLowerCase() !== 'null')
  })
}

function audit({snapshot, c, args, base, names}) {
  const sections = c?.sections || {}
  const bars = sections.actionbars?.data?.slots
  const macros = sections.macros?.data?.items
  const tabs = sections.spellbook?.data?.tabs
  const out = {...base, as_of: asOf(c, 'actionbars', 'macros', 'spellbook', 'bags'),
    ammo: withAmmo(sections.bags?.data?.ammo, names)}
  if (!Array.isArray(tabs) || !Array.isArray(bars)) {
    return {...out, status: 'unknown', reason: 'Loadout audit needs observed action slots and spellbook data.'}
  }

  const catalog = snapshot?.knowledge?.spells || []
  const rotations = snapshot?.knowledge?.rotations || {}
  const families = new Map(), labels = new Map()
  for (const family of catalog) {
    for (const id of family.ids) families.set(id, family)
    for (const name of [family.name, family.nameZh]) if (name) labels.set(normalized(name), family)
  }
  const key = id => families.get(id)?.ids[0] ?? id
  const known = new Map(), knownNames = new Map()
  for (const spell of tabs.flatMap(t => t.spells || [])) {
    const family = labels.get(normalized(spell.name))?.ids[0] ?? key(spell.id)
    if ((known.get(family)?.rank ?? -1) <= (spell.rank ?? 0)) known.set(family, spell)
    if (spell.name) knownNames.set(normalized(spell.name), family)
  }
  const talents = sections.talents?.data
  const trees = talents?.groups?.find(g => g.group === talents.active)?.trees || talents?.groups?.[0]?.trees || []
  const order = trees.map((t, i) => [t.points || 0, ['bm', 'mm', 'surv'][i]]).sort((a, b) => b[0] - a[0])
  const spec = args.spec ?? (order[0]?.[0] > (order[1]?.[0] ?? 0) ? order[0][1] : null)
  const recommended = new Set([75, 5384, 136, 883, ...((spec ? rotations[spec] : null) ?? Object.values(rotations).flat())])
  const using = new Set(), lowerRank = [], unknownMacroSpells = []
  const name = (id, fallback) => localName(families.get(id), args) ?? fallback ?? null
  for (const row of bars) {
    if (row.type !== 'spell') continue
    const family = families.get(row.id)?.ids[0] ?? knownNames.get(normalized(row.name)) ?? row.id
    using.add(family)
    const highest = known.get(family)
    if (highest && row.id !== highest.id) {
      lowerRank.push({slot: row.slot, used: row.id, highest: highest.id, name: name(row.id, highest.name)})
    }
  }
  const boundMacros = new Set(bars.filter(row => row.type === 'macro').map(row => row.id))
  for (const macro of macros || []) for (const reference of new Set(macroReferences(macro.body))) {
    const [, spell, rank] = reference.match(/^(.*?)\s*\(\s*(?:rank|等级|等級)\s*(\d+)\s*\)$/i) || [null, reference, null]
    const family = labels.get(normalized(spell))
    const familyId = family?.ids[0] ?? knownNames.get(normalized(spell))
    const highest = known.get(familyId)
    if (!highest) {
      unknownMacroSpells.push({macro: macro.name, spell: reference.slice(0, 120)})
      continue
    }
    if (boundMacros.has(macro.id)) {
      using.add(familyId)
      if (rank && highest.rank > Number(rank)) {
        lowerRank.push({macro: macro.name, usedRank: Number(rank), highest: highest.id, name: name(highest.id, highest.name)})
      }
    }
  }
  for (const macro of macros || []) {
    if (macro.unresolved > 0) unknownMacroSpells.push({macro: macro.id, spell: null, unresolved: macro.unresolved})
    if (!boundMacros.has(macro.id)) continue
    for (const spell of macro.spells || []) {
      const family = key(spell.id), highest = known.get(family)
      if (!highest) { unknownMacroSpells.push({macro: macro.id, spell: name(spell.id)}); continue }
      using.add(family)
      if (spell.rank && highest.rank > spell.rank) lowerRank.push({macro: macro.id, usedRank: spell.rank,
        highest: highest.id, name: name(highest.id, highest.name)})
    }
  }
  return {...out, status: 'known', spec, sources: {spellbook: asOf(c, 'spellbook'), bars: asOf(c, 'actionbars'),
    macros: asOf(c, 'macros'), knowledge: snapshot?.knowledge?.sources?.DungeonsForeverClass ?? null},
    learned: known.size, occupiedSlots: bars.length, macroCount: macros?.length ?? null,
    missing: [...recommended].filter(id => known.has(id) && !using.has(id))
      .map(id => ({id: known.get(id).id, name: name(id, known.get(id).name)})).slice(0, 20),
    unlearned: [...recommended].filter(id => families.has(id) && !known.has(id))
      .map(id => ({id, name: name(id), trainingLevel: families.get(id).level || null})).slice(0, 12),
    lowerRank: lowerRank.slice(0, 20), unknownMacroSpells: unknownMacroSpells.slice(0, 20),
  }
}

function withAmmo(ammo, names) {
  return ammo ? {...ammo, ...(ammo.id ? {name: names[ammo.id] ?? null} : {})} : null
}

function shopping(plan, stock, book, names, args) {
  return plan.map(([item, target, en, zh]) => {
    const have = stock?.get(item) ?? (stock ? 0 : null)
    const need = have == null ? null : Math.max(0, target - have)
    const p = book[item]
    const quote = p?.house === 'faction' && !p.stale ? p : null
    const ahCopper = need == null ? null : auctionCost(quote, need)
    return {item, name: names[item] || (args.lang === 'en' ? en : zh || en) || null, target, have, need,
      ahCopper, quoteAsOf: quote?.seen ?? quote?.day ?? null}
  })
}

function raidReady({snapshot, live, c, char, id, args, now, base, names, gear, db}) {
  const date = iso(now).slice(0, 10)
  const goalDates = snapshot?.goals?.raid_dates
  const upcoming = (Array.isArray(goalDates) ? goalDates : []).map(r => typeof r === 'string' ? {date: r} : r)
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r?.date) && r.date >= date).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5)
  const requested = args.instance || upcoming[0]?.instance
  const term = instanceKey(requested)
  const profile = RAID_PROFILES.find(r => [r.key, r.name, r.alias, r.zh].some(v => instanceKey(v) === term))
  const index = snapshot?.knowledge?.raids || {}
  const instance = profile?.key ?? Object.keys(index).find(key => instanceKey(key) === term)
  const secs = c?.sections || {}
  const ctx = char?.context
  const state = characterState(live, id, now)
  const savedAt = snapshot?.savedUTC?.[char?.id?.split('-')[0] + '-BagBrother']
  const liveBags = !savedAt || (secs.bags?.eventTime || 0) >= Date.parse(savedAt) / 1000 ? secs.bags?.data?.items : null
  const savedBags = char?.bags ? Object.values(char.bags).flat() : null
  const bagRows = liveBags ?? savedBags?.map(x => [x.id, x.count]) ?? null
  const stock = bagRows ? new Map() : null
  for (const [item, count] of bagRows || []) stock.set(item, (stock.get(item) || 0) + count)
  const plan = [...CONSUMABLES, ...(profile?.extra || []).map(([item, qty]) => [item, qty, FIRE_POTION.name, FIRE_POTION.zh])]
  const book = priceBook(c, snapshot, char, now, 'faction', [...plan.map(([item]) => item), state?.ammo?.id])
  const consumables = shopping(plan, stock, book, names, args)
  const ammo = withAmmo(state?.ammo, names)
  if (ammo?.id && ammo.usesAmmo !== false && Number.isFinite(ammo.count)) {
    const {need, ahCopper, quoteAsOf} = shopping([[ammo.id, 1000]], new Map([[ammo.id, ammo.count]]), book, names, args)[0]
    Object.assign(ammo, {target: 1000, need, ahCopper, quoteAsOf})
  }
  const tracked = (secs.equip?.data?.items || []).flatMap(([slot, , d]) =>
    Number.isFinite(d?.cur) && d.max > 0 ? [{slot, percent: Math.round(d.cur / d.max * 100)}] : [])
  const durability = tracked.length ? {observedSlots: tracked.length, lowestPercent: Math.min(...tracked.map(i => i.percent)),
    low: tracked.filter(i => i.percent < 50), repairQuote: state?.repair?.copper != null ? state.repair : null, as_of: asOf(c, 'equip')} : null

  const quests = profile?.quest ?? (profile?.keyItem ? [char?.faction === 'Horde' ? 6602 : 6502] : [])
  const progress = (ctx?.attune || []).find(a => profile && [a.name, a.nameZh].some(v =>
    [profile.name, profile.zh].some(s => instanceKey(s) && instanceKey(v).includes(instanceKey(s)))))
  const completed = quests.find(q => char?.questieCompleted?.includes(q))
  const questsNow = secs.quests?.data?.quests || []
  const active = quests.find(q => questsNow.some(v => (v.id ?? v.questID) === q))
  const attunement = quests.length ? {quest: completed ?? active ?? quests[0],
    status: profile.keyItem && stock?.get(profile.keyItem) > 0 ? 'ready'
      : completed || progress?.percent === 100 ? (profile.keyItem && stock ? 'check_key_in_bags' : 'complete')
      : active || (progress?.percent > 0) ? 'in_progress' : 'unconfirmed',
    access: profile.access ?? 'access', percent: progress?.percent ?? null, keyItem: profile.keyItem,
    next: (progress?.next || []).slice(0, 2).map(r => ({name: localName(r, args), location: r.locationZh && args.lang !== 'en' ? r.locationZh : r.location})),
    as_of: latest([ctx?.saved_at?.attune, asOf(c, 'quests')])} : {status: 'unknown'}
  const pet = state?.pet?.present != null ? state.pet : null
  if (pet?.family) {
    const family = FAMILY_KEYS[pet.family] ?? instanceKey(pet.family)
    pet.possibleAbilities = (snapshot?.knowledge?.petAbilities?.[family] || []).map(a => a.name).slice(0, 8)
  }
  const auras = state?.auras?.buffs
  const worldBuffs = {as_of: asOf(c, 'auras'), missing: auras ? WORLD_BUFFS.filter(b => !auras.some(a =>
    a.spellID === b.id || [b.name, b.nameZh].includes(a.name))).map(b => ({id: b.id, name: localName(b, args)})) : null}
  const loot = index[instance]?.items
  const hunterBis = new Set(Object.values(gear?.rank?.hunter || {}).flatMap(spec => Object.values(spec))
    .flatMap(rows => rows.map(([id]) => id)))
  const title = profile ? (args.lang === 'en' ? profile.name : profile.zh) : db?.zonesZh?.[requested] ?? requested ?? null
  return {...base, status: char || c ? 'known' : 'unknown', upcoming,
    ...(upcoming.length ? {} : {scheduleHint: 'Set upcoming raid_dates in goals.json using goals.example.json as a template.'}),
    instance: title, attunement, durability, ammo, pet,
    as_of: latest([asOf(c, 'equip', 'bags', 'pet', 'stats', 'auras', 'quests'), ctx?.saved_at?.attune]),
    resistances: state?.stats?.resistances ?? null, focusResistance: profile?.resistance ?? null, worldBuffs, consumables,
    loot: loot ? {itemsIndexed: loot.length, hunterTargets: loot.filter(item => hunterBis.has(item) || item === 16665)
      .slice(0, 8).map(item => ({item, name: names[item] ?? (args.lang === 'en' ? db?.items?.[item]?.n : db?.items?.[item]?.zn) ?? gear?.items?.[item]?.[0] ?? null}))} : null,
    checklist: [
      {check: 'attunement', status: attunement.status},
      {check: 'durability', status: durability ? (durability.low.length ? 'repair' : 'ready') : 'unknown'},
      {check: 'ammo', status: ammo?.usesAmmo === false ? 'not_applicable' : ammo?.need != null ? (ammo.need ? 'buy' : 'ready') : 'unknown',
        need: ammo?.need ?? null, ahCopper: ammo?.ahCopper ?? null},
      {check: 'pet', status: pet?.present === false ? 'call_pet' : pet?.happiness != null ? (pet.happiness < 3 ? 'feed_pet' : 'ready') : 'unknown'},
      {check: 'consumables', status: stock ? (consumables.some(i => i.need > 0) ? 'buy' : 'ready') : 'unknown'},
      {check: 'world_buffs', status: worldBuffs.missing ? (worldBuffs.missing.length ? 'optional_buffs_missing' : 'ready') : 'unknown'},
    ],
    inventory_as_of: liveBags ? asOf(c, 'bags') : savedAt ?? null,
    notes: 'Shopping quantities are planning defaults. AH copper is the observed cost where listing depth covers the deficit.',
  }
}

function pvp({snapshot, c, base}) {
  const sec = c?.sections?.pvp
  if (!sec) return {...base, status: 'unknown', as_of: null, reason: 'No live or saved PvP capture.'}
  const next = Number.isFinite(sec.data.rank) ? snapshot?.knowledge?.ranks?.[sec.data.rank + 1] : null
  return {...base, status: 'known', as_of: iso(sec.eventTime), ...sec.data,
    nextRank: next ? {rank: sec.data.rank + 1, rankPoints: next.points, cumulativeRankPoints: next.cumulative} : null,
    rankSource: snapshot?.knowledge?.sources?.DungeonsForeverPvP ?? null}
}

function combat({encounters, args, snapshot, base}) {
  const spellNames = {}
  const bosses = args.lang === 'en' ? {} : snapshot?.knowledge?.encountersZh || {}
  for (const row of snapshot?.knowledge?.spells || []) for (const id of row.ids) spellNames[id] = localName(row, args)
  const term = instanceKey(args.instance)
  const rows = encounters.filter(r => !term || instanceKey(r.instance).includes(term) || RAID_PROFILES.some(p =>
    [p.alias, p.zh, p.key].some(v => instanceKey(v) === term) && instanceKey(p.name) === instanceKey(r.instance)))
    .sort((a, b) => b.eventTime - a.eventTime).slice(0, Math.max(1, Math.min(args.limit || 8, 20)))
  const dps = (damage, duration) => Math.round(damage / duration * 10) / 10
  return {...base, status: rows.length ? 'known' : 'unknown', as_of: iso(rows[0]?.eventTime),
    ...(rows.length ? {} : {reason: 'No completed measured encounter with attributable owner or pet activity.'}),
    encounters: rows.map(r => ({...r, encounter: bosses[r.encounter] || r.encounter,
      instance: args.lang === 'en' ? r.instance : RAID_PROFILES.find(p => instanceKey(p.name) === instanceKey(r.instance))?.zh ?? r.instance,
      endedAt: iso(r.eventTime), dps: dps(r.damage, r.duration),
      petDps: dps(r.petDamage, r.duration), abilities: r.abilities.map(a => ({...a, name: spellNames[a.id] || a.name}))})),
  }
}

export function companionQuery(snapshot, live, name, args = {}, now = Date.now() / 1000, options = {}) {
  const id = options.owner ?? snapshot?.characters?.find(c => c.context)?.id ?? defaultCharacter(live, snapshot)
  const char = snapshot?.characters?.find(c => c.id === id)
  const c = live?.characters?.[id]
  const base = {character: id, feed: feedStatus(live, c, now)}
  const names = {...snapshot?.auctionItems?.itemNames, ...(args.lang === 'en' ? {} : snapshot?.auctionItems?.itemNamesZh),
    ...itemNames(c, char, args)}
  const view = {tools: [], encounters: [], ...options, snapshot, live, args, now, id, char, c, base, names}
  if (name === 'whoami') return onboarding(view)
  if (name === 'loadout_audit') return audit(view)
  if (name === 'raid_ready') return raidReady(view)
  if (name === 'pvp_status') return pvp(view)
  if (name === 'my_combat') return combat(view)
  throw Error('Invalid companion query')
}
