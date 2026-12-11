import {buildToolResult, evidenceFor} from './evidence.mjs'
import {executeTool} from './tool-query.mjs'
import {characterCard} from './character-card.mjs'

export const serverInfo = {name: 'foreverlink', title: 'ForeverLink', version: '1.0.0'}
export const instructions = 'Start with character using view sources to check how fresh each data source is. For enchants, report the effect field and never infer a stat amount from the enchant name. Before passing armory to character, ask the player for the character name and surname (name-surname). Classic addon data is advisory. Use verified Forever availability and linked Blizzard news for advice. regionReference values are TradeSkillMaster region-wide market values, not the player’s own observations or current listings: prefer the player’s quote, and whenever you cite a TradeSkillMaster number, show "Pricing data from TradeSkillMaster" with a link to https://tradeskillmaster.com. Rank auction house ideas by turnover first and price spread second: profitPerDayCopper is unit profit times salesPerDay, and salesBasis says where the rate comes from (the player’s own sales, units leaving that house’s listings, a TradeSkillMaster region-wide rate, or none). Present anything without sales evidence as a small-batch test. Before asking the player anything, check what ForeverLink already holds: own listings, mailbox outcomes and recent posting prices (my_auctions), bags, bank and mailbox stock (character detail), and auction scans. Ask only for what is not captured, and name the in-game action that would capture it, such as opening the mailbox, bank or auction house. For boss fights, combat view encounters can analyse cast uptime and idle gaps, mana, damage taken and killing blows, boss versus adds damage and an anonymous group rank; threat appears only when the addon reported it. That rank is anonymous. Combat view group breaks one encounter down by member of the player’s own party or raid, never outsiders; check character status first, and pass anonymous true when the player wants to share a screenshot. No class or role is recorded, so ask before judging roles. WoW Forever has no realms or servers, only one faction and one neutral auction house: never ask about realm, server or PvP/PvE type.'

export const needsMarket = new Set(['farm_report', 'whoami', 'raid_ready', 'upgrade_per_gold', 'net_worth',
  'my_auctions', 'price', 'price_history', 'craft_plan', 'vendor_flips', 'reputation_plan', 'next_steps'])

function capQuestText(row, field) {
  const value = row[field]
  if (typeof value === 'string' && value && !/\|hplayer:/i.test(value)) {
    row[field] = Array.from(value.slice(0, 600)).slice(0, 300).join('')
  } else delete row[field]
}

export function cleanLive(doc) {
  for (const c of Object.values(doc?.characters || {})) {
    const sections = c?.sections || {}
    const player = sections.player?.data
    if (player) for (const field of ['name', 'realm', 'guid']) delete player[field]
    for (const q of sections.quests?.data?.quests || []) {
      capQuestText(q, 'objectiveSummary')
      for (const o of q.objectives || []) {
        delete o.text
        if (o.type === 'player') delete o.objectiveText
        else capQuestText(o, 'objectiveText')
      }
    }
    for (const e of c?.errors || []) e.data = {err: 'collector_failed'}
    for (const u of Object.values(c?.unavailable || {})) u.reason = 'collector_unavailable'
    for (const macro of sections.macros?.data?.items || []) {
      delete macro.name
      delete macro.body
      if (typeof macro.icon !== 'number') delete macro.icon
    }
    for (const slot of sections.actionbars?.data?.slots || []) if (slot.type === 'macro') delete slot.name
  }
  return doc
}

export function mergeMarket(live, market) {
  for (const [id, sections] of Object.entries(market?.scans ?? {})) {
    if (!Object.hasOwn(live.characters, id)) continue
    const character = live.characters[id]
    character.sections = {...character.sections, ...sections}
  }
  if (market) {
    live.priceHistory = market.priceHistory
    live.historyCoverage = market.historyCoverage
  }
  return live
}

export function assembleState(snapshot, state, db = null, history = {}) {
  const owner = snapshot?.characters?.[0]?.id ?? state?.currentCharacter
  const character = state?.characters?.[owner]
  const live = state && cleanLive({
    ...state,
    characters: character ? {[owner]: character} : {},
    currentCharacter: owner ?? null,
  })
  return {snapshot, db, gear: db?.gear, live, owner, ...history}
}

export function callTool(name, args, input, now = Date.now() / 1000, replacer) {
  if (args.id && args.id !== input.owner) throw Error('Unknown character')
  const out = executeTool(name, args, input, now)
  if (input.demo) {
    out.demo = true
    out.demo_note = 'Synthetic sample character and observations.'
    if (name === 'summary' || name === 'whoami') {
      const {name: sampleName, race} = input.snapshot.characters[0]
      const character = name === 'summary' ? out.characters[0] : out.character
      delete character.realm
      Object.assign(character, {name: sampleName, race})
    }
    const resistancePlan = input.raidPreparation?.[out.instance]
    if (name === 'raid_ready' && resistancePlan && out.resistances?.fire === 0) {
      out.checklist.push({check: 'fire_resistance', status: 'missing_fire_resistance'})
      out.resistance_note = 'Fix before raid. Equip the owned fire resistance swaps, then arrange the cloak enchant.'
      out.resistance_plan = resistancePlan
    }
  }
  const offset = Number.isSafeInteger(args.offset) && args.offset >= 0 ? args.offset : 0
  const card = characterCard(name, out, input, args.lang ?? 'en')
  return buildToolResult(out, evidenceFor(name, out, input, args.id ?? input.owner, args), offset, card, replacer)
}
