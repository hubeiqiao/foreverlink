#!/usr/bin/env node
// Compare data/forever_quests.json with the list Questie maintains for WoW Forever.
// Run it when Blizzard opens content. It only reports: a person removes a group once the game offers its quests.
import registry from '../data/forever_quests.json' with {type: 'json'}

const base = 'https://raw.githubusercontent.com/Questie/Questie/master/Database/Corrections/ContentPhases/'
const read = async name => {
  const response = await fetch(base + name, {signal: AbortSignal.timeout(20_000)})
  if (!response.ok) throw Error(`${name}: HTTP ${response.status}`)
  return response.text()
}
const [list, phases] = await Promise.all([read('Forever.lua'), read('ContentPhases.lua')])
const active = Number(/^\s*Forever = (\d+)/m.exec(phases)?.[1])
const closed = new Set()
let phase = 0
for (const line of list.split('\n')) {
  phase = Number(/^ {4}\[(\d+)\] = \{/.exec(line)?.[1] ?? phase)
  const id = /^\s+\[(\d+)\] = true/.exec(line)?.[1]
  if (id && phase > active) closed.add(Number(id))
}
if (!active || closed.size < 1) throw Error('The Questie list changed its layout. Read it by hand.')
const ours = new Set(registry.notOpen.flatMap(row => row.quests))
const opened = [...ours].filter(id => !closed.has(id)), added = [...closed].filter(id => !ours.has(id))
console.log(`Questie phase ${active}. Not open: ${closed.size} there, ${ours.size} here.`)
if (opened.length) console.log('Open now, remove here:', opened.join(', '))
if (added.length) console.log('Not open, add here:', added.join(', '))
process.exitCode = opened.length || added.length ? 1 : 0
