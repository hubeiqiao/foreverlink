import {liveTools, liveToolNames, liveQuery, defaultCharacter, characterState} from './live-tools.mjs'
import {questTools, questChain} from './quest-tools.mjs'
import {gearTools, gearUpgrades, upgradePerGold} from './gear-tools.mjs'
import {contextTools, contextToolNames, contextQuery} from './context-tools.mjs'
import {farmTool, farmReport} from './farm-tools.mjs'
import {companionNames, companionQuery, companionTools} from './companion-tools.mjs'

const snapshotTools = ['summary', 'character', 'price'].map(name => ({
  name,
  description: {summary: 'Which character is available?', character: 'What is the character’s saved and live state?',
    price: 'What was the last observed item price?'}[name],
  inputSchema: {type: 'object', properties: {
    ...(name !== 'summary' ? {id: {type: 'string'}} : {}),
    ...(name === 'price' ? {item: {type: 'string'}} : {}),
    ...(name === 'character' ? {includeLoadout: {type: 'boolean'}, section: {type: 'string'}} : {}),
  }},
}))

const legacy = [...snapshotTools, ...liveTools, ...questTools, ...gearTools, ...contextTools, farmTool, ...companionTools]
const groups = {
  character: {question: 'Who am I, and what does the server know about my character?', views: {
    sources: 'whoami', overview: 'summary', detail: 'character', status: 'live_status', talents: 'talents', pvp: 'pvp_status',
  }},
  journal: {question: 'What quests, attunements or reputation steps should I do next?', views: {
    quests: 'quests', chain: 'quest_chain', attunements: 'attunements', standing: 'reputation', reputation: 'reputation_plan', next: 'next_steps',
  }},
  equipment: {question: 'What would improve my gear, and which upgrades give the most per gold?', views: {
    upgrades: 'gear_upgrades', value: 'upgrade_per_gold',
  }},
  economy: {question: 'What is my gold position, and what can I buy, craft or sell?', views: {
    wealth: 'net_worth', income: 'income', price: 'price', history: 'price_history',
    listings: 'my_auctions', flips: 'vendor_flips', craft: 'craft_plan',
  }},
  activity: {question: 'What happened during play, and which farming locations paid best?', views: {
    farm: 'farm_report', dungeon: 'dungeon_log',
  }},
  readiness: {question: 'What is missing from my loadout or raid preparation?', views: {
    raid: 'raid_ready', loadout: 'loadout_audit',
  }},
  combat: {question: 'How did I and my pet perform in completed encounters?', views: {encounters: 'my_combat'}},
  professions: {question: 'What are my profession ranks and learned recipes?', views: {recipes: 'professions'}},
}
const byName = new Map(legacy.map(t => [t.name, t]))
export const tools = Object.entries(groups).map(([name, {question, views}]) => ({
  name, description: question + ' Start with character / sources for data freshness.',
  inputSchema: {type: 'object', additionalProperties: false, properties: {
    ...Object.assign({}, ...Object.values(views).map(v => byName.get(v).inputSchema.properties)),
    view: {type: 'string', enum: Object.keys(views)}, offset: {type: 'integer', minimum: 0},
  }},
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
}))
const catalog = tools.map(t => ({...t, views: Object.fromEntries(Object.entries(groups[t.name].views)
  .map(([view, key]) => [view, byName.get(key).description.split('. ')[0]]))}))

export function resolveTool(name, args) {
  const group = Object.hasOwn(groups, name) ? groups[name] : null
  if (group && args.view != null) return Object.hasOwn(group.views, args.view) ? group.views[args.view] : null
  if (byName.has(name)) return name
  return group ? Object.values(group.views)[0] : null
}

export function query(d, name, a = {}) {
  if (name === 'summary') return {savedUTC: d.savedUTC, characters: d.characters.map(({id, job, level, copper, market, questieCompleted}) =>
    ({id, job, level, copper: Number.isSafeInteger(copper) && copper >= 0 ? copper : null, market,
      questCount: questieCompleted?.length ?? null}))}
  const c = d?.characters?.find(x => x.id === a.id)
  if (!c) throw Error('Unknown character')
  if (name === 'character') return c
  if (name === 'price' && /^(gr:)?[0-9:]+$/.test(a.item)) {
    const p = d.markets[c.market]?.[a.item]
    return p ? {...p, kind: 'lowest', house: 'house-unknown'} : {status: 'unknown', copper: null, why: 'No matching Auctionator observation'}
  }
  throw Error('Invalid query')
}

export function executeTool(name, args, input, now = Date.now() / 1000) {
  const {snapshot: d, live, db, gear, farm, combat, histories} = input
  const id = args.id || d?.characters?.find(c => c.context)?.id || defaultCharacter(live, d)
  args = {lang: 'en', ...args, id}
  if (companionNames.has(name)) return companionQuery(d, live, name, args, now, {
    owner: id ?? combat?.id, encounters: combat?.encounters ?? [], histories, db, gear, tools: catalog,
  })
  if (name === 'farm_report') {
    const out = farmReport(d, live, farm?.events ?? [], args, now, id ?? farm?.id, db)
    const upgrades = id ? upgradePerGold(gear, db, d, live, {id, lang: args.lang}, now, id) : null
    out.upgrade_per_gold = upgrades?.upgrades?.length ? {status: 'available'} :
      {status: upgrades?.status ?? 'unknown', reason: upgrades?.reason ?? 'No owner data for auction upgrades.'}
    return out
  }
  if (name === 'character') {
    const cached = d?.characters?.find(c => c.id === id)
    const state = characterState(live, id, now, args.includeLoadout === true)
    if (!cached && !state) return {id: id ?? null, status: 'unknown', value: null, why: 'No character capture is available'}
    const raw = {...(cached ?? {id}), ...(state ? {live: state} : {})}
    const field = args.section
    if (field) return typeof field === 'string' && Object.hasOwn(raw, field) ? {id, [field]: raw[field]}
      : {id, status: 'unknown', value: null, why: 'No capture for the requested section'}
    return raw
  }
  if (contextToolNames.has(name)) return contextQuery(d, live, name, args, now, db, gear)
  if (name === 'gear_upgrades') return gearUpgrades(gear, db, d, live, args, now, id)
  if (name === 'upgrade_per_gold') return upgradePerGold(gear, db, d, live, args, now, id)
  if (name === 'quest_chain') return questChain(db, d, live, args, now, id)
  if (liveToolNames.has(name)) return liveQuery(d, live, name, args, now, db)
  if (!d) return {status: 'unknown', value: null, why: 'No snapshot has been observed'}
  return query(d, name, args)
}

export const needsCatalog = name => ['farm_report', 'whoami', 'raid_ready', 'quests', 'quest_chain',
  'gear_upgrades', 'upgrade_per_gold', 'next_steps', 'reputation_plan'].includes(name)
