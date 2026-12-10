// The live wire format comes from companion/live.py, including records produced by the addon.
// Project at the Worker boundary before writing state, market observations, or activity history.
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const number = value => Number.isFinite(value) ? value : undefined
const text = value => typeof value === 'string' && !/^Player-\d+-[0-9a-f]+$/i.test(value) ? value : undefined
const boolean = value => typeof value === 'boolean' ? value : undefined
const oneOf = (...values) => value => values.includes(value) ? value : undefined
const nullable = project => value => value === null ? null : project(value)
const list = project => value => Array.isArray(value) ? value.map(project).filter(row => row !== undefined) : undefined
const tuple = (required, ...fields) => value => {
  if (!Array.isArray(value) || value.length < required) return undefined
  const output = value.slice(0, fields.length).map((field, i) => fields[i](field))
  if (output.slice(0, required).includes(undefined)) return undefined
  while (output.length && output.at(-1) === undefined) output.pop()
  return output
}
const shape = fields => value => {
  if (!record(value)) return undefined
  const output = {}
  for (const [key, project] of Object.entries(fields)) {
    if (!Object.hasOwn(value, key)) continue
    const projected = project(value[key])
    if (projected !== undefined) output[key] = projected
  }
  return output
}
const dictionary = (validKey, project) => value => {
  if (!record(value)) return undefined
  const entries = []
  for (const [key, entry] of Object.entries(value)) {
    if (!validKey(key)) continue
    const projected = project(entry, key)
    if (projected !== undefined) entries.push([key, projected])
  }
  return Object.fromEntries(entries)
}

const characterId = value => typeof value === 'string' && /^[\w-]{1,64}$/.test(value) ? value : undefined
const itemKey = key => /^\d{1,16}$/.test(key)
const eventKey = value => typeof value === 'string' && /^[\w:.-]{1,96}$/.test(value) ? value : undefined
const house = oneOf('faction', 'neutral')
const source = oneOf('general.log', 'general.log:console', 'combatlog', 'savedvariables')
const equipDetail = shape({cur: number, max: number, enchant: number, enchantUnknown: boolean,
  enchantText: text, suffixID: number, name: text, displayName: text, equipLoc: text, subclass: number})
const equipment = shape({items: list(tuple(2, number, number, equipDetail))})
const stack = tuple(2, number, number)
const attackPower = shape({base: number, pos: number, neg: number})
const spell = shape({id: number, name: text, rank: number})
const macroSpell = shape({id: number, rank: number})
const talent = shape({name: text, spell: number, tree: text, tier: number, col: number, rank: number, max: number})
const petFields = {
  name: text, family: text, level: number, healthMax: number, happiness: number, damagePercent: number, loyaltyRate: number,
  loyalty: value => number(value) ?? text(value), trainingPoints: number, trainingPointsTotal: number, talentPoints: number,
  abilities: list(shape({spell: number, name: text, rank: number, passive: boolean})),
  actionBar: list(shape({slot: number, name: text, spell: number, rank: number, command: text,
    autocastAllowed: boolean, autocastEnabled: boolean})),
  talents: shape({source: oneOf('GetTalentInfo', 'C_Traits'), unspent: number, talents: list(talent),
    status: oneOf('unavailable'), reason: oneOf('no pet talent API')}),
}
const repair = shape({copper: number, missing: number})
const prices = shape({source: oneOf('Auctionator'), market: oneOf('faction', 'neutral', 'saved'), prices: list(shape({
  id: number, name: text, min: number, ageDays: number, vendor: number, bind: number, otherHouse: boolean,
}))})
const scanDepth = list(stack)
const scan = shape({at: number, market: house,
  items: list(tuple(5, number, number, number, number, number, scanDepth)),
  ref: list(tuple(3, number, number, number)),
  // Older full scans stored entries under numeric item IDs.
  prices: dictionary(itemKey, tuple(2, nullable(number), nullable(number), number, number, scanDepth)),
})
const objective = shape({objectiveText: text, type: oneOf('monster', 'item', 'object', 'event', 'log', 'spell', 'player',
  'money', 'progressbar', 'reputation'), done: boolean, have: number, need: number})
const positive = value => Number.isSafeInteger(value) && value > 0 ? value : undefined
const whole = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined
// One inbox letter: stock only. A sender name survives only for the account's own characters.
const mailLetter = shape({kind: oneOf('auction_expired', 'auction_cancelled', 'auction_sold', 'auction_outbid', 'auction_won',
  'own_character', 'player', 'system'), days: value => number(value) >= 0 ? value : undefined, money: positive, cod: positive,
  returned: boolean, from: value => typeof value === 'string' && value.length > 0 && value.length <= 64 ? text(value) : undefined,
  items: list(tuple(2, positive, positive))})
const mailRow = value => {
  const row = mailLetter(value)
  if (!row?.kind) return undefined
  if (row.kind !== 'own_character') delete row.from
  return row
}
const actionSlot = shape({slot: number, type: oneOf('spell', 'item', 'macro'), id: number, name: text})
const sections = {
  player: shape({class: text, race: text, faction: text, region: number, level: number, money: number,
    zone: text, subzone: text, xp: number, xpMax: number,
    instance: shape({name: text, type: text, difficultyID: number, difficulty: text, instanceID: number})}),
  pos: shape({mapID: number, map: text, x: number, y: number, instance: text, instanceType: text, instanceID: number,
    localMap: text, zone: text, subzone: text}),
  quests: shape({count: number, quests: list(shape({id: number, title: text, level: number, zone: text,
    complete: boolean, failed: boolean, readyForTurnIn: boolean, objectives: list(objective), objectiveSummary: text}))}),
  skills: shape({skills: list(shape({name: text, rank: number, max: number, skillLine: number, bonus: number, kind: text}))}),
  bags: shape({money: number, items: list(stack), ammo: shape({id: number, count: number, usesAmmo: boolean})}),
  bank: shape({items: list(stack)}),
  mail: shape({shown: whole, total: whole, unresolved: whole, mails: list(mailRow)}),
  lockouts: shape({lockouts: list(shape({name: text, resetIn: number, difficulty: text, raid: boolean, bosses: number, killed: number}))}),
  prices, pricesNeutral: prices, pricesSaved: prices,
  equip: equipment, repair,
  rep: shape({factions: list(shape({id: number, name: text, group: text, groupID: number, standing: number, label: text,
    value: number, min: number, max: number})), collapsed: list(text)}),
  offers: shape({npcs: list(shape({npc: number, t: number, since: number, lvl: number, q: list(number), full: boolean})),
    nextWeeklyReset: number}),
  talents: shape({active: number, unspent: number, source: oneOf('C_ClassTalents', 'GetTalentInfo'),
    groups: list(shape({group: number, trees: list(shape({name: text, points: number, talents: list(talent)}))}))}),
  legacy: shape({available: number, total: number, trees: list(shape({id: number, name: text, spent: number,
    nodes: list(shape({id: number, rank: number, max: number, x: number, y: number, needSpent: number, spell: number,
      name: text, desc: text}))}))}),
  stats: shape({rangedAP: attackPower, meleeAP: attackPower, rangedCrit: number, meleeCrit: number,
    hitModifier: number, itemHitPercent: number, armor: number, healthMax: number, manaMax: number,
    rangedDamage: shape({min: number, max: number, speed: number}), attackSpeed: shape({main: number, off: number}),
    attributes: shape({strength: number, agility: number, stamina: number, intellect: number, spirit: number}),
    resistances: shape({holy: number, fire: number, nature: number, frost: number, shadow: number, arcane: number}),
    ratingBonus: shape({meleeHit: number, rangedHit: number, spellHit: number, meleeCrit: number, rangedCrit: number,
      spellCrit: number, meleeHaste: number, rangedHaste: number, spellHaste: number, defense: number,
      expertise: number, dodge: number, parry: number, block: number})}),
  auras: shape({buffs: list(shape({name: text, spellID: number, remainingSeconds: number}))}),
  meta: shape({bindLocation: text, ridingRank: number, currencies: list(shape({id: number, name: text, quantity: number}))}),
  pet: shape({present: boolean, ...petFields, lastSeen: shape({seenAt: number, ...petFields})}),
  pvp: shape({honorableKills: shape({lifetime: number, session: number, yesterday: number, week: number}),
    rank: number, rankName: text, rankProgress: number, weekHonor: number, yesterdayHonor: number, honor: number, honorMax: number}),
  achievements: shape({completed: number, total: number, points: number}),
  collections: shape({mounts: number, companionPets: number, battlePets: number, toys: number}),
  played: shape({totalSeconds: number, levelSeconds: number}),
  beat: shape({t: number}),
  ah: shape({market: house, open: number, close: number, zone: text, subzone: text, mapID: number, npc: number}),
  ahScan: scan, ahScanNeutral: scan,
  auctions: shape({houses: dictionary(house, shape({at: number, items: list(shape({
    item: number, quantity: number, buyout: number, unitBuyout: number, timeLeft: number,
  }))}))}),
  auctionResults: shape({items: list(shape({status: oneOf('sold', 'expired', 'cancelled'), item: number,
    name: text, quantity: number, gross: number, depositReturned: number, cut: number, net: number, depositLost: number,
    at: number, house: oneOf('faction', 'neutral', 'house-unknown'), seenListedAt: number}))}),
  actionbars: shape({slots: list(value => {
    const slot = actionSlot(value)
    if (slot?.type === 'macro') delete slot.name
    return slot
  })}),
  macros: shape({items: list(shape({id: number, scope: oneOf('account', 'character'), icon: number,
    spells: list(value => number(value) ?? macroSpell(value)), unresolved: number}))}),
  spellbook: shape({tabs: list(shape({name: text, spells: list(spell)}))}),
}

const capture = {eventTime: nullable(number), lineTime: nullable(number), observedAt: number, source}
const captured = data => {
  const project = shape({...capture, data})
  return value => record(value?.data) ? project(value) : undefined
}
const recipes = captured(shape({profession: text, rank: number, max: number, skillLine: number, count: number,
  recipes: list(shape({id: number, name: text, item: number, min: number, max: number, mats: list(stack)}))}))
const sinks = ['clog', 'clog-nopad', 'clog-padded', 'chat', 'hiddenchat', 'frame', 'console', 'whisper']
const capabilities = new Set((
  'C_QuestLog.GetQuestObjectives GetQuestLogLeaderBoard C_QuestLog.GetInfo GetProfessions GetSkillLineInfo ' +
  'C_TradeSkillUI.GetAllRecipeIDs C_TradeSkillUI.GetRecipeSchematic GetTradeSkillInfo GetCraftInfo ' +
  'C_Container.GetContainerItemInfo GetSavedInstanceInfo ConsoleEcho C_Log.LogMessage LoggingChat LoggingCombat ' +
  'issecretvalue Auctionator.API.v1.GetAuctionPriceByItemID UnitRangedAttackPower UnitAttackPower GetRangedCritChance ' +
  'GetCritChance GetHitModifier UnitRangedDamage UnitAttackSpeed UnitStat UnitArmor UnitResistance UnitHealthMax ' +
  'UnitPowerMax UnitManaMax GetCombatRatingBonus GetInventoryItemLink GetInventoryItemDurability GetRepairAllCost ' +
  'UnitCreatureFamily GetPetHappiness GetPetLoyalty GetPetTalentPoints GetPetTrainingPoints C_PetInfo.GetPetHappiness ' +
  'C_PetInfo.GetPetLoyalty C_PetInfo.GetPetTrainingPoints HasPetSpells GetSpellBookItemName C_SpellBook.HasPetSpells ' +
  'Enum.SpellBookSpellBank.Pet C_Spell.GetSpellSubtext GetPetActionInfo GetUnspentTalentPoints Enum.TraitConfigType ' +
  'C_Traits.GetConfigsByType C_UnitAuras.GetAuraDataByIndex UnitBuff GetBindLocation C_CurrencyInfo.GetCurrencyListInfo ' +
  'GetCurrencyListInfo GetActionInfo GetNumMacros GetMacroInfo GetNumSpellTabs GetSpellTabInfo GetSpellBookItemInfo ' +
  'C_SpellBook.GetNumSpellBookSkillLines C_SpellBook.GetSpellBookItemInfo C_SpellBook.IsSpellBookItemLowRank UnitUsesAmmo ' +
  'UnitGUID GetPVPLifetimeStats GetPVPSessionStats GetPVPYesterdayStats GetPVPThisWeekStats UnitPVPRank GetPVPRankInfo ' +
  'GetPVPRankProgress UnitHonor GetHonorCurrency GetNumCompletedAchievements GetTotalAchievementPoints GetNumCompanions ' +
  'C_MountJournal.GetMountIDs C_MountJournal.GetMountInfoByID C_PetJournal.GetNumPets C_ToyBox.GetNumLearnedToys ' +
  'GetInboxNumItems GetInboxHeaderInfo GetInboxItem GetInboxItemLink GetInboxInvoiceInfo'
).split(' '))
const client = captured(shape({version: text, build: number, sinks: list(oneOf(...sinks)),
  caps: dictionary(key => capabilities.has(key), boolean), chatLogging: boolean, combatLogging: boolean}))
const lootFields = {id: number, count: number, name: text, instance: text, vendor: number, bind: number}
const eventTypes = {
  loot: shape({...lootFields, origin: oneOf('loot', 'push', 'created'), at: number}),
  encounter: shape({phase: oneOf('start', 'end'), id: number, name: text, difficulty: number, size: number,
    success: boolean, at: number, instance: text}),
  bosskill: shape({id: number, name: text, at: number, instance: text}),
  moneyLoot: shape({copper: number, at: number}),
  death: shape({at: number}),
  skillup: shape({skillId: number, from: number, to: number}),
}
const farmTypes = {
  timeline: shape({}),
  location: shape({zone: text, mapID: number, instance: text, instanceID: number}),
  loot: shape(lootFields),
  moneyLoot: shape({copper: number}),
  encounter: shape({instance: text}),
  death: shape({}),
  equip: shape({items: list(tuple(5, number, number, nullable(number), number, number))}),
  repair,
}
const events = (types, recent) => {
  const projections = Object.fromEntries(Object.entries(types).map(([kind, data]) => [kind,
    shape({...capture, kind: oneOf(kind), key: eventKey, alsoSeenIn: list(source), data, ...(recent ? {recent} : {})})]))
  return list(value => typeof value?.kind === 'string' && Object.hasOwn(projections, value.kind) &&
    record(value.data) ? projections[value.kind](value) : undefined)
}
const liveEvents = events(eventTypes)
const farmEvents = events(farmTypes, row => liveEvents([row])[0])
const combat = shape({key: eventKey, id: number, encounter: text, difficulty: number, instance: text, start: number,
  eventTime: number, duration: number, success: boolean, damage: number, petDamage: number, petDamageObserved: boolean,
  deaths: number, petDeaths: number, ownerEvents: number,
  abilities: list(shape({id: number, name: text, pet: boolean, damage: number}))})
const sectionRecords = defs => shape(Object.fromEntries(Object.entries(defs).map(([key, data]) => [key, captured(data)])))
const unavailableSection = shape({...capture, reason: oneOf('collector_unavailable')})
const character = shape({
  sections: sectionRecords(sections),
  recipes: dictionary(key => key.length <= 120 && text(key) !== undefined, (value, key) =>
    key === value?.data?.profession ? recipes(value) : undefined),
  events: liveEvents, errors: list(captured(shape({err: oneOf('collector_failed')}))), client,
  unavailable: dictionary(key => Object.hasOwn(sections, key) || ['recipes', 'combatIdentity'].includes(key), unavailableSection),
})
const marketHistory = dictionary(characterId, dictionary(house,
  dictionary(itemKey, list(tuple(4, number, nullable(number), number, number)))))
const historyCoverage = dictionary(characterId, dictionary(house, shape({limit: number, wanted: number, missingWanted: number})))
const probeSources = new Set(sinks.flatMap(sink => [sink + '@general.log', sink + '@chatlog']))
const probe = shape({sentAt: number, seen: dictionary(key => probeSources.has(key),
  shape({lineTime: nullable(number), observedAt: number, secondsToDisk: number}))})

export const projectLive = shape({
  version: number, generation: number, currentCharacter: nullable(characterId), updatedAt: number,
  region: nullable(oneOf('US', 'KR', 'EU', 'TW', 'CN')),
  heartbeat: shape({at: number, gameRunning: boolean}),
  sources: dictionary(oneOf('general.log', 'combatlog'), shape({lastLineAt: number})), probe,
  characters: dictionary(characterId, character),
  farm: shape({id: characterId, events: farmEvents}),
  combat: shape({id: characterId, encounters: list(combat)}),
  priceHistory: marketHistory, historyCoverage,
})

export const projectMarket = shape({
  version: number, generation: number,
  scans: dictionary(characterId, sectionRecords({ahScan: scan, ahScanNeutral: scan})),
  priceHistory: marketHistory, historyCoverage,
})
