import {withPlayerSteps} from '../server/player-steps.mjs'
import w from '../server/worker.mjs'
import {assembleState} from '../server/mcp-core.mjs'
import {executeTool, tools} from '../server/tool-query.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {fixture} from './eval/fixture.mjs'
import {checkIconRoutes, checkServerIcons} from './check-icons.mjs'
const d=process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2])) : fixture().snapshot
const e={READ_TOKEN:'r'.repeat(32),WRITE_TOKEN:'w'.repeat(32),DATA:{put:(_,v)=>e.v=v,get:()=>JSON.parse(e.v)}}
const call=(token,body,put=false)=>w.fetch(new Request('https://example.org/'+(put?'snapshot':'mcp'),{method:put?'PUT':'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}),e)
assert.equal((await call('',{})).status,401)
assert.equal((await call(e.READ_TOKEN,d,true)).status,401)
assert.equal((await call(e.WRITE_TOKEN,d,true)).status,204)
const rpc=async(method,params)=> (await (await call(e.READ_TOKEN,{id:1,method,params})).json()).result
await checkIconRoutes(path => w.fetch(new Request('https://example.org' + path), {}))
const initialized = await rpc('initialize', {protocolVersion: '2025-11-25'})
assert.ok(initialized.capabilities.tools)
checkServerIcons(initialized.serverInfo, 'https://example.org')
const listed = new Set((await rpc("tools/list")).tools.map(t => t.name))
assert.deepEqual(listed, new Set(tools.map(t => t.name)))
// ageSeconds comes from the wall clock in two separate reads and can differ by a second.
const strip = v => Array.isArray(v) ? v.map(strip) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).filter(([k]) => !['src', 'as_of', 'why', 'evidence', 'sourceTable', 'provenance', 'origin', 'forever_verified', 'ageSeconds'].includes(k)).map(([k, x]) => [k, strip(x)])) : v
const c=d.characters.find(c=>Object.keys(d.markets[c.market]||{}).length),item=Object.keys(d.markets[c.market])[0]
const state = assembleState(d, null)
for(const name of ['summary','character','price']){
 const args={id:c.id,item}
 const result = await rpc('tools/call', {name, arguments: args})
 const {followUp, ...actual} = JSON.parse(result.content[0].text)
 assert.ok(followUp.endWith.length >= 2 && followUp.endWith.length <= 5)
 assert.deepEqual(followUp, result.structuredContent.followUp)
 const expected = JSON.parse(JSON.stringify(withPlayerSteps(executeTool(name, args, state), args.lang, 'login')))
 assert.deepEqual(strip(actual), strip(expected))
}
console.log('snapshot queries and private Worker icons passed', {characters: d.characters.length, markets: Object.keys(d.markets).length})
