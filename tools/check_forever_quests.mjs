#!/usr/bin/env node
// Compare data/forever_quests.json with the lists Questie maintains for WoW Forever.
// Run it when Blizzard opens content. It only reports: a person removes a group once the game offers its quests.
import registry from '../data/forever_quests.json' with {type: 'json'}
import {USER_AGENT} from '../server/reference-prices.mjs'

const base = 'https://raw.githubusercontent.com/Questie/Questie/master/Database/Corrections/'
const read = async name => {
  const response = await fetch(base + name, {headers: {'User-Agent': USER_AGENT}, signal: AbortSignal.timeout(20_000)})
  if (!response.ok) throw Error(`${name}: HTTP ${response.status}`)
  return response.text()
}
const [list, phases, blacklist] = await Promise.all(
  ['ContentPhases/Forever.lua', 'ContentPhases/ContentPhases.lua', 'QuestieQuestBlacklist.lua'].map(read))
const layout = ok => { if (!ok) throw Error('The Questie list changed its layout. Read it by hand.') }
const ids = text => [...text.matchAll(/^\s+\[(\d+)\] = true/gm)].map(row => Number(row[1]))
// One table of the blacklist, up to its closing brace.
const table = name => {
  const block = blacklist.split(`QuestieQuestBlacklist.${name} = {`)[1]?.split('\n}')[0]
  layout(block && ids(block).length)
  return ids(block)
}

const active = Number(/^\s*Forever = (\d+)/m.exec(phases)?.[1])
const invasion = /IsInvasionActive = \{[^}]*?^\s*Forever = (true|false)/m.exec(phases)?.[1]
layout(active && invasion)
// The war effort has a table of its own. Four of its quests are only in the main table.
const closed = new Set([...table('AQWarEffortQuests'), ...[...blacklist.matchAll(/\[(\d+)\] = true, -- .*Singed Corestones/g)].map(row => Number(row[1]))])
let phase = 0
for (const line of list.split('\n')) {
  phase = Number(/^ {4}\[(\d+)\] = \{/.exec(line)?.[1] ?? phase)
  if (phase > active) for (const id of ids(line)) closed.add(id)
}
// The Scourge Invasion has a switch of its own, apart from the phases.
if (invasion === 'false') for (const id of table('InvasionQuests')) closed.add(id)
// Test quests, duplicates and quests that were never finished. Other hidden quests can be real: Questie also hides
// battleground turn-ins and holiday quests to keep its map clear.
// Later tables repeat IDs for other game versions, so a quest must be hidden in the main table too.
const main = blacklist.split('local questsToBlacklist = {')[1]?.split('\n    }\n')[0]
layout(main)
const hidden = new Set(ids(main))
const unused = new Set([...blacklist.matchAll(/^\s+\[(\d+)\] = true,? *-- *(.+)$/gm)]
  .filter(([, id, why]) => Number(id) < 10_000 && hidden.has(Number(id)) && /not in the game|duplicate of|unavailable quest|<NYI>|UNUSED|^BETA |test quest|faction test|correct version is|doesn't seem to be in/i.test(why))
  .map(row => Number(row[1])))
layout(unused.size > 50)

let bad = false
const compare = (label, theirs, ours) => {
  const opened = [...ours].filter(id => !theirs.has(id)), added = [...theirs].filter(id => !ours.has(id))
  console.log(`${label}: ${theirs.size} there, ${ours.size} here.`)
  if (opened.length) console.log('  Remove here:', opened.join(', '))
  if (added.length) console.log('  Add here:', added.join(', '))
  bad ||= opened.length + added.length > 0
}
console.log(`Questie phase ${active}, Scourge Invasion ${invasion === 'true' ? 'active' : 'not active'}.`)
const ours = new Set(registry.notOpen.flatMap(row => row.quests))
compare('Not open', closed, ours)
compare('Not in the game', new Set([...unused].filter(id => !closed.has(id))), new Set(registry.unused))
process.exitCode = bad ? 1 : 0
