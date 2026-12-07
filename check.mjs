import w,{query} from './worker.mjs'
import {contextToolNames} from './context-tools.mjs'
import {liveToolNames} from './live-tools.mjs'
import {questToolNames} from './quest-tools.mjs'
import {gearToolNames} from './gear-tools.mjs'
import {farmTool} from './farm-tools.mjs'
import {companionNames} from './companion-tools.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const d=JSON.parse(fs.readFileSync(process.argv[2]))
const e={READ_TOKEN:'r'.repeat(32),WRITE_TOKEN:'w'.repeat(32),DATA:{put:(_,v)=>e.v=v,get:()=>JSON.parse(e.v)}}
const call=(token,body,put=false)=>w.fetch(new Request('https://example.org/'+(put?'snapshot':'mcp'),{method:put?'PUT':'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}),e)
assert.equal((await call('',{})).status,401)
assert.equal((await call(e.READ_TOKEN,d,true)).status,401)
assert.equal((await call(e.WRITE_TOKEN,d,true)).status,204)
const rpc=async(method,params)=> (await (await call(e.READ_TOKEN,{id:1,method,params})).json()).result
assert.ok((await rpc('initialize')).capabilities.tools)
const listed = new Set((await rpc("tools/list")).tools.map(t => t.name))
assert.deepEqual(listed, new Set(['summary', 'character', 'price', ...liveToolNames,
 ...questToolNames, ...gearToolNames, ...contextToolNames, farmTool.name, ...companionNames]))
const c=d.characters.find(c=>Object.keys(d.markets[c.market]||{}).length),item=Object.keys(d.markets[c.market])[0]
for(const name of ['summary','character','price']){
 const args={id:c.id,item}
 assert.deepEqual(JSON.parse((await rpc('tools/call',{name,arguments:args})).content[0].text),query(d,name,args))
}
console.log('snapshot queries passed', {characters: d.characters.length, markets: Object.keys(d.markets).length})
