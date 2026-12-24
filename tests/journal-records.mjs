import {execFileSync} from 'node:child_process'
import {assembleState, callTool} from '../server/mcp-core.mjs'
import {projectLive} from '../server/live-schema.mjs'
import {resolveTool} from '../server/tool-query.mjs'
import {expanded} from './provenance.mjs'

export const id = 'journal-fixture'
const compact = expanded(callTool)

// Runs one case of the "journals" addon scenario and joins the log lines back into records, grouped by the marks it printed.
export function capture(mode) {
  const groups = {start: []}
  const parts = new Map()
  let group = groups.start
  for (const line of execFileSync('luajit', ['tests/addon_harness.lua', 'addon/ForeverLink/ForeverLink.lua', 'journals', mode],
    {encoding: 'utf8', maxBuffer: 1 << 26}).split('\n')) {
    if (line.startsWith('CALLS ')) { groups.calls = Number(line.slice(6)); continue }
    if (line.startsWith('MARK ')) { group = groups[line.slice(5)] = []; continue }
    const [, seq, kind, part, total, at, chunk] = line.match(/^FLK1 \S+ (\d+) (\S+) (\d+)\/(\d+) (\d+) (.*)$/) ?? []
    if (!seq) continue
    parts.set(seq, (parts.get(seq) ?? '') + chunk)
    if (part !== total) continue
    const body = parts.get(seq), data = JSON.parse(body)
    parts.delete(seq) // a new session counts from 1 again
    const key = kind === 'recipes' && /^!FLK[12]:(.+?)_+$/.exec(data.profession)?.[1]
    group.push({kind, at: Number(at), body, data, ...(key ? {key, value: JSON.parse(data.recipes.map(row => row.name).join(''))} : {})})
  }
  return groups
}
export const supplements = (records, key) => records.filter(row => row.key === key).map(row => row.value)
export const natives = (records, kind) => records.filter(row => row.kind === kind).map(row => row.data)

// The upload a released helper makes: known sections, and the newest carrier record of each name.
export function live(records, {version = '0.4.66', sections = {}} = {}) {
  const at = records.at(-1)?.at ?? 1796400000
  const meta = eventTime => ({source: 'general.log', eventTime, lineTime: eventTime, observedAt: eventTime})
  const c = {sections: {}, recipes: {}, unavailable: {}}
  for (const {kind, at, data} of records) {
    if (kind === 'recipes') c.recipes[data.profession] = {...meta(at), data}
    else if (kind.endsWith('.unavailable')) c.unavailable[kind.slice(0, -12)] = {...meta(at), reason: data.reason}
    else c.sections[kind] = {...meta(at), data}
  }
  Object.assign(c.sections, sections)
  c.client = {...meta(at), data: {version}}
  return projectLive({version: 1, currentCharacter: id, updatedAt: at, heartbeat: {at, gameRunning: true}, characters: {[id]: c}})
}
export function ask(state, tool, args, {snapshot = null, now = state.updatedAt + 30} = {}) {
  return compact(resolveTool(tool, args), args, assembleState(snapshot, state), now).structuredContent
}
export const detail = (state, section, extra = {}) => ask(state, 'character', {view: 'detail', section, ...extra})
